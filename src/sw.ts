/// <reference lib="webworker" />
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching';
import { NavigationRoute, registerRoute } from 'workbox-routing';
import { db } from './lib/db';
import type { Notice } from './lib/notices';
import { snooze } from './lib/reminders';
import { write } from './lib/store';
import { sync } from './lib/sync';
import { close } from './lib/tasks';

declare const self: ServiceWorkerGlobalScope & { __WB_MANIFEST: { url: string; revision: string | null }[] };
self.addEventListener('install', () => {
  void self.skipWaiting();
});
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
cleanupOutdatedCaches();
precacheAndRoute(self.__WB_MANIFEST);
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')));

self.addEventListener('push', (e) => {
  let n: Notice = { title: 'SmartDay', body: 'Something is due.', tag: 'smartday', url: '/tasks/today' };
  try {
    n = { ...n, ...(e.data?.json() as Notice) };
  } catch {
    /* Show the general text. */
  }
  const actions = n.taskId
    ? [
        { action: 'done', title: 'Done' },
        { action: 'later', title: 'In 15 minutes' },
      ]
    : [];
  e.waitUntil(
    self.registration.showNotification(n.title, {
      body: n.body,
      tag: n.tag,
      renotify: true,
      requireInteraction: !!n.taskId,
      icon: '/icon-192.png',
      badge: '/badge-96.png',
      data: n,
      actions,
    } as NotificationOptions),
  );
});
async function act(action: string, n: Notice) {
  const task = n.taskId ? await db.rows('tasks').get(n.taskId) : undefined;
  if (task && task.status === 0 && action === 'done') await close([task]);
  if (task && action === 'later')
    await write([
      {
        table: 'tasks',
        id: task.id,
        patch: { reminders: snooze(task, 15, Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone) },
      },
    ]);
  await sync();
}
async function show(url: string) {
  const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  const first = open[0];
  if (!first) {
    await self.clients.openWindow(url);
    return;
  }
  await first.focus();
  first.postMessage({ open: url });
}
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const n = e.notification.data as Notice;
  e.waitUntil(e.action ? act(e.action, n) : show(n?.url ?? '/tasks/today'));
});
