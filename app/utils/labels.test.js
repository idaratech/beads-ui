import { describe, expect, test } from 'vitest';
import {
  collectLabels,
  collectWaves,
  groupByWave,
  isWaveLabel,
  normalizeLabelFilters,
  sameLabelFilters,
  waveLabels,
  waveText
} from './labels.js';

describe('utils/labels', () => {
  test('normalizeLabelFilters keeps distinct non-empty strings', () => {
    expect(normalizeLabelFilters(['wave-1', ' wave-1 ', '', 3, null])).toEqual(
      ['wave-1']
    );
  });

  test('normalizeLabelFilters degrades non-arrays to no filter', () => {
    expect(normalizeLabelFilters('wave-1')).toEqual([]);
    expect(normalizeLabelFilters(undefined)).toEqual([]);
  });

  test('sameLabelFilters ignores order', () => {
    expect(sameLabelFilters(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameLabelFilters(['a'], ['a', 'b'])).toBe(false);
  });

  test('collectLabels returns sorted distinct labels', () => {
    expect(
      collectLabels([
        { labels: ['wave-2', 'prd-206'] },
        { labels: ['wave-1'] },
        { labels: ['prd-206'] },
        {}
      ])
    ).toEqual(['prd-206', 'wave-1', 'wave-2']);
  });

  test('wave helpers recognise, render and order wave labels', () => {
    expect(isWaveLabel('wave-1')).toBe(true);
    expect(isWaveLabel('prd-206')).toBe(false);
    expect(waveText('wave-10')).toBe('W10');
    expect(waveLabels({ labels: ['prd-206', 'wave-2'] })).toEqual(['wave-2']);
    expect(
      collectWaves([
        { labels: ['wave-10'] },
        { labels: ['wave-2', 'prd-206'] },
        { labels: ['wave-1'] }
      ])
    ).toEqual(['wave-1', 'wave-2', 'wave-10']);
  });

  test('groupByWave orders waves by number and puts unlabelled issues last', () => {
    const groups = groupByWave([
      { id: 'a', labels: ['wave-10'], status: 'open' },
      { id: 'b', labels: ['qa'], status: 'closed' },
      { id: 'c', labels: ['wave-2'], status: 'closed' },
      { id: 'd', labels: ['wave-2'], status: 'open' }
    ]);
    expect(
      groups.map((g) => [
        g.key,
        g.text,
        g.items.map((i) => i.id),
        g.closed,
        g.total
      ])
    ).toEqual([
      ['wave-2', 'W2', ['c', 'd'], 1, 2],
      ['wave-10', 'W10', ['a'], 0, 1],
      ['', 'No wave', ['b'], 1, 1]
    ]);
  });

  test('groupByWave puts an issue with several waves in its lowest wave', () => {
    const groups = groupByWave([
      { id: 'a', labels: ['wave-3', 'wave-1'] },
      { id: 'b', labels: ['wave-3'] }
    ]);
    expect(groups.map((g) => [g.key, g.items.map((i) => i.id)])).toEqual([
      ['wave-1', ['a']],
      ['wave-3', ['b']]
    ]);
  });

  test('groupByWave returns no groups when nothing has a wave label', () => {
    expect(groupByWave([{ id: 'a', labels: ['qa'] }, { id: 'b' }])).toEqual([]);
  });
});
