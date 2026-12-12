import { test } from "node:test";
import assert from "node:assert/strict";
import { preCluster } from "../src/synth/index.ts";
import type { PinAnalysis } from "../src/analyze/schema.ts";

const mk = (key: string, mood: string[], style: string[]): PinAnalysis => ({
  key, index: 0, subject: "", medium: "photo", mood, style_refs: style, palette_words: [], typography: { present: false, notes: "" },
  materials: [], composition: [], light: "", era: "", texture: "", what_to_avoid_nearby: [], one_line_prompt: "",
  provider: "t", schemaVersion: 1, palette: [], analyzedAt: "",
});

test("preCluster groups by tag overlap", () => {
  const groups = preCluster([
    mk("a", ["quiet", "cold"], ["brutalist"]),
    mk("b", ["quiet", "cold"], ["brutalist", "concrete"]),
    mk("c", ["loud", "neon"], ["cyberpunk"]),
  ]);
  assert.equal(groups.length, 2);
  assert.deepEqual(groups[0]!.keys.sort(), ["a", "b"]);
});
