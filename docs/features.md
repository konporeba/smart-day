# What SmartDay does

[← Back to the README](../README.md)

**Every day:** [Tasks](#tasks) · [Repeats and reminders](#repeats-and-reminders) · [Calendar](#calendar) · [Matrix](#matrix) · [Habits, focus and progress](#habits-focus-and-progress)

**Planning:** [Plan](#plan) · [Postponed tasks](#postponed-tasks) · [Waiting for someone](#waiting-for-someone) · [Topics](#topics)

**With Claude:** [Ask](#ask) · [Meetings](#meetings) · [Help with tasks](#help-with-tasks) · [What is sent to Claude](#what-is-sent-to-claude)

**The app itself:** [Light and dark](#light-and-dark) · [Backup](#backup)

## Tasks

- **Organise:** lists, sections, nested tags, subtasks, checklists, templates and files.
- **Write:** rich text notes and comments. Type `/` in a note for headings, lists, check items and quotes.
- **Look:** list, board and timeline views.
- **Prioritise:** signal bars show the priority: three for high, two for medium, one for low.
- **Type dates** in English or Polish: "tomorrow 9:15", "jutro o 15". A new subtask understands them too, with `#tag` and `!high`.
- **Go back:** progress, history, Trash and undo.
- **No doubles:** while you write a new task, SmartDay shows a task like it that is already there. This is worked out on the device.

**Planning a time.** A task's date opens right below it. Under Duration, the rest of that day is shown beside the fields: drag the task to a free time, or pull its ends to change the length.

## Repeats and reminders

- Daily to yearly rules, workdays, chosen dates, or a repeat after completion.
- Deleting or moving a repeating task asks what it is for: only this one, this and all later ones, or all open ones.
- In the calendar, every later day can be opened, dragged, finished, skipped or deleted on its own.
- A task can have several reminders. They come as notifications on every device where they are switched on under Settings, Reminders. Nothing pops up inside the app.

## Calendar

![The calendar in its week view](images/calendar.webp)

**Views:** day, 3 days, week, month, year and agenda. A computer also has Custom, any number from 2 to 14 days counted from today. A phone opens on a single day.

**What a task shows:** the colour of its list, its start and end, and a round box that closes it without opening it. In the month only the start fits; point at a task to see both.

| To do this | On a computer | On a phone |
| --- | --- | --- |
| Add a task | Click a free time | Hold a free time, then drag |
| Add one for any date | New task | New task, on a page of its own |
| Move it | Drag it | Hold it, then drag |
| Change its length, down to 15 minutes | Drag its upper or lower edge | Hold its lower end, then drag; or hold the task and let go for two handles |
| Open it | Click it, for a card beside it | Tap it |
| See its menu | Right-click it | Hold it, let go, then hold once more |

A completed task stays where it is, but its length can still be changed.

On the phone's page for a new task, Add or Back adds it, and the cross discards it.

## Matrix

- Four boxes by urgency and importance.
- Each groups its tasks under Overdue, Today, Tomorrow, Next 7 days and Later. Groups fold.
- A task dragged to another box takes on what that box asks for.
- The boxes only sort. Write new tasks elsewhere, or anywhere with <kbd>N</kbd>.

## Habits, focus and progress

- **Habits:** a list of the week, or cards with their last months.
- **Focus:** a task shows how much focus it took, its subtasks included, and when.
- **Progress and recap:** charts of what was done, by priority, list, tag and day of the year.

## Plan

A proposal for tomorrow, 3 days or 7 days, or on a computer any number from 2 to 14 days. It always opens on tomorrow, and nothing changes before **Apply**. One Undo takes it all back.

**What it does**

1. Goes through what is overdue, missed, overlapping or too much, and suggests an answer to each.
2. Gives the other tasks a time.
3. Shows the days as they would become, with how full work and private time are in percent.

It also asks about overlaps in the two weeks after the planned days.

**The rules it keeps**

- Work stays in work hours, and private tasks outside them.
- The first free time goes to the highest priority, then to what was postponed most often, then to what is overdue.
- Meetings and repeating tasks are never moved.
- Nothing in a plan is shorter than 15 minutes.

The hours, and which lists are work, meetings, private or workouts, are under Settings, Planning.

**Changing it by hand.** "Pick a time" offers what is free on any day, or takes any other time. Tasks can also be dragged in the days themselves, and the rest of the plan makes way. What you leave as it is, or put at a time of your own, is not asked about again until something about it changes.

**Changing it in words.** The box on the page takes sentences such as:

- "keep Tuesday evening free"
- "the report on Monday morning"
- "the call takes 15 minutes"
- "make Thursday lighter"

Each request stays in sight as what it does, and can be taken back. Claude only works out what is meant; the app makes the plan and keeps to its rules.

**Guessed lengths.** Claude guesses how long a task takes that does not say so, once for each task, marked with a star and open to change. "Guess missing lengths" in the planning rules switches that off.

**Evening planning.** A message at a time you choose, only when tasks are still open or tomorrow's have no time yet. It opens Plan. It is off until switched on under Settings, Reminders.

## Postponed tasks

A task counts how often its due date moved to a later day:

| Colour | Postponed |
| --- | --- |
| Grey | 1× or 2× |
| Amber | From 3× |
| Red | From 5×: time to rethink the task |

Moves made on one day count as one, the first hour of a new task is planning, and a repeating task starts anew with each date. Progress shows how often tasks were postponed, and which open ones the most.

## Waiting for someone

A task that somebody else does can wait for them, by name. It then has a day to check: three workdays on, unless it had a date. On that day it asks whether it is done:

- **Closed**
- **Not yet**, which gives it a new day and counts how often you asked
- **Now mine**

Such tasks take no time in Plan and never count as postponed. They stand together under Waiting, also by person.

## Topics

A task with subtasks shows how many of them are closed. When all are, it offers to close as well. It asks first when some are still open.

## Ask

Questions about your tasks and time, on a page of its own: above Search, or <kbd>G</kbd> then <kbd>A</kbd>.

- **Answers from your tasks.** It looks up what it says in the tasks on the device. Tasks appear as rows that open beside the conversation, and days as bars of how full they are.
- **Suggestions you approve.** It can suggest to move, finish, drop, change or add tasks, with the effect on the day. Nothing changes until you approve, and one undo takes it back.
- **Everything in a task** can be changed this way: title, description, checklist, subtasks, tags, list, priority, length, reminders, repeats and who it waits for.
- **It is careful.** It uses only the lists and tags you have, and says so when links or numbers in a description would get lost. Private tasks stay out of work hours, and work out of private time, unless you name the time.

The last 40 conversations stay on the device and are deleted at sign-out. Ask can be switched off under Settings, Screens.

## Meetings

### Next steps from notes

Connect Wispr Flow once, and the meetings of the last 30 days are listed, with a count of the new ones. Or paste notes from elsewhere. Open a meeting, and Claude finds the next steps in its notes.

1. **Choose** My task, Follow up or Skip for each step.
2. **Check where it goes.** Steps go under one of your open tasks when they belong to it, or under a new topic, in a list chosen by what the topic is about and never in a list for meetings. Topics and steps get tags the way new tasks do.
3. **Save.** Everything can be changed before that, and one Undo takes it all back.

Good to know:

- Steps that are there already are skipped, and others that sound alike are pointed out.
- What the notes say is finished can be ticked to close.
- Each new task keeps a line saying which meeting it came from, with a link to the notes.
- What was read stays there until it is saved, also after looking elsewhere.
- With no meeting open, the page shows what is still open from all of them, by topic.

From Wispr Flow only the notes are read, never the transcript, and nothing is changed there. The keys for it stay on the server. Meetings can be switched off under Settings, Screens.

### Your calendar from an Outlook screenshot

"Add Outlook screenshot" on the Plan page reads a picture of the work calendar, without a connection to Outlook.

- Each meeting gets a number in the picture and a line beside it: new, already in SmartDay (also when ticked off), moved, or hard to read.
- One that might be there under another title is not added unless you tick it.
- It asks about meetings that are cancelled or missing from the picture.
- Events that take the whole day are left out.

Nothing is saved before you agree, and one Undo takes it back. The picture is not kept in SmartDay.

## Help with tasks

All of it by Claude, in the language of the task.

| Help | Where | What it does |
| --- | --- | --- |
| **Polish** | New tasks and subtasks | Corrects the title and adds an emoji, improves a description you wrote, and adds key words for the search |
| **List and tags** | New tasks; tags for new subtasks | Chooses from the ones you have, going by your own tasks |
| **Improve** | A button in a task | Suggests a clearer title, a description, key words and a checklist; you choose which to use |
| **A first step** | A task postponed five times | Offers a start of 15 minutes or less in the next free time, or to let the task go |
| **Tidy up** | All, Inbox, the view menu of Today | One list of suggestions: a list and tags, let it go, or leave it |
| **Ask about a task** | Inside the task | A conversation that knows the task, with its description and comments, and can search the web |

**New tasks** are saved at once and polished when you leave them.

- One tap takes the polish back. Numbers and links always stay, no description is made up, and what you change in the meantime is left alone.
- A subtask you add is polished too, with the title of its task in mind. It always stays in the list of its task.
- A list or tags you chose yourself stay, and so does the list you add a task in.
- A task that no list fits stays in the Inbox, which shows only while something is in it. Without a connection a task waits there too, and is sorted once the connection is back.
- Polishing and sorting can both be switched off under Settings, New tasks.

**Improve** also gives a hint when a title will be hard to understand later.

**A first step** is added as a subtask.

**Tidy up** also covers tasks that have waited two months without a date. All of it is applied with one click and taken back with one undo.

**Ask about a task** can, for example, compare prices. The answer shows its sources and can be saved to the task as a comment.

**What belongs here** is a line you can write on a list, such as "projects outside work". Claude reads it whenever it chooses a list.

## What is sent to Claude

Claude is a paid service of Anthropic. This is what each feature sends there:

| Feature | What is sent |
| --- | --- |
| Plan: requests in words, guessed lengths | The titles and lists of the open tasks, never the descriptions. Requests and guesses stay on the device and are deleted at sign-out |
| Outlook screenshot | The picture |
| Meetings | The notes, your name in them, the titles of your open topics and their steps, your lists and tags, and similar earlier titles |
| Ask | The question and the tasks it needs |
| Polish a new task | Its title and description, and for a subtask the title of its task |
| List and tags for a new task | Its title, for a subtask that of its task, your lists and tags, and up to 60 earlier titles |
| Ask about a task | The conversation and the task, with its description and comments. Only here are search terms sent to the web |
| Improve, A first step | The task |
| Tidy up | The tasks, with the start of their descriptions, your lists and tags, and similar earlier titles |

## Light and dark

- Light from 07:00 and dark from 19:00 by default.
- Under Settings, Look, change the times, or choose always light, always dark or the device's own setting.
- "Switch to light" or "Switch to dark" in Search lasts until the next scheduled change.
- Each device keeps its own choice.

## Backup

Saves and restores everything as one file, and exports tasks as CSV.
