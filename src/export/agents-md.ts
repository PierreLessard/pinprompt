import type { Board } from "../ingest/types.ts";
import type { StoredBrief } from "../synth/schema.ts";

/** Repo-instruction snippet: works as AGENTS.md, CLAUDE.md include, or any agent's rules file. */
export function renderAgentsMd(b: StoredBrief, board: Board): string {
  return [
    `# Visual direction: ${b.name}`, "",
    `Derived from the mood board ${board.url} by pinprompt. Follow this when building UI, choosing colors, writing copy, or picking imagery.`, "",
    "## Vibe", "", b.vibe, "",
    "## Palette", "", ...b.tokens.palette.map((c) => `- \`${c.hex}\` ${c.name} (${c.role})`), "",
    "## Rules", "",
    `- Typography: ${b.tokens.typography}`,
    `- Density: ${b.tokens.density}`,
    `- Shape: ${b.tokens.shape}`,
    `- Motion: ${b.tokens.motion}`,
    `- Imagery: ${b.tokens.imagery}`, "",
    "## Do", "", ...b.do.map((d) => `- ${d}`), "",
    "## Don't", "", ...b.dont.map((d) => `- ${d}`), "",
    "## One-line summary", "", b.prompts.short, "",
  ].join("\n");
}

/** DESIGN.md in the token-first format design skills expect. */
export function renderDesignMd(b: StoredBrief, board: Board): string {
  const roles = (r: string) => b.tokens.palette.filter((c) => c.role.toLowerCase().includes(r));
  const sec = (title: string, items: typeof b.tokens.palette) => items.length ? [`### ${title}`, "", ...items.map((c) => `- \`${c.hex}\` ${c.name}`), ""] : [];
  return [
    `# DESIGN.md — ${b.name}`, "",
    `> ${b.prompts.short}`, "", `Source: ${board.url}`, "",
    "## Color", "",
    ...sec("Background", roles("background")), ...sec("Surface", roles("surface")), ...sec("Text", roles("text")),
    ...sec("Accent", [...roles("accent"), ...roles("highlight")]), ...sec("Neutral", roles("neutral")),
    "All tokens:", "", ...b.tokens.palette.map((c) => `- \`${c.hex}\` ${c.name} — ${c.role}`), "",
    "## Typography", "", b.tokens.typography, "",
    "## Spacing & density", "", b.tokens.density, "",
    "## Shape", "", b.tokens.shape, "",
    "## Motion", "", b.tokens.motion, "",
    "## Imagery", "", b.tokens.imagery, "",
    "## Principles", "", ...b.do.map((d) => `- ${d}`), "",
    "## Anti-patterns", "", ...b.dont.map((d) => `- ${d}`), "",
  ].join("\n");
}
