import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { z } from "zod";
import type { CliProviderConfig } from "../config.ts";
import type { Provider, ImageRef } from "./types.ts";

export class CliProvider implements Provider {
  readonly id: string;
  readonly concurrency: number;
  private cfg: CliProviderConfig;
  constructor(id: string, cfg: CliProviderConfig) {
    this.id = id;
    this.cfg = cfg;
    this.concurrency = cfg.concurrency ?? 2;
  }

  async structured<T>({ prompt, schema, images = [], timeoutMs }: { prompt: string; schema: z.ZodType<T>; images?: ImageRef[]; timeoutMs?: number }): Promise<T> {
    const jsonSchema = z.toJSONSchema(schema, { target: "draft-7" });
    const outdir = mkdtempSync(join(tmpdir(), `pinprompt-${this.id}-`));
    try {
      let fullPrompt = prompt;
      if (images.length && (this.cfg.images ?? "prompt") === "prompt") {
        fullPrompt += "\n\nImages (read each file; the index is the number before the path):\n" +
          images.map((im, i) => `${i}: ${im.path}`).join("\n");
      } else if (images.length) {
        fullPrompt += "\n\nThe attached images are in order; index 0 is the first attachment.";
      }
      fullPrompt += "\n\nRespond with JSON only, matching this JSON Schema exactly:\n" + JSON.stringify(jsonSchema);

      const promptFile = join(outdir, "prompt.md");
      const schemaFile = join(outdir, "schema.json");
      const outfile = join(outdir, "result.json");
      writeFileSync(promptFile, fullPrompt);
      writeFileSync(schemaFile, JSON.stringify(jsonSchema));

      const argv = expand(this.cfg.cmd, {
        prompt: promptFile, prompt_text: fullPrompt,
        schema: schemaFile, schema_text: JSON.stringify(jsonSchema),
        outdir, outfile,
      }, images.map((i) => i.path));

      let lastErr = "";
      for (let attempt = 0; attempt < 2; attempt++) {
        const stdout = await run(argv, {
          cwd: this.cfg.cwd, env: this.cfg.env,
          stdin: this.cfg.stdin === "prompt" ? fullPrompt : undefined,
          timeoutMs: timeoutMs ?? this.cfg.timeoutMs ?? 600_000,
        });
        const candidates = [
          ...(existsSync(outfile) ? [readFileSync(outfile, "utf8")] : []),
          stdout,
        ];
        const result = pickValid(candidates, schema);
        if (result.ok) return result.value;
        const cliErr = cliErrorMessage(stdout);
        if (cliErr) throw new Error(`${this.id}: ${cliErr}`);
        lastErr = result.error;
        // retry once with the validation error appended
        const retryPrompt = fullPrompt + `\n\nYour previous answer did not validate: ${lastErr}\nReturn only corrected JSON.`;
        writeFileSync(promptFile, retryPrompt);
        argv.splice(0, argv.length, ...expand(this.cfg.cmd, {
          prompt: promptFile, prompt_text: retryPrompt, schema: schemaFile,
          schema_text: JSON.stringify(jsonSchema), outdir, outfile,
        }, images.map((i) => i.path)));
      }
      throw new Error(`${this.id}: output did not match schema after retry: ${lastErr}`);
    } finally {
      rmSync(outdir, { recursive: true, force: true });
    }
  }
}

export function expand(cmd: string[], vars: Record<string, string>, images: string[]): string[] {
  const out: string[] = [];
  for (const arg of cmd) {
    if (arg === "{images}") { out.push(...images); continue; }
    out.push(arg.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? vars[k]! : m)));
  }
  return out;
}

function run(argv: string[], o: { cwd?: string; env?: Record<string, string>; stdin?: string; timeoutMs: number }): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(argv[0]!, argv.slice(1), {
      cwd: o.cwd, env: { ...process.env, ...(o.env ?? {}) },
      stdio: [o.stdin !== undefined ? "pipe" : "ignore", "pipe", "pipe"],
    });
    let out = "", err = "";
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error(`${argv[0]} timed out after ${o.timeoutMs}ms`)); }, o.timeoutMs);
    child.stdout!.on("data", (d) => (out += d));
    child.stderr!.on("data", (d) => (err += d));
    child.on("error", (e) => { clearTimeout(timer); reject(e); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out.trim()) reject(new Error(`${argv[0]} exited ${code}: ${err.slice(-2000)}`));
      else resolve(out);
    });
    if (o.stdin !== undefined) { child.stdin!.write(o.stdin); child.stdin!.end(); }
  });
}

/** Surface a CLI's own error envelope (e.g. claude's {"is_error":true,"result":"Not logged in"}) instead of a schema error. */
export function cliErrorMessage(stdout: string): string | undefined {
  for (const line of [stdout.trim(), ...stdout.split("\n")]) {
    try {
      const o = JSON.parse(line.trim());
      if (o && typeof o === "object" && (o.is_error === true || o.type === "error")) {
        return String(o.result ?? o.error ?? o.message ?? "CLI reported an error");
      }
    } catch {}
  }
  return undefined;
}

/** Try every plausible JSON value found in the candidates; first one that validates wins. */
export function pickValid<T>(candidates: string[], schema: z.ZodType<T>): { ok: true; value: T } | { ok: false; error: string } {
  let lastError = "no JSON found in output";
  for (const text of candidates) {
    for (const value of jsonValues(text)) {
      const r = schema.safeParse(value);
      if (r.success) return { ok: true, value: r.data };
      lastError = r.error.issues.slice(0, 3).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    }
  }
  return { ok: false, error: lastError };
}

/** Yield candidate JSON values: whole text, JSONL lines, known envelope fields, embedded objects. */
function* jsonValues(text: string): Generator<unknown> {
  const seen = new Set<string>();
  const emit = function* (v: unknown): Generator<unknown> {
    const s = JSON.stringify(v);
    if (seen.has(s)) return;
    seen.add(s);
    yield v;
    if (v && typeof v === "object") {
      const o = v as Record<string, unknown>;
      for (const k of ["structured_output", "result", "response", "content", "text", "output", "message", "last_agent_message", "item"]) {
        if (k in o) {
          const inner = o[k];
          if (typeof inner === "string") yield* fromString(inner);
          else if (inner !== undefined) yield* emit(inner);
        }
      }
    }
  };
  const fromString = function* (s: string): Generator<unknown> {
    const t = s.trim();
    try { yield* emit(JSON.parse(t)); return; } catch {}
    const fenced = t.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (fenced) { try { yield* emit(JSON.parse(fenced[1]!)); } catch {} }
    const first = t.search(/[[{]/);
    if (first >= 0) {
      for (let end = t.length; end > first; end--) {
        const ch = t[end - 1];
        if (ch !== "}" && ch !== "]") continue;
        try { yield* emit(JSON.parse(t.slice(first, end))); break; } catch {}
      }
    }
  };
  yield* fromString(text);
  for (const line of text.split("\n")) {
    const l = line.trim();
    if (l.startsWith("{") || l.startsWith("[")) { try { yield* emit(JSON.parse(l)); } catch {} }
  }
}
