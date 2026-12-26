import test from "node:test";
import assert from "node:assert/strict";
import {
  encryptWebPushPayload, decryptSubscription, sendWebPush, __test,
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
  const signatureBytes = Buffer.from(signature, "base64url");
  assert.equal(signatureBytes.length, 64);
  const publicKey = await crypto.subtle.importKey(
    "raw", material.publicRaw, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"],
  );
  assert.equal(await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" }, publicKey, signatureBytes,
    new TextEncoder().encode(`${header}.${claims}`),
  ), true);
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
  assert.equal(request.options.redirect, "error");
  assert.equal(request.options.headers["Content-Encoding"], "aes128gcm");
  assert.equal(request.options.headers.TTL, "86400");
  assert.ok(request.options.signal instanceof AbortSignal);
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

test("sendWebPush does not follow provider redirects", async () => {
  const subscription = await subscriptionFixture();
  const material = await keyMaterial();
  const env = {
    VAPID_PUBLIC_KEY: encode(material.publicRaw),
    VAPID_PRIVATE_KEY: encode(material.privateRaw),
    VAPID_SUBJECT: "mailto:admin@example.test",
  };
  let redirectMode;
  const result = await sendWebPush(subscription, "hello", env, async (_url, options) => {
    redirectMode = options.redirect;
    if (options.redirect === "error") throw new TypeError("redirect blocked");
    return new Response(null, { status: 302, headers: { Location: "https://attacker.example/collect" } });
  });
  assert.equal(redirectMode, "error");
  assert.deepEqual(result, { status: "retry", code: "push_transport_error" });
});

test("sendWebPush retries when a timed provider request fails", async () => {
  const subscription = await subscriptionFixture();
  const material = await keyMaterial();
  const env = {
    VAPID_PUBLIC_KEY: encode(material.publicRaw),
    VAPID_PRIVATE_KEY: encode(material.privateRaw),
    VAPID_SUBJECT: "mailto:admin@example.test",
  };
  let signal;
  const result = await sendWebPush(subscription, "hello", env, async (_url, options) => {
    signal = options.signal;
    throw new Error("network timeout");
  });
  assert.ok(signal instanceof AbortSignal);
  assert.deepEqual(result, { status: "retry", code: "push_transport_error" });
});

test("sendWebPush fails closed when VAPID configuration is missing", async () => {
  const subscription = await subscriptionFixture();
  const result = await sendWebPush(subscription, "hello", {});
  assert.deepEqual(result, { status: "retry", code: "vapid_not_configured" });
});

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

async function expand(prk, info, length) {
  let previous = new Uint8Array(0);
  const blocks = [];
  for (let i = 1; blocks.length * 32 < length; i++) {
    previous = await hmac(prk, Buffer.concat([previous, info, new Uint8Array([i])]));
    blocks.push(previous);
  }
  return new Uint8Array(Buffer.concat(blocks).slice(0, length));
}

test("Web Push encrypted record can be decrypted by the subscriber using RFC 8291 derivation", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"],
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  const subscription = {
    endpoint: "https://fcm.googleapis.com/fcm/send/test-token",
    keys: { p256dh: encode(publicRaw), auth: encode(auth) },
  };
  const payload = { title: "POKÉ ALERT", body: "새 소식" };
  const encrypted = await encryptWebPushPayload(subscription, payload, {});
  const serverPublic = await crypto.subtle.importKey(
    "raw", encrypted.serverPublic, { name: "ECDH", namedCurve: "P-256" }, false, [],
  );
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: serverPublic }, pair.privateKey, 256,
  ));
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"), Buffer.from(publicRaw), Buffer.from(encrypted.serverPublic),
  ]);
  const authPrk = await hmac(auth, shared);
  const ikm = await expand(authPrk, keyInfo, 32);
  const prk = await hmac(encrypted.salt, ikm);
  const cek = await expand(prk, Buffer.from("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await expand(prk, Buffer.from("Content-Encoding: nonce\0"), 12);
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["decrypt"]);
  const plaintext = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, encrypted.ciphertext,
  ));
  assert.equal(plaintext.at(-1), 2);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(plaintext.slice(0, -1))), payload);
});

test("encrypted stored subscription is bound to its user and key version", async () => {
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const env = { PUSH_ENCRYPTION_KEY: encode(keyBytes), PUSH_ENCRYPTION_KEY_VERSION: "3" };
  const userId = "user-abc";
  const endpointHash = "b".repeat(64);
  const subscription = await subscriptionFixture();
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const aad = new TextEncoder().encode(`${userId}:${endpointHash}:3`);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad }, key,
    new TextEncoder().encode(JSON.stringify(subscription)),
  );
  const record = {
    endpoint_hash: endpointHash,
    payload_iv: encode(iv),
    payload_ciphertext: encode(new Uint8Array(ciphertext)),
    encryption_key_version: 3,
  };
  assert.deepEqual(await decryptSubscription(record, env, userId), subscription);
  await assert.rejects(decryptSubscription(record, env, "different-user"));
  await assert.rejects(decryptSubscription({ ...record, encryption_key_version: 2 }, env, userId),
    /push_key_version_unavailable/);
});

test("RFC 8291 Appendix A key derivation matches the published CEK and nonce", async () => {
  const decode = value => Buffer.from(value, "base64url");
  const shared = decode("kyrL1jIIOHEzg3sM2ZWRHDRB62YACZhhSlknJ672kSs");
  const auth = decode("BTBZMqHH6r4Tts7J_aSIgg");
  const userPublic = decode(
    "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  );
  const serverPublic = decode(
    "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  );
  const salt = decode("DGv6ra1nlYgDCS1FRnbzlw");
  const { cek, nonce } = await __test.deriveEncryptionKeys(
    shared, auth, userPublic, serverPublic, salt,
  );
  assert.equal(encode(cek), "oIhVW04MRdy2XN9CiKLxTg");
  assert.equal(encode(nonce), "4h_95klXJ5E_qnoN");
});
