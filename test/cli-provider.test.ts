import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { expand, pickValid } from "../src/providers/cli.ts";
import { CliProvider } from "../src/providers/cli.ts";

const schema = z.object({ pins: z.array(z.object({ index: z.number(), mood: z.array(z.string()) })) });

test("expand substitutes placeholders and spreads images", () => {
  const argv = expand(["tool", "-p", "{prompt_text}", "-i", "{images}", "--out", "{outfile}"], { prompt_text: "hi", outfile: "/o.json" }, ["/a.jpg", "/b.jpg"]);
  assert.deepEqual(argv, ["tool", "-p", "hi", "-i", "/a.jpg", "/b.jpg", "--out", "/o.json"]);
});

test("pickValid finds JSON in envelopes, fences, JSONL and prose", () => {
  const want = { pins: [{ index: 0, mood: ["calm"] }] };
  const cases = [
    JSON.stringify(want),
    JSON.stringify({ type: "result", result: JSON.stringify(want) }),
    JSON.stringify({ structured_output: want }),
    "Sure! Here you go:\n```json\n" + JSON.stringify(want) + "\n```\nDone.",
    '{"type":"item.started"}\n{"type":"item.completed","item":{"type":"agent_message","text":' + JSON.stringify(JSON.stringify(want)) + "}}\n",
    "The answer is " + JSON.stringify(want) + " thanks",
  ];
  for (const c of cases) {
    const r = pickValid([c], schema);
    assert.ok(r.ok, `failed on: ${c.slice(0, 60)}`);
    assert.deepEqual(r.value, want);
  }
  const bad = pickValid(['{"pins": "nope"}'], schema);
  assert.equal(bad.ok, false);
});

test("CliProvider runs a command and validates its output", async () => {
  const p = new CliProvider("fake", {
    kind: "cli",
    cmd: ["node", "-e", "process.stdout.write(JSON.stringify({result: JSON.stringify({pins:[{index:0,mood:['warm']}]})}))"],
  });
  const r = await p.structured({ prompt: "x", schema });
  assert.deepEqual(r.pins[0]!.mood, ["warm"]);
});

test("CliProvider retries once then fails on bad output", async () => {
  const p = new CliProvider("bad", { kind: "cli", cmd: ["node", "-e", "process.stdout.write('not json')"] });
  await assert.rejects(() => p.structured({ prompt: "x", schema }), /did not match schema/);
});
