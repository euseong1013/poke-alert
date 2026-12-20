import test from "node:test";
import assert from "node:assert/strict";
import { clearPreparedPushNotifications, disablePushNotifications, enablePushNotifications, preparePushNotifications } from "../docs/push-client.js";

const names = ["navigator", "window", "Notification", "fetch"];
const original = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
let permissionCalls = 0;

function setGlobal(name, value) {
  Object.defineProperty(globalThis, name, {
    configurable: true,
    enumerable: true,
    writable: true,
    value,
  });
}

function restoreGlobals() {
  for (const name of names) {
    const descriptor = original.get(name);
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
}

test.afterEach(() => {
  clearPreparedPushNotifications();
  restoreGlobals();
  permissionCalls = 0;
});

test("loading the push client never requests browser notification permission", () => {
  assert.equal(permissionCalls, 0);
});

test("browser permission requires a successful server preflight and a fresh user action", async () => {
  setGlobal("navigator", { serviceWorker: {} });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", {
    async requestPermission() {
      permissionCalls++;
      return "granted";
    },
  });
  await assert.rejects(enablePushNotifications(), /서버 동의 확인/);
  assert.equal(permissionCalls, 0);
});

test("successful preflight is followed by a user-triggered permission request and subscription", async () => {
  const publicKey = "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const calls = [];
  let registered = false;
  let subscribed = false;
  const subscription = {
    toJSON() { return { endpoint: "https://fcm.googleapis.com/fcm/send/test", keys: { p256dh: "key", auth: "auth" } }; },
    async unsubscribe() { return true; },
  };
  setGlobal("navigator", {
    serviceWorker: {
      async register() {
        registered = true;
        return { pushManager: {
          async getSubscription() { return null; },
          async subscribe() { subscribed = true; return subscription; },
        } };
      },
      ready: Promise.resolve(),
    },
  });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", {
    async requestPermission() { permissionCalls++; return "granted"; },
  });
  setGlobal("fetch", async (url, options) => {
    calls.push({ url, options });
    return {
      ok: true,
      status: 200,
      async json() {
        return url === "/api/v1/push/public-key" ? { public_key: publicKey } : { saved: true };
      },
    };
  });

  await preparePushNotifications();
  assert.equal(permissionCalls, 0);
  assert.equal(registered, false);
  const result = await enablePushNotifications();
  assert.deepEqual(result, { enabled: true });
  assert.equal(permissionCalls, 1);
  assert.equal(registered, true);
  assert.equal(subscribed, true);
  assert.deepEqual(calls.map(call => call.url), [
    "/api/v1/push/public-key",
    "/api/v1/push/subscriptions",
  ]);
  assert.ok(calls.every(call => call.options.signal instanceof AbortSignal));
  assert.ok(calls.every(call => call.options.redirect === "error"));
});

test("VAPID key rotation revokes the old server subscription before replacing it", async () => {
  const oldKey = "B" + "A".repeat(86);
  const newKey = "C" + "A".repeat(86);
  const oldBytes = Uint8Array.from(atob(oldKey + "=".repeat((4 - oldKey.length % 4) % 4)), c => c.charCodeAt(0));
  const calls = [];
  let unsubscribed = false;
  let subscribedWith;
  const oldSubscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/old",
    options: { applicationServerKey: oldBytes.buffer },
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: "old-key", auth: "old-auth" } }; },
    async unsubscribe() { unsubscribed = true; return true; },
  };
  const newSubscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/new",
    toJSON() { return { endpoint: this.endpoint, keys: { p256dh: "new-key", auth: "new-auth" } }; },
    async unsubscribe() { return true; },
  };
  setGlobal("navigator", {
    serviceWorker: {
      async register() {
        return { pushManager: {
          async getSubscription() { return oldSubscription; },
          async subscribe(options) {
            assert.equal(unsubscribed, true);
            subscribedWith = Array.from(options.applicationServerKey);
            return newSubscription;
          },
        } };
      },
      ready: Promise.resolve(),
    },
  });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", { async requestPermission() { permissionCalls++; return "granted"; } });
  setGlobal("fetch", async (url, options) => {
    calls.push({ url, options });
    return { ok: true, status: 200, async json() {
      return url === "/api/v1/push/public-key" ? { public_key: newKey } : { revoked: true, saved: true };
    } };
  });

  await preparePushNotifications();
  await enablePushNotifications();
  assert.deepEqual(calls.map(call => call.url), [
    "/api/v1/push/public-key",
    "/api/v1/push/subscriptions/revoke",
    "/api/v1/push/subscriptions",
  ]);
  assert.deepEqual(JSON.parse(calls[1].options.body), { endpoint: oldSubscription.endpoint });
  assert.equal(calls[1].options.redirect, "error");
  assert.deepEqual(subscribedWith, Array.from(Uint8Array.from(
    atob(newKey + "=".repeat((4 - newKey.length % 4) % 4)),
    c => c.charCodeAt(0),
  )));
});

test("VAPID key rotation keeps the old subscription when server revocation fails", async () => {
  const oldKey = "B" + "A".repeat(86);
  const newKey = "C" + "A".repeat(86);
  const oldBytes = Uint8Array.from(atob(oldKey + "=".repeat((4 - oldKey.length % 4) % 4)), c => c.charCodeAt(0));
  let unsubscribed = false;
  let subscribeCalls = 0;
  const oldSubscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/old",
    options: { applicationServerKey: oldBytes.buffer },
    async unsubscribe() { unsubscribed = true; return true; },
  };
  setGlobal("navigator", {
    serviceWorker: {
      async register() {
        return { pushManager: {
          async getSubscription() { return oldSubscription; },
          async subscribe() { subscribeCalls++; return oldSubscription; },
        } };
      },
      ready: Promise.resolve(),
    },
  });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", { async requestPermission() { permissionCalls++; return "granted"; } });
  setGlobal("fetch", async url => url === "/api/v1/push/public-key"
    ? { ok: true, status: 200, async json() { return { public_key: newKey }; } }
    : { ok: false, status: 503, async json() { return { error: "temporarily_unavailable" }; } });

  await preparePushNotifications();
  await assert.rejects(enablePushNotifications(), /temporarily_unavailable/);
  assert.equal(unsubscribed, false);
  assert.equal(subscribeCalls, 0);
});

test("a failed repeated preflight clears an earlier successful authorization", async () => {
  const publicKey = "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  let preflightCalls = 0;
  setGlobal("navigator", { serviceWorker: {} });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", {
    async requestPermission() { permissionCalls++; return "granted"; },
  });
  setGlobal("fetch", async () => {
    preflightCalls++;
    return preflightCalls === 1
      ? { ok: true, status: 200, async json() { return { public_key: publicKey }; } }
      : { ok: false, status: 403, async json() { return { error: "notification_consent_required" }; } };
  });

  await preparePushNotifications();
  await assert.rejects(preparePushNotifications(), /notification_consent_required/);
  await assert.rejects(enablePushNotifications(), /서버 동의 확인/);
  assert.equal(permissionCalls, 0);
  assert.equal(preflightCalls, 2);
});

test("server-side consent preflight fails before the browser permission prompt", async () => {
  setGlobal("navigator", { serviceWorker: {} });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", {
    async requestPermission() {
      permissionCalls++;
      return "granted";
    },
  });
  let requestOptions;
  setGlobal("fetch", async (_url, options) => {
    requestOptions = options;
    return {
      ok: false,
      status: 403,
      async json() { return { error: "notification_consent_required" }; },
    };
  });

  await assert.rejects(
    preparePushNotifications(),
    error => error.message === "notification_consent_required" && error.status === 403,
  );
  assert.equal(permissionCalls, 0);
  assert.equal(requestOptions.credentials, "same-origin");
  assert.equal(requestOptions.redirect, "error");
  assert.ok(requestOptions.signal instanceof AbortSignal);
});


test("a newer preflight supersedes an older request that resolves later", async () => {
  const olderKey = "B" + "A".repeat(86);
  const newerKey = "C" + "A".repeat(86);
  let resolveOlder;
  let preflightCalls = 0;
  let usedApplicationKey;
  setGlobal("navigator", {
    serviceWorker: {
      async register() {
        return {
          pushManager: {
            async getSubscription() { return null; },
            async subscribe(options) {
              usedApplicationKey = options.applicationServerKey;
              return {
                toJSON() { return { endpoint: "https://fcm.googleapis.com/fcm/send/race", keys: { p256dh: "key", auth: "auth" } }; },
                async unsubscribe() { return true; },
              };
            },
          },
        };
      },
      ready: Promise.resolve(),
    },
  });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", { async requestPermission() { permissionCalls++; return "granted"; } });
  setGlobal("fetch", url => {
    if (url === "/api/v1/push/subscriptions") {
      return Promise.resolve({ ok: true, status: 200, async json() { return { saved: true }; } });
    }
    preflightCalls++;
    if (preflightCalls === 1) {
      return new Promise(resolve => { resolveOlder = resolve; });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      async json() { return { public_key: newerKey }; },
    });
  });

  const older = preparePushNotifications();
  await preparePushNotifications();
  resolveOlder({
    ok: true,
    status: 200,
    async json() { return { public_key: olderKey }; },
  });
  await assert.rejects(older, /새 요청으로 대체/);
  await enablePushNotifications();
  assert.equal(permissionCalls, 1);
  assert.deepEqual(
    Array.from(usedApplicationKey),
    Array.from(Uint8Array.from(atob(newerKey + "=".repeat((4 - newerKey.length % 4) % 4)), c => c.charCodeAt(0))),
  );
});

test("explicit invalidation clears a prepared permission step", async () => {
  setGlobal("navigator", { serviceWorker: {} });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", { async requestPermission() { permissionCalls++; return "granted"; } });
  const publicKey = "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  setGlobal("fetch", async () => ({
    ok: true,
    status: 200,
    async json() { return { public_key: publicKey }; },
  }));
  await preparePushNotifications();
  clearPreparedPushNotifications();
  await assert.rejects(enablePushNotifications(), /서버 동의 확인/);
});


test("disabling notifications invalidates a prepared permission step", async () => {
  setGlobal("navigator", { serviceWorker: { async getRegistration() { return null; } } });
  setGlobal("window", { PushManager: {}, Notification: true });
  setGlobal("Notification", { async requestPermission() { permissionCalls++; return "granted"; } });
  const publicKey = "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  setGlobal("fetch", async () => ({
    ok: true,
    status: 200,
    async json() { return { public_key: publicKey }; },
  }));
  await preparePushNotifications();
  await disablePushNotifications();
  await assert.rejects(enablePushNotifications(), /서버 동의 확인/);
  assert.equal(permissionCalls, 0);
});

test("failed server revocation preserves the local subscription so disable can be retried", async () => {
  let unsubscribed = false;
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/retry",
    async unsubscribe() { unsubscribed = true; return true; },
  };
  setGlobal("navigator", {
    serviceWorker: {
      async getRegistration() {
        return { pushManager: { async getSubscription() { return subscription; } } };
      },
    },
  });
  setGlobal("fetch", async () => ({
    ok: false,
    status: 503,
    async json() { return { error: "temporarily_unavailable" }; },
  }));

  await assert.rejects(disablePushNotifications(), /서버에서 브라우저 알림 구독을 해제하지 못했습니다/);
  assert.equal(unsubscribed, false);
});
