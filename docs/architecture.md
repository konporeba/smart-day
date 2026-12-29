# How SmartDay is built

[← Back to the README](../README.md)

A React app that keeps its own database on the device, syncs it with Supabase, and asks Claude for help through small server functions. Cloudflare serves the app.

```mermaid
flowchart LR
  subgraph device[On your device]
    app[App<br>React] <--> local[(Local database<br>Dexie)]
  end
  subgraph supabase[Supabase]
    data[(Database)]
    fn[Functions]
    data --> fn
  end
  local <-->|sync| data
  app --> fn
  fn --> claude[Claude]
  fn --> wispr[Wispr Flow]
  fn -->|notifications| app
```

## Rules to keep

- **The device comes first.** Every change is saved there, then sent to Supabase. When two devices change the same task, each field keeps its latest value.
- **Rows are private** to their owner through row-level security.
- **Claude suggests, the app checks.** Whatever comes back is checked against the app's own rules before it is shown or saved.
- **Change dates through `setMany` or `setDay`** in `src/lib/tasks.ts`. They note the change, which is how postponing is counted.
- **Use the app's own fields** in `src/components/fields.tsx` and `src/ui.tsx` rather than the browser's.
- **Leave stored names and emoji as they are.** Lists, tags and habits show an interface icon: the one picked in their editor, else one guessed from an emoji or a word in the name.

## Where things are

### The base

| Part | Where |
| --- | --- |
| App (React, TypeScript, Vite) | `src/` |
| Local database and list of unsent changes | `src/lib/db.ts`, `src/lib/store.ts` |
| Sync with Supabase | `src/lib/sync.ts` |
| Offline cache and notifications | `src/sw.ts` |
| Database tables and access rules | `supabase/migrations/` |
| Reminder logic shared by app and server | `src/lib/reminders.ts` |
| Server that sends push notifications | `server/remind.ts` |

### Look and fields

| Part | Where |
| --- | --- |
| Colours, type and shapes (the Daylight design system, shared with Kairos) | `src/styles.css` |
| Light and dark by time of day | `src/lib/appearance.ts`; `public/theme.js` repeats the rule for the first paint |
| Icons for lists and tags | `src/lib/list-icons.ts`, `src/components/item-icon.tsx` |
| Lists to pick from, dates, times, numbers, colours | `src/components/fields.tsx`, `time-field.tsx`, `month-grid.tsx`; `Stepper`, `Switch` and `ColorPick` in `src/ui.tsx` |
| Date pop-up, its menus and the day plan | `src/components/date-picker.tsx`, `date-menus.tsx`, `day-plan.tsx`; the logic is in `src/lib/when.ts` |
| Rich text notes, stored as Markdown | `src/components/notes.tsx`, `src/lib/richtext.ts` |

### Tasks

| Part | Where |
| --- | --- |
| How often a task was postponed, read from its activity (`task_events`) | `src/lib/postpone.ts` |
| Similar tasks | `src/lib/twins.ts` |
| Follow-ups and topics: the rules | `src/lib/waiting.ts` |
| What you see of them | `src/components/waiting.tsx` |
| The question before a topic with open steps closes | `src/components/finish.ts` |

### Plan

| Part | Where |
| --- | --- |
| The proposal, worked out without touching any task | `src/lib/planner.ts` |
| The page | `src/views/plan.tsx` |
| The rules form, and the chooser for a time of your own | `src/components/plan-rules.tsx`, `plan-time.tsx` |
| Saving it as one change | `applyPlan` in `src/lib/tasks.ts` |
| The box for changes in words | `src/components/plan-words.tsx` |
| Telling Claude the plan, and checking what comes back | `src/lib/requests.ts` |
| Guessed lengths | `src/lib/guesses.ts` |
| Instructions for Claude | `server/planning.ts` |

### Ask

| Part | Where |
| --- | --- |
| The page | `src/views/ask.tsx` |
| How an answer looks | `src/components/answer.tsx`, `day-chart.tsx` |
| Marks in an answer that become tasks and bars | `src/lib/answer.ts` |
| The conversation: one for the page, and one for each task | `src/lib/ask.ts` |
| What Claude can look up on the device | `src/lib/lookups.ts` |
| Its suggestions, and the rules they have to keep | `src/lib/offers.ts` |
| The same for what is inside a task | `src/lib/edits.ts`, shown by `src/components/offer-details.tsx` |
| Free time | `src/lib/schedule.ts` |
| Asking about a single task | `src/components/task-talk.tsx` |
| Instructions, the lookups' descriptions and the web search | `server/chat.ts` |

### Help with tasks

| Part | Where |
| --- | --- |
| What you see | `src/components/new-task-help.tsx`, `task-help.tsx`, `tidy-up.tsx` |
| New tasks: wording, list and tags | `src/lib/filing.ts` |
| Key words below a description | `src/lib/keywords.ts` |
| Improving, and first steps | `src/lib/assistant.ts` |
| Tidying up | `src/lib/tidying.ts` |
| Instructions for Claude | `server/assisting.ts` |

### Meetings

| Part | Where |
| --- | --- |
| The page, and the review of the steps | `src/views/meetings.tsx`, `src/components/steps-review.tsx` |
| Asking Claude, checking what comes back, saving it | `src/lib/next-steps.ts`; the instructions are in `server/assisting.ts` |
| Wispr Flow in the app | `src/components/wispr.tsx`, `src/lib/wispr.ts` |
| Signing in to Wispr Flow and reading the meetings | `server/notetaker.ts`; the keys are in the table `private.wispr` |
| Outlook screenshot: the window | `src/components/outlook.tsx` |
| Comparing the picture with the tasks | `src/lib/meetings.ts` |
| Checking what was read | `src/lib/screenshot.ts` |
| Having the picture read | `server/read-calendar.ts` |

## Server functions

Each is written in `server/` and built into `supabase/functions/`. [Putting it live](deployment.md#server-functions) says when to build and deploy which.

| Function | Starts in | For |
| --- | --- | --- |
| `remind` | `server/remind.ts` | Push notifications |
| `plan` | `server/plan.ts` | Changing the plan in words, guessed lengths |
| `ask` | `server/ask.ts` | Ask, and asking about a task |
| `assist` | `server/assist.ts` | Help with tasks, next steps from notes |
| `outlook` | `server/outlook.ts` | Reading a calendar screenshot |
| `wispr` | `server/wispr.ts` | Meetings from Wispr Flow |
