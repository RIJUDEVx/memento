import {
  Alert02Icon,
  ArrowDown01Icon,
  ArrowUp01Icon,
  ArrowUpRight01Icon,
  Bookmark01Icon,
  Cancel01Icon,
  CheckmarkBadge01Icon,
  Clock01Icon,
  Comment01Icon,
  Delete02Icon,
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
  Tick02Icon,
} from "@hugeicons/core-free-icons";
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react";

const ICONS = {
  alert: Alert02Icon,
  arrowDown: ArrowDown01Icon,
  arrowUp: ArrowUp01Icon,
  arrowUpRight: ArrowUpRight01Icon,
  bookmark: Bookmark01Icon,
  cancel: Cancel01Icon,
  clock: Clock01Icon,
  comment: Comment01Icon,
  delete: Delete02Icon,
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
  tick: Tick02Icon,
  verified: CheckmarkBadge01Icon,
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
