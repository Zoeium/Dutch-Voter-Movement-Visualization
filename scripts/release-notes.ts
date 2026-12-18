// Print the CHANGELOG.md section of one version, for the GitHub release notes.
// Usage: node scripts/release-notes.ts 1.2.0
// Fails when the version has no section, so a release cannot go out undocumented.
import {readFileSync} from 'node:fs';
import {releaseNotes} from './release.ts';

const version = process.argv[2];
if (!version) {
  console.error('Usage: node scripts/release-notes.ts <version>');
  process.exit(1);
}

try {
  console.log(releaseNotes(readFileSync(new URL('../CHANGELOG.md', import.meta.url), 'utf8'), version));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
}
