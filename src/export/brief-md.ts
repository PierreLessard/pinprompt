import type { Board } from "../ingest/types.ts";
import type { StoredBrief } from "../synth/schema.ts";

export function renderBriefMarkdown(b: StoredBrief, board: Board): string {
  const pin = (k: string) => board.pins.find((p) => p.key === k);
  const lines: string[] = [];
  lines.push(`# ${b.name}`, "", `Source board: ${board.url}  `, `Pins analyzed: ${b.pinCount} · generated ${b.generatedAt.slice(0, 10)} via ${b.provider}`, "");
  lines.push("## Vibe", "", b.vibe, "");
  lines.push("## Palette", "", "| Hex | Name | Role |", "|---|---|---|");
  for (const c of b.tokens.palette) lines.push(`| \`${c.hex}\` | ${c.name} | ${c.role} |`);
  lines.push("", "Measured board palette: " + b.boardPalette.map((s) => `\`${s.hex}\` ${(s.share * 100).toFixed(0)}%`).join(", "), "");
  lines.push("## Tokens", "");
  for (const [k, v] of Object.entries(b.tokens)) if (k !== "palette") lines.push(`- **${k}**: ${v}`);
  lines.push("", "## Themes", "");
  for (const c of b.clusters) {
    const rep = pin(c.representative_key);
    lines.push(`### ${c.name}`, "", c.summary, "", `${c.pin_keys.length} pins${rep?.url ? ` · representative: ${rep.url}` : ""}`, "");
  }
  lines.push("## Do", "", ...b.do.map((d) => `- ${d}`), "", "## Don't", "", ...b.dont.map((d) => `- ${d}`), "");
  lines.push("## Prompts", "", `**Short:** ${b.prompts.short}`, "", `**Medium:** ${b.prompts.medium}`, "", "**Long:**", "", b.prompts.long, "");
  lines.push("## Confidence", "", b.confidence, "", ...(b.gaps.length ? ["Gaps:", ...b.gaps.map((g) => `- ${g}`), ""] : []));
  return lines.join("\n");
}
