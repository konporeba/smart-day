import Anthropic from '@anthropic-ai/sdk';
import { describe, expect, it } from 'vitest';
import type { Message, Said } from '@/lib/chat';
import { answer, kept, TOOLS } from '../server/chat';

const question: Message[] = [{ role: 'user', content: [{ type: 'text', text: 'How is my week?' }] }];
/** Anthropic, writing this message bit by bit. `then` is what it writes when it is asked to go on. */
function writing(
  content: Record<string, any>[],
  stop_reason = 'end_turn',
  then?: Record<string, any>[],
): { client: Anthropic; sent: { body: Record<string, any>; beta: string | null }[] } {
  const more = then && writing(then);
  const sent: { body: Record<string, any>; beta: string | null }[] = [];
  const usage = { input_tokens: 5, cache_read_input_tokens: 100, output_tokens: 1 };
  const uses = (type: string) => ['tool_use', 'server_tool_use'].includes(type);
  const events = [
    {
      type: 'message_start',
      message: { ...{ id: 'm', type: 'message', role: 'assistant', model: 'm', content: [] }, usage },
    },
    ...content.flatMap((block, index) => {
      const { text, input, ...rest } = block;
      const deltas =
        block.type === 'text'
          ? [...text].map((x: string) => ({ type: 'text_delta', text: x }))
          : uses(block.type)
            ? [{ type: 'input_json_delta', partial_json: JSON.stringify(input) }]
            : [];
      const start = block.type === 'text' ? { text: '' } : uses(block.type) ? { input: {} } : {};
      return [
        { type: 'content_block_start', index, content_block: { ...rest, ...start } },
        ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })),
        { type: 'content_block_stop', index },
      ];
    }),
    { type: 'message_delta', delta: { stop_reason }, usage: { output_tokens: 20 } },
    { type: 'message_stop' },
  ];
  const client = new Anthropic({
    apiKey: 'test',
    maxRetries: 0,
    fetch: async (_url, init) => {
      const headers = new Headers(init?.headers);
      sent.push({ body: JSON.parse(String(init?.body)), beta: headers.get('anthropic-beta') });
      if (more && sent.length > 1)
        return more.client.beta.messages.create(sent.at(-1)!.body as never).asResponse();
      const body = events.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join('');
      return new Response(body, { headers: { 'content-type': 'text/event-stream' } });
    },
  });
  return { client, sent };
}
const all = async (from: AsyncGenerator<Said>) => {
  const out: Said[] = [];
  for await (const said of from) out.push(said);
  return out;
};
const failing = (status: number, type: string, message = 'no') =>
  new Anthropic({
    apiKey: 'test',
    maxRetries: 0,
    fetch: async () =>
      new Response(JSON.stringify({ type: 'error', error: { type, message } }), {
        ...{ status, headers: { 'content-type': 'application/json' } },
      }),
  });

describe('answering a question', () => {
  it('passes the words on as they come, and then the whole message', async () => {
    const thought = { type: 'thinking', thinking: '', signature: 's' };
    const use = { type: 'tool_use', id: 'c1', name: 'find_tasks', input: { overdue: true } };
    const { client, sent } = writing([thought, { type: 'text', text: 'Hey' }, use], 'tool_use');
    const said = await all(answer(client, question));
    expect(said.slice(0, 3)).toEqual([{ text: 'H' }, { text: 'e' }, { text: 'y' }]);
    expect(said.at(-1)).toMatchObject({
      reply: { more: true, tokens: 125, content: [thought, { type: 'text', text: 'Hey' }, use] },
    });
    const [{ body, beta }] = sent as [(typeof sent)[0]];
    expect(body).toMatchObject({ messages: question, stream: true, fallbacks: 'default' });
    expect(body.betas).toBeUndefined();
    expect(beta).toContain('server-side-fallback');
    expect(body.tools.map((t: { name: string }) => t.name)).toEqual(TOOLS.map((t) => t.name));
  });
  it('says why there is no answer', async () => {
    const trouble = async (client: Anthropic) => (await all(answer(client, question))).at(-1);
    expect(await trouble(writing([], 'refusal').client)).toEqual({ trouble: 'refused' });
    expect(await trouble(writing([{ type: 'text', text: 'a' }], 'max_tokens').client)).toEqual({
      trouble: 'cut',
    });
    expect(await trouble(failing(401, 'authentication_error'))).toEqual({ trouble: 'bad-key' });
    expect(await trouble(failing(529, 'overloaded_error'))).toEqual({ trouble: 'busy' });
    expect(await trouble(failing(413, 'request_too_large'))).toEqual({ trouble: 'too-long' });
  });
  it('searches the web when it may, says what for, and goes on after a pause', async () => {
    const search = { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'kran cena' } };
    const page = {
      type: 'server_tool_use',
      id: 's2',
      name: 'web_fetch',
      input: { url: 'https://www.a.pl/x' },
    };
    const found = { type: 'web_search_tool_result', tool_use_id: 's1', content: [] };
    const answered = { type: 'text', text: 'Ok' };
    const { client, sent } = writing([search, found], 'pause_turn', [page, answered]);
    const said = await all(answer(client, question, { web: true }));
    expect(said.slice(0, 2)).toEqual([{ doing: 'Searching for “kran cena”' }, { doing: 'Reading a.pl' }]);
    expect(said.at(-1)).toMatchObject({ reply: { more: false, content: [search, found, page, answered] } });
    // It goes back as it was.
    expect(sent[1]!.body.messages).toEqual([...question, { role: 'assistant', content: [search, found] }]);
    const { tools, system } = sent[0]!.body;
    expect(tools.map((t: { name: string }) => t.name).slice(-2)).toEqual(['web_search', 'web_fetch']);
    expect(system).toContain('Search terms leave the app');
  });
  it('knows a tool in the app for every one it names', async () => {
    const { lookUp } = await import('@/lib/lookups');
    const data = { taskById: new Map(), lists: [], tags: [] } as never;
    for (const { name } of TOOLS) {
      const found = await lookUp({ type: 'tool_use', id: 'c', name, input: {} } as never, data, []).catch(
        () => null,
      );
      expect(found?.result ?? '').not.toContain('does not know');
    }
  });
});
describe('what goes back with the next question', () => {
  it('leaves out the first thoughts when another model took over', () => {
    const [t1, x1, f, t2, x2] = [
      { type: 'thinking', signature: 'a' },
      { type: 'text', text: 'One' },
      { type: 'fallback' },
      { type: 'thinking', signature: 'b' },
      { type: 'text', text: 'Two' },
    ];
    expect(kept([t1!, x1!, f!, t2!, x2!])).toEqual([x1, f, t2, x2]);
    expect(kept([t1!, x1!])).toEqual([t1, x1]);
  });
});
