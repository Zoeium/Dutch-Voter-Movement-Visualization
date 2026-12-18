import {afterEach, describe, expect, it} from 'vitest';
import type {CoalitionData, ElectionYear, PartyInfo, VoteTotals, VoterMovement} from '@/types';
import {requestUrl, serveData} from '../../preload';
import {
  buildComparison,
  buildMultiElectionFlows,
  createDataStore,
  getCoalitionForElection,
  getElectionSeats,
  getPartyColor,
  getPartyDisplayName,
  loadCoalitions,
  isCountryLoaded,
  loadCountries,
  loadCountryData,
  loadParties,
  normalizeDataSource,
  resolvePartyName,
} from '@/data/loader';

describe('normalizeDataSource', () => {
  it('accepts a plain name or a name with a link', () => {
    expect(normalizeDataSource('Kiesraad')).toEqual({name: 'Kiesraad', url: ''});
    expect(normalizeDataSource({name: 'SCB', url: ' https://scb.se '})).toEqual({name: 'SCB', url: 'https://scb.se'});
  });

  it('drops links that are not http(s), and keeps the name', () => {
    expect(normalizeDataSource({name: 'X', url: 'javascript:alert(1)'})).toEqual({name: 'X', url: ''});
    expect(normalizeDataSource({name: 'X', url: 42})).toEqual({name: 'X', url: ''});
  });

  it('rejects a source without a name', () => {
    expect(normalizeDataSource('')).toBeNull();
    expect(normalizeDataSource(null)).toBeNull();
    expect(normalizeDataSource(7)).toBeNull();
    expect(normalizeDataSource({url: 'https://x.org'})).toBeNull();
  });
});

describe('buildMultiElectionFlows across three elections', () => {
  const elections = [
    election('2016', {a: 500, b: 500}),
    election('2020', {a: 600, b: 400, unknown: 50}, [movement('a', {a: 90, b: 10}), movement('b', {b: 100})]),
    election('2024', {a: 400, b: 600}, [movement('a', {a: 100}), movement('b', {b: 60, a: 40})]),
  ];

  it('sizes a middle block for the selected party by the larger of its flows in and out', () => {
    const {nodes} = buildMultiElectionFlows(elections, parties, 'a');
    // In 2020, 540 voters came into A; 400 + 240 = 640 left it for A and B in 2024.
    expect(nodes.find((node) => node.id === '1:a')?.value).toBe(640);
  });

  it('counts votes for parties without a definition as other', () => {
    const {links} = buildMultiElectionFlows(
      [election('2020', {a: 500, b: 400, unknown: 100}), election('2024', {a: 500, other: 100}, [movement('other', {other: 100})])],
      parties,
      null
    );
    expect(links.find((link) => link.source === '0:other')?.value).toBe(100);
  });
});

const parties: PartyInfo[] = [
  {party: 'a', display_name: 'Party A', color: '#111111'},
  {party: 'b', display_name: 'Party B', color: '#222222'},
  {party: 'not_voted', display_name: 'Did not vote', color: '#333333'},
  {party: 'other', display_name: 'Other', color: '#444444'},
];

function totals(partiesVotes: Record<string, number>, notVoted = 100): VoteTotals {
  const valid = Object.values(partiesVotes).reduce((sum, votes) => sum + votes, 0);
  return {
    date: '2020-01-01',
    source: {name: 'test', url: ''},
    electorate: valid + notVoted,
    not_voted: notVoted,
    total_votes: valid,
    non_valid_votes: 0,
    blanco_votes: 0,
    valid_votes: valid,
    parties_votes: partiesVotes,
  };
}

function election(year: string, partiesVotes: Record<string, number>, movements: VoterMovement[] = []): ElectionYear {
  return {year, voteTotals: totals(partiesVotes), movements};
}

const movement = (party: string, origins: Record<string, number>): VoterMovement => ({
  party,
  vote_last_election_in_percentile: origins,
});

const cabinet = (name: string, electionYear: string, seats: Record<string, number>): CoalitionData => ({
  name,
  inauguration: `${electionYear}-06-01`,
  electionYear,
  coalition: ['a'],
  seats,
});

describe('buildMultiElectionFlows', () => {
  const first = election('2020', {a: 600, b: 400});
  const second = election('2024', {a: 500, b: 500}, [
    movement('a', {a: 80, b: 20}),
    movement('b', {b: 70, a: 20, not_voted: 10}),
  ]);

  it('turns movement percentages into vote flows between adjacent elections', () => {
    const {links} = buildMultiElectionFlows([first, second], parties, null);
    const value = (source: string, target: string) =>
      links.find((link) => link.source === source && link.target === target)?.value;

    expect(links).toHaveLength(5);
    expect(value('0:a', '1:a')).toBe(400);
    expect(value('0:b', '1:a')).toBe(100);
    expect(value('0:b', '1:b')).toBe(350);
    expect(value('0:a', '1:b')).toBe(100);
    expect(value('0:not_voted', '1:b')).toBe(50);
  });

  it('keeps only flows touching the selected party', () => {
    const {links} = buildMultiElectionFlows([first, second], parties, 'b');
    expect(links).toHaveLength(4);
    expect(links.every((link) => link.source === '0:b' || link.target === '1:b')).toBe(true);
  });

  it('groups parties without a party file as "other"', () => {
    const withUnknown = election('2024', {a: 1000}, [movement('a', {a: 50, unknown: 50})]);
    const {links} = buildMultiElectionFlows([first, withUnknown], parties, null);
    expect(links.map((link) => link.source).sort((a, b) => a.localeCompare(b))).toEqual(['0:a', '0:other']);
  });

  it('returns nothing when no election has movement data', () => {
    expect(buildMultiElectionFlows([first, election('2024', {a: 1})], parties, null)).toEqual({nodes: [], links: []});
  });
});

describe('buildComparison', () => {
  const elections = [election('2020', {a: 600, b: 400}), election('2024', {a: 500, b: 500}), election('2028', {a: 1})];
  const coalitions = [cabinet('One', '2020', {a: 6}), cabinet('Two', '2024', {a: 5, b: 5})];

  it('compares votes, shares and seats per party', () => {
    const {rows} = buildComparison(elections, '2020', '2024', coalitions, parties);
    const b = rows.find((row) => row.partyId === 'b');
    expect(b).toMatchObject({label: 'Party B', votesA: 400, votesB: 500, voteChange: 100, seatsB: 5});
    expect(b?.shareA).toBeCloseTo(40);
    expect(b?.shareChange).toBeCloseTo(10);
  });

  it('counts a party missing from a seat map as 0 seats, not unknown', () => {
    const b = buildComparison(elections, '2020', '2024', coalitions, parties).rows.find((row) => row.partyId === 'b');
    expect(b).toMatchObject({seatsA: 0, seatChange: 5});
  });

  it('marks seats unknown when the election has no cabinet', () => {
    const a = buildComparison(elections, '2024', '2028', coalitions, parties).rows.find((row) => row.partyId === 'a');
    expect(a).toMatchObject({seatsA: 5, seatsB: null, seatChange: null});
  });

  it('totals the valid votes and seats of both elections', () => {
    expect(buildComparison(elections, '2020', '2024', coalitions, parties).totals).toEqual({
      validVotesA: elections[0]?.voteTotals.valid_votes,
      validVotesB: elections[1]?.voteTotals.valid_votes,
      seatsA: 6,
      seatsB: 10,
    });
    expect(buildComparison(elections, '2024', '2028', coalitions, parties).totals.seatsB).toBeNull();
  });

  it('returns no rows for the same election twice or an unknown election', () => {
    expect(buildComparison(elections, '2020', '2020', coalitions, parties).rows).toEqual([]);
    expect(buildComparison(elections, '2020', '1999', coalitions, parties).rows).toEqual([]);
  });
});

describe('cabinet lookup', () => {
  it('uses the first cabinet formed after an election', () => {
    const coalitions = [cabinet('First', '2020', {a: 1}), cabinet('Later', '2020', {a: 2})];
    expect(getCoalitionForElection('2020', coalitions)?.name).toBe('First');
    expect(getElectionSeats('2020', coalitions)).toEqual({a: 1});
    expect(getElectionSeats('2024', coalitions)).toBeNull();
  });

  // Regression: a cabinet sworn in earlier in an election year belongs to the previous election.
  it.each([
    ['nl', '1982', 'Lubbers I'],
    ['nl', '1972', 'Den Uyl'],
    ['nl', '2006', 'Balkenende IV'],
    ['uk', '1974-02', 'Wilson III'],
    ['uk', '1974-10', 'Wilson IV'],
  ])('links the %s %s election to %s', (country, year, name) => {
    expect(getCoalitionForElection(year, loadCoalitions(country))?.name).toBe(name);
  });
});

describe('party lookup', () => {
  const lineage: PartyInfo[] = [
    {party: 'new', display_name: 'New', color: '#abcdef', previous_names: ['old']},
    {party: 'old', display_name: 'Old', color: '#fedcba'},
  ];

  it('resolves a previous name to its successor', () => {
    expect(resolvePartyName('old', lineage)).toBe('new');
    expect(resolvePartyName('unknown', lineage)).toBe('unknown');
  });

  it('keeps the own name and colour of a predecessor that has a party file', () => {
    expect(getPartyDisplayName('old', lineage)).toBe('Old');
    expect(getPartyColor('old', lineage)).toBe('#fedcba');
  });

  it('falls back to the raw name and a neutral colour', () => {
    expect(getPartyDisplayName('unknown', lineage)).toBe('unknown');
    expect(getPartyColor('unknown', lineage)).toBe('#6b7280');
  });
});

describe('loadCountries', () => {
  it('lists every country with a name in both interface languages', () => {
    const countries = loadCountries();
    expect(countries.map((country) => country.id)).toEqual(expect.arrayContaining(['de', 'nl', 'se', 'uk']));
    for (const country of countries) {
      expect(country.name.en).not.toBe('');
      expect(country.name.nl).not.toBe('');
    }
  });
});

describe('loadCountryData', () => {
  it('downloads a country once, and reports it as loaded', async () => {
    const first = loadCountryData('nl');
    expect(loadCountryData('nl')).toBe(first);
    await first;
    expect(isCountryLoaded('nl')).toBe(true);
    expect(isCountryLoaded('xx')).toBe(false);
  });
});

describe('downloading the data', () => {
  // Each test starts from a new store, which has downloaded nothing, as on a first visit.
  /** Serve the real data, except for files whose name matches `failing`. */
  const failFor = (failing: RegExp, status = 500) => (input: RequestInfo | URL) =>
    failing.test(requestUrl(input))
      ? Promise.resolve(new Response('Server error', {status}))
      : serveData(input);

  afterEach(() => {
    globalThis.fetch = serveData;
  });

  it('downloads the list of countries once, always checking for a newer one', async () => {
    const requests: {url: string; cache?: RequestCache}[] = [];
    globalThis.fetch = (input, init) => {
      requests.push({url: requestUrl(input), cache: init?.cache});
      return serveData(input);
    };
    const loader = createDataStore();
    expect(loader.isManifestLoaded()).toBe(false);
    expect(loader.loadCountries()).toEqual([]);

    const first = loader.loadManifest();
    expect(loader.loadManifest()).toBe(first);
    expect((await first).map((country) => country.id)).toEqual(loadCountries().map((country) => country.id));
    expect(loader.isManifestLoaded()).toBe(true);
    expect(requests).toEqual([{url: '/data/manifest.json', cache: 'no-cache'}]);
  });

  it('tells the day the data last changed, once the list of countries is downloaded', async () => {
    const loader = createDataStore();
    expect(loader.getDataUpdated()).toBeNull();
    await loader.loadManifest();
    expect(loader.getDataUpdated()).toBe('2026-12-03');
  });

  it('knows no date for data compiled without one', async () => {
    const real = JSON.parse(await (await serveData('/data/manifest.json')).text()) as object;
    globalThis.fetch = () => Promise.resolve(Response.json({...real, updated: null}));
    const loader = createDataStore();
    await loader.loadManifest();
    expect(loader.getDataUpdated()).toBeNull();
  });

  it('downloads the list of countries first when a country is asked for', async () => {
    const loader = createDataStore();
    await loader.loadCountryData('se');
    expect(loader.isManifestLoaded()).toBe(true);
    expect(loader.loadParties('se').length).toBeGreaterThan(0);
  });

  it('refuses data of another layout than the app reads', async () => {
    globalThis.fetch = () => Promise.resolve(Response.json({schema: 999, updated: null, commit: null, countries: []}));
    const loader = createDataStore();
    await expect(loader.loadManifest()).rejects.toThrow(/layout 999.*Reload the page/);
    expect(loader.isManifestLoaded()).toBe(false);
  });

  it('tries the list of countries again after a failed download', async () => {
    globalThis.fetch = failFor(/manifest/, 404);
    const loader = createDataStore();
    await expect(loader.loadManifest()).rejects.toThrow('Could not download the election data (manifest.json: 404)');
    globalThis.fetch = serveData;
    expect((await loader.loadManifest()).length).toBeGreaterThan(0);
  });

  it('tries a country again after a failed download', async () => {
    globalThis.fetch = failFor(/\/nl\./);
    const loader = createDataStore();
    await expect(loader.loadCountryData('nl')).rejects.toThrow(/nl\.[0-9a-f]{10}\.json: 500/);
    expect(loader.isCountryLoaded('nl')).toBe(false);
    globalThis.fetch = serveData;
    await loader.loadCountryData('nl');
    expect(loader.isCountryLoaded('nl')).toBe(true);
    expect(loader.loadAllElections('nl').length).toBeGreaterThan(10);
  });

  it('keeps what it downloads to itself', async () => {
    const loader = createDataStore();
    expect(isCountryLoaded('nl')).toBe(true);
    expect(loader.isCountryLoaded('nl')).toBe(false);
    expect(loader.loadParties('nl')).toEqual([]);
    await loader.loadCountryData('nl');
    expect(loader.loadParties('nl')).toEqual(loadParties('nl'));
  });

  it('has nothing to download for a country without data', async () => {
    const loader = createDataStore();
    await loader.loadCountryData('xx');
    expect(loader.isCountryLoaded('xx')).toBe(true);
    expect(loader.loadParties('xx')).toEqual([]);
  });
});
