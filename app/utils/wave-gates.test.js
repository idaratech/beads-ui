import { describe, expect, test } from 'vitest';
import { blockersOf, isGateItem, waveGate } from './wave-gates.js';

/** @param {any[]} items */
const index = (items) => new Map(items.map((i) => [i.id, i]));

const contract = { id: 'P.8', status: 'closed', labels: ['wave-0'] };
const editSlice = {
  id: 'P.9',
  status: 'in_progress',
  labels: ['wave-1'],
  dependencies: [{ depends_on_id: 'P.8', type: 'blocks' }]
};
const querySlice = {
  id: 'P.10',
  status: 'open',
  labels: ['wave-1'],
  dependencies: [
    { depends_on_id: 'P', type: 'parent-child' },
    { depends_on_id: 'P.8', type: 'blocks' }
  ]
};
const lane = {
  id: 'P.12',
  status: 'open',
  labels: ['wave-1'],
  dependencies: [{ depends_on_id: 'P.9', type: 'blocks' }]
};
const integrate = {
  id: 'P.13',
  title: 'Integrate wave 1',
  status: 'open',
  labels: ['wave-1'],
  dependencies: [
    { depends_on_id: 'P.9', type: 'blocks' },
    { depends_on_id: 'P.10', type: 'blocks' }
  ]
};
const all = [contract, editSlice, querySlice, lane, integrate];

describe('utils/wave-gates', () => {
  test('isGateItem matches the gate label or an "Integrate wave" title', () => {
    expect(isGateItem(integrate)).toBe(true);
    expect(isGateItem({ id: 'x', labels: ['gate'] })).toBe(true);
    expect(isGateItem(editSlice)).toBe(false);
  });

  test('blockersOf keeps open blocks targets only', () => {
    const by_id = index(all);
    expect(blockersOf(querySlice, by_id)).toEqual([]);
    expect(blockersOf(lane, by_id).map((b) => b.id)).toEqual(['P.9']);
    expect(blockersOf(integrate, by_id).map((b) => b.id)).toEqual([
      'P.9',
      'P.10'
    ]);
    expect(
      blockersOf(
        {
          id: 'z',
          dependencies: [{ depends_on_id: 'missing', type: 'blocks' }]
        },
        by_id
      )
    ).toEqual([]);
  });

  test('waveGate splits a wave and reports its gate', () => {
    const g = waveGate([editSlice, querySlice, lane, integrate], index(all));
    expect(g.in_progress.map((i) => i.id)).toEqual(['P.9']);
    expect(g.ready.map((i) => i.id)).toEqual(['P.10']);
    expect(g.blocked.map((b) => b.issue.id)).toEqual(['P.12']);
    expect(g.gate && g.gate.issue.id).toBe('P.13');
    expect(g.gate && g.gate.closed).toBe(false);
    expect(g.gate && g.gate.blockers.map((b) => b.id)).toEqual(['P.9', 'P.10']);
  });

  test('a closed gate means the wave is integrated', () => {
    const done = { ...integrate, status: 'closed' };
    const g = waveGate([{ ...editSlice, status: 'closed' }, done], index(all));
    expect(g.gate && g.gate.closed).toBe(true);
    expect(g.ready).toEqual([]);
    expect(g.in_progress).toEqual([]);
  });
});
