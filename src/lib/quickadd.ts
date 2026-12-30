import { addDays, allDayIso, dayKey, fromDay, fromLocal, weekday } from './dates';
import type { Priority, Task } from './types';

export type Parsed = {
  title: string;
  tags: string[];
  list: string | null;
  priority: Priority | null;
  day: string | null;
  minutes: number | null;
  endMinutes: number | null;
  repeat: string | null;
  /** What was recognised, as typed, for highlighting. */
  found: string[];
};
const L = '(?<![\\p{L}\\p{N}])';
const R = '(?![\\p{L}\\p{N}])';
const re = (body: string) => new RegExp(`${L}(?:${body})${R}`, 'iu');

const DAYS: [string, number][] = [
  ['mondays?|mon|poniedzia[lł](?:ek|ku)|pon', 0],
  ['tuesdays?|tues?|wtorek|wt', 1],
  ['wednesdays?|wed|[sś]rod[aęe]|[sś]r', 2],
  ['thursdays?|thurs?|thu|czwartek|czw', 3],
  ['fridays?|fri|pi[aą]tek|pt', 4],
  ['saturdays?|sat|sobot[aęe]|sob', 5],
  ['sundays?|sun|niedziel[aęe]|niedz|ndz', 6],
];
const ANY_DAY = DAYS.map(([d]) => d).join('|');
const MONTHS = [
  'jan(?:uary)?|stycz(?:nia|e[nń])|sty',
  'feb(?:ruary)?|lut(?:ego|y)',
  'mar(?:ch|ca|zec)?',
  'apr(?:il)?|kwi(?:etnia|ecie[nń])?',
  'may|maja?',
  'june?|czerw(?:ca|iec)|cze',
  'july?|lip(?:ca|iec)?',
  'aug(?:ust)?|sier(?:pnia|pie[nń])|sie',
  'sept?(?:ember)?|wrze(?:[sś]nia|sie[nń])|wrz',
  'oct(?:ober)?|pa[zź]dziernika?|pa[zź]',
  'nov(?:ember)?|listopada?|lis',
  'dec(?:ember)?|grud(?:nia|zie[nń])|gru',
];
const ANY_MONTH = MONTHS.join('|');
const dayOf = (word: string) => DAYS.find(([d]) => new RegExp(`^(?:${d})$`, 'iu').test(word))![1];
const monthOf = (word: string) => MONTHS.findIndex((m) => new RegExp(`^(?:${m})$`, 'iu').test(word)) + 1;
const CODES = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

/** A real calendar day, this year or (when it has passed) next year; null for 31 Feb. */
function dateFrom(d: number, m: number, y: number | null, now: string): string | null {
  const make = (year: number) => {
    const key = `${year}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    return m >= 1 && m <= 12 && d >= 1 && dayKey(fromDay(key)) === key ? key : null;
  };
  if (y !== null) return make(y < 100 ? 2000 + y : y);
  const year = Number(now.slice(0, 4));
  const key = make(year);
  return key && key < now ? make(year + 1) : (key ?? make(year + 1));
}

/** Reads dates, times, repeats, #tags, ~list and !priority from a typed line, in English or Polish. */
export function parseQuickAdd(
  text: string,
  now = new Date(),
  /** `lists`: false where it cannot be put in a list, so that ~ is a sign like any other. */
  opts: { dates: boolean; keepDateText: boolean; lists?: boolean } = { dates: true, keepDateText: false },
): Parsed {
  const today = dayKey(now);
  let rest = ` ${text} `;
  const out: Parsed = {
    title: '',
    tags: [],
    list: null,
    priority: null,
    day: null,
    minutes: null,
    endMinutes: null,
    repeat: null,
    found: [],
  };
  const take = (pattern: RegExp, use: (m: RegExpExecArray) => boolean | void, keep = false) => {
    const m = pattern.exec(rest);
    if (!m || use(m) === false) return false;
    out.found.push(m[0].trim());
    // A kept phrase is masked so later patterns cannot read it twice, then restored.
    rest =
      rest.slice(0, m.index) +
      (keep ? m[0].replace(/\S/g, (c) => String.fromCharCode(0xe000 + kept.push(c) - 1)) : ' ') +
      rest.slice(m.index + m[0].length);
    return true;
  };
  const kept: string[] = [];
  const keep = opts.keepDateText;

  while (
    take(/(?<=\s)#([^\s#]+)/u, (m) => {
      out.tags.push(m[1]!);
    })
  );
  if (opts.lists !== false)
    take(/(?<=\s)~(?:"([^"]+)"|(\S+))/u, (m) => {
      out.list = m[1] ?? m[2]!;
    });
  take(/(?<=\s)!(high|medium|med|low|none|[0-3])(?=\s)/iu, (m) => {
    out.priority = (
      { high: 5, '3': 5, medium: 3, med: 3, '2': 3, low: 1, '1': 1, none: 0, '0': 0 } as Record<
        string,
        Priority
      >
    )[m[1]!.toLowerCase()]!;
  });

  if (opts.dates) {
    const next = (wd: number, from = today) => addDays(from, ((wd - weekday(from) + 6) % 7) + 1);
    // Repeats first: "every monday" must not be read as just "monday".
    take(
      re('every weekday|weekdays|w dni robocze'),
      () => {
        out.repeat = 'FREQ=WEEKLY;INTERVAL=1;BYDAY=MO,TU,WE,TH,FR';
        out.day = weekday(today) > 4 ? next(0) : today;
      },
      keep,
    ) ||
      take(
        re(`(?:every|co|w ka[zż]d(?:y|[aą]))\\s+(${ANY_DAY})(?:\\s*(?:,|and|i)\\s*(${ANY_DAY}))?`),
        (m) => {
          const days = [m[1], m[2]]
            .filter(Boolean)
            .map((w) => dayOf(w!))
            .sort();
          out.repeat = `FREQ=WEEKLY;INTERVAL=1;BYDAY=${days.map((d) => CODES[d]).join(',')}`;
          out.day = days.map((d) => (d === weekday(today) ? today : next(d))).sort()[0]!;
        },
        keep,
      ) ||
      take(
        re(
          '(?:every|co)\\s+(\\d{1,3})\\s+(days?|dni|weeks?|tygodni[ea]?|months?|miesi[aą]c[ey]|miesi[eę]cy|years?|lata?)',
        ),
        (m) => {
          const u = m[2]!.toLowerCase();
          out.repeat = `FREQ=${/^d/.test(u) ? 'DAILY' : /^(w|t)/.test(u) ? 'WEEKLY' : /^m/.test(u) ? 'MONTHLY' : 'YEARLY'};INTERVAL=${Number(m[1])}`;
        },
        keep,
      ) ||
      take(
        re('every ?day|daily|codziennie|co dzie[nń]'),
        () => {
          out.repeat = 'FREQ=DAILY;INTERVAL=1';
        },
        keep,
      ) ||
      take(
        re('every week|weekly|co tydzie[nń]'),
        () => {
          out.repeat = 'FREQ=WEEKLY;INTERVAL=1';
        },
        keep,
      ) ||
      take(
        re('every month|monthly|co miesi[aą]c'),
        () => {
          out.repeat = 'FREQ=MONTHLY;INTERVAL=1';
        },
        keep,
      ) ||
      take(
        re('every year|yearly|annually|co rok(?:u)?'),
        () => {
          out.repeat = 'FREQ=YEARLY;INTERVAL=1';
        },
        keep,
      );

    const set = (day: string | null) => {
      if (!day) return false;
      out.day = day;
      return true;
    };
    take(re('(\\d{4})-(\\d{1,2})-(\\d{1,2})'), (m) => set(dateFrom(+m[3]!, +m[2]!, +m[1]!, today)), keep) ||
      take(
        re('(\\d{1,2})\\.(\\d{1,2})(?:\\.(\\d{4}|\\d{2}))?'),
        (m) => set(dateFrom(+m[1]!, +m[2]!, m[3] ? +m[3] : null, today)),
        keep,
      ) ||
      take(
        re(`(\\d{1,2})(?:st|nd|rd|th)?\\s+(${ANY_MONTH})(?:\\s+(\\d{4}))?`),
        (m) => set(dateFrom(+m[1]!, monthOf(m[2]!), m[3] ? +m[3] : null, today)),
        keep,
      ) ||
      take(
        re(`(${ANY_MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?!:)(?:,?\\s+(\\d{4}))?`),
        (m) => set(dateFrom(+m[2]!, monthOf(m[1]!), m[3] ? +m[3] : null, today)),
        keep,
      ) ||
      take(re('day after tomorrow|pojutrze'), () => set(addDays(today, 2)), keep) ||
      take(re('tomorrow|tmrw?|jutro'), () => set(addDays(today, 1)), keep) ||
      take(re('today|tod|dzi[sś](?:iaj)?'), () => set(today), keep) ||
      take(
        re('next week|(?:w\\s+)?przysz[lł]y(?:m)? tydzie[nń]|w przysz[lł]ym tygodniu'),
        () => set(next(0)),
        keep,
      ) ||
      take(
        re('next month|w przysz[lł]ym miesi[aą]cu'),
        () => {
          const [y, m] = today.split('-').map(Number);
          return set(dayKey(new Date(y!, m!, 1)));
        },
        keep,
      ) ||
      take(
        re(
          '(?:in|za)\\s+(\\d{1,3})\\s+(days?|dni|dzie[nń]|weeks?|tygodni[ea]?|months?|miesi[aą]c[ey]|miesi[eę]cy)',
        ),
        (m) => {
          const n = Number(m[1]);
          if (/^m/i.test(m[2]!)) {
            const d = fromDay(today);
            const at = d.getDate();
            d.setDate(1);
            d.setMonth(d.getMonth() + n);
            d.setDate(Math.min(at, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
            return set(dayKey(d));
          }
          return set(addDays(today, n * (/^(w|t)/i.test(m[2]!) ? 7 : 1)));
        },
        keep,
      ) ||
      take(re('za tydzie[nń]|in a week'), () => set(addDays(today, 7)), keep) ||
      take(
        re(`(?:(next|w przysz[lł](?:y|[aą]))\\s+|(?:on|w|we)\\s+)?(${ANY_DAY})`),
        (m) => {
          // Short forms such as "sat" or "pt" are also ordinary words; they count only when capitalised or after on/next/w.
          const word = m[2]!;
          if (word.length < 4 && m[0].trim() === word && word[0] === word[0]!.toLowerCase()) return false;
          const day = next(dayOf(word));
          return set(
            m[1] &&
              Math.floor((weekday(today) + (Date.parse(day) - Date.parse(today)) / 86_400_000) / 7) === 0
              ? addDays(day, 7)
              : day,
          );
        },
        keep,
      );

    const mins = (h: string, m: string | undefined, half: string | undefined) => {
      let hour = Number(h);
      const p = half?.toLowerCase()[0];
      if (p && (hour < 1 || hour > 12)) return null;
      if (p === 'p' && hour < 12) hour += 12;
      if (p === 'a' && hour === 12) hour = 0;
      const total = hour * 60 + Number(m ?? 0);
      return hour < 24 && Number(m ?? 0) < 60 ? total : null;
    };
    const T = '(\\d{1,2})(?::(\\d{2}))?\\s*([ap]m)?';
    take(
      new RegExp(`${L}(?:from\\s+|od\\s+)?${T}\\s*(?:-|–|to|do)\\s*${T}${R}`, 'iu'),
      (m) => {
        if (!m[2] && !m[3] && !m[5] && !m[6]) return false;
        const a = mins(m[1]!, m[2], m[3] ?? (m[2] ? undefined : m[6]));
        const b = mins(m[4]!, m[5], m[6]);
        if (a === null || b === null || b <= a) return false;
        out.minutes = a;
        out.endMinutes = b;
      },
      keep,
    ) ||
      take(
        new RegExp(`${L}(?:at\\s+|o\\s+|@\\s?)?(\\d{1,2}):(\\d{2})\\s*([ap]m)?${R}`, 'iu'),
        (m) => {
          const v = mins(m[1]!, m[2], m[3]);
          if (v === null) return false;
          out.minutes = v;
        },
        keep,
      ) ||
      take(
        new RegExp(`${L}(?:at\\s+)?(\\d{1,2})\\s*([ap]m)${R}`, 'iu'),
        (m) => {
          const v = mins(m[1]!, undefined, m[2]);
          if (v === null) return false;
          out.minutes = v;
        },
        keep,
      ) ||
      take(
        re('(?:at|o)\\s+(\\d{1,2})'),
        (m) => {
          const v = mins(m[1]!, undefined, undefined);
          if (v === null) return false;
          out.minutes = v;
        },
        keep,
      ) ||
      take(
        re('noon|w po[lł]udnie'),
        () => {
          out.minutes = 720;
        },
        keep,
      );
    if (!out.day && out.minutes !== null)
      out.day = out.minutes > now.getHours() * 60 + now.getMinutes() ? today : addDays(today, 1);
    if (!out.day && out.repeat) out.day = today;
  }
  out.title = rest
    .replace(/[\ue000-\uf8ff]/g, (c) => kept[c.charCodeAt(0) - 0xe000]!)
    .replace(/\s+/g, ' ')
    .trim();
  return out;
}

export function parsedDates(p: Parsed, defaultMinutes = 0): Partial<Task> {
  if (!p.day) return {};
  const repeat = p.repeat ? { repeat_rule: p.repeat } : {};
  if (p.minutes === null)
    return { start_at: allDayIso(p.day), due_at: allDayIso(p.day), all_day: true, ...repeat };
  const at = (m: number) => {
    const d = fromDay(p.day!);
    d.setHours(0, m);
    return fromLocal(d, { all_day: false, floating: false });
  };
  return {
    start_at: at(p.minutes),
    due_at: at(p.endMinutes ?? p.minutes + defaultMinutes),
    all_day: false,
    ...repeat,
  };
}
