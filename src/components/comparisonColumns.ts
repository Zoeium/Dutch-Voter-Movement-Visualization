// The columns of the election comparison, shared by its table and its CSV export so both
// have the same columns, in the same order, with the same headings.
import type {ComparisonRow} from '@/data/loader';
import type {Language, TranslationKey} from '@/i18n';
import {formatElectionLabel} from '@/components/diagramUtils';

export type ComparisonColumnKey =
  | 'label'
  | 'votesA'
  | 'votesB'
  | 'voteChange'
  | 'shareA'
  | 'shareB'
  | 'shareChange'
  | 'seatsA'
  | 'seatsB'
  | 'seatChange';

export interface ComparisonColumn {
  key: ComparisonColumnKey;
  label: string;
}

/** The columns comparing election `yearA` with `yearB`, headed in the interface language. */
export function comparisonColumns(
  yearA: string,
  yearB: string,
  t: (key: TranslationKey) => string,
  lang: Language
): ComparisonColumn[] {
  const inA = (key: TranslationKey) => `${t(key)} (${formatElectionLabel(yearA, lang)})`;
  const inB = (key: TranslationKey) => `${t(key)} (${formatElectionLabel(yearB, lang)})`;
  return [
    {key: 'label', label: t('compareParty')},
    {key: 'votesA', label: inA('compareVotes')},
    {key: 'votesB', label: inB('compareVotes')},
    {key: 'voteChange', label: t('compareVoteChange')},
    {key: 'shareA', label: inA('compareVoteShare')},
    {key: 'shareB', label: inB('compareVoteShare')},
    {key: 'shareChange', label: t('compareShareChange')},
    {key: 'seatsA', label: inA('compareSeats')},
    {key: 'seatsB', label: inB('compareSeats')},
    {key: 'seatChange', label: t('compareSeatChange')},
  ];
}

const SHARES: ReadonlySet<ComparisonColumnKey> = new Set(['shareA', 'shareB', 'shareChange']);

/**
 * The comparison as the headings and rows of a CSV file: shares in per cent with one
 * decimal, as the table shows them, and an empty cell where there are no seats.
 */
export function comparisonCsv(
  columns: readonly ComparisonColumn[],
  rows: readonly ComparisonRow[]
): {headers: string[]; rows: (string | number)[][]} {
  const cell = (row: ComparisonRow, key: ComparisonColumnKey): string | number => {
    const value = row[key];
    if (value === null) return '';
    return typeof value === 'number' && SHARES.has(key) ? value.toFixed(1) : value;
  };
  return {
    headers: columns.map((column) => column.label),
    rows: rows.map((row) => columns.map((column) => cell(row, column.key))),
  };
}
