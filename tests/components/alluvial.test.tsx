import {beforeAll, describe, expect, it, vi} from 'vitest';
import {act, fireEvent, screen} from '@testing-library/react';
import AlluvialDiagram from '@/components/AlluvialDiagram';
import {buildMultiElectionFlows, getPartyDisplayName, loadElections, loadParties} from '@/data/loader';
import {formatElectionLabel} from '@/components/diagramUtils';
import {addAppStylesheet, fillOpacity, renderWithLanguage} from './render';
import {resizeAll} from './setup';

const elections = loadElections('nl');
const parties = loadParties('nl');
const labels = elections.map((election) => formatElectionLabel(election.year));

function renderFlows(selectedParty: string | null = null, sortMode?: 'votes' | 'alphabetical') {
  const {nodes, links} = buildMultiElectionFlows(elections, parties, selectedParty);
  return renderWithLanguage(
    <AlluvialDiagram nodes={nodes} links={links} electionLabels={labels} selectedParty={selectedParty} sortMode={sortMode}/>
  );
}

/** Party labels of the first column, top to bottom. */
function firstColumnLabels(container: HTMLElement): string[] {
  const nodes = [...container.querySelectorAll('rect[height]')]
    .filter((rect) => rect.getAttribute('width') === '16')
    .map((rect) => ({x: Number(rect.getAttribute('x')), y: Number(rect.getAttribute('y')), label: rect.nextElementSibling?.textContent ?? ''}));
  const firstX = Math.min(...nodes.map((node) => node.x));
  return nodes.filter((node) => node.x === firstX).sort((a, b) => a.y - b.y).map((node) => node.label);
}

describe('AlluvialDiagram', () => {
  beforeAll(addAppStylesheet);

  it('draws a column per election with ribbons between them', () => {
    const {container} = renderFlows();
    for (const label of labels) expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    expect(container.querySelectorAll('path').length).toBeGreaterThan(20);
    expect(container.querySelectorAll('linearGradient').length).toBeGreaterThan(20);
  });

  it('puts non-voters and other parties at the bottom, the rest by votes or by name', () => {
    const byVotes = firstColumnLabels(renderFlows().container);
    expect(byVotes.at(-1)).toBe(getPartyDisplayName('not_voted', parties));
    const {container} = renderFlows(null, 'alphabetical');
    const byName = firstColumnLabels(container).slice(0, -2);
    expect(byName).toEqual(byName.toSorted((a, b) => a.localeCompare(b)));
  });

  it('puts the selected party at the top', () => {
    const {container} = renderFlows('vvd');
    expect(firstColumnLabels(container)[0]).toBe('VVD');
  });

  it('names the votes of each party and flow in its tooltip, and highlights the hovered ones', () => {
    const {container} = renderFlows();
    const node = container.querySelector('rect[width="16"]') as Element;
    expect(node.querySelector('title')?.textContent).toMatch(/^.+: [\d,]+ votes$/);
    const ribbon = container.querySelector('path') as SVGPathElement;
    expect(ribbon.querySelector('title')?.textContent).toMatch(/^.+ → .+: [\d,]+ votes$/);
    expect(fillOpacity(ribbon)).toBe('0.35');

    fireEvent.mouseEnter(node);
    const faded = [...container.querySelectorAll('rect[width="16"]')].filter((rect) => fillOpacity(rect) === '0.3');
    expect(faded.length).toBeGreaterThan(0);
    fireEvent.mouseLeave(node);

    fireEvent.mouseEnter(ribbon);
    expect(fillOpacity(ribbon)).toBe('0.7');
    fireEvent.mouseLeave(ribbon);
    expect(fillOpacity(ribbon)).toBe('0.35');
  });

  it('draws every node at least one label line tall, so neighbouring labels do not overlap', () => {
    const {container} = renderFlows('d66');
    const heights = [...container.querySelectorAll('rect[width="16"]')].map((rect) => Number(rect.getAttribute('height')));
    expect(Math.min(...heights)).toBeGreaterThanOrEqual(14);
    // The labels carry a halo in the card colour, drawn behind the text.
    const label = container.querySelector('rect[width="16"] + text') as SVGTextElement;
    expect(label.getAttribute('paint-order')).toBe('stroke');
  });

  it('highlights the hovered party in every column, and a hovered ribbon against the rest', () => {
    const {container} = renderFlows();
    const nodes = [...container.querySelectorAll('rect[width="16"]')];
    const d66 = nodes.filter((rect) => rect.nextElementSibling?.textContent === 'D66');
    expect(d66).toHaveLength(labels.length);
    const ribbons = [...container.querySelectorAll('path')];
    fireEvent.mouseEnter(d66[0] as Element);
    expect(d66.every((rect) => fillOpacity(rect) === '1')).toBe(true);
    // The flows of D66 stay as they are; the others nearly disappear.
    const isD66Flow = (path: Element) => {
      const [from = '', to = ''] = (path.querySelector('title')?.textContent ?? '').split(/ → |: /);
      return from === 'D66' || to === 'D66';
    };
    expect(new Set(ribbons.filter(isD66Flow).map(fillOpacity))).toEqual(new Set(['0.35']));
    expect(new Set(ribbons.filter((path) => !isD66Flow(path)).map(fillOpacity))).toEqual(new Set(['0.06']));
    fireEvent.mouseLeave(d66[0] as Element);

    fireEvent.mouseEnter(ribbons[0] as Element);
    expect(fillOpacity(ribbons[1] as Element)).toBe('0.15');
  });

  it('follows the width of its container', () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      callback(0);
      return 1;
    });
    const {container} = renderFlows();
    act(() => resizeAll(1800));
    expect(container.querySelector('svg')?.getAttribute('viewBox')).toMatch(/^0 0 1800 /);
  });
});
