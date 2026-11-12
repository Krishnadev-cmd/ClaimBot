// GET /api/badge/<login> -> a small SVG badge with someone's ClaimBot trust, for a README:
//   ![ClaimBot trust](https://claimbot.example.com/api/badge/ann)
// Public on purpose: the person chooses to show it. It shows only trust, finishes and streak.
import { handle } from "@/server/http";
import { coaching } from "@/server/me";
import { getContributor } from "@/server/queries";

const ESCAPES: Record<string, string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;" };
const esc = (s: string) => s.replace(/[<>&"]/g, (c) => ESCAPES[c]);

export async function GET(_request: Request, { params }: { params: Promise<{ login: string }> }) {
  const { login } = await params;
  return handle(async () => {
    const who = decodeURIComponent(login).replace(/\.svg$/, "");
    const c = await getContributor(who);
    const coach = await coaching(who);
    const trust = c?.trust ?? 0.5;
    const value = c ? `${trust.toFixed(2)} · ${c.on_time} on time${coach.streak >= 2 ? ` · ${coach.streak} streak` : ""}` : "new";
    const color = trust >= 0.7 ? "#1f883d" : trust >= 0.45 ? "#0969da" : trust >= 0.3 ? "#9a6700" : "#cf222e";
    const label = "ClaimBot trust";
    const lw = 6 * label.length + 16;
    const vw = Math.round(6.2 * value.length) + 16;
    const svg = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + vw}" height="20" role="img" aria-label="${esc(`${label}: ${value}`)}">`,
      `<title>${esc(`${label}: ${value}`)}</title>`,
      `<clipPath id="r"><rect width="${lw + vw}" height="20" rx="3"/></clipPath>`,
      `<g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#24292f"/><rect x="${lw}" width="${vw}" height="20" fill="${color}"/></g>`,
      `<g fill="#fff" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11" text-anchor="middle">`,
      `<text x="${lw / 2}" y="14">${esc(label)}</text><text x="${lw + vw / 2}" y="14">${esc(value)}</text></g></svg>`,
    ].join("");
    return new Response(svg, { headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "public, max-age=600" } });
  });
}
