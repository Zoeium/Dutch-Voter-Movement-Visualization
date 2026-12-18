// Party lineage between parliament columns: continuations, mergers, splits,
// temporary alliances and parties rejoining. Pure, so it can be tested on its own.
import type {PartyInfo} from '@/types';
import {findParty, partyIndex} from '@/data/partyIndex';

/** The part of a party block the lineage needs: its own key and its resolved identity. */
export interface LineageBlock {
  party: string;
  canonical: string;
}

export type LineageEdge<T extends LineageBlock = LineageBlock> = { from: T; to: T };

/** Each party's relations to others, by its own id. */
type Relations = ReadonlyMap<string, PartyInfo>;

/** Party ids present in a column, to tell appearing and disappearing parties apart. */
function partiesIn(list: LineageBlock[]): Set<string> {
  return new Set(list.map((block) => block.party));
}

function pushUnique<T extends LineageBlock>(edges: LineageEdge<T>[], from: T, to: T): void {
  if (from.party === to.party) return;
  if (!edges.some((edge) => edge.from === from && edge.to === to)) edges.push({from, to});
}

/**
 * Lines into a party from the previous column. Drawn whenever a party appears or
 * reappears (not only the first time), and whenever one disappears into another, so
 * temporary splits that rejoin and temporary alliances that break up are shown too:
 *   - a party that appears takes over its predecessors (previous_names) and the members
 *     of its alliance (alliance_of) that no longer run on their own;
 *   - a party that disappears flows into the party that continues it, the alliance it
 *     joined, or the party it rejoined (rejoined).
 */
export function collectMergeEdges<T extends LineageBlock>(colBlocks: T[][], parties: PartyInfo[]): LineageEdge<T>[] {
  const edges: LineageEdge<T>[] = [];
  const relations = partyIndex(parties).byKey;

  for (const [previousList, list] of adjacentPairs(colBlocks)) {
    const step = {
      previous: new Map(previousList.map((block) => [block.party, block])),
      previousPresent: partiesIn(previousList),
      current: partiesIn(list),
    };
    for (const block of list) {
      for (const from of mergeSourcesOf(block, relations.get(block.party), step)) pushUnique(edges, from, block);
    }
    appendDisappearingEdges(edges, previousList, list, step.current, relations);
  }

  return edges;
}

/** Each column with the one after it. */
function adjacentPairs<T>(columns: T[][]): [T[], T[]][] {
  return columns.slice(1).map((list, index): [T[], T[]] => [columns[index] ?? [], list]);
}

/** Parties of the previous column that are gone now flow into the party they continue in. */
function appendDisappearingEdges<T extends LineageBlock>(
  edges: LineageEdge<T>[],
  previousList: T[],
  list: T[],
  current: Set<string>,
  relations: Relations
): void {
  for (const from of previousList.filter((block) => !current.has(block.party))) {
    for (const to of list.filter((block) => continuesInto(from, block, relations))) pushUnique(edges, from, to);
  }
}

interface MergeStep<T> {
  previous: Map<string, T>;
  previousPresent: Set<string>;
  current: Set<string>;
}

/**
 * Blocks in the previous column that flow into an appearing party: its predecessors, and
 * members of its alliance that stop running separately in this column.
 */
function mergeSourcesOf<T extends LineageBlock>(block: T, info: PartyInfo | undefined, step: MergeStep<T>): T[] {
  const predecessors = step.previousPresent.has(block.party) ? [] : info?.previous_names ?? [];
  const joiningMembers = (info?.alliance_of ?? []).filter((member) => !step.current.has(member));
  return [...predecessors, ...joiningMembers]
    .map((party) => step.previous.get(party))
    .filter((from): from is T => from !== undefined);
}

/** A disappearing party continues in `to`: its successor, or the party it rejoined. */
function continuesInto(from: LineageBlock, to: LineageBlock, relations: Relations): boolean {
  const successorOf = relations.get(to.party)?.previous_names ?? [];
  const rejoined = relations.get(from.party)?.rejoined ?? [];
  return successorOf.includes(from.party) || rejoined.includes(to.party) || rejoined.includes(to.canonical);
}

/**
 * Lines out of a party into one that appears or reappears in the next column: a party
 * splitting off (split_off), and members leaving an alliance that ended (alliance_of).
 * Nothing leads into the first column: a split before it happened before the first
 * cabinet shown.
 */
export function collectSplitEdges<T extends LineageBlock>(colBlocks: T[][], parties: PartyInfo[]): LineageEdge<T>[] {
  const edges: LineageEdge<T>[] = [];
  const relations = partyIndex(parties).byKey;

  for (const [previousList, list] of adjacentPairs(colBlocks)) {
    const previousPresent = partiesIn(previousList);
    for (const block of list.filter((candidate) => !previousPresent.has(candidate.party))) {
      const from = splitParentBlock(block, previousList, parties);
      if (from) pushUnique(edges, from, block);
      for (const alliance of alliancesLeftBy(block, previousList, relations)) pushUnique(edges, alliance, block);
    }
  }

  return edges;
}

/** Alliances in the previous column that `block` was part of: it runs on its own again. */
function alliancesLeftBy<T extends LineageBlock>(block: T, previousList: T[], relations: Relations): T[] {
  return previousList.filter((alliance) => (relations.get(alliance.party)?.alliance_of ?? []).includes(block.party));
}

/**
 * The block of the party `block` split off from, if it is among `candidates`. The party's
 * own entry comes before the previous names: `ppr` is also a previous name of groenlinks,
 * which sorts first, so looking up by name alone would never read ppr.yaml.
 */
function splitParentBlock<T extends LineageBlock>(block: T, candidates: T[], parties: PartyInfo[]): T | undefined {
  const parent = findParty(block.party, parties)?.split_off?.[0];
  if (!parent) return undefined;
  return candidates.find((candidate) => candidate.party === parent || candidate.canonical === parent);
}
