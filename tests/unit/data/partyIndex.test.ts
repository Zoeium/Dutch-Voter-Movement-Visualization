import {describe, expect, it} from 'vitest';
import type {PartyInfo} from '@/types';
import {findParty, partyIndex} from '@/data/partyIndex';

const party = (id: string, relations: Partial<PartyInfo> = {}): PartyInfo => ({party: id, display_name: id, color: '#000000', ...relations});

describe('party index', () => {
  // GroenLinks took over the names of the PPR and CPN; the PPR also has a file of its own.
  const parties = [party('gl', {previous_names: ['ppr', 'cpn']}), party('ppr', {split_off: ['kvp']}), party('kvp')];

  it('finds a party by its own id before the party that took its name over', () => {
    expect(findParty('ppr', parties)?.split_off).toEqual(['kvp']);
    expect(partyIndex(parties).byName.get('ppr')?.party).toBe('gl');
  });

  it('finds the party that took a name over, and nothing for an unknown name', () => {
    expect(findParty('cpn', parties)?.party).toBe('gl');
    expect(findParty('unknown', parties)).toBeUndefined();
  });

  it('keeps the first party with an id', () => {
    const twice = [party('a', {color: '#111111'}), party('a', {color: '#222222'})];
    expect(findParty('a', twice)?.color).toBe('#111111');
  });

  it('builds the index of a list once', () => {
    expect(partyIndex(parties)).toBe(partyIndex(parties));
    expect(partyIndex([...parties])).not.toBe(partyIndex(parties));
  });
});
