import { mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join, extname } from "node:path";
import type { Board } from "../ingest/types.ts";
import type { StoredBrief } from "../synth/schema.ts";
import { renderBriefMarkdown } from "./brief-md.ts";
import { renderContactSheet } from "./contact-sheet.ts";

/** Agent Skills folder: SKILL.md + references/. Loadable by any agent on that format. */
export async function exportSkill(b: StoredBrief, board: Board, dir: string, opts: { maxPins?: number; project?: string } = {}) {
  mkdirSync(join(dir, "references", "pins"), { recursive: true });
  const reps = pickRepresentatives(b, board, opts.maxPins ?? 16);
  for (const p of reps) copyFileSync(p.localPath!, join(dir, "references", "pins", `${p.key}${extname(p.localPath!)}`));
  const sheet = await renderContactSheet(board.pins, join(dir, "references", "contact-sheet.png"));
  const slug = board.slug.replace(/[^a-z0-9-]/g, "-");
  const scope = opts.project ? ` for ${opts.project}` : "";
  const frontmatter = [
    "---",
    `name: ${slug}-vibe`,
    `description: Visual and tonal direction "${b.name}"${scope}, derived from a Pinterest mood board. Use when building UI, choosing colors or type, writing copy, generating or selecting imagery, or when the user mentions the vibe, mood board, or aesthetic. Read references/contact-sheet.png to see the board itself.`,
    "---", "",
  ].join("\n");
  const body = [
    renderBriefMarkdown(b, board),
    "## How to use these references", "",
    "- `references/contact-sheet.png` shows every pin with an index. Read it once at the start of visual work.",
    "- `references/pins/` holds representative pins per theme. Open one when a decision depends on a specific quality (texture, type, lighting).",
    "- Pins are inspiration. Never copy a pin, its subject, or its layout literally; carry over the qualities named above.", "",
    "Contact sheet index: " + sheet.index.map((i) => `${i.n}=${i.key.slice(0, 8)}`).join(" "), "",
  ].join("\n");
  writeFileSync(join(dir, "SKILL.md"), frontmatter + body);
  return { dir, pins: reps.length };
}

export function pickRepresentatives(b: StoredBrief, board: Board, max: number) {
  const byKey = new Map(board.pins.map((p) => [p.key, p]));
  const chosen: string[] = [];
  for (const c of b.clusters) if (byKey.get(c.representative_key)?.localPath) chosen.push(c.representative_key);
  for (const c of b.clusters) for (const k of c.pin_keys) if (chosen.length < max && !chosen.includes(k) && byKey.get(k)?.localPath) chosen.push(k);
  for (const p of board.pins) if (chosen.length < max && p.localPath && !chosen.includes(p.key)) chosen.push(p.key);
  return chosen.slice(0, max).map((k) => byKey.get(k)!);
}
