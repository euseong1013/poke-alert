export function parseSecureApiBase(value) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error("POKE_ALERT_API_URL must be a clean HTTPS URL.");
  }
  let base;
  try {
    base = new URL(value);
  } catch {
    throw new Error("POKE_ALERT_API_URL must be a clean HTTPS URL.");
  }
  const authority = value.match(/^https:\/\/([^/?#]+)/i)?.[1] || "";
  if (value !== value.trim() || base.protocol !== "https:" ||
      authority.includes("@") || authority.includes(":") ||
      base.username || base.password || base.port || base.pathname !== "/" ||
      value.includes("?") || value.includes("#") || base.search || base.hash) {
    throw new Error("POKE_ALERT_API_URL must be a clean HTTPS URL.");
  }
  return base;
}
