import { existsSync, readFileSync } from "node:fs";
import { extname, resolve } from "node:path";
import type { Board } from "../ingest/types.ts";
import type { StoredBrief } from "../synth/schema.ts";
import { renderBriefMarkdown } from "./brief-md.ts";
import { writeZip, type ZipEntry } from "../zipfile.ts";

/** Full-res images + pins.json (+ brief if present). */
export function exportZip(board: Board, brief: StoredBrief | undefined, out: string) {
  const entries: ZipEntry[] = [];
  for (const p of board.pins) if (p.localPath && existsSync(p.localPath)) entries.push({ name: `${board.slug}/images/${p.key}${extname(p.localPath)}`, data: readFileSync(p.localPath) });
  entries.push({ name: `${board.slug}/pins.json`, data: Buffer.from(JSON.stringify(board.pins.map(({ localPath: _l, ...rest }) => rest), null, 2)) });
  if (brief) entries.push({ name: `${board.slug}/brief.md`, data: Buffer.from(renderBriefMarkdown(brief, board)) });
  const target = resolve(out);
  writeZip(target, entries);
  return target;
}
