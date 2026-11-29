# Idaratech fork

Fork of [mantoni/beads-ui](https://github.com/mantoni/beads-ui) 0.12.6 with:

- **Wave column** in the Issues table: `W0`, `W1`, … from the issue's `wave-N` label.
- **Wave filter** next to Status and Types (union: W1 + W2 shows both). Clicking a chip toggles it.
- **Live refresh on Dolt workspaces**: `.beads/` is watched recursively, so `bd update` shows without a reload.
- **Wave groups** in the Issues table and inside an expanded epic: rows sit under a `W0`, `W1`, … header (then "No wave") with closed/total progress. Click a header to collapse it. In the Epics view, finished waves start collapsed.
- **What a wave waits on**: each wave header in the Epics view shows ready / in-progress / blocked counts and its integration gate ("gate waits on …", "ready to integrate", "integrated ✓").
- **Slices expand into tasks** in the Epics view (`▸ done/total`), tasks indented under their slice.
- **Epic column** in the Issues table and **epic groups on the Board**: every issue shows its top-level epic, resolved on the server from the whole graph.
- **Dependencies in words**: "Blocked by N" (red while a blocker is open) and "Blocks M", with ids in the tooltip. The issue details split links into Blocked by / Blocks / Parent / Children.
- **Sync button** in the header: shows "↓ N new from teammates" / "↑ N not pushed" (needs the `dolt` CLI for the counts) and runs `bd sync` (pull + push).
- **Natural id order** everywhere (`.9` before `.10`), a **wider ID column**, Idaratech logo and theme (GitHub Dark in dark mode).

All changes are on `main`; `upstream` is mantoni/beads-ui.

## Use it as your `bdui`

```sh
git clone git@github.com:idaratech/beads-ui.git ~/Desktop/work/tools/beads-ui
cd ~/Desktop/work/tools/beads-ui

npm install
npm run build
npm link            # global `bdui` now resolves to this checkout
cd <workspace>/orch-docs && bdui restart --open
```

`npm i -g beads-ui` undoes the link. After pulling changes: `npm run build && bdui restart`.

---

<h1 align="center">
  Beads UI
</h1>
<p align="center">
  <b>Local UI for the <code>bd</code> CLI – <a href="https://github.com/steveyegge/beads">Beads</a></b><br>
  Collaborate on issues with your coding agent.
</p>
<div align="center">
  <a href="https://www.npmjs.com/package/beads-ui"><img src="https://img.shields.io/npm/v/beads-ui.svg" alt="npm Version"></a>
  <a href="https://semver.org"><img src="https://img.shields.io/:semver-%E2%9C%93-blue.svg" alt="SemVer"></a>
  <a href="https://github.com/mantoni/beads-ui/actions/worflows/ci.yml"><img src="https://github.com/mantoni/eslint_d.js/actions/workflows/ci.yml/badge.svg" alt="Build Status"></a>
  <a href="https://opensource.org/licenses/MIT"><img src="https://img.shields.io/npm/l/eslint_d.svg" alt="MIT License"></a>
  <br>
  <br>
</div>

## Features

- ✨ **Zero setup** – just run `bdui start`
- 📺 **Live updates** – Monitors the beads database for changes
- 🔎 **Issues view** – Filter and search issues, edit inline
- ⛰️ **Epics view** – Show progress per epic, expand rows, edit inline
- 🏂 **Board view** – Blocked / Ready / In progress / Closed columns
- ⌨️ **Keyboard navigation** – Navigate and edit without touching the mouse
- 🔀 **Multi-workspace** – Switch between projects via dropdown, auto-registers
  workspaces

## Setup

```sh
npm i beads-ui -g
# In your project directory:
bdui start --open
```

See `bdui --help` for options.

## Screenshots

**Issues**

![Issues view](https://github.com/mantoni/beads-ui/raw/main/media/bdui-issues.png)

**Epics**

![Epics view](https://github.com/mantoni/beads-ui/raw/main/media/bdui-epics.png)

**Board**

![Board view](https://github.com/mantoni/beads-ui/raw/main/media/bdui-board.png)

## Environment variables

- `BD_BIN`: path to the `bd` binary.
- `BDUI_RUNTIME_DIR`: override runtime directory for PID/logs. Defaults to
  `$XDG_RUNTIME_DIR/beads-ui` or the system temp dir.
- `HOST`: overrides the bind address (default `127.0.0.1`).
- `PORT`: overrides the listen port (default `3000`).

These can also be set via CLI options: `bdui start --host 0.0.0.0 --port 8080`

## Platform notes

- macOS/Linux are fully supported. On Windows, the CLI uses `cmd /c start` to
  open URLs and relies on Node’s `process.kill` semantics for stopping the
  daemon.

## Developer Workflow

- 🔨 Clone the repo and run `npm install`.
- 🚀 Start the dev server with `npm start`.
- 🔗 Alternatively, use `npm link` to link the package globally and run
  `bdui start` from any project.

## Debug Logging

- The codebase uses the `debug` package with namespaces like `beads-ui:*`.
- Enable logs in the browser by running in DevTools:
  - `localStorage.debug = 'beads-ui:*'` then reload the page
- Enable logs for Node/CLI (server, build scripts) by setting `DEBUG`:
  - `DEBUG=beads-ui:* bdui start`
  - `DEBUG=beads-ui:* node scripts/build-frontend.js`

## License

MIT
