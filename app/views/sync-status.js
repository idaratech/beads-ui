import { html, render } from 'lit-html';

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

/** How often to fetch from the remote (the server throttles fetches too). */
export const FETCH_EVERY_MS = 3 * 60 * 1000;
/** How often to recount local unpushed commits (no network). */
export const RECOUNT_EVERY_MS = 60 * 1000;

/**
 * Short relative age: "just now", "4m", "2h", "3d".
 *
 * @param {number | null | undefined} ts
 * @param {number} now
 */
export function ago(ts, now) {
  if (!ts) {
    return 'never';
  }
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 45) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 36) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

/**
 * Header badge: whether teammates have pushed changes this machine has not
 * pulled, whether local changes are not pushed, and a Sync button
 * (pull + push).
 *
 * @param {HTMLElement} mount
 * @param {(type: 'sync-status' | 'sync-now', payload: unknown) => Promise<unknown>} send
 * @param {{ onPulled?: () => void, now?: () => number, setInterval?: typeof globalThis.setInterval, clearInterval?: typeof globalThis.clearInterval }} [opts]
 */
export function createSyncStatus(mount, send, opts = {}) {
  const now = opts.now || Date.now;
  const set_interval =
    opts.setInterval || globalThis.setInterval.bind(globalThis);
  const clear_interval =
    opts.clearInterval || globalThis.clearInterval.bind(globalThis);
  /** @type {SyncStatus | null} */
  let status = null;
  /** @type {string | null} */
  let error = null;
  let pulling = false;
  let checking = false;
  /** @type {ReturnType<typeof setInterval>[]} */
  const timers = [];

  function doRender() {
    render(template(), mount);
  }

  function template() {
    const n = now();
    if (!status && !error) {
      return html`<span class="sync-badge sync-badge--muted">Sync…</span>`;
    }
    /** @type {import('lit-html').TemplateResult[]} */
    const parts = [];
    let tone = 'muted';
    let title = '';
    if (error) {
      tone = 'warn';
      parts.push(html`<span>Sync error</span>`);
      title = error;
    } else if (status && !status.available) {
      parts.push(html`<span>Sync unknown</span>`);
      title = `${status.reason || 'Sync status unavailable'}. Sync still works.`;
    } else if (status) {
      const behind = status.behind || 0;
      const ahead = status.ahead || 0;
      if (behind > 0) {
        tone = 'warn';
        parts.push(html`<span>↓ ${behind} new from teammates</span>`);
      }
      if (ahead > 0) {
        if (tone !== 'warn') tone = 'info';
        parts.push(
          html`<span title="Sync pushes them">↑ ${ahead} not pushed</span>`
        );
      }
      if (behind === 0 && ahead === 0) {
        tone = 'ok';
        parts.push(html`<span>✓ Synced</span>`);
      }
      if (status.fetch_error) {
        tone = 'warn';
        parts.push(html`<span>⚠ remote unreachable</span>`);
      }
      title = [
        `Branch ${status.remote}/${status.branch}`,
        `Checked remote ${ago(status.fetched_at, n)}`,
        `Last pull here ${ago(status.pulled_at, n)}`,
        status.fetch_error ? `Fetch error: ${status.fetch_error}` : '',
        ahead > 0 ? 'Sync pushes your local changes' : ''
      ]
        .filter(Boolean)
        .join('\n');
    }
    const highlight =
      status &&
      status.available &&
      ((status.behind || 0) > 0 || (status.ahead || 0) > 0);
    return html`<span
        class="sync-badge sync-badge--${tone}"
        role="status"
        title=${title}
        >${parts.map((p, i) => (i ? html` · ${p}` : p))}</span
      ><button
        type="button"
        class="sync-now ${highlight ? 'sync-now--primary' : ''}"
        ?disabled=${pulling}
        title="Pull teammates' changes and push yours (bd sync)"
        @click=${pull}
      >
        ${pulling ? 'Syncing…' : 'Sync'}
      </button>`;
  }

  /**
   * @param {boolean} fetch
   */
  async function check(fetch) {
    if (checking || pulling) {
      return;
    }
    checking = true;
    try {
      status = /** @type {SyncStatus} */ (await send('sync-status', { fetch }));
      error = null;
    } catch (err) {
      error = errorText(err);
    } finally {
      checking = false;
      doRender();
    }
  }

  async function pull() {
    if (pulling) {
      return;
    }
    pulling = true;
    doRender();
    try {
      status = /** @type {SyncStatus} */ (await send('sync-now', {}));
      error = null;
      opts.onPulled?.();
    } catch (err) {
      error = `Sync failed: ${errorText(err)}`;
    } finally {
      pulling = false;
      doRender();
    }
  }

  const onFocus = () => {
    void check(true);
  };

  return {
    /** Start polling. */
    start() {
      doRender();
      void check(true);
      timers.push(set_interval(() => void check(true), FETCH_EVERY_MS));
      timers.push(set_interval(() => void check(false), RECOUNT_EVERY_MS));
      globalThis.addEventListener?.('focus', onFocus);
    },
    /** Re-check now, e.g. after a workspace switch. */
    refresh() {
      void check(true);
    },
    pull,
    destroy() {
      for (const t of timers) clear_interval(t);
      timers.length = 0;
      globalThis.removeEventListener?.('focus', onFocus);
      render(html``, mount);
    }
  };
}

/**
 * @param {unknown} err
 */
function errorText(err) {
  if (err && typeof err === 'object' && 'message' in err) {
    return String(/** @type {any} */ (err).message);
  }
  return String(err);
}
