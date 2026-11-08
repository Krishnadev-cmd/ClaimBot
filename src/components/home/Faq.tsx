"use client";

// One answer open at a time. The answer's height animates with the grid rows trick
// (0fr to 1fr), the accordion case where animating size is acceptable; the plus turns into
// an x. 300ms on the strong ease out curve, both ways.

import { useState } from "react";
import { Icon } from "../ui/Icon";

export function Faq({ items }: { items: { q: string; a: string }[] }) {
  const [open, setOpen] = useState(0);
  return (
    <ul className="divide-y divide-line border-y border-line">
      {items.map((it, i) => {
        const on = open === i;
        return (
          <li key={it.q}>
            <h3>
              <button
                type="button"
                id={`faq-q-${i}`}
                aria-expanded={on}
                aria-controls={`faq-a-${i}`}
                onClick={() => setOpen(on ? -1 : i)}
                className="flex w-full items-center gap-4 py-6 text-left text-lg font-semibold"
              >
                <span className="flex-1 text-balance">{it.q}</span>
                <span
                  className={`inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-line transition-transform duration-300 ease-(--ease-out) ${on ? "rotate-45" : ""}`}
                >
                  <Icon name="plus" />
                </span>
              </button>
            </h3>
            <div
              id={`faq-a-${i}`}
              role="region"
              aria-labelledby={`faq-q-${i}`}
              className={`grid transition-[grid-template-rows] duration-300 ease-(--ease-out) ${on ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}
            >
              <p
                className={`overflow-hidden pr-12 text-pretty text-muted transition-opacity duration-300 ${on ? "pb-6 opacity-100" : "opacity-0"}`}
              >
                {it.a}
              </p>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
