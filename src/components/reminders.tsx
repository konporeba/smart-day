import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useData } from '@/data';
import { renewDevice } from '@/lib/push';

/**
 * Reminders come from the server, as notifications of the device; nothing pops up in the app itself. This keeps the
 * device known there, tells the time zone to go by, and opens what a notification is about.
 */
export function Reminders() {
  const data = useData();
  const go = useNavigate();
  const latest = useRef(data);
  latest.current = data;
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  useEffect(() => {
    renewDevice().catch(() => {
      /* Offline, or the server refused: the next start tries again. */
    });
  }, []);
  useEffect(() => {
    // Only when this device comes into use: two open devices in different zones must not keep correcting each other.
    const claim = () => {
      const { prefs, setPrefs } = latest.current;
      if (document.visibilityState === 'visible' && prefs.timeZone !== zone)
        void setPrefs({ timeZone: zone });
    };
    claim();
    document.addEventListener('visibilitychange', claim);
    return () => document.removeEventListener('visibilitychange', claim);
  }, [zone]);
  useEffect(() => {
    const message = (e: MessageEvent) => {
      if (typeof e.data?.open === 'string' && e.data.open.startsWith('/')) go(e.data.open);
    };
    navigator.serviceWorker?.addEventListener('message', message);
    return () => navigator.serviceWorker?.removeEventListener('message', message);
  }, [go]);
  return null;
}
