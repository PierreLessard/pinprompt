import { test } from "node:test";
import assert from "node:assert/strict";
import { parseBoardHtml } from "../src/ingest/html.ts";

const state = {
  initialReduxState: {
    boards: { "651825814758520275": { name: "port", pin_count: 45, url: "/pierrelezard/port/" } },
    pins: {
      "1": { type: "pin", id: "1", grid_title: "Harbour", description: " fog ", dominant_color: "#456583", created_at: "Sat, 12 Dec 2026 00:28:43 +0000",
        images: { orig: { width: 418, height: 580, url: "https://i.pinimg.com/originals/53/6c/d4/536cd43280042dd093e7c86919e26e79.jpg" } } },
      "2": { type: "pin", id: "2", is_video: true, images: { orig: { width: 1, height: 1, url: "https://i.pinimg.com/originals/aa/bb/cc/aabbcc.jpg" } } },
    },
  },
};
const html = `<html><head><title>port</title></head><body><script id="__PWS_INITIAL_PROPS__" type="application/json">${JSON.stringify(state)}</script></body></html>`;

test("parseBoardHtml reads embedded state", () => {
  const r = parseBoardHtml(html);
  assert.equal(r.name, "port");
  assert.equal(r.pinCount, 45);
  assert.equal(r.boardId, "651825814758520275");
  assert.equal(r.pins.length, 2);
  const p = r.pins.find((x) => x.id === "1")!;
  assert.equal(p.title, "Harbour");
  assert.equal(p.description, "fog");
  assert.equal(p.dominantColor, "#456583");
  assert.equal(p.key, "536cd43280042dd093e7c86919e26e79");
  assert.equal(r.pins.find((x) => x.id === "2")!.isVideo, true);
});

test("parseBoardHtml falls back to regex scan", () => {
  const r = parseBoardHtml(`<script>{\\"pin_count\\":7,\\"images\\":{\\"orig\\":{\\"width\\":10,\\"height\\":20,\\"url\\":\\"https://i.pinimg.com/originals/a/b/c/abc.jpg\\"}}}</script>`);
  assert.equal(r.pins.length, 1);
  assert.equal(r.pinCount, 7);
});
