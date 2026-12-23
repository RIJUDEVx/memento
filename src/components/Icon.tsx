import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowLeft01Icon,
  ArrowRight01Icon,
  ArrowUp01Icon,
  ArrowUpRight01Icon,
  Bookmark01Icon,
  BotIcon,
  Cancel01Icon,
  CheckmarkBadge01Icon,
  Clock01Icon,
  Comment01Icon,
  Copy01Icon,
  Database01Icon,
  Delete02Icon,
  Download01Icon,
  Edit02Icon,
  EyeIcon,
  FilterIcon,
  HeartIcon,
  Image01Icon,
  Link01Icon,
  Loading03Icon,
  PlayIcon,
  PlusSignIcon,
  RefreshIcon,
  RepeatIcon,
  Search01Icon,
  SparklesIcon,
  Tag01Icon,
  TerminalIcon,
  Tick02Icon,
  ZoomInIcon,
  ZoomOutIcon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

const ICONS = {
  alert: Alert02Icon,
  arrowDown: ArrowDown01Icon,
  arrowLeft: ArrowLeft01Icon,
  arrowRight: ArrowRight01Icon,
  arrowUp: ArrowUp01Icon,
  arrowUpRight: ArrowUpRight01Icon,
  bookmark: Bookmark01Icon,
  bot: BotIcon,
  cancel: Cancel01Icon,
  clock: Clock01Icon,
  comment: Comment01Icon,
  copy: Copy01Icon,
  database: Database01Icon,
  delete: Delete02Icon,
  download: Download01Icon,
  edit: Edit02Icon,
  eye: EyeIcon,
  filter: FilterIcon,
  heart: HeartIcon,
  image: Image01Icon,
  link: Link01Icon,
  loading: Loading03Icon,
  play: PlayIcon,
  plus: PlusSignIcon,
  refresh: RefreshIcon,
  repeat: RepeatIcon,
  search: Search01Icon,
  sparkles: SparklesIcon,
  tag: Tag01Icon,
  terminal: TerminalIcon,
  tick: Tick02Icon,
  verified: CheckmarkBadge01Icon,
  zoomIn: ZoomInIcon,
  zoomOut: ZoomOutIcon,
} satisfies Record<string, IconSvgElement>;

export type IconName = keyof typeof ICONS;

export default function Icon({
  name,
  size = 16,
  className,
}: {
  name: IconName;
  size?: number;
  className?: string;
}) {
  return (
    <HugeiconsIcon
      icon={ICONS[name]}
      size={size}
      strokeWidth={1.8}
      primaryColor="currentColor"
      className={className}
      aria-hidden="true"
    />
  );
}
