import { readdirSync, readFileSync, statSync, mkdtempSync } from "node:fs";
import { join, extname } from "node:path";
import { tmpdir } from "node:os";
import { extractZip } from "../zipfile.ts";
import { type IngestSource, type Pin, upgradeImageUrl } from "./types.ts";

/**
 * Pinterest "Download your data" archive (ZIP or extracted dir). The format is not
 * documented and changes; we scan every JSON/CSV file for records that carry a
 * pinimg URL and mention the board's slug or name. Experimental.
 */
export const exportSource: IngestSource = {
  id: "export",
  async fetch(boardUrl, { input }) {
    if (!input) throw new Error('export: pass the archive with --input <zip-or-dir>');
    let dir = input;
    if (statSync(input).isFile() && extname(input).toLowerCase() === ".zip") {
      dir = mkdtempSync(join(tmpdir(), "pinprompt-export-"));
      extractZip(input, dir);
    }
    const boardSlug = new URL(boardUrl).pathname.split("/").filter(Boolean)[1] ?? "";
    const needle = boardSlug.toLowerCase().replace(/-/g, " ");
    const pins = new Map<string, Pin>();
    for (const file of walk(dir)) {
      const ext = extname(file).toLowerCase();
      if (ext !== ".json" && ext !== ".csv") continue;
      const text = readFileSync(file, "utf8");
      if (!text.includes("pinimg.com")) continue;
      const lower = text.toLowerCase();
      if (needle && !lower.includes(needle) && !lower.includes(boardSlug.toLowerCase())) continue;
      for (const m of text.matchAll(/https:\/\/i\.pinimg\.com\/[^\s",\\]+/g)) {
        const { imageUrl, key } = upgradeImageUrl(m[0]);
        if (!pins.has(key)) pins.set(key, { key, imageUrl, sources: ["export"] });
      }
    }
    return { pins: [...pins.values()] };
  },
};

function* walk(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) yield* walk(p);
    else yield p;
  }
}
