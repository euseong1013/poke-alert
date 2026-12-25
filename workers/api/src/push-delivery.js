import { decryptSubscription, sendWebPush } from "./web-push.js";

const MAX_ATTEMPTS = 5;
const RETRY_DELAYS_MS = [60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000, 12 * 60 * 60_000];

function boundedLimit(value) {
  const parsed = Number(value ?? 20);
  return Number.isInteger(parsed) ? Math.max(1, Math.min(parsed, 50)) : 20;
}

function safeErrorCode(value) {
  return typeof value === "string" && /^[a-z0-9_-]{1,40}$/.test(value)
    ? value : "push_delivery_failed";
}

export async function processPushBatch(env, {
  send = sendWebPush,
  decrypt = decryptSubscription,
  now = Date.now(),
  limit = 20,
} = {}) {
  if (!env?.DB) throw new Error("database_unavailable");
  const currentTime = new Date(now).toISOString();
  const batchLimit = boundedLimit(limit);
  const staleBefore = new Date(now - 10 * 60_000).toISOString();

  // Recover claims left behind by a crashed isolate. Delivery is at-least-once;
  // the service worker uses a stable notification tag to avoid duplicate banners.
  await env.DB.prepare(
    "UPDATE deliveries SET status = CASE WHEN attempts >= ? THEN 'failed' ELSE 'pending' END, " +
    "next_attempt_at = CASE WHEN attempts >= ? THEN NULL ELSE ? END, " +
    "last_error_code = 'stale_sending_recovered', updated_at = ? " +
    "WHERE status = 'sending' AND updated_at <= ?"
  ).bind(MAX_ATTEMPTS, MAX_ATTEMPTS, currentTime, currentTime, staleBefore).run();

  const claimed = await env.DB.prepare(
    "UPDATE deliveries SET status = 'sending', attempts = attempts + 1, " +
    "updated_at = ? WHERE id IN (" +
      "SELECT d.id FROM deliveries d " +
      "JOIN users u ON u.id = d.user_id " +
      "JOIN preferences p ON p.user_id = u.id " +
      "JOIN announcements a ON a.id = d.announcement_id " +
      "WHERE d.status = 'pending' AND (d.next_attempt_at IS NULL OR d.next_attempt_at <= ?) " +
      "AND u.status = 'active' AND a.active = 1 AND p.notifications_enabled = 1 " +
      "AND ((COALESCE(a.category, a.kind) = 'product' AND p.product_enabled = 1) OR " +
      "(COALESCE(a.category, a.kind) = 'raffle' AND p.raffle_enabled = 1) OR " +
      "(COALESCE(a.category, a.kind) = 'tournament' AND p.tournament_enabled = 1) OR " +
      "(COALESCE(a.category, a.kind) = 'official_event' AND p.official_event_enabled = 1)) " +
      "AND EXISTS (SELECT 1 FROM consent_records c WHERE c.user_id = u.id " +
        "AND c.document_type = 'notification' AND c.document_version = ? AND c.withdrawn_at IS NULL " +
        "AND c.rowid = (SELECT c2.rowid FROM consent_records c2 " +
        "WHERE c2.user_id = c.user_id AND c2.document_type = 'notification' " +
        "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1)) " +
      "AND EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id AND ps.revoked_at IS NULL) " +
      "ORDER BY d.created_at LIMIT ?" +
    ") RETURNING id, user_id, announcement_id, attempts"
  ).bind(currentTime, currentTime, env.NOTIFICATION_VERSION, batchLimit).all();

  const deliveries = claimed.results || [];
  const counts = { claimed: deliveries.length, sent: 0, retried: 0, failed: 0, skipped: 0, expired_subscriptions: 0 };

  for (const delivery of deliveries) {
    const rows = await env.DB.prepare(
      "SELECT a.id AS announcement_id, a.title, a.url, COALESCE(a.category, a.kind) AS kind, " +
      "ps.endpoint_hash, ps.payload_ciphertext, ps.payload_iv, ps.encryption_key_version " +
      "FROM announcements a JOIN push_subscriptions ps ON ps.user_id = ? " +
      "JOIN users u ON u.id = ps.user_id JOIN preferences p ON p.user_id = u.id " +
      "WHERE a.id = ? AND a.active = 1 AND u.status = 'active' " +
      "AND p.notifications_enabled = 1 " +
      "AND ((COALESCE(a.category, a.kind) = 'product' AND p.product_enabled = 1) OR " +
      "(COALESCE(a.category, a.kind) = 'raffle' AND p.raffle_enabled = 1) OR " +
      "(COALESCE(a.category, a.kind) = 'tournament' AND p.tournament_enabled = 1) OR " +
      "(COALESCE(a.category, a.kind) = 'official_event' AND p.official_event_enabled = 1)) " +
      "AND ps.revoked_at IS NULL " +
      "AND EXISTS (SELECT 1 FROM consent_records c WHERE c.user_id = u.id " +
        "AND c.document_type = 'notification' AND c.document_version = ? AND c.withdrawn_at IS NULL " +
        "AND c.rowid = (SELECT c2.rowid FROM consent_records c2 " +
        "WHERE c2.user_id = c.user_id AND c2.document_type = 'notification' " +
        "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1))"
    ).bind(delivery.user_id, delivery.announcement_id, env.NOTIFICATION_VERSION).all();

    const subscriptions = rows.results || [];
    if (!subscriptions.length) {
      await env.DB.prepare(
        "UPDATE deliveries SET status = 'skipped', last_error_code = 'no_active_subscription', updated_at = ? WHERE id = ? AND status = 'sending'"
      ).bind(new Date(now).toISOString(), delivery.id).run();
      counts.skipped++;
      continue;
    }

    const announcement = subscriptions[0];
    const payload = {
      title: "POKÉ ALERT",
      body: ({ product: "카드 신상품: ", raffle: "추첨·응모 소식: ", tournament: "카드 대회 소식: ", official_event: "공식 이벤트: " }[announcement.kind] || "포켓몬 카드 소식: ") + announcement.title,
      url: announcement.url,
      announcementId: announcement.announcement_id,
    };
    let sent = false;
    let retry = false;
    let permanentFailure = false;
    let expired = 0;
    let inactiveSubscriptions = 0;
    let lastCode = null;
    let eligibilityLost = false;

    for (const record of subscriptions) {
      // Recheck account consent, preferences, announcement state, and this device
      // immediately before decrypting and contacting the external push provider.
      const eligibility = await env.DB.prepare(
        "SELECT " +
        "CASE WHEN u.status = 'active' AND a.active = 1 AND p.notifications_enabled = 1 " +
          "AND ((COALESCE(a.category, a.kind) = 'product' AND p.product_enabled = 1) OR " +
          "(COALESCE(a.category, a.kind) = 'raffle' AND p.raffle_enabled = 1) OR " +
          "(COALESCE(a.category, a.kind) = 'tournament' AND p.tournament_enabled = 1) OR " +
          "(COALESCE(a.category, a.kind) = 'official_event' AND p.official_event_enabled = 1)) " +
          "AND EXISTS (SELECT 1 FROM consent_records c WHERE c.user_id = u.id " +
            "AND c.document_type = 'notification' AND c.document_version = ? AND c.withdrawn_at IS NULL " +
            "AND c.rowid = (SELECT c2.rowid FROM consent_records c2 " +
        "WHERE c2.user_id = c.user_id AND c2.document_type = 'notification' " +
        "ORDER BY c2.accepted_at DESC, c2.rowid DESC LIMIT 1)) " +
        "THEN 1 ELSE 0 END AS user_eligible, " +
        "EXISTS (SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id " +
          "AND ps.endpoint_hash = ? AND ps.revoked_at IS NULL) AS subscription_active " +
        "FROM users u JOIN preferences p ON p.user_id = u.id " +
        "JOIN announcements a ON a.id = ? WHERE u.id = ?"
      ).bind(env.NOTIFICATION_VERSION, record.endpoint_hash, delivery.announcement_id, delivery.user_id).first();
      if (!eligibility?.user_eligible) {
        eligibilityLost = true;
        break;
      }
      if (!eligibility.subscription_active) {
        inactiveSubscriptions++;
        continue;
      }

      let subscription;
      try {
        subscription = await decrypt(record, env, delivery.user_id);
      } catch (error) {
        lastCode = safeErrorCode(error?.message);
        if (lastCode === "push_key_version_unavailable") {
          retry = true;
        } else {
          await env.DB.prepare(
            "UPDATE push_subscriptions SET revoked_at = ?, updated_at = ? WHERE user_id = ? AND endpoint_hash = ? AND revoked_at IS NULL"
          ).bind(new Date(now).toISOString(), new Date(now).toISOString(), delivery.user_id, record.endpoint_hash).run();
          expired++;
        }
        continue;
      }

      const result = await send(subscription, payload, env);
      if (result.status === "sent") {
        sent = true;
      } else if (result.status === "expired" || result.status === "invalid") {
        await env.DB.prepare(
          "UPDATE push_subscriptions SET revoked_at = ?, updated_at = ? WHERE user_id = ? AND endpoint_hash = ? AND revoked_at IS NULL"
        ).bind(new Date(now).toISOString(), new Date(now).toISOString(), delivery.user_id, record.endpoint_hash).run();
        expired++;
        lastCode = safeErrorCode(result.code);
      } else if (result.status === "retry") {
        retry = true;
        lastCode = safeErrorCode(result.code);
      } else {
        permanentFailure = true;
        lastCode = safeErrorCode(result.code);
      }
    }

    if (expired) counts.expired_subscriptions += expired;
    let status;
    let nextAttempt = null;
    if (sent) {
      status = "sent";
      counts.sent++;
    } else if (eligibilityLost) {
      status = "skipped";
      counts.skipped++;
      lastCode = "eligibility_changed";
    } else if (retry && Number(delivery.attempts) < MAX_ATTEMPTS) {
      status = "pending";
      nextAttempt = new Date(now + RETRY_DELAYS_MS[Math.min(Number(delivery.attempts) - 1, RETRY_DELAYS_MS.length - 1)]).toISOString();
      counts.retried++;
    } else if (!retry && !permanentFailure && (expired > 0 || inactiveSubscriptions > 0)) {
      status = "skipped";
      counts.skipped++;
      if (!lastCode) lastCode = "no_active_subscription";
    } else {
      status = "failed";
      counts.failed++;
    }

    await env.DB.prepare(
      "UPDATE deliveries SET status = ?, next_attempt_at = ?, sent_at = ?, " +
      "last_error_code = ?, updated_at = ? WHERE id = ? AND status = 'sending'"
    ).bind(
      status,
      nextAttempt,
      status === "sent" ? new Date(now).toISOString() : null,
      status === "sent" ? null : (lastCode || "push_delivery_failed"),
      new Date(now).toISOString(),
      delivery.id,
    ).run();
  }

  return counts;
}
