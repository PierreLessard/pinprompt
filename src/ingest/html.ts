import { type IngestSource, type Pin, UA, upgradeImageUrl } from "./types.ts";

/**
 * The board page embeds its initial Redux state as JSON in a <script id="__PWS_INITIAL_PROPS__">.
 * It holds the first page of pins (about 25) with titles, descriptions, dominant color, and
 * full-size image URLs. Later pages need Pinterest's internal feed API, which we do not call.
 * Falls back to a regex scan if the script block changes shape.
 */
export function parseBoardHtml(html: string): { pins: Pin[]; name?: string; pinCount?: number; boardId?: string } {
  const script = html.match(/<script[^>]*id="__PWS_INITIAL_PROPS__"[^>]*>([\s\S]*?)<\/script>/)?.[1];
  if (script) {
    try { return fromState(JSON.parse(script)); } catch { /* fall through */ }
  }
  return fromRegex(html);
}

type AnyObj = Record<string, any>;

function fromState(state: AnyObj) {
  const redux: AnyObj = state.initialReduxState ?? state;
  const boards: AnyObj = redux.boards ?? {};
  const [boardId, board] = (Object.entries(boards)[0] ?? []) as [string | undefined, AnyObj | undefined];
  const pins = new Map<string, Pin>();
  const visit = (node: unknown, depth = 0) => {
    if (!node || typeof node !== "object" || depth > 12) return;
    if (Array.isArray(node)) { for (const n of node) visit(n, depth + 1); return; }
    const o = node as AnyObj;
    if (o.type === "pin" && o.images?.orig?.url) addPin(pins, o);
    else for (const v of Object.values(o)) visit(v, depth + 1);
  };
  visit(redux.pins);
  visit(redux.boardFeed ?? redux.feeds ?? redux);
  return {
    pins: [...pins.values()],
    name: board?.name,
    pinCount: board?.pin_count,
    boardId,
  };
}

function addPin(pins: Map<string, Pin>, o: AnyObj) {
  const { imageUrl, key } = upgradeImageUrl(o.images.orig.url);
  if (pins.has(key)) return;
  const rich = o.rich_summary ?? {};
  pins.set(key, {
    key,
    id: o.id,
    url: o.id ? `https://www.pinterest.com/pin/${o.id}/` : undefined,
    imageUrl,
    width: o.images.orig.width,
    height: o.images.orig.height,
    title: clean(o.grid_title ?? o.title ?? rich.display_name),
    description: clean(o.description ?? o.closeup_unified_description ?? rich.display_description),
    altText: clean(o.alt_text ?? o.auto_alt_text),
    sourceUrl: o.link ?? undefined,
    dominantColor: o.dominant_color ?? undefined,
    savedAt: o.created_at ? new Date(o.created_at).toISOString() : undefined,
    section: o.board_section?.title ?? undefined,
    isVideo: o.is_video || (o.videos ? true : undefined) || undefined,
    sources: ["html"],
  });
}

function clean(s: unknown): string | undefined {
  if (typeof s !== "string") return undefined;
  const t = s.trim();
  return t ? t : undefined;
}

function fromRegex(html: string) {
  const text = html.replace(/\\"/g, '"').replace(/\\\//g, "/");
  const pinCount = Number(text.match(/"pin_count":(\d+)/)?.[1]) || undefined;
  const name = text.match(/<title>([^<]*)<\/title>/)?.[1]?.split(/\s[|–-]\s/)[0]?.trim() || undefined;
  const pins = new Map<string, Pin>();
  for (const m of text.matchAll(/"orig":\{"width":(\d+),"height":(\d+),"url":"(https:\/\/i\.pinimg\.com\/originals\/[^"]+)"\}/g)) {
    const { imageUrl, key } = upgradeImageUrl(m[3]!);
    if (!pins.has(key)) pins.set(key, { key, imageUrl, width: Number(m[1]), height: Number(m[2]), sources: ["html"] });
  }
  return { pins: [...pins.values()], name, pinCount };
}

export const htmlSource: IngestSource = {
  id: "html",
  async fetch(boardUrl) {
    const res = await fetch(boardUrl, { headers: { "user-agent": UA, accept: "text/html" } });
    if (!res.ok) throw new Error(`html: HTTP ${res.status} for ${boardUrl}`);
    return parseBoardHtml(await res.text());
  },
};
