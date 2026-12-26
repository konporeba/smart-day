import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import { type Picture, readCalendar, ReadError } from '../server/read-calendar';

const picture: Picture = { image: 'AAAA', type: 'image/png', width: 1500, height: 990, today: '2026-12-28' };
const event = { title: 'Review', place: null, day: '2026-12-29', start: '14:00', end: '15:00' };
const more = { cancelled: false, unclear: [], x: 750, y: 99 };
const calendar = {
  ...{
    is_calendar: true,
    dates_visible: true,
    days: ['2026-12-28', '2026-12-29'],
    hours: null,
    folded_days: [],
  },
  events: [
    { ...event, ...more, all_day: false },
    { ...event, ...more, title: 'Company week', all_day: true, start: '00:00', end: '00:00' },
  ],
};
/** Anthropic, answering every request like this. */
function answering(body: object, status = 200) {
  const sent: Record<string, any>[] = [];
  const client = new Anthropic({
    apiKey: 'test',
    maxRetries: 0,
    fetch: async (_url, init) => {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    },
  });
  return { client, sent };
}
const said = (text: string, stop_reason = 'end_turn') => ({
  ...{ id: 'msg_1', type: 'message', role: 'assistant', model: 'm', stop_reason, usage: {} },
  content: [
    { type: 'thinking', thinking: '', signature: 's' },
    { type: 'text', text },
  ],
});
const trouble = (body: object, status?: number) =>
  readCalendar(answering(body, status).client, picture).then(
    () => 'read',
    (e: unknown) => (e instanceof ReadError ? e.trouble : e),
  );
const failure = (type: string) => ({ type: 'error', error: { type, message: 'no' } });

describe('reading a picture', () => {
  it('answers with the meetings, without whole days', async () => {
    const { client, sent } = answering(said(JSON.stringify(calendar)));
    const r = await readCalendar(client, picture);
    expect(r.meetings).toEqual([
      {
        ...{ title: 'Review', place: null, day: '2026-12-29', from: 840, to: 900 },
        ...{ cancelled: false, unclear: [], at: [0.5, 0.1] },
      },
    ]);
    const [image, text] = sent[0]!.messages[0].content;
    expect(image.source).toEqual({ type: 'base64', media_type: 'image/png', data: 'AAAA' });
    expect(text.text).toContain('Monday 2026-12-28');
  });
  it('says what is wrong in terms the app can explain', async () => {
    expect(await trouble(failure('authentication_error'), 401)).toBe('bad-key');
    expect(await trouble(failure('billing_error'), 402)).toBe('no-credit');
    expect(await trouble(failure('rate_limit_error'), 429)).toBe('busy');
    expect(await trouble(failure('overloaded_error'), 529)).toBe('busy');
    expect(await trouble(failure('invalid_request_error'), 400)).toBe('failed');
  });
  it('uses no answer that is cut short, refused or not about a calendar', async () => {
    expect(await trouble(said('{"events": [', 'max_tokens'))).toBe('unreadable');
    expect(await trouble(said('', 'refusal'))).toBe('unreadable');
    expect(await trouble(said('{}', 'schema_enforcement_failed'))).toBe('unreadable');
    expect(await trouble(said('{"events": ['))).toBe('unreadable');
    expect(await trouble(said(JSON.stringify({ ...calendar, is_calendar: false })))).toBe('unreadable');
  });
});
