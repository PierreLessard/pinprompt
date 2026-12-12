import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { writeZip, readZip } from "../src/zipfile.ts";

test("zip round trip", () => {
  const f = join(mkdtempSync(join(tmpdir(), "pp-zip-")), "t.zip");
  const big = Buffer.alloc(5000, "a");
  writeZip(f, [{ name: "a/b.txt", data: Buffer.from("hello") }, { name: "big.bin", data: big }]);
  const back = readZip(f);
  assert.deepEqual(back.map((e) => e.name), ["a/b.txt", "big.bin"]);
  assert.equal(back[0]!.data.toString(), "hello");
  assert.ok(back[1]!.data.equals(big));
});
