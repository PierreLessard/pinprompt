import { type IngestSource, type Pin, UA, upgradeImageUrl } from "./types.ts";

function unescapeXml(s: string) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");
}

export function parseRss(xml: string): { pins: Pin[]; name?: string } {
  const name = xml.match(/<channel>\s*<title>([^<]*)<\/title>/)?.[1]?.trim() || undefined;
  const pins: Pin[] = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const item = m[1]!;
    const link = item.match(/<link>([^<]+)<\/link>/)?.[1]?.trim();
    const desc = unescapeXml(item.match(/<description>([\s\S]*?)<\/description>/)?.[1] ?? "");
    const img = desc.match(/<img src="([^"]+)"/)?.[1];
    const title = unescapeXml(item.match(/<title>([^<]*)<\/title>/)?.[1] ?? "").trim() || undefined;
    const pub = item.match(/<pubDate>([^<]+)<\/pubDate>/)?.[1]?.trim();
    if (!img) continue;
    const { imageUrl, key } = upgradeImageUrl(img);
    const id = link?.match(/\/pin\/([^/]+)/)?.[1];
    pins.push({
      key, id, url: link, imageUrl, title,
      description: desc.replace(/<[^>]+>/g, "").trim() || undefined,
      savedAt: pub ? new Date(pub).toISOString() : undefined,
      sources: ["rss"],
    });
  }
  return { pins, name };
}

export const rssSource: IngestSource = {
  id: "rss",
  async fetch(boardUrl) {
    const url = boardUrl.replace(/\/$/, "") + ".rss";
    const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/rss+xml,*/*" } });
    if (!res.ok) throw new Error(`rss: HTTP ${res.status} for ${url}`);
    return parseRss(await res.text());
  },
};
