import { parseSecureApiBase } from "./api-url.mjs";
import fs from "node:fs";

const apiUrl = process.env.POKE_ALERT_API_URL;
const secret = process.env.POKE_ALERT_INGEST_SECRET;
if (!apiUrl || !secret) {
  console.log("API sync skipped: API URL or ingest secret is not configured.");
  process.exit(0);
}

const base = parseSecureApiBase(apiUrl);
const dataPath = process.env.MONITOR_DATA || "docs/data.json";
const data = JSON.parse(fs.readFileSync(dataPath, "utf8"));
if (data.monitor?.state !== "ok") {
  throw new Error("Monitor result is not healthy; refusing to sync.");
}
const requiredLists = ["products", "raffles", "tournaments", "officialEvents"];
if (requiredLists.some(key => !Array.isArray(data[key]))) {
  throw new Error("Monitor result is missing one or more announcement category arrays; refusing to deactivate existing announcements.");
}

const announcements = [
  ...(Array.isArray(data.products) ? data.products.map(item => ({
    ...item, kind: "product",
  })) : []),
  ...data.raffles.map(item => ({ ...item, kind: "raffle" })),
  ...data.tournaments.map(item => ({ ...item, kind: "tournament" })),
  ...data.officialEvents.map(item => ({ ...item, kind: "official_event" })),
].map(item => ({
  title: item.title,
  url: item.url,
  date: item.date,
  kind: item.kind,
  ...(item.releaseDate ? { releaseDate: item.releaseDate } : {}),
  ...(item.endDate ? { endDate: item.endDate } : {}),
}));

const endpoint = new URL("/internal/v1/announcements/sync", base);
const response = await fetch(endpoint, {
  method: "POST",
  redirect: "error",
  headers: {
    "Authorization": `Bearer ${secret}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ announcements }),
  signal: AbortSignal.timeout(20000),
});
if (!response.ok) {
  const detail = await response.text();
  throw new Error(`Announcement sync failed (HTTP ${response.status}): ${detail.slice(0, 300)}`);
}
const result = await response.json();
console.log(`Announcement sync complete: ${result.synced} item(s).`);

const dispatchEndpoint = new URL("/internal/v1/push/dispatch", base);
const dispatchResponse = await fetch(dispatchEndpoint, {
  method: "POST",
  redirect: "error",
  headers: {
    "Authorization": `Bearer ${secret}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify({ limit: 20 }),
  signal: AbortSignal.timeout(30000),
});
if (!dispatchResponse.ok) {
  const detail = await dispatchResponse.text();
  throw new Error(`Web Push dispatch failed (HTTP ${dispatchResponse.status}): ${detail.slice(0, 300)}`);
}
const dispatch = await dispatchResponse.json();
console.log(`Web Push queue processed: ${dispatch.processed?.claimed ?? 0} claimed, ${dispatch.processed?.sent ?? 0} sent, ${dispatch.processed?.retried ?? 0} retried.`);
