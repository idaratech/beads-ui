import { html } from 'lit-html';

/**
 * Full-width header row for one wave group: caret, wave chip (or "No wave"),
 * an optional summary (what the wave waits on), and closed/total progress.
 * Click or Enter/Space toggles it. Shared by the Epics view and the Issues
 * list.
 *
 * @param {import('../utils/labels.js').WaveGroup<any>} group
 * @param {{ is_open: boolean, columns: number, onToggle: () => void, detail?: unknown }} opts
 */
export function waveHeaderRow(group, { is_open, columns, onToggle, detail }) {
  /** @param {KeyboardEvent} ev */
  const onKey = (ev) => {
    if (ev.key === 'Enter' || ev.key === ' ') {
      ev.preventDefault();
      ev.stopPropagation();
      onToggle();
    }
  };
  return html`<tr
    class="wave-group__header"
    data-wave=${group.key || 'none'}
    role="button"
    tabindex="0"
    aria-expanded=${is_open}
    @click=${onToggle}
    @keydown=${onKey}
  >
    <td colspan=${columns}>
      <span class="wave-group__caret" aria-hidden="true"
        >${is_open ? '▾' : '▸'}</span
      >
      ${group.key
        ? html`<span class="label-chip">${group.text}</span>`
        : html`<span class="muted">${group.text}</span>`}
      ${detail ? html`<span class="wave-group__detail">${detail}</span>` : ''}
      <span class="wave-group__progress">
        <progress
          value=${group.closed}
          max=${Math.max(1, group.total)}
        ></progress>
        <span class="muted mono">${group.closed}/${group.total}</span>
      </span>
    </td>
  </tr>`;
}
