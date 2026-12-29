const encoder = new TextEncoder();

function bytesToBase64Url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlToBytes(value) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]+$/.test(value)) throw new Error("Invalid base64url value");
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

function concatBytes(...parts) {
  const output = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) { output.set(part, offset); offset += part.length; }
  return output;
}

function uint32be(value) {
  return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
}

async function hkdf(ikm, salt, info, length) {
  const key = await crypto.subtle.importKey("raw", ikm, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: "HKDF", hash: "SHA-256", salt, info }, key, length * 8
  ));
}

async function validateVapid(env) {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !env.VAPID_SUBJECT) {
    throw new Error("VAPID_NOT_CONFIGURED");
  }
  if (!/^(mailto:|https:\/\/)/.test(env.VAPID_SUBJECT) || env.VAPID_SUBJECT.length > 200) {
    throw new Error("INVALID_VAPID_SUBJECT");
  }
  const publicKey = base64UrlToBytes(env.VAPID_PUBLIC_KEY);
  const privateKey = base64UrlToBytes(env.VAPID_PRIVATE_KEY);
  if (publicKey.length !== 65 || publicKey[0] !== 4 || privateKey.length !== 32) {
    throw new Error("INVALID_VAPID_KEYS");
  }
  // Ensure the configured private scalar actually belongs to the configured
  // public point. Otherwise providers reject every signed authorization.
  const x = bytesToBase64Url(publicKey.slice(1, 33));
  const y = bytesToBase64Url(publicKey.slice(33, 65));
  const d = bytesToBase64Url(privateKey);
  try {
    const signingKey = await crypto.subtle.importKey("jwk", {
      kty: "EC", crv: "P-256", x, y, d, ext: true, key_ops: ["sign"]
    }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
    const verifyKey = await crypto.subtle.importKey(
      "raw", publicKey, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]
    );
    const challenge = encoder.encode("POKE-ALERT-VAPID-KEY-PAIR-CHECK");
    const signature = await crypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" }, signingKey, challenge
    );
    if (!await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" }, verifyKey, signature, challenge
    )) throw new Error("mismatch");
  } catch {
    throw new Error("INVALID_VAPID_KEYS");
  }
  return { publicKey, privateKey };
}

export async function createVapidAuthorization(endpoint, env, nowSeconds = Math.floor(Date.now() / 1000)) {
  const { publicKey, privateKey } = await validateVapid(env);
  const audience = new URL(endpoint).origin;
  const header = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = bytesToBase64Url(new TextEncoder().encode(JSON.stringify({
    aud: audience, exp: nowSeconds + 12 * 60 * 60, sub: env.VAPID_SUBJECT
  })));
  const unsigned = header + "." + payload;
  const x = bytesToBase64Url(publicKey.slice(1, 33));
  const y = bytesToBase64Url(publicKey.slice(33, 65));
  const d = bytesToBase64Url(privateKey);
  const signingKey = await crypto.subtle.importKey("jwk", {
    kty: "EC", crv: "P-256", x, y, d, ext: true, key_ops: ["sign"]
  }, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, signingKey, new TextEncoder().encode(unsigned)
  ));
  if (signature.length !== 64) throw new Error("Unexpected ES256 signature format");
  return "vapid t=" + unsigned + "." + bytesToBase64Url(signature) + ", k=" + env.VAPID_PUBLIC_KEY;
}

export async function encryptWebPushPayload(subscription, plaintext) {
  const receiverPublic = base64UrlToBytes(subscription.p256dh);
  const authSecret = base64UrlToBytes(subscription.auth);
  if (receiverPublic.length !== 65 || receiverPublic[0] !== 4 || authSecret.length !== 16) {
    throw new Error("INVALID_SUBSCRIPTION_KEYS");
  }
  const receiverKey = await crypto.subtle.importKey(
    "raw", receiverPublic, { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const senderKeys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]
  );
  const senderPublic = new Uint8Array(await crypto.subtle.exportKey("raw", senderKeys.publicKey));
  const sharedSecret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: receiverKey }, senderKeys.privateKey, 256
  ));
  const keyInfo = concatBytes(
    new TextEncoder().encode("WebPush: info\0"), receiverPublic, senderPublic
  );
  const inputKeyMaterial = await hkdf(sharedSecret, authSecret, keyInfo, 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const cek = await hkdf(inputKeyMaterial, salt, new TextEncoder().encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(inputKeyMaterial, salt, new TextEncoder().encode("Content-Encoding: nonce\0"), 12);
  const contentKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const message = concatBytes(new TextEncoder().encode(plaintext), new Uint8Array([2]));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, contentKey, message
  ));
  return concatBytes(salt, uint32be(4096), new Uint8Array([senderPublic.length]), senderPublic, ciphertext);
}

export async function sendWebPushNotification(subscription, payload, env, fetcher = fetch) {
  const endpoint = new URL(subscription.endpoint);
  const host = endpoint.hostname.toLowerCase();
  const allowedHost = host === "fcm.googleapis.com" || host === "web.push.apple.com" ||
    host.endsWith(".push.services.mozilla.com") || host.endsWith(".notify.windows.com") ||
    host.endsWith(".push.apple.com");
  if (endpoint.protocol !== "https:" || !allowedHost || endpoint.username || endpoint.password) {
    throw new Error("INVALID_PUSH_ENDPOINT");
  }
  const plaintext = JSON.stringify(payload);
  if (new TextEncoder().encode(plaintext).length > 3000) throw new Error("PUSH_PAYLOAD_TOO_LARGE");
  const body = await encryptWebPushPayload(subscription, plaintext);
  const authorization = await createVapidAuthorization(subscription.endpoint, env);
  return fetcher(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: authorization,
      "Content-Type": "application/octet-stream",
      "Content-Encoding": "aes128gcm",
      TTL: "60",
      Urgency: "normal"
    },
    body
  });
}
