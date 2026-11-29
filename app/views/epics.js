import { html, render } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { createListSelectors } from '../data/list-selectors.js';
import { cmpBeadId } from '../data/sort.js';
import { buildBlocksIndex } from '../utils/epics.js';
import { createIssueIdRenderer } from '../utils/issue-id-renderer.js';
import { groupByWave } from '../utils/labels.js';
import { waveGate } from '../utils/wave-gates.js';
import { createIssueRowRenderer } from './issue-row.js';
import { waveHeaderRow } from './wave-groups.js';

/**
 * Cells per child row (the shared row renderer adds a Deps cell after
 * Priority), so wave group rows span the full table width.
 */
const CHILD_COLUMNS = 8;

/**
 * @typedef {{ id: string, title?: string, status?: string, priority?: number, issue_type?: string, assignee?: string, created_at?: number, updated_at?: number }} IssueLite
 */

/**
 * Epics view (push-only):
 * - Derives epic groups from the local issues store (no RPC reads).
 * - Subscribes to `tab:epics` for top-level membership.
 * - On expand, subscribes to `detail:{id}` (issue-detail) for the epic.
 * - Renders children from the epic detail's `dependents` list.
 * - Provides inline edits via mutations; UI re-renders on push.
 *
 * @param {HTMLElement} mount_element
 * @param {{ updateIssue: (input: any) => Promise<any> }} data
 * @param {(id: string) => void} goto_issue - Navigate to issue detail.
 * @param {{ subscribeList: (client_id: string, spec: { type: string, params?: Record<string, string|number|boolean> }) => Promise<() => Promise<void>>, selectors: { getIds: (client_id: string) => string[], count?: (client_id: string) => number } }} [subscriptions]
 * @param {{ snapshotFor?: (client_id: string) => any[], subscribe?: (fn: (client_id?: string) => void) => () => void }} [issue_stores]
 */
export function createEpicsView(
  mount_element,
  data,
  goto_issue,
  subscriptions = undefined,
  issue_stores = undefined
) {
  /** @type {any[]} */
  let groups = [];
  /** @type {Set<string>} */
  const expanded = new Set();
  /** @type {Set<string>} */
  const loading = new Set();
  /** @type {Map<string, () => Promise<void>>} */
  const epic_unsubs = new Map();
  /**
   * Wave groups the user opened or closed, keyed `{epic_id}|{wave_key}`.
   * Groups not in the map use the default: closed when every item is closed.
   *
   * @type {Map<string, boolean>}
   */
  const wave_open = new Map();
  /**
   * Children (slices) whose own children (tasks) are shown.
   *
   * @type {Set<string>}
   */
  const task_open = new Set();
  /** Whether the first epic has been auto-expanded already (only once). */
  let auto_expanded = false;
  /**
   * Children of the expanded epics (and their tasks) by id, and the reverse
   * `blocks` index, rebuilt on each render for the Dependencies column.
   *
   * @type {Map<string, any>}
   */
  let dep_index = new Map();
  /** @type {Map<string, string[]>} */
  let blocks_index = new Map();
  // Centralized selection helpers
  const selectors = issue_stores ? createListSelectors(issue_stores) : null;

  /**
   * @param {string | undefined} client_id
   */
  function shouldRefreshForClient(client_id) {
    if (!client_id || client_id === 'tab:epics') {
      return true;
    }
    if (!client_id.startsWith('detail:')) {
      return false;
    }
    return expanded.has(client_id.slice('detail:'.length));
  }

  // Live re-render on pushes: recompute groups when stores change
  if (selectors) {
    selectors.subscribe((client_id) => {
      if (!shouldRefreshForClient(client_id)) {
        return;
      }
      const had_none = groups.length === 0;
      groups = buildGroupsFromSnapshot();
      doRender();
      // Auto-expand the first epic once, when the list first fills
      if (had_none && groups.length > 0) {
        void autoExpandOnce();
      }
    });
  }

  // Shared row renderer used for children rows
  const renderRow = createIssueRowRenderer({
    navigate: (id) => goto_issue(id),
    onUpdate: updateInline,
    requestRender: doRender,
    getSelectedId: () => null,
    row_class: 'epic-row',
    show_wave: true,
    depLookup: {
      statusOf: (id) => dep_index.get(id)?.status,
      dependentsOf: (id) => blocks_index.get(id) || []
    },
    children: {
      isOpen: (id) => task_open.has(id),
      toggle: (id) => {
        if (task_open.has(id)) {
          task_open.delete(id);
        } else {
          task_open.add(id);
        }
        doRender();
      }
    }
  });

  // Tasks under an expanded slice: same row, indented, no further nesting
  const renderTaskRow = createIssueRowRenderer({
    navigate: (id) => goto_issue(id),
    onUpdate: updateInline,
    requestRender: doRender,
    getSelectedId: () => null,
    row_class: 'epic-row task-row',
    show_wave: true,
    depLookup: {
      statusOf: (id) => dep_index.get(id)?.status,
      dependentsOf: (id) => blocks_index.get(id) || []
    }
  });

  /**
   * Rows for a list of children, each followed by its tasks when expanded.
   *
   * @param {any[]} items
   */
  function rowsWithTasks(items) {
    /** @type {Array<{ key: string, issue: any, task: boolean }>} */
    const rows = [];
    for (const it of items) {
      rows.push({ key: String(it.id), issue: it, task: false });
      const kids = Array.isArray(it.children) ? it.children : [];
      if (task_open.has(String(it.id))) {
        // bd returns children newest first; show them in bead id order
        for (const k of kids.slice().sort(cmpBeadId)) {
          rows.push({ key: `${it.id}>${k.id}`, issue: k, task: true });
        }
      }
    }
    return repeat(
      rows,
      (r) => r.key,
      (r) => (r.task ? renderTaskRow(r.issue) : renderRow(r.issue))
    );
  }

  /**
   * Summary for a wave header: ready / in progress / blocked counts and the
   * integration gate. Tooltips name the issues.
   *
   * @param {import('../utils/labels.js').WaveGroup<any>} w
   * @param {Map<string, any>} by_id
   */
  function gateDetail(w, by_id) {
    const g = waveGate(w.items, by_id);
    /** @type {import('lit-html').TemplateResult[]} */
    const parts = [];
    /** @param {any[]} list */
    const ids = (list) => list.map((i) => i.id).join(', ');
    if (g.in_progress.length > 0) {
      parts.push(
        html`<span
          class="gate-part gate-part--progress"
          title=${ids(g.in_progress)}
          >${g.in_progress.length} in progress</span
        >`
      );
    }
    if (g.ready.length > 0) {
      parts.push(
        html`<span class="gate-part gate-part--ready" title=${ids(g.ready)}
          >${g.ready.length} ready</span
        >`
      );
    }
    if (g.blocked.length > 0) {
      const tip = g.blocked
        .map(
          (b) =>
            `${b.issue.id} waits on ${b.blockers.length ? ids(b.blockers) : '(status blocked)'}`
        )
        .join('\n');
      parts.push(
        html`<span class="gate-part gate-part--blocked" title=${tip}
          >${g.blocked.length} blocked</span
        >`
      );
    }
    if (g.gate) {
      const gid = g.gate.issue.id;
      if (g.gate.closed) {
        parts.push(
          html`<span class="gate-part gate-part--done" title=${gid}
            >integrated ✓</span
          >`
        );
      } else if (g.gate.blockers.length > 0) {
        parts.push(
          html`<span
            class="gate-part gate-part--gate"
            title="${gid} waits on ${ids(g.gate.blockers)}"
            >gate waits on ${ids(g.gate.blockers)}</span
          >`
        );
      } else {
        parts.push(
          html`<span class="gate-part gate-part--ready" title=${gid}
            >ready to integrate</span
          >`
        );
      }
    }
    if (parts.length === 0) {
      return '';
    }
    return html`${parts.map((p, i) =>
      i ? html`<span class="muted"> · </span>${p}` : p
    )}`;
  }

  function doRender() {
    render(template(), mount_element);
  }

  function template() {
    dep_index = new Map();
    blocks_index = new Map();
    if (!groups.length) {
      return html`<div class="panel__header muted">No epics found.</div>`;
    }
    return html`${repeat(
      groups,
      (group) => String(group.epic?.id || ''),
      groupTemplate
    )}`;
  }

  /**
   * @param {any} g
   */
  function groupTemplate(g) {
    const epic = g.epic || {};
    const id = String(epic.id || '');
    const is_open = expanded.has(id);
    // Compose children via selectors
    const list = selectors ? selectors.selectEpicChildren(id) : [];
    const is_loading = loading.has(id);
    return html`
      <div class="epic-group" data-epic-id=${id}>
        <div
          class="epic-header"
          @click=${() => toggle(id)}
          role="button"
          tabindex="0"
          aria-expanded=${is_open}
        >
          ${createIssueIdRenderer(id, { class_name: 'mono' })}
          <span class="text-truncate" style="margin-left:8px"
            >${epic.title || '(no title)'}</span
          >
          <span
            class="epic-progress"
            style="margin-left:auto; display:flex; align-items:center; gap:8px;"
          >
            <progress
              value=${Number(g.closed_children || 0)}
              max=${Math.max(1, Number(g.total_children || 0))}
            ></progress>
            <span class="muted mono"
              >${g.closed_children}/${g.total_children}</span
            >
          </span>
        </div>
        ${is_open
          ? html`<div class="epic-children">
              ${is_loading
                ? html`<div class="muted">Loading…</div>`
                : list.length === 0
                  ? html`<div class="muted">No issues found</div>`
                  : html`<table class="table">
                      <colgroup>
                        <col style="width: 190px" />
                        <col style="width: 120px" />
                        <col />
                        <col style="width: 70px" />
                        <col style="width: 120px" />
                        <col style="width: 160px" />
                        <col style="width: 130px" />
                        <col style="width: 170px" />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>ID</th>
                          <th>Type</th>
                          <th>Title</th>
                          <th>Wave</th>
                          <th>Status</th>
                          <th>Assignee</th>
                          <th>Priority</th>
                          <th>Dependencies</th>
                        </tr>
                      </thead>
                      ${childrenBody(id, list)}
                    </table>`}
            </div>`
          : null}
      </div>
    `;
  }

  /**
   * Children rows: one tbody per wave when any child has a wave label,
   * otherwise a single flat tbody.
   *
   * @param {string} epic_id
   * @param {any[]} list
   */
  function childrenBody(epic_id, list) {
    /** @type {any[]} */
    const all = [];
    for (const it of list) {
      all.push(it);
      for (const k of Array.isArray(it.children) ? it.children : []) {
        all.push(k);
      }
    }
    for (const it of all) {
      dep_index.set(String(it.id), it);
    }
    for (const [target, ids] of buildBlocksIndex(all)) {
      blocks_index.set(target, [...(blocks_index.get(target) || []), ...ids]);
    }
    const waves = groupByWave(list);
    if (waves.length === 0) {
      return html`<tbody>
        ${rowsWithTasks(list)}
      </tbody>`;
    }
    /** @type {Map<string, any>} */
    const by_id = new Map(list.map((it) => [String(it.id), it]));
    return html`${repeat(
      waves,
      (w) => w.key,
      (w) => waveGroupBody(epic_id, w, by_id)
    )}`;
  }

  /**
   * @param {string} epic_id
   * @param {import('../utils/labels.js').WaveGroup<any>} w
   * @param {Map<string, any>} by_id
   */
  function waveGroupBody(epic_id, w, by_id) {
    const state_key = `${epic_id}|${w.key}`;
    const stored = wave_open.get(state_key);
    const is_open = stored === undefined ? w.closed < w.total : stored;
    const toggleWave = () => {
      wave_open.set(state_key, !is_open);
      doRender();
    };
    return html`<tbody class="wave-group" data-wave=${w.key || 'none'}>
      ${waveHeaderRow(w, {
        is_open,
        columns: CHILD_COLUMNS,
        onToggle: toggleWave,
        detail: gateDetail(w, by_id)
      })}
      ${is_open ? rowsWithTasks(w.items) : null}
    </tbody>`;
  }

  /**
   * @param {string} id
   * @param {{ [k: string]: any }} patch
   */
  async function updateInline(id, patch) {
    try {
      await data.updateIssue({ id, ...patch });
      // Re-render; view will update on subsequent push
      doRender();
    } catch {
      // swallow; UI remains
    }
  }

  /**
   * @param {string} epic_id
   */
  async function toggle(epic_id) {
    if (!expanded.has(epic_id)) {
      expanded.add(epic_id);
      loading.add(epic_id);
      doRender();
      // Subscribe to epic detail; children are rendered from `dependents`
      if (subscriptions && typeof subscriptions.subscribeList === 'function') {
        try {
          // Register store first to avoid dropping the initial snapshot
          try {
            if (issue_stores && /** @type {any} */ (issue_stores).register) {
              /** @type {any} */ (issue_stores).register(`detail:${epic_id}`, {
                type: 'issue-detail',
                params: { id: epic_id }
              });
            }
          } catch {
            // ignore
          }
          const u = await subscriptions.subscribeList(`detail:${epic_id}`, {
            type: 'issue-detail',
            params: { id: epic_id }
          });
          epic_unsubs.set(epic_id, u);
        } catch {
          // ignore subscription failures
        }
      }
      // Mark as not loading after subscribe attempt; membership will stream in
      loading.delete(epic_id);
    } else {
      expanded.delete(epic_id);
      // Unsubscribe when collapsing
      if (epic_unsubs.has(epic_id)) {
        try {
          const u = epic_unsubs.get(epic_id);
          if (u) {
            await u();
          }
        } catch {
          // ignore
        }
        epic_unsubs.delete(epic_id);
        try {
          if (issue_stores && /** @type {any} */ (issue_stores).unregister) {
            /** @type {any} */ (issue_stores).unregister(`detail:${epic_id}`);
          }
        } catch {
          // ignore
        }
      }
    }
    doRender();
  }

  /**
   * Expand the first epic the first time epics are shown, and never again,
   * so returning to the view keeps what the user opened or closed.
   */
  async function autoExpandOnce() {
    if (auto_expanded || groups.length === 0) {
      return;
    }
    auto_expanded = true;
    try {
      const first_id = String(groups[0].epic?.id || '');
      if (first_id && !expanded.has(first_id)) {
        // This will render and load children lazily
        await toggle(first_id);
      }
    } catch {
      // ignore auto-expand failures
    }
  }

  /** Build groups from the current `tab:epics` snapshot. */
  function buildGroupsFromSnapshot() {
    /** @type {IssueLite[]} */
    const epic_entities =
      issue_stores && issue_stores.snapshotFor
        ? /** @type {IssueLite[]} */ (
            issue_stores.snapshotFor('tab:epics') || []
          )
        : [];
    const next_groups = [];
    for (const epic of epic_entities) {
      const dependents = Array.isArray(/** @type {any} */ (epic).dependents)
        ? /** @type {any[]} */ (/** @type {any} */ (epic).dependents)
        : [];
      // Prefer explicit counters when provided by server; otherwise derive
      const has_total = Number.isFinite(
        /** @type {any} */ (epic).total_children
      );
      const has_closed = Number.isFinite(
        /** @type {any} */ (epic).closed_children
      );
      const total = has_total
        ? Number(/** @type {any} */ (epic).total_children) || 0
        : dependents.length;
      let closed = has_closed
        ? Number(/** @type {any} */ (epic).closed_children) || 0
        : 0;
      if (!has_closed) {
        for (const d of dependents) {
          if (String(d.status || '') === 'closed') {
            closed++;
          }
        }
      }
      next_groups.push({
        epic,
        total_children: total,
        closed_children: closed
      });
    }
    return next_groups;
  }

  return {
    async load() {
      groups = buildGroupsFromSnapshot();
      doRender();
      // load() runs again whenever the route comes back to Epics (e.g. after
      // closing an issue's details): keep the user's expand/collapse choices
      // and only expand the first epic on the very first load.
      await autoExpandOnce();
    }
  };
}
