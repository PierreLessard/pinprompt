import { parseArgs } from "node:util";
import { writeFileSync, mkdirSync, readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { loadConfig, configPaths } from "./config.ts";
import { Store } from "./store.ts";
import { ingestBoard, SOURCES } from "./ingest/index.ts";
import { analyzeBoard, loadAnalyses, listAnalyzedProviders } from "./analyze/index.ts";
import { synthesizeBoard } from "./synth/index.ts";
import type { StoredBrief } from "./synth/schema.ts";
import { renderBriefMarkdown } from "./export/brief-md.ts";
import { renderAgentsMd, renderDesignMd } from "./export/agents-md.ts";
import { exportSkill } from "./export/skill.ts";
import { renderContactSheet } from "./export/contact-sheet.ts";
import { renderPrompt } from "./export/prompt.ts";
import { exportZip } from "./export/zip.ts";

const HELP = `pinprompt — turn a Pinterest board into a brief any agent can use

usage:
  pinprompt add <board-url> [--name slug] [--via rss,html,export] [--input <zip|dir>] [--limit n]
  pinprompt sync <slug> [--via ...]            refetch; new pins only
  pinprompt analyze <slug> [--provider p] [--force]
  pinprompt brief <slug> [--provider p] [--json] [--no-analyze]
  pinprompt show <slug> [--json]               print the stored brief
  pinprompt compare <slug> --providers a,b     per-pin reads side by side
  pinprompt export <slug> --skill <dir> [--project name] | --agents-md <file> | --design-md <file> | --contact-sheet <png> | --zip <file>
  pinprompt prompt <slug> [--short|--medium|--long] [--for "purpose"]
  pinprompt diff <slug>                        brief vs the previous one
  pinprompt list
  pinprompt doctor [provider...]               run each provider on a test image
  pinprompt serve                              MCP server over stdio
  pinprompt config                             show resolved config

config: ${configPaths().join(" | ")} (first found wins)
`;

const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    name: { type: "string" }, via: { type: "string" }, input: { type: "string" }, limit: { type: "string" },
    provider: { type: "string" }, providers: { type: "string" }, force: { type: "boolean" },
    json: { type: "boolean" }, "no-analyze": { type: "boolean" },
    skill: { type: "string" }, project: { type: "string" }, "agents-md": { type: "string" }, "design-md": { type: "string" },
    "contact-sheet": { type: "string" }, zip: { type: "string" },
    short: { type: "boolean" }, medium: { type: "boolean" }, long: { type: "boolean" }, for: { type: "string" },
    help: { type: "boolean", short: "h" },
  },
});
const [cmd, ...rest] = positionals;
const log = (m: string) => console.error(m);
const cfg = loadConfig();
const store = new Store(cfg);
const need = (i: number, what: string) => { const x = rest[i]; if (!x) { console.error(`missing ${what}\n\n${HELP}`); process.exit(2); } return x; };
const briefOf = (slug: string) => { const b = store.readJson<StoredBrief>(store.briefPath(slug, "json")); if (!b) throw new Error(`no brief for ${slug}; run: pinprompt brief ${slug}`); return b; };

try {
  if (!cmd || v.help) { console.log(HELP); process.exit(cmd ? 0 : 2); }
  switch (cmd) {
    case "add": {
      const url = need(0, "board url");
      const board = await ingestBoard(store, url, { via: (v.via ?? "rss,html").split(","), input: v.input, name: v.name, limit: v.limit ? Number(v.limit) : undefined, log });
      console.log(`${board.slug}: ${board.pins.length} pins → ${store.boardDir(board.slug)}`);
      console.log(`next: pinprompt brief ${board.slug}`);
      break;
    }
    case "sync": {
      const slug = need(0, "slug");
      const prev = store.readBoard(slug);
      const board = await ingestBoard(store, prev.url, { via: (v.via ?? "rss,html").split(","), input: v.input, name: slug, log });
      console.log(`${slug}: ${board.pins.length} pins (${board.pins.length - prev.pins.length} new)`);
      break;
    }
    case "analyze": {
      const slug = need(0, "slug");
      const a = await analyzeBoard(cfg, store, store.readBoard(slug), { provider: v.provider, force: v.force, log });
      console.log(`${slug}: ${a.size} pins analyzed`);
      break;
    }
    case "brief": {
      const slug = need(0, "slug");
      const board = store.readBoard(slug);
      const visionProvider = v.provider ?? cfg.vision.provider;
      const analyses = v["no-analyze"] ? loadAnalyses(store, slug, visionProvider, board) : await analyzeBoard(cfg, store, board, { provider: visionProvider, log });
      const brief = await synthesizeBoard(cfg, store, board, analyses, { provider: v.provider ?? cfg.synth.provider, log });
      console.log(v.json ? JSON.stringify(brief, null, 2) : renderBriefMarkdown(brief, board));
      break;
    }
    case "show": {
      const slug = need(0, "slug");
      const brief = briefOf(slug);
      console.log(v.json ? JSON.stringify(brief, null, 2) : renderBriefMarkdown(brief, store.readBoard(slug)));
      break;
    }
    case "compare": {
      const slug = need(0, "slug");
      const board = store.readBoard(slug);
      const names = (v.providers ?? listAnalyzedProviders(store, slug).join(",")).split(",").filter(Boolean);
      if (names.length < 2) throw new Error("need --providers a,b (or analyze with two providers first)");
      const maps = names.map((n) => loadAnalyses(store, slug, n, board));
      for (const p of board.pins) {
        const reads = maps.map((m) => m.get(p.key));
        if (reads.every((r) => !r)) continue;
        console.log(`\n## ${p.key.slice(0, 12)} ${p.title ?? ""}`);
        names.forEach((n, i) => {
          const r = reads[i];
          console.log(`- ${n}: ${r ? `${r.mood.join(", ")} | ${r.style_refs.join(", ")} | ${r.one_line_prompt}` : "(not analyzed)"}`);
        });
      }
      break;
    }
    case "export": {
      const slug = need(0, "slug");
      const board = store.readBoard(slug);
      const brief = store.readJson<StoredBrief>(store.briefPath(slug, "json"));
      let did = false;
      const out = (path: string, text: string) => { mkdirSync(dirname(resolve(path)), { recursive: true }); writeFileSync(path, text); console.log(`wrote ${path}`); did = true; };
      if (v.skill) { const r = await exportSkill(brief ?? briefOf(slug), board, resolve(v.skill), { project: v.project }); console.log(`wrote skill to ${r.dir} (${r.pins} reference pins)`); did = true; }
      if (v["agents-md"]) out(v["agents-md"], renderAgentsMd(brief ?? briefOf(slug), board));
      if (v["design-md"]) out(v["design-md"], renderDesignMd(brief ?? briefOf(slug), board));
      if (v["contact-sheet"]) { mkdirSync(dirname(resolve(v["contact-sheet"])), { recursive: true }); await renderContactSheet(board.pins, resolve(v["contact-sheet"])); console.log(`wrote ${v["contact-sheet"]}`); did = true; }
      if (v.zip) { console.log(`wrote ${exportZip(board, brief, v.zip)}`); did = true; }
      if (!did) throw new Error("nothing to export; pass --skill, --agents-md, --design-md, --contact-sheet or --zip");
      break;
    }
    case "prompt": {
      const slug = need(0, "slug");
      const len = v.short ? "short" : v.long ? "long" : "medium";
      console.log(renderPrompt(briefOf(slug), len, v.for));
      break;
    }
    case "diff": {
      const slug = need(0, "slug");
      const cur = briefOf(slug);
      const prevPath = store.latestArchivedBrief(slug);
      if (!prevPath) { console.log("no previous brief"); break; }
      const prev = JSON.parse(readFileSync(prevPath, "utf8")) as StoredBrief;
      const list = (a: string[], b: string[], label: string) => {
        const added = b.filter((x) => !a.includes(x)), removed = a.filter((x) => !b.includes(x));
        if (added.length || removed.length) console.log(`${label}:\n${added.map((x) => `  + ${x}`).join("\n")}${removed.map((x) => `\n  - ${x}`).join("")}`);
      };
      console.log(`previous: ${prev.generatedAt} (${prev.pinCount} pins) → current: ${cur.generatedAt} (${cur.pinCount} pins)`);
      if (prev.name !== cur.name) console.log(`name: ${prev.name} → ${cur.name}`);
      if (prev.vibe !== cur.vibe) console.log(`vibe:\n  - ${prev.vibe}\n  + ${cur.vibe}`);
      list(prev.tokens.palette.map((c) => c.hex), cur.tokens.palette.map((c) => c.hex), "palette");
      list(prev.clusters.map((c) => c.name), cur.clusters.map((c) => c.name), "themes");
      list(prev.do, cur.do, "do");
      list(prev.dont, cur.dont, "don't");
      break;
    }
    case "list": {
      for (const slug of store.listBoards()) {
        const b = store.readBoard(slug);
        const brief = store.readJson<StoredBrief>(store.briefPath(slug, "json"));
        console.log(`${slug}\t${b.pins.length} pins\t${brief ? `brief: ${brief.name}` : "no brief"}\t${b.url}`);
      }
      break;
    }
    case "doctor": { const { doctor } = await import("./doctor.ts"); await doctor(cfg, rest); break; }
    case "serve": { const { serveMcp } = await import("./mcp/server.ts"); await serveMcp(cfg); break; }
    case "config": { console.log(JSON.stringify(cfg, null, 2)); console.log(`sources: ${Object.keys(SOURCES).join(", ")}`); break; }
    default: console.error(`unknown command "${cmd}"\n\n${HELP}`); process.exit(2);
  }
} catch (e) {
  console.error(`error: ${(e as Error).message}`);
  process.exit(1);
}
