import {
  Activity,
  Apple,
  Baby,
  BedDouble,
  Bike,
  BookOpen,
  Bookmark,
  Bot,
  Brain,
  Brush,
  BriefcaseBusiness,
  Building,
  CalendarDays,
  Camera,
  Car,
  ChartColumn,
  ChartPie,
  CigaretteOff,
  CircleUserRound,
  ClipboardList,
  Clock,
  Code,
  Coffee,
  Cpu,
  CreditCard,
  Droplets,
  Dumbbell,
  Eye,
  FileText,
  Film,
  Flag,
  Folder,
  Footprints,
  Gamepad2,
  Gift,
  GlassWater,
  Globe,
  GraduationCap,
  HandHeart,
  Hash,
  Headphones,
  Heart,
  House,
  Inbox,
  Key,
  Languages,
  Leaf,
  Lightbulb,
  List as ListLines,
  Lock,
  type LucideIcon,
  Mail,
  MapPin,
  Monitor,
  Moon,
  Mountain,
  Music,
  Newspaper,
  Palette,
  PartyPopper,
  PawPrint,
  PenLine,
  Phone,
  PhoneOff,
  PiggyBank,
  Pill,
  Plane,
  Presentation,
  Puzzle,
  Rocket,
  Server,
  Settings,
  Shield,
  ShoppingBag,
  ShoppingCart,
  ShowerHead,
  Smartphone,
  Smile,
  Sparkles,
  Sprout,
  Star,
  Stethoscope,
  Sun,
  Tag as TagShape,
  Target,
  Timer,
  Trees,
  TrendingUp,
  Trophy,
  Users,
  Utensils,
  Video,
  Wallet,
  WineOff,
  Wrench,
  Zap,
  UserRoundClock,
} from 'lucide-react';
import type { CSSProperties } from 'react';
import { ICON_NAMES, iconFor, type IconName } from '@/lib/list-icons';
import type { Habit, List, Priority, Tag, Task } from '@/lib/types';
import { PRIORITIES } from '@/lib/views';
import { personOf } from '@/lib/waiting';

const SHAPES: Record<IconName, LucideIcon> = {
  list: ListLines,
  inbox: Inbox,
  folder: Folder,
  briefcase: BriefcaseBusiness,
  target: Target,
  star: Star,
  flag: Flag,
  bookmark: Bookmark,
  lightbulb: Lightbulb,
  rocket: Rocket,
  trophy: Trophy,
  zap: Zap,
  sparkles: Sparkles,
  bot: Bot,
  cpu: Cpu,
  code: Code,
  server: Server,
  monitor: Monitor,
  smartphone: Smartphone,
  settings: Settings,
  wrench: Wrench,
  puzzle: Puzzle,
  globe: Globe,
  chart: ChartColumn,
  chartPie: ChartPie,
  trend: TrendingUp,
  presentation: Presentation,
  clipboardList: ClipboardList,
  notes: FileText,
  newspaper: Newspaper,
  calendar: CalendarDays,
  clock: Clock,
  users: Users,
  user: CircleUserRound,
  mail: Mail,
  phone: Phone,
  video: Video,
  building: Building,
  home: House,
  heart: Heart,
  stethoscope: Stethoscope,
  pill: Pill,
  dumbbell: Dumbbell,
  bike: Bike,
  mountain: Mountain,
  trees: Trees,
  leaf: Leaf,
  sprout: Sprout,
  pawPrint: PawPrint,
  baby: Baby,
  utensils: Utensils,
  coffee: Coffee,
  shoppingCart: ShoppingCart,
  bag: ShoppingBag,
  gift: Gift,
  partyPopper: PartyPopper,
  wallet: Wallet,
  piggyBank: PiggyBank,
  creditCard: CreditCard,
  bookOpen: BookOpen,
  graduationCap: GraduationCap,
  brain: Brain,
  plane: Plane,
  car: Car,
  mapPin: MapPin,
  music: Music,
  headphones: Headphones,
  film: Film,
  camera: Camera,
  palette: Palette,
  shield: Shield,
  key: Key,
  lock: Lock,
  hash: Hash,
  tag: TagShape,
  languages: Languages,
  droplets: Droplets,
  glass: GlassWater,
  phoneOff: PhoneOff,
  smile: Smile,
  moon: Moon,
  bed: BedDouble,
  sun: Sun,
  footprints: Footprints,
  activity: Activity,
  timer: Timer,
  apple: Apple,
  pen: PenLine,
  brush: Brush,
  shower: ShowerHead,
  eye: Eye,
  gamepad: Gamepad2,
  handHeart: HandHeart,
  cigaretteOff: CigaretteOff,
  wineOff: WineOff,
};
/** A list's icon in its colour. Without a list, the Inbox. */
export function ListIcon({
  list,
  size = 18,
}: {
  list?: Pick<List, 'name' | 'icon' | 'color'> & { kind?: List['kind'] };
  size?: number;
}) {
  const Shape = list ? SHAPES[iconFor(list, list.kind === 'note' ? 'note' : 'list')] : Inbox;
  return <Shape size={size} className="glyph" style={{ color: list?.color ?? undefined }} aria-hidden />;
}
export function TagIcon({ tag, size = 18 }: { tag: Pick<Tag, 'name' | 'icon' | 'color'>; size?: number }) {
  const Shape = SHAPES[iconFor(tag, 'tag')];
  return <Shape size={size} className="glyph" style={{ color: tag.color ?? undefined }} aria-hidden />;
}
const BARS = [
  [1, 5],
  [6.25, 9],
  [11.5, 13],
] as const;
/** How high a priority is, as signal bars: three for high, one for low, and dashes for none. */
export function PriorityIcon({
  level,
  size = 16,
  named,
  button,
  style,
}: {
  level: Priority;
  size?: number;
  /** Says what it is, where no word beside it does. */
  named?: boolean;
  /** On a button, none is three faint bars: dashes would look like the button for more. */
  button?: boolean;
  style?: CSSProperties;
}) {
  const full = { 5: 3, 3: 2, 1: 1, 0: 0 }[level];
  const name = `${PRIORITIES.find((p) => p.value === level)!.name} priority`;
  return (
    <svg
      className="priority"
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="currentColor"
      style={style}
      {...(named ? { role: 'img', 'aria-label': name } : { 'aria-hidden': true })}
    >
      {named && <title>{name}</title>}
      {BARS.map(([x, height], i) =>
        level || button ? (
          <rect
            key={x}
            {...{ x, height, y: 14.5 - height, width: 3.5, rx: 1.1 }}
            opacity={i < full ? 1 : 0.3}
          />
        ) : (
          <rect key={x} {...{ x, y: 7.1, width: 3.5, height: 1.8, rx: 0.9 }} />
        ),
      )}
    </svg>
  );
}
/** Where a task's block has the colour of its list: its priority, and whether someone else has it. */
export function PriorityMark({
  task: t,
  size = 11,
}: {
  task: Pick<Task, 'priority' | 'waiting_for'>;
  size?: number;
}) {
  const who = personOf(t);
  return (
    <>
      {who && <UserRoundClock size={size} className="flagged" aria-label={`Waiting for ${who}`} />}
      {t.priority > 0 && (
        <span className="flagged">
          <PriorityIcon level={t.priority} size={size + 1} named />
        </span>
      )}
    </>
  );
}
/** A habit's icon, on a tile of its colour when `tile` gives the tile's size. */
export function HabitIcon({
  habit,
  size = 18,
  tile,
}: {
  habit: Pick<Habit, 'name' | 'icon' | 'color'>;
  size?: number;
  tile?: number;
}) {
  const Shape = SHAPES[iconFor(habit, 'habit')];
  const color = habit.color ?? 'var(--brand)';
  if (!tile) return <Shape size={size} className="glyph" style={{ color }} aria-hidden />;
  return (
    <span className="habit-tile" style={{ width: tile, ['--c' as string]: color }} aria-hidden>
      <Shape size={size} />
    </span>
  );
}
export function IconPick({
  value,
  color,
  onChange,
}: {
  value: IconName;
  color: string | null;
  onChange: (name: IconName) => void;
}) {
  return (
    <div className="icon-pick" role="group" aria-label="Icon">
      {ICON_NAMES.map((name) => {
        const Shape = SHAPES[name];
        return (
          <button
            key={name}
            type="button"
            className={value === name ? 'on' : ''}
            aria-pressed={value === name}
            // "shoppingCart" reads as "shopping cart".
            aria-label={name.replace(/[A-Z]/g, (c) => ` ${c.toLowerCase()}`)}
            onClick={() => onChange(name)}
          >
            <Shape size={18} style={{ color: value === name ? undefined : (color ?? undefined) }} />
          </button>
        );
      })}
    </div>
  );
}
