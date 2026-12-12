import { readFileSync } from "node:fs";
import { extname } from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import type { Config } from "../config.ts";
import { Store } from "../store.ts";
import { loadAnalyses, listAnalyzedProviders } from "../analyze/index.ts";
import type { StoredBrief } from "../synth/schema.ts";
import { renderBriefMarkdown } from "../export/brief-md.ts";
import { renderPrompt } from "../export/prompt.ts";

export async function serveMcp(cfg: Config) {
  const store = new Store(cfg);
  const server = new McpServer({ name: "pinprompt", version: "0.1.0" });

  server.registerTool("list_boards", { description: "List mood boards pinprompt knows about, with pin counts and whether a brief exists." }, async () => {
    const rows = store.listBoards().map((slug) => {
      const b = store.readBoard(slug);
      const brief = store.readJson<StoredBrief>(store.briefPath(slug, "json"));
      return { slug, name: b.name, url: b.url, pins: b.pins.length, brief: brief ? brief.name : null };
    });
    return { content: [{ type: "text", text: JSON.stringify(rows, null, 2) }] };
  });

  server.registerTool("get_brief", {
    description: "Get the design brief for a board: vibe, palette tokens, themes, do/don't, prompts. Call this before visual work.",
    inputSchema: { slug: z.string(), format: z.enum(["markdown", "json"]).optional() },
  }, async ({ slug, format }) => {
    const brief = store.readJson<StoredBrief>(store.briefPath(slug, "json"));
    if (!brief) return { content: [{ type: "text", text: `No brief for ${slug}. Run: pinprompt brief ${slug}` }], isError: true };
    const text = format === "json" ? JSON.stringify(brief, null, 2) : renderBriefMarkdown(brief, store.readBoard(slug));
    return { content: [{ type: "text", text }] };
  });

  server.registerTool("get_prompt", {
    description: "Ready-to-paste prompt text capturing the board's feel, optionally tailored to a purpose.",
    inputSchema: { slug: z.string(), length: z.enum(["short", "medium", "long"]).optional(), purpose: z.string().optional() },
  }, async ({ slug, length, purpose }) => {
    const brief = store.readJson<StoredBrief>(store.briefPath(slug, "json"));
    if (!brief) return { content: [{ type: "text", text: `No brief for ${slug}` }], isError: true };
    return { content: [{ type: "text", text: renderPrompt(brief, length ?? "medium", purpose) }] };
  });

  server.registerTool("search_pins", {
    description: "Find pins on a board matching a query (mood, material, style, subject). Returns keys and attributes; use get_pin to see one.",
    inputSchema: { slug: z.string(), query: z.string(), limit: z.number().int().optional() },
  }, async ({ slug, query, limit }) => {
    const board = store.readBoard(slug);
    const providers = listAnalyzedProviders(store, slug);
    const analyses = providers.length ? loadAnalyses(store, slug, providers.includes(cfg.vision.provider) ? cfg.vision.provider : providers[0]!, board) : new Map();
    const terms = query.toLowerCase().split(/\W+/).filter(Boolean);
    const scored = board.pins.map((p) => {
      const a = analyses.get(p.key);
      const hay = [p.title, p.description, a && JSON.stringify(a)].filter(Boolean).join(" ").toLowerCase();
      const score = terms.reduce((s, t) => s + (hay.includes(t) ? 1 : 0), 0);
      return { score, key: p.key, url: p.url, title: p.title, attrs: a ? { subject: a.subject, mood: a.mood, style_refs: a.style_refs, one_line_prompt: a.one_line_prompt, palette: a.palette } : undefined };
    }).filter((r) => r.score > 0).sort((a, b) => b.score - a.score).slice(0, limit ?? 8);
    return { content: [{ type: "text", text: JSON.stringify(scored, null, 2) }] };
  });

  server.registerTool("get_pin", {
    description: "Return one pin's image (so you can look at it) plus its analyzed attributes.",
    inputSchema: { slug: z.string(), key: z.string(), maxSize: z.number().int().optional() },
  }, async ({ slug, key, maxSize }) => {
    const board = store.readBoard(slug);
    const pin = board.pins.find((p) => p.key === key || p.key.startsWith(key));
    if (!pin?.localPath) return { content: [{ type: "text", text: `no pin ${key}` }], isError: true };
    const sharp = (await import("sharp")).default;
    const size = maxSize ?? 1024;
    const buf = await sharp(pin.localPath).resize(size, size, { fit: "inside", withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    const providers = listAnalyzedProviders(store, slug);
    const a = providers.length ? loadAnalyses(store, slug, providers[0]!, board).get(pin.key) : undefined;
    return { content: [
      { type: "image", data: buf.toString("base64"), mimeType: "image/jpeg" },
      { type: "text", text: JSON.stringify({ key: pin.key, url: pin.url, title: pin.title, description: pin.description, attrs: a }, null, 2) },
    ] };
  });

  server.registerTool("get_contact_sheet", {
    description: "Return a grid image of every pin on the board with index labels; one look at the whole board.",
    inputSchema: { slug: z.string() },
  }, async ({ slug }) => {
    const board = store.readBoard(slug);
    const { renderContactSheet } = await import("../export/contact-sheet.ts");
    const out = `${store.boardDir(slug)}/contact-sheet.png`;
    const { index } = await renderContactSheet(board.pins, out, { cell: 160 });
    return { content: [
      { type: "image", data: readFileSync(out).toString("base64"), mimeType: "image/png" },
      { type: "text", text: index.map((i) => `${i.n}=${i.key}`).join("\n") },
    ] };
  });

  void extname;
  await server.connect(new StdioServerTransport());
}
