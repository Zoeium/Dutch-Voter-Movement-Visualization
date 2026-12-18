// A country's parties by id and by every name they went by: one index per list of parties,
// built the first time it is needed and kept as long as the list. Lists are not changed
// once loaded, so an index never goes stale.
import type {PartyInfo} from '@/types';

export interface PartyIndex {
  /** Each party by its own id. */
  byKey: ReadonlyMap<string, PartyInfo>;
  /**
   * The party a name belongs to: a party id or one of its previous names. The first
   * party in the list that uses a name wins, so a name that is both a party of its own
   * and a previous name of an earlier party (ppr, before GroenLinks) resolves to the
   * earlier party.
   */
  byName: ReadonlyMap<string, PartyInfo>;
}

const indexes = new WeakMap<readonly PartyInfo[], PartyIndex>();

function createPartyIndex(parties: readonly PartyInfo[]): PartyIndex {
  const byKey = new Map<string, PartyInfo>();
  const byName = new Map<string, PartyInfo>();
  const addFirst = (map: Map<string, PartyInfo>, name: string, party: PartyInfo) => {
    if (!map.has(name)) map.set(name, party);
  };

  for (const party of parties) {
    addFirst(byKey, party.party, party);
    addFirst(byName, party.party, party);
    for (const previousName of party.previous_names ?? []) addFirst(byName, previousName, party);
  }

  return {byKey, byName};
}

/** The index of a list of parties. */
export function partyIndex(parties: readonly PartyInfo[]): PartyIndex {
  let index = indexes.get(parties);
  if (!index) {
    index = createPartyIndex(parties);
    indexes.set(parties, index);
  }
  return index;
}

/**
 * The party a name refers to: the party with that id, else the first party that went by
 * that name before (previous_names).
 */
export function findParty(name: string, parties: readonly PartyInfo[]): PartyInfo | undefined {
  const {byKey, byName} = partyIndex(parties);
  return byKey.get(name) ?? byName.get(name);
}
