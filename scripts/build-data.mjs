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
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import {fileURLToPath, pathToFileURL, URL} from 'node:url';
import {parseArgs} from 'node:util';
import * as yaml from 'js-yaml';
import schema from '../src/data/schema.json' with {type: 'json'};

/**
 * Version of the data layout. The app reads data of its own version only: raise it (in
 * src/data/schema.json) with any change the app needs new code for, and release that app.
 */
export const DATA_SCHEMA = schema.version;

// Every file a country may hold, by its path inside the country's folder (see docs/DATA.md).
const LAYOUT = [
  /^country\.yaml$/,
  /^parties\/[^/]+\.yaml$/,
  /^coalitions\/[^/]+\.yaml$/,
  /^elections\/[^/]+\/vote_totals\.yaml$/,
  /^elections\/[^/]+\/voters_movement\/[^/]+\.yaml$/,
];

/** The first characters of a SHA-256 hash: enough to tell versions of a file apart. */
function contentHash(content) {
  return createHash('sha256').update(content).digest('hex').slice(0, 10);
}

/** Parse one YAML file; fails with its path when the file is broken or empty. */
function parseFile(path) {
  const text = readFileSync(path, 'utf8');
  // js-yaml rejects an empty file as invalid; say what is actually wrong.
  if (!text.trim()) throw new Error(`${path}: holds no data`);
  let doc;
  try {
    doc = yaml.load(text);
  } catch (error) {
    throw new Error(`${path}: not valid YAML: ${error.message}`, {cause: error});
  }
  if (doc === null || typeof doc !== 'object') throw new Error(`${path}: holds no data`);
  return doc;
}

/** Every YAML file of a country, by its path inside the country's folder, sorted. */
function countryFiles(countryDir) {
  const paths = readdirSync(countryDir, {recursive: true, withFileTypes: true})
    .filter((entry) => entry.isFile() && /\.ya?ml$/.test(entry.name))
    .map((entry) => join(entry.parentPath, entry.name).slice(countryDir.length + 1).replaceAll('\\', '/'))
    .sort((a, b) => a.localeCompare(b));
  const misplaced = paths.filter((path) => !LAYOUT.some((pattern) => pattern.test(path)));
  if (misplaced.length > 0) {
    throw new Error(`${countryDir}: files outside the data layout (see docs/DATA.md): ${misplaced.join(', ')}`);
  }
  if (!paths.includes('country.yaml')) throw new Error(`${countryDir}: has no country.yaml`);
  return paths;
}

/** The flag-icons flags the site serves under flags/ (vite.config.ts), from the project folder. */
export const FLAGS_DIR = 'node_modules/flag-icons/flags/4x3';

/** The flag code of a country: the country id, unless country.yaml names another (uk -> gb). */
function flagCode(countryDir, id, country) {
  const code = country.flag ?? id;
  if (typeof code !== 'string' || !/^[a-z0-9-]+$/.test(code)) {
    throw new Error(`${countryDir}: flag "${code}" is not a flag code (lower-case ISO 3166 code, such as gb)`);
  }
  return code;
}

/**
 * Compile `resourcesDir` (the folder holding countries/). Returns the manifest and the
 * contents of every file to write, by file name. `updated` is when the data last changed.
 * With `flagsDir` (the flag-icons folder), every country's flag must be there.
 * With `cache` (a Map), parsed files are kept by their path and not read again: the dev
 * server keeps one and removes a file from it when the file changes.
 */
export function buildData(resourcesDir, {updated = null, commit = null, flagsDir = null, cache = null} = {}) {
  const parse = (path) => {
    if (!cache) return parseFile(path);
    if (!cache.has(path)) cache.set(path, parseFile(path));
    return cache.get(path);
  };
  const countriesDir = join(resourcesDir, 'countries');
  const ids = readdirSync(countriesDir, {withFileTypes: true})
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const files = {};
  const countries = ids.map((id) => {
    const countryDir = join(countriesDir, id);
    const docs = Object.fromEntries(countryFiles(countryDir).map((path) => [path, parse(join(countryDir, path))]));
    const {'country.yaml': country, ...data} = docs;
    const content = JSON.stringify({id, files: data});
    const file = `${id}.${contentHash(content)}.json`;
    files[file] = content;
    const flag = flagCode(countryDir, id, country);
    if (flagsDir && !existsSync(join(flagsDir, `${flag}.svg`))) {
      throw new Error(
        `${countryDir}: there is no flag "${flag}" in ${flagsDir}; name its flag-icons code in country.yaml, ` +
          'such as "flag: gb" for the United Kingdom'
      );
    }
    return {id, name: country.name ?? {}, flag, file};
  });

  const manifest = {schema: DATA_SCHEMA, updated, commit, countries};
  files['manifest.json'] = `${JSON.stringify(manifest, null, 2)}\n`;
  return {manifest, files};
}

/** Write compiled data to `outDir`, replacing what was there, so old country files go. */
export function writeData(outDir, {files}) {
  rmSync(outDir, {recursive: true, force: true});
  mkdirSync(outDir, {recursive: true});
  for (const [name, content] of Object.entries(files)) writeFileSync(join(outDir, name), content);
}

/** When the data last changed and in which commit, from git; null outside a git checkout. */
export function gitInfo(resourcesDir) {
  try {
    const [commit, updated] = execFileSync('git', ['log', '-1', '--format=%H%n%cI', '--', resourcesDir], {encoding: 'utf8'})
      .trim()
      .split('\n');
    return {commit: commit || null, updated: updated || null};
  } catch {
    return {commit: null, updated: null};
  }
}

function main() {
  const resourcesDir = fileURLToPath(new URL('../resources', import.meta.url));
  try {
    const {values, positionals} = parseArgs({options: {flags: {type: 'string'}}, allowPositionals: true});
    const outDir = resolve(positionals[0] ?? 'dist/data');
    const flagsDir = values.flags ? resolve(values.flags) : fileURLToPath(new URL(`../${FLAGS_DIR}`, import.meta.url));
    const result = buildData(resourcesDir, {...gitInfo(resourcesDir), flagsDir});
    writeData(outDir, result);
    console.log(`Wrote the data of ${result.manifest.countries.length} countries to ${outDir}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main();
