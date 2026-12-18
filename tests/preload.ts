// The app downloads the election data from data/ next to the page (src/data/loader.ts).
// Tests get the same files, compiled from resources/ as for the site (tests/global-setup.ts),
// from this stand-in for fetch. Tests read data straight away, so every country is loaded
// before any test file runs.
import {inject} from 'vitest';
import {loadCountryData, loadManifest} from '@/data/loader';

const files: Partial<Record<string, string>> = inject('dataFiles');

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
