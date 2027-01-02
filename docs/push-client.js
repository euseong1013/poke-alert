const PUSH_API = Object.freeze({
  publicKey: "/api/v1/push/public-key",
  subscriptions: "/api/v1/push/subscriptions",
  revoke: "/api/v1/push/subscriptions/revoke",
});

let preparedPublicKey = null;
let preflightGeneration = 0;

/** Invalidate any prepared permission step after logout or consent changes. */
export function clearPreparedPushNotifications() {
  preflightGeneration++;
  preparedPublicKey = null;
}

function decodeApplicationServerKey(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("푸시 공개 키 형식이 올바르지 않습니다.");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

function sameApplicationServerKey(subscription, publicKey) {
  const current = subscription?.options?.applicationServerKey;
  if (!current) return false;
  const expected = decodeApplicationServerKey(publicKey);
  const actual = new Uint8Array(current);
  return actual.length === expected.length &&
    actual.every((byte, index) => byte === expected[index]);
}

async function revokeServerSubscription(endpoint) {
  const response = await fetch(PUSH_API.revoke, {
    method: "POST",
    credentials: "same-origin",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ endpoint }),
  });
  await readJson(response);
}

async function readJson(response) {
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(body.error || "푸시 설정을 처리하지 못했습니다.");
    error.status = response.status;
    throw error;
  }
  return body;
}

/**
 * Check login and server-side consent before presenting the browser permission step.
 * Call this after the user has chosen to configure notifications; it never prompts.
 */
export async function preparePushNotifications() {
  // A failed re-check must never leave an earlier successful preflight usable.
  const generation = ++preflightGeneration;
  preparedPublicKey = null;
  const keyResponse = await fetch(PUSH_API.publicKey, {
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  const { public_key: publicKey } = await readJson(keyResponse);
  if (generation !== preflightGeneration) {
    throw new Error("푸시 동의 확인이 새 요청으로 대체되었습니다.");
  }
  if (!publicKey) throw new Error("푸시 공개 키가 설정되지 않았습니다.");
  preparedPublicKey = publicKey;
  return { ready: true };
}

/**
 * Call only from a fresh user action after preparePushNotifications() succeeds.
 * This function is deliberately never invoked automatically on page load.
 */
export async function enablePushNotifications() {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) ||
      !("Notification" in window)) {
    throw new Error("이 브라우저는 웹 알림을 지원하지 않습니다.");
  }
  if (!preparedPublicKey) {
    throw new Error("브라우저 알림 권한을 요청하기 전에 서버 동의 확인이 필요합니다.");
  }
  const publicKey = preparedPublicKey;
  clearPreparedPushNotifications();
  const permission = await Notification.requestPermission();
  if (permission !== "granted") {
    throw new Error("브라우저 알림 권한이 허용되지 않았습니다.");
  }

  const registration = await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
  await navigator.serviceWorker.ready;

  let subscription = await registration.pushManager.getSubscription();
  if (subscription && !sameApplicationServerKey(subscription, publicKey)) {
    // VAPID key rotation invalidates old subscriptions. Revoke the old server
    // record before removing it locally, so a failed revoke remains recoverable.
    await revokeServerSubscription(subscription.endpoint);
    const unsubscribed = await subscription.unsubscribe();
    if (!unsubscribed) {
      throw new Error("기존 브라우저 알림 구독을 갱신하지 못했습니다.");
    }
    subscription = null;
  }
  if (!subscription) {
    subscription = await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(publicKey),
    });
  }

  try {
    const response = await fetch(PUSH_API.subscriptions, {
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(subscription.toJSON()),
    });
    await readJson(response);
    return { enabled: true };
  } catch (error) {
    await subscription.unsubscribe().catch(() => false);
    throw error;
  }
}

/** Revoke the server record and browser subscription after an explicit user action. */
export async function disablePushNotifications() {
  clearPreparedPushNotifications();
  if (!("serviceWorker" in navigator)) return { disabled: true, found: false };

  const registration = await navigator.serviceWorker.getRegistration("/");
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return { disabled: true, found: false };

  const endpoint = subscription.endpoint;
  let serverError = null;
  try {
    const response = await fetch(PUSH_API.revoke, {
      method: "POST",
      credentials: "same-origin",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ endpoint }),
    });
    await readJson(response);
  } catch (error) {
    serverError = error;
  }

  if (serverError) {
    const error = new Error("서버에서 브라우저 알림 구독을 해제하지 못했습니다. 연결 상태를 확인한 뒤 다시 시도해 주세요.");
    error.cause = serverError;
    throw error;
  }

  const unsubscribed = await subscription.unsubscribe();
  if (!unsubscribed) {
    throw new Error("브라우저 알림 구독을 해제하지 못했습니다.");
  }
  return { disabled: true, found: true };
}
