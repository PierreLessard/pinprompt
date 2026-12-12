import { test } from "node:test";
import assert from "node:assert/strict";
import { parseRss } from "../src/ingest/rss.ts";
import { normalizeBoardUrl, slugFromUrl, upgradeImageUrl } from "../src/ingest/types.ts";

const XML = `<?xml version="1.0"?><rss><channel><title>port</title>
<item><title> </title><link>https://www.pinterest.com/pin/abc123/</link>
<description>&lt;a href=&quot;x&quot;&gt;&lt;img src=&quot;https://i.pinimg.com/236x/30/ac/60/30ac60b431faded8da8d4aee4bf11756.jpg&quot;&gt;&lt;/a&gt; </description>
<pubDate>Sat, 12 Dec 2026 00:17:42 GMT</pubDate></item>
</channel></rss>`;

test("parseRss upgrades thumbnails and keys by image hash", () => {
  const { pins, name } = parseRss(XML);
  assert.equal(name, "port");
  assert.equal(pins.length, 1);
  assert.equal(pins[0]!.key, "30ac60b431faded8da8d4aee4bf11756");
  assert.equal(pins[0]!.imageUrl, "https://i.pinimg.com/originals/30/ac/60/30ac60b431faded8da8d4aee4bf11756.jpg");
  assert.equal(pins[0]!.id, "abc123");
  assert.equal(pins[0]!.savedAt, "2026-12-12T00:17:42.000Z");
});

test("url helpers", () => {
  assert.equal(normalizeBoardUrl("pinterest.com/pierrelezard/port"), "https://www.pinterest.com/pierrelezard/port/");
  assert.equal(normalizeBoardUrl("https://www.pinterest.com/pierrelezard/port.rss"), "https://www.pinterest.com/pierrelezard/port/");
  assert.equal(slugFromUrl("https://www.pinterest.com/pierrelezard/port/"), "pierrelezard-port");
  assert.equal(upgradeImageUrl("https://i.pinimg.com/736x/a/b/c/deadbeef.png").imageUrl, "https://i.pinimg.com/originals/a/b/c/deadbeef.png");
});
