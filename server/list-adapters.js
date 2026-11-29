import { runBdJson } from './bd.js';
import { debug } from './logging.js';

const log = debug('list-adapters');

/**
 * Build concrete `bd` CLI args for a subscription type + params.
 * Always includes `--json` for parseable output.
 *
 * @param {{ type: string, params?: Record<string, string | number | boolean> }} spec
 * @returns {string[]}
 */
export function mapSubscriptionToBdArgs(spec) {
  const t = String(spec.type);
  switch (t) {
    case 'all-issues': {
      // `--limit 0` = unlimited. Without it, `bd list` caps at its default 50.
      return ['list', '--json', '--tree=false', '--limit', '0'];
    }
    case 'epics': {
      return ['epic', 'status', '--json'];
    }
    case 'blocked-issues': {
      return ['blocked', '--json'];
    }
    case 'status-blocked-issues': {
      // `bd blocked` reports only dependency-blocked issues (whose own status
      // is `open`), so issues whose stored status is `blocked` need their own
      // query. The Board's Blocked lane is the union of both.
      // `--limit 0` = unlimited. Without it, `bd list` caps at its default 50.
      return [
        'list',
        '--json',
        '--tree=false',
        '--status',
        'blocked',
        '--limit',
        '0'
      ];
    }
    case 'ready-issues': {
      return ['ready', '--limit', '1000', '--json'];
    }
    case 'in-progress-issues': {
      // `--limit 0` = unlimited. Without it, `bd list` caps at its default 50.
      return [
        'list',
        '--json',
        '--tree=false',
        '--status',
        'in_progress',
        '--limit',
        '0'
      ];
    }
    case 'closed-issues': {
      return [
        'list',
        '--json',
        '--tree=false',
        '--status',
        'closed',
        '--limit',
        '1000'
      ];
    }
    case 'issue-detail': {
      const p = spec.params || {};
      const id = String(p.id || '').trim();
      if (id.length === 0) {
        throw badRequest('Missing param: params.id');
      }
      return ['show', id, '--json', '--include-dependents'];
    }
    default: {
      throw badRequest(`Unknown subscription type: ${t}`);
    }
  }
}

/**
 * Normalize bd list output to minimal Issue shape used by the registry.
 * - Ensures `id` is a string.
 * - Coerces timestamps to numbers.
 * - `closed_at` defaults to null when missing or invalid.
 *
 * @param {unknown} value
 * @returns {Array<{ id: string, created_at: number, updated_at: number, closed_at: number | null } & Record<string, unknown>>}
 */
export function normalizeIssueList(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  /** @type {Array<{ id: string, created_at: number, updated_at: number, closed_at: number | null } & Record<string, unknown>>} */
  const out = [];
  for (const it of value) {
    const id = String(it.id ?? '');
    if (id.length === 0) {
      continue;
    }
    const created_at = parseTimestamp(/** @type {any} */ (it).created_at);
    const updated_at = parseTimestamp(it.updated_at);
    const closed_raw = it.closed_at;
    /** @type {number | null} */
    let closed_at = null;
    if (closed_raw !== undefined && closed_raw !== null) {
      const n = parseTimestamp(closed_raw);
      closed_at = Number.isFinite(n) ? n : null;
    }
    out.push({
      ...it,
      id,
      created_at: Number.isFinite(created_at) ? created_at : 0,
      updated_at: Number.isFinite(updated_at) ? updated_at : 0,
      closed_at
    });
  }
  return out;
}

/**
 * @typedef {Object} FetchListResultSuccess
 * @property {true} ok
 * @property {Array<{ id: string, updated_at: number, closed_at: number | null } & Record<string, unknown>>} items
 */

/**
 * @typedef {Object} FetchListResultFailure
 * @property {false} ok
 * @property {{ code: string, message: string, details?: Record<string, unknown> }} error
 */

/**
 * Execute the mapped `bd` command for a subscription spec and return normalized items.
 * Errors do not throw; they are surfaced as a structured object.
 *
 * @param {{ type: string, params?: Record<string, string | number | boolean> }} spec
 * @param {{ cwd?: string, priority?: 'interactive' | 'background' }} [options] - Optional bd command settings
 * @returns {Promise<FetchListResultSuccess | FetchListResultFailure>}
 */
export async function fetchListForSubscription(spec, options = {}) {
  /** @type {string[]} */
  let args;
  try {
    args = mapSubscriptionToBdArgs(spec);
  } catch (err) {
    // Surface bad requests (e.g., missing params)
    log('mapSubscriptionToBdArgs failed for %o: %o', spec, err);
    const e = toErrorObject(err);
    return { ok: false, error: e };
  }

  try {
    const res = await runBdJson(args, {
      cwd: options.cwd,
      priority: options.priority
    });
    if (!res || res.code !== 0 || !('stdoutJson' in res)) {
      log(
        'bd failed for %o (args=%o) code=%s stderr=%s',
        spec,
        args,
        res?.code,
        res?.stderr || ''
      );
      return {
        ok: false,
        error: {
          code: 'bd_error',
          message: String(res?.stderr || 'bd failed'),
          details: { exit_code: res?.code ?? -1 }
        }
      };
    }
    // bd show may return a single object; normalize to an array first
    let raw = Array.isArray(res.stdoutJson)
      ? res.stdoutJson
      : res.stdoutJson && typeof res.stdoutJson === 'object'
        ? [res.stdoutJson]
        : [];

    // Special-case mapping for `epics`: current bd output nests the epic under
    // an `epic` key and exposes counters at the top level. Flatten so that
    // each entry has a top-level `id` and core fields expected by the registry.
    if (String(spec.type) === 'epics') {
      raw = raw.map((it) => {
        if (it && typeof it === 'object' && 'epic' in it) {
          const e = /** @type {any} */ (it).epic || {};
          /** @type {Record<string, unknown>} */
          const flat = {
            // Required minimal fields for registry + client rendering
            id: String(e.id ?? ''),
            title: e.title,
            status: e.status,
            issue_type: e.issue_type || 'epic',
            created_at: e.created_at,
            updated_at: e.updated_at,
            closed_at: e.closed_at ?? null,
            deleted_at: e.deleted_at ?? null,
            // Preserve useful counters from bd output
            total_children: /** @type {any} */ (it).total_children,
            closed_children: /** @type {any} */ (it).closed_children,
            eligible_for_close: /** @type {any} */ (it).eligible_for_close
          };
          return flat;
        }
        return it;
      });
      raw = raw.filter((it) => {
        if (!it || typeof it !== 'object') {
          return false;
        }
        const status =
          typeof (/** @type {any} */ (it).status) === 'string'
            ? /** @type {any} */ (it).status
            : '';
        if (status === 'tombstone') {
          return false;
        }
        const deleted_at = /** @type {any} */ (it).deleted_at;
        if (deleted_at !== undefined && deleted_at !== null) {
          return false;
        }
        return true;
      });
    }

    const items = normalizeIssueList(raw);
    if (String(spec.type) === 'issue-detail') {
      await attachDependentDetails(items, options);
    } else if (String(spec.type) !== 'epics') {
      await attachEpicInfo(items, options);
    }
    return { ok: true, items };
  } catch (err) {
    log('bd invocation failed for %o (args=%o): %o', spec, args, err);
    return {
      ok: false,
      error: {
        code: 'bd_error',
        message:
          (err && /** @type {any} */ (err).message) || 'bd invocation failed'
      }
    };
  }
}

/** Fields copied from `bd list` rows onto dependents when bd show omits them. */
const ENRICH_FIELDS = [
  // bd 1.3.4's `show --include-dependents` omits these
  'assignee',
  'dependency_count',
  'dependent_count',
  'labels',
  'dependencies',
  'started_at',
  'updated_at',
  'closed_at',
  'lease_expires_at',
  'heartbeat_at'
];

/** Fields kept for a child's own children (a slice's tasks). */
const CHILD_FIELDS = [
  'id',
  'title',
  'status',
  'priority',
  'issue_type',
  ...ENRICH_FIELDS
];

/** How long one `bd list --all` result may be reused across epic details. */
const GRAPH_ROWS_TTL_MS = 5000;

/** @type {{ cwd: string, at: number, rows: Promise<any[] | null> } | null} */
let GRAPH_ROWS = null;

/**
 * Forget the shared `bd list --all` result. Called whenever a refresh batch
 * starts (and so after every mutation), so a batch never sees older data.
 */
export function invalidateGraphRows() {
  GRAPH_ROWS = null;
}

/**
 * Every issue (`bd list --all`), shared by the epic details refreshed in one
 * batch instead of one bd call per expanded epic.
 *
 * @param {{ cwd?: string, priority?: 'interactive' | 'background' }} options
 * @returns {Promise<any[] | null>}
 */
function fetchGraphRows(options) {
  const cwd = options.cwd || process.cwd();
  const now = Date.now();
  if (
    GRAPH_ROWS &&
    GRAPH_ROWS.cwd === cwd &&
    now - GRAPH_ROWS.at < GRAPH_ROWS_TTL_MS
  ) {
    return GRAPH_ROWS.rows;
  }
  const rows = runBdJson(
    ['list', '--json', '--tree=false', '--limit', '0', '--all'],
    { cwd: options.cwd, priority: options.priority }
  ).then((res) => {
    if (!res || res.code !== 0 || !Array.isArray(res.stdoutJson)) {
      if (GRAPH_ROWS && GRAPH_ROWS.rows === rows) {
        GRAPH_ROWS = null;
      }
      return null;
    }
    return res.stdoutJson.filter((r) => r && typeof r === 'object');
  });
  GRAPH_ROWS = { cwd, at: now, rows };
  return rows;
}

/**
 * Give every list item the epic it belongs to (`epic_id`, `epic_title`),
 * worked out from the whole graph: walk `parent` links up to the top-most
 * ancestor. The list itself may not contain the epic (a status filter, or a
 * closed epic), so the client could only guess from what it has loaded.
 * Epics and issues without a parent get nothing. Best effort: on a failure
 * the items are returned unchanged.
 *
 * @param {Array<Record<string, unknown>>} items
 * @param {{ cwd?: string, priority?: 'interactive' | 'background' }} options
 */
async function attachEpicInfo(items, options) {
  if (!items.some((it) => typeof it.parent === 'string' && it.parent)) {
    return;
  }
  try {
    const rows = await fetchGraphRows(options);
    if (!rows) {
      return;
    }
    /** @type {Map<string, any>} */
    const by_id = new Map(rows.map((r) => [String(r.id), r]));
    for (const it of items) {
      let cur = /** @type {any} */ (it);
      /** @type {Set<string>} */
      const seen = new Set([String(cur.id)]);
      while (typeof cur.parent === 'string' && cur.parent) {
        const parent = by_id.get(cur.parent);
        if (!parent || seen.has(String(parent.id))) {
          break;
        }
        seen.add(String(parent.id));
        cur = parent;
      }
      if (cur !== it) {
        it.epic_id = String(cur.id);
        it.epic_title = String(cur.title || cur.id);
      }
    }
  } catch (err) {
    log('epic enrichment failed: %o', err);
  }
}

/**
 * `bd show --include-dependents` lists an epic's children without their
 * labels, dependencies, claim times or their own children. Fetch the graph
 * once with `bd list --all` and fill these in on every parent-child
 * dependent, and give each one a `children` array (a slice's tasks), so the
 * epics view can group by wave, expand slices into tasks and work out what a
 * wave waits on. Best effort: a failure leaves the dependents as they were.
 *
 * @param {Array<Record<string, unknown>>} items
 * @param {{ cwd?: string, priority?: 'interactive' | 'background' }} options
 */
async function attachDependentDetails(items, options) {
  /** @type {any[] | null} */
  let rows = null;
  for (const item of items) {
    const dependents = Array.isArray(item.dependents) ? item.dependents : [];
    const children = dependents.filter(
      (d) =>
        d &&
        typeof d === 'object' &&
        String(/** @type {any} */ (d).dependency_type || '') === 'parent-child'
    );
    if (children.length === 0) {
      continue;
    }
    try {
      if (rows === null) {
        rows = await fetchGraphRows(options);
        if (rows === null) {
          return;
        }
      }
      /** @type {Map<string, any>} */
      const by_id = new Map();
      /** @type {Map<string, any[]>} */
      const by_parent = new Map();
      for (const row of /** @type {any[]} */ (rows)) {
        by_id.set(String(row.id), row);
        if (typeof row.parent === 'string' && row.parent) {
          const list = by_parent.get(row.parent) || [];
          list.push(row);
          by_parent.set(row.parent, list);
        }
      }
      for (const child of children) {
        const c = /** @type {any} */ (child);
        const row = by_id.get(String(c.id));
        if (row) {
          for (const f of ENRICH_FIELDS) {
            if (c[f] === undefined && row[f] !== undefined) {
              c[f] = row[f];
            }
          }
        }
        const grand = by_parent.get(String(c.id)) || [];
        c.children = grand.map((g) => {
          /** @type {Record<string, unknown>} */
          const lite = {};
          for (const f of CHILD_FIELDS) {
            if (g[f] !== undefined) {
              lite[f] = g[f];
            }
          }
          return lite;
        });
      }
    } catch (err) {
      log('dependent enrichment failed for %s: %o', item.id, err);
    }
  }
}

/**
 * Create a `bad_request` error object.
 *
 * @param {string} message
 */
function badRequest(message) {
  const e = new Error(message);
  // @ts-expect-error add code
  e.code = 'bad_request';
  return e;
}

/**
 * Normalize arbitrary thrown values to a structured error object.
 *
 * @param {unknown} err
 * @returns {FetchListResultFailure['error']}
 */
function toErrorObject(err) {
  if (err && typeof err === 'object') {
    const any = /** @type {{ code?: unknown, message?: unknown }} */ (err);
    const code = typeof any.code === 'string' ? any.code : 'bad_request';
    const message =
      typeof any.message === 'string' ? any.message : 'Request error';
    return { code, message };
  }
  return { code: 'bad_request', message: 'Request error' };
}

/**
 * Parse a bd timestamp string to epoch ms using Date.parse.
 * Falls back to numeric coercion when parsing fails.
 *
 * @param {unknown} v
 * @returns {number}
 */
function parseTimestamp(v) {
  if (typeof v === 'string') {
    const ms = Date.parse(v);
    if (Number.isFinite(ms)) {
      return ms;
    }
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  if (typeof v === 'number') {
    return Number.isFinite(v) ? v : 0;
  }
  return 0;
}
