import { mkdirSync, existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import type { Config } from "../config.ts";
import type { Store } from "../store.ts";
import { writeJson } from "../store.ts";
import type { Board, Pin } from "../ingest/types.ts";
import { makeProvider, pool } from "../providers/index.ts";
import { imagePalette } from "./palette.ts";
import { PinBatch, SCHEMA_VERSION, type PinAnalysis } from "./schema.ts";

export const VISION_PROMPT = `You are helping translate a mood board into a design brief for software and visual work.
For each image, describe the aesthetic qualities, not the literal content. Be concrete and specific:
name eras, movements, materials, lighting, and composition the way an art director would.
Keep "one_line_prompt" about the feel, not the subject, so it transfers to other subjects.
Return one entry per image with its index.`;

export type AnalyzeOptions = { provider?: string; force?: boolean; log?: (m: string) => void };

export function analysisPath(store: Store, slug: string, provider: string, pin: Pin) {
  return join(store.analysisDir(slug, provider), `${pin.sha256 ?? pin.key}.json`);
}

export function loadAnalyses(store: Store, slug: string, provider: string, board: Board): Map<string, PinAnalysis> {
  const out = new Map<string, PinAnalysis>();
  for (const p of board.pins) {
    const a = store.readJson<PinAnalysis>(analysisPath(store, slug, provider, p));
    if (a && a.schemaVersion === SCHEMA_VERSION) out.set(p.key, a);
  }
  return out;
}

export function listAnalyzedProviders(store: Store, slug: string): string[] {
  const dir = join(store.boardDir(slug), "analysis");
  return existsSync(dir) ? readdirSync(dir) : [];
}

export async function analyzeBoard(cfg: Config, store: Store, board: Board, opts: AnalyzeOptions = {}) {
  const log = opts.log ?? (() => {});
  const providerName = opts.provider ?? cfg.vision.provider;
  const provider = makeProvider(cfg, providerName);
  const dir = store.analysisDir(board.slug, providerName);
  mkdirSync(dir, { recursive: true });

  const pending = board.pins.filter((p) => p.localPath && existsSync(p.localPath) &&
    (opts.force || !existsSync(analysisPath(store, board.slug, providerName, p))));
  log(`${providerName}: ${pending.length} pin(s) to analyze, ${board.pins.length - pending.length} cached`);
  if (!pending.length) return loadAnalyses(store, board.slug, providerName, board);

  // downscaled copies keep CLI/API payloads small
  const workDir = join(store.boardDir(board.slug), "work");
  mkdirSync(workDir, { recursive: true });
  const prepared = await Promise.all(pending.map(async (p) => {
    const out = join(workDir, `${p.key}.jpg`);
    if (!existsSync(out)) await sharp(p.localPath!).resize(cfg.analyze.maxImageSize, cfg.analyze.maxImageSize, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toFile(out);
    return { pin: p, path: out };
  }));

  const batches: typeof prepared[] = [];
  for (let i = 0; i < prepared.length; i += cfg.analyze.batchSize) batches.push(prepared.slice(i, i + cfg.analyze.batchSize));

  let done = 0;
  await pool(batches, provider.concurrency, async (batch) => {
    try {
      const res = await provider.structured({
        prompt: VISION_PROMPT + `\n\nThere are ${batch.length} images, indexed 0..${batch.length - 1}.`,
        schema: PinBatch,
        images: batch.map((b) => ({ path: b.path, key: b.pin.key })),
      });
      for (const attrs of res.pins) {
        const item = batch[attrs.index];
        if (!item) continue;
        const palette = (await imagePalette(item.pin.localPath!)).map((s) => ({ hex: s.hex, share: +s.share.toFixed(3) }));
        const analysis: PinAnalysis = { ...attrs, key: item.pin.key, provider: providerName, schemaVersion: SCHEMA_VERSION, palette, analyzedAt: new Date().toISOString() };
        writeJson(analysisPath(store, board.slug, providerName, item.pin), analysis);
      }
      done += batch.length;
      log(`${providerName}: ${done}/${pending.length}`);
    } catch (e) {
      log(`${providerName}: batch failed (${batch.map((b) => b.pin.key.slice(0, 8)).join(",")}): ${(e as Error).message}`);
    }
  });
  return loadAnalyses(store, board.slug, providerName, board);
}
