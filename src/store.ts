import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Config } from "./config.ts";
import type { Board } from "./ingest/types.ts";

export class Store {
  readonly root: string;
  constructor(cfg: Config) {
    this.root = cfg.dataDir;
    mkdirSync(this.root, { recursive: true });
  }
  boardDir(slug: string) { return join(this.root, slug); }
  imagesDir(slug: string) { return join(this.boardDir(slug), "images"); }
  analysisDir(slug: string, provider: string) { return join(this.boardDir(slug), "analysis", provider); }
  briefPath(slug: string, ext: "json" | "md") { return join(this.boardDir(slug), `brief.${ext}`); }

  listBoards(): string[] {
    if (!existsSync(this.root)) return [];
    return readdirSync(this.root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && existsSync(join(this.root, d.name, "board.json")))
      .map((d) => d.name);
  }
  hasBoard(slug: string) { return existsSync(join(this.boardDir(slug), "board.json")); }
  readBoard(slug: string): Board {
    const p = join(this.boardDir(slug), "board.json");
    if (!existsSync(p)) throw new Error(`no board "${slug}". Run: pinprompt add <url> --name ${slug}`);
    return JSON.parse(readFileSync(p, "utf8"));
  }
  writeBoard(board: Board) {
    mkdirSync(this.boardDir(board.slug), { recursive: true });
    writeJson(join(this.boardDir(board.slug), "board.json"), board);
  }
  readJson<T>(path: string): T | undefined {
    return existsSync(path) ? (JSON.parse(readFileSync(path, "utf8")) as T) : undefined;
  }
  /** Keep the previous brief for `diff`. */
  archiveBrief(slug: string) {
    const p = this.briefPath(slug, "json");
    if (!existsSync(p)) return;
    const hist = join(this.boardDir(slug), "brief-history");
    mkdirSync(hist, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    renameSync(p, join(hist, `brief-${stamp}.json`));
  }
  latestArchivedBrief(slug: string): string | undefined {
    const hist = join(this.boardDir(slug), "brief-history");
    if (!existsSync(hist)) return undefined;
    const files = readdirSync(hist).filter((f) => f.endsWith(".json")).sort();
    return files.length ? join(hist, files[files.length - 1]!) : undefined;
  }
}

export function writeJson(path: string, value: unknown) {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
}
