import {describe, expect, it} from 'vitest';
import {defaultRange} from '@/components/diagramUtils';
import {
  buildLineageRibbons,
  buildParliamentLayout,
  collectMergeLineage,
  fitBlockLabel,
  LABEL_SPACE,
  legendLayout,
  measureLabel,
  truncateToWidth,
  type LineageRibbon,
  type PartyBlock,
} from '@/components/parliamentLayout';
import {loadCoalitions, loadCountries, loadParties} from '@/data/loader';

// Outside a browser there is no canvas: text is measured at 0.6em per character.
const NOW = Date.parse('2026-12-06T12:00:00Z');

function layoutOf(country: string, range?: {start: number; end: number}) {
  const coalitions = loadCoalitions(country);
  const {start, end} = range ?? defaultRange(coalitions.length);
  const layout = buildParliamentLayout(coalitions, loadParties(country), start, end, NOW);
  const ribbons = buildLineageRibbons(layout.edges, layout.mergeEdges, layout.splitEdges, () => undefined);
  return {coalitions, layout, ribbons};
}

const block = (party: string, columnIndex: number): PartyBlock => ({
  party,
  canonical: party,
  displayName: party,
  color: '#000000',
  seats: 1,
  role: 'opposition',
  columnIndex,
  height: 10,
  width: 10,
  x: 0,
  y: 0,
});

describe('parliament layout', () => {
  it('places a column per cabinet of the range, left to right', () => {
    const {coalitions, layout} = layoutOf('nl', {start: 3, end: 7});
    expect(layout.columns.map((column) => column.coalition)).toEqual(coalitions.slice(3, 8));
    const lefts = layout.columns.map((column) => column.x);
    expect(lefts[0]).toBe(LABEL_SPACE);
    expect(lefts).toEqual(lefts.toSorted((a, b) => a - b));
    expect(layout.svgHeight).toBeGreaterThan(0);
  });

  it('draws no split into the first column, so no party there keeps room for one', () => {
    for (const {id} of loadCountries()) {
      if (loadCoalitions(id).length === 0) continue;
      expect(layoutOf(id).layout.splitEdges.filter((edge) => edge.to.columnIndex === 0)).toEqual([]);
    }
    // The PRG split off from the Radicals before Valls II. Shown from Valls II on, the
    // Radicals' own ribbon used to cover a third of their block, leaving room for the split.
    const valls = loadCoalitions('fr').findIndex((coalition) => coalition.name === 'Valls II');
    const {ribbons} = layoutOf('fr', {start: valls, end: valls + 1});
    const radicals = ribbons.filter((ribbon) => ribbon.from.columnIndex === 0 && ribbon.from.party === 'rad');
    expect(radicals.map((ribbon) => ribbon.kind)).toEqual(['continuity']);
    const own = radicals[0] as LineageRibbon;
    expect([own.sourceYTop, own.sourceYBottom]).toEqual([own.from.y, own.from.y + own.from.height]);
  });
});

describe('merge lineage', () => {
  it('follows mergers both ways, but not to the other parties of a merger', () => {
    const [ppr, psp, gl, glPvda] = [block('ppr', 0), block('psp', 0), block('gl', 1), block('gl_pvda', 2)];
    const edges = [{from: ppr, to: gl}, {from: psp, to: gl}, {from: gl, to: glPvda}];
    expect(collectMergeLineage(null, edges)).toBeNull();
    expect(collectMergeLineage('ppr', edges)).toEqual(new Set(['ppr', 'gl', 'gl_pvda']));
    expect(collectMergeLineage('gl', edges)).toEqual(new Set(['gl', 'ppr', 'psp', 'gl_pvda']));
  });
});

describe('labels', () => {
  it('measures text at 0.6em per character without a canvas', () => {
    expect(measureLabel('abcde', 10)).toBe(30);
  });

  it('shortens text with an ellipsis until it fits', () => {
    expect(truncateToWidth('Partij van de Arbeid', 10, 1000)).toBe('Partij van de Arbeid');
    const short = truncateToWidth('Partij van de Arbeid', 10, 60);
    expect(short.endsWith('…')).toBe(true);
    expect(measureLabel(short, 10)).toBeLessThanOrEqual(60);
  });

  it('puts the name and seats on one line, on two lines or shortened, as the block allows', () => {
    expect(fitBlockLabel('VVD', 34, 40, 200).lines).toEqual(['VVD (34)']);
    expect(fitBlockLabel('Christen-Democratisch Appèl', 34, 60, 80).lines).toHaveLength(2);
    const [line = ''] = fitBlockLabel('Christen-Democratisch Appèl', 34, 12, 80).lines;
    expect(line).toMatch(/… \(34\)$/);
  });

  it('places the legend items after each other, and is at least as wide as they are', () => {
    const legend = legendLayout('Tolerating party', 'Coalition above, opposition below', 'Election');
    expect(legend.rolesX).toBeGreaterThan(measureLabel('Tolerating party', 10, 400));
    expect(legend.width).toBeGreaterThan(legend.rolesX + measureLabel('Coalition above, opposition below', 10, 400));
  });
});
