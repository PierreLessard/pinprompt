import { z } from "zod";

export const Brief = z.object({
  vibe: z.string().describe("2-3 sentences you would say to a human designer"),
  name: z.string().describe("a short evocative name for this aesthetic"),
  clusters: z.array(z.object({
    name: z.string(),
    summary: z.string(),
    pin_keys: z.array(z.string()),
    representative_key: z.string(),
  })).describe("3-6 sub-themes; every key must come from the input"),
  tokens: z.object({
    palette: z.array(z.object({
      hex: z.string(),
      name: z.string(),
      role: z.string().describe("background | surface | text | accent | highlight | neutral"),
    })),
    typography: z.string().describe("direction for type: families, weights, scale, feel"),
    density: z.string().describe("spacing and whitespace guidance"),
    shape: z.string().describe("corner radius, edges, geometry"),
    motion: z.string().describe("how things should move, if at all"),
    imagery: z.string().describe("rules for photos, illustration, iconography"),
  }),
  do: z.array(z.string()),
  dont: z.array(z.string()),
  prompts: z.object({
    short: z.string().describe("one line, under 25 words"),
    medium: z.string().describe("one paragraph"),
    long: z.string().describe("a full brief paragraph set, under 300 words"),
  }),
  confidence: z.string().describe("where the board is clear and where it is ambiguous"),
  gaps: z.array(z.string()).describe("what the board does not tell us"),
});
export type Brief = z.infer<typeof Brief>;

export type StoredBrief = Brief & {
  slug: string;
  provider: string;
  generatedAt: string;
  pinCount: number;
  boardPalette: { hex: string; share: number }[];
};
