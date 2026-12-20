const apiUrl = process.env.POKE_ALERT_API_URL;
const secret = process.env.POKE_ALERT_INGEST_SECRET;
if (!apiUrl || !secret) {
  console.log("Web Push dispatch skipped: API URL or ingest secret is not configured.");
  process.exit(0);
}

const endpoint = new URL("/internal/v1/push/dispatch", apiUrl);
const response = await fetch(endpoint, {
  method: "POST",
  headers: {
    Authorization: `Bearer ${secret}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ limit: 50 }),
  signal: AbortSignal.timeout(30000),
});
if (!response.ok) {
  const detail = await response.text();
  throw new Error(`Web Push dispatch failed (HTTP ${response.status}): ${detail.slice(0, 300)}`);
}
const result = await response.json();
const processed = result.processed || {};
console.log(
  `Web Push dispatch: ${processed.claimed ?? 0} claimed, ${processed.sent ?? 0} sent, ` +
  `${processed.retried ?? 0} retried, ${processed.failed ?? 0} failed, ` +
  `${processed.skipped ?? 0} skipped, ${processed.expired_subscriptions ?? 0} expired subscription(s).`,
);
