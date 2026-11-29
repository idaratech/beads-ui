/**
 * Sync status and pull for Dolt-backed workspaces whose graph is shared through
 * a Dolt remote (`bd dolt push` / `bd dolt pull`).
 *
 * - "ahead": local commits not on the remote-tracking branch (not pushed yet).
 * - "behind": remote commits not merged locally (teammates' changes). Known
 *   only after a fetch, which updates the remote-tracking branch without
 *   touching the working data.
 *
 * Counts come from the `dolt` CLI run read-only against the embedded database
 * (`bd sql` is not available in embedded mode). Without the `dolt` CLI the
 * status degrades to "unknown" and Sync still works through `bd sync`.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { runBd, runBdJson, runExclusive } from './bd.js';
import { debug } from './logging.js';

const log = debug('sync');

/** Minimum time between automatic fetches per workspace. */
export const FETCH_MIN_INTERVAL_MS = 2 * 60 * 1000;

/**
 * @typedef {{
 *   available: boolean,
 *   reason?: string,
 *   branch?: string,
 *   remote?: string,
 *   ahead: number | null,
 *   behind: number | null,
 *   checked_at: number,
 *   fetched_at: number | null,
 *   pulled_at: number | null,
 *   fetch_error?: string
 * }} SyncStatus
 */

/** @type {Map<string, { fetched_at: number | null, pulled_at: number | null }>} */
const STATE = new Map();

/**
 * Located databases per workspace (the location does not change).
 *
 * @type {Map<string, { db_dir: string, branch: string, remote: string }>}
 */
const LOCATIONS = new Map();

/**
 * @param {string} key
 */
function stateFor(key) {
  let s = STATE.get(key);
  if (!s) {
    s = { fetched_at: null, pulled_at: null };
    STATE.set(key, s);
  }
  return s;
}

/** Test hook. */
export function resetSyncState() {
  STATE.clear();
  LOCATIONS.clear();
}

/**
 * Find the database with locateDoltDb, remembered per workspace once found.
 *
 * @param {{ cwd?: string }} bd_options
 * @returns {Promise<{ db_dir: string, branch: string, remote: string } | { error: string }>}
 */
async function locate(bd_options) {
  const key = bd_options.cwd || process.cwd();
  const known = LOCATIONS.get(key);
  if (known && fs.existsSync(known.db_dir)) {
    return known;
  }
  const loc = await locateDoltDb(bd_options);
  if (!('error' in loc)) {
    LOCATIONS.set(key, loc);
  }
  return loc;
}

/**
 * Run the dolt CLI in `cwd`. Resolves with code 127 when dolt is missing.
 *
 * @param {string[]} args
 * @param {string} cwd
 * @param {number} [timeout_ms]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export function runDolt(args, cwd, timeout_ms = 30000) {
  return runCli(process.env.DOLT_BIN || 'dolt', args, cwd, timeout_ms);
}

/**
 * Run a CLI without a shell. Resolves with code 127 when it is missing.
 *
 * @param {string} bin
 * @param {string[]} args
 * @param {string} cwd
 * @param {number} timeout_ms
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
function runCli(bin, args, cwd, timeout_ms) {
  return new Promise((resolve) => {
    /** @type {import('node:child_process').ChildProcess} */
    let child;
    try {
      child = spawn(bin, args, {
        cwd,
        env: { ...process.env, NO_COLOR: '1', TERM: 'dumb' },
        shell: false,
        windowsHide: true
      });
    } catch (err) {
      resolve({ code: 127, stdout: '', stderr: String(err) });
      return;
    }
    let out = '';
    let errout = '';
    child.stdout?.setEncoding('utf8');
    child.stderr?.setEncoding('utf8');
    child.stdout?.on('data', (c) => (out += String(c)));
    child.stderr?.on('data', (c) => (errout += String(c)));
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
    }, timeout_ms);
    child.on('error', (err) => {
      clearTimeout(timer);
      const code = /** @type {any} */ (err).code === 'ENOENT' ? 127 : 1;
      resolve({ code, stdout: out, stderr: String(err) });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout: out, stderr: errout });
    });
  });
}

/**
 * Number of commits printed by `dolt log --oneline <range>`.
 *
 * @param {string} stdout
 */
export function countLogLines(stdout) {
  // eslint-disable-next-line no-control-regex
  const plain = stdout.replace(/\u001b\[[0-9;]*m/g, '');
  return plain.split('\n').filter((l) => /^[0-9a-v]{32}\b/.test(l.trim()))
    .length;
}

/**
 * Locate the embedded Dolt database directory and its tracking remote.
 *
 * @param {{ cwd?: string }} bd_options
 * @returns {Promise<{ db_dir: string, branch: string, remote: string } | { error: string }>}
 */
export async function locateDoltDb(bd_options) {
  const st = await runBdJson(['dolt', 'status', '--json'], bd_options);
  const status = /** @type {any} */ (st.stdoutJson);
  if (st.code !== 0 || !status || typeof status.data_dir !== 'string') {
    return { error: 'not a Dolt workspace' };
  }
  if (status.mode && status.mode !== 'embedded') {
    return { error: `Dolt ${status.mode} mode is not supported` };
  }
  const data_dir = status.data_dir;
  /** @type {string[]} */
  let candidates = [];
  try {
    candidates = fs
      .readdirSync(data_dir, { withFileTypes: true })
      .filter(
        (d) =>
          d.isDirectory() && fs.existsSync(path.join(data_dir, d.name, '.dolt'))
      )
      .map((d) => d.name);
  } catch {
    return { error: 'Dolt data directory not readable' };
  }
  let name = candidates.length === 1 ? candidates[0] : '';
  if (!name && candidates.length > 1) {
    try {
      const meta = JSON.parse(
        fs.readFileSync(
          path.join(path.dirname(data_dir), 'metadata.json'),
          'utf8'
        )
      );
      if (candidates.includes(meta.dolt_database)) {
        name = meta.dolt_database;
      }
    } catch {
      // ignore
    }
  }
  if (!name) {
    return { error: 'Dolt database not found' };
  }
  const db_dir = path.join(data_dir, name);
  let branch = 'main';
  let remote = 'origin';
  try {
    const repo = JSON.parse(
      fs.readFileSync(path.join(db_dir, '.dolt', 'repo_state.json'), 'utf8')
    );
    const head = String(repo.head || '');
    if (head.startsWith('refs/heads/')) {
      branch = head.slice('refs/heads/'.length);
    }
    const tracked = repo.branches && repo.branches[branch];
    if (tracked && typeof tracked.remote === 'string' && tracked.remote) {
      remote = tracked.remote;
    } else if (!repo.remotes || !repo.remotes[remote]) {
      return { error: 'no Dolt remote configured' };
    }
  } catch {
    return { error: 'Dolt repo state not readable' };
  }
  if (!/^[A-Za-z0-9._/-]+$/.test(branch) || !/^[A-Za-z0-9._-]+$/.test(remote)) {
    return { error: 'unexpected branch or remote name' };
  }
  return { db_dir, branch, remote };
}

/**
 * Compute the sync status. With `fetch`, refresh the remote-tracking branch
 * first (at most once per FETCH_MIN_INTERVAL_MS unless `force`).
 *
 * @param {{ cwd?: string }} bd_options
 * @param {{ fetch?: boolean, force?: boolean, now?: () => number }} [opts]
 * @returns {Promise<SyncStatus>}
 */
export async function getSyncStatus(bd_options, opts = {}) {
  const now = opts.now || Date.now;
  const key = bd_options.cwd || process.cwd();
  const state = stateFor(key);
  const loc = await locate(bd_options);
  if ('error' in loc) {
    return unavailable(loc.error, state, now());
  }
  return runExclusive(async () => {
    /** @type {string | undefined} */
    let fetch_error;
    const due =
      opts.force ||
      state.fetched_at === null ||
      now() - state.fetched_at >= FETCH_MIN_INTERVAL_MS;
    if (opts.fetch && due) {
      const f = await runDolt(['fetch', loc.remote], loc.db_dir, 60000);
      if (f.code === 127) {
        return unavailable('dolt CLI not installed', state, now(), loc);
      }
      if (f.code === 0) {
        state.fetched_at = now();
      } else {
        fetch_error = (f.stderr || 'fetch failed').trim().split('\n')[0];
        log('dolt fetch failed: %s', f.stderr);
      }
    }
    const result = await countAheadBehind(loc, state, now);
    if (fetch_error && result.available) {
      result.fetch_error = fetch_error;
    }
    return result;
  });
}

/**
 * @param {string} reason
 * @param {{ fetched_at: number | null, pulled_at: number | null }} state
 * @param {number} at
 * @param {{ branch: string, remote: string }} [loc]
 * @returns {SyncStatus}
 */
function unavailable(reason, state, at, loc) {
  return {
    available: false,
    reason,
    ...(loc ? { branch: loc.branch, remote: loc.remote } : {}),
    ahead: null,
    behind: null,
    checked_at: at,
    fetched_at: state.fetched_at,
    pulled_at: state.pulled_at
  };
}

/**
 * Ahead/behind counts against the remote-tracking branch. Must run inside
 * runExclusive.
 *
 * @param {{ db_dir: string, branch: string, remote: string }} loc
 * @param {{ fetched_at: number | null, pulled_at: number | null }} state
 * @param {() => number} now
 * @returns {Promise<SyncStatus>}
 */
async function countAheadBehind(loc, state, now) {
  const { db_dir, branch, remote } = loc;
  const tracking = `remotes/${remote}/${branch}`;
  const ahead_res = await runDolt(
    ['log', '--oneline', `${tracking}..${branch}`],
    db_dir
  );
  if (ahead_res.code === 127) {
    return unavailable('dolt CLI not installed', state, now(), loc);
  }
  const behind_res = await runDolt(
    ['log', '--oneline', `${branch}..${tracking}`],
    db_dir
  );
  return {
    available: true,
    branch,
    remote,
    ahead: ahead_res.code === 0 ? countLogLines(ahead_res.stdout) : null,
    behind: behind_res.code === 0 ? countLogLines(behind_res.stdout) : null,
    checked_at: now(),
    fetched_at: state.fetched_at,
    pulled_at: state.pulled_at
  };
}

/**
 * Sync with the Dolt remote using `bd sync`: pull teammates' changes, check
 * for conflicts, repair blocked flags, and push local changes (retrying when
 * someone else pushed first). Then report the new status. The sync and the
 * status counts run in one slot of the bd queue, so the list refreshes the
 * sync triggers cannot slip in between and delay the answer.
 *
 * @param {{ cwd?: string }} bd_options
 * @param {{ now?: () => number }} [opts]
 * @returns {Promise<{ ok: true, status: SyncStatus } | { ok: false, error: string }>}
 */
export async function runSync(bd_options, opts = {}) {
  const now = opts.now || Date.now;
  const key = bd_options.cwd || process.cwd();
  const state = stateFor(key);
  const loc = await locate(bd_options);
  if ('error' in loc) {
    // Not an embedded Dolt workspace we can count: plain queued sync.
    const res = await runBd(['sync'], { ...bd_options, timeout_ms: 180000 });
    if (res.code !== 0) {
      return { ok: false, error: pullError(res) };
    }
    state.pulled_at = now();
    return { ok: true, status: unavailable(loc.error, state, now()) };
  }
  return runExclusive(async () => {
    const res = await runCli(process.env.BD_BIN || 'bd', ['sync'], key, 180000);
    if (res.code !== 0) {
      return /** @type {const} */ ({ ok: false, error: pullError(res) });
    }
    state.pulled_at = now();
    state.fetched_at = now();
    const status = await countAheadBehind(loc, state, now);
    return /** @type {const} */ ({ ok: true, status });
  });
}

/**
 * @param {{ stdout: string, stderr: string }} res
 */
function pullError(res) {
  return (res.stderr || res.stdout || 'bd sync failed').trim();
}
