/**
 * Label filter helpers shared by the store and the list view.
 */

/**
 * Normalize a persisted or patched label selection to a de-duplicated list
 * of non-empty strings. Anything that is not a list of strings degrades to
 * "no label filter".
 *
 * @param {unknown} value
 * @returns {string[]}
 */
export function normalizeLabelFilters(value) {
  if (!Array.isArray(value)) {
    return [];
  }
  /** @type {string[]} */
  const out = [];
  for (const it of value) {
    if (typeof it !== 'string') {
      continue;
    }
    const v = it.trim();
    if (v.length > 0 && !out.includes(v)) {
      out.push(v);
    }
  }
  return out;
}

/**
 * Order-insensitive equality of two label selections.
 *
 * @param {string[]} a
 * @param {string[]} b
 * @returns {boolean}
 */
export function sameLabelFilters(a, b) {
  if (a.length !== b.length) {
    return false;
  }
  const sa = [...a].sort();
  const sb = [...b].sort();
  return sa.every((v, i) => v === sb[i]);
}

/**
 * Collect the distinct labels used by a list of issues, sorted for display.
 *
 * @param {Array<{ labels?: unknown }>} issues
 * @returns {string[]}
 */
export function collectLabels(issues) {
  /** @type {Set<string>} */
  const set = new Set();
  for (const it of issues) {
    if (Array.isArray(it.labels)) {
      for (const l of it.labels) {
        if (typeof l === 'string' && l.length > 0) {
          set.add(l);
        }
      }
    }
  }
  return Array.from(set).sort((x, y) => x.localeCompare(y));
}

/** Labels that name a wave look like `wave-1`. */
export const WAVE_PREFIX = 'wave-';

/**
 * Is this label a wave label?
 *
 * @param {unknown} label
 * @returns {label is string}
 */
export function isWaveLabel(label) {
  return typeof label === 'string' && label.startsWith(WAVE_PREFIX);
}

/**
 * Short display text for a wave label: `wave-1` → `W1`.
 *
 * @param {string} label
 * @returns {string}
 */
export function waveText(label) {
  return `W${label.slice(WAVE_PREFIX.length)}`;
}

/**
 * The wave labels of an issue, in label order.
 *
 * @param {{ labels?: unknown }} issue
 * @returns {string[]}
 */
export function waveLabels(issue) {
  return Array.isArray(issue.labels) ? issue.labels.filter(isWaveLabel) : [];
}

/**
 * Distinct wave labels of a list, sorted by wave number.
 *
 * @param {Array<{ labels?: unknown }>} issues
 * @returns {string[]}
 */
export function collectWaves(issues) {
  return collectLabels(issues)
    .filter(isWaveLabel)
    .sort((a, b) => {
      const na = Number(a.slice(WAVE_PREFIX.length));
      const nb = Number(b.slice(WAVE_PREFIX.length));
      if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
      return a.localeCompare(b);
    });
}

/**
 * @template {{ labels?: unknown, status?: unknown }} T
 * @typedef {{ key: string, text: string, items: T[], closed: number, total: number }} WaveGroup
 */

/**
 * Group issues by wave for the epics view. An issue joins its lowest wave
 * (by number) when it carries several; issues without a wave label go into a
 * trailing group whose key is `''`. Item order inside a group is preserved.
 * Returns an empty list when no issue has a wave label, so callers can fall
 * back to a flat list.
 *
 * @template {{ labels?: unknown, status?: unknown }} T
 * @param {T[]} issues
 * @returns {WaveGroup<T>[]}
 */
export function groupByWave(issues) {
  const waves = collectWaves(issues);
  if (waves.length === 0) {
    return [];
  }
  /** @type {Map<string, WaveGroup<T>>} */
  const by_key = new Map();
  for (const w of waves) {
    by_key.set(w, {
      key: w,
      text: waveText(w),
      items: [],
      closed: 0,
      total: 0
    });
  }
  /** @type {WaveGroup<T>} */
  const none = { key: '', text: 'No wave', items: [], closed: 0, total: 0 };
  for (const it of issues) {
    const own = waveLabels(it);
    const key = waves.find((w) => own.includes(w));
    const group = key ? /** @type {WaveGroup<T>} */ (by_key.get(key)) : none;
    group.items.push(it);
    group.total++;
    if (String(it.status || '') === 'closed') {
      group.closed++;
    }
  }
  const out = Array.from(by_key.values());
  if (none.items.length > 0) {
    out.push(none);
  }
  return out;
}
