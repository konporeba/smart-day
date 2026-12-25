import { describe, expect, it } from 'vitest';
import { authorization, b64, encrypt, makeKeys, unb64 } from '../server/push';

const text = (s: string) => new TextEncoder().encode(s);
const hkdf = async (salt: Uint8Array, secret: Uint8Array, info: Uint8Array, n: number) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: salt as BufferSource, info: info as BufferSource },
      await crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveBits']),
      n * 8,
    ),
  );

describe('web push', () => {
  it('can be read by the browser it was made for', async () => {
    const curve = { name: 'ECDH', namedCurve: 'P-256' };
    const browser = await crypto.subtle.generateKey(curve, true, ['deriveBits']);
    const mine = new Uint8Array(await crypto.subtle.exportKey('raw', browser.publicKey));
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const body = await encrypt('{"title":"Zażółć 🌿"}', {
      endpoint: 'https://push.test/x',
      p256dh: b64(mine),
      auth: b64(auth),
    });
    // The browser's side of RFC 8291, written separately from the sender's.
    const salt = body.slice(0, 16);
    const size = body[20]!;
    const sender = body.slice(21, 21 + size);
    const sealed = body.slice(21 + size);
    const shared = new Uint8Array(
      await crypto.subtle.deriveBits(
        { name: 'ECDH', public: await crypto.subtle.importKey('raw', sender, curve, false, []) },
        browser.privateKey,
        256,
      ),
    );
    const secret = await hkdf(
      auth,
      shared,
      new Uint8Array([...text('WebPush: info\0'), ...mine, ...sender]),
      32,
    );
    const key = await crypto.subtle.importKey(
      'raw',
      (await hkdf(salt, secret, text('Content-Encoding: aes128gcm\0'), 16)) as BufferSource,
      'AES-GCM',
      false,
      ['decrypt'],
    );
    const open = new Uint8Array(
      await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: (await hkdf(salt, secret, text('Content-Encoding: nonce\0'), 12)) as BufferSource,
        },
        key,
        sealed,
      ),
    );
    expect(open.at(-1)).toBe(2);
    expect(new TextDecoder().decode(open.slice(0, -1))).toBe('{"title":"Zażółć 🌿"}');
  });
  it('signs requests so a push service can check who sent them', async () => {
    const keys = await makeKeys();
    expect(unb64(keys.publicKey)).toHaveLength(65);
    const header = await authorization('https://push.test/send/1', keys, 'https://example.test');
    const [, token, key] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    expect(key).toBe(keys.publicKey);
    const [head, claims, sign] = token!.split('.');
    expect(JSON.parse(new TextDecoder().decode(unb64(claims!)))).toMatchObject({
      aud: 'https://push.test',
      sub: 'https://example.test',
    });
    const pub = await crypto.subtle.importKey(
      'raw',
      unb64(key!),
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify'],
    );
    expect(
      await crypto.subtle.verify(
        { name: 'ECDSA', hash: 'SHA-256' },
        pub,
        unb64(sign!),
        text(`${head}.${claims}`),
      ),
    ).toBe(true);
  });
});
