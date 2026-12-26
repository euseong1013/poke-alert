import { parseSecureApiBase } from "./api-url.mjs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

export async function dispatchPushQueue({
  apiUrl,
  secret,
  enabled = false,
  fetchImpl = fetch,
  limit = 50,
}) {
  if (!enabled) return { skipped: true, reason: "disabled" };
  if (!apiUrl || !secret) return { skipped: true, reason: "not_configured" };
  const base = parseSecureApiBase(apiUrl);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new TypeError("Dispatch limit must be between 1 and 50.");
  }

  const endpoint = new URL("/internal/v1/push/dispatch", base);
  const response = await fetchImpl(endpoint, {
    method: "POST",
    redirect: "error",
    headers: {
      Authorization: `Bearer ${secret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ limit }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`Web Push dispatch failed (HTTP ${response.status}): ${detail.slice(0, 300)}`);
  }
  const result = await response.json();
  const processed = result.processed;
  if (!processed || typeof processed !== "object" ||
      !["claimed", "sent", "retried", "failed", "skipped", "expired_subscriptions"]
        .every(key => Number.isInteger(processed[key]) && processed[key] >= 0)) {
    throw new Error("Web Push dispatch returned an invalid result.");
  }
  return { skipped: false, processed };
}

async function main() {
  const result = await dispatchPushQueue({
    apiUrl: process.env.POKE_ALERT_API_URL,
    secret: process.env.POKE_ALERT_INGEST_SECRET,
    enabled: process.env.POKE_ALERT_ENABLE_PUSH_DISPATCH === "true",
  });
  if (result.skipped) {
    console.log(`Web Push dispatch skipped: ${result.reason === "disabled" ? "explicit opt-in is not enabled." : "API URL or ingest secret is not configured."}`);
    return;
  }
  const p = result.processed;
  console.log(
    `Web Push dispatch: ${p.claimed} claimed, ${p.sent} sent, ${p.retried} retried, ` +
    `${p.failed} failed, ${p.skipped} skipped, ${p.expired_subscriptions} expired subscription(s).`,
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
