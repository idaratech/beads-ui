import { beforeEach, describe, expect, test, vi } from 'vitest';
import { runBdJson } from './bd.js';
import {
  fetchListForSubscription,
  invalidateGraphRows,
  mapSubscriptionToBdArgs
} from './list-adapters.js';

vi.mock('./bd.js', () => ({ runBdJson: vi.fn() }));

describe('list adapters for subscription types', () => {
  beforeEach(() => {
    /** @type {import('vitest').Mock} */ (runBdJson).mockReset();
    invalidateGraphRows();
  });

  test('mapSubscriptionToBdArgs returns args for all-issues', () => {
    const args = mapSubscriptionToBdArgs({ type: 'all-issues' });
    // `--limit 0` = unlimited; without it bd list truncates at its default 50
    expect(args).toEqual(['list', '--json', '--tree=false', '--limit', '0']);
  });

  test('mapSubscriptionToBdArgs returns args for epics', () => {
    const args = mapSubscriptionToBdArgs({ type: 'epics' });
    expect(args).toEqual(['epic', 'status', '--json']);
  });

  test('mapSubscriptionToBdArgs returns args for blocked-issues', () => {
    const args = mapSubscriptionToBdArgs({ type: 'blocked-issues' });
    // We choose dedicated subcommand mapping for blocked
    expect(args).toEqual(['blocked', '--json']);
  });

  test('mapSubscriptionToBdArgs returns args for ready-issues', () => {
    const args = mapSubscriptionToBdArgs({ type: 'ready-issues' });
    expect(args).toEqual(['ready', '--limit', '1000', '--json']);
  });

  test('mapSubscriptionToBdArgs returns args for in-progress-issues', () => {
    const args = mapSubscriptionToBdArgs({ type: 'in-progress-issues' });
    // `--limit 0` = unlimited; without it bd list truncates at its default 50
    expect(args).toEqual([
      'list',
      '--json',
      '--tree=false',
      '--status',
      'in_progress',
      '--limit',
      '0'
    ]);
  });

  test('mapSubscriptionToBdArgs returns args for closed-issues', () => {
    const args = mapSubscriptionToBdArgs({ type: 'closed-issues' });
    expect(args).toEqual([
      'list',
      '--json',
      '--tree=false',
      '--status',
      'closed',
      '--limit',
      '1000'
    ]);
  });

  test('mapSubscriptionToBdArgs returns args for status-blocked-issues', () => {
    const args = mapSubscriptionToBdArgs({ type: 'status-blocked-issues' });
    // `bd blocked` only reports dependency-blocked issues, so issues whose
    // stored status is `blocked` need their own list query.
    // `--limit 0` = unlimited; without it bd list truncates at its default 50
    expect(args).toEqual([
      'list',
      '--json',
      '--tree=false',
      '--status',
      'blocked',
      '--limit',
      '0'
    ]);
  });

  test('mapSubscriptionToBdArgs returns args for issue-detail', () => {
    const args = mapSubscriptionToBdArgs({
      type: 'issue-detail',
      params: { id: 'UI-123' }
    });
    expect(args).toEqual(['show', 'UI-123', '--json', '--include-dependents']);
  });

  test('fetchListForSubscription returns normalized items (Date.parse)', async () => {
    /** @type {import('vitest').Mock} */ (runBdJson).mockResolvedValue({
      code: 0,
      stdoutJson: [
        {
          id: 'A-1',
          updated_at: '2024-01-01T00:00:00.000Z',
          closed_at: null,
          extra: 'x'
        },
        {
          id: 'A-2',
          updated_at: '2024-01-01T00:00:01.000Z',
          closed_at: '2024-01-01T00:00:05.000Z'
        },
        { id: 3, updated_at: 'not-a-date' }
      ]
    });
    const res = await fetchListForSubscription({ type: 'all-issues' });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.items.length).toBe(3);
      expect(res.items[0]).toMatchObject({
        id: 'A-1',
        updated_at: Date.parse('2024-01-01T00:00:00.000Z'),
        closed_at: null
      });
      expect(res.items[1]).toMatchObject({
        id: 'A-2',
        updated_at: Date.parse('2024-01-01T00:00:01.000Z'),
        closed_at: Date.parse('2024-01-01T00:00:05.000Z')
      });
      // id coerced to string, closed_at defaults to null
      expect(res.items[2]).toMatchObject({
        id: '3',
        updated_at: 0,
        closed_at: null
      });
    }
  });

  test('forwards bd scheduling priority', async () => {
    /** @type {import('vitest').Mock} */ (runBdJson).mockResolvedValue({
      code: 0,
      stdoutJson: []
    });

    await fetchListForSubscription(
      { type: 'all-issues' },
      { cwd: '/workspace', priority: 'background' }
    );

    expect(runBdJson).toHaveBeenCalledWith(
      ['list', '--json', '--tree=false', '--limit', '0'],
      { cwd: '/workspace', priority: 'background' }
    );
  });

  test('filters tombstoned epics', async () => {
    /** @type {import('vitest').Mock} */ (runBdJson).mockResolvedValue({
      code: 0,
      stdoutJson: [
        {
          epic: {
            id: 'E-1',
            status: 'open',
            issue_type: 'epic',
            created_at: '2024-01-01T00:00:00.000Z',
            updated_at: '2024-01-01T00:00:00.000Z',
            closed_at: null
          },
          total_children: 1,
          closed_children: 0,
          eligible_for_close: false
        },
        {
          epic: {
            id: 'E-2',
            status: 'tombstone',
            issue_type: 'epic',
            created_at: '2024-01-01T00:00:00.000Z',
            updated_at: '2024-01-01T00:00:00.000Z',
            closed_at: null,
            deleted_at: '2024-02-01T00:00:00.000Z'
          },
          total_children: 0,
          closed_children: 0,
          eligible_for_close: false
        }
      ]
    });

    const res = await fetchListForSubscription({ type: 'epics' });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.items).toHaveLength(1);
      expect(res.items[0]).toMatchObject({
        id: 'E-1',
        status: 'open'
      });
    }
  });

  test('fetchListForSubscription surfaces bd error', async () => {
    /** @type {import('vitest').Mock} */ (runBdJson).mockResolvedValue({
      code: 2,
      stderr: 'boom'
    });
    const res = await fetchListForSubscription({ type: 'all-issues' });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('bd_error');
      expect(res.error.message).toContain('boom');
      expect(res.error.details && res.error.details.exit_code).toBe(2);
    }
  });

  test('fetchListForSubscription returns error for unknown type', async () => {
    const res = await fetchListForSubscription(
      /** @type {any} */ ({ type: 'unknown' })
    );
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.error.code).toBe('bad_request');
      expect(res.error.message).toMatch(/Unknown subscription type/);
    }
  });

  test('issue-detail fills labels, dependencies, claim times and tasks onto parent-child dependents', async () => {
    /** @type {import('vitest').Mock} */ (runBdJson)
      .mockResolvedValueOnce({
        code: 0,
        stdoutJson: {
          id: 'EP-1',
          title: 'Epic',
          dependents: [
            { id: 'EP-1.1', title: 'Slice', dependency_type: 'parent-child' },
            { id: 'X-9', title: 'Blocker', dependency_type: 'blocks' }
          ]
        }
      })
      .mockResolvedValueOnce({
        code: 0,
        stdoutJson: [
          { id: 'EP-1', title: 'Epic' },
          {
            id: 'EP-1.1',
            parent: 'EP-1',
            labels: ['wave-1', 'prd-206'],
            dependencies: [{ depends_on_id: 'EP-1.0', type: 'blocks' }],
            started_at: '2026-11-29T08:00:00Z',
            lease_expires_at: '2026-11-29T08:05:00Z'
          },
          { id: 'EP-1.1.1', parent: 'EP-1.1', title: 'Task', status: 'closed', notes: 'dropped' },
          { id: 'X-9', labels: ['other'] }
        ]
      });
    const res = await fetchListForSubscription({
      type: 'issue-detail',
      params: { id: 'EP-1' }
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(runBdJson).toHaveBeenNthCalledWith(
      2,
      ['list', '--json', '--tree=false', '--limit', '0', '--all'],
      expect.anything()
    );
    const deps = /** @type {any} */ (res.items[0]).dependents;
    expect(deps[0].labels).toEqual(['wave-1', 'prd-206']);
    expect(deps[0].dependencies).toEqual([{ depends_on_id: 'EP-1.0', type: 'blocks' }]);
    expect(deps[0].started_at).toBe('2026-11-29T08:00:00Z');
    expect(deps[0].lease_expires_at).toBe('2026-11-29T08:05:00Z');
    expect(deps[0].children).toEqual([
      { id: 'EP-1.1.1', title: 'Task', status: 'closed' }
    ]);
    expect(deps[1].labels).toBeUndefined();
    expect(deps[1].children).toBeUndefined();
  });

  test('list items get their epic from the whole graph, even when the list lacks it', async () => {
    /** @type {import('vitest').Mock} */ (runBdJson)
      .mockResolvedValueOnce({
        code: 0,
        stdoutJson: [
          { id: 'P.11.2', title: 'Task', status: 'closed', parent: 'P.11' },
          { id: 'X-1', title: 'Loose', status: 'closed' }
        ]
      })
      .mockResolvedValueOnce({
        code: 0,
        stdoutJson: [
          { id: 'P', title: 'Feature AB', issue_type: 'epic' },
          { id: 'P.11', title: 'Slice', parent: 'P' },
          { id: 'P.11.2', title: 'Task', parent: 'P.11' },
          { id: 'X-1', title: 'Loose' }
        ]
      });
    const res = await fetchListForSubscription({ type: 'closed-issues' });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const [task, loose] = /** @type {any[]} */ (res.items);
    expect(task.epic_id).toBe('P');
    expect(task.epic_title).toBe('Feature AB');
    expect(loose.epic_id).toBeUndefined();
  });

  test('issue-detail keeps dependents when the label lookup fails', async () => {
    /** @type {import('vitest').Mock} */ (runBdJson)
      .mockResolvedValueOnce({
        code: 0,
        stdoutJson: {
          id: 'EP-1',
          dependents: [{ id: 'EP-1.1', dependency_type: 'parent-child' }]
        }
      })
      .mockResolvedValueOnce({ code: 1, stderr: 'boom' });
    const res = await fetchListForSubscription({
      type: 'issue-detail',
      params: { id: 'EP-1' }
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(/** @type {any} */ (res.items[0]).dependents[0].labels).toBeUndefined();
  });
});
