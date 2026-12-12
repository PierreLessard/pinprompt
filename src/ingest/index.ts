import { createHash } from "node:crypto";
import { mkdirSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import type { Store } from "../store.ts";
import { type Board, type IngestSource, type Pin, UA, normalizeBoardUrl, slugFromUrl } from "./types.ts";
import { rssSource } from "./rss.ts";
import { htmlSource } from "./html.ts";
import { exportSource } from "./export.ts";

export const SOURCES: Record<string, IngestSource> = {
  rss: rssSource,
  html: htmlSource,
  export: exportSource,
};

export type IngestOptions = {
  via: string[];
  input?: string;
  name?: string;
  limit?: number;
  log?: (msg: string) => void;
};

export async function ingestBoard(store: Store, boardUrlInput: string, opts: IngestOptions): Promise<Board> {
  const log = opts.log ?? (() => {});
  const url = normalizeBoardUrl(boardUrlInput);
  const slug = opts.name ?? slugFromUrl(url);
  const existing = store.hasBoard(slug) ? store.readBoard(slug) : undefined;
  const merged = new Map<string, Pin>(existing?.pins.map((p) => [p.key, p]) ?? []);
  let name = existing?.name;
  let pinCount = existing?.pinCount;

  for (const id of opts.via) {
    const src = SOURCES[id];
    if (!src) throw new Error(`unknown source "${id}" (known: ${Object.keys(SOURCES).join(", ")})`);
    try {
      const r = await src.fetch(url, { input: opts.input });
      log(`${id}: ${r.pins.length} pins${r.pinCount ? ` (board reports ${r.pinCount})` : ""}`);
      name ??= r.name;
      pinCount ??= r.pinCount;
      for (const p of r.pins) mergePin(merged, p);
    } catch (e) {
      const err = e as Error & { cause?: Error };
      log(`${id}: failed: ${err.message}${err.cause ? ` (${err.cause.message})` : ""}`);
      if (err.message === "fetch failed" && (process.env.HTTPS_PROXY || process.env.https_proxy)) log("hint: Node ignores proxy env vars unless NODE_USE_ENV_PROXY=1 is set");
    }
  }

  let pins = [...merged.values()].sort((a, b) => (b.savedAt ?? "").localeCompare(a.savedAt ?? ""));
  if (opts.limit) pins = pins.slice(0, opts.limit);

  const imgDir = store.imagesDir(slug);
  mkdirSync(imgDir, { recursive: true });
  let downloaded = 0;
  for (const p of pins) {
    if (p.isVideo) continue;
    if (p.localPath && existsSync(p.localPath) && p.sha256) continue;
    try {
      await downloadPin(p, imgDir);
      downloaded++;
    } catch (e) {
      log(`download failed for ${p.key}: ${(e as Error).message}`);
    }
  }
  log(`downloaded ${downloaded} new image(s), ${pins.length} pins total`);

  const board: Board = {
    slug, url, name, pinCount,
    owner: new URL(url).pathname.split("/").filter(Boolean)[0],
    fetchedAt: new Date().toISOString(),
    pins,
  };
  store.writeBoard(board);
  return board;
}

function mergePin(map: Map<string, Pin>, incoming: Pin) {
  const cur = map.get(incoming.key);
  if (!cur) { map.set(incoming.key, incoming); return; }
  const out: Pin = { ...cur };
  for (const [k, v] of Object.entries(incoming) as [keyof Pin, unknown][]) {
    if (k === "sources") continue;
    if (v !== undefined && v !== "" && (out[k] === undefined || out[k] === "")) (out as Record<string, unknown>)[k] = v;
  }
  out.sources = [...new Set([...cur.sources, ...incoming.sources])];
  map.set(incoming.key, out);
}

async function downloadPin(p: Pin, dir: string) {
  const candidates = [p.imageUrl, p.imageUrl.replace("/originals/", "/736x/")];
  let buf: Buffer | undefined;
  for (const url of candidates) {
    for (const ext of ["", ".png", ".webp", ".gif"]) {
      const u = ext ? url.replace(/\.[a-z]+$/i, ext) : url;
      const res = await fetch(u, { headers: { "user-agent": UA, referer: "https://www.pinterest.com/" } });
      if (res.ok) { buf = Buffer.from(await res.arrayBuffer()); p.imageUrl = u; break; }
    }
    if (buf) break;
  }
  if (!buf) throw new Error("no reachable image URL");
  const meta = await sharp(buf).metadata();
  const ext = meta.format === "jpeg" ? "jpg" : meta.format ?? "img";
  const path = join(dir, `${p.key}.${ext}`);
  writeFileSync(path, buf);
  p.localPath = path;
  p.sha256 = createHash("sha256").update(buf).digest("hex");
  p.width = meta.width;
  p.height = meta.height;
}

export function readPinImage(p: Pin): Buffer {
  if (!p.localPath) throw new Error(`pin ${p.key} has no local image`);
  return readFileSync(p.localPath);
}
