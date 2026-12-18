// What the views read and keep: the country's data, and each view's own settings. The
// dashboard keeps the settings of every view, so they survive a tab switch, and puts those
// of the view shown in the URL (src/views/registry.ts).
import type {SortMode} from '@/components/AlluvialDiagram';
import type {CoalitionSelection} from '@/components/CoalitionExplorer';
import type {TurnoutView} from '@/components/turnoutView';
import {defaultRange} from '@/components/diagramUtils';
import type {CoalitionData, ElectionYear, PartyInfo} from '@/types';

/** A country's data as the views read it. */
export interface CountryData {
  /** Its parties, with non-voters and other parties named in the interface language. */
  parties: PartyInfo[];
  /** The elections with voter movements to or from them, for the flow view. */
  flowElections: ElectionYear[];
  /** Every election with vote totals. */
  elections: ElectionYear[];
  /** Its cabinets, in inauguration order. */
  coalitions: CoalitionData[];
}

/** The first and the last of a run of elections or cabinets, by index. */
export interface IndexRange {
  start: number;
  end: number;
}

export interface FlowSettings {
  range: IndexRange;
  /** The party chosen to filter the flows on; see activeFlowParty. */
  party: string | null;
  sort: SortMode;
}

export interface TurnoutSettings {
  range: IndexRange;
  view: TurnoutView;
}

export interface CompareSettings {
  yearA: string;
  yearB: string;
}

/** Each view's settings, by the view's key. */
export interface ViewSettings {
  alluvial: FlowSettings;
  /** The cabinets shown. */
  parliament: IndexRange;
  turnout: TurnoutSettings;
  compare: CompareSettings;
  /** The election and parties chosen, once any are. */
  coalition: CoalitionSelection | undefined;
}

/** A view of a country's data; also its tab's value in the URL. */
export type ViewKey = keyof ViewSettings;

/** What a view gets: the data, its settings and the way to change them. */
export interface ViewProps<K extends ViewKey> {
  data: CountryData;
  settings: ViewSettings[K];
  onChange: (settings: ViewSettings[K]) => void;
}

/** A URL value when it is one of `allowed`, else `fallback`. */
export function pickOption<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return allowed.find((option) => option === value) ?? fallback;
}

/**
 * A range over `count` items from the URL parameters `startKey` and `endKey`, kept within
 * the items; where the URL has no valid index, the default range of every view: the last ten.
 */
export function readRange(params: URLSearchParams, startKey: string, endKey: string, count: number): IndexRange {
  const fallback = defaultRange(count);
  const readIndex = (key: string, defaultIndex: number): number => {
    if (!params.has(key)) return defaultIndex;
    const value = Number(params.get(key));
    return Number.isInteger(value) ? Math.max(0, Math.min(fallback.end, value)) : defaultIndex;
  };
  const start = readIndex(startKey, fallback.start);
  return {start, end: Math.max(start, readIndex(endKey, fallback.end))};
}

/** The parties with voter movements in `elections`, by name. */
export function flowParties(elections: ElectionYear[], parties: PartyInfo[]): PartyInfo[] {
  const moving = new Set(elections.flatMap((election) => election.movements.map((movement) => movement.party)));
  return parties
    .filter((party) => moving.has(party.party))
    .toSorted((a, b) => a.display_name.localeCompare(b.display_name));
}

/**
 * The party the flows are filtered on: the one chosen, while it has voter movements in the
 * range (`available`). A party from the URL, or one without movements in the range, has no
 * filter button, so it must not silently filter the diagram. The choice is kept, so it
 * applies again once the range includes the party.
 */
export function activeFlowParty(chosen: string | null, available: readonly PartyInfo[]): string | null {
  return chosen && available.some((party) => party.party === chosen) ? chosen : null;
}
