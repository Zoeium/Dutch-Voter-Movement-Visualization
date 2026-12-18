// The layout of the parliament diagram: a column per cabinet, a block per party sized by
// its seats, and the ribbons between them. Pure apart from measuring text, so the diagram
// can memoize it and it can be tested on its own.
import type {CoalitionData, PartyInfo} from '@/types';
import {getPartyColor, getPartyDisplayName, resolvePartyName} from '@/data/loader';
import {scaleToFill} from '@/components/diagramUtils';
import {collectMergeEdges, collectSplitEdges} from '@/components/lineage';

export interface PartyBlock {
  party: string;           // literal seat key (each key is its own block)
  canonical: string;       // resolved identity used for cross-column connection matching
  displayName: string;
  color: string;
  seats: number;
  role: PartyRole;         // coalition / tolerating party / opposition
  columnIndex: number;     // index within the SELECTED range
  height: number;          // proportional to seats
  width: number;           // proportional to the cabinet's time in office
  x: number;
  y: number;
}

export interface LineageRibbon {
  kind: 'continuity' | 'merge' | 'split';
  from: PartyBlock;
  to: PartyBlock;
  sourceSeats: number;
  targetSeats: number;
  sourceYTop: number;
  sourceYBottom: number;
  targetYTop: number;
  targetYBottom: number;
}

type RibbonSide = 'source' | 'target';

// Height of the seats of the largest chamber among the shown columns; smaller chambers
// are shorter in proportion to their number of seats.
const CHAMBER_HEIGHT = 450;
// Every block is at least one line of label text tall, so every party is named. Small
// parties are then taller than their share; the rest of the column stays proportional.
const MIN_BLOCK_HEIGHT = 12;
// Block height at which the in-block label steps up to the regular font size.
const MEDIUM_LABEL_HEIGHT = 24;
const SMALL_LABEL_PX = 9;
const MEDIUM_LABEL_PX = 12;
const LABEL_PADDING_X = 4;
export const LABEL_LINE_HEIGHT = 1.2;
const ROW_GAP = 6;
// Extra room inserted where a column changes role (coalition -> tolerating party ->
// opposition), so the three groups read as separate bands.
const ROLE_GAP = 26;
// A column's width follows the time its cabinet was in office (until the next cabinet's
// inauguration, or until today for the sitting one). Kept narrow so that a long selection
// still fits side by side, and so scrolling through all coalitions stays short.
const PX_PER_YEAR = 32;
// A cabinet that fell within months still gets a column wide enough for short labels.
const MIN_BLOCK_WIDTH = 44;
// The election pill above a column is at least this wide, so its date stays readable.
export const MIN_MARKER_WIDTH = 72;
const MS_PER_YEAR = 365.25 * 24 * 60 * 60 * 1000;
export const COLUMN_GAP = 42;
export const LABEL_SPACE = 40;
// Cabinet name, year in office and, for a cabinet formed after an election, the election marker.
export const HEADER_SPACE = 70;
export const LEGEND_SPACE = 62;
// The legend sits in the space reserved below the columns. Its items follow each other at
// the measured width of their (translated) text, and the drawing is never narrower than
// the legend, or it gets clipped on small selections.
const LEGEND_FONT_PX = 10;
const LEGEND_FONT_WEIGHT = 400;
export const LEGEND_SWATCH_WIDTH = 18;
export const LEGEND_DIVIDER_WIDTH = 28;
export const LEGEND_SYMBOL_GAP = 8;
const LEGEND_ITEM_GAP = 28;

/** How a party relates to the coalition of a column. */
export type PartyRole = 'coalition' | 'support' | 'opposition';

// Draw order within a column: coalition band, tolerating party, then opposition.
const ROLE_ORDER: Record<PartyRole, number> = {coalition: 0, support: 1, opposition: 2};

function setRibbonSpan(
  ribbon: LineageRibbon,
  side: RibbonSide,
  top: number,
  bottom: number
): void {
  if (side === 'source') {
    ribbon.sourceYTop = top;
    ribbon.sourceYBottom = bottom;
    return;
  }

  ribbon.targetYTop = top;
  ribbon.targetYBottom = bottom;
}

function setFullBlockSpans(block: PartyBlock, group: LineageRibbon[], side: RibbonSide): void {
  const bottom = block.y + block.height;
  for (const ribbon of group) {
    setRibbonSpan(ribbon, side, block.y, bottom);
  }
}

function compareRibbonCounterpart(a: LineageRibbon, b: LineageRibbon, side: RibbonSide): number {
  const aY = side === 'source' ? a.to.y : a.from.y;
  const bY = side === 'source' ? b.to.y : b.from.y;
  return aY - bY;
}

function getRibbonSeats(ribbon: LineageRibbon, side: RibbonSide): number {
  return side === 'source' ? ribbon.sourceSeats : ribbon.targetSeats;
}

function allocateRibbonGroup(
  block: PartyBlock,
  group: LineageRibbon[],
  side: RibbonSide
): void {
  const hasLineage = group.some((ribbon) => ribbon.kind !== 'continuity');
  if (!hasLineage) {
    setFullBlockSpans(block, group, side);
    return;
  }

  group.sort((a, b) => compareRibbonCounterpart(a, b, side));
  const totalSeats = group.reduce((total, ribbon) => total + getRibbonSeats(ribbon, side), 0);
  if (totalSeats === 0) {
    for (const ribbon of group) {
      setRibbonSpan(ribbon, side, block.y, block.y);
    }
    return;
  }

  // The block's own seat scale (columns can differ), shrunk only when the ribbons carry
  // more seats than the block holds.
  const blockScale = block.seats > 0 ? block.height / block.seats : 0;
  const pixelsPerSeat = Math.min(blockScale, block.height / totalSeats);
  let y = block.y;
  for (const ribbon of group) {
    const bottom = y + getRibbonSeats(ribbon, side) * pixelsPerSeat;
    setRibbonSpan(ribbon, side, y, bottom);
    y = bottom;
  }
}

// Canvas used to measure label widths, created on first use; null without one (outside a
// browser, or in jsdom).
let measureContext: CanvasRenderingContext2D | null | undefined;
const labelWidthCache = new Map<string, number>();

/**
 * Rendered width of a label in the page font (cached: every layout measures the same
 * labels again). Without a canvas, 0.6em per character.
 */
export function measureLabel(text: string, fontPx: number, fontWeight = 600): number {
  const key = `${fontWeight}|${fontPx}|${text}`;
  const cached = labelWidthCache.get(key);
  if (cached !== undefined) return cached;
  measureContext ??= typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
  let width = text.length * fontPx * 0.6;
  if (measureContext) {
    measureContext.font = `${fontWeight} ${fontPx}px ${getComputedStyle(document.body).fontFamily || 'sans-serif'}`;
    width = measureContext.measureText(text).width;
  }
  labelWidthCache.set(key, width);
  return width;
}

/** Shorten text with an ellipsis until it fits `maxWidth`. */
export function truncateToWidth(text: string, fontPx: number, maxWidth: number, fontWeight = 600): string {
  if (measureLabel(text, fontPx, fontWeight) <= maxWidth) return text;
  let end = text.length;
  while (end > 1 && measureLabel(`${text.slice(0, end).trimEnd()}…`, fontPx, fontWeight) > maxWidth) end--;
  return `${text.slice(0, end).trimEnd()}…`;
}

/**
 * Fit "Name (seats)" inside a block: one line when it fits, otherwise the name over
 * the seat count when the block is tall enough, otherwise a shortened name. A labelled
 * block always shows its seat count; the full name is in the block's tooltip.
 */
export function fitBlockLabel(
  name: string,
  seats: number,
  height: number,
  width: number
): { lines: string[]; fontPx: number } {
  // Every block is at least MIN_BLOCK_HEIGHT tall, which fits one line of the small font.
  const maxWidth = width - 2 * LABEL_PADDING_X;
  const fontPx = height >= MEDIUM_LABEL_HEIGHT ? MEDIUM_LABEL_PX : SMALL_LABEL_PX;
  const seatText = `(${seats})`;
  const oneLine = `${name} ${seatText}`;
  if (measureLabel(oneLine, fontPx) <= maxWidth) return {lines: [oneLine], fontPx};
  if (height >= 2 * fontPx * LABEL_LINE_HEIGHT + 4) {
    return {lines: [truncateToWidth(name, fontPx, maxWidth), seatText], fontPx};
  }
  const room = maxWidth - measureLabel(` ${seatText}`, fontPx);
  return {lines: [`${truncateToWidth(name, fontPx, room)} ${seatText}`], fontPx};
}


/**
 * Directed merge lineage of a party: the party itself plus every party it merged FROM
 * and every party it merged INTO (transitively). Sibling predecessors of the same merge
 * are deliberately excluded, so hovering PPR highlights PPR and GroenLinks - never PSP.
 */
export function collectMergeLineage(
  party: string | null,
  mergeEdges: { from: PartyBlock; to: PartyBlock }[]
): Set<string> | null {
  if (!party) return null;

  const predecessors = new Map<string, string[]>();
  const successors = new Map<string, string[]>();

  const add = (map: Map<string, string[]>, key: string, value: string) => {
    const values = map.get(key);
    if (!values) {
      map.set(key, [value]);
      return;
    }
    if (!values.includes(value)) values.push(value);
  };

  for (const {from, to} of mergeEdges) {
    add(successors, from.party, to.party);
    add(predecessors, to.party, from.party);
  }

  const related = new Set<string>([party]);
  const visit = (map: Map<string, string[]>) => {
    const stack = [party];
    while (stack.length > 0) {
      const current = stack.pop() as string;
      for (const next of map.get(current) ?? []) {
        if (related.has(next)) continue;
        related.add(next);
        stack.push(next);
      }
    }
  };

  visit(predecessors);
  visit(successors);

  return related;
}

/**
 * Allocate seat-proportional slices for split and merge ribbons. Each endpoint
 * stacks its flows in counterpart order, scaling down only when their combined
 * seat counts exceed that party's block.
 */
export function buildLineageRibbons(
  edges: { block: PartyBlock; next: PartyBlock }[],
  mergeEdges: { from: PartyBlock; to: PartyBlock }[],
  splitEdges: { from: PartyBlock; to: PartyBlock }[],
  votesOf: (block: PartyBlock) => number | undefined
): LineageRibbon[] {
  const ribbons: LineageRibbon[] = [
    ...edges.map(({block, next}) => ({
      kind: 'continuity' as const,
      from: block,
      to: next,
      sourceSeats: block.seats,
      targetSeats: next.seats,
      sourceYTop: 0,
      sourceYBottom: 0,
      targetYTop: 0,
      targetYBottom: 0,
    })),
    ...mergeEdges.map(({from, to}) => ({
      kind: 'merge' as const,
      from,
      to,
      sourceSeats: from.seats,
      targetSeats: to.seats,
      sourceYTop: 0,
      sourceYBottom: 0,
      targetYTop: 0,
      targetYBottom: 0,
    })),
    ...splitEdges.map(({from, to}) => ({
      kind: 'split' as const,
      from,
      to,
      sourceSeats: to.seats,
      targetSeats: to.seats,
      sourceYTop: 0,
      sourceYBottom: 0,
      targetYTop: 0,
      targetYBottom: 0,
    })),
  ];

  const sourceGroups = new Map<PartyBlock, LineageRibbon[]>();
  const targetGroups = new Map<PartyBlock, LineageRibbon[]>();
  for (const ribbon of ribbons) {
    const outgoing = sourceGroups.get(ribbon.from) ?? [];
    outgoing.push(ribbon);
    sourceGroups.set(ribbon.from, outgoing);

    const incoming = targetGroups.get(ribbon.to) ?? [];
    incoming.push(ribbon);
    targetGroups.set(ribbon.to, incoming);
  }

  for (const [block, group] of targetGroups) shareMergedBlock(block, group, votesOf);
  for (const [block, group] of sourceGroups) allocateRibbonGroup(block, group, 'source');
  for (const [block, group] of targetGroups) allocateRibbonGroup(block, group, 'target');

  return ribbons;
}

/**
 * Where parties merge into one block, divide that block between the incoming lines by
 * the votes each party won at its previous election, rather than giving each the whole
 * merged party's seats. Falls back to their seats when any of them has no vote count.
 */
function shareMergedBlock(
  block: PartyBlock,
  group: LineageRibbon[],
  votesOf: (block: PartyBlock) => number | undefined
): void {
  if (group.length < 2 || !group.some((ribbon) => ribbon.kind === 'merge')) return;
  const votes = group.map((ribbon) => votesOf(ribbon.from));
  const weights = votes.every((count) => count !== undefined && count > 0)
    ? (votes as number[])
    : group.map((ribbon) => ribbon.from.seats);
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total === 0) return;
  group.forEach((ribbon, index) => {
    ribbon.targetSeats = (block.seats * (weights[index] ?? 0)) / total;
  });
}

/** One cabinet's column in the diagram. */
export interface LayoutColumn {
  coalition: CoalitionData;
  /** Left edge; the width follows the cabinet's time in office. */
  x: number;
  width: number;
  blocks: PartyBlock[];
  /** y position of each role divider line (none when the column has one role). */
  dividers: number[];
}

export interface ParliamentLayout {
  /** The selected cabinets, left to right. */
  columns: LayoutColumn[];
  edges:{ block: PartyBlock; next: PartyBlock }[];
  mergeEdges: { from: PartyBlock; to: PartyBlock }[];
  splitEdges: { from: PartyBlock; to: PartyBlock }[];
  /** Width the columns need, margins included; the legend may need more. */
  columnsWidth: number;
  svgHeight: number;
}

/** How a party relates to the cabinet of a column. */
function getPartyRole(
  coalitionSet: Set<string>,
  supportSet: Set<string>,
  key: string
): PartyRole {
  if (coalitionSet.has(key)) {
    return 'coalition';
  }

  if (supportSet.has(key)) {
    return 'support';
  }

  return 'opposition';
}

function buildColumnBlocks(
  coalition: CoalitionData,
  colIndex: number,
  parties: PartyInfo[],
  x: number,
  width: number
): PartyBlock[] {
  const coalitionSet = new Set(coalition.coalition);
  const supportSet = new Set(coalition.support ?? []);

  // One block per party with seats (the keys of a seat map are unique).
  const list = Object.entries(coalition.seats)
    .filter(([, seats]) => seats > 0)
    .map(([key, seats]): PartyBlock => ({
      party: key,
      canonical: resolvePartyName(key, parties),
      displayName: getPartyDisplayName(key, parties),
      color: getPartyColor(key, parties),
      seats,
      role: getPartyRole(coalitionSet, supportSet, key),
      columnIndex: colIndex,
      height: 0,
      width,
      x,
      y: 0,
    }));

  // Coalition first, then a tolerating party, then the opposition; largest first in each.
  return list.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || b.seats - a.seats);
}

/** Total block height at `pxPerSeat`, with every block at least MIN_BLOCK_HEIGHT. */
function blockHeightsAt(list: PartyBlock[], pxPerSeat: number): number {
  return list.reduce((sum, block) => sum + Math.max(MIN_BLOCK_HEIGHT, block.seats * pxPerSeat), 0);
}

function totalSeatsOf(list: PartyBlock[]): number {
  return list.reduce((sum, block) => sum + block.seats, 0);
}

/**
 * Size the blocks of a column so that together they are `target` tall. Blocks too small
 * for a label are raised to MIN_BLOCK_HEIGHT and the larger ones share what is left in
 * proportion to their seats, so they never shrink below `minPxPerSeat` per seat.
 */
function sizeColumnBlocks(list: PartyBlock[], target: number, minPxPerSeat: number): void {
  const fill = scaleToFill(list.map((block) => block.seats), target, MIN_BLOCK_HEIGHT);
  const pxPerSeat = Math.max(minPxPerSeat, fill);
  for (const block of list) block.height = Math.max(MIN_BLOCK_HEIGHT, block.seats * pxPerSeat);
}

/** Number of role changes (coalition -> support -> opposition) down a column. */
function countRoleChanges(list: PartyBlock[]): number {
  return list.filter((block, idx) => idx > 0 && list[idx - 1]?.role !== block.role).length;
}

/** Room a column needs between its blocks, with the minimum row gap. */
function minimumGapHeight(list: PartyBlock[]): number {
  return Math.max(0, list.length - 1) * ROW_GAP + countRoleChanges(list) * ROLE_GAP;
}

/** Height of a column's blocks and its fixed gaps, with the minimum row gap. */
function minimumColumnHeight(list: PartyBlock[]): number {
  return list.reduce((sum, block) => sum + block.height, 0) + minimumGapHeight(list);
}

/**
 * Stack a column's blocks so that it ends at `columnHeight`: the blocks keep their
 * heights and the row gaps take up the rest, so a column with few parties gets wider
 * gaps instead of ending higher up than a column with as many seats.
 */
function layoutColumnBlocks(list: PartyBlock[], columnHeight: number): number[] {
  const rowGaps = Math.max(0, list.length - 1);
  const extra = Math.max(0, columnHeight - minimumColumnHeight(list));
  const rowGap = rowGaps > 0 ? ROW_GAP + extra / rowGaps : ROW_GAP;
  let y = HEADER_SPACE;
  const dividers: number[] = [];

  list.forEach((block, idx) => {
    block.y = y;
    y += block.height + rowGap;

    const next = list[idx + 1];
    if (next && next.role !== block.role) {
      dividers.push(y + ROLE_GAP / 2);
      y += ROLE_GAP;
    }
  });

  return dividers;
}

/** A party's block in each column joined to its block in the next column. */
function collectContinuityEdges(colBlocks: PartyBlock[][]): { block: PartyBlock; next: PartyBlock }[] {
  return colBlocks.slice(1).flatMap((nextList, index) => {
    const nextByParty = new Map(nextList.map((next) => [next.party, next]));
    return (colBlocks[index] ?? []).flatMap((block) => {
      const next = nextByParty.get(block.party);
      return next ? [{block, next}] : [];
    });
  });
}

/** Start of a cabinet's term in ms. */
function cabinetStart(coalition: CoalitionData): number {
  return Date.parse(`${coalition.inauguration}T12:00:00Z`);
}

/** Year the cabinet took office, for the labels. */
export function cabinetYear(coalition: CoalitionData): string {
  return coalition.inauguration.slice(0, 4);
}

/**
 * Column width of the cabinet at `index`: its time in office, which runs until the next
 * cabinet's inauguration (also when that one lies outside the selection), or until `now`
 * for the sitting cabinet.
 */
function cabinetColumnWidth(coalitions: CoalitionData[], index: number, now: number): number {
  const cabinet = coalitions[index];
  if (!cabinet) return MIN_BLOCK_WIDTH;
  const next = coalitions[index + 1];
  const years = ((next ? cabinetStart(next) : now) - cabinetStart(cabinet)) / MS_PER_YEAR;
  return Number.isFinite(years) ? Math.max(MIN_BLOCK_WIDTH, years * PX_PER_YEAR) : MIN_BLOCK_WIDTH;
}

/**
 * Build every derived item for the currently selected range. Kept pure and
 * module-level so the component can memoize it and hover updates stay cheap.
 */
export function buildParliamentLayout(
  coalitions: CoalitionData[],
  parties: PartyInfo[],
  start: number,
  end: number,
  now: number
): ParliamentLayout {
  // Place the columns side by side, each as wide as its cabinet's time in office.
  let nextX = LABEL_SPACE;
  const placed = coalitions.slice(start, end + 1).map((coalition, colIndex) => {
    const x = nextX;
    const width = cabinetColumnWidth(coalitions, start + colIndex, now);
    nextX += width + COLUMN_GAP;
    return {coalition, x, width, blocks: buildColumnBlocks(coalition, colIndex, parties, x, width)};
  });
  const colBlocks = placed.map((column) => column.blocks);

  // One scale for every column, so a column's height follows its number of seats: the
  // Dutch chamber grows from 100 to 150 seats in 1956, Italy's shrinks to 400 in 2022.
  // On top of that, every column gets the same room for raising small parties to label
  // height and for the gaps, so columns with as many seats end at the same height.
  const maxSeats = Math.max(0, ...colBlocks.map(totalSeatsOf));
  const pxPerSeat = maxSeats > 0 ? CHAMBER_HEIGHT / maxSeats : 0;
  const raise = Math.max(0, ...colBlocks.map((list) => blockHeightsAt(list, pxPerSeat) - totalSeatsOf(list) * pxPerSeat));
  const gapHeight = Math.max(0, ...colBlocks.map(minimumGapHeight));
  const columns = placed.map((column): LayoutColumn => {
    const blocksHeight = totalSeatsOf(column.blocks) * pxPerSeat + raise;
    sizeColumnBlocks(column.blocks, blocksHeight, pxPerSeat);
    return {...column, dividers: layoutColumnBlocks(column.blocks, blocksHeight + gapHeight)};
  });

  const columnsWidth = nextX - COLUMN_GAP + LABEL_SPACE;
  const maxColHeight = Math.max(
    0,
    ...colBlocks.map((list) => {
      const last = list.at(-1);
      return last ? last.y + last.height : 0;
    })
  );
  const svgHeight = Math.ceil(maxColHeight + LEGEND_SPACE);

  const edges = collectContinuityEdges(colBlocks);
  const mergeEdges = collectMergeEdges(colBlocks, parties);
  const splitEdges = collectSplitEdges(colBlocks, parties);

  return {columns, edges, mergeEdges, splitEdges, columnsWidth, svgHeight};
}

/** Where the legend's items start, and how wide it is, for its translated texts. */
export function legendLayout(tolerating: string, roles: string, election: string): {rolesX: number; width: number} {
  const measure = (text: string) => measureLabel(text, LEGEND_FONT_PX, LEGEND_FONT_WEIGHT);
  const rolesX = LEGEND_SWATCH_WIDTH + LEGEND_SYMBOL_GAP + measure(tolerating) + LEGEND_ITEM_GAP;
  const firstRow = rolesX + LEGEND_DIVIDER_WIDTH + LEGEND_SYMBOL_GAP + measure(roles);
  const secondRow = LEGEND_SWATCH_WIDTH + LEGEND_SYMBOL_GAP + measure(election);
  return {rolesX: Math.ceil(rolesX), width: Math.ceil(Math.max(firstRow, secondRow) + 2 * LABEL_SPACE)};
}
