// The views of a country's data, one entry each: its tab and card on the front page, its
// heading, how its settings go into the URL and come back, and the component that shows it.
// A new view needs its settings (src/views/settings.ts), its component (src/views/tabs.tsx),
// an entry here and in readViewSettings, and its texts (src/i18n.ts). Links that were
// shared keep working only while the keys of the views and of their URL parameters stay.
import type {ComponentType} from 'react';
import {ArrowLeftRight, BarChart3, Handshake, Landmark, Shuffle, type LucideIcon} from 'lucide-react';
import type {SortMode} from '@/components/AlluvialDiagram';
import {DEFAULT_TURNOUT_VIEW, SEGMENT_KINDS, type ScaleMode} from '@/components/turnoutView';
import {comparisonColumns, comparisonCsv} from '@/components/comparisonColumns';
import {sliceByIndexRange} from '@/components/diagramUtils';
import {buildComparison} from '@/data/loader';
import type {Language, TranslationKey} from '@/i18n';
import type {UrlState} from '@/utils/export';
import {CoalitionTab, CompareTab, FlowTab, ParliamentTab, TurnoutTab} from '@/views/tabs';
import {
  activeFlowParty,
  flowParties,
  pickOption,
  readRange,
  type CountryData,
  type ViewKey,
  type ViewProps,
  type ViewSettings,
} from '@/views/settings';

/** A table to download as CSV: its headings and rows. */
export interface Table {
  headers: string[];
  rows: (string | number)[][];
}

export interface ViewDefinition<K extends ViewKey> {
  /** The text of its tab, and the title of its card on the front page. */
  label: TranslationKey;
  /** The text of its card on the front page. */
  summary: TranslationKey;
  /** Its heading and the introduction below it. */
  title: TranslationKey;
  description: TranslationKey;
  icon: LucideIcon;
  Component: ComponentType<ViewProps<K>>;
  /** Its settings from the URL: what the URL lacks or gets wrong keeps the default. */
  read: (params: URLSearchParams, data: CountryData) => ViewSettings[K];
  /** Its settings as URL parameters, in their order in the URL; null or '' is left out. */
  write: (settings: ViewSettings[K], data: CountryData) => UrlState;
  /** Whether the country has data for the view; without, it has no tab. Every country has by default. */
  available?: (data: CountryData) => boolean;
  /**
   * For a view that exports its data as CSV instead of its chart as SVG: the table, or
   * null when it has no rows.
   */
  table?: (settings: ViewSettings[K], data: CountryData, t: (key: TranslationKey) => string, lang: Language) => Table | null;
}

const SORT_MODES: readonly SortMode[] = ['votes', 'alphabetical'];
const SCALE_MODES: readonly ScaleMode[] = ['absolute', 'percentage'];

/** Every view, in the order of the tabs. */
export const VIEWS: {readonly [K in ViewKey]: ViewDefinition<K>} = {
  alluvial: {
    label: 'tabAlluvial',
    summary: 'homeAlluvial',
    title: 'alluvialTitle',
    description: 'alluvialDescription',
    icon: Shuffle,
    Component: FlowTab,
    read: (params, data) => ({
      range: readRange(params, 'ys', 'ye', data.flowElections.length),
      party: params.get('party') || null,
      sort: pickOption(params.get('sort'), SORT_MODES, 'votes'),
    }),
    write: ({range, party, sort}, data) => ({
      ys: range.start,
      ye: range.end,
      // Only the party the flows are filtered on: one without movements in the range is not.
      party: activeFlowParty(party, flowParties(sliceByIndexRange(data.flowElections, range.start, range.end), data.parties)),
      sort,
    }),
    // Without voter movements between two elections there are no flows to show.
    available: (data) => data.flowElections.length >= 2,
  },
  parliament: {
    label: 'tabParliament',
    summary: 'homeParliament',
    title: 'parliamentTitle',
    description: 'parliamentDescription',
    icon: Landmark,
    Component: ParliamentTab,
    read: (params, data) => readRange(params, 'ps', 'pe', data.coalitions.length),
    write: ({start, end}) => ({ps: start, pe: end}),
  },
  turnout: {
    label: 'tabTurnout',
    summary: 'homeTurnout',
    title: 'turnoutTitle',
    description: 'turnoutDescription',
    icon: BarChart3,
    Component: TurnoutTab,
    read: (params, data) => {
      const hidden = (params.get('hide') ?? '').split(',');
      return {
        range: readRange(params, 'tys', 'tye', data.elections.length),
        view: {
          scale: pickOption(params.get('scale'), SCALE_MODES, DEFAULT_TURNOUT_VIEW.scale),
          hidden: SEGMENT_KINDS.filter((segment) => hidden.includes(segment)),
        },
      };
    },
    write: ({range, view}) => ({
      tys: range.start,
      tye: range.end,
      scale: view.scale === DEFAULT_TURNOUT_VIEW.scale ? null : view.scale,
      hide: view.hidden.join(','),
    }),
  },
  compare: {
    label: 'tabCompare',
    summary: 'homeCompare',
    title: 'compareTitle',
    description: 'compareDescription',
    icon: ArrowLeftRight,
    Component: CompareTab,
    // By default the last election, compared with the one before it.
    read: (params, data) => {
      const years = data.elections.map((election) => election.year);
      return {
        yearA: pickOption(params.get('cmpA'), years, years[Math.max(0, years.length - 2)] ?? ''),
        yearB: pickOption(params.get('cmpB'), years, years.at(-1) ?? ''),
      };
    },
    write: ({yearA, yearB}) => ({cmpA: yearA, cmpB: yearB}),
    // The comparison, with its headings in the interface language.
    table: ({yearA, yearB}, data, t, lang) => {
      const {rows} = buildComparison(data.elections, yearA, yearB, data.coalitions, data.parties);
      return rows.length === 0 ? null : comparisonCsv(comparisonColumns(yearA, yearB, t, lang), rows);
    },
  },
  coalition: {
    label: 'tabCoalition',
    summary: 'homeCoalition',
    title: 'coalitionExplTitle',
    description: 'coalitionExplDescription',
    icon: Handshake,
    Component: CoalitionTab,
    read: (params) => {
      const year = params.get('cy');
      return year ? {year, parties: (params.get('cp') ?? '').split(',').filter(Boolean)} : undefined;
    },
    write: (selection) => ({cy: selection?.year ?? null, cp: selection?.parties.join(',') ?? null}),
  },
};

/** The keys of the views, in the order of the tabs. */
export const VIEW_KEYS = Object.keys(VIEWS) as readonly ViewKey[];

/** Shown instead of a view the country has no data for: every country has vote totals. */
export const FALLBACK_VIEW: ViewKey = 'turnout';

/** The views the country has data for, in the order of the tabs. */
export function availableViews(data: CountryData): ViewKey[] {
  return VIEW_KEYS.filter((key) => VIEWS[key].available?.(data) ?? true);
}

/** Every view's settings from the URL. */
export function readViewSettings(params: URLSearchParams, data: CountryData): ViewSettings {
  const read = <K extends ViewKey>(key: K): ViewSettings[K] => VIEWS[key].read(params, data);
  return {
    alluvial: read('alluvial'),
    parliament: read('parliament'),
    turnout: read('turnout'),
    compare: read('compare'),
    coalition: read('coalition'),
  };
}

/** A view's settings as URL parameters. */
export function viewUrlState<K extends ViewKey>(key: K, settings: ViewSettings[K], data: CountryData): UrlState {
  return VIEWS[key].write(settings, data);
}

/** Whether a view exports its data as a table rather than its chart. */
export function exportsTable(key: ViewKey): boolean {
  return VIEWS[key].table !== undefined;
}

/** The table a view exports: null when it has no rows, or when the view exports its chart. */
export function viewTable<K extends ViewKey>(
  key: K,
  settings: ViewSettings[K],
  data: CountryData,
  t: (key: TranslationKey) => string,
  lang: Language
): Table | null {
  return VIEWS[key].table?.(settings, data, t, lang) ?? null;
}
