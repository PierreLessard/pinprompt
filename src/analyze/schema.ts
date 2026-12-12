import { z } from "zod";

export const PinAttrs = z.object({
  index: z.number().int().describe("index of the image in the request, starting at 0"),
  subject: z.string().describe("what the image depicts, one short sentence"),
  medium: z.string().describe("photo | render | illustration | ui | typography | product | interior | architecture | fashion | graphic | other"),
  mood: z.array(z.string()).describe("3-6 mood adjectives"),
  style_refs: z.array(z.string()).describe("named movements, eras, designers, genres this evokes"),
  palette_words: z.array(z.string()).describe("evocative names for the dominant colors"),
  typography: z.object({ present: z.boolean(), notes: z.string() }),
  materials: z.array(z.string()),
  composition: z.array(z.string()).describe("framing, balance, density, negative space"),
  light: z.string(),
  era: z.string(),
  texture: z.string(),
  what_to_avoid_nearby: z.array(z.string()).describe("things that would clash with this image if placed beside it"),
  one_line_prompt: z.string().describe("a single prompt line that would recreate the feel, not the content"),
});
export type PinAttrs = z.infer<typeof PinAttrs>;

export const PinBatch = z.object({ pins: z.array(PinAttrs) });
export type PinBatch = z.infer<typeof PinBatch>;

export const SCHEMA_VERSION = 1;

export type PinAnalysis = PinAttrs & {
  key: string;
  provider: string;
  schemaVersion: number;
  palette: { hex: string; share: number }[];
  analyzedAt: string;
};
