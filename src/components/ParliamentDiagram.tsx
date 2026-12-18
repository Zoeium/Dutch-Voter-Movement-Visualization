import {memo, useCallback, useMemo, useState} from 'react';
import type {CoalitionData, ElectionYear, PartyInfo} from '@/types';
import {getCoalitionForElection} from '@/data/loader';
import {EmptyState, RibbonGradient} from '@/components/shared';
import {
  svgId,
  buildRibbonPath,
  readableTextColor,
  defaultRange,
  fillTemplate,
  formatElectionDate,
  formatElectionLabel,
} from '@/components/diagramUtils';
import {useI18n, type Language, type TranslationKey} from '@/i18n';
import {
  buildLineageRibbons,
  buildParliamentLayout,
  cabinetYear,
  collectMergeLineage,
  COLUMN_GAP,
  fitBlockLabel,
  HEADER_SPACE,
  LABEL_LINE_HEIGHT,
  LABEL_SPACE,
  LEGEND_DIVIDER_WIDTH,
  LEGEND_SPACE,
  LEGEND_SWATCH_WIDTH,
  LEGEND_SYMBOL_GAP,
  legendLayout,
  measureLabel,
  MIN_MARKER_WIDTH,
  truncateToWidth,
  type LayoutColumn,
  type LineageRibbon,
  type PartyBlock,
} from '@/components/parliamentLayout';

interface ParliamentDiagramProps {
  coalitions: CoalitionData[];
  parties: PartyInfo[];
  /**
   * The country's elections: their dates label the election markers above the columns,
   * and their votes divide a merged party between its predecessors.
   */
  elections?: ElectionYear[];
  /** The cabinets shown (indices into `coalitions`); the last ten when left out. */
  range?: {start: number; end: number};
}

const NO_ELECTIONS: ElectionYear[] = [];

// Election markers: a theme colour, dark enough in light mode for the small label.
const ELECTION_MARKER_COLOR = 'var(--c-marker)';
const MARKER_LABEL_PX = 10;
const MARKER_LABEL_WEIGHT = 600;
// Room on either side of the marker label inside its pill.
const MARKER_PADDING_X = 8;
// The pill behind a marker label; pale enough that the label keeps 4.5:1 (see contrast.test.ts).
const MARKER_PILL_OPACITY = 0.12;

type Translate = (key: TranslationKey) => string;

/**
 * A lineage ribbon as drawn: its band between two columns, its paint and its tooltip.
 * The class gives its opacity (index.css), at rest and while another party is hovered.
 */
interface RibbonItem {
  key: string;
  ribbon: LineageRibbon;
  d: string;
  fill: string;
  /** The source-to-target gradient of a merge or split. */
  gradientId?: string;
  className: string;
  title: string;
}

/** How a ribbon is drawn, worked out once per layout and language rather than on every hover. */
function ribbonItem(ribbon: LineageRibbon, t: Translate): RibbonItem {
  const {kind, from, to} = ribbon;
  const d = buildRibbonPath(from.x + from.width, ribbon.sourceYTop, ribbon.sourceYBottom, to.x, ribbon.targetYTop, ribbon.targetYBottom);
  const between = `${from.columnIndex}-${from.party}-${to.columnIndex}-${to.party}`;
  if (kind === 'continuity') {
    return {
      key: `e${between}`,
      ribbon,
      d,
      fill: from.color,
      className: 'lineage-continuity',
      title: fillTemplate(t('ribbonSeats'), {party: to.displayName, from: from.seats, to: to.seats}),
    };
  }
  const gradientId = svgId('grad', kind === 'merge' ? 'm' : 's', from.columnIndex, from.party, to.columnIndex, to.party);
  const names = {from: from.displayName, to: to.displayName};
  return {
    key: kind === 'merge' ? `m${between}` : `s${to.columnIndex}-${to.party}`,
    ribbon,
    d,
    fill: `url(#${gradientId})`,
    gradientId,
    className: kind === 'merge' ? 'lineage-merge' : 'lineage-split',
    title: fillTemplate(t(kind === 'merge' ? 'ribbonMerge' : 'ribbonSplit'), names),
  };
}

/** Whether a ribbon stays highlighted while `highlighted` parties are. */
function isRibbonLit({ribbon: {kind, from, to}}: RibbonItem, highlighted: ReadonlySet<string>): boolean {
  if (kind === 'continuity') return highlighted.has(from.party);
  // A merge belongs to the lineage when both ends do; a split when either end does.
  if (kind === 'merge') return highlighted.has(from.party) && highlighted.has(to.party);
  return highlighted.has(from.party) || highlighted.has(to.party);
}

const LineagePath = memo(/** One ribbon between two columns. */ function LineagePath({
  item,
  lit,
}: Readonly<{ item: RibbonItem; lit: boolean }>) {
  return (
    <path d={item.d} fill={item.fill} stroke="none" className={item.className} data-lit={lit || undefined}>
      <title>{item.title}</title>
    </path>
  );
});

/** A party block as drawn: its label fitted inside it, and its tooltip. */
interface BlockItem {
  key: string;
  block: PartyBlock;
  lines: string[];
  fontPx: number;
  lineHeight: number;
  /** Where the first line sits, so the lines are centred in the block together. */
  firstLineY: number;
  labelColor: string;
  title: string;
}

function blockItem(block: PartyBlock, colIndex: number, t: Translate): BlockItem {
  const label = fitBlockLabel(block.displayName, block.seats, block.height, block.width);
  const lineHeight = label.fontPx * LABEL_LINE_HEIGHT;
  return {
    key: `${colIndex}-${block.party}`,
    block,
    lines: label.lines,
    fontPx: label.fontPx,
    lineHeight,
    firstLineY: block.y + block.height / 2 - ((label.lines.length - 1) * lineHeight) / 2,
    // Tolerating parties are drawn translucent, so the page shows through: use the
    // theme's text colour, which is readable on the page in both themes.
    labelColor: block.role === 'support' ? 'var(--c-text-heading)' : readableTextColor(block.color),
    title: `${block.displayName}: ${block.seats} ${t('coalitionSeatsLabel')}`,
  };
}

interface PartyBlockGlyphProps {
  item: BlockItem;
  /** The hovered party or a party in its merge lineage. */
  lit: boolean;
  onHover: (party: string) => void;
  onLeave: () => void;
}

const PartyBlockGlyph = memo(/** One party's block in a column, with its label. */ function PartyBlockGlyph({
  item,
  lit,
  onHover,
  onLeave,
}: Readonly<PartyBlockGlyphProps>) {
  const {block} = item;
  const isSupport = block.role === 'support';
  const centerX = block.x + block.width / 2;
  return (
    <g onMouseEnter={() => onHover(block.party)} onMouseLeave={onLeave} style={{cursor: 'pointer'}}>
      <rect
        x={block.x}
        y={block.y}
        width={block.width}
        height={block.height}
        fill={block.color}
        // A tolerating party (gedoogpartner) is drawn see-through with a dashed
        // outline: it props up the coalition without being part of it.
        fillOpacity={isSupport ? 0.35 : 1}
        stroke={isSupport ? block.color : undefined}
        strokeWidth={isSupport ? 2 : undefined}
        strokeDasharray={isSupport ? '4 3' : undefined}
        rx={3}
        className="party-block"
        data-lit={lit || undefined}
      />
      <title>{item.title}</title>
      {/* Always labelled and always inside the block (see fitBlockLabel), so the
          colour picked from the block colour is the colour behind the text. */}
      <text
        x={centerX}
        y={item.firstLineY}
        textAnchor="middle"
        fill={item.labelColor}
        fontSize={item.fontPx}
        className="font-semibold pointer-events-none"
      >
        {item.lines.map((line, index) => (
          <tspan key={line} x={centerX} dy={index === 0 ? '0.35em' : item.lineHeight}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  );
});

interface ColumnFrameProps {
  column: LayoutColumn;
  colIndex: number;
  /** The election marker of a cabinet formed after an election; null for the others. */
  markerText: string | null;
  svgHeight: number;
}

/** A column's cabinet name and year, its election marker and its role dividers. */
function ColumnFrame({column, colIndex, markerText, svgHeight}: Readonly<ColumnFrameProps>) {
  const {coalition, x: columnX, width: columnWidth, dividers} = column;
  const columnCenter = columnX + columnWidth / 2;
  // A short cabinet has a narrow column: shorten its name to the room up to its neighbours.
  const headerName = truncateToWidth(coalition.name, 14, columnWidth + COLUMN_GAP - 6, 700);

  return (
    <>
      {markerText !== null && (
        <ElectionMarker text={markerText} colIndex={colIndex} columnX={columnX} columnWidth={columnWidth} svgHeight={svgHeight}/>
      )}

      {/* Coalition header */}
      <text
        x={columnCenter}
        y={26}
        textAnchor="middle"
        className="fill-app-muted text-sm font-bold"
      >
        {headerName !== coalition.name && <title>{coalition.name}</title>}
        {headerName}
      </text>
      <text
        x={columnCenter}
        y={40}
        textAnchor="middle"
        className="fill-app-subtle text-[10px]"
      >
        {cabinetYear(coalition)}
      </text>

      {/* Role dividers: coalition above the line, opposition below it; a tolerating
          party sits in its own band in between. */}
      {dividers.map((dividerY) => (
        <line
          key={`divider-${dividerY}`}
          x1={columnX - 10}
          x2={columnX + columnWidth + 10}
          y1={dividerY}
          y2={dividerY}
          stroke="var(--c-divider-line)"
          strokeWidth={2}
          strokeDasharray="4 4"
        />
      ))}
    </>
  );
}

interface ElectionMarkerProps {
  text: string;
  colIndex: number;
  columnX: number;
  columnWidth: number;
  svgHeight: number;
}

/** The election a parliament starts with: a pill above the column, and a line before it. */
function ElectionMarker({text, colIndex, columnX, columnWidth, svgHeight}: Readonly<ElectionMarkerProps>) {
  const columnCenter = columnX + columnWidth / 2;
  // As wide as the column, and always wide enough for its label.
  const textWidth = measureLabel(text, MARKER_LABEL_PX, MARKER_LABEL_WEIGHT);
  const width = Math.max(columnWidth, MIN_MARKER_WIDTH, textWidth) + 2 * MARKER_PADDING_X;
  return (
    <g className="pointer-events-none">
      <title>{text}</title>
      {/* A new parliament starts here: a line between the columns, except before the first. */}
      {colIndex > 0 && (
        <line
          x1={columnX - COLUMN_GAP / 2}
          x2={columnX - COLUMN_GAP / 2}
          y1={HEADER_SPACE - 14}
          y2={svgHeight - LEGEND_SPACE + 8}
          stroke={ELECTION_MARKER_COLOR}
          strokeOpacity={0.45}
          strokeWidth={1.5}
          strokeDasharray="2 4"
        />
      )}
      <rect
        x={columnCenter - width / 2}
        y={HEADER_SPACE - 23}
        width={width}
        height={16}
        rx={8}
        fill={ELECTION_MARKER_COLOR}
        fillOpacity={MARKER_PILL_OPACITY}
        stroke={ELECTION_MARKER_COLOR}
        strokeOpacity={0.6}
      />
      <text
        x={columnCenter}
        y={HEADER_SPACE - 15}
        dy="0.35em"
        textAnchor="middle"
        fill={ELECTION_MARKER_COLOR}
        fontSize={MARKER_LABEL_PX}
        fontWeight={MARKER_LABEL_WEIGHT}
      >
        {text}
      </text>
    </g>
  );
}

/** The label of an election marker: its date when known, else its year. */
function electionLabel(election: ElectionYear | undefined, electionYear: string, t: Translate, lang: Language): string {
  const date = election?.voteTotals.date;
  if (!date) return `${t('election')} ${formatElectionLabel(electionYear, lang)}`;
  return `${t('electionMarker')} · ${formatElectionDate(date, lang)}`;
}

/** Render coalition composition and party lineage across cabinets. */
export default function ParliamentDiagram({
  coalitions,
  parties,
  elections = NO_ELECTIONS,
  range,
}: Readonly<ParliamentDiagramProps>) {
  const {lang, t} = useI18n();

  const electionsById = useMemo(
    () => new Map(elections.map((election) => [election.year, election])),
    [elections]
  );

  // The first cabinet after an election starts a new parliament: the seats changed there
  // because of the vote, not because of a cabinet change mid-term.
  const electionStarts = useMemo(() => {
    const electionYears = new Set(coalitions.map((coalition) => coalition.electionYear));
    return new Set(
      [...electionYears].map((electionYear) => electionYear && getCoalitionForElection(electionYear, coalitions))
    );
  }, [coalitions]);

  const cabinetCount = coalitions.length;
  const [hoveredParty, setHoveredParty] = useState<string | null>(null);
  const clearHover = useCallback(() => setHoveredParty(null), []);
  const selectedRange = range ?? defaultRange(cabinetCount);

  const start = Math.max(0, Math.min(selectedRange.start, cabinetCount - 1));
  const end = Math.max(start, Math.min(selectedRange.end, cabinetCount - 1));

  // The sitting cabinet's column runs until now: taken once, so a re-render does not
  // change its width.
  const [now] = useState(() => Date.now());

  // Derived layout is memoized so hover updates (local state) do not re-run the
  // effectively O(columns x blocks^2) edge/split computation on every mouse move.
  const {columns, edges, mergeEdges, splitEdges, columnsWidth, svgHeight} = useMemo(
    () => buildParliamentLayout(coalitions, parties, start, end, now),
    [coalitions, parties, start, end, now]
  );
  const legend = legendLayout(t('toleratingParty'), t('coalitionOpposition'), t('electionMarkerLegend'));
  const svgWidth = Math.max(columnsWidth, legend.width);

  // Hover highlight set: the hovered party plus its merge lineage; null when nothing is
  // hovered, and then nothing fades.
  const highlightedParties = useMemo(
    () => collectMergeLineage(hoveredParty, mergeEdges),
    [hoveredParty, mergeEdges]
  );
  const lineageRibbons = useMemo(() => {
    // A block's votes at the election its column's seats come from.
    const votesOf = (block: PartyBlock) => {
      const electionYear = columns[block.columnIndex]?.coalition.electionYear;
      return electionYear ? electionsById.get(electionYear)?.voteTotals.parties_votes[block.party] : undefined;
    };
    return buildLineageRibbons(edges, mergeEdges, splitEdges, votesOf);
  }, [edges, mergeEdges, splitEdges, columns, electionsById]);

  // Everything drawn that a hover does not change is worked out once per layout and
  // language; a hover then only lights up the parts of the hovered party's lineage.
  // Continuity ribbons first, then mergers and splits on top.
  const ribbonItems = useMemo(
    () => (['continuity', 'merge', 'split'] as const)
      .flatMap((kind) => lineageRibbons.filter((ribbon) => ribbon.kind === kind))
      .map((ribbon) => ribbonItem(ribbon, t)),
    [lineageRibbons, t]
  );
  // Source-to-target gradients of the mergers and splits (like the Alluvial diagram).
  const gradients = useMemo(
    () => ribbonItems.flatMap(({ribbon: {from, to}, gradientId}) => (gradientId ? [
      <RibbonGradient
        key={gradientId}
        id={gradientId}
        x1={from.x + from.width}
        x2={to.x}
        sourceColor={from.color}
        targetColor={to.color}
      />,
    ] : [])),
    [ribbonItems]
  );
  const blockItems = useMemo(
    () => columns.map((column, colIndex) => column.blocks.map((block) => blockItem(block, colIndex, t))),
    [columns, t]
  );
  const frames = useMemo(
    () => columns.map((column, colIndex) => {
      const {coalition} = column;
      const startsAfterElection = electionStarts.has(coalition) && coalition.electionYear !== undefined;
      const electionYear = coalition.electionYear ?? '';
      const markerText = startsAfterElection ? electionLabel(electionsById.get(electionYear), electionYear, t, lang) : null;
      return <ColumnFrame key={colIndex} column={column} colIndex={colIndex} markerText={markerText} svgHeight={svgHeight}/>;
    }),
    [columns, electionStarts, electionsById, t, lang, svgHeight]
  );

  if (columns.length === 0) return <EmptyState message={t('noCoalitionData')}/>;

  const isHighlighted = (party: string) => highlightedParties?.has(party) ?? false;

  return (
    <div className="relative w-full">

      {/* Horizontal scroll keeps every column at its natural, legible width instead of
          squashing a long selection down to illegible slivers. */}
      <div className="parliament-scroll overflow-x-auto">
        <svg
          data-export-chart
          width="100%"
          height={svgHeight}
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          style={{minWidth: svgWidth}}
          className="block parliament-chart"
          // While a party is hovered, index.css fades what is not part of its lineage.
          data-hovering={highlightedParties ? true : undefined}
          preserveAspectRatio="xMidYMid meet"
        >
        <defs>{gradients}</defs>

        {/* Election-to-election flows, mergers and split-offs (alluvial ribbons) */}
        {ribbonItems.map((item) => (
          <LineagePath key={item.key} item={item} lit={highlightedParties !== null && isRibbonLit(item, highlightedParties)}/>
        ))}

        {/* Party columns */}
        {columns.map(({coalition}, colIndex) => (
          <g key={`${coalition.name}-${coalition.inauguration}`}>
            {frames[colIndex]}
            {blockItems[colIndex]?.map((item) => (
              <PartyBlockGlyph
                key={item.key}
                item={item}
                lit={isHighlighted(item.block.party)}
                onHover={setHoveredParty}
                onLeave={clearHover}
              />
            ))}
          </g>
        ))}

        {/* Legend for the role vocabulary, drawn in the space reserved below the columns */}
        <g transform={`translate(${LABEL_SPACE}, ${svgHeight - 30})`} className="pointer-events-none">
          <rect
            width={LEGEND_SWATCH_WIDTH}
            height={11}
            rx={2}
            fill="var(--c-border-strong)"
            fillOpacity={0.35}
            stroke="var(--c-border-strong)"
            strokeWidth={2}
            strokeDasharray="4 3"
          />
          <text x={LEGEND_SWATCH_WIDTH + LEGEND_SYMBOL_GAP} y={10} className="fill-app-muted text-[10px]">
            {t('toleratingParty')}
          </text>

          <line
            x1={legend.rolesX}
            x2={legend.rolesX + LEGEND_DIVIDER_WIDTH}
            y1={5}
            y2={5}
            stroke="var(--c-divider-line)"
            strokeWidth={2}
            strokeDasharray="4 4"
          />
          <text x={legend.rolesX + LEGEND_DIVIDER_WIDTH + LEGEND_SYMBOL_GAP} y={10} className="fill-app-muted text-[10px]">
            {t('coalitionOpposition')}
          </text>
        </g>
        <g transform={`translate(${LABEL_SPACE}, ${svgHeight - 12})`} className="pointer-events-none">
          <rect width={LEGEND_SWATCH_WIDTH} height={11} rx={5.5} fill={ELECTION_MARKER_COLOR} fillOpacity={MARKER_PILL_OPACITY} stroke={ELECTION_MARKER_COLOR} strokeOpacity={0.6}/>
          <text x={LEGEND_SWATCH_WIDTH + LEGEND_SYMBOL_GAP} y={10} className="fill-app-muted text-[10px]">
            {t('electionMarkerLegend')}
          </text>
        </g>
        </svg>
      </div>
    </div>
  );
}
