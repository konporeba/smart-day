export type Notice = { title: string; body?: string; tag: string; url: string; taskId?: string };
/** Shows a system notification from this device, if the owner allowed them. */
export async function showNotice(n: Notice) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const reg = await navigator.serviceWorker?.getRegistration();
  const options = {
    body: n.body,
    tag: n.tag,
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { url: n.url, taskId: n.taskId },
  };
  if (reg) await reg.showNotification(n.title, options);
  else new Notification(n.title, options);
}
