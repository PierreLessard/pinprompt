import { readFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { parse } from "smol-toml";

export type CliProviderConfig = {
  kind: "cli";
  /** argv template. Placeholders: {prompt} {prompt_text} {schema} {schema_text} {images} {outdir} {outfile} */
  cmd: string[];
  /** "prompt" pipes the prompt text to stdin */
  stdin?: "prompt" | "none";
  cwd?: string;
  env?: Record<string, string>;
  concurrency?: number;
  timeoutMs?: number;
  /** how image paths reach the model: "argv" (expand {images}) or "prompt" (listed in the prompt text only) */
  images?: "argv" | "prompt";
};

export type ApiProviderConfig = {
  kind: "api";
  vendor: "anthropic";
  model: string;
  concurrency?: number;
};

export type ProviderConfig = CliProviderConfig | ApiProviderConfig;

export type Config = {
  dataDir: string;
  vision: { provider: string };
  synth: { provider: string };
  analyze: { batchSize: number; maxImageSize: number };
  providers: Record<string, ProviderConfig>;
};

export const DEFAULT_PROVIDERS: Record<string, ProviderConfig> = {
  claude: {
    kind: "cli",
    cmd: [
      "claude", "-p", "{prompt_text}",
      "--output-format", "json",
      "--json-schema", "{schema_text}",
      "--allowedTools", "Read",
    ],
    images: "prompt",
    concurrency: 2,
  },
  codex: {
    kind: "cli",
    cmd: [
      "codex", "exec", "{prompt_text}",
      "--skip-git-repo-check",
      "--output-schema", "{schema}",
      "-o", "{outfile}",
      "-i", "{images}",
    ],
    images: "argv",
    concurrency: 2,
  },
  gemini: {
    kind: "cli",
    cmd: ["gemini", "-p", "{prompt_text}", "--output-format", "json"],
    images: "prompt",
    concurrency: 2,
  },
};

const DEFAULTS: Config = {
  dataDir: join(homedir(), ".local", "share", "pinprompt"),
  vision: { provider: "claude" },
  synth: { provider: "claude" },
  analyze: { batchSize: 5, maxImageSize: 1024 },
  providers: DEFAULT_PROVIDERS,
};

export function configPaths(): string[] {
  const env = process.env.PINPROMPT_CONFIG;
  return [
    ...(env ? [resolve(env)] : []),
    resolve("pinprompt.toml"),
    join(homedir(), ".config", "pinprompt", "config.toml"),
  ];
}

export function loadConfig(): Config {
  const path = configPaths().find((p) => existsSync(p));
  if (!path) return structuredClone(DEFAULTS);
  const raw = parse(readFileSync(path, "utf8")) as Partial<Config> & { providers?: Record<string, ProviderConfig> };
  const cfg: Config = {
    dataDir: raw.dataDir ? resolve(raw.dataDir.replace(/^~/, homedir())) : DEFAULTS.dataDir,
    vision: { ...DEFAULTS.vision, ...(raw.vision ?? {}) },
    synth: { ...DEFAULTS.synth, ...(raw.synth ?? {}) },
    analyze: { ...DEFAULTS.analyze, ...(raw.analyze ?? {}) },
    providers: { ...structuredClone(DEFAULT_PROVIDERS), ...(raw.providers ?? {}) },
  };
  return cfg;
}

export function getProvider(cfg: Config, name: string): ProviderConfig {
  const p = cfg.providers[name];
  if (!p) throw new Error(`unknown provider "${name}" (known: ${Object.keys(cfg.providers).join(", ")})`);
  return p;
}
