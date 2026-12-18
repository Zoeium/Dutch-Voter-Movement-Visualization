import {spawnSync} from 'node:child_process';
import {afterEach, beforeEach, describe, expect, inject, it} from 'vitest';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildData, DATA_SCHEMA, listFiles, writeData, type BuiltData, type ParseCache} from '../../../scripts/build-data.ts';
import {loadAllElections, loadCoalitions, loadCountries, loadParties} from '@/data/loader';
import type {CountryDataFile, Manifest} from '@/types';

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
  it('lists every country in the manifest, with its name, flag and data file', async () => {
    putCountry('uk', 'flag: gb\n');
    putCountry('de');
    const {manifest, files} = await buildData(root, {updated: '2026-12-03T10:00:00+01:00', commit: 'abc'});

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

  it('puts every parsed file of a country in its data file, by its path in the country folder', async () => {
    putCountry('de');
    const {manifest, files} = await buildData(root);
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

  it('names a data file after its contents, so a change gives a new name', async () => {
    putCountry('de');
    const before = (await buildData(root)).manifest.countries[0]?.file;
    expect((await buildData(root)).manifest.countries[0]?.file).toBe(before);

    put('countries/de/elections/2020/vote_totals.yaml', 'date: 2020-01-15\nstatus: final\nparties_votes: {a: 101}\n');
    expect((await buildData(root)).manifest.countries[0]?.file).not.toBe(before);
  });

  it('reads a file again only once it is removed from the cache', async () => {
    putCountry('de');
    const cache: ParseCache = new Map();
    const totals = (built: BuiltData) =>
      countryFile(built.files, built.manifest.countries[0]?.file ?? '').files['elections/2020/vote_totals.yaml'];
    expect(totals(await buildData(root, {cache}))).toMatchObject({parties_votes: {a: 100}});
    expect(cache.size).toBe(6);

    put('countries/de/elections/2020/vote_totals.yaml', 'date: 2020-01-15\nparties_votes: {a: 101}\n');
    expect(totals(await buildData(root, {cache}))).toMatchObject({parties_votes: {a: 100}});
    cache.delete(join(root, 'countries/de/elections/2020/vote_totals.yaml'));
    expect(totals(await buildData(root, {cache}))).toMatchObject({parties_votes: {a: 101}});
  });

  it('knows nothing of when or where the data comes from unless told', async () => {
    putCountry('de');
    expect((await buildData(root)).manifest).toMatchObject({updated: null, commit: null});
  });

  it.each([
    ['a misspelt file name', 'countries/de/elections/2020/vote_total.yaml', 'date: 2020-01-15\n'],
    ['a file in the wrong folder', 'countries/de/party/b.yaml', 'party: b\n'],
    ['a .yml file', 'countries/de/parties/b.yml', 'party: b\n'],
  ])('rejects %s, which the app would never read', async (_, path, content) => {
    putCountry('de');
    put(path, content);
    await expect(buildData(root)).rejects.toThrow(/outside the data layout/);
  });

  it('ignores files that are not YAML', async () => {
    putCountry('de');
    put('countries/de/notes.txt', 'to do');
    await expect(buildData(root)).resolves.toBeDefined();
  });

  it('names the file that is broken or empty', async () => {
    putCountry('de');
    put('countries/de/parties/b.yaml', 'party: [b\n');
    await expect(buildData(root)).rejects.toThrow(/parties[/\\]b\.yaml: not valid YAML/);
    put('countries/de/parties/b.yaml', '');
    await expect(buildData(root)).rejects.toThrow(/parties[/\\]b\.yaml: holds no data/);
  });

  it('names the same broken file every time, however fast each file is read', async () => {
    putCountry('de');
    putCountry('nl');
    put('countries/nl/parties/a.yaml', 'party: [a\n');
    put('countries/de/parties/b.yaml', 'party: [b\n');
    put('countries/de/parties/c.yaml', 'party: [c\n');
    for (let run = 0; run < 3; run++) {
      await expect(buildData(root)).rejects.toThrow(/de[/\\]parties[/\\]b\.yaml: not valid YAML/);
    }
  });

  it('keeps a broken file in the cache as broken until it is removed', async () => {
    putCountry('de');
    put('countries/de/parties/b.yaml', 'party: [b\n');
    const cache: ParseCache = new Map();
    await expect(buildData(root, {cache})).rejects.toThrow(/not valid YAML/);

    put('countries/de/parties/b.yaml', 'party: b\n');
    await expect(buildData(root, {cache})).rejects.toThrow(/not valid YAML/);
    cache.delete(join(root, 'countries/de/parties/b.yaml'));
    await expect(buildData(root, {cache})).resolves.toBeDefined();
  });

  it('checks that every flag exists, when told where the flags are', async () => {
    putCountry('uk', 'flag: gb\n');
    put('flags/gb.svg', '<svg/>');
    const flagsDir = join(root, 'flags');
    await expect(buildData(root, {flagsDir})).resolves.toBeDefined();

    putCountry('xx');
    await expect(buildData(root, {flagsDir})).rejects.toThrow(/there is no flag "xx"/);
    // Without the flags folder, the flags are not checked.
    await expect(buildData(root)).resolves.toBeDefined();
  });

  it('rejects a flag that is not a flag code', async () => {
    putCountry('uk', 'flag: ../../secret\n');
    await expect(buildData(root)).rejects.toThrow(/flag "\.\.\/\.\.\/secret" is not a flag code/);
    putCountry('uk', 'flag: [gb]\n');
    await expect(buildData(root)).rejects.toThrow(/flag \["gb"\] is not a flag code/);
  });

  it('requires a country.yaml', async () => {
    putCountry('de');
    rmSync(join(root, 'countries/de/country.yaml'));
    await expect(buildData(root)).rejects.toThrow(/has no country\.yaml/);
  });
});

describe('listFiles', () => {
  it('lists the files at every depth, but not the folders', async () => {
    put('a.txt', '');
    put('b/c.txt', '');
    put('b/d/e.txt', '');
    mkdirSync(join(root, 'empty'));
    const files = await listFiles(root);
    expect(files.map((file) => file.slice(root.length + 1).replaceAll('\\', '/')).sort((a, b) => a.localeCompare(b))).toEqual([
      'a.txt',
      'b/c.txt',
      'b/d/e.txt',
    ]);
  });
});

describe('writeData', () => {
  it('writes the files and removes those of an earlier build', async () => {
    putCountry('de');
    const out = join(root, 'out');
    put('out/de.0000000000.json', '{}');
    const built = await buildData(join(root));
    await writeData(out, built);

    expect(readdirSync(out).sort((a, b) => a.localeCompare(b))).toEqual(
      [built.manifest.countries[0]?.file, 'manifest.json'].sort((a, b) => (a ?? '').localeCompare(b ?? ''))
    );
    expect(existsSync(join(out, 'de.0000000000.json'))).toBe(false);
    expect(readFileSync(join(out, 'manifest.json'), 'utf8')).toBe(built.files['manifest.json']);
  });
});

// Each test compiles all the real data in a new process.
describe('the command', {timeout: 60_000}, () => {
  const script = fileURLToPath(new URL('../../../scripts/build-data.ts', import.meta.url));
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
  // Compiled once for the whole test run (tests/global-setup.ts).
  const files = inject('dataFiles');
  const manifest = JSON.parse(files['manifest.json'] ?? '') as Manifest;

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
