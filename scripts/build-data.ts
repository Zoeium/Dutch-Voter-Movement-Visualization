// Compile the data files in resources/ into what the site downloads: a manifest with every
// country, and one JSON file per country with all its parsed YAML files.
// Usage: npm run build:data [-- <output folder> [--flags <folder>]]
//   output folder: default dist/data
//   --flags: the folder of flag SVGs to check the flags against (default: flag-icons in
//            node_modules); the data workflow checks against the flags of the released site.
//
// The output can be deployed apart from the app, so new elections and corrections go live
// without a release. A country file's name holds a hash of its contents, so browsers can
// cache it for good; only manifest.json has to be fetched fresh.
//
// Every folder and file is read in parallel: one by one, reading the data takes seconds,
// most of all from a Windows drive under WSL.
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {access, mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {join, relative, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import * as yaml from 'js-yaml';
import type {CountryDataFile, Manifest, ManifestCountry} from '../src/types.ts';
import schema from '../src/data/schema.json' with {type: 'json'};

/**
 * Version of the data layout. The app reads data of its own version only: raise it (in
 * src/data/schema.json) with any change the app needs new code for, and release that app.
 */
export const DATA_SCHEMA: number = schema.version;

/** The flag-icons flags the site serves under flags/ (vite.config.ts), from the project folder. */
export const FLAGS_DIR = 'node_modules/flag-icons/flags/4x3';

// Every file a country may hold, by its path inside the country's folder (see docs/DATA.md).
const LAYOUT = [
  /^country\.yaml$/,
  /^parties\/[^/]+\.yaml$/,
  /^coalitions\/[^/]+\.yaml$/,
  /^elections\/[^/]+\/vote_totals\.yaml$/,
  /^elections\/[^/]+\/voters_movement\/[^/]+\.yaml$/,
];

/**
 * Parsed YAML files by their full path, kept from one compile to the next: a file in it is
 * not read again. Remove a file when it changes. A broken file stays in it as a failure.
 */
export type ParseCache = Map<string, Promise<object>>;

export interface BuildOptions {
  /** When the data last changed (ISO 8601). */
  updated?: string | null;
  /** The commit the data was built from. */
  commit?: string | null;
  /** The folder of flag SVGs that must hold every country's flag; unchecked without it. */
  flagsDir?: string | null;
  cache?: ParseCache | null;
}

export interface BuiltData {
  manifest: Manifest;
  /** The contents of every file to write, by file name. */
  files: Record<string, string>;
}

/** The first characters of a SHA-256 hash: enough to tell versions of a file apart. */
function contentHash(content: string): string {
  return createHash('sha256').update(content).digest('hex').slice(0, 10);
}

/**
 * Wait for every promise and fail with the first failure in their order, not the first in
 * time, so that of several broken files the same one is named every time.
 */
async function allInOrder<T>(promises: Promise<T>[]): Promise<T[]> {
  const values: T[] = [];
  for (const result of await Promise.allSettled(promises)) {
    if (result.status === 'rejected') throw result.reason;
    values.push(result.value);
  }
  return values;
}

/** Every file under `dir`, at any depth, by its full path. */
export async function listFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, {withFileTypes: true});
  const nested = await Promise.all(
    entries.map((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return listFiles(path);
      return Promise.resolve(entry.isFile() ? [path] : []);
    })
  );
  return nested.flat();
}

/** Parse one YAML file; fails with its path when the file is broken or empty. */
async function parseFile(path: string): Promise<object> {
  const text = await readFile(path, 'utf8');
  // js-yaml rejects an empty file as invalid; say what is actually wrong.
  if (!text.trim()) throw new Error(`${path}: holds no data`);
  let doc: unknown;
  try {
    doc = yaml.load(text);
  } catch (error) {
    throw new Error(`${path}: not valid YAML: ${error instanceof Error ? error.message : String(error)}`, {cause: error});
  }
  if (doc === null || typeof doc !== 'object') throw new Error(`${path}: holds no data`);
  return doc;
}

/** Every YAML file of a country, by its path inside the country's folder, sorted. */
async function countryFiles(countryDir: string): Promise<string[]> {
  const paths = (await listFiles(countryDir))
    .filter((path) => /\.ya?ml$/.test(path))
    .map((path) => relative(countryDir, path).replaceAll('\\', '/'))
    .sort((a, b) => a.localeCompare(b));
  const misplaced = paths.filter((path) => !LAYOUT.some((pattern) => pattern.test(path)));
  if (misplaced.length > 0) {
    throw new Error(`${countryDir}: files outside the data layout (see docs/DATA.md): ${misplaced.join(', ')}`);
  }
  if (!paths.includes('country.yaml')) throw new Error(`${countryDir}: has no country.yaml`);
  return paths;
}

/** Whether a file exists. */
function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false
  );
}

/** The flag code of a country: the country id, unless country.yaml names another (uk -> gb). */
function flagCode(countryDir: string, code: unknown): string {
  if (typeof code !== 'string' || !/^[a-z0-9-]+$/.test(code)) {
    throw new Error(`${countryDir}: flag ${JSON.stringify(code)} is not a flag code (lower-case ISO 3166 code, such as gb)`);
  }
  return code;
}

/** One country's data file and its entry in the manifest. */
async function compileCountry(
  countryDir: string,
  id: string,
  parse: (path: string) => Promise<object>,
  flagsDir: string | null
): Promise<{entry: ManifestCountry; content: string}> {
  const paths = await countryFiles(countryDir);
  const docs = await allInOrder(paths.map(async (path) => [path, await parse(join(countryDir, path))] as const));
  const {'country.yaml': country = {}, ...data} = Object.fromEntries(docs);
  const content = JSON.stringify({id, files: data} satisfies CountryDataFile);
  const {name, flag: namedFlag} = country as {name?: ManifestCountry['name'] | null; flag?: unknown};
  const flag = flagCode(countryDir, namedFlag ?? id);
  if (flagsDir && !(await exists(join(flagsDir, `${flag}.svg`)))) {
    throw new Error(
      `${countryDir}: there is no flag "${flag}" in ${flagsDir}; name its flag-icons code in country.yaml, ` +
        'such as "flag: gb" for the United Kingdom'
    );
  }
  return {entry: {id, name: name ?? {}, flag, file: `${id}.${contentHash(content)}.json`}, content};
}

/**
 * Compile `resourcesDir` (the folder holding countries/). Resolves to the manifest and the
 * contents of every file to write, by file name; fails on a broken or empty file, a file
 * outside the data layout, or, with `flagsDir`, a country whose flag is not in that folder.
 */
export async function buildData(resourcesDir: string, options: BuildOptions = {}): Promise<BuiltData> {
  const {updated = null, commit = null, flagsDir = null, cache = null} = options;
  const parse = (path: string): Promise<object> => {
    if (!cache) return parseFile(path);
    let parsed = cache.get(path);
    if (!parsed) {
      parsed = parseFile(path);
      cache.set(path, parsed);
    }
    return parsed;
  };
  const countriesDir = join(resourcesDir, 'countries');
  const ids = (await readdir(countriesDir, {withFileTypes: true}))
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const countries = await allInOrder(ids.map((id) => compileCountry(join(countriesDir, id), id, parse, flagsDir)));
  const manifest: Manifest = {schema: DATA_SCHEMA, updated, commit, countries: countries.map(({entry}) => entry)};
  const files = Object.fromEntries(countries.map(({entry, content}) => [entry.file, content]));
  files['manifest.json'] = `${JSON.stringify(manifest, null, 2)}\n`;
  return {manifest, files};
}

/** Write compiled data to `outDir`, replacing what was there, so old country files go. */
export async function writeData(outDir: string, {files}: BuiltData): Promise<void> {
  await rm(outDir, {recursive: true, force: true});
  await mkdir(outDir, {recursive: true});
  await Promise.all(Object.entries(files).map(([name, content]) => writeFile(join(outDir, name), content)));
}

/** When the data last changed and in which commit, from git; nulls outside a git checkout. */
export function gitInfo(resourcesDir: string): {updated: string | null; commit: string | null} {
  try {
    const [commit, updated] = execFileSync('git', ['log', '-1', '--format=%H%n%cI', '--', resourcesDir], {encoding: 'utf8'})
      .trim()
      .split('\n');
    return {commit: commit || null, updated: updated || null};
  } catch {
    return {commit: null, updated: null};
  }
}

async function main(): Promise<void> {
  const resourcesDir = fileURLToPath(new URL('../resources', import.meta.url));
  try {
    const {values, positionals} = parseArgs({options: {flags: {type: 'string'}}, allowPositionals: true});
    const outDir = resolve(positionals[0] ?? 'dist/data');
    const flagsDir = values.flags ? resolve(values.flags) : fileURLToPath(new URL(`../${FLAGS_DIR}`, import.meta.url));
    const result = await buildData(resourcesDir, {...gitInfo(resourcesDir), flagsDir});
    await writeData(outDir, result);
    console.log(`Wrote the data of ${result.manifest.countries.length} countries to ${outDir}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
