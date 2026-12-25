import {
  Baby,
  Bike,
  BookOpen,
  Bookmark,
  Bot,
  Brain,
  BriefcaseBusiness,
  Building,
  CalendarDays,
  Camera,
  Car,
  ChartColumn,
  ChartPie,
  CircleUserRound,
  ClipboardList,
  Clock,
  Code,
  Coffee,
  Cpu,
  CreditCard,
  Dumbbell,
  FileText,
  Film,
  Flag,
  Folder,
  Gift,
  Globe,
  GraduationCap,
  Hash,
  Headphones,
  Heart,
  House,
  Inbox,
  Key,
  Leaf,
  Lightbulb,
  List as ListLines,
  Lock,
  type LucideIcon,
  Mail,
  MapPin,
  Monitor,
  Mountain,
  Music,
  Newspaper,
  Palette,
  PartyPopper,
  PawPrint,
  Phone,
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
  Smartphone,
  Sparkles,
  Sprout,
  Star,
  Stethoscope,
  Tag as TagShape,
  Target,
  Trees,
  TrendingUp,
  Trophy,
  Users,
  Utensils,
  Video,
  Wallet,
  Wrench,
  Zap,
} from 'lucide-react';
import { ICON_NAMES, iconFor, type IconName } from '@/lib/list-icons';
import type { List, Tag } from '@/lib/types';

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
