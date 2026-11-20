import {useMemo, useState} from 'react';
import {Check, X, Users} from 'lucide-react';
import type {CoalitionData, PartyInfo} from '@/types';
import {getCoalitionForElection, getPartyColor, getPartyDisplayName} from '@/data/loader';
import {useI18n} from '@/theme';
import {fillTemplate, formatElectionLabel, partyButtonClass, readableTextColor} from '@/components/diagramUtils';
import {createChamberLayout, type PartySeat} from '@/components/chamberLayout';
import {EmptyState} from '@/components/shared';
import {Dropdown} from '@/components/Dropdown';

/** The election explored and the parties chosen for a coalition. */
export interface CoalitionSelection {
  year: string;
  parties: string[];
}

interface CoalitionExplorerProps {
  coalitions: CoalitionData[];
  parties: PartyInfo[];
  /** The election and parties to start with; the latest election and no parties when left out. */
  selection?: CoalitionSelection;
  /** Called when the visitor picks another election or party, so it is kept and shared. */
  onSelectionChange?: (selection: CoalitionSelection) => void;
}

// Seats of parties that are not chosen: a pale tint of the party colour.
const UNSELECTED_SEAT_OPACITY = 0.22;
const UNSELECTED_SEAT_OUTLINE_OPACITY = 0.5;

export default function CoalitionExplorer({coalitions, parties, selection, onSelectionChange}: Readonly<CoalitionExplorerProps>) {
  const {lang, t} = useI18n();

  const yearsWithSeats = useMemo(
    () => Array.from(new Set(coalitions.flatMap((c) => c.electionYear ?? []))).sort((a, b) => b.localeCompare(a)),
    [coalitions]
  );

  // An election from a shared link only counts when it has seat data.
  const initialYear = selection && yearsWithSeats.includes(selection.year) ? selection.year : yearsWithSeats[0] ?? '';
  const [selectedYear, setSelectedYear] = useState<string>(initialYear);
  const [selectedParties, setSelectedParties] = useState<Set<string>>(
    new Set(initialYear === selection?.year ? selection.parties : [])
  );
  const select = (year: string, chosen: Set<string>) => {
    setSelectedYear(year);
    setSelectedParties(chosen);
    onSelectionChange?.({year, parties: [...chosen]});
  };

  const coalitionForYear = useMemo(
    () => getCoalitionForElection(selectedYear, coalitions),
    [coalitions, selectedYear]
  );

  const allPartiesWithSeats: PartySeat[] = useMemo(() => {
    if (!coalitionForYear) return [];

    const seatEntries = Object.entries(coalitionForYear.seats)
      .filter(([, seats]) => seats > 0)
      .sort((a, b) => b[1] - a[1]);

    return seatEntries.map(([partyId, seats]) => ({
      partyId,
      label: getPartyDisplayName(partyId, parties),
      color: getPartyColor(partyId, parties),
      seats,
    }));
  }, [coalitionForYear, parties]);

  // Seats of a group of parties in the selected election.
  const seatsOf = (partyIds: Iterable<string>): number => {
    let total = 0;
    for (const partyId of partyIds) total += coalitionForYear?.seats[partyId] ?? 0;
    return total;
  };

  const totalSeats = seatsOf(allPartiesWithSeats.map((p) => p.partyId));
  const majority = Math.floor(totalSeats / 2) + 1;
  const selectedTotal = seatsOf(selectedParties);

  const actualCoalitionParties = coalitionForYear?.coalition ?? [];
  const actualSupportParties = coalitionForYear?.support ?? [];
  const actualTotal = seatsOf(actualCoalitionParties);
  const supportSeats = seatsOf(actualSupportParties);

  const hasReachedMajority = selectedTotal >= majority;
  const surplus = Math.max(0, selectedTotal - majority);
  const shortfall = Math.max(0, majority - selectedTotal);
  const chamberLayout = useMemo(
    () => createChamberLayout(allPartiesWithSeats, selectedParties),
    [allPartiesWithSeats, selectedParties]
  );

  const handleYearChange = (year: string) => select(year, new Set());

  const toggleParty = (partyId: string) => {
    const next = new Set(selectedParties);
    if (next.has(partyId)) next.delete(partyId);
    else next.add(partyId);
    select(selectedYear, next);
  };

  const selectActualCoalition = () => {
    if (!coalitionForYear) return;
    select(selectedYear, new Set(coalitionForYear.coalition));
  };

  if (yearsWithSeats.length === 0) return <EmptyState message={t('coalitionNoSeatData')}/>;

  return (
    <div className="space-y-6">
      {/* Election selector */}
      <Dropdown
        label={t('coalitionSelectElection')}
        options={yearsWithSeats.map((year) => ({value: year, label: formatElectionLabel(year, lang)}))}
        value={selectedYear}
        onChange={handleYearChange}
      />

      {/* Majority meter */}
      <div className="bg-app-card rounded-xl p-5 border border-app-border">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-app-good"/>
            <span className="text-lg font-bold text-app-heading">{t('coalitionTotalSeats')}</span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-bold text-app-heading">{selectedTotal}</span>
            <span className="text-sm text-app-muted">/ {majority} {t('coalitionSeatsLabel')}</span>
          </div>
        </div>

        <svg
          data-export-chart
          viewBox="0 0 600 330"
          role="img"
          aria-label={t('chamberSummary').replace('{selected}', String(selectedTotal)).replace('{total}', String(totalSeats)).replace('{majority}', String(majority))}
          className="mx-auto block w-full max-w-3xl"
        >
          <path
            d={`M ${300 - chamberLayout.borderRadius} 294 A ${chamberLayout.borderRadius} ${chamberLayout.borderRadius} 0 0 1 ${300 + chamberLayout.borderRadius} 294`}
            fill="none"
            stroke="var(--c-border)"
            strokeWidth="2"
          />
          {/* Every seat in its party's colour: solid when chosen, a pale tint otherwise, so
              the rest of the parliament stays readable next to the coalition. */}
          {chamberLayout.seats.map((seat, index) => (
            <circle
                key={`${seat.partyId}-${index}`}
                cx={seat.x}
                cy={seat.y}
                r={chamberLayout.seatRadius}
                fill={seat.color}
                fillOpacity={seat.selected ? 1 : UNSELECTED_SEAT_OPACITY}
                stroke={seat.color}
                strokeOpacity={seat.selected ? 1 : UNSELECTED_SEAT_OUTLINE_OPACITY}
                strokeWidth="1"
              >
              <title>{seat.selected ? `${seat.label} (${t('coalitionSeatSelected')})` : seat.label}</title>
            </circle>
          ))}
          {/* Chosen seats fill the chamber from the left: past this line they are a majority. */}
          {chamberLayout.majorityLine && (
            <g pointerEvents="none">
              <line
                x1={chamberLayout.majorityLine.x1}
                y1={chamberLayout.majorityLine.y1}
                x2={chamberLayout.majorityLine.x2}
                y2={chamberLayout.majorityLine.y2}
                stroke="var(--c-text-heading)"
                strokeWidth="1.5"
                strokeDasharray="4 3"
              />
              <text
                x={chamberLayout.majorityLine.labelX}
                y={chamberLayout.majorityLine.labelY}
                textAnchor="middle"
                fill="var(--c-text-muted)"
                fontSize="12"
                fontWeight="600"
              >
                {fillTemplate(t('coalitionMajorityLine'), {majority: chamberLayout.majorityLine.majority})}
              </text>
            </g>
          )}
          {/* The header already shows the chosen seats against the majority; the centre
              shows them against the whole parliament. */}
          <text x="300" y="250" textAnchor="middle" fill="var(--c-text-heading)" fontSize="30" fontWeight="700">
            {selectedTotal} / {totalSeats}
          </text>
          <text x="300" y="273" textAnchor="middle" fill="var(--c-text-muted)" fontSize="13">
            {t('coalitionSeatsInChamber')}
          </text>
        </svg>

        {/* Status */}
        <div className="mt-3 flex items-center gap-2">
          {hasReachedMajority ? (
            <>
              <Check className="w-5 h-5 text-app-good"/>
              <span className="font-semibold text-app-good">{t('coalitionReached')}</span>
              <span className="text-app-muted">({t('coalitionSurplus')}: {surplus})</span>
            </>
          ) : (
            <>
              <X className="w-5 h-5 text-app-warn"/>
              <span className="font-semibold text-app-warn">{t('coalitionNotReached')}</span>
              <span className="text-app-muted">({t('coalitionShortfall')}: {shortfall})</span>
            </>
          )}
        </div>
      </div>

      {/* Actual coalition comparison */}
      {actualCoalitionParties.length > 0 && (
        <div className="bg-app-card rounded-xl p-4 border border-app-border">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-app-heading">{t('coalitionActual')}: {coalitionForYear?.name}</h3>
            <button
              type="button"
              onClick={selectActualCoalition}
              className="text-xs font-medium text-app-link hover:text-app-link-hover underline decoration-dotted underline-offset-4"
            >
              {t('coalitionSelectParties')}
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {actualCoalitionParties.map((partyId) => {
              const seats = coalitionForYear?.seats[partyId] ?? 0;
              const color = getPartyColor(partyId, parties);
              return (
                <span
                  key={partyId}
                  className="px-2 py-1 rounded-sm text-xs font-medium"
                  style={{backgroundColor: color, color: readableTextColor(color)}}
                >
                  {getPartyDisplayName(partyId, parties)} ({seats})
                </span>
              );
            })}
            {actualSupportParties.length > 0 && (
              <span className="text-app-muted text-xs">
                + {actualSupportParties.map((p) => getPartyDisplayName(p, parties)).join(', ')}
              </span>
            )}
            <span className="text-app-muted ml-2">
              {actualTotal}{actualSupportParties.length > 0 ? ` (+${supportSeats})` : ''} {t('coalitionSeatsLabel')}
            </span>
          </div>
        </div>
      )}

      {/* Party selector */}
      <div>
        <h3 className="text-sm font-semibold text-app-heading mb-3">{t('coalitionSelectParties')}</h3>
        <div className="flex flex-wrap gap-2">
          {allPartiesWithSeats.map((p) => {
            const isSelected = selectedParties.has(p.partyId);
            return (
              <button
                type="button"
                key={p.partyId}
                onClick={() => toggleParty(p.partyId)}
                className={partyButtonClass(isSelected, 'ring-offset-app-card')}
                style={
                  isSelected
                    ? {
                      backgroundColor: p.color,
                      color: readableTextColor(p.color),
                      boxShadow: `0 0 0 2px ${p.color}`,
                    }
                    : undefined
                }
              >
                <span className="w-3 h-3 rounded-full" style={{backgroundColor: p.color}}/>
                {p.label}
                <span className="opacity-75">({p.seats})</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Selected parties breakdown */}
      {selectedParties.size > 0 && (
        <div className="bg-app-card rounded-xl p-4 border border-app-border">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-app-heading">
              {selectedParties.size} {t('coalitionSelectParties').toLowerCase()}
            </h3>
            <button
              type="button"
              onClick={() => select(selectedYear, new Set())}
              className="text-xs font-medium text-app-muted hover:text-app-text transition-colors"
            >
              {t('coalitionClear')}
            </button>
          </div>
          <div className="space-y-2">
            {allPartiesWithSeats
              .filter((p) => selectedParties.has(p.partyId))
              .map((p) => (
                <div key={p.partyId} className="flex items-center justify-between text-sm">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full" style={{backgroundColor: p.color}}/>
                    <span className="text-app-text">{p.label}</span>
                  </div>
                  <span className="text-app-muted font-medium">{p.seats} {t('coalitionSeatsLabel')}</span>
                </div>
              ))}
          </div>
        </div>
      )}
    </div>
  );
}
