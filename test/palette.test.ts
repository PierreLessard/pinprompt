import { test } from "node:test";
import assert from "node:assert/strict";
import sharp from "sharp";
import { imagePalette, kmeans, labToHex, srgbToLab } from "../src/analyze/palette.ts";

test("lab round trip", () => {
  for (const hex of ["#000000", "#ffffff", "#ff0000", "#1c2a39", "#e8c170"]) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
    const [L, a, bb] = srgbToLab(r, g, b);
    const back = labToHex(L, a, bb);
    const dist = Math.max(...[1, 3, 5].map((i) => Math.abs(parseInt(back.slice(i, i + 2), 16) - parseInt(hex.slice(i, i + 2), 16))));
    assert.ok(dist <= 2, `${hex} -> ${back}`);
  }
});

test("kmeans finds two colors in a two-tone image", async () => {
  const svg = `<svg width="100" height="100"><rect width="50" height="100" fill="#1c2a39"/><rect x="50" width="50" height="100" fill="#e8c170"/></svg>`;
  const buf = await sharp(Buffer.from(svg)).png().toBuffer();
  const pal = await imagePalette(buf, 2);
  assert.equal(pal.length, 2);
  assert.ok(pal.every((s) => s.share > 0.4 && s.share < 0.6));
  const hexes = pal.map((s) => s.hex).sort();
  assert.deepEqual(hexes, ["#1c2a39", "#e8c170"]);
});

test("kmeans handles empty input", () => {
  assert.deepEqual(kmeans([], 3), []);
});
