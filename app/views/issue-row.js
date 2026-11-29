/**
 * @import { SettableStatus } from '../protocol.js'
 */
import { html } from 'lit-html';
import { createIssueIdRenderer } from '../utils/issue-id-renderer.js';
import { waveLabels, waveText } from '../utils/labels.js';
import { ISSUE_TYPES, typeLabel } from '../utils/issue-type.js';
import { emojiForPriority } from '../utils/priority-badge.js';
import { priority_levels } from '../utils/priority.js';
import {
  isSettableStatus,
  statusLabel,
  statusOptions
} from '../utils/status.js';

/**
 * @typedef {{ id: string, title?: string, status?: string, priority?: number, issue_type?: string, assignee?: string, labels?: string[], dependency_count?: number, dependent_count?: number, started_at?: string, updated_at?: string, heartbeat_at?: string, lease_expires_at?: string, children?: Array<{ id: string, status?: string }> }} IssueRowData
 */

/**
 * Create a reusable issue row renderer used by list and epics views.
 * Handles inline editing for title/assignee and selects for status/priority.
 *
 * @param {{
 *   navigate: (id: string) => void,
 *   onUpdate: (id: string, patch: { title?: string, assignee?: string, status?: SettableStatus, priority?: number, issue_type?: string }) => Promise<void>,
 *   requestRender: () => void,
 *   getSelectedId?: () => string | null,
 *   row_class?: string,
 *   show_wave?: boolean,
 *   onWaveClick?: (label: string) => void,
 *   children?: { isOpen: (id: string) => boolean, toggle: (id: string) => void },
 *   epicOf?: (it: IssueRowData) => { id: string, title: string } | null,
 *   depLookup?: { statusOf: (id: string) => string | undefined, dependentsOf: (id: string) => string[] }
 * }} options
 * @returns {(it: IssueRowData) => import('lit-html').TemplateResult<1>}
 */
export function createIssueRowRenderer(options) {
  const navigate = options.navigate;
  const on_update = options.onUpdate;
  const request_render = options.requestRender;
  const get_selected_id = options.getSelectedId || (() => null);
  const row_class = options.row_class || 'issue-row';
  const show_wave = options.show_wave === true;
  const on_wave_click = options.onWaveClick;
  const children_opts = options.children;
  const epic_of = options.epicOf;
  const dep_lookup = options.depLookup;

  /**
   * Dependencies cell in words: "Blocked by N" (issues this one waits on via
   * `blocks` links) and "Blocks M" (issues waiting on this one). Parent/child
   * links are not counted, as in bd's counts. "Blocked by" is red only while
   * a blocker is still open; tooltips list the ids and their status.
   *
   * @param {IssueRowData} it
   */
  function depsCell(it) {
    const deps = Array.isArray(/** @type {any} */ (it).dependencies)
      ? /** @type {any[]} */ (/** @type {any} */ (it).dependencies)
      : null;
    const blockers = deps
      ? deps
          .filter((d) => String(d?.type || d?.dependency_type || '') === 'blocks')
          .map((d) => String(d.depends_on_id))
      : [];
    const blocked_n = deps ? blockers.length : it.dependency_count || 0;
    const blocks_n = it.dependent_count || 0;
    if (blocked_n === 0 && blocks_n === 0) {
      return '';
    }
    const statusOf = (/** @type {string} */ id) =>
      dep_lookup ? dep_lookup.statusOf(id) : undefined;
    const open_blockers = blockers.filter((id) => {
      const s = statusOf(id);
      return s !== undefined && s !== 'closed';
    });
    const blocked_title = blockers.length
      ? `Blocked by:\n${blockers
          .map((id) => `${id}${statusOf(id) ? ` (${statusOf(id)})` : ''}`)
          .join('\n')}`
      : `Blocked by ${blocked_n} ${blocked_n === 1 ? 'issue' : 'issues'}`;
    const waiting = dep_lookup ? dep_lookup.dependentsOf(it.id) : [];
    const blocks_title = waiting.length
      ? `Blocks:\n${waiting.join('\n')}`
      : `Blocks ${blocks_n} ${blocks_n === 1 ? 'issue' : 'issues'}`;
    return html`<span class="deps-indicator">
      ${blocked_n > 0
        ? html`<span
            class="dep-blocked ${open_blockers.length > 0
              ? 'is-open'
              : blockers.length > 0 && dep_lookup
                ? 'is-done'
                : ''}"
            title=${blocked_title}
            >Blocked by ${blocked_n}</span
          >`
        : ''}
      ${blocks_n > 0
        ? html`<span class="dep-blocks" title=${blocks_title}
            >Blocks ${blocks_n}</span
          >`
        : ''}
    </span>`;
  }

  /**
   * Epic cell (Issues list): the epic's title, full id + title in the tooltip.
   *
   * @param {IssueRowData} it
   */
  function epicCell(it) {
    const epic = epic_of ? epic_of(it) : null;
    return html`<td
      role="gridcell"
      class="epic-col text-truncate"
      title=${epic ? `${epic.id} · ${epic.title}` : ''}
    >
      ${epic ? epic.title : ''}
    </td>`;
  }

  /**
   * Expand toggle with task progress for an issue that has children (a slice
   * with tasks). Only rendered when the view passes `children`.
   *
   * @param {IssueRowData} it
   */
  function childToggle(it) {
    const kids = Array.isArray(it.children) ? it.children : [];
    if (!children_opts || kids.length === 0) {
      return '';
    }
    const open = children_opts.isOpen(it.id);
    const closed = kids.filter((k) => String(k.status || '') === 'closed')
      .length;
    return html`<button
      type="button"
      class="child-toggle ${closed === kids.length ? 'is-done' : ''}"
      aria-expanded=${open}
      title="${open ? 'Hide' : 'Show'} ${kids.length} ${kids.length === 1
        ? 'task'
        : 'tasks'}"
      @click=${
        /** @param {MouseEvent} e */ (e) => {
          e.stopPropagation();
          e.preventDefault();
          children_opts.toggle(it.id);
        }
      }
    >
      ${open ? '▾' : '▸'} ${closed}/${kids.length}
    </button>`;
  }


  /**
   * Wave cell: one chip per `wave-N` label, shown as `W{N}`. With a click
   * handler the chip filters the list by that wave; without one it is text.
   *
   * @param {IssueRowData} it
   */
  function waveCell(it) {
    return html`<td role="gridcell" class="wave-col">
      ${waveLabels(it).map((label) =>
        on_wave_click
          ? html`<button
              type="button"
              class="label-chip label-chip--button"
              title="Filter by ${label}"
              @click=${
                /** @param {MouseEvent} e */ (e) => {
                  e.stopPropagation();
                  e.preventDefault();
                  on_wave_click(label);
                }
              }
            >
              ${waveText(label)}
            </button>`
          : html`<span class="label-chip">${waveText(label)}</span>`
      )}
    </td>`;
  }

  /** @type {Set<string>} */
  const editing = new Set();

  /**
   * @param {string} id
   * @param {'title'|'assignee'} key
   * @param {string} value
   * @param {string} [placeholder]
   */
  function editableText(id, key, value, placeholder = '') {
    const k = `${id}:${key}`;
    const is_edit = editing.has(k);
    if (is_edit) {
      return html`<span>
        <input
          type="text"
          .value=${value}
          class="inline-edit"
          @keydown=${
            /** @param {KeyboardEvent} e */ async (e) => {
              if (e.key === 'Escape') {
                editing.delete(k);
                request_render();
              } else if (e.key === 'Enter') {
                const el = /** @type {HTMLInputElement} */ (e.currentTarget);
                const next = el.value || '';
                if (next !== value) {
                  await on_update(id, { [key]: next });
                }
                editing.delete(k);
                request_render();
              }
            }
          }
          @blur=${
            /** @param {Event} ev */ async (ev) => {
              const el = /** @type {HTMLInputElement} */ (ev.currentTarget);
              const next = el.value || '';
              if (next !== value) {
                await on_update(id, { [key]: next });
              }
              editing.delete(k);
              request_render();
            }
          }
          autofocus
        />
      </span>`;
    }
    return html`<span
      class="editable text-truncate ${value ? '' : 'muted'}"
      tabindex="0"
      role="button"
      @click=${
        /** @param {MouseEvent} e */ (e) => {
          e.stopPropagation();
          e.preventDefault();
          editing.add(k);
          request_render();
        }
      }
      @keydown=${
        /** @param {KeyboardEvent} e */ (e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            editing.add(k);
            request_render();
          }
        }
      }
      >${value || placeholder}</span
    >`;
  }

  /**
   * @param {string} id
   * @param {'priority'|'status'|'issue_type'} key
   * @returns {(ev: Event) => Promise<void>}
   */
  function makeSelectChange(id, key) {
    return async (ev) => {
      const sel = /** @type {HTMLSelectElement} */ (ev.currentTarget);
      const val = sel.value || '';
      /** @type {{ [k:string]: any }} */
      const patch = {};
      patch[key] = key === 'priority' ? Number(val) : val;
      await on_update(id, patch);
    };
  }

  /**
   * @param {string} id
   * @returns {(ev: Event) => void}
   */
  function makeRowClick(id) {
    return (ev) => {
      const el = /** @type {HTMLElement|null} */ (ev.target);
      if (
        el &&
        (el.tagName === 'INPUT' ||
          el.tagName === 'SELECT' ||
          el.tagName === 'BUTTON')
      ) {
        return;
      }
      navigate(id);
    };
  }

  /**
   * @param {IssueRowData} it
   */
  function rowTemplate(it) {
    const cur_status = String(it.status || 'open');
    const cur_prio = String(it.priority ?? 2);
    const cur_type = String(it.issue_type || '');
    const is_selected = get_selected_id() === it.id;
    return html`<tr
      role="row"
      class="${row_class} ${is_selected ? 'selected' : ''}"
      data-issue-id=${it.id}
      @click=${makeRowClick(it.id)}
    >
      <td role="gridcell" class="mono id-col" title=${it.id}>
        ${createIssueIdRenderer(it.id)}
      </td>
      <td role="gridcell">
        <select
          class="badge-select badge--type type-badge--${cur_type || 'neutral'}"
          .value=${cur_type}
          @change=${makeSelectChange(it.id, 'issue_type')}
        >
          ${ISSUE_TYPES.map(
            (t) =>
              html`<option value=${t} ?selected=${cur_type === t}>
                ${typeLabel(t)}
              </option>`
          )}
        </select>
      </td>
      <td role="gridcell" class="title-col">
        ${childToggle(it)}${editableText(it.id, 'title', it.title || '')}
      </td>
      ${epic_of ? epicCell(it) : ''} ${show_wave ? waveCell(it) : ''}
      <td role="gridcell">
        <select
          class="badge-select badge--status is-${cur_status}"
          .value=${cur_status}
          @change=${makeSelectChange(it.id, 'status')}
        >
          ${statusOptions(cur_status).map(
            (s) =>
              // An out-of-set current status (e.g. `pinned`) is shown so the
              // select tells the truth, but disabled so it cannot be re-chosen:
              // the server rejects `update-status pinned`.
              html`<option
                value=${s}
                ?selected=${cur_status === s}
                ?disabled=${!isSettableStatus(s)}
              >
                ${statusLabel(s)}
              </option>`
          )}
        </select>
      </td>
      <td role="gridcell" class="assignee-col">
        ${editableText(it.id, 'assignee', it.assignee || '', 'Unassigned')}
      </td>
      <td role="gridcell">
        <select
          class="badge-select badge--priority ${'is-p' + cur_prio}"
          .value=${cur_prio}
          @change=${makeSelectChange(it.id, 'priority')}
        >
          ${priority_levels.map(
            (p, i) =>
              html`<option
                value=${String(i)}
                ?selected=${cur_prio === String(i)}
              >
                ${emojiForPriority(i)} ${p}
              </option>`
          )}
        </select>
      </td>
      <td role="gridcell" class="deps-col">${depsCell(it)}</td>
    </tr>`;
  }

  return rowTemplate;
}
