import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import type { Ask } from '@/lib/assist';
import { askOf, assist } from '../server/assisting';

/** Anthropic, giving this answer. */
function giving(said: unknown, stop_reason = 'end_turn', status = 200) {
  const sent: { body: Record<string, any>; beta: string | null }[] = [];
  const client = new Anthropic({
    apiKey: 'test',
    maxRetries: 0,
    fetch: async (_url, init) => {
      sent.push({
        body: JSON.parse(String(init?.body)),
        beta: new Headers(init?.headers).get('anthropic-beta'),
      });
      const body =
        status === 200
          ? {
              ...{ id: 'm', type: 'message', role: 'assistant', model: 'm', stop_reason, usage: {} },
              content: [
                { type: 'thinking', thinking: '', signature: 's' },
                { type: 'text', text: typeof said === 'string' ? said : JSON.stringify(said) },
              ],
            }
          : { type: 'error', error: { type: 'x', message: 'no' } };
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    },
  });
  return { client, sent };
}
const file: Ask = { kind: 'file', lists: [], tags: [], past: [], tasks: [{ task: 't1', title: 'Mleko' }] };
const steps: Ask = {
  ...{ kind: 'steps', today: 'Sun 2026-12-27', me: 'Jo Miller', topics: [], lists: [], tags: [], past: [] },
  meeting: { title: 'Shop floor', day: 'Sat 2026-12-26', notes: '- (Austin) Send the floor plan' },
};
const improve: Ask = { kind: 'improve', task: { title: 'Poster', list: 'Home' } };

describe('help with tasks', () => {
  it('puts new tasks away with the quick model, which has no other to fall back on', async () => {
    const answer = { tasks: [{ task: 't1', list: null, tags: [], vague: false }] };
    const { client, sent } = giving(answer);
    expect(await assist(client, file)).toEqual(answer);
    const [{ body, beta }] = sent as [(typeof sent)[0]];
    expect(body.model).toBe('claude-haiku-5-5');
    expect(body.fallbacks).toBeUndefined();
    expect(beta).toBeNull();
    // What was asked, without saying twice which kind it is.
    expect(JSON.parse(body.messages[0].content)).toEqual({ ...file, kind: undefined });
  });
  it('has the careful one write, when new tasks are to be worded as well', async () => {
    const { client, sent } = giving({ tasks: [] });
    await assist(client, { ...file, word: true });
    const [{ body }] = sent as [(typeof sent)[0]];
    expect(body).toMatchObject({ model: 'claude-opus-5-6', fallbacks: 'default' });
    expect(body.output_config.format.schema.properties.tasks.items.required).toContain('keywords');
    expect(body.system).toContain('emoji');
    expect(JSON.parse(body.messages[0].content)).toEqual({ ...file, kind: undefined });
  });
  it('gives the rest to the careful one', async () => {
    const { client, sent } = giving({ title: null, notes: null, checklist: [] });
    await assist(client, improve);
    const [{ body, beta }] = sent as [(typeof sent)[0]];
    expect(body).toMatchObject({ model: 'claude-opus-5-6', fallbacks: 'default' });
    expect(beta).toContain('server-side-fallback');
    expect(body.output_config.format.schema.required).toEqual(['title', 'notes', 'keywords', 'checklist']);
  });
  it('thinks longer about the steps of a meeting', async () => {
    const { client, sent } = giving({ topics: [], steps: [], done: [] });
    await assist(client, steps);
    const [{ body }] = sent as [(typeof sent)[0]];
    expect(body.model).toBe('claude-opus-5-6');
    expect(body.output_config.effort).toBe('medium');
    expect(body.output_config.format.schema.required).toEqual(['topics', 'steps', 'done']);
  });
  it('says why there is no help', async () => {
    const trouble = (client: Anthropic) =>
      assist(client, improve).then(
        () => null,
        (e) => e.trouble,
      );
    expect(await trouble(giving({}, 'refusal').client)).toBe('refused');
    expect(await trouble(giving({}, 'schema_enforcement_failed').client)).toBe('failed');
    expect(await trouble(giving('{"title":').client)).toBe('failed');
    expect(await trouble(giving({}, '', 401).client)).toBe('bad-key');
    expect(await trouble(giving({}, '', 529).client)).toBe('busy');
  });
  it('only takes what makes sense', () => {
    const is = (x: unknown) => askOf(JSON.stringify(x)) !== null;
    expect(is(file)).toBe(true);
    expect(is(improve)).toBe(true);
    expect(is({ ...file, tasks: [] })).toBe(false);
    expect(is({ ...file, tasks: Array(51).fill({ title: 'x' }) })).toBe(false);
    expect(is({ ...file, lists: undefined })).toBe(false);
    expect(is({ ...file, kind: 'tidy' })).toBe(false);
    expect(is({ kind: 'improve', task: {} })).toBe(false);
    expect(is({ kind: 'other' })).toBe(false);
    expect(is(steps)).toBe(true);
    expect(is({ ...steps, topics: undefined })).toBe(false);
    expect(is({ ...steps, meeting: { title: 'Shop floor', notes: '' } })).toBe(false);
    expect(is(null)).toBe(false);
    expect(askOf('{')).toBeNull();
  });
});
