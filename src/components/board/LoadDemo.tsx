"use client";

import { useAction } from "@/lib/useAction";
import { Icon } from "../ui/Icon";

export function LoadDemo() {
  const { run, pending } = useAction();
  return (
    <button
      type="button"
      className="btn btn-primary"
      disabled={pending}
      onClick={() => run("/api/sim/story", undefined, "Demo story loaded")}
    >
      <Icon name="play" />
      {pending ? "Loading…" : "Load the demo story"}
    </button>
  );
}
