// A deliberately tiny markdown renderer for bot comments: paragraphs, tables, **bold**,
// `code` and @mentions. It builds React elements, so no raw HTML ever reaches the page.

import Link from "next/link";
import { Fragment, type ReactNode } from "react";

function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|`[^`]+`|@[A-Za-z0-9-]+)/g).map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**"))
      return (
        <strong key={i} className="font-semibold">
          {inline(part.slice(2, -2))}
        </strong>
      );
    if (part.startsWith("`") && part.endsWith("`")) return <code key={i}>{part.slice(1, -1)}</code>;
    if (/^@[A-Za-z0-9-]+$/.test(part))
      return (
        <Link key={i} href={`/contributors/${part.slice(1)}`} className="font-semibold text-fg hover:text-accent hover:underline">
          {part}
        </Link>
      );
    return <Fragment key={i}>{part}</Fragment>;
  });
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

export function Markdown({ text }: { text: string }) {
  return (
    <div className="markdown text-sm">
      {text
        .trim()
        .split(/\n\s*\n/)
        .map((block, i) => {
          const lines = block.split("\n");
          if (lines.length > 1 && lines.every((l) => l.trim().startsWith("|"))) {
            const [head, , ...rows] = lines;
            return (
              <div key={i} className="md-table overflow-x-auto">
                <table>
                  <thead>
                    <tr>
                      {cells(head).map((c, j) => (
                        <th key={j}>{inline(c)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, j) => (
                      <tr key={j}>
                        {cells(r).map((c, k) => (
                          <td key={k}>{inline(c)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          }
          return <p key={i}>{inline(block)}</p>;
        })}
    </div>
  );
}
