"use client";

// The tagline moment: large type that starts at 30% and lights up word by word, in reading
// order, as each word crosses a line 40% up from the bottom of the screen. One
// IntersectionObserver for all words; no scroll listener. Reduced motion shows it lit.

import { useEffect, useRef } from "react";

export function TaglineReveal({ lines }: { lines: string[] }) {
  const ref = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    const words = ref.current?.querySelectorAll<HTMLElement>(".tagline-word");
    if (!words?.length) return;
    const io = new IntersectionObserver(
      (entries) =>
        entries.forEach((e) => {
          // Lit once it has crossed the line (intersecting, or already above it).
          const crossed = e.isIntersecting || e.boundingClientRect.top < (e.rootBounds?.top ?? 0);
          if (crossed) e.target.setAttribute("data-lit", "");
          else e.target.removeAttribute("data-lit");
        }),
      { rootMargin: "0px 0px -40% 0px" },
    );
    words.forEach((w) => io.observe(w));
    return () => io.disconnect();
  }, []);

  return (
    <h2 ref={ref} className="max-w-[680px] text-4xl font-semibold tracking-tight text-pretty sm:text-5xl">
      {lines.map((line, l) => (
        <span key={l} className="block">
          {line.split(" ").map((w, i) => (
            <span key={i} className="tagline-word">
              {w}{" "}
            </span>
          ))}
        </span>
      ))}
    </h2>
  );
}
