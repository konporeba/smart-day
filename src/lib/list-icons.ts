/**
 * Interface icons for lists, tags and habits: the one that was picked, else one guessed from an emoji or
 * from words in the name, else a plain default. Stored names and emoji stay as they are, because a later
 * TickTick import finds lists and tags by them; screens show the name without its emoji, next to the icon.
 */
// prettier-ignore
export const ICON_NAMES = [
  'list', 'inbox', 'folder', 'briefcase', 'target', 'star', 'flag', 'bookmark',
  'lightbulb', 'rocket', 'trophy', 'zap', 'sparkles', 'bot', 'cpu', 'code',
  'server', 'monitor', 'smartphone', 'settings', 'wrench', 'puzzle', 'globe', 'chart',
  'chartPie', 'trend', 'presentation', 'clipboardList', 'notes', 'newspaper', 'calendar', 'clock',
  'users', 'user', 'mail', 'phone', 'video', 'building', 'home', 'heart',
  'stethoscope', 'pill', 'dumbbell', 'bike', 'mountain', 'trees', 'leaf', 'sprout',
  'pawPrint', 'baby', 'utensils', 'coffee', 'shoppingCart', 'bag', 'gift', 'partyPopper',
  'wallet', 'piggyBank', 'creditCard', 'bookOpen', 'graduationCap', 'brain', 'plane', 'car',
  'mapPin', 'music', 'headphones', 'film', 'camera', 'palette', 'shield', 'key',
  'lock', 'hash', 'tag', 'languages', 'droplets', 'glass', 'phoneOff', 'smile',
  'moon', 'bed', 'sun', 'footprints', 'activity', 'timer', 'apple', 'pen',
  'brush', 'shower', 'eye', 'gamepad', 'handHeart', 'cigaretteOff', 'wineOff',
] as const;
export type IconName = (typeof ICON_NAMES)[number];
export const isIconName = (x: string | null | undefined): x is IconName =>
  (ICON_NAMES as readonly string[]).includes(x ?? '');

/** Each icon with the emoji it stands in for, written without variation selectors. */
const EMOJI: Partial<Record<IconName, string>> = {
  home: '🏠🏡🧹🧺🛋',
  target: '🎯',
  lightbulb: '💡',
  briefcase: '💼',
  bot: '🤖',
  settings: '⚙',
  wrench: '🛠🔧🔨',
  globe: '🌐🌍🌎🌏',
  graduationCap: '🎓🏫',
  bookOpen: '📚📖📕📗📘📙',
  heart: '❤🧡💛💚💙💜🖤💗💞',
  wallet: '💰💵💶👛',
  creditCard: '💳',
  piggyBank: '🐷🐖',
  partyPopper: '🎉🥳🎊🎂',
  puzzle: '🧩',
  chart: '📊',
  trend: '📈📉',
  rocket: '🚀',
  shoppingCart: '🛒',
  bag: '🛍',
  gift: '🎁',
  plane: '✈🏖🧳',
  car: '🚗🚙',
  bike: '🚲🚴',
  dumbbell: '💪🏋',
  stethoscope: '🩺🏥',
  pill: '💊',
  mail: '📧✉📩📬',
  phone: '📞☎',
  smartphone: '📱',
  monitor: '💻🖥',
  film: '🎬🍿',
  video: '🎥📹',
  music: '🎵🎶🎸',
  headphones: '🎧',
  palette: '🎨',
  lock: '🔒',
  key: '🔑',
  shield: '🛡',
  calendar: '📅🗓📆',
  clock: '⏰⌛⏳🕐',
  star: '⭐🌟',
  trophy: '🏆🥇',
  sprout: '🌱',
  leaf: '🌿🍃🍀',
  trees: '🌳🌲',
  mountain: '⛰🏔',
  utensils: '🍽🍴🍳🍕',
  coffee: '☕',
  notes: '📝📄🗒',
  clipboardList: '📋',
  folder: '🗂📁📂',
  building: '🏢🏛',
  users: '👥👪',
  user: '👤',
  brain: '🧠',
  pawPrint: '🐾🐶🐱🐕🐈',
  baby: '👶🍼',
  newspaper: '📰',
  camera: '📷📸',
  mapPin: '📍🗺',
  zap: '⚡',
  sparkles: '✨',
  flag: '🚩🏁',
  bookmark: '🔖📌',
  presentation: '🎤',
  inbox: '📥',
  languages: '🗣',
  droplets: '💧💦',
  glass: '🥛🥤',
  phoneOff: '📵',
  smile: '🦷🪥😁😊🙂',
  moon: '🌙🌛',
  bed: '😴🛏💤',
  sun: '☀🌞🌅',
  footprints: '🏃🚶👣',
  activity: '🧘🤸',
  timer: '⏱⏲',
  apple: '🍎🍏🥗🥦',
  pen: '✍✏🖊',
  brush: '🖌🧽',
  shower: '🚿🛁',
  eye: '👁👀',
  gamepad: '🎮🕹',
  handHeart: '🙏🤝',
  cigaretteOff: '🚭🚬',
  wineOff: '🍷🍺',
};
// Marked as free of side effects, so that the server's functions leave it out.
const BY_EMOJI = /* @__PURE__ */ (() =>
  new Map(
    Object.entries(EMOJI).flatMap(([icon, all]) => [...all].map((e) => [e, icon as IconName] as const)),
  ))();
/** Words in a name, English or Polish. The first match wins. */
const WORDS: [RegExp, IconName][] = [
  [/\b(home|house|dom|household)\b/, 'home'],
  [/meeting|spotkan/, 'users'],
  [/\b(work|praca|office|job)\b/, 'briefcase'],
  [/project|projekt/, 'lightbulb'],
  [/automat/, 'settings'],
  [/github|code|dev\b|program/, 'code'],
  [/\bai\b|agent|copilot|llm|gpt/, 'bot'],
  [/\bmcp\b|cpu|tech/, 'cpu'],
  [/fabric|server|database|infra/, 'server'],
  [/power ?bi|report|kpi|dashboard/, 'chart'],
  [/analytic|\bdata/, 'chartPie'],
  [/digital|\bweb|online|internet/, 'globe'],
  [/learn|study|course|nauka|szkolen/, 'graduationCap'],
  [/\bread(ing)?\b|book|ksiaz|książ/, 'bookOpen'],
  [/health|zdrow|doctor|lekarz/, 'heart'],
  [/sport|\bgym|fitness|trening|\brun(ning)?\b/, 'dumbbell'],
  [/financ|money|budget|finans|\bbank/, 'wallet'],
  [/social|party|friend|event/, 'partyPopper'],
  [/system/, 'puzzle'],
  [/\bshop|\bbuy|zakup|grocer/, 'shoppingCart'],
  [/travel|\btrip|podró|urlop|holiday|vacation/, 'plane'],
  [/\bcars?\b|\bauto\b|samoch/, 'car'],
  [/family|rodzin|\bkids|dzieci/, 'users'],
  [/personal|private|prywat|\bme\b/, 'user'],
  [/\bidea|pomys/, 'lightbulb'],
  [/\bgoal|\bcele?\b/, 'target'],
  [/e-?mail/, 'mail'],
  [/\bcalls?\b|phone|telefon/, 'phone'],
  [/garden|ogród|ogrod|plants/, 'leaf'],
  [/langu|język|jezyk|english|angiels/, 'languages'],
  [/water|\bwod[ayęe]\b/, 'droplets'],
  [/teeth|floss|\bząb|\bzęb/, 'smile'],
  [/screen/, 'phoneOff'],
  [/sleep|\bsen\b/, 'bed'],
  [/walk|steps|spacer|bieg/, 'footprints'],
  [/stretch|yoga|joga/, 'activity'],
  [/meditat|medyt/, 'handHeart'],
  [/write|journal|pisan/, 'pen'],
  [/tidy|clean|sprząt/, 'brush'],
];

/** Emoji at the start of a name, with the spaces, dashes or dots that set them apart from it. */
const LEADING =
  /^(?:[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u{FE0F}\u{200D}\u{20E3}])+[\s\-–—_.:]*/u;
/** "🎯 WORK" is shown as "WORK". A name that is only emoji stays. */
export const displayName = (name: string) => name.replace(LEADING, '').trim() || name.trim();

type Item = { name: string; icon?: string | null };
export function iconFor({ name, icon }: Item, kind: 'list' | 'note' | 'tag' | 'habit'): IconName {
  if (isIconName(icon)) return icon;
  // A joined emoji such as 👨‍🎓 is several characters; any of them may be the telling one.
  for (const c of `${icon ?? ''}${LEADING.exec(name)?.[0] ?? ''}`) {
    const hit = BY_EMOJI.get(c);
    if (hit) return hit;
  }
  const words = displayName(name).toLowerCase().replace(/[-_]/g, ' ');
  return (
    WORDS.find(([re]) => re.test(words))?.[1] ??
    ({ list: 'list', note: 'notes', tag: 'hash', habit: 'leaf' } as const)[kind]
  );
}
