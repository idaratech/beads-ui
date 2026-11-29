import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { runBd, runBdJson } from './bd.js';
import {
  countLogLines,
  getSyncStatus,
  resetSyncState,
  runSync
} from './sync.js';

vi.mock('./bd.js', () => ({
  runBd: vi.fn(),
  runBdJson: vi.fn(),
  runExclusive: (/** @type {() => Promise<unknown>} */ op) => op()
}));

const HASH_A = 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
const HASH_B = 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';

/** @type {string} */
let tmp;
/** @type {string} */
let data_dir;
/** @type {string | undefined} */
let prev_bin;

/**
 * A fake `dolt` that logs its args and prints canned `log --oneline` output:
 * one local commit ahead, two remote commits behind.
 */
function writeFakeDolt() {
  const bin = path.join(tmp, 'dolt');
  fs.writeFileSync(
    bin,
    `#!/bin/sh
echo "$@" >> "${tmp}/calls.log"
case "$*" in
  "fetch origin") exit 0 ;;
  "log --oneline remotes/origin/main..main") printf '\\033[33m${HASH_A} \\033[0mbd: update x\\n' ;;
  "log --oneline main..remotes/origin/main") printf '${HASH_A} one\\n${HASH_B} two\\n' ;;
esac
`,
    { mode: 0o755 }
  );
  return bin;
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bdui-sync-'));
  data_dir = path.join(tmp, '.beads', 'embeddeddolt');
  const db = path.join(data_dir, 'orch_docs', '.dolt');
  fs.mkdirSync(db, { recursive: true });
  fs.writeFileSync(
    path.join(db, 'repo_state.json'),
    JSON.stringify({
      head: 'refs/heads/main',
      remotes: {
        origin: { name: 'origin', url: 'git+https://example.test/x.git' }
      },
      branches: { main: { head: 'refs/heads/main', remote: 'origin' } }
    })
  );
  prev_bin = process.env.DOLT_BIN;
  process.env.DOLT_BIN = writeFakeDolt();
  resetSyncState();
  /** @type {import('vitest').Mock} */ (runBdJson).mockReset();
  /** @type {import('vitest').Mock} */ (runBd).mockReset();
  /** @type {import('vitest').Mock} */ (runBdJson).mockResolvedValue({
    code: 0,
    stdoutJson: { data_dir, mode: 'embedded' }
  });
});

afterEach(() => {
  if (prev_bin === undefined) {
    delete process.env.DOLT_BIN;
  } else {
    process.env.DOLT_BIN = prev_bin;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** @returns {string[]} */
function calls() {
  try {
    return fs
      .readFileSync(path.join(tmp, 'calls.log'), 'utf8')
      .trim()
      .split('\n');
  } catch {
    return [];
  }
}

describe('server/sync', () => {
  test('countLogLines counts commit lines and ignores colour codes', () => {
    expect(
      countLogLines(`\u001b[33m${HASH_A} \u001b[0mmsg\n${HASH_B} two\n`)
    ).toBe(2);
    expect(countLogLines('')).toBe(0);
  });

  test('status counts ahead and behind, fetches once per interval', async () => {
    let t = 1_000_000;
    const now = () => t;
    const s1 = await getSyncStatus({ cwd: tmp }, { fetch: true, now });
    expect(s1).toMatchObject({
      available: true,
      branch: 'main',
      remote: 'origin',
      ahead: 1,
      behind: 2,
      fetched_at: 1_000_000
    });
    t += 30_000;
    await getSyncStatus({ cwd: tmp }, { fetch: true, now });
    expect(calls().filter((c) => c === 'fetch origin').length).toBe(1);
    await getSyncStatus({ cwd: tmp }, { fetch: true, force: true, now });
    expect(calls().filter((c) => c === 'fetch origin').length).toBe(2);
  });

  test('without the dolt CLI the status is unavailable', async () => {
    process.env.DOLT_BIN = path.join(tmp, 'no-such-dolt');
    const s = await getSyncStatus({ cwd: tmp });
    expect(s.available).toBe(false);
    expect(s.reason).toBe('dolt CLI not installed');
  });

  test('a server-mode workspace is reported as unsupported', async () => {
    /** @type {import('vitest').Mock} */ (runBdJson).mockResolvedValue({
      code: 0,
      stdoutJson: { data_dir, mode: 'server' }
    });
    const s = await getSyncStatus({ cwd: tmp });
    expect(s.available).toBe(false);
    expect(s.reason).toMatch(/server mode/);
  });

  test('sync runs bd sync and records the time, in one queue slot', async () => {
    const bd = path.join(tmp, 'bd');
    fs.writeFileSync(
      bd,
      `#!/bin/sh\necho "bd $@" >> "${tmp}/calls.log"\necho "Pull complete."\n`,
      { mode: 0o755 }
    );
    const prev = process.env.BD_BIN;
    process.env.BD_BIN = bd;
    try {
      const res = await runSync({ cwd: tmp }, { now: () => 42 });
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.status).toMatchObject({
          available: true,
          pulled_at: 42,
          ahead: 1,
          behind: 2
        });
      }
      expect(calls()[0]).toBe('bd sync');
      expect(runBd).not.toHaveBeenCalled();
    } finally {
      if (prev === undefined) delete process.env.BD_BIN;
      else process.env.BD_BIN = prev;
    }
  });

  test('a failed sync reports bd stderr', async () => {
    const bd = path.join(tmp, 'bd');
    fs.writeFileSync(
      bd,
      '#!/bin/sh\necho "merge conflict on feat-ab.9" >&2\nexit 1\n',
      { mode: 0o755 }
    );
    const prev = process.env.BD_BIN;
    process.env.BD_BIN = bd;
    try {
      const res = await runSync({ cwd: tmp });
      expect(res).toEqual({
        ok: false,
        error: 'merge conflict on feat-ab.9'
      });
    } finally {
      if (prev === undefined) delete process.env.BD_BIN;
      else process.env.BD_BIN = prev;
    }
  });

  test('the database location is looked up once per workspace', async () => {
    await getSyncStatus({ cwd: tmp });
    await getSyncStatus({ cwd: tmp });
    expect(runBdJson).toHaveBeenCalledTimes(1);
  });
});
