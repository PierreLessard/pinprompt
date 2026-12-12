# pinprompt — plan

Status (2026-12-12): milestones 0–4 are built and verified end to end on the test board with
the Claude Code and Codex CLIs. Pinterest's paginated feed endpoint is not called, so public
ingest covers the latest ~25 pins; the data-export adapter (milestone 5) is implemented but
untested against a real archive.

Paste a Pinterest board URL, get back a reusable "vibe brief" that any coding or design agent
can consume: as plain text, as a portable skill, or as live image context over MCP.
Agent-agnostic by design: the model that looks at the pins and the agent that uses the
result are both pluggable.

Test board: https://www.pinterest.com/pierrelezard/port/ (public, 45 pins, no sections).

## 1. Problem

Today: open Pinterest, look at a board, type adjectives into a prompt, hope the agent lands
near the vibe. The board never reaches the agent, and the images-to-words translation is
redone by hand every time, differently.

Goal: make the board the source of truth. One command turns it into (a) a structured brief
with real tokens, (b) a skill folder that Claude Code, Codex, Cursor, or anything that reads
`SKILL.md`/`AGENTS.md` can load, and (c) an MCP server so an agent can look at specific pins
when words aren't enough.

## 2. Pipeline

```
board URL ─► ingest ─► normalize ─► analyze (vision + palette) ─► synthesize ─► export
                │           │               │                        │            │
             pins.json   images/        pins/*.json             brief.json    SKILL.md / AGENTS.md
                                        (per-pin attrs)         brief.md      DESIGN.md
                                                                              contact-sheet.png
                                                                              MCP server
```

### 2.1 Ingest — what actually works today (verified 2026-12-12)

No business account, so the official API is out: apps registered after 2026-09-14 get
`PINNER_DATA_ACCESS_DENIED` on board pins for personal accounts. Supapin doesn't use it
either. Its page says it reads "Pinterest's public data" that "lists a board's latest pins,
up to 50 at a time", no signup, ZIP of full-res images, nothing else. That description
matches the unofficial board RSS feed, which I probed from this machine:

| Source | Result on `pierrelezard/port` |
|---|---|
| `https://www.pinterest.com/pierrelezard/port.rss` | HTTP 200, 25 image items (video pins omitted), each a `236x` thumbnail URL + pin link + pubDate. No titles or descriptions. |
| Thumbnail → full res | Rewrite `/236x/` to `/originals/` on `i.pinimg.com`: HTTP 200, 180 KB JPEG. Same trick supapin uses. |
| Board HTML page | HTTP 200, 1.4 MB, embeds ~50 `originals` image URLs in its initial state JSON, plus `pin_count`. |

So supapin ≈ RSS + URL rewrite + ZIP. The 50-pin ceiling and "latest pins" wording are the
RSS feed's limits. We can do the same, plus two things supapin doesn't:

Adapter order (all behind one `IngestSource` interface returning the same `Pin` record):

1. **`rss`** (default): fetch `<board>.rss`, parse items, upgrade to `originals`, keep pin
   URL and date. Zero deps. Covers ≤50 most recent pins; for a 45-pin board that's enough
   minus videos. Also works on profile feeds (`/{user}/feed.rss`).
2. **`html`**: fetch the board page, pull the initial-state JSON for pin ids, titles,
   descriptions, dominant color, and `originals` URLs. Richer metadata, same ~50 window.
   Second source, merged by pin id.
3. **`export`**: Pinterest's "Download your data" ZIP (account settings). Full history of
   *your own* boards, all metadata, no scraping. Manual and slow but the only complete path
   for boards >50 pins without a business account. Parse once, merge.
4. **`pinterest-dl`/`gallery-dl`** subprocess: optional fallback for deep public boards.
   Fragile; only enabled with a flag.

Pin record:

```ts
type Pin = {
  id: string; url: string;                  // pin page
  imageUrl: string; localPath: string; sha256: string;
  title?: string; description?: string; altText?: string;
  sourceUrl?: string; dominantColor?: string; savedAt?: string;
  section?: string;
}
```

Images cached by content hash; re-runs analyze only new pins.

### 2.2 Analyze — per pin, provider-agnostic

Two independent signals so the model is never the only truth:

- **Programmatic palette**: k-means (k=5–6) in Lab space on a 256px downscale → hex
  swatches with coverage %. Deterministic, gives real tokens.
- **Vision pass**: through whatever agent CLI you already pay for. You reach models via
  subscriptions, not API keys, so the default provider is a **CLI runner**: pinprompt writes
  a prompt file, the JSON schema, and a list of local image paths, runs a configured command
  in non-interactive mode, and parses the JSON it prints. Any CLI that can read image files
  and print to stdout qualifies; adding one is a few lines of TOML, not code.

```toml
[vision]  provider = "astra"          # which [providers.*] entry to use for per-pin reads
[synth]   provider = "claude"         # can differ; synthesis is text-only

[providers.astra]
kind = "cli"
cmd  = ["astra", "--non-interactive", "--json", "--prompt-file", "{prompt}", "{images}"]
# {prompt}  -> path of the generated prompt file (includes the schema)
# {images}  -> image paths, expanded one per argv
# {schema}  -> path of the JSON schema file, if the CLI takes one
# {outdir}  -> scratch dir the CLI may write into; pinprompt reads result.json from it

[providers.claude]
kind = "cli"
cmd  = ["claude", "-p", "@{prompt}", "--output-format", "json", "--allowedTools", "Read"]
# images are referenced by absolute path inside the prompt; the agent reads them itself

[providers.codex]
kind = "cli"
cmd  = ["codex", "exec", "--json", "-i", "{images}", "@{prompt}"]

[providers.gemini]
kind = "cli"
cmd  = ["gemini", "-p", "@{prompt}", "--output-format", "json"]

[providers.anthropic-api]           # optional: direct API when a key exists
kind = "api"
model = "claude-opus-5-5"
```

  The exact flags above are placeholders to confirm per CLI in milestone 1 (each CLI's
  print/exec mode and image-passing differs). Two adapter `kind`s only:

```ts
interface VisionProvider {
  describePins(images: LocalImage[], schema: JSONSchema): Promise<PinAttrs[]>;
  synthesize(attrs: PinAttrs[], instructions: string): Promise<Brief>;
}
// kind = "cli": template → spawn → extract first JSON object from stdout (or {outdir}/result.json) → Zod validate → retry once with the validation error appended
// kind = "api": direct SDK call with structured output, for whoever has a key
```

  Output is validated against the same Zod schema regardless of provider, so a CLI that
  chats around the JSON still works. Concurrency per provider is configurable (default 2)
  to stay inside subscription rate limits.

  Send 4–6 pins per invocation (one prompt, several image paths) to amortize CLI startup.
  Per-pin schema:

```json
{
  "subject": "...", "medium": "photo|render|illustration|ui|type|product|interior|...",
  "mood": ["quiet", "tactile"], "style_refs": ["brutalist", "70s editorial"],
  "palette_words": ["bone", "oxblood"], "typography": {"present": true, "notes": "..."},
  "materials": ["concrete", "linen"], "composition": ["centered", "negative space"],
  "light": "soft, overcast", "era": "1970s", "texture": "grainy",
  "what_to_avoid_nearby": ["glossy gradients"], "one_line_prompt": "..."
}
```

  Cached by `sha256 + provider + schema version`, so switching providers to compare is cheap
  and `compare` can diff two CLIs' reads of the same board.

### 2.3 Synthesize — per board

One call (any provider) over all per-pin JSON, not images, producing:

- **Vibe statement**: 2–3 sentences, what you'd say to a human designer.
- **Clusters**: 3–6 sub-themes with member pin ids and one representative pin each.
  Pre-cluster on `style_refs`/`mood` overlap (or embeddings later) so the model names
  clusters rather than inventing them.
- **Tokens**: unified palette merged from k-means, named, with roles (bg / surface /
  accent / text); type direction; density; radius; motion feel; imagery rules.
- **Do / Don't** from `what_to_avoid_nearby` plus what's *absent* on the board.
- **Prompt snippets**: short / medium / long, ready to paste anywhere.
- **Confidence + gaps**: where the board is ambiguous (e.g. no typography pins).

`brief.json` (machine) and `brief.md` (human). Versioned, so `diff` can show how the vibe
moved after a sync.

### 2.4 Export — agent-agnostic surfaces

| Export | Consumed by | Notes |
|---|---|---|
| `DESIGN.md` / `AGENTS.md` snippet | Any agent that reads repo instructions (Claude Code, Codex, Cursor, Aider, Astra…) | Tokens + rules + prompt snippet. `AGENTS.md` is the cross-agent convention; `CLAUDE.md` can `@`-include it. |
| Skill folder `skills/<board>-vibe/SKILL.md` + `references/` | Anything on the Agent Skills format (Claude Code, Codex, others adopting it) | Brief inline, 10–20 representative pins, `contact-sheet.png` grid with ids so one image read shows the whole board. |
| MCP server (stdio + optional HTTP) | Any MCP client | `get_brief`, `search_pins(query)`, `get_pin(id)` → image + attrs, `list_boards`. Lets the agent *look* mid-task. |
| `prompt --short|--long [--for "hero section"]` | Chat UIs, image models, anything with a text box | Pure stdout. |
| `bundle.zip` | Humans / supapin parity | Full-res images + `pins.json` + `brief.md`. |

## 3. CLI

```
pinprompt add <board-url> [--name slug] [--via rss,html,export]
pinprompt sync <slug>                      # new pins only, re-synthesize
pinprompt analyze <slug> [--provider astra] # (re)run vision with a given provider
pinprompt brief <slug> [--md|--json]
pinprompt compare <slug> --providers astra,anthropic   # side-by-side per-pin reads
pinprompt export <slug> --skill <dir> | --agents-md <path> | --design-md <path> | --zip <file>
pinprompt prompt <slug> [--short|--long] [--for "..."]
pinprompt serve [--http :7331]             # MCP
pinprompt diff <slug>
```

State in `~/.local/share/pinprompt/<slug>/` (pins.json, images/, analysis/<provider>/, brief.*),
SQLite once search/embeddings matter.

## 4. Stack

- **TypeScript on Bun** via mise. The MCP SDK, Zod, and every major model SDK are first-class
  in TS; exports are just file writes. Go is the alternative if you want one static binary.
- `sharp` for resize/tiling/contact sheet, `culori` for Lab k-means.
- Providers are mostly subprocesses: no SDKs required for `kind = "cli"`. The `api` kind
  loads an SDK lazily only if configured.
- No Pinterest credentials needed for `rss`/`html`; `export` is a local ZIP.

## 5. Milestones

| # | Deliverable | Done when |
|---|---|---|
| 0 | `rss` + `html` ingest on `pierrelezard/port` | All 45 pins (or as many as the public window exposes) cached full-res with ids and dates; video pins listed but skipped |
| 1 | k-means palette + CLI runner, confirmed against the CLIs on your machine (astra, claude, codex, gemini, whatever else is installed) | `analysis/<provider>/*.json` for every pin, `compare` shows two CLIs' reads side by side |
| 2 | Synthesis → `brief.md`/`brief.json` | You agree with the clusters and would hand the brief to a designer |
| 3 | Exports: `AGENTS.md`/`DESIGN.md`, skill folder, contact sheet, `prompt`, `zip` | Load the skill in one project and get visibly more on-vibe output than your current manual prompting |
| 4 | MCP server | An agent fetches a specific pin image mid-task |
| 5 | `export` ZIP adapter + `sync`/`diff` | Boards over 50 pins are complete; brief changes are reviewable |

0–3 are the useful core.

## 6. Does it actually help

Take 3 real tasks you've prompted manually (landing page, component, logo direction).
Re-run each with (a) your old prompt, (b) `prompt --short`, (c) skill loaded,
(d) skill + MCP pin access. Rate on-vibe-ness blind. If (b) doesn't beat (a), fix the
synthesis wording before building 4/5. Run the same with two vision providers to see
whether Astra's reads produce a better brief, not just better captions.

## 7. Risks and calls

- **RSS/HTML are unofficial.** They work today and are what supapin depends on, but can
  break without notice. The adapter boundary and the `export` ZIP fallback contain this.
- **50-pin window.** Fine for this board; `export` covers the rest. Sections aren't in RSS.
- **Rights.** Pins are inspiration, not assets. Exports include thumbnails for the agent's
  eyes only; `SKILL.md` says so. Only download boards you own or have permission for.
- **Over-literal agents.** Synthesis must output principles and tokens, and
  `what_to_avoid` should always include "reproducing any single pin".
- **CLI drift.** Flags and output formats of agent CLIs change often. Keep each CLI's
  invocation in TOML, validate output with one schema, retry once with the error, and ship
  a `pinprompt doctor` that runs each configured provider on one test image.
- **Subscription limits.** Per-provider concurrency cap; resume from cache after a failure.

## 8. Decisions taken from your answers

- Models are reached through subscription CLIs, so vision is a configurable CLI runner,
  not an API integration. Direct API is an optional `kind`.
- No fixed list of agents. Exports target conventions, not products: `AGENTS.md` for repo
  instructions, the Agent Skills `SKILL.md` folder, MCP, and plain text. Any agent that
  reads one of those is covered without a code change.
