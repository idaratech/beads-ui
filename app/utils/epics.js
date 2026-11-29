/**
 * Find the epic an issue belongs to, for the Issues "Epic" column and the
 * Board's epic groups.
 *
 * Walks `parent` links up to the top-most known ancestor. When a parent is not
 * loaded (e.g. a closed slice outside the current list), falls back to the
 * root of the hierarchical id: bd ids of children start with their parent's
 * id, so `feat-ab.11.2` belongs to `feat-ab`.
 */

/**
 * @typedef {{ id: string, title?: string, issue_type?: string, parent?: string, epic_id?: string, epic_title?: string }} EpicIssue
 */

/**
 * Root of a hierarchical bead id: `feat-ab.11.2` → `feat-ab`.
 *
 * @param {string} id
 */
export function rootIdOf(id) {
  const s = String(id || '');
  const dot = s.indexOf('.');
  return dot > 0 ? s.slice(0, dot) : s;
}

/**
 * Id of the epic an issue belongs to, or null when it has no parent.
 * With `include_self`, an epic without a parent belongs to itself.
 *
 * @param {EpicIssue} it
 * @param {Map<string, EpicIssue>} by_id
 * @param {{ include_self?: boolean }} [opts]
 * @returns {string | null}
 */
export function epicIdOf(it, by_id, opts = {}) {
  if (!it) {
    return null;
  }
  // The server resolves the epic from the whole graph when it can
  if (typeof it.epic_id === 'string' && it.epic_id) {
    return it.epic_id;
  }
  if (!it.parent) {
    return opts.include_self && it.issue_type === 'epic' ? it.id : null;
  }
  /** @type {EpicIssue} */
  let cur = it;
  /** @type {Set<string>} */
  const seen = new Set([it.id]);
  while (cur.parent) {
    const pid = String(cur.parent);
    if (seen.has(pid)) {
      break;
    }
    seen.add(pid);
    const parent = by_id.get(pid);
    if (!parent) {
      return rootIdOf(pid);
    }
    cur = parent;
  }
  return cur.id === it.id ? null : cur.id;
}

/**
 * Group issues by epic for the Board. Groups are ordered by epic id (natural
 * order); issues without an epic go into a trailing group with key `''`.
 * Item order inside a group is preserved. Returns an empty list when no issue
 * belongs to an epic, so callers can render flat.
 *
 * @template {EpicIssue} T
 * @param {T[]} items
 * @param {Map<string, EpicIssue>} by_id
 * @returns {Array<{ key: string, title: string, items: T[] }>}
 */
export function groupByEpic(items, by_id) {
  /** @type {Map<string, T[]>} */
  const groups = new Map();
  /** @type {Map<string, string>} */
  const titles = new Map();
  /** @type {T[]} */
  const none = [];
  for (const it of items) {
    const eid = epicIdOf(it, by_id, { include_self: true });
    if (!eid) {
      none.push(it);
      continue;
    }
    if (it.epic_title && !titles.has(eid)) {
      titles.set(eid, it.epic_title);
    }
    const list = groups.get(eid) || [];
    list.push(it);
    groups.set(eid, list);
  }
  if (groups.size === 0) {
    return [];
  }
  const collator = new Intl.Collator(undefined, { numeric: true });
  const out = Array.from(groups.keys())
    .sort((a, b) => collator.compare(a, b))
    .map((key) => ({
      key,
      title: titles.get(key) || epicTitleOf(key, by_id),
      items: /** @type {T[]} */ (groups.get(key))
    }));
  if (none.length > 0) {
    out.push({ key: '', title: 'No epic', items: none });
  }
  return out;
}

/**
 * Label for an epic id: its title when loaded, else the id.
 *
 * @param {string} epic_id
 * @param {Map<string, EpicIssue>} by_id
 */
export function epicTitleOf(epic_id, by_id) {
  const e = by_id.get(epic_id);
  return e && e.title ? e.title : epic_id;
}

/**
 * Reverse index of `blocks` dependencies: issue id → ids of the given issues
 * that it blocks (they list it under `dependencies` with type `blocks`).
 *
 * @param {Array<{ id: string, dependencies?: unknown }>} issues
 * @returns {Map<string, string[]>}
 */
export function buildBlocksIndex(issues) {
  /** @type {Map<string, string[]>} */
  const out = new Map();
  for (const it of issues) {
    const deps = Array.isArray(it.dependencies) ? it.dependencies : [];
    for (const d of deps) {
      const dep = /** @type {any} */ (d);
      if (!dep || String(dep.type || dep.dependency_type || '') !== 'blocks') {
        continue;
      }
      const target = String(dep.depends_on_id || '');
      if (!target) continue;
      const list = out.get(target) || [];
      list.push(String(it.id));
      out.set(target, list);
    }
  }
  return out;
}
