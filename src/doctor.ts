import { join } from "node:path";
import { tmpdir } from "node:os";
import { mkdtempSync } from "node:fs";
import sharp from "sharp";
import { z } from "zod";
import type { Config } from "./config.ts";
import { makeProvider } from "./providers/index.ts";

/** Run each configured provider on one synthetic image and report. */
export async function doctor(cfg: Config, only?: string[], log: (m: string) => void = console.log) {
  const dir = mkdtempSync(join(tmpdir(), "pinprompt-doctor-"));
  const img = join(dir, "test.jpg");
  const svg = `<svg width="300" height="200"><rect width="300" height="200" fill="#1c2a39"/><circle cx="150" cy="100" r="60" fill="#e8c170"/></svg>`;
  await sharp(Buffer.from(svg)).jpeg().toFile(img);
  const schema = z.object({ dominant_colors: z.array(z.string()).describe("hex colors"), shape: z.string() });
  const names = only?.length ? only : Object.keys(cfg.providers);
  for (const name of names) {
    const t0 = Date.now();
    try {
      const p = makeProvider(cfg, name);
      const r = await p.structured({ prompt: "Describe the image.", schema, images: [{ path: img, key: "test" }], timeoutMs: 180_000 });
      log(`✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s): ${JSON.stringify(r)}`);
    } catch (e) {
      log(`✗ ${name}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
}
