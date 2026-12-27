import { describe, expect, it, vi } from 'vitest';
import site from '../server/site';

describe('a request without a file', () => {
  const page = vi.fn(
    async () => new Response('<!doctype html>', { headers: { 'Content-Type': 'text/html' } }),
  );
  const ask = (path: string) =>
    site.fetch(new Request(`https://smartday.example${path}`), { ASSETS: { fetch: page } });

  it('is not found, and nobody keeps that answer', async () => {
    for (const path of [
      '/assets/index-a1-L3jsI.js',
      '/assets/index.css?x=1',
      '/fonts/geist-1.10.woff2',
      '/sw.js',
    ]) {
      const answer = await ask(path);
      expect([answer.status, answer.headers.get('Cache-Control')], path).toEqual([404, 'no-store']);
      expect(answer.headers.get('Content-Type'), path).not.toContain('html');
    }
    expect(page).not.toHaveBeenCalled();
  });
  it('gets the app when it is one of its pages', async () => {
    const list = '/tasks/list-3f0c1a52-8f0e-4a53-9d0c-0b6f6f1a2b3c';
    for (const path of ['/', '/calendar', '/calendar?at=1.5', '/tasks/today?task=a.b', list]) {
      expect((await ask(path)).status, path).toBe(200);
    }
    expect(page).toHaveBeenCalledTimes(5);
  });
});
