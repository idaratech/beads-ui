import { describe, expect, test } from 'vitest';
import { createStore } from '../state.js';
import { createListView } from './list.js';

/**
 * Minimal issue stores stub: one snapshot for every client id.
 *
 * @param {any[]} issues
 */
function createIssueStores(issues) {
  return {
    snapshotFor: () => issues,
    subscribe: () => () => {},
    subscribeFor: () => () => {}
  };
}

const ISSUES = [
  {
    id: 'x-1',
    title: 'W1 · ENG-1',
    status: 'open',
    priority: 0,
    issue_type: 'task',
    labels: ['prd-206', 'wave-1']
  },
  {
    id: 'x-2',
    title: 'W2 · ENG-2',
    status: 'open',
    priority: 0,
    issue_type: 'task',
    labels: ['prd-206', 'wave-2']
  },
  {
    id: 'x-3',
    title: 'No labels',
    status: 'open',
    priority: 2,
    issue_type: 'task'
  }
];

/**
 * @param {HTMLElement} mount
 */
function labelDropdown(mount) {
  // 0 = status, 1 = types, 2 = labels
  return /** @type {HTMLElement} */ (
    mount.querySelectorAll('.filter-dropdown')[2]
  );
}

/**
 * @param {HTMLElement} mount
 * @param {string} label
 */
function toggleLabel(mount, label) {
  const dropdown = labelDropdown(mount);
  /** @type {HTMLButtonElement} */ (
    dropdown.querySelector('.filter-dropdown__trigger')
  ).click();
  const option = Array.from(
    dropdown.querySelectorAll('.filter-dropdown__option')
  ).find((opt) => (opt.textContent || '').trim() === label);
  const checkbox = /** @type {HTMLInputElement | null} */ (
    option ? option.querySelector('input[type="checkbox"]') : null
  );
  if (!checkbox) {
    throw new Error(`label option not found: ${label}`);
  }
  checkbox.click();
}

/**
 * @param {HTMLElement} mount
 */
function rowIds(mount) {
  return Array.from(mount.querySelectorAll('tbody tr[data-issue-id]')).map(
    (tr) => tr.getAttribute('data-issue-id')
  );
}

async function setup(store = createStore()) {
  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const view = createListView(
    mount,
    async () => ({}),
    () => {},
    store,
    { selectors: { getIds: () => [] } },
    createIssueStores(ISSUES)
  );
  await view.load();
  return { mount, view, store };
}

describe('list view wave column and filter', () => {
  test('renders a Wave column showing only the wave label as W{n}', async () => {
    const { mount } = await setup();
    const headers = Array.from(mount.querySelectorAll('thead th')).map((th) =>
      (th.textContent || '').trim()
    );
    expect(headers).toContain('Wave');
    expect(headers).not.toContain('Labels');
    const first_row = mount.querySelector('tr[data-issue-id="x-1"]');
    const chips = Array.from(
      first_row?.querySelectorAll('.label-chip') || []
    ).map((c) => (c.textContent || '').trim());
    expect(chips).toEqual(['W1']);
    const no_wave_row = mount.querySelector('tr[data-issue-id="x-3"]');
    expect(no_wave_row?.querySelectorAll('.label-chip').length).toBe(0);
  });

  test('offers only the waves present in the list, in wave order', async () => {
    const { mount } = await setup();
    const options = Array.from(
      labelDropdown(mount).querySelectorAll('.filter-dropdown__option')
    ).map((o) => (o.textContent || '').trim());
    expect(options).toEqual(['W1', 'W2']);
  });

  test('filters rows by a selected wave and persists its label in the store', async () => {
    const { mount, store } = await setup();
    toggleLabel(mount, 'W1');
    expect(rowIds(mount)).toEqual(['x-1']);
    expect(store.getState().filters.labels).toEqual(['wave-1']);
  });

  test('two waves are a union', async () => {
    const { mount } = await setup();
    toggleLabel(mount, 'W1');
    toggleLabel(mount, 'W2');
    expect(rowIds(mount).sort()).toEqual(['x-1', 'x-2']);
  });

  test('clicking a wave chip toggles that wave filter', async () => {
    const { mount } = await setup();
    const chip = /** @type {HTMLButtonElement} */ (
      mount.querySelector('tr[data-issue-id="x-2"] .label-chip--button')
    );
    expect((chip.textContent || '').trim()).toBe('W2');
    chip.click();
    expect(rowIds(mount)).toEqual(['x-2']);
    chip.click();
    expect(rowIds(mount).length).toBe(3);
  });

  test('applies a persisted wave filter on first render', async () => {
    const store = createStore({ filters: { labels: ['wave-2'] } });
    const { mount } = await setup(store);
    expect(rowIds(mount)).toEqual(['x-2']);
    const trigger = labelDropdown(mount).querySelector(
      '.filter-dropdown__trigger'
    );
    expect((trigger?.textContent || '').trim()).toContain('Wave: W2');
  });

  test('groups rows under a header per wave, "No wave" last', async () => {
    const { mount } = await setup();
    const headers = Array.from(
      mount.querySelectorAll('tbody tr.wave-group__header')
    ).map((tr) => [
      tr.getAttribute('data-wave'),
      (tr.textContent || '').replace(/\s+/g, ' ').trim()
    ]);
    expect(headers).toEqual([
      ['wave-1', '▾ W1 0/1'],
      ['wave-2', '▾ W2 0/1'],
      ['none', '▾ No wave 0/1']
    ]);
    expect(rowIds(mount)).toEqual(['x-1', 'x-2', 'x-3']);
    expect(
      /** @type {HTMLTableCellElement} */ (
        mount.querySelector('tr.wave-group__header td')
      ).colSpan
    ).toBe(9);
  });

  test('a wave header collapses and reopens its rows', async () => {
    const { mount } = await setup();
    const header = () =>
      /** @type {HTMLElement} */ (
        mount.querySelector('tr.wave-group__header[data-wave="wave-2"]')
      );
    header().click();
    expect(header().getAttribute('aria-expanded')).toBe('false');
    expect(rowIds(mount)).toEqual(['x-1', 'x-3']);
    header().dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })
    );
    expect(rowIds(mount)).toEqual(['x-1', 'x-2', 'x-3']);
  });

  test('arrow keys move the selection across groups, skipping headers', async () => {
    document.body.innerHTML = '';
    const store = createStore();
    const { mount } = await setup(store);
    store.setState({ selected_id: 'x-1' });
    await new Promise((r) => setTimeout(r, 0));
    mount.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(store.getState().selected_id).toBe('x-2');
    mount.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true })
    );
    await new Promise((r) => setTimeout(r, 0));
    expect(store.getState().selected_id).toBe('x-3');
  });

  test('stays flat when no issue has a wave label', async () => {
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = createListView(
      mount,
      async () => ({}),
      () => {},
      createStore(),
      { selectors: { getIds: () => [] } },
      createIssueStores([
        { id: 'y-1', title: 'A', status: 'open', priority: 1 },
        { id: 'y-2', title: 'B', status: 'open', priority: 2, labels: ['qa'] }
      ])
    );
    await view.load();
    expect(mount.querySelectorAll('tr.wave-group__header').length).toBe(0);
    expect(rowIds(mount)).toEqual(['y-1', 'y-2']);
  });

  test('Epic column shows the epic title; rows sort by bead id', async () => {
    document.body.innerHTML = '';
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = createListView(
      mount,
      async () => ({}),
      () => {},
      createStore(),
      { selectors: { getIds: () => [] } },
      createIssueStores([
        { id: 'P.10', title: 'Slice B', status: 'in_progress', priority: 0, parent: 'P', assignee: 'dev', updated_at: new Date().toISOString() },
        { id: 'P', title: 'PRD Epic', status: 'open', priority: 1, issue_type: 'epic' },
        { id: 'P.9', title: 'Slice A', status: 'open', priority: 3, parent: 'P' },
        { id: 'Q.2.1', title: 'Task of a closed slice', status: 'open', priority: 2, parent: 'Q.2' }
      ])
    );
    await view.load();
    expect(rowIds(mount)).toEqual(['P', 'P.9', 'P.10', 'Q.2.1']);
    const headers = Array.from(mount.querySelectorAll('thead th')).map((th) =>
      (th.textContent || '').trim()
    );
    expect(headers.slice(0, 5)).toEqual(['ID', 'Type', 'Title', 'Epic', 'Wave']);
    /** @param {string} id */
    const epicCell = (id) =>
      mount.querySelector(`tr[data-issue-id="${id}"] .epic-col`);
    expect((epicCell('P.9')?.textContent || '').trim()).toBe('PRD Epic');
    expect(epicCell('P.9')?.getAttribute('title')).toBe('P · PRD Epic');
    expect((epicCell('P')?.textContent || '').trim()).toBe('');
    expect((epicCell('Q.2.1')?.textContent || '').trim()).toBe('Q');
  });

  test('Dependencies column says "Blocked by" and "Blocks", red only while a blocker is open', async () => {
    document.body.innerHTML = '';
    const mount = document.createElement('div');
    document.body.appendChild(mount);
    const view = createListView(
      mount,
      async () => ({}),
      () => {},
      createStore(),
      { selectors: { getIds: () => [] } },
      createIssueStores([
        { id: 'A', title: 'done blocker', status: 'closed', dependent_count: 1 },
        { id: 'B', title: 'open blocker', status: 'open', dependent_count: 1 },
        {
          id: 'C',
          title: 'waits on A',
          status: 'open',
          dependency_count: 1,
          dependencies: [
            { depends_on_id: 'A', type: 'blocks' },
            { depends_on_id: 'EPIC', type: 'parent-child' }
          ]
        },
        {
          id: 'D',
          title: 'waits on B',
          status: 'open',
          dependency_count: 1,
          dependencies: [{ depends_on_id: 'B', type: 'blocks' }]
        }
      ])
    );
    await view.load();
    /** @param {string} id */
    const cell = (id) =>
      /** @type {HTMLElement} */ (
        mount.querySelector(`tr[data-issue-id="${id}"] .deps-col`)
      );
    const text = (/** @type {string} */ id) =>
      (cell(id).textContent || '').replace(/\s+/g, ' ').trim();
    expect(text('C')).toBe('Blocked by 1');
    expect(cell('C').querySelector('.dep-blocked.is-done')).not.toBeNull();
    expect(cell('C').querySelector('.dep-blocked')?.getAttribute('title')).toBe(
      'Blocked by:\nA (closed)'
    );
    expect(text('D')).toBe('Blocked by 1');
    expect(cell('D').querySelector('.dep-blocked.is-open')).not.toBeNull();
    expect(text('B')).toBe('Blocks 1');
    expect(cell('B').querySelector('.dep-blocks')?.getAttribute('title')).toBe(
      'Blocks:\nD'
    );
  });
});

