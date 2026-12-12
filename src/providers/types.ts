import type { z } from "zod";

export type ImageRef = { path: string; key: string };

export interface Provider {
  id: string;
  /** Run a prompt (optionally with images) and return output validated against `schema`. */
  structured<T>(opts: {
    prompt: string;
    schema: z.ZodType<T>;
    images?: ImageRef[];
    timeoutMs?: number;
  }): Promise<T>;
  concurrency: number;
}
