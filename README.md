<div align="center">

<img src="public/icon-192.png" width="88" alt="">

# SmartDay

**A day planner that works out where everything fits, and changes nothing until you say yes.**

Tasks, calendar, priority matrix, habits, focus timer and progress in one app.<br>
On a computer or a phone, offline too, in sync between your devices.

[Open the app](https://smartday.konporeba.workers.dev) · [All features](docs/features.md) · [How it is built](docs/architecture.md) · [Putting it live](docs/deployment.md)

</div>

![The Plan page: decisions about overdue tasks on the left, tomorrow with its free time filled on the right](docs/images/plan.webp)

> Sign-up is limited to approved email addresses. Anyone can [try the demo](#try-it) on their own computer.

## Highlights

### 🗓️ Plan tomorrow in a minute

SmartDay goes through what is overdue, missed or too much, suggests an answer to each, and gives the other tasks a time. Adjust it by dragging, or say it: *"keep Tuesday evening free"*. Meetings never move, and one Undo takes it all back. [More](docs/features.md#plan)

### 💬 Ask about your time

*"How does my week look?"* *"What keeps slipping?"* The answers come with your real tasks and bars of how full each day is. Ask can also suggest changes for you to approve. [More](docs/features.md#ask)

![Ask answers with a chart of how full the days are and the tasks that keep slipping](docs/images/ask.webp)

### 🎙️ Turn meetings into next steps

Connect Wispr Flow or paste your notes, and Claude finds the next steps. For each, choose *My task*, *Follow up* or *Skip*. A screenshot of your Outlook calendar is enough to add the meetings themselves. [More](docs/features.md#meetings)

![The next steps found in the notes of a meeting, each with My task, Follow up or Skip](docs/images/meetings.webp)

### 🎯 See what matters, and what you avoid

The matrix sorts tasks by urgency and importance. Every task also counts how often you postponed it, and after five times SmartDay offers a first step of 15 minutes or less. [More](docs/features.md#matrix)

![The matrix: four boxes by urgency and importance](docs/images/matrix.webp)

### 📱 At home on your phone

| Today | Calendar | Habits |
| :---: | :---: | :---: |
| ![Today on a phone](docs/images/phone-today.webp) | ![The calendar on a phone](docs/images/phone-calendar.webp) | ![Habits on a phone](docs/images/phone-habits.webp) |

## And also

| Feature | In short |
| --- | --- |
| ✅ **[Tasks](docs/features.md#tasks)** | Lists, nested tags, subtasks, checklists, rich notes, files and templates, as a list, board or timeline |
| ⌨️ **[Dates in words](docs/features.md#tasks)** | Type "tomorrow 9:15" or "jutro o 15" |
| 🔁 **[Repeats and reminders](docs/features.md#repeats-and-reminders)** | Flexible rules, with notifications on every device you choose |
| 📅 **[Calendar](docs/features.md#calendar)** | From a single day to a year; drag to move or resize |
| ⏳ **[Waiting for someone](docs/features.md#waiting-for-someone)** | Hand a task over and be asked to check on it |
| ✨ **[Help with tasks](docs/features.md#help-with-tasks)** | Clearer titles, the right list and tags, and a tidy-up of old tasks |
| 🌱 **[Habits, focus and progress](docs/features.md#habits-focus-and-progress)** | Streaks, a timer, and charts of what you got done |
| 🌗 **[Light and dark](docs/features.md#light-and-dark)** | Changes with the time of day |
| 💾 **[Backup](docs/features.md#backup)** | Everything in one file, and tasks as CSV |

## Your data

- **On your device first.** Every change is saved there, then synced. Rows in the database are private to their owner.
- **AI has limits.** Claude, by Anthropic, gets only what a feature needs. [See what is sent, and when](docs/features.md#what-is-sent-to-claude).

## Try it

```bash
npm install
npm run dev
```

Open http://localhost:5199/?demo for made-up data and no account. Its AI answers are made up too, so nothing is sent to Claude.

Before sending a change, run `npm run typecheck` and `npm test`.

**Built with** React, TypeScript, Vite, Dexie, Supabase, Cloudflare Workers and Claude. The [code map](docs/architecture.md) shows where everything is.

## Licence

MIT, see [LICENSE](LICENSE). The Geist fonts in `public/fonts/` have a licence of their own, the SIL Open Font License in `public/fonts/OFL.txt`.
