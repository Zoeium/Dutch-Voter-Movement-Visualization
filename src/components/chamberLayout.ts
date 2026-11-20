// Hemicycle layout for the coalition explorer: one dot per seat, any chamber size.
import {zip} from '@/components/diagramUtils';

export interface PartySeat {
  partyId: string;
  label: string;
  color: string;
  seats: number;
}

export interface ChamberSeat {
  partyId: string;
  label: string;
  color: string;
  selected: boolean;
  x: number;
  y: number;
  row: number;
}

/** A straight, radial line between the seats that make a majority and the rest, with its label. */
export interface MajorityLine {
  /** Seats needed for a majority: more than half. */
  majority: number;
  /** The line's angle: 0 points right, π left. */
  angle: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  labelX: number;
  labelY: number;
}

export interface ChamberLayout {
  seats: ChamberSeat[];
  borderRadius: number;
  seatRadius: number;
  /** Null for an empty chamber. */
  majorityLine: MajorityLine | null;
}

const CHAMBER_CENTER_X = 300;
const CHAMBER_CENTER_Y = 294;
const CHAMBER_INNER_RADIUS = 76;
const CHAMBER_OUTER_RADIUS = 238;
const MAX_SEAT_RADIUS = 5;
// Room between the majority line and the edge of the seats beside it.
const MAJORITY_LINE_CLEARANCE = 2;

const sum = (values: number[]): number => values.reduce((total, value) => total + value, 0);

/**
 * The rows of a hemicycle with `rows` rows between the inner and outer radius: their
 * radius, the spacing between them, and how many seats fit on each arc at that spacing.
 */
function rowGeometry(rows: number): { radii: number[]; capacities: number[]; spacing: number } {
  const spacing = (CHAMBER_OUTER_RADIUS - CHAMBER_INNER_RADIUS) / (rows - 1);
  const radii = Array.from({length: rows}, (_, row) => CHAMBER_INNER_RADIUS + row * spacing);
  const capacities = radii.map((radius) => Math.floor((Math.PI * radius) / spacing) + 1);
  return {radii, capacities, spacing};
}

/**
 * Seats per row of a hemicycle holding `total` seats: the fewest rows whose arcs fit
 * every seat at the row spacing, with seats spread over the rows in proportion to
 * their length. Works for any chamber size (150 Dutch seats, 736 in the Bundestag).
 */
export function chamberRows(total: number): { radii: number[]; counts: number[]; spacing: number } {
  // More rows means a tighter spacing and more room, so this finds the fewest that fit.
  let rows = 2;
  while (sum(rowGeometry(rows).capacities) < total) rows += 1;
  const {radii, capacities, spacing} = rowGeometry(rows);

  // Largest-remainder share of the seats, never more than a row can hold.
  const radiusSum = sum(radii);
  const rowSeats = zip(radii, capacities).map(([radius, capacity]) => {
    const share = (total * radius) / radiusSum;
    return {capacity, count: Math.min(capacity, Math.floor(share)), remainder: share - Math.floor(share)};
  });
  const byRemainder = [...rowSeats].sort((a, b) => b.remainder - a.remainder);
  const placed = () => sum(rowSeats.map((row) => row.count));

  // Hand out the seats still missing, one per row in order of remainder, skipping rows
  // that are full. The rows hold at least `total` seats, so while seats are missing there
  // is always a row with room, and every round places at least one seat.
  let missing = total - placed();
  while (missing > 0) {
    const open = byRemainder.filter((row) => row.count < row.capacity);
    for (const row of open.slice(0, missing)) row.count += 1;
    missing = total - placed();
  }
  return {radii, counts: rowSeats.map((row) => row.count), spacing};
}

export function createChamberLayout(parties: PartySeat[], selectedParties: Set<string>): ChamberLayout {
  const positions: {x: number; y: number; row: number; angle: number}[] = [];
  // One entry per seat: the selected parties first, so they fill the chamber from the left.
  const seatsOf = (selected: boolean) =>
    parties.filter((party) => selectedParties.has(party.partyId) === selected).flatMap((party) =>
      Array.from({length: party.seats}, () => ({
        partyId: party.partyId,
        label: party.label,
        color: party.color,
        selected,
      }))
    );
  const partySeats = [...seatsOf(true), ...seatsOf(false)];
  if (partySeats.length === 0) {
    return {seats: [], borderRadius: CHAMBER_OUTER_RADIUS, seatRadius: MAX_SEAT_RADIUS, majorityLine: null};
  }

  const {radii, counts, spacing} = chamberRows(partySeats.length);
  const seatRadius = Math.min(MAX_SEAT_RADIUS, spacing * 0.4);
  const majority = Math.floor(partySeats.length / 2) + 1;

  // Seats fill the chamber from the left, so the first `majority` seats by angle make a
  // majority. Spread evenly, several rows can have a seat at exactly the angle where that
  // happens (the middle seat of a row), and a straight line there would cross them. So
  // the line's angle is taken from the even spread, and then each row opens a gap at it:
  // its needed seats spread evenly left of the gap, its other seats right of it.
  const even = evenPositions(radii, counts);
  const lastNeeded = even[majority - 1];
  const firstSpare = even[majority];
  const lineAngle = lastNeeded && firstSpare ? (lastNeeded.angle + firstSpare.angle) / 2 : Math.PI / 2;
  const neededPerRow = counts.map((_, row) => even.slice(0, majority).filter((position) => position.row === row).length);

  zip(radii, counts).forEach(([radius, rowCount], row) => {
    const needed = neededPerRow[row] ?? 0;
    // Half the gap, as an angle: the seats beside the line keep clear of it.
    const halfGap = Math.asin(Math.min(1, (seatRadius + MAJORITY_LINE_CLEARANCE) / radius));
    const angles = [
      ...spread(needed, Math.PI, lineAngle + halfGap),
      ...spread(rowCount - needed, 0, lineAngle - halfGap),
    ];
    for (const angle of angles) positions.push({...chamberPoint(radius, angle), row, angle});
  });

  // Hand out seats by angle, from the left, so each party fills a wedge of the chamber.
  positions.sort((a, b) => b.angle - a.angle || a.row - b.row);
  // chamberRows places exactly one position per seat, so seats and positions pair up.
  const seats = zip(partySeats, positions).map(([seat, {x, y, row}]) => ({...seat, x, y, row}));

  const borderRadius = CHAMBER_OUTER_RADIUS + spacing / 2 + seatRadius;
  const inner = chamberPoint(CHAMBER_INNER_RADIUS - seatRadius - 2, lineAngle);
  const outer = chamberPoint(borderRadius + 4, lineAngle);
  const label = chamberPoint(borderRadius + 14, lineAngle);
  const majorityLine = {
    majority,
    angle: lineAngle,
    x1: inner.x,
    y1: inner.y,
    x2: outer.x,
    y2: outer.y,
    labelX: label.x,
    labelY: label.y,
  };

  return {seats, borderRadius, seatRadius, majorityLine};
}

/** A point of the chamber at `radius` from its centre, at `angle` (0 right, π left). */
function chamberPoint(radius: number, angle: number): {x: number; y: number} {
  return {x: CHAMBER_CENTER_X + radius * Math.cos(angle), y: CHAMBER_CENTER_Y - radius * Math.sin(angle)};
}

/** Every seat's row and angle with the seats of each row spread evenly, sorted from the left. */
function evenPositions(radii: readonly number[], counts: readonly number[]): {row: number; angle: number}[] {
  return zip(radii, counts)
    .flatMap(([, count], row) => spread(count, Math.PI, 0).map((angle) => ({row, angle})))
    .sort((a, b) => b.angle - a.angle || a.row - b.row);
}

/** `count` angles evenly from `from` to `to`, both included; a single one sits at `from`. */
function spread(count: number, from: number, to: number): number[] {
  return Array.from({length: count}, (_, index) => (count > 1 ? from + ((to - from) * index) / (count - 1) : from));
}

