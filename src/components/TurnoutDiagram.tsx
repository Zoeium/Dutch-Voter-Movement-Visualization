import {Fragment, useMemo, useState} from 'react';
import type {ElectionYear} from '@/types';
import {EmptyState, SegmentedControl} from '@/components/shared';
import type {ScaleMode, SegmentKind, TurnoutView} from '@/components/turnoutView';
import {
  svgId,
  formatElectionLabel,
  formatNumber,
  formatPct,
  niceTicks,
} from '@/components/diagramUtils';
import {useI18n, type Language, type TranslationKey} from '@/i18n';

interface TurnoutDiagramProps {
  elections: ElectionYear[];
  /** The scale, and the categories that are hidden. */
  view: TurnoutView;
  /** Called with the view the visitor asks for: another scale, or a category shown or hidden. */
  onViewChange: (view: TurnoutView) => void;
}

// Smallest scale the chart is drawn at; below this it scrolls sideways instead.
const MIN_CHART_SCALE = 0.5;
const BAR_HEIGHT = 220;
const CHART_TOP = 40;
const LABEL_SPACE = 80;
// The turnout label goes inside the non-voters' segment when it is at least this tall,
// right above the line between voters and non-voters; above the bar otherwise.
const INSIDE_LABEL_MIN_HEIGHT = 34;

interface TurnoutBar {
  year: string;
  electorate: number;
  notVoted: number;
  totalVotes: number;
  validVotes: number;
  blancoVotes: number;
  nonValidVotes: number;
  turnoutPct: number;   // of the electorate
  notVotedPct: number;  // of the electorate
  validPct: number;     // of the votes cast
  isCombined: boolean; // true if blanco and invalid are combined
}

/** A bar's value in each category, in people or in per cent of the electorate. */
type SegmentValues = Record<SegmentKind, number>;

// Theme colours (index.css), checked for contrast against the card in both themes.
const EMERALD = 'var(--c-turnout-valid)';
const EMBER = 'var(--c-turnout-blank)';
const RED = 'var(--c-turnout-invalid)';
const SLATE = 'var(--c-turnout-not-voted)';
// Text drawn on the non-voters' colour (checked for contrast in contrast.test.ts).
const ON_SLATE = 'var(--c-turnout-on-not-voted)';

// The categories from the bottom of a bar up: the votes, then the non-voters on top.
const STACK: readonly {kind: SegmentKind; color: string}[] = [
  {kind: 'valid', color: EMERALD},
  {kind: 'blanco', color: EMBER},
  {kind: 'invalid', color: RED},
  {kind: 'notVoted', color: SLATE},
];

interface PlacedSegment {
  kind: SegmentKind;
  color: string;
  y: number;
  height: number;
}

interface BarStack {
  /** The segments from the top down, the order they are drawn in; hidden ones are 0 high. */
  segments: PlacedSegment[];
  /** The top of the bar. */
  top: number;
  /** The line between the voters below and the non-voters above. */
  votersTop: number;
}

/** Stack a bar's shown categories on `base`, `scale` pixels per unit. */
function stackSegments(values: SegmentValues, isShown: (kind: SegmentKind) => boolean, scale: number, base: number): BarStack {
  const segments: PlacedSegment[] = [];
  let top = base;
  let votersTop = base;
  for (const {kind, color} of STACK) {
    const height = isShown(kind) ? values[kind] * scale : 0;
    top -= height;
    if (kind !== 'notVoted') votersTop = top;
    segments.unshift({kind, color, y: top, height});
  }
  return {segments, top, votersTop};
}

/** A number with at most one decimal and no trailing zero: 2.5, 5, 0.2. */
const compact = (value: number): string => String(Number(value.toFixed(1)));

/** Format an axis tick (a round number, see niceTicks) into a compact label. */
function formatAxisValue(value: number, scaleMode: ScaleMode): string {
  if (scaleMode === 'percentage') return `${compact(value)}%`;
  if (value >= 1_000_000) return `${compact(value / 1_000_000)}M`;
  if (value >= 1000) return `${compact(value / 1000)}K`;
  return compact(value);
}

/**
 * Convert raw election totals into reusable turnout bars independent from the React tree.
 * Only elections with an electorate get a bar, so every share below can divide by it.
 */
function buildTurnoutBars(elections: ElectionYear[]): TurnoutBar[] {
  return elections
    .filter((e) => e.voteTotals.electorate > 0)
    .map((e) => {
      const t = e.voteTotals;
      const isCombined = typeof t.non_valid_votes_and_blanco_votes === 'number';

      return {
        year: e.year,
        electorate: t.electorate,
        notVoted: t.not_voted,
        totalVotes: t.total_votes,
        validVotes: t.valid_votes,
        // A combined count is drawn in the blanco segment.
        blancoVotes: isCombined ? Math.round(t.non_valid_votes_and_blanco_votes ?? 0) : t.blanco_votes,
        nonValidVotes: isCombined ? 0 : t.non_valid_votes,
        turnoutPct: (t.total_votes / t.electorate) * 100,
        notVotedPct: (t.not_voted / t.electorate) * 100,
        validPct: t.total_votes > 0 ? (t.valid_votes / t.total_votes) * 100 : 0,
        isCombined,
      };
    });
}

/** Normalise a bar once into the four category values for the active scale mode. */
function getSegmentValues(bar: TurnoutBar, scaleMode: ScaleMode): SegmentValues {
  const value = (count: number) => (scaleMode === 'percentage' ? (count / bar.electorate) * 100 : count);
  return {
    valid: value(bar.validVotes),
    blanco: value(bar.blancoVotes),
    invalid: value(bar.nonValidVotes),
    notVoted: value(bar.notVoted),
  };
}

/** The line of a segment's own numbers in its tooltip. */
function segmentDetail(bar: TurnoutBar, segment: SegmentKind, t: (key: TranslationKey) => string): string {
  switch (segment) {
    case 'valid':
      return `${t('valid')}: ${formatNumber(bar.validVotes)} (${formatPct(bar.validPct)} ${t('validOfCast')})`;
    case 'blanco':
      return `${bar.isCombined ? t('blancoInvalidCombined') : t('blanco')}: ${formatNumber(bar.blancoVotes)}`;
    case 'invalid':
      return `${t('invalid')}: ${formatNumber(bar.nonValidVotes)}`;
    case 'notVoted':
      return `${t('didNotVote')}: ${formatNumber(bar.notVoted)} (${formatPct(bar.notVotedPct)})`;
  }
}

/** A segment's tooltip: the election, its electorate and turnout, then the segment itself. */
function segmentTitle(bar: TurnoutBar, segment: SegmentKind, t: (key: TranslationKey) => string, lang: Language): string {
  return [
    `${formatElectionLabel(bar.year, lang)} ${t('election')}`,
    `${t('electorate')}: ${formatNumber(bar.electorate)}`,
    `${t('turnoutLabel')}: ${formatNumber(bar.totalVotes)} (${formatPct(bar.turnoutPct)})`,
    segmentDetail(bar, segment, t),
  ].join('\n');
}

/** Render election turnout as an interactive stacked bar chart. */
export default function TurnoutDiagram({elections, view, onViewChange}: Readonly<TurnoutDiagramProps>) {
  const {lang, t} = useI18n();
  const [hovered, setHovered] = useState<string | null>(null);
  const scaleMode = view.scale;
  const isShown = (segment: SegmentKind) => !view.hidden.includes(segment);
  const setScaleMode = (scale: ScaleMode) => onViewChange({...view, scale});
  const toggleSegment = (segment: SegmentKind) =>
    onViewChange({
      ...view,
      hidden: isShown(segment) ? [...view.hidden, segment] : view.hidden.filter((hidden) => hidden !== segment),
    });

  const bars = useMemo(() => buildTurnoutBars(elections), [elections]);

  const modeValues = useMemo(
    () => bars.map((bar) => getSegmentValues(bar, scaleMode)),
    [bars, scaleMode]
  );

  const barHeight = BAR_HEIGHT;
  const barWidth = Math.max(40, Math.min(64, 1200 / bars.length));
  const gap = Math.max(24, Math.min(48, 600 / bars.length));
  const labelSpace = LABEL_SPACE;
  const svgWidth = bars.length * (barWidth + gap) + gap + labelSpace * 2;
  const svgHeight = barHeight + 120;

  if (bars.length === 0) return <EmptyState message={t('noTurnoutData')}/>;

  const maxValue = Math.max(
    0,
    ...modeValues.map((values) => STACK.reduce((total, {kind}) => total + (isShown(kind) ? values[kind] : 0), 0))
  );

  // Round ticks; the last one is the top of the axis.
  const ticks = niceTicks(maxValue);
  const axisMax = ticks.at(-1) ?? 0;
  const scale = axisMax > 0 ? barHeight / axisMax : 0;

  const legendLabels: Record<SegmentKind, string> = {
    valid: t('validVotes'),
    blanco: t('blanco'),
    invalid: t('invalid'),
    notVoted: t('didNotVote'),
  };
  const legendItems = STACK.map(({kind, color}) => ({key: kind, label: legendLabels[kind], color, active: isShown(kind)}));

  return (
    <div className="relative">
      <SegmentedControl
        label={t('scale')}
        options={[{value: 'absolute', label: t('absolute')}, {value: 'percentage', label: t('percentage')}]}
        value={scaleMode}
        onChange={setScaleMode}
        className="gap-3 mb-4"
      />

      {/* Legend with toggles */}
      <div className="flex flex-col gap-3 mb-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          {legendItems.map((item) => (
            <button
              type="button"
              key={item.key}
              onClick={() => toggleSegment(item.key)}
              aria-pressed={item.active}
              className={`flex items-center gap-1.5 px-2 py-1 rounded transition-all ${
                item.active ? 'opacity-100' : 'opacity-40'
              } hover:bg-app-btn`}
            >
              <span className="w-3 h-3 rounded-xs" style={{backgroundColor: item.color}}/>
              <span className={item.active ? 'text-app-text' : 'text-app-subtle line-through'}>{item.label}</span>
            </button>
          ))}
        </div>
        {bars.some((bar) => bar.isCombined) && (
          <p className="text-xs text-app-subtle italic">
            {t('blancoBeforeNote')}
          </p>
        )}
      </div>

      {/* Scales with the card, but never below half size: narrower screens scroll the chart
          sideways instead of shrinking it until the labels are unreadable. */}
      <div className="w-full overflow-x-auto">
        <svg
          data-export-chart
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          className="block mx-auto"
          preserveAspectRatio="xMidYMid meet"
          style={{width: '100%', height: 'auto', maxWidth: svgWidth, minWidth: svgWidth * MIN_CHART_SCALE}}
        >
          {/* Y-axis label */}
          <text
            x={10}
            y={CHART_TOP + barHeight / 2}
            textAnchor="middle"
            className="fill-app-muted text-[10px] font-medium"
            transform={`rotate(-90, 10, ${CHART_TOP + barHeight / 2})`}
          >
            {/* Non-voters are people, not votes: the absolute scale counts people. */}
            {scaleMode === 'percentage' ? t('pctOfElectorate') : t('numberPeople')}
          </text>

          {/* Y-axis grid lines at round values */}
          {ticks.map((value) => {
            const y = CHART_TOP + barHeight - value * scale;
            const tickLabel = formatAxisValue(value, scaleMode);

            return (
              <g key={value}>
                <line
                  x1={labelSpace - 8}
                  x2={svgWidth - labelSpace}
                  y1={y}
                  y2={y}
                  stroke="var(--c-grid-line)"
                  strokeWidth={1}
                  strokeDasharray="3 4"
                />
                <text
                  x={labelSpace - 12}
                  y={y}
                  dy="0.35em"
                  textAnchor="end"
                  className="fill-app-axis text-[10px]"
                >
                  {tickLabel}
                </text>
              </g>
            );
          })}

          {bars.map((bar, i) => {
            const x = labelSpace + gap + i * (barWidth + gap);
            const yBase = CHART_TOP + barHeight;
            const values = modeValues[i];
            if (!values) return null;
            const stripeId = svgId('stripes', bar.year);
            const clipId = svgId('clip', 'turnout', bar.year);

            const {segments, top, votersTop} = stackSegments(values, isShown, scale, yBase);
            const totalH = yBase - top;
            const notVotedH = votersTop - top;
            // The line between voters and non-voters, where turnout is read off the bar.
            const showBoundary = notVotedH > 0 && yBase - votersTop > 0;
            const labelInside = showBoundary && notVotedH >= INSIDE_LABEL_MIN_HEIGHT;
            const labelBottom = labelInside ? votersTop : top;

            const isHovered = hovered === bar.year;
            const opacity = hovered && !isHovered ? 0.4 : 1;

            return (
              <g
                key={bar.year}
                onMouseEnter={() => setHovered(bar.year)}
                onMouseLeave={() => setHovered(null)}
                style={{transition: 'opacity 0.2s ease', opacity}}
              >
                {/* The whole stack is rounded at its ends only, not between segments. */}
                {totalH > 0 && (
                  <defs>
                    <clipPath id={clipId}>
                      <rect x={x} y={top} width={barWidth} height={totalH} rx={2}/>
                    </clipPath>
                  </defs>
                )}
                {segments.filter((segment) => segment.height > 0).map((segment) => (
                  <Fragment key={segment.kind}>
                    <rect
                      x={x}
                      y={segment.y}
                      width={barWidth}
                      height={segment.height}
                      clipPath={`url(#${clipId})`}
                      fill={segment.color}
                      style={{cursor: 'pointer'}}
                    >
                      <title>{segmentTitle(bar, segment.kind, t, lang)}</title>
                    </rect>
                    {/* Stripes where blank and invalid votes were counted together. */}
                    {segment.kind === 'blanco' && bar.isCombined && (
                      <>
                        <defs>
                          {/* Stripes in the card colour: clearly visible on the amber in both themes. */}
                          <pattern id={stripeId} patternUnits="userSpaceOnUse" width="5" height="5" patternTransform="rotate(45)">
                            <line x1="0" y1="0" x2="0" y2="5" stroke="var(--c-bg-card)" strokeWidth="1.5"/>
                          </pattern>
                        </defs>
                        <rect
                          x={x}
                          y={segment.y}
                          width={barWidth}
                          height={segment.height}
                          fill={`url(#${stripeId})`}
                          clipPath={`url(#${clipId})`}
                          pointerEvents="none"
                        />
                      </>
                    )}
                  </Fragment>
                ))}

                {/* The line between voters and non-voters: turnout is the share below it. */}
                {showBoundary && (
                  <line
                    x1={x - 3}
                    x2={x + barWidth + 3}
                    y1={votersTop}
                    y2={votersTop}
                    stroke="var(--c-text-heading)"
                    strokeWidth={2}
                    pointerEvents="none"
                  />
                )}

                {/* Turnout percentage: right above that line inside the non-voters' segment
                    when it has room, above the bar otherwise. */}
                {totalH > 0 && (
                  <g pointerEvents="none">
                    <text
                      x={x + barWidth / 2}
                      y={labelBottom - 8}
                      textAnchor="middle"
                      fill={labelInside ? ON_SLATE : undefined}
                      className={`${labelInside ? '' : 'fill-app-text '}text-xs font-bold`}
                    >
                      {formatPct(bar.turnoutPct)}
                    </text>
                    <text
                      x={x + barWidth / 2}
                      y={labelBottom - 22}
                      textAnchor="middle"
                      fill={labelInside ? ON_SLATE : undefined}
                      className={`${labelInside ? '' : 'fill-app-subtle '}text-[10px]`}
                    >
                      {t('turnout')}
                    </text>
                  </g>
                )}

                {/* Year label below bar */}
                <text
                  x={x + barWidth / 2}
                  y={yBase + 20}
                  textAnchor="middle"
                  className="fill-app-muted text-sm font-semibold"
                >
                  {formatElectionLabel(bar.year, lang)}
                </text>

                {/* Electorate count */}
                <text
                  x={x + barWidth / 2}
                  y={yBase + 36}
                  textAnchor="middle"
                  className="fill-app-subtle text-[10px]"
                >
                  {formatNumber(bar.electorate)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

    </div>
  );
}
