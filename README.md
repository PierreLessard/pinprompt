# pinprompt

Turn a Pinterest board into a vibe brief that any coding or design agent can use.

You paste a board URL. pinprompt pulls the pins, has a vision model describe each one into a
fixed schema, measures real color palettes, and synthesizes a brief: vibe statement, named
themes, design tokens, do/don't lists, and prompt snippets. It exports that as `AGENTS.md`,
`DESIGN.md`, an Agent Skills folder with a contact sheet, an MCP server, plain prompt text,
or a ZIP.

It is agent-agnostic on both ends. The model that looks at the pins is whatever CLI you
already pay for (Claude Code, Codex, Gemini, anything that prints JSON), configured in TOML.
The agent that consumes the result reads a convention, not a product.

## Install

Needs Node 22.18 or newer (it runs TypeScript directly, no build step).

```sh
git clone https://github.com/PierreLessard/pinprompt
cd pinprompt
npm install
npm link            # puts `pinprompt` on your PATH; or run `node bin/pinprompt.js`
```

## Use

```sh
pinprompt add https://www.pinterest.com/<user>/<board>/ --name port
pinprompt brief port                         # analyze every pin, then write the brief
pinprompt export port --skill .claude/skills/port-vibe --agents-md AGENTS.md --design-md DESIGN.md
pinprompt prompt port --short --for "landing page hero"
pinprompt serve                              # MCP server over stdio
```

`pinprompt brief` prints the brief and stores `brief.md` and `brief.json` under the data dir
(default `~/.local/share/pinprompt/<slug>/`). Re-running `sync` then `brief` only analyzes
new pins and archives the old brief so `pinprompt diff port` can show what moved.

Other commands: `analyze` (vision only), `show`, `compare --providers a,b` (two models'
reads of the same pins side by side), `list`, `doctor` (runs each configured CLI on a test
image), `config`.

## Providers

Copy `pinprompt.example.toml` to `./pinprompt.toml` or `~/.config/pinprompt/config.toml`.
Defaults exist for `claude`, `codex` and `gemini`. A provider is a command template:

```toml
[providers.codex]
kind = "cli"
cmd = ["codex", "exec", "{prompt_text}", "--skip-git-repo-check", "--output-schema", "{schema}", "-o", "{outfile}", "-i", "{images}"]
images = "argv"
```

pinprompt writes the prompt and JSON schema to files, runs the command, and pulls the first
JSON value out of stdout (or `{outfile}`) that validates against the schema. If it does not
validate, it retries once with the error appended. Check a setup with `pinprompt doctor`.

A direct Anthropic API provider (`kind = "api"`) exists for people with a key; it needs
`npm install @anthropic-ai/sdk`.

## How pins are fetched

No Pinterest account or API access is needed for public boards. Two sources are merged by
image hash:

- the board's RSS feed (`<board-url>.rss`), which lists the latest pins with thumbnails that
  are rewritten to full-resolution URLs;
- the board page, whose embedded state carries titles, descriptions, dominant color and
  full-size image URLs.

Both expose roughly the latest 25 pins; Pinterest's paginated feed API is not called. For
boards larger than that, request your data export from Pinterest and pass it:
`pinprompt add <url> --via export --input ~/Downloads/pinterest-export.zip` (experimental,
the archive format is undocumented).

Pins are inspiration, not assets. Exports include thumbnails for the agent's eyes only, and
every brief includes "do not reproduce any single pin literally". Download boards you own
or have permission to use.

## MCP

Add to your agent's MCP config, for example `~/.claude.json` or `.mcp.json`:

```json
{ "mcpServers": { "pinprompt": { "command": "pinprompt", "args": ["serve"] } } }
```

Tools: `list_boards`, `get_brief`, `get_prompt`, `search_pins`, `get_pin` (returns the image
so the agent can look), `get_contact_sheet`.

## Development

```sh
npm run typecheck
npm test
PINPROMPT_CONFIG=./dev.toml node bin/pinprompt.js ...   # point at a local data dir
```

If you run behind an HTTP proxy, set `NODE_USE_ENV_PROXY=1`; Node's `fetch` ignores proxy
variables otherwise.

See [PLAN.md](PLAN.md) for the design and what is still open.
