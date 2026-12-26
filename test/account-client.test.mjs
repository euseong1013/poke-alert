import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AccountApiError,
  getSession,
  getPreferences,
  updatePreferences,
  getConsents,
  getDeliveries,
  saveConsents,
  withdrawNotificationConsent,
  logout,
  deleteAccount
} from "../docs/account-client.js";
import { preparePushNotifications, enablePushNotifications } from "../docs/push-client.js";

const originalFetch = globalThis.fetch;
const calls = [];

function mockFetch(response, status = 200) {
  calls.length = 0;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => response
    };
  };
}

test.afterEach(() => {
  globalThis.fetch = originalFetch;
  calls.length = 0;
});

test("세션·설정·동의 조회는 같은 출처 쿠키와 캐시 금지를 사용한다", async () => {
  mockFetch({ authenticated: false });
  await getSession();
  assert.equal(calls[0].url, "/api/v1/session");
  assert.equal(calls[0].options.credentials, "same-origin");
  assert.equal(calls[0].options.cache, "no-store");
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.equal(calls[0].options.method, "GET");

  mockFetch({ preferences: { notifications_enabled: 1, product_enabled: 1, raffle_enabled: 1 } });
  await getPreferences();
  assert.equal(calls[0].url, "/api/v1/preferences");

  mockFetch({ consents: [] });
  await getConsents();
  assert.equal(calls[0].url, "/api/v1/consents");

  mockFetch({ deliveries: [] });
  await getDeliveries();
  assert.equal(calls[0].url, "/api/v1/deliveries?limit=20");
  await getDeliveries(50);
  assert.equal(calls.at(-1).url, "/api/v1/deliveries?limit=50");
  assert.throws(() => getDeliveries(0), TypeError);
  assert.throws(() => getDeliveries(51), TypeError);
  assert.throws(() => getDeliveries("20"), TypeError);
});

test("알림 설정은 허용된 boolean 필드만 전송한다", async () => {
  mockFetch({ preferences: { notifications_enabled: 0, product_enabled: 1, raffle_enabled: 1 } });
  await updatePreferences({ notifications_enabled: false, tournament_enabled: true, official_event_enabled: true });
  assert.equal(calls[0].options.method, "POST");
  assert.deepEqual(JSON.parse(calls[0].options.body), { notifications_enabled: false, tournament_enabled: true, official_event_enabled: true });
  assert.equal(calls[0].options.headers["Content-Type"], "application/json");
  assert.throws(() => updatePreferences({ admin: true }), TypeError);
  assert.throws(() => updatePreferences({ product_enabled: "yes" }), TypeError);
});

test("필수 약관 동의와 선택 알림 동의를 분리해 전송한다", async () => {
  mockFetch({ saved: true });
  await saveConsents({ acceptTerms: true, acceptPrivacy: true, acceptNotifications: false });
  assert.deepEqual(JSON.parse(calls[0].options.body), {
    accept_terms: true,
    accept_privacy: true,
    accept_notifications: false
  });
  assert.throws(() => saveConsents({
    acceptTerms: false, acceptPrivacy: true, acceptNotifications: true
  }), TypeError);
});

test("알림 동의 철회·로그아웃·회원 탈퇴는 정확한 API만 호출한다", async () => {
  mockFetch({ withdrawn: true });
  await withdrawNotificationConsent();
  assert.equal(calls[0].url, "/api/v1/consents/notification/withdraw");

  mockFetch({ logged_out: true });
  await logout();
  assert.equal(calls[0].url, "/api/v1/logout");

  mockFetch({ account_deleted: true });
  await deleteAccount();
  assert.equal(calls[0].url, "/api/v1/account/delete");
  assert.deepEqual(JSON.parse(calls[0].options.body), { confirm: "DELETE" });
});

test("API 오류 코드를 안전하게 전달하고 잘못된 JSON은 실패 처리한다", async () => {
  mockFetch({ error: "unauthorized" }, 401);
  await assert.rejects(
    () => getPreferences(),
    error => error instanceof AccountApiError && error.status === 401 && error.code === "unauthorized"
  );

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => { throw new Error("bad json"); }
  });
  await assert.rejects(() => getSession(), error =>
    error instanceof AccountApiError && error.code === "invalid_response"
  );
});


test("로그아웃·알림 동의 변경·탈퇴는 준비된 푸시 권한 단계를 무효화한다", async () => {
  const names = ["navigator", "window", "Notification"];
  const descriptors = new Map(names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  let permissionCalls = 0;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true, value: { serviceWorker: {} },
  });
  Object.defineProperty(globalThis, "window", {
    configurable: true, value: { PushManager: {}, Notification: true },
  });
  Object.defineProperty(globalThis, "Notification", {
    configurable: true, value: {
      async requestPermission() { permissionCalls++; return "granted"; },
    },
  });

  try {
    const publicKey = "BAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    globalThis.fetch = async url => ({
      ok: true,
      status: 200,
      async json() {
        return url === "/api/v1/push/public-key" ? { public_key: publicKey } : { saved: true };
      },
    });

    const invalidators = [
      () => logout(),
      () => withdrawNotificationConsent(),
      () => updatePreferences({ notifications_enabled: false }),
      () => updatePreferences({ notifications_enabled: true }),
      () => updatePreferences({ product_enabled: false }),
      () => saveConsents({ acceptTerms: true, acceptPrivacy: true, acceptNotifications: false }),
      () => saveConsents({ acceptTerms: true, acceptPrivacy: true, acceptNotifications: true }),
      () => deleteAccount(),
    ];
    for (const invalidate of invalidators) {
      await preparePushNotifications();
      await invalidate();
      await assert.rejects(enablePushNotifications(), /서버 동의 확인/);
    }
    assert.equal(permissionCalls, 0);
  } finally {
    for (const name of names) {
      const descriptor = descriptors.get(name);
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
});
