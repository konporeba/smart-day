import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const server = vi.hoisted(() => ({ upsert: vi.fn() }));
vi.mock('@/lib/sync', () => ({ supabase: { from: () => ({ upsert: server.upsert }) } }));
import { enablePush, pushState, renewDevice } from '@/lib/push';

let subscribed: boolean;
const sub = {
  toJSON: () => ({ endpoint: 'https://push.example/1', keys: { p256dh: 'p', auth: 'a' } }),
  unsubscribe: async () => {
    subscribed = false;
  },
};
beforeEach(() => {
  subscribed = false;
  const reg = {
    pushManager: {
      getSubscription: async () => (subscribed ? sub : null),
      subscribe: async () => {
        subscribed = true;
        return sub;
      },
    },
  };
  const notification = { permission: 'granted', requestPermission: async () => 'granted' };
  vi.stubGlobal('navigator', {
    userAgent: 'Test',
    platform: 'Test',
    maxTouchPoints: 0,
    serviceWorker: { ready: Promise.resolve(reg), getRegistration: async () => reg },
  });
  vi.stubGlobal('window', { PushManager: {}, Notification: notification });
  vi.stubGlobal('Notification', notification);
  vi.stubGlobal('fetch', async () => ({ json: async () => ({ key: 'AAAA' }) }));
  server.upsert.mockReset().mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllGlobals());

it('is on only after the server has saved the device', async () => {
  expect(await enablePush()).toBe('on');
  expect(server.upsert).toHaveBeenCalledOnce();
  expect(await pushState()).toBe('on');
});
it('goes back to off when the server refuses the device', async () => {
  server.upsert.mockResolvedValue({ error: { message: 'no' } });
  await expect(enablePush()).rejects.toThrow('no');
  expect(await pushState()).toBe('off');
});
it('saves a device that is already on again at start-up, and leaves one that is off alone', async () => {
  expect(await renewDevice()).toBe('off');
  expect(server.upsert).not.toHaveBeenCalled();
  subscribed = true;
  expect(await renewDevice()).toBe('on');
  expect(server.upsert).toHaveBeenCalledOnce();
});
