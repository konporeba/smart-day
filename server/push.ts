// Web Push without a library: message encryption (RFC 8291, aes128gcm) and the VAPID signature (RFC 8292).
export type Device = { endpoint: string; p256dh: string; auth: string };
export type Keys = { publicKey: string; privateKey: JsonWebKey };
type Bytes = Uint8Array<ArrayBuffer>;
const text = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;
export const b64 = (b: Uint8Array) =>
  btoa(String.fromCharCode(...b))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
export const unb64 = (s: string): Bytes =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)) as Bytes;
const join = (...parts: Uint8Array[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out as Bytes;
};
const CURVE = { name: 'ECDH', namedCurve: 'P-256' };

export async function makeKeys(): Promise<Keys> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, [
    'sign',
    'verify',
  ]);
  return {
    publicKey: b64(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))),
    privateKey: await crypto.subtle.exportKey('jwk', pair.privateKey),
  };
}
async function hkdf(salt: Bytes, secret: Bytes, info: Bytes, length: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8),
  );
}
export async function encrypt(message: string, d: Device): Promise<Bytes> {
  const theirs = unb64(d.p256dh);
  const mine = await crypto.subtle.generateKey(CURVE, true, ['deriveBits']);
  const minePublic = new Uint8Array(await crypto.subtle.exportKey('raw', mine.publicKey));
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, CURVE, false, []) },
      mine.privateKey,
      256,
    ),
  );
  const secret = await hkdf(unb64(d.auth), shared, join(text('WebPush: info\0'), theirs, minePublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16)) as Bytes;
  const key = await crypto.subtle.importKey(
    'raw',
    await hkdf(salt, secret, text('Content-Encoding: aes128gcm\0'), 16),
    'AES-GCM',
    false,
    ['encrypt'],
  );
  const iv = await hkdf(salt, secret, text('Content-Encoding: nonce\0'), 12);
  const sealed = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text(message), new Uint8Array([2]))),
  );
  return join(salt, new Uint8Array([0, 0, 16, 0, minePublic.length]), minePublic, sealed);
}
export async function authorization(
  endpoint: string,
  keys: Keys,
  contact: string,
  now = Date.now(),
): Promise<string> {
  const key = await crypto.subtle.importKey(
    'jwk',
    keys.privateKey,
    { name: 'ECDSA', namedCurve: 'P-256' },
    false,
    ['sign'],
  );
  const part = (o: object) => b64(text(JSON.stringify(o)));
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: contact })}`;
  const sign = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text(body)));
  return `vapid t=${body}.${b64(sign)}, k=${keys.publicKey}`;
}
/** Resolves to the push service's status; 404 and 410 mean the device is gone. */
export async function send(message: object, d: Device, keys: Keys, contact: string): Promise<number> {
  const res = await fetch(d.endpoint, {
    method: 'POST',
    body: await encrypt(JSON.stringify(message), d),
    signal: AbortSignal.timeout(10_000),
    headers: {
      authorization: await authorization(d.endpoint, keys, contact),
      'content-encoding': 'aes128gcm',
      'content-type': 'application/octet-stream',
      ttl: '3600',
      urgency: 'high',
    },
  });
  await res.body?.cancel();
  return res.status;
}
