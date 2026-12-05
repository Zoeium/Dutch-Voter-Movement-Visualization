// Types for the data build script, so the tests (and later the app's dev server) can call it type-safely.

/** Version of the data layout, from src/data/schema.json. */
export const DATA_SCHEMA: number;

export interface ManifestCountry {
  id: string;
  name: Partial<Record<'en' | 'nl', string>>;
  /** ISO 3166 code of the flag, when it is not the country id. */
  flag?: string;
  /** Name of the country's data file, next to the manifest. */
  file: string;
}

export interface Manifest {
  schema: number;
  /** When the data last changed (ISO 8601), or null when unknown. */
  updated: string | null;
  /** The commit the data was built from, or null when unknown. */
  commit: string | null;
  countries: ManifestCountry[];
}

/** One country's data file: every parsed YAML file by its path inside the country's folder. */
export interface CountryDataFile {
  id: string;
  files: Record<string, unknown>;
}

export interface BuiltData {
  manifest: Manifest;
  /** The contents of every file to write, by file name. */
  files: Record<string, string>;
}

/** Compile the countries in `resourcesDir`. Throws on a broken file or one outside the data layout. */
export function buildData(resourcesDir: string, info?: {updated?: string | null; commit?: string | null}): BuiltData;

/** When the data in `resourcesDir` last changed and in which commit, from git; nulls outside a git checkout. */
export function gitInfo(resourcesDir: string): {updated: string | null; commit: string | null};

/** Write compiled data to `outDir`, replacing what was there. */
export function writeData(outDir: string, data: BuiltData): void;
