import { clearPreparedPushNotifications } from "./push-client.js";

const API_PREFIX = "/api/v1";

export class AccountApiError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = "AccountApiError";
    this.status = status;
    this.code = code;
  }
}

async function request(path, { method = "GET", body } = {}) {
  if (typeof path !== "string" || !path.startsWith(API_PREFIX + "/")) {
    throw new TypeError("Invalid account API path");
  }

  const headers = { Accept: "application/json" };
  const options = {
    method,
    headers,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000)
  };

  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(body);
  }

  const response = await fetch(path, options);
  let payload;

  try {
    payload = await response.json();
  } catch {
    throw new AccountApiError("서버 응답을 확인할 수 없습니다.", response.status, "invalid_response");
  }

  if (!response.ok) {
    const code = typeof payload?.error === "string" ? payload.error : "request_failed";
    throw new AccountApiError("계정 요청을 처리하지 못했습니다.", response.status, code);
  }

  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    throw new AccountApiError("서버 응답 형식이 올바르지 않습니다.", response.status, "invalid_response");
  }

  return payload;
}

export function getSession() {
  return request(`${API_PREFIX}/session`);
}

export function getPreferences() {
  return request(`${API_PREFIX}/preferences`);
}

export function updatePreferences(preferences) {
  if (!preferences || typeof preferences !== "object" || Array.isArray(preferences)) {
    throw new TypeError("Preferences must be an object");
  }
  const allowed = ["notifications_enabled", "product_enabled", "raffle_enabled", "tournament_enabled", "official_event_enabled"];
  const keys = Object.keys(preferences);
  if (!keys.length || keys.some(key => !allowed.includes(key)) ||
      keys.some(key => typeof preferences[key] !== "boolean")) {
    throw new TypeError("Invalid notification preferences");
  }
  // Any preference change may affect eligibility; require a fresh server preflight.
  clearPreparedPushNotifications();
  return request(`${API_PREFIX}/preferences`, { method: "POST", body: preferences });
}

export function getConsents() {
  return request(`${API_PREFIX}/consents`);
}

export function getDeliveries(limit = 20) {
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    throw new TypeError("Delivery limit must be an integer from 1 to 50");
  }
  return request(`${API_PREFIX}/deliveries?limit=${limit}`);
}

export function saveConsents({ acceptTerms, acceptPrivacy, acceptNotifications }) {
  if (acceptTerms !== true || acceptPrivacy !== true || typeof acceptNotifications !== "boolean") {
    throw new TypeError("Required consent is missing");
  }
  // A consent update invalidates any preflight made under the previous consent state.
  clearPreparedPushNotifications();
  return request(`${API_PREFIX}/consents`, {
    method: "POST",
    body: {
      accept_terms: true,
      accept_privacy: true,
      accept_notifications: acceptNotifications
    }
  });
}

export function withdrawNotificationConsent() {
  clearPreparedPushNotifications();
  return request(`${API_PREFIX}/consents/notification/withdraw`, { method: "POST", body: {} });
}

export function logout() {
  clearPreparedPushNotifications();
  return request(`${API_PREFIX}/logout`, { method: "POST", body: {} });
}

export function deleteAccount() {
  clearPreparedPushNotifications();
  return request(`${API_PREFIX}/account/delete`, {
    method: "POST",
    body: { confirm: "DELETE" }
  });
}
