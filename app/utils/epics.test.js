import { describe, expect, test } from 'vitest';
import { cmpBeadId } from '../data/sort.js';
import { epicIdOf, epicTitleOf, groupByEpic, rootIdOf } from './epics.js';

const epic = {
  id: 'feat-ab',
  title: 'Feature AB',
  issue_type: 'epic'
};
const slice = {
  id: 'feat-ab.11',
  parent: 'feat-ab',
  issue_type: 'feature'
};
const task = {
  id: 'feat-ab.11.2',
  parent: 'feat-ab.11',
  issue_type: 'task'
};
const orphanTask = {
  id: 'feat-aa.10.21',
  parent: 'feat-aa.10',
  issue_type: 'task'
};
const loose = { id: 'misc-1', issue_type: 'task' };

/** @param {any[]} items */
const index = (items) => new Map(items.map((i) => [i.id, i]));

describe('utils/epics', () => {
  test('rootIdOf takes the part before the first dot', () => {
    expect(rootIdOf('feat-ab.11.2')).toBe('feat-ab');
    expect(rootIdOf('misc-1')).toBe('misc-1');
  });

  test('epicIdOf walks parents to the top, or falls back to the id root', () => {
    const by_id = index([epic, slice, task]);
    expect(epicIdOf(slice, by_id)).toBe('feat-ab');
    expect(epicIdOf(task, by_id)).toBe('feat-ab');
    expect(epicIdOf(orphanTask, by_id)).toBe('feat-aa');
    expect(epicIdOf(loose, by_id)).toBeNull();
    expect(epicIdOf(epic, by_id)).toBeNull();
    expect(epicIdOf(epic, by_id, { include_self: true })).toBe('feat-ab');
  });

  test('epicTitleOf uses the title when loaded, else the id', () => {
    const by_id = index([epic]);
    expect(epicTitleOf('feat-ab', by_id)).toBe('Feature AB');
    expect(epicTitleOf('feat-aa', by_id)).toBe('feat-aa');
  });

  test('groupByEpic orders epics by id, epic card in its own group, "No epic" last', () => {
    const by_id = index([epic, slice, task]);
    const groups = groupByEpic([loose, task, orphanTask, epic, slice], by_id);
    expect(
      groups.map((g) => [g.key, g.title, g.items.map((i) => i.id)])
    ).toEqual([
      ['feat-aa', 'feat-aa', ['feat-aa.10.21']],
      [
        'feat-ab',
        'Feature AB',
        ['feat-ab.11.2', 'feat-ab', 'feat-ab.11']
      ],
      ['', 'No epic', ['misc-1']]
    ]);
    expect(groupByEpic([loose], by_id)).toEqual([]);
  });

  test('cmpBeadId sorts hierarchical ids in natural order', () => {
    const ids = [
      'feat-ab.10',
      'feat-ab.9',
      'feat-ab.10.1',
      'feat-ab',
      'feat-aa.2'
    ]
      .map((id) => ({ id }))
      .sort(cmpBeadId)
      .map((x) => x.id);
    expect(ids).toEqual([
      'feat-aa.2',
      'feat-ab',
      'feat-ab.9',
      'feat-ab.10',
      'feat-ab.10.1'
    ]);
  });

  test('server-provided epic_id / epic_title win over the local guess', () => {
    const by_id = index([slice]);
    const sub = {
      id: 'feat-ab.11.2',
      parent: 'feat-ab.11',
      epic_id: 'feat-ab',
      epic_title: 'Feature AB'
    };
    expect(epicIdOf(sub, by_id)).toBe('feat-ab');
    expect(groupByEpic([sub], by_id)).toEqual([
      { key: 'feat-ab', title: 'Feature AB', items: [sub] }
    ]);
  });
});
