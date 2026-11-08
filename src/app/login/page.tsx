// Sign in. Development: pick a test user. Production: Sign in with GitHub (OAuth, read:user).

import Link from "next/link";
import { TestUserPicker } from "@/components/home/TestUserPicker";
import { Icon } from "@/components/ui/Icon";
import { LogoMark } from "@/components/ui/primitives";
import { settings } from "@/server/runtime";
import { getSession } from "@/server/session";
import { DEV_USERS } from "@/server/sim-cast";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const s = settings();
  const me = await getSession();
  const dev = s.appEnv === "development";
  const ready = Boolean(s.githubClientId && s.githubClientSecret && s.sessionSecret);

  return (
    <main className="relative flex min-h-screen flex-col items-center overflow-hidden bg-canvas px-4 pt-12 pb-10">
      <div className="relative w-full max-w-[340px]">
        <Link href="/" aria-label="ClaimBot home" className="mx-auto flex w-max">
          <LogoMark className="size-12" />
        </Link>
        <h1 className="mt-6 text-center text-2xl font-light tracking-tight">Sign in to ClaimBot</h1>

        {error && (
          <p className="tone-red mt-4 flex items-start gap-2 rounded-md border border-(--t-bd) bg-(--t-bg) px-3 py-2 text-sm" role="alert">
            <Icon name="alert" className="mt-0.5 text-danger" /> {error}
          </p>
        )}

        <div className="mt-4 rounded-md border border-line bg-subtle p-4">
          {dev ? (
            <>
              <div className="mb-3 flex items-center justify-between">
                <p className="text-sm font-semibold">Choose a test user</p>
                <span className="label">Development</span>
              </div>
              <TestUserPicker users={DEV_USERS} current={me?.login ?? null} admins={s.adminLogins} />
            </>
          ) : (
            <>
              <a
                href="/api/auth/github"
                className={`btn btn-primary btn-lg w-full ${ready ? "" : "pointer-events-none opacity-50"}`}
                aria-disabled={!ready}
              >
                <Icon name="github" className="size-5" /> Sign in with GitHub
              </a>
              <p className="mt-3 text-center text-xs text-muted">ClaimBot only reads your public profile.</p>
              {!ready && (
                <p className="tone-yellow mt-3 rounded-md border border-(--t-bd) bg-(--t-bg) px-3 py-2 text-xs">
                  Set GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET and SESSION_SECRET in .env to turn on sign-in.
                </p>
              )}
            </>
          )}
        </div>

        <p className="mt-4 rounded-md border border-line px-4 py-4 text-center text-sm">
          {dev ? (
            <>
              Fake GitHub, and a clock you can move forward.{" "}
              <Link href="/rules" className="link">
                How it works
              </Link>
            </>
          ) : (
            <>
              New to ClaimBot?{" "}
              <Link href="/#how" className="link">
                See how it works
              </Link>
              .
            </>
          )}
        </p>
      </div>
    </main>
  );
}
