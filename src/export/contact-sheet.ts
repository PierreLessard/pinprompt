import sharp, { type OverlayOptions } from "sharp";
import type { Pin } from "../ingest/types.ts";

/** Grid of thumbnails with index labels, so one image read shows the agent the whole board. */
export async function renderContactSheet(pins: Pin[], out: string, opts: { cell?: number; cols?: number } = {}): Promise<{ index: { n: number; key: string }[] }> {
  const cell = opts.cell ?? 220, pad = 8, label = 18;
  const items = pins.filter((p) => p.localPath);
  const cols = opts.cols ?? Math.min(6, Math.max(1, Math.ceil(Math.sqrt(items.length))));
  const rows = Math.ceil(items.length / cols);
  const W = cols * (cell + pad) + pad, H = rows * (cell + label + pad) + pad;
  const composites: OverlayOptions[] = [];
  const index: { n: number; key: string }[] = [];
  for (let i = 0; i < items.length; i++) {
    const p = items[i]!;
    const x = pad + (i % cols) * (cell + pad), y = pad + Math.floor(i / cols) * (cell + label + pad);
    const thumb = await sharp(p.localPath!).resize(cell, cell, { fit: "cover" }).jpeg().toBuffer();
    composites.push({ input: thumb, left: x, top: y });
    const svg = `<svg width="${cell}" height="${label}"><text x="2" y="14" font-family="monospace" font-size="12" fill="#222">${i} ${p.key.slice(0, 12)}</text></svg>`;
    composites.push({ input: Buffer.from(svg), left: x, top: y + cell });
    index.push({ n: i, key: p.key });
  }
  await sharp({ create: { width: W, height: H, channels: 3, background: "#f4f2ee" } }).composite(composites).png().toFile(out);
  return { index };
}
