import Link from "next/link";
import { LogoMark } from "@/components/ui/primitives";

export const metadata = { title: "Page not found", robots: { index: false } };

/** The 404: an empty slot nobody claimed, which is the one thing ClaimBot exists to prevent. */
export default function NotFound() {
  return (
    <main className="force-dark flex min-h-screen flex-col items-center justify-center bg-canvas px-6 text-center text-fg">
      <LogoMark className="size-12" />
      <p className="mt-8 font-mono text-sm text-muted">404</p>
      <h1 className="hero-ink mt-2 max-w-[680px] pb-1 text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
        Nobody has claimed this page.
      </h1>
      <p className="mt-4 max-w-md text-lg text-pretty text-muted">It may have moved, or you may not have access to it.</p>
      <div className="mt-10 flex flex-wrap justify-center gap-3">
        <Link href="/board" className="btn btn-primary btn-lg">
          Go to the board
        </Link>
        <Link href="/" className="btn btn-lg">
          Back home
        </Link>
      </div>
    </main>
  );
}
