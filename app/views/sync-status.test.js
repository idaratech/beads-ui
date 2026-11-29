import { describe, expect, test, vi } from 'vitest';
import { ago, createSyncStatus } from './sync-status.js';

const NOW = 10_000_000;

/** @param {Partial<import('./sync-status.js').SyncStatus>} over */
function status(over = {}) {
  return {
    available: true,
    branch: 'main',
    remote: 'origin',
    ahead: 0,
    behind: 0,
    checked_at: NOW,
    fetched_at: NOW - 60_000,
    pulled_at: null,
    ...over
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

/**
 * @param {(type: string, payload: unknown) => Promise<unknown>} send
 */
function mount(send) {
  document.body.innerHTML = '<div id="s"></div>';
  const el = /** @type {HTMLElement} */ (document.getElementById('s'));
  const view = createSyncStatus(el, /** @type {any} */ (send), {
    now: () => NOW,
    setInterval: /** @type {any} */ (() => 0),
    clearInterval: () => {}
  });
  view.start();
  return { el, view };
}

/** @param {HTMLElement} el */
const badge = (el) =>
  (el.querySelector('.sync-badge')?.textContent || '')
    .replace(/\s+/g, ' ')
    .trim();

describe('views/sync-status', () => {
  test('synced: green badge, fetch on start', async () => {
    const send = vi.fn().mockResolvedValue(status());
    const { el } = mount(send);
    await flush();
    expect(send).toHaveBeenCalledWith('sync-status', { fetch: true });
    expect(badge(el)).toBe('✓ Synced');
    expect(el.querySelector('.sync-badge--ok')).not.toBeNull();
  });

  test("teammates' changes: warning badge and a highlighted Sync", async () => {
    const send = vi.fn().mockResolvedValue(status({ behind: 3, ahead: 1 }));
    const { el } = mount(send);
    await flush();
    expect(badge(el)).toBe('↓ 3 new from teammates · ↑ 1 not pushed');
    expect(el.querySelector('.sync-now--primary')).not.toBeNull();
  });

  test('Sync sends sync-now and shows the new status', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(status({ behind: 2 }))
      .mockResolvedValueOnce(status({ behind: 0, pulled_at: NOW }));
    const { el } = mount(send);
    await flush();
    /** @type {HTMLButtonElement} */ (el.querySelector('.sync-now')).click();
    await flush();
    expect(send).toHaveBeenLastCalledWith('sync-now', {});
    expect(badge(el)).toBe('✓ Synced');
  });

  test('a failed sync is shown, not swallowed', async () => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(status())
      .mockRejectedValueOnce({ code: 'bd_error', message: 'merge conflict' });
    const { el } = mount(send);
    await flush();
    /** @type {HTMLButtonElement} */ (el.querySelector('.sync-now')).click();
    await flush();
    expect(badge(el)).toBe('Sync error');
    expect(el.querySelector('.sync-badge')?.getAttribute('title')).toBe(
      'Sync failed: merge conflict'
    );
  });

  test('unavailable status still offers Sync', async () => {
    const send = vi.fn().mockResolvedValue(
      status({
        available: false,
        reason: 'dolt CLI not installed',
        ahead: null,
        behind: null
      })
    );
    const { el } = mount(send);
    await flush();
    expect(badge(el)).toBe('Sync unknown');
    expect(el.querySelector('.sync-now')).not.toBeNull();
  });

  test('ago', () => {
    expect(ago(null, NOW)).toBe('never');
    expect(ago(NOW - 10_000, NOW)).toBe('just now');
    expect(ago(NOW - 5 * 60_000, NOW)).toBe('5m ago');
    expect(ago(NOW - 3 * 3600_000, NOW)).toBe('3h ago');
  });
});
