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
