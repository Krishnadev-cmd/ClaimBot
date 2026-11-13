// Icons: Phosphor (MIT), imported one by one from the server-safe build, so they render in
// server components and only the icons used reach the browser. The names below are ours;
// pages say <Icon name="clock" /> and never import Phosphor directly.

import { ArrowCounterClockwise } from "@phosphor-icons/react/dist/ssr/ArrowCounterClockwise";
import { ArrowRight } from "@phosphor-icons/react/dist/ssr/ArrowRight";
import { Bell } from "@phosphor-icons/react/dist/ssr/Bell";
import { BookBookmark } from "@phosphor-icons/react/dist/ssr/BookBookmark";
import { BookOpenText } from "@phosphor-icons/react/dist/ssr/BookOpenText";
import { CalendarDots } from "@phosphor-icons/react/dist/ssr/CalendarDots";
import { CaretDown } from "@phosphor-icons/react/dist/ssr/CaretDown";
import { CaretRight } from "@phosphor-icons/react/dist/ssr/CaretRight";
import { ChartLine } from "@phosphor-icons/react/dist/ssr/ChartLine";
import { ChatCircle } from "@phosphor-icons/react/dist/ssr/ChatCircle";
import { Check } from "@phosphor-icons/react/dist/ssr/Check";
import { CheckCircle } from "@phosphor-icons/react/dist/ssr/CheckCircle";
import { Circle } from "@phosphor-icons/react/dist/ssr/Circle";
import { CircleDashed } from "@phosphor-icons/react/dist/ssr/CircleDashed";
import { Clock } from "@phosphor-icons/react/dist/ssr/Clock";
import { ClockCounterClockwise } from "@phosphor-icons/react/dist/ssr/ClockCounterClockwise";
import { Command } from "@phosphor-icons/react/dist/ssr/Command";
import { Copy } from "@phosphor-icons/react/dist/ssr/Copy";
import { DotOutline } from "@phosphor-icons/react/dist/ssr/DotOutline";
import { FunnelSimple } from "@phosphor-icons/react/dist/ssr/FunnelSimple";
import { Gear } from "@phosphor-icons/react/dist/ssr/Gear";
import { GitMerge } from "@phosphor-icons/react/dist/ssr/GitMerge";
import { GitPullRequest } from "@phosphor-icons/react/dist/ssr/GitPullRequest";
import { GithubLogo } from "@phosphor-icons/react/dist/ssr/GithubLogo";
import { Hourglass } from "@phosphor-icons/react/dist/ssr/Hourglass";
import { House } from "@phosphor-icons/react/dist/ssr/House";
import { Kanban } from "@phosphor-icons/react/dist/ssr/Kanban";
import { Lightning } from "@phosphor-icons/react/dist/ssr/Lightning";
import { LinkSimple } from "@phosphor-icons/react/dist/ssr/LinkSimple";
import { List } from "@phosphor-icons/react/dist/ssr/List";
import { ListBullets } from "@phosphor-icons/react/dist/ssr/ListBullets";
import { Lock } from "@phosphor-icons/react/dist/ssr/Lock";
import { MagnifyingGlass } from "@phosphor-icons/react/dist/ssr/MagnifyingGlass";
import { Moon } from "@phosphor-icons/react/dist/ssr/Moon";
import { Play } from "@phosphor-icons/react/dist/ssr/Play";
import { Plus } from "@phosphor-icons/react/dist/ssr/Plus";
import { Prohibit } from "@phosphor-icons/react/dist/ssr/Prohibit";
import { ShieldCheck } from "@phosphor-icons/react/dist/ssr/ShieldCheck";
import { SignOut } from "@phosphor-icons/react/dist/ssr/SignOut";
import { Sparkle } from "@phosphor-icons/react/dist/ssr/Sparkle";
import { Sun } from "@phosphor-icons/react/dist/ssr/Sun";
import { Table } from "@phosphor-icons/react/dist/ssr/Table";
import { Trophy } from "@phosphor-icons/react/dist/ssr/Trophy";
import { User } from "@phosphor-icons/react/dist/ssr/User";
import { Users } from "@phosphor-icons/react/dist/ssr/Users";
import { Warning } from "@phosphor-icons/react/dist/ssr/Warning";
import { WarningCircle } from "@phosphor-icons/react/dist/ssr/WarningCircle";
import { X } from "@phosphor-icons/react/dist/ssr/X";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react/dist/lib/types";

const ICONS = {
  home: House,
  board: Kanban,
  table: Table,
  person: User,
  people: Users,
  book: BookOpenText,
  shield: ShieldCheck,
  log: ListBullets,
  menu: List,
  "issue-open": Circle,
  "issue-closed": CheckCircle,
  "issue-draft": CircleDashed,
  skip: Prohibit,
  pr: GitPullRequest,
  merge: GitMerge,
  clock: Clock,
  check: Check,
  "check-circle": CheckCircle,
  x: X,
  alert: Warning,
  "alert-circle": WarningCircle,
  plus: Plus,
  signout: SignOut,
  repo: BookBookmark,
  lock: Lock,
  bolt: Lightning,
  link: LinkSimple,
  copy: Copy,
  search: MagnifyingGlass,
  sun: Sun,
  moon: Moon,
  "chevron-down": CaretDown,
  "chevron-right": CaretRight,
  "arrow-right": ArrowRight,
  comment: ChatCircle,
  sparkle: Sparkle,
  hourglass: Hourglass,
  graph: ChartLine,
  gear: Gear,
  filter: FunnelSimple,
  command: Command,
  "dot-fill": DotOutline,
  play: Play,
  reset: ArrowCounterClockwise,
  history: ClockCounterClockwise,
  trophy: Trophy,
  github: GithubLogo,
  bell: Bell,
  calendar: CalendarDots,
} satisfies Record<string, PhosphorIcon>;

export type IconName = keyof typeof ICONS;

/** 16px unless the caller sets a size. `fill` for the solid weight (state dots, active tabs). */
export function Icon({ name, className = "", fill = false }: { name: IconName; className?: string; fill?: boolean }) {
  const Glyph = ICONS[name];
  const cls = /(^|\s|:)size-/.test(className) ? className : `size-4 ${className}`;
  return <Glyph aria-hidden weight={fill ? "fill" : "regular"} className={`shrink-0 ${cls}`} />;
}
