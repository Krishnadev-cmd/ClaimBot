import Link from "next/link";
import { Icon } from "../ui/Icon";
import { LogoMark } from "../ui/primitives";

/** The shared frame for the privacy and terms pages: a narrow reading column. */
export function LegalPage({ title, updated, children }: { title: string; updated: string; children: React.ReactNode }) {
  return (
    <div className="force-dark min-h-screen bg-canvas text-fg">
      <header className="border-b border-line px-4 py-4 sm:px-6">
        <div className="mx-auto flex max-w-[680px] items-center gap-2">
          <Link href="/" className="flex items-center gap-2 font-semibold">
            <LogoMark className="size-6" /> ClaimBot
          </Link>
          <Link href="/" className="ml-auto inline-flex items-center gap-1 text-sm text-muted hover:text-fg">
            <Icon name="arrow-right" className="rotate-180" /> Back home
          </Link>
        </div>
      </header>
      <main className="mx-auto max-w-[680px] px-4 py-16 sm:px-6">
        <h1 className="text-4xl font-semibold tracking-tight">{title}</h1>
        <p className="mt-2 text-sm text-muted">Last updated {updated}</p>
        <div className="mt-10 space-y-6 text-pretty text-muted [&_h2]:mt-10 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:text-fg [&_strong]:text-fg">
          {children}
        </div>
      </main>
    </div>
  );
}
