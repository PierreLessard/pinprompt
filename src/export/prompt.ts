import type { StoredBrief } from "../synth/schema.ts";

export function renderPrompt(b: StoredBrief, length: "short" | "medium" | "long", purpose?: string): string {
  const base = b.prompts[length];
  if (!purpose) return base;
  const palette = b.tokens.palette.slice(0, 5).map((c) => `${c.name} ${c.hex}`).join(", ");
  return `${base}\n\nApply this to: ${purpose}. Palette: ${palette}. Avoid: ${b.dont.slice(0, 3).map((d) => d.replace(/\.$/, "")).join("; ")}.`;
}
