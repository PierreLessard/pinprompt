import type { Config } from "../config.ts";
import type { Store } from "../store.ts";
import { writeJson } from "../store.ts";
import type { Board } from "../ingest/types.ts";
import type { PinAnalysis } from "../analyze/schema.ts";
import { mergePalettes } from "../analyze/palette.ts";
import { srgbToLab } from "../analyze/palette.ts";
import { makeProvider } from "../providers/index.ts";
import { Brief, type StoredBrief } from "./schema.ts";
import { renderBriefMarkdown } from "../export/brief-md.ts";
import { writeFileSync } from "node:fs";

export const SYNTH_PROMPT = `You are an art director turning a mood board into a design brief that software agents will follow
when they build interfaces, pick colors, write copy, or choose imagery.

You get one JSON record per pin (aesthetic attributes written by a vision model, plus a measured color palette),
the merged board palette, and candidate clusters found by tag overlap. Produce the brief:
- Name 3-6 clusters. You may merge, split or rename the candidates. Use only pin keys that appear in the input.
- Build the token palette from the measured hexes (you may round or pick between near-duplicates, never invent far-off colors).
- "do" and "dont" must be actionable for someone building a UI or a visual. Derive "dont" from what_to_avoid_nearby
  and from what is absent on the board. Always include "do not reproduce any single pin literally".
- Prompts must transfer the feel to new subjects, not describe the pins.
Write plainly. No marketing language.`;

export function preCluster(analyses: PinAnalysis[]): { tags: string[]; keys: string[] }[] {
  const tagsOf = (a: PinAnalysis) => new Set([...a.mood, ...a.style_refs, a.medium, a.era].map((t) => t.toLowerCase().trim()).filter(Boolean));
  const groups: { tags: Set<string>; keys: string[] }[] = [];
  for (const a of analyses) {
    const t = tagsOf(a);
    let best: typeof groups[number] | undefined, bestScore = 0;
    for (const g of groups) {
      const inter = [...t].filter((x) => g.tags.has(x)).length;
      const score = inter / Math.max(1, new Set([...t, ...g.tags]).size);
      if (score > bestScore) { bestScore = score; best = g; }
    }
    if (best && bestScore >= 0.2) { best.keys.push(a.key); for (const x of t) best.tags.add(x); }
    else groups.push({ tags: t, keys: [a.key] });
  }
  return groups.sort((a, b) => b.keys.length - a.keys.length).map((g) => ({ tags: [...g.tags].slice(0, 12), keys: g.keys }));
}

export async function synthesizeBoard(cfg: Config, store: Store, board: Board, analyses: Map<string, PinAnalysis>, opts: { provider?: string; log?: (m: string) => void } = {}): Promise<StoredBrief> {
  const log = opts.log ?? (() => {});
  const providerName = opts.provider ?? cfg.synth.provider;
  const provider = makeProvider(cfg, providerName);
  const list = [...analyses.values()];
  if (!list.length) throw new Error("nothing analyzed yet; run: pinprompt analyze <slug>");

  const boardPalette = mergePalettes(list.map((a) => a.palette.map((s) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(s.hex.slice(i, i + 2), 16)) as [number, number, number];
    return { hex: s.hex, share: s.share, lab: srgbToLab(r, g, b) };
  }))).map((s) => ({ hex: s.hex, share: +s.share.toFixed(3) }));

  const input = {
    board: { name: board.name, url: board.url, pins: list.length },
    board_palette: boardPalette,
    candidate_clusters: preCluster(list),
    pins: list.map(({ provider: _p, schemaVersion: _v, analyzedAt: _t, index: _i, ...rest }) => ({
      ...rest,
      title: board.pins.find((p) => p.key === rest.key)?.title,
    })),
  };
  log(`${providerName}: synthesizing brief from ${list.length} pins`);
  const brief = await provider.structured({ prompt: SYNTH_PROMPT + "\n\nINPUT:\n" + JSON.stringify(input), schema: Brief });

  const known = new Set(list.map((a) => a.key));
  for (const c of brief.clusters) {
    c.pin_keys = c.pin_keys.filter((k) => known.has(k));
    if (!known.has(c.representative_key)) c.representative_key = c.pin_keys[0] ?? list[0]!.key;
  }
  const stored: StoredBrief = { ...brief, slug: board.slug, provider: providerName, generatedAt: new Date().toISOString(), pinCount: list.length, boardPalette };
  store.archiveBrief(board.slug);
  writeJson(store.briefPath(board.slug, "json"), stored);
  writeFileSync(store.briefPath(board.slug, "md"), renderBriefMarkdown(stored, board));
  return stored;
}
