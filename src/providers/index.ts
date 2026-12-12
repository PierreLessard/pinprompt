import { type Config, getProvider } from "../config.ts";
import { CliProvider } from "./cli.ts";
import { AnthropicApiProvider } from "./api.ts";
import type { Provider } from "./types.ts";
export type { Provider, ImageRef } from "./types.ts";

export function makeProvider(cfg: Config, name: string): Provider {
  const p = getProvider(cfg, name);
  if (p.kind === "cli") return new CliProvider(name, p);
  if (p.kind === "api") return new AnthropicApiProvider(name, p);
  throw new Error(`provider ${name}: unknown kind`);
}

/** Run tasks with a concurrency cap. */
export async function pool<T, R>(items: T[], limit: number, fn: (t: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) { const i = next++; out[i] = await fn(items[i]!, i); }
  }));
  return out;
}
