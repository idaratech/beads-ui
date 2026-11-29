/**
 * What a wave is waiting on: ready / in-progress / blocked items, and the
 * wave's integration gate (an item labelled `gate`, or titled
 * "Integrate wave …", as the orchestrator creates them).
 *
 * Blockers are `blocks` dependencies whose target is not closed. Targets are
 * looked up in `by_id` (the epic's children); unknown targets are ignored.
 */

/**
 * @typedef {{ id: string, title?: string, status?: string, labels?: unknown, dependencies?: unknown }} GateIssue
 */

/**
 * @param {GateIssue} it
 */
export function isGateItem(it) {
  const labels = Array.isArray(it.labels) ? it.labels : [];
  return (
    labels.includes('gate') || /^integrate wave\b/i.test(String(it.title || ''))
  );
}

/**
 * Open `blocks` dependencies of an issue.
 *
 * @param {GateIssue} it
 * @param {Map<string, GateIssue>} by_id
 * @returns {GateIssue[]}
 */
export function blockersOf(it, by_id) {
  const deps = Array.isArray(it.dependencies) ? it.dependencies : [];
  /** @type {GateIssue[]} */
  const out = [];
  for (const d of deps) {
    if (!d || typeof d !== 'object') continue;
    const dep = /** @type {any} */ (d);
    if (String(dep.type || dep.dependency_type || '') !== 'blocks') continue;
    const target = by_id.get(String(dep.depends_on_id || ''));
    if (target && String(target.status || '') !== 'closed') {
      out.push(target);
    }
  }
  return out;
}

/**
 * @typedef {{
 *   ready: GateIssue[],
 *   in_progress: GateIssue[],
 *   blocked: Array<{ issue: GateIssue, blockers: GateIssue[] }>,
 *   gate: { issue: GateIssue, closed: boolean, blockers: GateIssue[] } | null
 * }} WaveGate
 */

/**
 * @param {GateIssue[]} items - the items of one wave group
 * @param {Map<string, GateIssue>} by_id - every child of the epic
 * @returns {WaveGate}
 */
export function waveGate(items, by_id) {
  /** @type {WaveGate} */
  const res = { ready: [], in_progress: [], blocked: [], gate: null };
  for (const it of items) {
    const status = String(it.status || '');
    const blockers = blockersOf(it, by_id);
    if (isGateItem(it)) {
      if (!res.gate) {
        res.gate = { issue: it, closed: status === 'closed', blockers };
      }
      continue;
    }
    if (status === 'closed') continue;
    if (blockers.length > 0 || status === 'blocked') {
      res.blocked.push({ issue: it, blockers });
    } else if (status === 'in_progress') {
      res.in_progress.push(it);
    } else if (status === 'open') {
      res.ready.push(it);
    }
  }
  return res;
}
