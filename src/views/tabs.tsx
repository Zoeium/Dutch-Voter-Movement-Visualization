// The views of a country's data, one per tab, below the heading the dashboard gives each.
// A view shows its settings and reports changes; the dashboard keeps them (src/views/registry.ts).
import {useDeferredValue, useMemo} from 'react';
import {ArrowDownUp, CalendarRange} from 'lucide-react';
import AlluvialDiagram from '@/components/AlluvialDiagram';
import CoalitionExplorer from '@/components/CoalitionExplorer';
import ElectionCompare from '@/components/ElectionCompare';
import ParliamentDiagram from '@/components/ParliamentDiagram';
import TurnoutDiagram from '@/components/TurnoutDiagram';
import {EmptyState, PartyChip, RangeControl, SegmentedControl} from '@/components/shared';
import {formatElectionLabel, sliceByIndexRange, toggleButtonClass} from '@/components/diagramUtils';
import {buildMultiElectionFlows} from '@/data/loader';
import {useI18n} from '@/i18n';
import type {PartyInfo} from '@/types';
import {activeFlowParty, flowParties, type ViewProps} from '@/views/settings';

const CARD_CLASS = 'bg-app-card rounded-2xl p-3 sm:p-6 border border-app-border shadow-2xl';

/** "All parties" plus one toggle per party with voter movement data. */
function PartyFilter({parties, activeParty, onSelect}: Readonly<{
  parties: PartyInfo[];
  activeParty: string | null;
  onSelect: (party: string | null) => void;
}>) {
  const {t} = useI18n();
  return (
    <div className="flex items-center gap-3 flex-wrap">
      <span className="text-sm font-medium text-app-muted whitespace-nowrap">{t('partyFilter')}</span>
      <button
        type="button"
        onClick={() => onSelect(null)}
        aria-pressed={activeParty === null}
        className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${toggleButtonClass(activeParty === null)}`}
      >
        {t('allParties')}
      </button>
      {parties.map((p) => (
        <PartyChip
          key={p.party}
          label={p.display_name}
          color={p.color}
          selected={activeParty === p.party}
          onClick={() => onSelect(activeParty === p.party ? null : p.party)}
          ringOffsetClass="ring-offset-app-bg"
        />
      ))}
    </div>
  );
}

/** A range slider over `labels`, with a calendar icon. */
function RangeRow({labels, start, end, onChange}: Readonly<{
  labels: string[];
  start: number;
  end: number;
  onChange: (start: number, end: number) => void;
}>) {
  return (
    <div className="mb-6 flex items-center gap-3 flex-wrap">
      <CalendarRange className="w-4 h-4 text-app-muted"/>
      <RangeControl labels={labels} start={start} end={end} onChange={onChange}/>
    </div>
  );
}

/** Voters moving between parties from one election to the next. */
export function FlowTab({data, settings, onChange}: Readonly<ViewProps<'alluvial'>>) {
  const {lang, t} = useI18n();
  // The diagram follows the slider a moment later, so dragging it stays smooth.
  const range = useDeferredValue(settings.range);
  const elections = useMemo(
    () => sliceByIndexRange(data.flowElections, range.start, range.end),
    [data.flowElections, range]
  );
  const electionLabels = useMemo(
    () => elections.map((election) => formatElectionLabel(election.year, lang)),
    [elections, lang]
  );
  const available = useMemo(() => flowParties(elections, data.parties), [elections, data.parties]);
  const activeParty = activeFlowParty(settings.party, available);
  const {nodes, links} = useMemo(
    () => buildMultiElectionFlows(elections, data.parties, activeParty),
    [elections, data.parties, activeParty]
  );

  return (
    <>
      <div className="mb-6 flex flex-col lg:flex-row gap-4 items-start lg:items-center">
        <PartyFilter parties={available} activeParty={activeParty} onSelect={(party) => onChange({...settings, party})}/>
      </div>

      <div className="mb-6 flex items-center gap-4 flex-wrap">
        <div className="flex items-center gap-3 flex-wrap w-full lg:w-auto">
          <CalendarRange className="w-4 h-4 text-app-muted"/>
          <RangeControl
            labels={data.flowElections.map((election) => formatElectionLabel(election.year, lang))}
            start={settings.range.start}
            end={settings.range.end}
            onChange={(start, end) => onChange({...settings, range: {start, end}})}
          />
        </div>

        <SegmentedControl
          label={t('sort')}
          icon={<ArrowDownUp className="w-4 h-4 text-app-muted"/>}
          options={[{value: 'votes', label: t('sortByVotes')}, {value: 'alphabetical', label: t('sortAlphabetical')}]}
          value={settings.sort}
          onChange={(sort) => onChange({...settings, sort})}
          className="gap-2 ml-auto"
        />
      </div>

      <div className={CARD_CLASS}>
        {nodes.length === 0 ? (
          <EmptyState message={t('noFlowData')}/>
        ) : (
          <AlluvialDiagram
            nodes={nodes}
            links={links}
            electionLabels={electionLabels}
            selectedParty={activeParty}
            sortMode={settings.sort}
          />
        )}
      </div>
    </>
  );
}

/** Turnout and blank, invalid and valid votes per election. */
export function TurnoutTab({data, settings, onChange}: Readonly<ViewProps<'turnout'>>) {
  const {lang} = useI18n();
  const range = useDeferredValue(settings.range);
  const elections = useMemo(
    () => sliceByIndexRange(data.elections, range.start, range.end),
    [data.elections, range]
  );

  return (
    <>
      <RangeRow
        labels={data.elections.map((election) => formatElectionLabel(election.year, lang))}
        start={settings.range.start}
        end={settings.range.end}
        onChange={(start, end) => onChange({...settings, range: {start, end}})}
      />
      <div className={CARD_CLASS}>
        <TurnoutDiagram elections={elections} view={settings.view} onViewChange={(view) => onChange({...settings, view})}/>
      </div>
    </>
  );
}

/** The seats of every party under each cabinet, and how parties merged and split. */
export function ParliamentTab({data, settings, onChange}: Readonly<ViewProps<'parliament'>>) {
  return (
    <>
      <RangeRow
        labels={data.coalitions.map((coalition) => `${coalition.name} (${coalition.inauguration.slice(0, 4)})`)}
        start={settings.start}
        end={settings.end}
        onChange={(start, end) => onChange({start, end})}
      />
      <div className={CARD_CLASS}>
        <ParliamentDiagram
          coalitions={data.coalitions}
          parties={data.parties}
          elections={data.elections}
          range={settings}
        />
      </div>
    </>
  );
}

/** Two elections side by side: votes, shares and seats per party. */
export function CompareTab({data, settings, onChange}: Readonly<ViewProps<'compare'>>) {
  return (
    <div className={CARD_CLASS}>
      <ElectionCompare
        elections={data.elections}
        coalitions={data.coalitions}
        parties={data.parties}
        yearA={settings.yearA}
        yearB={settings.yearB}
        onYearAChange={(yearA) => onChange({...settings, yearA})}
        onYearBChange={(yearB) => onChange({...settings, yearB})}
      />
    </div>
  );
}

/** Which parties together hold a majority after an election. */
export function CoalitionTab({data, settings, onChange}: Readonly<ViewProps<'coalition'>>) {
  return (
    <div className={CARD_CLASS}>
      <CoalitionExplorer
        coalitions={data.coalitions}
        parties={data.parties}
        selection={settings}
        onSelectionChange={onChange}
      />
    </div>
  );
}
