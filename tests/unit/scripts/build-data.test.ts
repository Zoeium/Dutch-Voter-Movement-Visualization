import {spawnSync} from 'node:child_process';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildData, DATA_SCHEMA, writeData, type CountryDataFile} from '../../../scripts/build-data.mjs';
import {loadAllElections, loadCoalitions, loadCountries, loadParties} from '@/data/loader';

let root: string;

/** Write a file into the fixture resources folder. */
function put(path: string, content: string) {
  const full = join(root, path);
  mkdirSync(dirname(full), {recursive: true});
  writeFileSync(full, content);
}

/** A small but complete country. */
function putCountry(id: string, extra = '') {
  put(`countries/${id}/country.yaml`, `name: {en: Land ${id}, nl: Land ${id}}\n${extra}`);
  put(`countries/${id}/parties/a.yaml`, 'party: a\ndisplay_name: A\ncolor: "#112233"\n');
  put(`countries/${id}/coalitions/one.yaml`, 'name: One\ninauguration: 2020-02-01\ncoalition: [a]\nseats: {a: 10}\n');
  put(`countries/${id}/elections/2020/vote_totals.yaml`, 'date: 2020-01-15\nparties_votes: {a: 100}\n');
  put(`countries/${id}/elections/2020/voters_movement/a.yaml`, 'party: a\nvote_last_election_in_percentile: {a: 100}\n');
  put(`countries/${id}/elections/2020/voters_movement/source.yaml`, 'source: {name: Poll}\n');
}

const countryFile = (files: Record<string, string>, name: string) => JSON.parse(files[name] ?? '') as CountryDataFile;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'build-data-'));
});
afterEach(() => {
  rmSync(root, {recursive: true, force: true});
});

describe('buildData', () => {
  it('lists every country in the manifest, with its name, flag and data file', () => {
    putCountry('uk', 'flag: gb\n');
    putCountry('de');
    const {manifest, files} = buildData(root, {updated: '2026-12-03T10:00:00+01:00', commit: 'abc'});

    expect(manifest.schema).toBe(DATA_SCHEMA);
    expect(manifest.updated).toBe('2026-12-03T10:00:00+01:00');
    expect(manifest.commit).toBe('abc');
    expect(manifest.countries.map((country) => country.id)).toEqual(['de', 'uk']);
    expect(manifest.countries[1]).toMatchObject({name: {en: 'Land uk', nl: 'Land uk'}, flag: 'gb'});
    // Without a flag of its own, a country's flag is its id.
    expect(manifest.countries[0]?.flag).toBe('de');
    for (const country of manifest.countries) {
      expect(country.file).toMatch(new RegExp(`^${country.id}\\.[0-9a-f]{10}\\.json$`));
      expect(files[country.file]).toBeDefined();
    }
    expect(JSON.parse(files['manifest.json'] ?? '')).toEqual(manifest);
  });

  it('puts every parsed file of a country in its data file, by its path in the country folder', () => {
    putCountry('de');
    const {manifest, files} = buildData(root);
    const data = countryFile(files, manifest.countries[0]?.file ?? '');

    expect(data.id).toBe('de');
    expect(Object.keys(data.files)).toEqual([
      'coalitions/one.yaml',
      'elections/2020/vote_totals.yaml',
      'elections/2020/voters_movement/a.yaml',
      'elections/2020/voters_movement/source.yaml',
      'parties/a.yaml',
    ]);
    // Dates stay text, as the app reads them.
    expect(data.files['elections/2020/vote_totals.yaml']).toEqual({date: '2020-01-15', parties_votes: {a: 100}});
  });

  it('names a data file after its contents, so a change gives a new name', () => {
    putCountry('de');
    const before = buildData(root).manifest.countries[0]?.file;
    expect(buildData(root).manifest.countries[0]?.file).toBe(before);

    put('countries/de/elections/2020/vote_totals.yaml', 'date: 2020-01-15\nstatus: final\nparties_votes: {a: 101}\n');
    expect(buildData(root).manifest.countries[0]?.file).not.toBe(before);
  });

  it('reads a file again only once it is removed from the cache', () => {
    putCountry('de');
    const cache = new Map<string, object>();
    const totals = (built: ReturnType<typeof buildData>) =>
      countryFile(built.files, built.manifest.countries[0]?.file ?? '').files['elections/2020/vote_totals.yaml'];
    expect(totals(buildData(root, {cache}))).toMatchObject({parties_votes: {a: 100}});
    expect(cache.size).toBe(6);

    put('countries/de/elections/2020/vote_totals.yaml', 'date: 2020-01-15\nparties_votes: {a: 101}\n');
    expect(totals(buildData(root, {cache}))).toMatchObject({parties_votes: {a: 100}});
    cache.delete(join(root, 'countries/de/elections/2020/vote_totals.yaml'));
    expect(totals(buildData(root, {cache}))).toMatchObject({parties_votes: {a: 101}});
  });

  it('knows nothing of when or where the data comes from unless told', () => {
    putCountry('de');
    expect(buildData(root).manifest).toMatchObject({updated: null, commit: null});
  });

  it.each([
    ['a misspelt file name', 'countries/de/elections/2020/vote_total.yaml', 'date: 2020-01-15\n'],
    ['a file in the wrong folder', 'countries/de/party/b.yaml', 'party: b\n'],
    ['a .yml file', 'countries/de/parties/b.yml', 'party: b\n'],
  ])('rejects %s, which the app would never read', (_, path, content) => {
    putCountry('de');
    put(path, content);
    expect(() => buildData(root)).toThrow(/outside the data layout/);
  });

  it('ignores files that are not YAML', () => {
    putCountry('de');
    put('countries/de/notes.txt', 'to do');
    expect(() => buildData(root)).not.toThrow();
  });

  it('names the file that is broken or empty', () => {
    putCountry('de');
    put('countries/de/parties/b.yaml', 'party: [b\n');
    expect(() => buildData(root)).toThrow(/parties[/\\]b\.yaml: not valid YAML/);
    put('countries/de/parties/b.yaml', '');
    expect(() => buildData(root)).toThrow(/parties[/\\]b\.yaml: holds no data/);
  });

  it('checks that every flag exists, when told where the flags are', () => {
    putCountry('uk', 'flag: gb\n');
    put('flags/gb.svg', '<svg/>');
    const flagsDir = join(root, 'flags');
    expect(() => buildData(root, {flagsDir})).not.toThrow();

    putCountry('xx');
    expect(() => buildData(root, {flagsDir})).toThrow(/there is no flag "xx"/);
    // Without the flags folder, the flags are not checked.
    expect(() => buildData(root)).not.toThrow();
  });

  it('rejects a flag that is not a flag code', () => {
    putCountry('uk', 'flag: ../../secret\n');
    expect(() => buildData(root)).toThrow(/is not a flag code/);
  });

  it('requires a country.yaml', () => {
    putCountry('de');
    rmSync(join(root, 'countries/de/country.yaml'));
    expect(() => buildData(root)).toThrow(/has no country\.yaml/);
  });
});

describe('writeData', () => {
  it('writes the files and removes those of an earlier build', () => {
    putCountry('de');
    const out = join(root, 'out');
    put('out/de.0000000000.json', '{}');
    const built = buildData(join(root));
    writeData(out, built);

    expect(readdirSync(out).sort((a, b) => a.localeCompare(b))).toEqual(
      [built.manifest.countries[0]?.file, 'manifest.json'].sort((a, b) => (a ?? '').localeCompare(b ?? ''))
    );
    expect(existsSync(join(out, 'de.0000000000.json'))).toBe(false);
    expect(readFileSync(join(out, 'manifest.json'), 'utf8')).toBe(built.files['manifest.json']);
  });
});

// Each test compiles all the real data in a new process.
describe('the command', {timeout: 60_000}, () => {
  const script = fileURLToPath(new URL('../../../scripts/build-data.mjs', import.meta.url));
  const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'});

  it('writes the real data to the folder given', () => {
    const out = join(root, 'data');
    const result = run(out);
    expect(result.status, result.stderr).toBe(0);
    expect(existsSync(join(out, 'manifest.json'))).toBe(true);
  });

  it('checks the flags against the folder given with --flags', () => {
    mkdirSync(join(root, 'flags'));
    const result = run(join(root, 'data'), '--flags', join(root, 'flags'));
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/there is no flag "[a-z]+" in /);
  });
});

describe('the real data', () => {
  const resources = fileURLToPath(new URL('../../../resources', import.meta.url));
  const {manifest, files} = buildData(resources);

  it('has every country the app knows', () => {
    expect(manifest.countries.map((country) => country.id)).toEqual(loadCountries().map((country) => country.id));
  });

  it.each(manifest.countries.map((country) => [country.id, country.file] as const))(
    '%s holds the same parties, elections and cabinets as the app reads',
    (id, file) => {
      const paths = Object.keys(countryFile(files, file).files);
      const count = (pattern: RegExp) => paths.filter((path) => pattern.test(path)).length;
      expect(count(/^parties\//)).toBe(loadParties(id).length);
      expect(count(/^coalitions\//)).toBe(loadCoalitions(id).length);
      expect(count(/\/vote_totals\.yaml$/)).toBe(loadAllElections(id).length);
    }
  );
});
