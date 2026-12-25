import { expect, it } from 'vitest';
import { DEFAULT_PREFS } from '@/data';

it('never passes off a default time zone as a saved one', () => {
  // The server reads the stored value; a filled-in default here would keep it from ever being stored.
  expect(DEFAULT_PREFS.timeZone).toBe('');
});
