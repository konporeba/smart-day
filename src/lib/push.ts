import { supabase } from './sync';

const URL_REMIND = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/remind`;
/** 'install' means an iPhone or iPad, where only an app on the Home Screen may send notifications. */
export type PushState = 'on' | 'off' | 'denied' | 'install' | 'unsupported';
const bytes = (s: string) =>
  Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0));
const registration = () => navigator.serviceWorker?.getRegistration();

export async function pushState(): Promise<PushState> {
  const iOS =
    /iPhone|iPad/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (iOS && !matchMedia('(display-mode: standalone)').matches) return 'install';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  const reg = await registration();
  if (!reg) return 'unsupported';
  return (await reg.pushManager.getSubscription()) && Notification.permission === 'granted' ? 'on' : 'off';
}
export async function saveDevice(sub: PushSubscription) {
  const { endpoint, keys } = sub.toJSON();
  const { error } = await supabase
    .from('push_devices')
    .upsert(
      { endpoint, p256dh: keys!.p256dh, auth: keys!.auth, name: navigator.userAgent.slice(0, 200) },
      { onConflict: 'endpoint' },
    );
  if (error) throw new Error(error.message);
}
/** Must be called from a tap: browsers only ask for permission then. */
export async function enablePush(): Promise<PushState> {
  if ((await Notification.requestPermission()) !== 'granted')
    return Notification.permission === 'denied' ? 'denied' : 'off';
  const reg = await navigator.serviceWorker.ready;
  const { key } = (await (await fetch(URL_REMIND)).json()) as { key: string };
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) }));
  try {
    await saveDevice(sub);
  } catch (e) {
    // Without the server's record nothing would ever arrive, so this device must not go on saying "on".
    await sub.unsubscribe();
    throw e;
  }
  return 'on';
}
/** Run at start-up: the server may have lost this device, or the browser may have given it a new address. */
export async function renewDevice(): Promise<PushState> {
  const state = await pushState();
  const sub = state === 'on' && (await (await registration())?.pushManager.getSubscription());
  if (sub) await saveDevice(sub);
  return state;
}
export async function disablePush() {
  const sub = await (await registration())?.pushManager.getSubscription();
  if (!sub) return;
  await supabase.from('push_devices').delete().eq('endpoint', sub.endpoint);
  await sub.unsubscribe();
}
export async function testPush(): Promise<number> {
  const { data, error } = await supabase.functions.invoke('remind', { method: 'POST', body: {} });
  if (error) throw new Error(error.message);
  return (data as { sent: number }).sent;
}
