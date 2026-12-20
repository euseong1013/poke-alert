const PUSH_ENDPOINT_HOSTS = new Set([
  "fcm.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
]);

function decode(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value) || value.length % 4 === 1) {
    throw new Error("invalid_base64url");
  }
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const binary = atob(normalized + "=".repeat((4 - normalized.length % 4) % 4));
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function encode(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function concat(...arrays) {
  const length = arrays.reduce((sum, item) => sum + item.length, 0);
  const result = new Uint8Array(length);
  let offset = 0;
  for (const item of arrays) { result.set(item, offset); offset += item.length; }
  return result;
}

async function hmac(keyBytes, data) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, data));
}

async function hkdfExpand(prk, info, length) {
  const blocks = [];
  let previous = new Uint8Array(0);
  let total = 0;
  for (let counter = 1; total < length; counter++) {
    previous = await hmac(prk, concat(previous, info, new Uint8Array([counter])));
    blocks.push(previous);
    total += previous.length;
  }
  return concat(...blocks).slice(0, length);
}

async function deriveEncryptionKeys(shared, authSecret, userPublic, serverPublic, salt) {
  const keyInfo = concat(
    new TextEncoder().encode("WebPush: info\0"), userPublic, serverPublic,
  );
  const authPrk = await hmac(authSecret, shared);
  const ikm = await hkdfExpand(authPrk, keyInfo, 32);
  const prk = await hmac(salt, ikm);
  const cek = await hkdfExpand(prk, new TextEncoder().encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdfExpand(prk, new TextEncoder().encode("Content-Encoding: nonce\0"), 12);
  return { cek, nonce };
}

function validEndpoint(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      (PUSH_ENDPOINT_HOSTS.has(url.hostname) || url.hostname.endsWith(".notify.windows.com")) &&
      !url.username && !url.password && !url.port && value.length <= 2048;
  } catch { return false; }
}

export async function decryptSubscription(record, env, userId) {
  const keyBytes = decode(env.PUSH_ENCRYPTION_KEY || "");
  const version = Number(env.PUSH_ENCRYPTION_KEY_VERSION || 1);
  if (keyBytes.length !== 32 || !Number.isSafeInteger(version) || version < 1 ||
      Number(record.encryption_key_version) !== version) throw new Error("push_key_version_unavailable");
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const iv = decode(record.payload_iv);
  const endpointHash = record.endpoint_hash;
  const aad = new TextEncoder().encode(`${userId}:${endpointHash}:${version}`);
  const ciphertext = decode(record.payload_ciphertext);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv, additionalData: aad }, key, ciphertext);
  const subscription = JSON.parse(new TextDecoder().decode(plain));
  if (!validEndpoint(subscription.endpoint)) throw new Error("invalid_push_endpoint");
  return subscription;
}

async function makeVapidToken(endpoint, env, now = Date.now()) {
  const publicKey = decode(env.VAPID_PUBLIC_KEY || "");
  const privateKey = decode(env.VAPID_PRIVATE_KEY || "");
  const subject = env.VAPID_SUBJECT || "";
  if (publicKey.length !== 65 || publicKey[0] !== 4 || privateKey.length !== 32 ||
      !/^(mailto:|https:\/\/)/.test(subject)) throw new Error("vapid_not_configured");
  const x = encode(publicKey.slice(1, 33));
  const y = encode(publicKey.slice(33, 65));
  const d = encode(privateKey);
  const key = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", x, y, d, ext: true,
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const audience = new URL(endpoint).origin;
  const header = encode(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = encode(new TextEncoder().encode(JSON.stringify({
    aud: audience, exp: Math.floor(now / 1000) + 12 * 60 * 60, sub: subject,
  })));
  const input = `${header}.${claims}`;
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(input),
  ));
  if (signature.length !== 64) throw new Error("invalid_vapid_signature");
  return `${input}.${encode(signature)}`;
}

export async function encryptWebPushPayload(subscription, payload, env) {
  if (!subscription || !validEndpoint(subscription.endpoint) ||
      !subscription.keys || typeof subscription.keys.p256dh !== "string" ||
      typeof subscription.keys.auth !== "string") throw new Error("invalid_subscription");
  const userPublic = decode(subscription.keys.p256dh);
  const authSecret = decode(subscription.keys.auth);
  if (userPublic.length !== 65 || userPublic[0] !== 4 || authSecret.length !== 16) {
    throw new Error("invalid_subscription_keys");
  }

  const recipientKey = await crypto.subtle.importKey(
    "raw", userPublic, { name: "ECDH", namedCurve: "P-256" }, false, [],
  );
  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"],
  );
  const shared = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: recipientKey }, ephemeral.privateKey, 256,
  ));
  const serverPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const { cek, nonce } = await deriveEncryptionKeys(shared, authSecret, userPublic, serverPublic, salt);

  const data = typeof payload === "string" ? payload : JSON.stringify(payload);
  const plaintext = concat(new TextEncoder().encode(data), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek, "AES-GCM", false, ["encrypt"]);
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, plaintext,
  ));
  const rs = new Uint8Array([0, 0, 16, 0]);
  const body = concat(salt, rs, new Uint8Array([serverPublic.length]), serverPublic, ciphertext);
  return { body, salt, serverPublic, ciphertext };
}

export async function sendWebPush(subscription, payload, env, fetchImpl = fetch) {
  if (!validEndpoint(subscription?.endpoint)) return { status: "invalid", code: "invalid_endpoint" };
  if (!env?.VAPID_PUBLIC_KEY || !env?.VAPID_PRIVATE_KEY || !env?.VAPID_SUBJECT) {
    return { status: "retry", code: "vapid_not_configured" };
  }
  try {
    const encrypted = await encryptWebPushPayload(subscription, payload, env);
    const token = await makeVapidToken(subscription.endpoint, env);
    const response = await fetchImpl(subscription.endpoint, {
      method: "POST",
      redirect: "error",
      headers: {
        Authorization: `vapid t=${token}, k=${env.VAPID_PUBLIC_KEY}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
      },
      body: encrypted.body,
      signal: AbortSignal.timeout(10000),
    });
    if (response.status >= 200 && response.status < 300) return { status: "sent" };
    if (response.status === 404 || response.status === 410) return { status: "expired", code: String(response.status) };
    if (response.status === 429 || response.status >= 500) return { status: "retry", code: String(response.status) };
    return { status: "failed", code: String(response.status) };
  } catch (error) {
    return { status: "retry", code: error?.message === "vapid_not_configured" ? "vapid_not_configured" : "push_transport_error" };
  }
}

export const __test = { decode, encode, validEndpoint, makeVapidToken, deriveEncryptionKeys };
