# Putting SmartDay live

[← Back to the README](../README.md)

## The app

Every merge to `main` is built and published by Cloudflare. To publish by hand from a computer that is signed in to Cloudflare, run `npm run deploy`.

The connection is set in the Cloudflare dashboard, on the `smartday` Worker under Settings, Builds. The build's log is there too.

| Setting | Value |
| --- | --- |
| Repository | `konporeba/smart-day` |
| Branch | `main` |
| Build command | `npm run build` |
| Deploy command | `npx wrangler deploy` |

The address and key in `.env` are the public ones that every browser receives.

**Previews.** Other branches get a preview at an address of their own through `npx wrangler preview`, which needs the `previews` block in `wrangler.jsonc`.

> [!WARNING]
> A preview works with the same Supabase project as the live app, so changes made there after signing in are real.

**Missing files.** `server/site.ts` runs on that Worker too, and answers "not found" when a file is missing. For a moment after an update some files are. Without it a browser would get the app's page in their place and keep it, so the app would stay blank.

## The database

| A new file in `supabase/migrations/` that | Order |
| --- | --- |
| Adds something | Apply the file, then merge. An app that sends a column the database does not have cannot sync |
| Drops something | First the new app and the new `remind` function, then the file. The ones before still read what it removes |

## Server functions

After changing one of these files, run the build and deploy the function to Supabase.

| Function | Build | After changing |
| --- | --- | --- |
| `remind` | `npm run build:remind` | `server/remind.ts`, `server/push.ts`, `src/lib/reminders.ts`, or the default rules or `areaBy` in `src/lib/planner.ts` |
| `outlook` | `npm run build:outlook` | `server/outlook.ts`, `server/read-calendar.ts`, `src/lib/screenshot.ts` |
| `plan` | `npm run build:plan` | `server/plan.ts`, `server/planning.ts`, `server/read-calendar.ts`, `src/lib/planning.ts` |
| `ask` | `npm run build:ask` | `server/ask.ts`, `server/chat.ts`, `server/read-calendar.ts` |
| `assist` | `npm run build:assist` | `server/assist.ts`, `server/assisting.ts`, `server/read-calendar.ts`, `src/lib/assist.ts` |
| `wispr` | `npm run build:wispr` | `server/wispr.ts`, `server/notetaker.ts`, `src/lib/notetaker.ts` |

- **`outlook`, `plan`, `ask` and `assist` need an Anthropic API key**, saved in Supabase under Edge Functions, Secrets as `ANTHROPIC_API_KEY`. `outlook` only answers signed-in users.
- **`wispr` is deployed without JWT verification:** after signing in, Wispr Flow sends the browser there without a token. The function checks every other request itself.
- **A new lookup for `ask`** goes in both `server/chat.ts` and `src/lib/lookups.ts`. Deploy the app before the function, so that Claude does not ask for something the app cannot do yet.

## What Claude costs

Estimates, in US cents:

| Use | Cost |
| --- | --- |
| A calendar screenshot | 5 to 10 |
| A typed request in Plan | 3 to 4 |
| A set of guessed lengths | 1 to 2 |
| A question in Ask | 5 to 10, more in a long conversation |
| A question that searches the web | 20 to 50 |
| A new task | About 2, or far less than 1 when only its list and tags are chosen |
| An improvement or a first step | 2 to 4 |
| Tidying up | About 5 for every 15 tasks |
| The notes of a meeting | 5 to 20 |

## Letting someone sign up

Add their address in the Supabase SQL editor:

```sql
insert into private.allowed_emails values ('name@example.com');
```
