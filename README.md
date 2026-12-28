# SmartDay

A personal day planner: tasks, calendar, priority matrix, habits, focus timer and progress in one app. It runs in the browser on a computer or a phone, works offline, and syncs between devices.

Live at https://smartday.konporeba.workers.dev. Sign-up is limited to approved email addresses.

## What it does

- **Tasks:** lists, sections, tags (nested), subtasks, checklists, rich text notes (type / for headings, lists, check items and quotes), priorities shown as signal bars (three for high, two for medium, one for low), progress, comments, files, templates, history, Trash and undo. List, board and timeline views. Dates can be typed in English or Polish ("tomorrow 9:15", "jutro o 15").
- **Postponed tasks:** a task counts how often its due date moved to a later day, and shows it in three colours: grey, amber from 3 times, violet from 5, when it is time to rethink the task. Moves made on one day count as one, the first hour of a new task is planning, and a repeating task starts anew with each date. Progress shows how often tasks were postponed and which open ones the most.
- **Repeats and reminders:** daily to yearly rules, workdays, chosen dates, repeat after completion. Deleting or moving a repeating task asks what it is for: only this one, this and all later ones, or all open ones. In the calendar every later day can be opened, dragged, finished, skipped or deleted on its own. Tasks can have several reminders. They come as notifications of the device, on every device where they are switched on under Settings, Reminders; nothing pops up inside the app.
- **Calendar:** day, 3 days, week, month, year and agenda, and on a computer also Custom: any number from 2 to 14 days, counted from today. A phone opens on a single day. New task adds one for any date without going there. On a phone, a new task opens on a page of its own with all its details; Add or Back adds it, and the cross discards it. Tasks have the colour of their list, the hours they start and end, and a round box beside the title that closes them without opening them. In the month only the start fits; pointing at a task shows both. Drag to move or resize, down to 15 minutes. On a phone, hold first and then drag: a free time for a new task, a task to move it, its lower end to change its length. Held and let go, a task gets two handles that change its start and end; held once more, it shows its menu. Click a free time to write a new task right there, or a task to open it in a card beside it.
- **Planning a time:** a task's date opens right below it. Under Duration, the rest of that day is shown beside the fields: drag the task to a free time, or pull its ends to change the length.
- **Plan:** a proposal for tomorrow, 3 days or 7 days, or on a computer for any number from 2 to 14 days. It always opens on tomorrow. It goes through what is overdue, missed, overlapping or too much, suggests an answer to each, gives the other tasks a time, and shows the days as they would become, in the colours of your lists and with how full work and private time are in percent. Every suggestion can be replaced: "Pick a time" offers what is free on any day, or takes any other time, and a task can be dragged to another time in the days themselves; the rest of the plan makes way. Overlaps in the two weeks after the planned days are asked about as well. What you leave as it is, or put at a time of your own, is not asked about again until something about it changes. Work stays in work hours and private tasks outside them. The first free time goes to the highest priority, then to what was postponed most often, then to what is overdue. Meetings and repeating tasks are never moved. Nothing changes before "Apply", and one Undo takes it all back. The hours, and which lists are work, meetings, private or workouts, are under Settings, Planning.
- **Changing the plan in words:** the box on the Plan page takes sentences such as "keep Tuesday evening free", "the report on Monday morning", "the call takes 15 minutes" or "make Thursday lighter". Nothing in a plan is shorter than 15 minutes. Each request stays in sight as what it does and can be taken back. Claude only works out what is meant; the app makes the plan and keeps to its rules. Claude also guesses how long a task takes that does not say so, once for each task, marked with a star and open to change; "Guess missing lengths" in the planning rules switches that off. For this, the titles and lists of the open tasks go to Anthropic, never the descriptions. Requests and guesses stay on the device and are deleted at sign-out.
- **Evening planning:** a message at a time you choose, only when tasks are still open or tomorrow's have no time yet. It opens Plan. It is off until switched on under Settings, Reminders.
- **Meetings from Outlook:** "Add Outlook screenshot" on the Plan page reads a picture of the work calendar, without a connection to Outlook. Each meeting gets a number in the picture and a line beside it: new, already in SmartDay (also when ticked off), moved, or hard to read. One that might be there under another title is not added unless you tick it. It asks about meetings that are cancelled or missing from the picture. Events that take the whole day are left out. Nothing is saved before you agree, and one Undo takes it back. The picture is read by Claude, a paid service of Anthropic, and is not kept in SmartDay.
- **Waiting for someone:** a task that somebody else does can wait for them, by name. It then has a day to check, three workdays on unless it had a date. On that day it asks whether it is done: Closed, Not yet, which gives it a new day and counts how often you asked, or Now mine. Such tasks take no time in Plan, never count as postponed, and stand together under Waiting, also by person.
- **Topics:** a task with subtasks shows how many of them are closed. When all are, it offers to close as well, and it asks first when some are still open.
- **Meetings:** connect Wispr Flow once, and the meetings of the last 30 days are listed, the new ones with a count beside Meetings. Or paste notes from elsewhere. Open one, and Claude finds the next steps in its notes. For each you choose My task, Follow up or Skip. Steps go under a topic: one of your open tasks when they belong to it, or a new one, in a list chosen by what the topic is about, never in a list for meetings. Topics and steps get tags the way new tasks do. Steps that are there already are skipped, others that sound alike are pointed out, and what the notes say is finished can be ticked to close. Everything can be changed before it is saved, and one Undo takes it all back. The notes, and the titles of your open topics and their steps, go to Claude at Anthropic; each new task keeps a line saying which meeting it came from, with a link to the notes. Beside the list stands the meeting that is open; what was read stays there until it is saved, also after looking elsewhere. With none open, that place shows what is still open from all meetings, by topic. From Wispr Flow only the notes are read, never the transcript, and nothing is changed there. The keys for it stay on the server. It can be switched off under Settings, Screens.
- **What belongs here:** a line on a list, such as "projects outside work". Claude reads it whenever it chooses a list.
- **Ask:** questions about the tasks and the time, on a page of its own (above Search, or G then A). It looks up what it says in the tasks on the device, shows tasks as rows that open beside the conversation, and days as bars of how full work and private time are. It can suggest to move, finish, drop, change or add tasks, with the effect on the day; nothing changes until that is approved, and one undo takes it back. Everything in a task can be changed this way: title, description, checklist, subtasks, tags, list, priority, length, reminders, repeats and who it waits for. It uses only the lists and tags you have, and says so when links or numbers in a description would get lost. Private tasks are kept out of work hours, and work out of private time, unless the owner names the time. The question and the tasks it needs go to Claude at Anthropic; the last 40 conversations stay on the device and are deleted at sign-out. It can be switched off under Settings, Screens.
- **Help with tasks:** all of it by Claude at Anthropic, in the language of the task.
  - **New tasks are polished:** a task is saved at once. When you leave it, its title is corrected and gets an emoji, a description you wrote is improved, and key words for the search are added below it, under a line. One tap takes that back. Numbers and links always stay, no description is made up, and what you change in the meantime is left alone. Its title and description are sent for this.
  - **List and tags for new tasks:** chosen in the same moment, only from the lists and tags you have, going by your own tasks. What you chose yourself stays, and so does the list you add a task in. A task that no list fits stays in the Inbox, which shows only while something is in it. Without a connection it waits there too, and is sorted once the connection is back. The title and up to 60 earlier titles are sent for this. Both can be switched off under Settings, New tasks.
  - **Improve:** a button in a task that suggests a clearer title, a description, key words and a checklist. You choose which of them to use. A title that will be hard to understand later gets a hint.
  - **A first step:** a task that was postponed five times offers a start of 15 minutes or less, put in the next free time as a subtask, or to let the task go.
  - **Tidy up:** in All, in the Inbox and in the view menu of Today, one list of suggestions for its tasks and for those that have waited two months without a date: a list and tags, let it go, or leave it. All of it is applied with one click and taken back with one undo.
  - **Ask about a task:** a conversation inside the task. Claude knows the task, with its description and comments, and can search the web, for example to compare prices. The answer shows its sources and can be saved to the task as a comment. Only here are search terms sent to the web.
- **Similar tasks:** while you write a new task, SmartDay shows a task like it that is already there. This is worked out on the device.
- **Matrix:** four boxes by urgency and importance, each with its tasks on one line under Overdue, Today, Tomorrow, Next 7 days and Later. Groups fold, and a task dragged to another box takes on what that box asks for. The boxes only sort; new tasks are written elsewhere, or anywhere with N.
- **Habits, focus, progress, recap:** habits as a list of the week or as cards with their last months, and charts of what was done, by priority, list, tag and day of the year. A task shows how much focus it took, its subtasks included, and when.
- **Light and dark:** light from 07:00 and dark from 19:00 by default. Change the times, or choose always light, always dark or the device's own setting, under Settings, Look. "Switch to light" or "Switch to dark" in Search lasts until the next scheduled change. Each device keeps its own choice.
- **Import and backup:** imports the backup file of another task app; saves and restores everything as one file; exports tasks as CSV.

## How it works

| Part | Where |
| --- | --- |
| App (React, TypeScript, Vite) | `src/` |
| Local database and list of unsent changes (Dexie) | `src/lib/db.ts`, `src/lib/store.ts` |
| Sync with Supabase | `src/lib/sync.ts` |
| Offline cache and notifications | `src/sw.ts` |
| Reminder logic shared by app and server | `src/lib/reminders.ts` |
| Server that sends push notifications | `server/remind.ts`, built into `supabase/functions/remind/` |
| Database tables and access rules | `supabase/migrations/` |
| Fields: lists to pick from, dates, times, numbers, colours | `src/components/fields.tsx`, `time-field.tsx`, `month-grid.tsx`; `Stepper`, `Switch` and `ColorPick` in `src/ui.tsx`. Use these rather than the browser's own |
| Date pop-up, its menus and the day plan | `src/components/date-picker.tsx`, `date-menus.tsx`, `day-plan.tsx`; the logic is in `src/lib/when.ts` |
| How often a task was postponed, read from its activity (`task_events`) | `src/lib/postpone.ts`. Change dates through `setMany` or `setDay` in `src/lib/tasks.ts`, which note the change |
| Plan: the proposal, worked out without touching any task, and its page | `src/lib/planner.ts`, `src/views/plan.tsx`; the rules form is `src/components/plan-rules.tsx`, the chooser for a time of your own `src/components/plan-time.tsx`. `applyPlan` in `src/lib/tasks.ts` saves it as one change |
| Meetings from a screenshot | `src/components/outlook.tsx` is the window, `src/lib/meetings.ts` compares the picture with the tasks, `src/lib/screenshot.ts` checks what was read. `server/outlook.ts` and `server/read-calendar.ts` have the picture read, built into `supabase/functions/outlook/` |
| Changing the plan in words, and guessed lengths | `src/components/plan-words.tsx` is the box, `src/lib/requests.ts` tells Claude the plan and checks what comes back, `src/lib/guesses.ts` keeps the lengths. `server/planning.ts` holds the instructions, built with `server/plan.ts` into `supabase/functions/plan/` |
| Ask | `src/views/ask.tsx` is the page, `src/components/answer.tsx` and `src/components/day-chart.tsx` how an answer looks, `src/lib/ask.ts` the conversation, `src/lib/lookups.ts` what Claude can look up on the device, `src/lib/offers.ts` its suggestions and the rules they have to keep, `src/lib/edits.ts` the same for what is inside a task (shown by `src/components/offer-details.tsx`), `src/lib/schedule.ts` the free time, `src/lib/answer.ts` the marks in an answer that become tasks and bars. `server/ask.ts` and `server/chat.ts` pass the conversation to Claude, built into `supabase/functions/ask/`; the instructions and the lookups' descriptions are in `server/chat.ts` |
| Help with tasks | `src/components/new-task-help.tsx`, `task-help.tsx` and `tidy-up.tsx` are what you see; `src/lib/filing.ts` (new tasks: wording, list and tags), `src/lib/keywords.ts` (the key words below a description), `src/lib/assistant.ts` (improving and first steps) and `src/lib/tidying.ts` ask Claude and check what comes back. `server/assisting.ts` holds the instructions, built with `server/assist.ts` into `supabase/functions/assist/` |
| Similar tasks | `src/lib/twins.ts` |
| Follow-ups and topics | `src/lib/waiting.ts` holds the rules, `src/components/waiting.tsx` what you see, `src/components/finish.ts` asks before a topic with open steps closes |
| Meetings | `src/views/meetings.tsx` is the page, `src/components/steps-review.tsx` the review, `src/lib/next-steps.ts` asks Claude, checks what comes back and saves it. The instructions are in `server/assisting.ts` |
| Wispr Flow | `src/components/wispr.tsx` and `src/lib/wispr.ts` in the app; `server/notetaker.ts` signs in there and reads the meetings, built with `server/wispr.ts` into `supabase/functions/wispr/`. The keys are in the table `private.wispr` |
| Asking about a task | `src/components/task-talk.tsx`, with the same conversation as Ask: `src/lib/ask.ts` keeps one for its page and one for each task. The part about the web is in `server/chat.ts` |
| Rich text notes, stored as Markdown | `src/components/notes.tsx`, `src/lib/richtext.ts` |
| Import from another task app | `src/views/import.tsx` |
| Colours, type and shapes (the Daylight design system, shared with Kairos) | `src/styles.css` |
| Light and dark by time of day | `src/lib/appearance.ts`; `public/theme.js` repeats the rule for the first paint |
| Icons for lists and tags | `src/lib/list-icons.ts`, `src/components/item-icon.tsx` |

Lists, tags and habits show an interface icon: the one picked in their editor, else one guessed from an emoji or a word in the name. Stored names and emoji are left as they are, because a later import finds lists and tags by them.

Every change is saved on the device first, then sent to Supabase. When two devices change the same task, each field keeps its latest value. All rows are private to their owner through row-level security.

## Working on it

```bash
npm install
```

```bash
npm run dev
```

Open http://localhost:5199/?demo to try it with made-up data and no account (development only).

```bash
npm run typecheck
```

```bash
npm test
```

The address and key in `.env` are the public ones that every browser receives. Exports from other apps go in `import-data/`, which Git ignores.

### Putting it live

Every merge to `main` is built and published by Cloudflare. The connection is set in the Cloudflare dashboard, on the `smartday` Worker under Settings, Builds: repository `konporeba/smart-day`, branch `main`, build command `npm run build`, deploy command `npx wrangler deploy`. The build's log is there too.

`server/site.ts` runs on that Worker too. It answers "not found" when a file is missing. For a moment after an update some files are, and without it a browser would get the app's page in their place and keep it, so the app would stay blank.

Other branches get a preview at an address of their own through `npx wrangler preview`, which needs the `previews` block in `wrangler.jsonc`. A preview works with the same Supabase project as the live app, so changes made there after signing in are real.

Apply new files in `supabase/migrations/` to the database before merging: an app that sends a column the database does not have cannot sync. A file that drops something goes the other way round: first the new app and the new `remind` function, then the file, because the ones before still read what it removes.

To publish by hand from a computer that is signed in to Cloudflare:

```bash
npm run deploy
```

After changing `server/remind.ts`, `server/push.ts`, `src/lib/reminders.ts`, or the default rules or `areaBy` in `src/lib/planner.ts`, run `npm run build:remind` and deploy the `remind` function to Supabase.

After changing `server/outlook.ts`, `server/read-calendar.ts` or `src/lib/screenshot.ts`, run `npm run build:outlook` and deploy the `outlook` function, which only answers signed-in users. It needs an Anthropic API key, saved in Supabase under Edge Functions, Secrets as `ANTHROPIC_API_KEY`. By estimate, a picture costs 5 to 10 US cents.

After changing `server/plan.ts`, `server/planning.ts`, `server/read-calendar.ts` or `src/lib/planning.ts`, run `npm run build:plan` and deploy the `plan` function. It uses the same key. By estimate, a typed request costs 3 to 4 US cents and a set of guessed lengths 1 to 2.

After changing `server/ask.ts`, `server/chat.ts` or `server/read-calendar.ts`, run `npm run build:ask` and deploy the `ask` function. It uses the same key. A question is estimated to cost 5 to 10 US cents, more in a long conversation, and 20 to 50 when it searches the web. A new lookup goes in both `server/chat.ts` and `src/lib/lookups.ts`; deploy the app before the function, so that Claude does not ask for something the app cannot do yet.

After changing `server/assist.ts`, `server/assisting.ts`, `server/read-calendar.ts` or `src/lib/assist.ts`, run `npm run build:assist` and deploy the `assist` function. It uses the same key. By estimate, a new task costs about 2 US cents, or far less than one when only its list and tags are chosen, an improvement or a first step 2 to 4 US cents, tidying up about 5 for every 15 tasks, and the notes of a meeting 5 to 20.

After changing `server/wispr.ts`, `server/notetaker.ts` or `src/lib/notetaker.ts`, run `npm run build:wispr` and deploy the `wispr` function without JWT verification: after signing in, Wispr Flow sends the browser there without a token. The function checks every other request itself.

## Letting someone sign up

Add their address in the Supabase SQL editor:

```sql
insert into private.allowed_emails values ('name@example.com');
```

## Licence

MIT, see [LICENSE](LICENSE). The Geist fonts in `public/fonts/` have a licence of their own, the SIL Open Font License in `public/fonts/OFL.txt`.
