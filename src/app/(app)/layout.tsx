import { AutoRefresh } from "@/components/shell/AutoRefresh";
import { CommandPalette } from "@/components/shell/CommandPalette";
import { DevBar } from "@/components/shell/DevBar";
import { TabNav, type Tab } from "@/components/shell/TabNav";
import { NotificationBell } from "@/components/shell/NotificationBell";
import { UserMenu } from "@/components/shell/UserMenu";
import { ThemeToggle } from "@/components/ui/client";
import { Icon } from "@/components/ui/Icon";
import { Logo } from "@/components/ui/primitives";
import { FINISHED } from "@/lib/format";
import { getHealth, getSimState, listIssues } from "@/server/queries";
import { settings } from "@/server/runtime";
import { notifications } from "@/server/me";
import { requireSession } from "@/server/session";

export const dynamic = "force-dynamic";

// The signed-in app, laid out like a GitHub repository:
// header logo / repository, search (command palette), agent status, theme, avatar
// tabs        Board · Your work · Contributors · Rules · Admin · GitHub log
// dev bar development only: the simulated clock and the simulator
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const me = await requireSession();
  const s = settings();
  const development = s.appEnv === "development";
  const admin = me.role === "admin";

  const health = await getHealth().catch((error) => {
    console.error("database not reachable:", error);
    return null;
  });
  const issues = health ? await listIssues().catch(() => []) : [];
  const sim = development && health ? getSimState() : null;
  const inbox = health ? await notifications(me.login).catch(() => ({ items: [], unread: 0 })) : { items: [], unread: 0 };
  const mine = issues.filter((i) => i.holder?.toLowerCase() === me.login.toLowerCase() && !FINISHED.includes(i.status)).length;

  const tabs: Tab[] = [
    { href: "/board", label: "Board", icon: "board", match: ["/issues"], count: issues.filter((i) => !FINISHED.includes(i.status)).length },
    { href: "/me", label: "Your work", icon: "person", count: mine },
    { href: "/calendar", label: "Calendar", icon: "calendar" },
    { href: "/contributors", label: "Contributors", icon: "people" },
    { href: "/rules", label: "Rules", icon: "book" },
    ...(admin ? [{ href: "/admin", label: "Admin", icon: "shield" as const }] : []),
    ...(development ? [{ href: "/github-log", label: "GitHub log", icon: "log" as const }] : []),
  ];

  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-40 border-b border-line bg-header/90 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[1280px] items-center gap-3 px-4 sm:px-6 lg:px-8">
          <Logo href="/board" label={false} />
          <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1 text-sm">
            <span className="hidden text-muted sm:inline">{sim ? sim.repo.split("/")[0] : "claimbot"}</span>
            <span className="hidden text-muted sm:inline">/</span>
            <span className="truncate font-semibold">{sim ? sim.repo.split("/")[1] : "board"}</span>
            <span className={`label ml-2 hidden sm:inline-flex ${development ? "" : "tone-green"}`}>
              {development ? "Development" : "Production"}
            </span>
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <CommandPalette
              issues={issues.map((i) => ({ id: i.id, number: i.number, title: i.title, status: i.status, holder: i.holder }))}
              admin={admin}
              development={development}
            />
            {health && (
              <span
                className="hidden h-8 items-center gap-2 rounded-md border border-line px-2 text-xs lg:inline-flex"
                title={
                  health.ai_enabled ? "Replies are read by the language model" : "Set LLM_ENABLED=true and GROQ_API_KEY to use Groq"
                }
              >
                <span className={` size-2 rounded-full ${health.ai_enabled ? "bg-success" : "bg-muted"}`} />
                <span className="text-muted">Agent</span>
                <span className="font-mono">{health.ai_enabled ? health.ai_model : "rules"}</span>
              </span>
            )}
            <ThemeToggle />
            <NotificationBell items={inbox.items} unread={inbox.unread} now={health?.now ?? new Date().toISOString()} />
            <UserMenu login={me.login} name={me.name} avatar={me.avatar} admin={admin} development={development} />
          </div>
        </div>
        <div className="mx-auto max-w-[1280px] px-4 sm:px-6 lg:px-8">
          <TabNav tabs={tabs} />
        </div>
      </header>
      {sim && <DevBar state={sim} />}

      {!health && (
        <div className="tone-red flex items-center justify-center gap-2 border-b border-(--t-bd) bg-(--t-bg) px-6 py-3 text-sm">
          <Icon name="alert" className="text-danger" />
          Cannot reach the database. Check <code className="font-mono">DATABASE_URL</code> in <code className="font-mono">.env</code>.
        </div>
      )}

      <main className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-6 text-xs text-muted sm:px-6 lg:px-8">
          <span className="inline-flex items-center gap-2">
            <Logo href="/" label={false} />© ClaimBot
          </span>
          <a href="/rules" className="hover:text-accent">
            Rules
          </a>
          <a href="/api/health" className="hover:text-accent">
            Status
          </a>
          <a href="/api/rules" className="hover:text-accent">
            API
          </a>
          <span className="ml-auto">
            Press <span className="kbd">/</span> to search
          </span>
        </div>
      </footer>
      {health && <AutoRefresh seconds={20} />}
    </div>
  );
}
