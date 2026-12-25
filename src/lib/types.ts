export type Base = {
  id: string;
  created_at: string;
  updated_at?: string;
  deleted_at: string | null;
};
export type ViewMode = 'list' | 'board' | 'timeline';
export type Priority = 0 | 1 | 3 | 5;
export type Status = 0 | 2 | -1;
export type ViewOptions = { view_mode: ViewMode; group_by: string | null; sort_by: string | null };

export type Folder = Base & { name: string; sort_order: number; collapsed: boolean };
export type List = Base &
  ViewOptions & {
    folder_id: string | null;
    name: string;
    icon: string | null;
    color: string | null;
    kind: 'task' | 'note';
    pinned: boolean;
    hidden_from_smart: boolean;
    archived_at: string | null;
    sort_order: number;
  };
export type Section = Base & { list_id: string | null; name: string; sort_order: number };
export type Tag = Base &
  ViewOptions & {
    parent_id: string | null;
    name: string;
    /** Only there once an icon was picked, so other tags never depend on the column. */
    icon?: string | null;
    color: string | null;
    pinned: boolean;
    sort_order: number;
  };
export type FilterRule = {
  match?: 'all' | 'any';
  lists?: string[];
  tags?: string[];
  noTags?: boolean;
  priorities?: Priority[];
  dates?: string[];
  keyword?: string;
  kinds?: ('task' | 'note')[];
};
export type Filter = Base &
  ViewOptions & {
    name: string;
    icon: string | null;
    color: string | null;
    rule: FilterRule;
    pinned: boolean;
    sort_order: number;
  };
export type ChecklistItem = { id: string; title: string; done: boolean; at?: string | null };

/**
 * Dates: start_at and due_at are both null or both set, with start_at <= due_at; a task at one
 * moment has them equal. All-day values hold the calendar day as midnight UTC (last day inclusive)
 * and floating values hold wall-clock time as UTC, so neither moves when the time zone changes.
 */
export type Task = Base & {
  list_id: string | null;
  section_id: string | null;
  parent_id: string | null;
  kind: 'text' | 'checklist' | 'note';
  title: string;
  content: string;
  items: ChecklistItem[];
  start_at: string | null;
  due_at: string | null;
  all_day: boolean;
  time_zone: string | null;
  floating: boolean;
  priority: Priority;
  progress: number;
  status: Status;
  completed_at: string | null;
  reminders: string[];
  repeat_rule: string | null;
  repeat_from: 'due' | 'completion';
  tag_ids: string[];
  pinned: boolean;
  estimate_minutes: number | null;
  estimate_pomos: number | null;
  sort_order: number;
};
export type Comment = Base & { task_id: string; body: string };
export type TaskEvent = Base & { task_id: string; action: string; detail: Record<string, unknown> };
export type Attachment = Base & {
  task_id: string;
  path: string;
  name: string;
  mime: string;
  size_bytes: number;
};
export type Template = Base & {
  kind: Task['kind'];
  title: string;
  content: string;
  items: ChecklistItem[];
  tag_ids: string[];
  sort_order: number;
};
export type HabitSection = Base & { name: string; sort_order: number };
export type Habit = Base & {
  section_id: string | null;
  name: string;
  icon: string | null;
  color: string | null;
  quote: string;
  kind: 'yesno' | 'amount';
  goal: number;
  step: number;
  unit: string;
  repeat_rule: string;
  reminders: string[];
  target_days: number;
  start_date: string | null;
  auto_log: boolean;
  archived_at: string | null;
  sort_order: number;
};
/** status: 0 in progress, 1 missed on purpose, 2 done. */
export type Checkin = Base & {
  habit_id: string;
  day: string;
  value: number;
  goal: number;
  status: 0 | 1 | 2;
  checked_at: string | null;
  note: string;
  mood: number | null;
};
export type FocusSession = Base & {
  kind: 'pomo' | 'stopwatch';
  start_at: string;
  end_at: string;
  pause_seconds: number;
  task_id: string | null;
  habit_id: string | null;
  title: string;
  note: string;
  manual: boolean;
};
export type Countdown = Base & {
  name: string;
  kind: 'countdown' | 'holiday' | 'birthday' | 'anniversary';
  day: string;
  ignore_year: boolean;
  show_age: boolean;
  repeat_rule: string | null;
  reminders: string[];
  note: string;
  icon: string | null;
  color: string | null;
  pinned: boolean;
  archived_at: string | null;
  sort_order: number;
};
export type Preferences = Base & { data: Record<string, unknown> };

export type Tables = {
  folders: Folder;
  lists: List;
  sections: Section;
  tags: Tag;
  filters: Filter;
  tasks: Task;
  comments: Comment;
  task_events: TaskEvent;
  attachments: Attachment;
  templates: Template;
  habit_sections: HabitSection;
  habits: Habit;
  habit_checkins: Checkin;
  focus_sessions: FocusSession;
  countdowns: Countdown;
  preferences: Preferences;
};
export type TableName = keyof Tables;
