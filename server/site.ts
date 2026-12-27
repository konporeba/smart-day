/**
 * Answers every request for which there is no file; wrangler.jsonc names this. The app has one page for all
 * its addresses, but a missing file must not get that page as well. For a moment after an update some files
 * are missing, and a browser would keep the page in place of a script for a year.
 */
type Env = { ASSETS: { fetch: (request: Request) => Promise<Response> } };

export default {
  async fetch(request: Request, { ASSETS }: Env): Promise<Response> {
    // None of the app's own addresses ends like the name of a file.
    if (/\.\w+$/.test(new URL(request.url).pathname))
      return new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } });
    return ASSETS.fetch(request);
  },
};
