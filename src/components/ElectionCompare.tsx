import {useMemo, useState} from 'react';
import {ArrowUp, ArrowDown, ArrowDownUp, Minus} from 'lucide-react';
import type {CoalitionData, ElectionYear, PartyInfo} from '@/types';
import {buildComparison, type ComparisonRow} from '@/data/loader';
import {EmptyState, Panel} from '@/components/shared';
import {Dropdown} from '@/components/Dropdown';
import {
  formatElectionLabel,
  formatNumber,
  formatPct,
  formatSignedNumber,
  formatSignedPP,
} from '@/components/diagramUtils';
import {useI18n} from '@/i18n';
import {comparisonColumns, type ComparisonColumnKey} from '@/components/comparisonColumns';

interface ElectionCompareProps {
  elections: ElectionYear[];
  coalitions: CoalitionData[];
  parties: PartyInfo[];
  yearA: string;
  yearB: string;
  onYearAChange: (year: string) => void;
  onYearBChange: (year: string) => void;
}

type SortKey = ComparisonColumnKey;

function ChangeIcon({value}: Readonly<{ value: number }>) {
  if (value > 0) return <ArrowUp className="w-3.5 h-3.5 text-app-good"/>;
  if (value < 0) return <ArrowDown className="w-3.5 h-3.5 text-app-bad"/>;
  return <Minus className="w-3.5 h-3.5 text-app-subtle"/>;
}

/** Text colour for a change: green for a gain, red for a loss, muted for none. */
function changeClass(value: number): string {
  if (value > 0) return 'text-app-good';
  if (value < 0) return 'text-app-bad';
  return 'text-app-subtle';
}

/** A change with its arrow, coloured as a gain or a loss; a dash when there is none to show. */
function ChangeCell({value, format}: Readonly<{ value: number | null; format: (value: number) => string }>) {
  return (
    <td className="text-right py-2 px-3">
      {value === null ? (
        <span className="text-app-subtle">—</span>
      ) : (
        <span className="inline-flex items-center gap-1 font-medium">
          <ChangeIcon value={value}/>
          <span className={changeClass(value)}>{format(value)}</span>
        </span>
      )}
    </td>
  );
}

/** The parties whose vote share changed most one way, with the change. */
function MoverList({title, rows}: Readonly<{ title: string; rows: ComparisonRow[] }>) {
  if (rows.length === 0) return null;
  return (
    <Panel>
      <h3 className="text-sm font-semibold text-app-heading mb-3">{title}</h3>
      <div className="space-y-2">
        {rows.map((r) => (
          <div key={r.partyId} className="flex items-center justify-between text-sm">
            <div className="flex items-center gap-2">
              <span className="w-3 h-3 rounded-full" style={{backgroundColor: r.color}}/>
              <span className="text-app-text">{r.label}</span>
            </div>
            <span className={`font-semibold ${changeClass(r.shareChange)}`}>{formatSignedPP(r.shareChange)}</span>
          </div>
        ))}
      </div>
    </Panel>
  );
}

type SortDirection = 'asc' | 'desc';

// The party column stays in view while the table scrolls sideways on narrow screens.
const STICKY_COLUMN = 'sticky left-0 z-10 bg-app-card';
// The party column is left-aligned, the numbers right-aligned.
const PARTY_HEADER = `text-left ${STICKY_COLUMN}`;

function ariaSort(isSorted: boolean, direction: SortDirection): 'ascending' | 'descending' | 'none' {
  if (!isSorted) return 'none';
  return direction === 'asc' ? 'ascending' : 'descending';
}

function SortIcon({isSorted, direction}: Readonly<{ isSorted: boolean; direction: SortDirection }>) {
  if (!isSorted) return <ArrowDownUp className="w-3.5 h-3.5 opacity-40"/>;
  return direction === 'asc' ? <ArrowUp className="w-3.5 h-3.5"/> : <ArrowDown className="w-3.5 h-3.5"/>;
}

export default function ElectionCompare({elections, coalitions, parties, yearA, yearB, onYearAChange, onYearBChange}: Readonly<ElectionCompareProps>) {
  const {lang, t} = useI18n();
  const [sortKey, setSortKey] = useState<SortKey>('voteChange');
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc');
  // Newest first, as in every election list of the app.
  const years = elections.map((e) => e.year).toReversed();

  const {rows, totals} = useMemo(
    () => buildComparison(elections, yearA, yearB, coalitions, parties),
    [elections, coalitions, parties, yearA, yearB]
  );

  const isSameYear = yearA === yearB;
  let emptyMessage: string | null = null;
  if (isSameYear) emptyMessage = t('compareSameElection');
  else if (rows.length === 0) emptyMessage = t('compareSelectTwo');

  const biggestGainers = useMemo(
    () => rows.filter((r) => r.shareChange > 0).sort((a, b) => b.shareChange - a.shareChange).slice(0, 3),
    [rows]
  );
  const biggestLosers = useMemo(
    () => rows.filter((r) => r.shareChange < 0).sort((a, b) => a.shareChange - b.shareChange).slice(0, 3),
    [rows]
  );
  const sortedRows = useMemo(() => [...rows].sort((a, b) => {
    const left = a[sortKey];
    const right = b[sortKey];
    if (left === null || right === null) {
      if (left !== right) return left === null ? 1 : -1;
    }
    const comparison = typeof left === 'string' && typeof right === 'string'
      ? left.localeCompare(right)
      : Number(left) - Number(right);
    const direction = sortDirection === 'asc' ? 1 : -1;
    return comparison === 0
      ? a.partyId.localeCompare(b.partyId) * direction
      : comparison * direction;
  }), [rows, sortKey, sortDirection]);

  const requestSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDirection((direction) => direction === 'asc' ? 'desc' : 'asc');
      return;
    }
    setSortKey(key);
    setSortDirection('desc');
  };

  const electionOptions = years.map((year) => ({value: year, label: formatElectionLabel(year, lang)}));
  const headers = comparisonColumns(yearA, yearB, t, lang);

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-4">
        <Dropdown label={t('compareFirst')} options={electionOptions} value={yearA} onChange={onYearAChange}/>
        <Dropdown label={t('compareSecond')} options={electionOptions} value={yearB} onChange={onYearBChange}/>
      </div>

      {emptyMessage ? (
        <EmptyState message={emptyMessage}/>
      ) : (
        <>
          {/* Summary cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <MoverList title={t('compareGainers')} rows={biggestGainers}/>
            <MoverList title={t('compareLosers')} rows={biggestLosers}/>
          </div>

          {/* Comparison table */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-app-border">
                  {headers.map(({key, label}) => (
                    <th
                      key={key}
                      className={`py-3 px-3 font-semibold text-app-heading ${key === 'label' ? PARTY_HEADER : 'text-right'}`}
                      aria-sort={ariaSort(sortKey === key, sortDirection)}
                    >
                      <button
                        type="button"
                        onClick={() => requestSort(key)}
                        className={`inline-flex items-center gap-1 ${key === 'label' ? '' : 'justify-end'}`}
                      >
                        {label}
                        <SortIcon isSorted={sortKey === key} direction={sortDirection}/>
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-app-border text-app-muted">
                  <td className={`py-2 px-3 italic ${STICKY_COLUMN}`}>{t('compareTotalVotes')}</td>
                  <td className="text-right py-2 px-3">{formatNumber(totals.validVotesA)}</td>
                  <td className="text-right py-2 px-3">{formatNumber(totals.validVotesB)}</td>
                  <td className="text-right py-2 px-3">{formatSignedNumber(totals.validVotesB - totals.validVotesA)}</td>
                  <td className="text-right py-2 px-3">{formatPct(100)}</td>
                  <td className="text-right py-2 px-3">{formatPct(100)}</td>
                  <td className="text-right py-2 px-3">—</td>
                  <td className="text-right py-2 px-3">{totals.seatsA ?? '—'}</td>
                  <td className="text-right py-2 px-3">{totals.seatsB ?? '—'}</td>
                  <td className="text-right py-2 px-3">—</td>
                </tr>
                {sortedRows.map((row) => (
                  <tr key={row.partyId} className="group border-b border-app-border hover:bg-app-btn transition-colors">
                    <td className={`py-2 px-3 ${STICKY_COLUMN} group-hover:bg-app-btn transition-colors`}>
                      <div className="flex items-center gap-2">
                        <span className="w-3 h-3 rounded-full shrink-0" style={{backgroundColor: row.color}}/>
                        <span className="text-app-text font-medium">{row.label}</span>
                      </div>
                    </td>
                    <td className="text-right py-2 px-3 text-app-muted">{formatNumber(row.votesA)}</td>
                    <td className="text-right py-2 px-3 text-app-muted">{formatNumber(row.votesB)}</td>
                    <ChangeCell value={row.voteChange} format={formatSignedNumber}/>
                    <td className="text-right py-2 px-3 text-app-muted">{formatPct(row.shareA)}</td>
                    <td className="text-right py-2 px-3 text-app-muted">{formatPct(row.shareB)}</td>
                    <ChangeCell value={row.shareChange} format={formatSignedPP}/>
                    <td className="text-right py-2 px-3 text-app-muted">{row.seatsA ?? '—'}</td>
                    <td className="text-right py-2 px-3 text-app-muted">{row.seatsB ?? '—'}</td>
                    <ChangeCell value={row.seatChange} format={formatSignedNumber}/>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
