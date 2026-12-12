export type Pin = {
  /** stable key: the pinimg file name without extension (shared by RSS and HTML) */
  key: string;
  id?: string;
  url?: string;
  imageUrl: string;
  localPath?: string;
  sha256?: string;
  width?: number;
  height?: number;
  title?: string;
  description?: string;
  altText?: string;
  sourceUrl?: string;
  dominantColor?: string;
  savedAt?: string;
  section?: string;
  sources: string[];
  isVideo?: boolean;
};

export type Board = {
  slug: string;
  url: string;
  name?: string;
  owner?: string;
  pinCount?: number;
  fetchedAt: string;
  pins: Pin[];
};

export interface IngestSource {
  id: string;
  fetch(boardUrl: string, opts: { input?: string }): Promise<{ pins: Pin[]; name?: string; pinCount?: number }>;
}

export const UA = "Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0";

export function normalizeBoardUrl(input: string): string {
  const u = new URL(input.startsWith("http") ? input : `https://${input}`);
  u.hostname = "www.pinterest.com";
  u.search = "";
  u.hash = "";
  u.pathname = u.pathname.replace(/\.rss$/, "").replace(/\/+$/, "") + "/";
  return u.toString();
}

export function slugFromUrl(url: string): string {
  const parts = new URL(url).pathname.split("/").filter(Boolean);
  return parts.slice(0, 2).join("-").toLowerCase().replace(/[^a-z0-9-]+/g, "-");
}

/** i.pinimg.com/236x/aa/bb/cc/<hash>.jpg -> originals URL + key */
export function upgradeImageUrl(url: string): { imageUrl: string; key: string } {
  const m = url.match(/i\.pinimg\.com\/([^/]+)\/(.+)$/);
  if (!m) return { imageUrl: url, key: url.split("/").pop()!.replace(/\.[a-z]+$/i, "") };
  const path = m[2]!;
  const key = path.split("/").pop()!.replace(/\.[a-z]+$/i, "");
  return { imageUrl: `https://i.pinimg.com/originals/${path}`, key };
}
