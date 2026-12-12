import { readFileSync } from "node:fs";
import { z } from "zod";
import type { ApiProviderConfig } from "../config.ts";
import type { Provider, ImageRef } from "./types.ts";

/** Direct Anthropic API, used only when configured with kind = "api". SDK is loaded lazily. */
export class AnthropicApiProvider implements Provider {
  readonly id: string;
  readonly concurrency: number;
  private cfg: ApiProviderConfig;
  constructor(id: string, cfg: ApiProviderConfig) {
    this.id = id;
    this.cfg = cfg;
    this.concurrency = cfg.concurrency ?? 3;
  }
  async structured<T>({ prompt, schema, images = [] }: { prompt: string; schema: z.ZodType<T>; images?: ImageRef[] }): Promise<T> {
    let mod: any;
    const name = "@anthropic-ai/sdk"; // optional dependency, resolved at runtime
    try { mod = await import(name); }
    catch { throw new Error('provider kind "api" needs: npm install @anthropic-ai/sdk'); }
    const client = new mod.default();
    const content: any[] = images.map((im) => ({
      type: "image",
      source: { type: "base64", media_type: mediaType(im.path), data: readFileSync(im.path).toString("base64") },
    }));
    content.push({ type: "text", text: prompt });
    const jsonSchema = z.toJSONSchema(schema, { target: "draft-2020-12" });
    const stream = client.messages.stream({
      model: this.cfg.model,
      max_tokens: 16000,
      thinking: { type: "adaptive" },
      output_config: { format: { type: "json_schema", schema: jsonSchema } },
      messages: [{ role: "user", content }],
    });
    const msg = await stream.finalMessage();
    if (msg.stop_reason === "refusal") throw new Error(`${this.id}: request refused`);
    const text = msg.content.filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
    return schema.parse(JSON.parse(text));
  }
}

function mediaType(path: string) {
  const ext = path.split(".").pop()?.toLowerCase();
  return ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : ext === "gif" ? "image/gif" : "image/jpeg";
}
