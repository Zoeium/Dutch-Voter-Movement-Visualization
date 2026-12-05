// The app downloads the election data from data/ next to the page (src/data/loader.ts).
// Tests get the same files, compiled from resources/ as for the site, from this stand-in
// for fetch. Tests read data straight away, so every country is loaded before any test
// file runs. Tests run from the project folder, so resources/ is found from there.
import {resolve} from 'node:path';
import {buildData, FLAGS_DIR} from '../scripts/build-data.mjs';
import {loadCountryData, loadManifest} from '@/data/loader';

/** When the test data last changed, as the manifest says. */
export const DATA_UPDATED = '2026-12-03T17:54:00+01:00';

const {files} = buildData(resolve('resources'), {updated: DATA_UPDATED, flagsDir: resolve(FLAGS_DIR)});

/** The address a fetch call asks for. */
export function requestUrl(input: RequestInfo | URL): string {
  if (input instanceof Request) return input.url;
  return input instanceof URL ? input.href : input;
}

/** Answer requests for data/<file> with the compiled data; anything else is not found. */
export function serveData(input: RequestInfo | URL): Promise<Response> {
  const name = /\/data\/([^/?]+)$/.exec(requestUrl(input))?.[1];
  const body = name === undefined ? undefined : files[name];
  return Promise.resolve(
    body === undefined
      ? new Response('Not found', {status: 404})
      : new Response(body, {headers: {'Content-Type': 'application/json'}})
  );
}

globalThis.fetch = serveData;

const countries = await loadManifest();
await Promise.all(countries.map((country) => loadCountryData(country.id)));
