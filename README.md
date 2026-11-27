# Deno & Bun Config Viewer for VS Code

Inspect `deno.json`, `deno.jsonc`, `jsr.json`, `jsr.jsonc` and `bunfig.toml` files offline without running `deno`, `bun`, or signing in to any cloud account. JavaScript and TypeScript repositories often ship with `--allow-all` or `-A` in Deno tasks, `lock: false`, unpinned `jsr:` or `npm:` imports, plaintext `http://` registries, or hardcoded `token` values in `bunfig.toml`. This extension parses those configs locally in plain JavaScript with zero network or CLI calls.

![Deno & Bun Config Viewer showing tasks, import maps, JSR exports and token hygiene findings](images/screenshot.png)

## Works in VS Code, Cursor, Windsurf and VSCodium

Install from Open VSX in Cursor, Windsurf, VSCodium, Positron or any VS Code-compatible editor. Everything runs locally on your machine with no telemetry and no Deno or Bun runtime required.

## What it opens

- `deno.json` and `deno.jsonc`: `tasks`, `imports` and `scopes`, `exports`, `compilerOptions`, `lint`, `fmt`, `test`, `lock`, `nodeModulesDir`, `workspace` and `unstable` flags (including JSONC comments and trailing commas).
- `jsr.json` and `jsr.jsonc`: package `name`, `version`, `license`, `exports` map, `publish.include` and `publish.exclude` globs, and `imports`.
- `bunfig.toml`: top-level runtime flags (`preload`, `smol`, `logLevel`, `telemetry`), `[install]` registry/scopes/lockfile/token settings, `[install.scopes]`, `[test]` coverage/timeout/preload, and `[run]` options.
- Any matching file via the Command Palette or Explorer context menu, with nothing to install and zero cloud or CLI calls.

## The free part

- Summary bar: shows format (`Deno JSON/JSONC Config`, `JSR Package Manifest`, or `Bun TOML Config`), line count, total entries, tasks and imports, runtime/compiler rules, hygiene checks, and static findings.
- Entries table: lists every task, import-map mapping, JSR export, compiler/lint/fmt rule, or `bunfig.toml` setting with section, value, and finding status.
- Tasks & Imports view: shows Deno tasks, permission flags, `jsr:`/`npm:`/URL imports, and JSR package exports side by side.
- Rules & Registry view: lists `compilerOptions`, `lint`/`fmt` settings, `[install]` registries, `[install.scopes]`, and `[test]` options.
- Hygiene Audit view: flags `--allow-all` / `-A` in Deno tasks, unrestricted `--allow-run` / `--allow-env`, `lock: false`, unpinned `@latest` / wildcard imports, plaintext `http://` registries or imports, hardcoded registry tokens in `bunfig.toml`, `frozenLockfile = false`, and `compilerOptions.strict: false`.

## The Pro tools, with 1 free try

Pro adds the audit, diff and export steps: generate a Markdown Deno and Bun security audit for one file or a folder, compare two config files in Markdown, or export Markdown and CSV inventories locally. Your first try of each Pro tool is free. Zovo Pro is USD 19 once, and the team licence is USD 59.

## Why not plain text

Deno tasks, import maps, JSR exports and Bun registry settings mix JSONC and TOML across a workspace. Reading raw config files makes it easy to miss an `-A` permission flag, a disabled lockfile, or a hardcoded registry token in `bunfig.toml`. A local viewer puts tasks, imports, rules and hygiene checks in one table.

## More tools by Zovo

See full docs and install options at [vscode.zovo.one/extensions/zovo-deno-bun-config-viewer/](https://vscode.zovo.one/extensions/zovo-deno-bun-config-viewer/), browse all Open VSX tools at [vscode.zovo.one/open-vsx/](https://vscode.zovo.one/open-vsx/), or explore [Zovo Pro](https://vscode.zovo.one/pro/).
