"use client";

import { Icon } from "@/components/ui/Icon";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="box mx-auto mt-10 max-w-lg p-8 text-center">
      <span className="tone-red mx-auto mb-4 inline-flex size-12 items-center justify-center rounded-full bg-(--t-bg) text-danger">
        <Icon name="alert" className="size-6" />
      </span>
      <h1 className="text-lg font-semibold">Something went wrong</h1>
      <p className="mt-1 text-sm text-muted">
        {error.digest ? "The server could not load this page. Please try again shortly." : error.message || "The page could not be loaded."}
      </p>
      {error.digest && <p className="mt-2 text-xs text-muted">Reference: {error.digest}</p>}
      <button type="button" onClick={reset} className="btn mt-4">
        <Icon name="reset" /> Try again
      </button>
    </div>
  );
}
