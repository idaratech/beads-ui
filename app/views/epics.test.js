import { describe, expect, test, vi } from 'vitest';
import { createSubscriptionIssueStore } from '../data/subscription-issue-store.js';
import { createSubscriptionStore } from '../data/subscriptions-store.js';
import { createEpicsView } from './epics.js';

describe('views/epics', () => {
  test('loads groups from store and expands to show non-closed children, navigates on click', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const data = {
      updateIssue: vi.fn(),
      getIssue: vi.fn(async (id) => ({ id }))
    };
    /** test issue stores */
    const stores = new Map();
    const listeners = new Set();
    /** @param {string} id */
    const getStore = (id) => {
      let s = stores.get(id);
      if (!s) {
        s = createSubscriptionIssueStore(id);
        stores.set(id, s);
        s.subscribe(() => {
          for (const fn of Array.from(listeners)) {
            try {
              fn();
            } catch {
              /* ignore */
            }
          }
        });
      }
      return s;
    };
    const issueStores = {
      getStore,
      /** @param {string} id */
      snapshotFor(id) {
        return getStore(id).snapshot().slice();
      },
      /** @param {() => void} fn */
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      }
    };
    const subscriptions = createSubscriptionStore(async () => {});
    // Seed epics list snapshot
    issueStores.getStore('tab:epics').applyPush({
      type: 'snapshot',
      id: 'tab:epics',
      revision: 1,
      issues: [
        {
          id: 'UI-1',
          title: 'Epic One',
          issue_type: 'epic',
          dependents: [{ id: 'UI-2' }, { id: 'UI-3' }]
        }
      ]
    });
    /** @type {string[]} */
    const navCalls = [];
    const view = createEpicsView(
      mount,
      /** @type {any} */ (data),
      (id) => navCalls.push(id),
      subscriptions,
      /** @type {any} */ (issueStores)
    );
    await view.load();
    // Register epic detail and push snapshot with dependents
    issueStores.getStore('detail:UI-1');
    issueStores.getStore('detail:UI-1').applyPush({
      type: 'snapshot',
      id: 'detail:UI-1',
      revision: 1,
      issues: [
        {
          id: 'UI-1',
          title: 'Epic One',
          issue_type: 'epic',
          dependents: [
            {
              id: 'UI-2',
              title: 'Alpha',
              status: 'open',
              priority: 1,
              issue_type: 'task',
              labels: ['prd-206', 'wave-1']
            },
            {
              id: 'UI-3',
              title: 'Beta',
              status: 'closed',
              priority: 2,
              issue_type: 'task'
            }
          ]
        }
      ]
    });
    await view.load();
    const header = mount.querySelector('.epic-header');
    expect(header).not.toBeNull();
    // Children are grouped by wave: W1 (open) first, then "No wave", which
    // starts collapsed because its only child is closed.
    const group_headers = Array.from(
      mount.querySelectorAll('tr.wave-group__header')
    );
    expect(
      group_headers.map((h) => (h.textContent || '').replace(/\s+/g, ' '))
    ).toEqual([' ▾ W1 1 ready 0/1 ', ' ▸ No wave 1/1 ']);
    expect(mount.querySelectorAll('tr.epic-row').length).toBe(1);
    group_headers[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const rows = mount.querySelectorAll('tr.epic-row');
    expect(rows.length).toBe(2);
    // Wave column: header present, chip shows the wave label only, as W{n}
    const headers = Array.from(mount.querySelectorAll('thead th')).map((th) =>
      (th.textContent || '').trim()
    );
    expect(headers).toContain('Wave');
    const chips = Array.from(rows[0].querySelectorAll('.label-chip')).map(
      (c) => (c.textContent || '').trim()
    );
    expect(chips).toEqual(['W1']);
    expect(rows[1].querySelectorAll('.label-chip').length).toBe(0);
    rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(navCalls[0]).toBe('UI-2');
  });

  test('sorts children by bead id in natural order', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const data = {
      updateIssue: vi.fn(),
      getIssue: vi.fn(async (id) => ({ id }))
    };
    const stores2 = new Map();
    const listeners2 = new Set();
    /** @param {string} id */
    const getStore2 = (id) => {
      let s = stores2.get(id);
      if (!s) {
        s = createSubscriptionIssueStore(id);
        stores2.set(id, s);
        s.subscribe(() => {
          for (const fn of Array.from(listeners2)) {
            try {
              fn();
            } catch {
              /* ignore */
            }
          }
        });
      }
      return s;
    };
    const issueStores2 = {
      getStore: getStore2,
      /** @param {string} id */
      snapshotFor(id) {
        return getStore2(id).snapshot().slice();
      },
      /** @param {() => void} fn */
      subscribe(fn) {
        listeners2.add(fn);
        return () => listeners2.delete(fn);
      }
    };
    const subscriptions = createSubscriptionStore(async () => {});
    // seed epics snapshot
    issueStores2.getStore('tab:epics').applyPush({
      type: 'snapshot',
      id: 'tab:epics',
      revision: 1,
      issues: [
        {
          id: 'UI-10',
          title: 'Epic Sort',
          issue_type: 'epic',
          dependents: [{ id: 'UI-11' }, { id: 'UI-12' }, { id: 'UI-13' }]
        }
      ]
    });
    const view = createEpicsView(
      mount,
      /** @type {any} */ (data),
      () => {},
      subscriptions,
      /** @type {any} */ (issueStores2)
    );
    await view.load();
    // Seed epic detail snapshot for UI-10 with out-of-order dependents
    issueStores2.getStore('detail:UI-10');
    issueStores2.getStore('detail:UI-10').applyPush({
      type: 'snapshot',
      id: 'detail:UI-10',
      revision: 1,
      issues: [
        {
          id: 'UI-10',
          title: 'Epic Sort',
          issue_type: 'epic',
          dependents: [
            {
              id: 'UI-11',
              title: 'Low priority, newest within p1',
              status: 'open',
              priority: 1,
              issue_type: 'task',
              created_at: '2025-10-22T10:00:00.000Z',
              updated_at: '2025-10-22T10:00:00.000Z'
            },
            {
              id: 'UI-12',
              title: 'Low priority, older',
              status: 'open',
              priority: 1,
              issue_type: 'task',
              created_at: '2025-10-20T10:00:00.000Z',
              updated_at: '2025-10-20T10:00:00.000Z'
            },
            {
              id: 'UI-13',
              title: 'Higher priority number (lower precedence)',
              status: 'open',
              priority: 2,
              issue_type: 'task',
              created_at: '2025-10-23T10:00:00.000Z',
              updated_at: '2025-10-23T10:00:00.000Z'
            }
          ]
        }
      ]
    });
    await view.load();
    const rows = Array.from(mount.querySelectorAll('tr.epic-row'));
    const ids = rows.map((r) =>
      /** @type {HTMLElement} */ (
        r.querySelector('td.mono')
      )?.textContent?.trim()
    );
    expect(ids).toEqual(['UI-11', 'UI-12', 'UI-13']);
  });

  test('clicking inputs/selects inside a row does not navigate', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const data = {
      updateIssue: vi.fn(),
      getIssue: vi.fn(async (id) => ({ id }))
    };
    const stores3 = new Map();
    const listeners3 = new Set();
    /** @param {string} id */
    const getStore3 = (id) => {
      let s = stores3.get(id);
      if (!s) {
        s = createSubscriptionIssueStore(id);
        stores3.set(id, s);
        s.subscribe(() => {
          for (const fn of Array.from(listeners3)) {
            try {
              fn();
            } catch {
              /* ignore */
            }
          }
        });
      }
      return s;
    };
    const issueStores3 = {
      getStore: getStore3,
      /** @param {string} id */
      snapshotFor(id) {
        return getStore3(id).snapshot().slice();
      },
      /** @param {() => void} fn */
      subscribe(fn) {
        listeners3.add(fn);
        return () => listeners3.delete(fn);
      }
    };
    const subscriptions = createSubscriptionStore(async () => {});
    issueStores3.getStore('tab:epics').applyPush({
      type: 'snapshot',
      id: 'tab:epics',
      revision: 1,
      issues: [
        {
          id: 'UI-20',
          title: 'Epic Click Guard',
          issue_type: 'epic',
          dependents: [{ id: 'UI-21' }]
        }
      ]
    });
    /** @type {string[]} */
    const navCalls = [];
    const view = createEpicsView(
      mount,
      /** @type {any} */ (data),
      (id) => navCalls.push(id),
      subscriptions,
      /** @type {any} */ (issueStores3)
    );
    await view.load();
    // Provide detail snapshot so a child row exists
    issueStores3.getStore('detail:UI-20');
    issueStores3.getStore('detail:UI-20').applyPush({
      type: 'snapshot',
      id: 'detail:UI-20',
      revision: 1,
      issues: [
        {
          id: 'UI-20',
          title: 'Epic Click Guard',
          issue_type: 'epic',
          dependents: [
            {
              id: 'UI-21',
              title: 'Row',
              status: 'open',
              priority: 2,
              issue_type: 'task'
            }
          ]
        }
      ]
    });
    await view.load();
    // Click a select inside the row; should not navigate
    const sel = /** @type {HTMLSelectElement|null} */ (
      mount.querySelector('tr.epic-row select')
    );
    sel?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(navCalls.length).toBe(0);
  });

  test('shows Loading… while fetching children on manual expansion (no flicker)', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const data = {
      updateIssue: vi.fn(),
      getIssue: vi.fn(async (id) => ({ id }))
    };
    const stores4 = new Map();
    const listeners4 = new Set();
    /** @param {string} id */
    const getStore4 = (id) => {
      let s = stores4.get(id);
      if (!s) {
        s = createSubscriptionIssueStore(id);
        stores4.set(id, s);
        s.subscribe(() => {
          for (const fn of Array.from(listeners4)) {
            try {
              fn();
            } catch {
              /* ignore */
            }
          }
        });
      }
      return s;
    };
    const issueStores4 = {
      getStore: getStore4,
      /** @param {string} id */
      snapshotFor(id) {
        return getStore4(id).snapshot().slice();
      },
      /** @param {() => void} fn */
      subscribe(fn) {
        listeners4.add(fn);
        return () => listeners4.delete(fn);
      }
    };
    const subscriptions = createSubscriptionStore(async () => {});
    issueStores4.getStore('tab:epics').applyPush({
      type: 'snapshot',
      id: 'tab:epics',
      revision: 1,
      issues: [
        {
          id: 'UI-40',
          title: 'Auto Expanded',
          issue_type: 'epic',
          dependents: []
        },
        {
          id: 'UI-41',
          title: 'Manual Expand',
          issue_type: 'epic',
          dependents: [{ id: 'UI-42' }]
        }
      ]
    });
    const view = createEpicsView(
      mount,
      /** @type {any} */ (data),
      () => {},
      subscriptions,
      /** @type {any} */ (issueStores4)
    );
    await view.load();
    // Expand the second group manually
    const groups = Array.from(mount.querySelectorAll('.epic-group'));
    const manual = groups.find(
      (g) => g.getAttribute('data-epic-id') === 'UI-41'
    );
    expect(manual).toBeDefined();
    manual
      ?.querySelector('.epic-header')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    // Immediately after click, expect Loading…
    const text = manual?.querySelector('.epic-children')?.textContent || '';
    expect(text.includes('Loading…')).toBe(true);
    // Provide epic detail snapshot (no rendering assertion here)
    issueStores4.getStore('detail:UI-41');
    issueStores4.getStore('detail:UI-41').applyPush({
      type: 'snapshot',
      id: 'detail:UI-41',
      revision: 1,
      issues: [
        {
          id: 'UI-41',
          title: 'Epic Manual',
          issue_type: 'epic',
          dependents: [
            {
              id: 'UI-42',
              title: 'Child',
              status: 'open',
              priority: 2,
              issue_type: 'task'
            }
          ]
        }
      ]
    });
    // Verify mapping via store presence
    const d = issueStores4.snapshotFor('detail:UI-41');
    expect(d.length).toBe(1);
    expect(d[0]?.id).toBe('UI-41');
  });

  test('clicking the editable title does not navigate and enters edit mode', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const data = {
      updateIssue: vi.fn(),
      getIssue: vi.fn(async (id) => ({ id }))
    };
    const stores5 = new Map();
    const listeners5 = new Set();
    /** @param {string} id */
    const getStore5 = (id) => {
      let s = stores5.get(id);
      if (!s) {
        s = createSubscriptionIssueStore(id);
        stores5.set(id, s);
        s.subscribe(() => {
          for (const fn of Array.from(listeners5)) {
            try {
              fn();
            } catch {
              /* ignore */
            }
          }
        });
      }
      return s;
    };
    const issueStores5 = {
      getStore: getStore5,
      /** @param {string} id */
      snapshotFor(id) {
        return getStore5(id).snapshot().slice();
      },
      /** @param {() => void} fn */
      subscribe(fn) {
        listeners5.add(fn);
        return () => listeners5.delete(fn);
      }
    };
    const subscriptions2 = createSubscriptionStore(async () => {});
    issueStores5.getStore('tab:epics').applyPush({
      type: 'snapshot',
      id: 'tab:epics',
      revision: 1,
      issues: [
        {
          id: 'UI-30',
          title: 'Epic Title Click',
          issue_type: 'epic',
          dependents: [{ id: 'UI-31' }]
        }
      ]
    });
    /** @type {string[]} */
    const navCalls = [];
    const view = createEpicsView(
      mount,
      /** @type {any} */ (data),
      (id) => navCalls.push(id),
      subscriptions2,
      /** @type {any} */ (issueStores5)
    );
    await view.load();
    issueStores5.getStore('detail:UI-30');
    issueStores5.getStore('detail:UI-30').applyPush({
      type: 'snapshot',
      id: 'detail:UI-30',
      revision: 1,
      issues: [
        {
          id: 'UI-30',
          title: 'Epic Title Click',
          issue_type: 'epic',
          dependents: [
            {
              id: 'UI-31',
              title: 'Clickable Title',
              status: 'open',
              priority: 2,
              issue_type: 'task'
            }
          ]
        }
      ]
    });
    await view.load();
    const titleSpan = /** @type {HTMLElement|null} */ (
      mount.querySelector('tr.epic-row td:nth-child(3) .editable')
    );
    expect(titleSpan).not.toBeNull();
    titleSpan?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    // Should not have navigated
    expect(navCalls.length).toBe(0);
    // Should render an input for title now
    const input = /** @type {HTMLInputElement|null} */ (
      mount.querySelector('tr.epic-row td:nth-child(3) input[type="text"]')
    );
    expect(input).not.toBeNull();
  });

  test('groups children by wave, collapses finished waves, toggles on click', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const stores = new Map();
    const listeners = new Set();
    /** @param {string} id */
    const getStore = (id) => {
      let s = stores.get(id);
      if (!s) {
        s = createSubscriptionIssueStore(id);
        stores.set(id, s);
        s.subscribe(() => {
          for (const fn of Array.from(listeners)) {
            fn();
          }
        });
      }
      return s;
    };
    const issueStores = {
      getStore,
      /** @param {string} id */
      snapshotFor(id) {
        return getStore(id).snapshot().slice();
      },
      /** @param {() => void} fn */
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      }
    };
    getStore('tab:epics').applyPush({
      type: 'snapshot',
      id: 'tab:epics',
      revision: 1,
      issues: [{ id: 'P-1', title: 'PRD', issue_type: 'epic' }]
    });
    const view = createEpicsView(
      mount,
      /** @type {any} */ ({ updateIssue: vi.fn() }),
      () => {},
      createSubscriptionStore(async () => {}),
      /** @type {any} */ (issueStores)
    );
    await view.load();
    getStore('detail:P-1').applyPush({
      type: 'snapshot',
      id: 'detail:P-1',
      revision: 1,
      issues: [
        {
          id: 'P-1',
          issue_type: 'epic',
          dependents: [
            {
              id: 'P-1.3',
              title: 'Slice B',
              status: 'open',
              priority: 1,
              labels: ['wave-1']
            },
            {
              id: 'P-1.1',
              title: 'Contract',
              status: 'closed',
              priority: 1,
              labels: ['wave-0']
            },
            {
              id: 'P-1.2',
              title: 'Slice A',
              status: 'in_progress',
              priority: 1,
              labels: ['wave-1']
            },
            { id: 'P-1.4', title: 'Bug', status: 'open', priority: 2 }
          ]
        }
      ]
    });
    await view.load();
    /** @returns {string[]} */
    const groupKeys = () =>
      Array.from(mount.querySelectorAll('tbody.wave-group')).map(
        (g) => g.getAttribute('data-wave') || ''
      );
    /** @returns {string[]} */
    const visibleIds = () =>
      Array.from(mount.querySelectorAll('tr.epic-row')).map(
        (r) => r.getAttribute('data-issue-id') || ''
      );
    expect(groupKeys()).toEqual(['wave-0', 'wave-1', 'none']);
    // Wave 0 is finished, so it starts collapsed; the others are open.
    expect(visibleIds()).toEqual(['P-1.2', 'P-1.3', 'P-1.4']);
    const w1 = /** @type {HTMLElement} */ (
      mount.querySelector(
        'tbody.wave-group[data-wave="wave-1"] tr.wave-group__header'
      )
    );
    expect(w1.getAttribute('aria-expanded')).toBe('true');
    expect((w1.textContent || '').replace(/\s+/g, ' ')).toContain('0/2');
    // Collapse wave 1, open wave 0; the choice survives a data push.
    w1.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    const w0 = /** @type {HTMLElement} */ (
      mount.querySelector(
        'tbody.wave-group[data-wave="wave-0"] tr.wave-group__header'
      )
    );
    w0.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    );
    expect(visibleIds()).toEqual(['P-1.1', 'P-1.4']);
    getStore('detail:P-1').applyPush({
      type: 'snapshot',
      id: 'detail:P-1',
      revision: 2,
      issues: [
        {
          id: 'P-1',
          issue_type: 'epic',
          dependents: [
            {
              id: 'P-1.3',
              title: 'Slice B',
              status: 'closed',
              priority: 1,
              labels: ['wave-1']
            },
            {
              id: 'P-1.1',
              title: 'Contract',
              status: 'closed',
              priority: 1,
              labels: ['wave-0']
            },
            {
              id: 'P-1.2',
              title: 'Slice A',
              status: 'open',
              priority: 1,
              labels: ['wave-1']
            },
            { id: 'P-1.4', title: 'Bug', status: 'open', priority: 2 }
          ]
        }
      ]
    });
    await view.load();
    expect(visibleIds()).toEqual(['P-1.1', 'P-1.4']);
  });

  test('slices expand into tasks sorted by bead id; wave headers say what the wave waits on', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const stores = new Map();
    const listeners = new Set();
    /** @param {string} id */
    const getStore = (id) => {
      let s = stores.get(id);
      if (!s) {
        s = createSubscriptionIssueStore(id);
        stores.set(id, s);
        s.subscribe(() => {
          for (const fn of Array.from(listeners)) fn();
        });
      }
      return s;
    };
    const issueStores = {
      getStore,
      /** @param {string} id */
      snapshotFor: (id) => getStore(id).snapshot().slice(),
      /** @param {() => void} fn */
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      }
    };
    getStore('tab:epics').applyPush({
      type: 'snapshot',
      id: 'tab:epics',
      revision: 1,
      issues: [{ id: 'P', title: 'PRD', issue_type: 'epic' }]
    });
    const view = createEpicsView(
      mount,
      /** @type {any} */ ({ updateIssue: vi.fn() }),
      () => {},
      createSubscriptionStore(async () => {}),
      /** @type {any} */ (issueStores)
    );
    await view.load();
    const recent = new Date(Date.now() - 2 * 3600_000).toISOString();
    getStore('detail:P').applyPush({
      type: 'snapshot',
      id: 'detail:P',
      revision: 1,
      issues: [
        {
          id: 'P',
          issue_type: 'epic',
          dependents: [
            {
              id: 'P.9',
              title: 'Slice edit',
              status: 'in_progress',
              priority: 1,
              assignee: 'dev-a',
              updated_at: recent,
              labels: ['wave-1'],
              children: [
                { id: 'P.9.10', title: 'Task ten', status: 'open' },
                { id: 'P.9.2', title: 'Task two', status: 'open' },
                { id: 'P.9.1', title: 'Task one', status: 'closed' }
              ]
            },
            {
              id: 'P.10',
              title: 'Slice query',
              status: 'open',
              priority: 1,
              labels: ['wave-1']
            },
            {
              id: 'P.13',
              title: 'Integrate wave 1',
              status: 'open',
              priority: 1,
              labels: ['wave-1'],
              dependencies: [
                { depends_on_id: 'P.9', type: 'blocks' },
                { depends_on_id: 'P.10', type: 'blocks' }
              ]
            }
          ]
        }
      ]
    });
    await view.load();
    const header = /** @type {HTMLElement} */ (
      mount.querySelector('tr.wave-group__header[data-wave="wave-1"]')
    );
    expect(
      (header.querySelector('.wave-group__detail')?.textContent || '')
        .replace(/\s+/g, ' ')
        .trim()
    ).toBe('1 in progress · 1 ready · gate waits on P.9, P.10');
    expect(mount.querySelector('.claim-badge')).toBeNull();
    const toggle = /** @type {HTMLButtonElement} */ (
      mount.querySelector('tr[data-issue-id="P.9"] .child-toggle')
    );
    expect((toggle.textContent || '').replace(/\s+/g, ' ').trim()).toBe('▸ 1/3');
    expect(mount.querySelectorAll('tr.task-row').length).toBe(0);
    toggle.click();
    expect(
      Array.from(mount.querySelectorAll('tr.task-row')).map((r) =>
        r.getAttribute('data-issue-id')
      )
    ).toEqual(['P.9.1', 'P.9.2', 'P.9.10']);
    expect(mount.querySelector('tr[data-issue-id="P.10"] .child-toggle')).toBeNull();
  });
});


describe('views/epics reload', () => {
  test('load() again (e.g. after closing details) keeps a collapsed first epic collapsed', async () => {
    document.body.innerHTML = '<div id="m"></div>';
    const mount = /** @type {HTMLElement} */ (document.getElementById('m'));
    const stores = new Map();
    const listeners = new Set();
    /** @param {string} id */
    const getStore = (id) => {
      let s = stores.get(id);
      if (!s) {
        s = createSubscriptionIssueStore(id);
        stores.set(id, s);
        s.subscribe(() => {
          for (const fn of Array.from(listeners)) fn();
        });
      }
      return s;
    };
    const issueStores = {
      getStore,
      /** @param {string} id */
      snapshotFor: (id) => getStore(id).snapshot().slice(),
      /** @param {() => void} fn */
      subscribe(fn) {
        listeners.add(fn);
        return () => listeners.delete(fn);
      }
    };
    getStore('tab:epics').applyPush({
      type: 'snapshot',
      id: 'tab:epics',
      revision: 1,
      issues: [
        { id: 'E-1', title: 'First', issue_type: 'epic' },
        { id: 'E-2', title: 'Second', issue_type: 'epic' }
      ]
    });
    const view = createEpicsView(
      mount,
      /** @type {any} */ ({ updateIssue: vi.fn() }),
      () => {},
      createSubscriptionStore(async () => {}),
      /** @type {any} */ (issueStores)
    );
    await view.load();
    const header = () =>
      /** @type {HTMLElement} */ (
        mount.querySelector('[data-epic-id="E-1"] .epic-header')
      );
    expect(header().getAttribute('aria-expanded')).toBe('true');
    header().click();
    await new Promise((r) => setTimeout(r, 0));
    expect(header().getAttribute('aria-expanded')).toBe('false');
    await view.load();
    expect(header().getAttribute('aria-expanded')).toBe('false');
  });
});
