import test from "node:test";
import assert from "node:assert/strict";
import { enablePushNotifications, preparePushNotifications } from "../docs/push-client.js";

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
