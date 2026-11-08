"use client";

// Every button that changes something does the same three things: POST to this app's API,
// show a busy state, then re-render the server components with fresh data. A success
// message (optional) and every error appear as a toast.

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { toast } from "@/components/ui/client";
import { post } from "./api";

export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  async function run<T>(path: string, body?: unknown, done?: string): Promise<T | undefined> {
    setError(null);
    setBusy(true);
    try {
      const result = await post<T>(path, body);
      if (done) toast(done);
      startTransition(() => router.refresh());
      return result ?? (true as T);
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      setError(message);
      toast(message, "danger");
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  return { run, pending: busy || refreshing, error };
}
