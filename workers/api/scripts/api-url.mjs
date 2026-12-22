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
  if (base.protocol !== "https:" || base.username || base.password || base.port ||
      base.pathname !== "/" || base.search || base.hash) {
    throw new Error("POKE_ALERT_API_URL must be a clean HTTPS URL.");
  }
  return base;
}
