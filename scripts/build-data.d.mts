// Types for the data build script, so the tests (and later the app's dev server) can call it type-safely.

/** Version of the data layout, from src/data/schema.json. */
export const DATA_SCHEMA: number;

export interface ManifestCountry {
  id: string;
  name: Partial<Record<'en' | 'nl', string>>;
  /** Code of the country's flag in flag-icons: the country id, or the flag named in country.yaml. */
  flag: string;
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

/** The flag-icons folder of the flags the site serves, relative to the project folder. */
export const FLAGS_DIR: string;

/**
 * Compile the countries in `resourcesDir`. Throws on a broken file, one outside the data layout, or, with
 * `flagsDir`, a country whose flag is not in that folder.
 */
export function buildData(
  resourcesDir: string,
  options?: {
    updated?: string | null;
    commit?: string | null;
    flagsDir?: string | null;
    /** Parsed files by their path, kept between calls; remove a file when it changes. */
    cache?: Map<string, object> | null;
  }
): BuiltData;

/** When the data in `resourcesDir` last changed and in which commit, from git; nulls outside a git checkout. */
export function gitInfo(resourcesDir: string): {updated: string | null; commit: string | null};

/** Write compiled data to `outDir`, replacing what was there. */
export function writeData(outDir: string, data: BuiltData): void;
