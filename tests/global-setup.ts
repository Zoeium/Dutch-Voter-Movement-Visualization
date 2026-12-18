// Compiles the election data once for a whole test run, as for the site, and hands the
// files to every test file (tests/preload.ts serves them in place of the site's data/).
// Tests run from the project folder, so resources/ is found from there.
import {resolve} from 'node:path';
import type {TestProject} from 'vitest/node';
import {buildData, FLAGS_DIR} from '../scripts/build-data.ts';

declare module 'vitest' {
  export interface ProvidedContext {
    /** The compiled election data: the contents of every file, by its name. */
    dataFiles: Record<string, string>;
  }
}

/** When the test data last changed, as its manifest says; the site's comes from git. */
const DATA_UPDATED = '2026-12-03T17:54:00+01:00';

const compile = () =>
  buildData(resolve('resources'), {updated: DATA_UPDATED, flagsDir: resolve(FLAGS_DIR)}).then((built) => built.files);

// Every test project runs this setup, each with its own copy of this module but all in one
// process: they share one compile through the process's global object.
const shared = globalThis as typeof globalThis & {electionTestData?: Promise<Record<string, string>>};

export default async function setup(project: TestProject): Promise<void> {
  shared.electionTestData ??= compile();
  project.provide('dataFiles', await shared.electionTestData);
  // In watch mode, a rerun reads the data again: it may have changed since.
  project.onTestsRerun(async () => {
    project.provide('dataFiles', await compile());
  });
}
