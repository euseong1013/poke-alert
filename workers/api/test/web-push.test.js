import test from "node:test";
import assert from "node:assert/strict";
import {
  encryptWebPushPayload, sendWebPush, __test,
} from "../src/web-push.js";

const encode = bytes => Buffer.from(bytes).toString("base64url");

async function keyMaterial() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"],
  );
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  return { publicRaw, privateRaw: Buffer.from(jwk.d, "base64url") };
}

async function subscriptionFixture() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"],
  );
  return {
    endpoint: "https://fcm.googleapis.com/fcm/send/test-token",
    keys: {
      p256dh: encode(new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey))),
      auth: encode(crypto.getRandomValues(new Uint8Array(16))),
    },
  };
}

test("Web Push payload uses RFC 8291 aes128gcm record framing", async () => {
  const subscription = await subscriptionFixture();
  const encrypted = await encryptWebPushPayload(subscription, {
    title: "새 카드 소식", body: "공식 소식을 확인해 보세요.",
  }, {});
  assert.equal(encrypted.salt.length, 16);
  assert.equal(encrypted.serverPublic.length, 65);
  assert.equal(encrypted.serverPublic[0], 4);
  assert.ok(encrypted.ciphertext.length > 16);
  assert.equal(encrypted.body.length, 16 + 4 + 1 + 65 + encrypted.ciphertext.length);
  assert.deepEqual([...encrypted.body.slice(0, 16)], [...encrypted.salt]);
  assert.deepEqual([...encrypted.body.slice(20, 21)], [65]);
});

test("Web Push rejects non-approved endpoints and malformed receiver keys", async () => {
  const subscription = await subscriptionFixture();
  await assert.rejects(
    encryptWebPushPayload({ ...subscription, endpoint: "https://attacker.example/send" }, "x", {}),
    /invalid_subscription/,
  );
  await assert.rejects(
    encryptWebPushPayload({ ...subscription, keys: { p256dh: "bad", auth: "bad" } }, "x", {}),
    /invalid_subscription_keys/,
  );
});

test("VAPID JWT contains the push service audience and bounded expiry", async () => {
  const material = await keyMaterial();
  const env = {
    VAPID_PUBLIC_KEY: encode(material.publicRaw),
    VAPID_PRIVATE_KEY: encode(material.privateRaw),
    VAPID_SUBJECT: "mailto:admin@example.test",
  };
  const token = await __test.makeVapidToken(
    "https://fcm.googleapis.com/fcm/send/token", env, 1_800_000_000_000,
  );
  const [header, claims, signature] = token.split(".");
  assert.deepEqual(JSON.parse(Buffer.from(header, "base64url").toString()), {
    typ: "JWT", alg: "ES256",
  });
  const decoded = JSON.parse(Buffer.from(claims, "base64url").toString());
  assert.equal(decoded.aud, "https://fcm.googleapis.com");
  assert.equal(decoded.sub, "mailto:admin@example.test");
  assert.equal(decoded.exp, 1_800_000_000 + 12 * 60 * 60);
  assert.equal(Buffer.from(signature, "base64url").length, 64);
});

test("sendWebPush reports success without exposing provider response content", async () => {
  const subscription = await subscriptionFixture();
  const material = await keyMaterial();
  const env = {
    VAPID_PUBLIC_KEY: encode(material.publicRaw),
    VAPID_PRIVATE_KEY: encode(material.privateRaw),
    VAPID_SUBJECT: "mailto:admin@example.test",
  };
  let request;
  const result = await sendWebPush(subscription, { title: "테스트", body: "소식" }, env,
    async (url, options) => {
      request = { url, options };
      return new Response(null, { status: 201 });
    });
  assert.deepEqual(result, { status: "sent" });
  assert.equal(request.options.method, "POST");
  assert.equal(request.options.headers["Content-Encoding"], "aes128gcm");
  assert.equal(request.options.headers.TTL, "86400");
  assert.ok(request.options.body instanceof Uint8Array);
});

test("sendWebPush classifies expired, throttled and provider failures", async () => {
  const subscription = await subscriptionFixture();
  const material = await keyMaterial();
  const env = {
    VAPID_PUBLIC_KEY: encode(material.publicRaw),
    VAPID_PRIVATE_KEY: encode(material.privateRaw),
    VAPID_SUBJECT: "mailto:admin@example.test",
  };
  for (const [httpStatus, expected] of [
    [404, "expired"], [410, "expired"], [429, "retry"], [503, "retry"], [400, "failed"],
  ]) {
    const result = await sendWebPush(subscription, "hello", env,
      async () => new Response(null, { status: httpStatus }));
    assert.equal(result.status, expected);
    assert.equal(result.code, String(httpStatus));
  }
});

test("sendWebPush fails closed when VAPID configuration is missing", async () => {
  const subscription = await subscriptionFixture();
  const result = await sendWebPush(subscription, "hello", {});
  assert.deepEqual(result, { status: "retry", code: "vapid_not_configured" });
});
