import {describe, expect, it} from 'vitest';
import {defaultRange} from '@/components/diagramUtils';
import {loadAllElections, loadCoalitions, loadElections, loadParties} from '@/data/loader';
import {translations, type TranslationKey} from '@/i18n';
import {stateToSearchParams} from '@/utils/export';
import {
  FALLBACK_VIEW,
  VIEW_KEYS,
  availableViews,
  exportsTable,
  readViewSettings,
  viewTable,
  viewUrlState,
} from '@/views/registry';
import {activeFlowParty, flowParties, readRange, type CountryData} from '@/views/settings';

function countryData(country: string): CountryData {
  return {
    parties: loadParties(country),
    flowElections: loadElections(country),
    elections: loadAllElections(country),
    coalitions: loadCoalitions(country),
  };
}

const nl = countryData('nl');
const t = (key: TranslationKey) => translations.en[key];

/** Every view's settings, read from the URL parameters in `search`. */
const settingsFrom = (search: string) => readViewSettings(new URLSearchParams(search), nl);

describe('the views', () => {
  it('have a tab each, in order, and the flow view only where voter movements are known', () => {
    expect(VIEW_KEYS).toEqual(['alluvial', 'parliament', 'turnout', 'compare', 'coalition']);
    expect(availableViews(nl)).toEqual(VIEW_KEYS);
    const france = availableViews(countryData('fr'));
    expect(france).toEqual(VIEW_KEYS.filter((key) => key !== 'alluvial'));
    expect(france).toContain(FALLBACK_VIEW);
  });

  it('start at their defaults when the URL says nothing about them', () => {
    const settings = settingsFrom('');
    expect(settings.alluvial).toEqual({range: defaultRange(nl.flowElections.length), party: null, sort: 'votes'});
    expect(settings.parliament).toEqual(defaultRange(nl.coalitions.length));
    expect(settings.turnout).toEqual({range: defaultRange(nl.elections.length), view: {scale: 'absolute', hidden: []}});
    // The last election, compared with the one before it.
    const years = nl.elections.map((election) => election.year);
    expect(settings.compare).toEqual({yearA: years.at(-2), yearB: years.at(-1)});
    expect(settings.coalition).toBeUndefined();
  });

  it('write their settings as the URL parameters they read back', () => {
    const settings = settingsFrom(
      'party=vvd&ys=1&ye=2&sort=alphabetical&ps=1&pe=3&tys=0&tye=4&scale=percentage&hide=notVoted,valid&cmpA=1994&cmpB=2003&cy=2021&cp=vvd,d66'
    );
    const written = VIEW_KEYS.map((key) => stateToSearchParams(viewUrlState(key, settings[key], nl)));
    expect(written).toEqual([
      'ys=1&ye=2&party=vvd&sort=alphabetical',
      'ps=1&pe=3',
      'tys=0&tye=4&scale=percentage&hide=valid%2CnotVoted',
      'cmpA=1994&cmpB=2003',
      'cy=2021&cp=vvd%2Cd66',
    ]);
    expect(settingsFrom(written.join('&'))).toEqual(settings);
  });

  it('leave out of the URL what is at its default or does not apply', () => {
    const settings = settingsFrom('');
    expect(stateToSearchParams(viewUrlState('turnout', settings.turnout, nl))).toMatch(/^tys=\d+&tye=\d+$/);
    expect(stateToSearchParams(viewUrlState('coalition', settings.coalition, nl))).toBe('');
    // NSC first stood in 2023: from 2017 to 2021 it has no movements to filter on.
    expect(viewUrlState('alluvial', {...settings.alluvial, range: {start: 0, end: 1}, party: 'nsc'}, nl).party).toBeNull();
    expect(viewUrlState('alluvial', {...settings.alluvial, range: {start: 2, end: 3}, party: 'nsc'}, nl).party).toBe('nsc');
  });

  it('keep URL values within what the country has, and ignore values they do not know', () => {
    const settings = settingsFrom('ys=-4&ye=999&sort=random&ps=abc&scale=log&hide=bogus&cmpA=1800&cmpB=&cy=');
    expect(settings.alluvial.range).toEqual({start: 0, end: nl.flowElections.length - 1});
    expect(settings.alluvial.sort).toBe('votes');
    expect(settings.parliament).toEqual(defaultRange(nl.coalitions.length));
    expect(settings.turnout.view).toEqual({scale: 'absolute', hidden: []});
    expect(settings.compare).toEqual(settingsFrom('').compare);
    expect(settings.coalition).toBeUndefined();
  });

  it('end a range no earlier than it starts', () => {
    expect(readRange(new URLSearchParams('s=5&e=2'), 's', 'e', 20)).toEqual({start: 5, end: 5});
  });

  it('export the comparison as a table with headings in the interface language, and the charts as charts', () => {
    expect(VIEW_KEYS.filter((key) => exportsTable(key))).toEqual(['compare']);
    const {compare, turnout} = settingsFrom('');
    const table = viewTable('compare', compare, nl, t, 'en');
    expect(table?.headers[0]).toBe(translations.en.compareParty);
    expect(table?.rows.length).toBeGreaterThan(0);
    // An election compared with itself has no rows to export.
    expect(viewTable('compare', {yearA: compare.yearB, yearB: compare.yearB}, nl, t, 'en')).toBeNull();
    expect(viewTable('turnout', turnout, nl, t, 'en')).toBeNull();
  });
});

describe('the flow view’s party filter', () => {
  it('offers the parties with voter movements in the range, by name', () => {
    const parties = flowParties(nl.flowElections.slice(0, 2), nl.parties);
    const names = parties.map((party) => party.display_name);
    expect(names).toEqual(names.toSorted((a, b) => a.localeCompare(b)));
    expect(parties.map((party) => party.party)).toContain('bij1');
    expect(parties.map((party) => party.party)).not.toContain('nsc');
  });

  it('filters on the party chosen only while it is offered', () => {
    const parties = flowParties(nl.flowElections.slice(0, 2), nl.parties);
    expect(activeFlowParty('vvd', parties)).toBe('vvd');
    expect(activeFlowParty('nsc', parties)).toBeNull();
    expect(activeFlowParty(null, parties)).toBeNull();
  });
});
