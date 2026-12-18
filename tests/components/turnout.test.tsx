import {useState} from 'react';
import {describe, expect, it, vi} from 'vitest';
import {fireEvent, screen} from '@testing-library/react';
import type {ElectionYear} from '@/types';
import TurnoutDiagram from '@/components/TurnoutDiagram';
import {DEFAULT_TURNOUT_VIEW, type TurnoutView} from '@/components/turnoutView';
import {loadAllElections} from '@/data/loader';
import {en, renderWithLanguage} from './render';

const EMERALD = 'var(--c-turnout-valid)';
const AMBER = 'var(--c-turnout-blank)';
const RED = 'var(--c-turnout-invalid)';
const SLATE = 'var(--c-turnout-not-voted)';

/** The chart with its view kept in state, as the app keeps it. */
function Turnout({elections, view = DEFAULT_TURNOUT_VIEW, onViewChange}: Readonly<{
  elections: ElectionYear[];
  view?: TurnoutView;
  onViewChange?: (view: TurnoutView) => void;
}>) {
  const [shown, setShown] = useState(view);
  const changeView = (next: TurnoutView) => {
    setShown(next);
    onViewChange?.(next);
  };
  return <TurnoutDiagram elections={elections} view={shown} onViewChange={changeView}/>;
}

const segments = (container: HTMLElement, color: string) =>
  [...container.querySelectorAll<SVGRectElement>(`rect[fill="${color}"]`)];

describe('TurnoutDiagram', () => {
  it('shows a note without data', () => {
    renderWithLanguage(<Turnout elections={[]}/>);
    expect(screen.getByText(en('noTurnoutData'))).toBeTruthy();
  });

  it('stacks valid, blank, invalid votes and non-voters per election', () => {
    const elections = loadAllElections('nl');
    const {container} = renderWithLanguage(<Turnout elections={elections}/>);
    for (const color of [EMERALD, AMBER, RED, SLATE]) {
      expect(segments(container, color).length).toBeGreaterThan(0);
    }
    expect(screen.getByText(en('numberPeople'))).toBeTruthy();
  });

  it('switches to a percentage scale and hides categories', () => {
    const {container} = renderWithLanguage(<Turnout elections={loadAllElections('nl')}/>);
    fireEvent.click(screen.getByText(en('percentage')));
    expect(screen.getByText(en('pctOfElectorate'))).toBeTruthy();
    expect(screen.getAllByText('100%').length).toBeGreaterThan(0);

    for (const key of ['validVotes', 'blanco', 'invalid', 'didNotVote'] as const) {
      fireEvent.click(screen.getByText(en(key)));
    }
    expect(segments(container, EMERALD)).toHaveLength(0);
    expect(segments(container, SLATE)).toHaveLength(0);

    fireEvent.click(screen.getByText(en('validVotes')));
    fireEvent.click(screen.getByText(en('absolute')));
    expect(segments(container, EMERALD).length).toBeGreaterThan(0);
  });

  it('names each segment in its tooltip, and highlights the hovered bar', () => {
    const {container} = renderWithLanguage(<Turnout elections={loadAllElections('nl')}/>);
    // The latest election reports blank and invalid votes separately.
    const valid = segments(container, EMERALD).at(-1) as SVGRectElement;
    const bar = valid.closest('g') as SVGGElement;
    const title = (color: string) => bar.querySelector(`rect[fill="${color}"] > title`)?.textContent ?? '';

    expect(title(EMERALD)).toMatch(new RegExp(String.raw`^2025 ${en('election')}\n${en('electorate')}: [\d,]+\n`));
    expect(title(EMERALD)).toContain(en('validOfCast'));
    expect(title(AMBER)).toMatch(new RegExp(String.raw`\n${en('blanco')}: [\d,]+$`));
    expect(title(RED)).toMatch(new RegExp(String.raw`\n${en('invalid')}: [\d,]+$`));
    expect(title(SLATE)).toMatch(new RegExp(String.raw`\n${en('didNotVote')}: [\d,]+ \(`));

    fireEvent.mouseEnter(bar);
    const otherBar = segments(container, EMERALD)[0]?.closest('g') as SVGGElement;
    expect(otherBar.style.opacity).toBe('0.4');
    fireEvent.mouseLeave(bar);
    expect(otherBar.style.opacity).toBe('1');
  });

  it('marks the pressed scale and categories for assistive technology', () => {
    renderWithLanguage(<Turnout elections={loadAllElections('nl')}/>);
    const pressed = (key: Parameters<typeof en>[0]) => screen.getByText(en(key)).closest('button')?.getAttribute('aria-pressed');
    expect([pressed('absolute'), pressed('percentage'), pressed('validVotes')]).toEqual(['true', 'false', 'true']);
    fireEvent.click(screen.getByText(en('validVotes')));
    expect(pressed('validVotes')).toBe('false');
  });

  it('marks the line between voters and non-voters, with the turnout at it', () => {
    const {container} = renderWithLanguage(<Turnout elections={loadAllElections('nl')}/>);
    const bar = segments(container, SLATE).at(-1)?.closest('g') as SVGGElement;
    const notVoted = bar.querySelector(`rect[fill="${SLATE}"]`) as SVGRectElement;
    const boundary = bar.querySelector('line') as SVGLineElement;
    const notVotedBottom = Number(notVoted.getAttribute('y')) + Number(notVoted.getAttribute('height'));
    expect(Number(boundary.getAttribute('y1'))).toBeCloseTo(notVotedBottom);
    // Enough non-voters in 2025 for the label to sit inside their segment.
    const label = [...bar.querySelectorAll('text')].find((text) => text.textContent.endsWith('%')) as SVGTextElement;
    expect(label.getAttribute('fill')).toBe('var(--c-turnout-on-not-voted)');
  });

  it('rounds the ends of each bar only, not the segments in between', () => {
    const {container} = renderWithLanguage(<Turnout elections={loadAllElections('nl')}/>);
    expect(container.querySelectorAll('rect[rx]:not(clipPath rect)')).toHaveLength(0);
    const valid = segments(container, EMERALD)[0] as SVGRectElement;
    const clipId = /url\(#(.+)\)/.exec(valid.getAttribute('clip-path') ?? '')?.[1] ?? '';
    expect(container.querySelector(`clipPath[id="${clipId}"] rect`)?.getAttribute('rx')).toBe('2');
  });

  it('marks elections where blank and invalid votes were counted together', () => {
    const {container} = renderWithLanguage(<Turnout elections={loadAllElections('de')}/>);
    expect(screen.getByText(en('blancoBeforeNote'))).toBeTruthy();
    expect(container.querySelectorAll('pattern').length).toBeGreaterThan(0);
    const combined = segments(container, AMBER)[0] as SVGRectElement;
    expect(combined.querySelector('title')?.textContent).toContain(en('blancoInvalidCombined'));
  });

  it('starts with a given view and reports changes to it', () => {
    const onViewChange = vi.fn();
    const {container} = renderWithLanguage(
      <Turnout elections={loadAllElections('nl')} view={{scale: 'percentage', hidden: ['notVoted']}} onViewChange={onViewChange}/>
    );
    expect(screen.getByText(en('pctOfElectorate'))).toBeTruthy();
    expect(segments(container, SLATE)).toHaveLength(0);

    fireEvent.click(screen.getByText(en('didNotVote')));
    expect(onViewChange).toHaveBeenLastCalledWith({scale: 'percentage', hidden: []});
    fireEvent.click(screen.getByText(en('invalid')));
    expect(onViewChange).toHaveBeenLastCalledWith({scale: 'percentage', hidden: ['invalid']});
    fireEvent.click(screen.getByText(en('absolute')));
    expect(onViewChange).toHaveBeenLastCalledWith({scale: 'absolute', hidden: ['invalid']});
  });
});
