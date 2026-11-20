import {describe, expect, it} from 'vitest';
import {chamberRows, createChamberLayout, type PartySeat} from '@/components/chamberLayout';

const party = (partyId: string, seats: number): PartySeat => ({partyId, label: partyId, color: '#000000', seats});

describe('chamberRows', () => {
  // Regression: the old fixed layout held at most 162 seats.
  it.each([150, 230, 349, 630, 650, 736])('places all %i seats', (total) => {
    const {counts} = chamberRows(total);
    expect(counts.reduce((sum, count) => sum + count, 0)).toBe(total);
  });

  it('gives longer outer rows more seats', () => {
    const {counts} = chamberRows(650);
    expect(counts.at(-1) ?? 0).toBeGreaterThan(counts[0] ?? 0);
  });
});

describe('createChamberLayout', () => {
  const parties = [party('a', 400), party('b', 200), party('c', 50)];

  it('draws one dot per seat, also for large chambers', () => {
    expect(createChamberLayout(parties, new Set()).seats).toHaveLength(650);
  });

  it('colours exactly the seats of the selected parties', () => {
    const selected = createChamberLayout(parties, new Set(['b', 'c'])).seats.filter((seat) => seat.selected);
    expect(selected).toHaveLength(250);
    expect(new Set(selected.map((seat) => seat.partyId))).toEqual(new Set(['b', 'c']));
  });

  it('changes the coloured seats when the selection changes', () => {
    const count = (ids: string[]) => createChamberLayout(parties, new Set(ids)).seats.filter((seat) => seat.selected).length;
    expect([count([]), count(['c']), count(['a']), count(['a', 'b', 'c'])]).toEqual([0, 50, 400, 650]);
  });

  it('keeps every dot inside the drawing', () => {
    const {seats, borderRadius} = createChamberLayout(parties, new Set());
    expect(borderRadius).toBeLessThanOrEqual(300);
    for (const seat of seats) {
      expect(seat.x).toBeGreaterThanOrEqual(0);
      expect(seat.x).toBeLessThanOrEqual(600);
      expect(seat.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('handles an empty chamber', () => {
    expect(createChamberLayout([], new Set()).seats).toEqual([]);
    expect(createChamberLayout([], new Set()).majorityLine).toBeNull();
  });

  it('needs more than half of the seats for a majority', () => {
    expect(createChamberLayout([party('a', 76), party('b', 74)], new Set(['a'])).majorityLine?.majority).toBe(76);
    expect(createChamberLayout([party('a', 349)], new Set()).majorityLine?.majority).toBe(175);
  });

  // 150 seats has the middle seat of several rows at exactly 90°, where a straight line
  // would run through them; 1 seat has a row without a seat after the majority.
  it.each([1, 2, 5, 101, 150, 349, 650, 736])('keeps the %i seats clear of the straight majority line', (total) => {
    const {seats, seatRadius, majorityLine} = createChamberLayout([party('a', total)], new Set());
    const line = majorityLine as NonNullable<typeof majorityLine>;
    // The line is straight and radial: both ends lie at its angle from the centre.
    for (const [x, y] of [[line.x1, line.y1], [line.x2, line.y2]] as const) {
      expect(Math.atan2(294 - y, x - 300)).toBeCloseTo(line.angle);
    }
    seats.forEach((seat, index) => {
      const dx = seat.x - 300;
      const dy = 294 - seat.y;
      const offset = Math.atan2(dy, dx) - line.angle;
      // Clear of the line, left of it when a majority needs the seat and right of it otherwise.
      expect(Math.hypot(dx, dy) * Math.abs(Math.sin(offset))).toBeGreaterThan(seatRadius);
      expect(Math.sign(offset)).toBe(index < line.majority ? 1 : -1);
    });
  });

  it.each([5, 101, 150, 349, 650, 736])('never lets two of the %i seats overlap', (total) => {
    const {seats, seatRadius} = createChamberLayout([party('a', total)], new Set());
    let closest = Infinity;
    seats.forEach((seat, index) => {
      for (const other of seats.slice(index + 1)) closest = Math.min(closest, Math.hypot(seat.x - other.x, seat.y - other.y));
    });
    expect(closest).toBeGreaterThanOrEqual(2 * seatRadius);
  });
});
