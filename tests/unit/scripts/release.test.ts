import {spawnSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {describe, expect, it} from 'vitest';
import {bumpVersion, changelogSection, releaseChangelog, releaseNotes} from '../../../scripts/release.ts';

const REPO_URL = 'https://github.com/Zoeium/Dutch-Voter-Movement-Visualization';

describe('bumpVersion', () => {
  it.each([
    ['1.2.3', 'major', '2.0.0'],
    ['1.2.3', 'minor', '1.3.0'],
    ['1.2.3', 'patch', '1.2.4'],
  ])('%s with a %s release becomes %s', (version, bump, expected) => {
    expect(bumpVersion(version, bump)).toBe(expected);
  });

  it('rejects unknown release types and versions', () => {
    expect(() => bumpVersion('1.2.3', 'huge')).toThrow();
    expect(() => bumpVersion('1.2', 'minor')).toThrow();
  });
});

describe('releaseChangelog', () => {
  const changelog = [
    '# Changelog',
    '',
    '## [Unreleased]',
    '',
    '### Added',
    '',
    '- A thing.',
    '',
    '## [1.0.0] - 2026-10-26',
    '',
    'Initial release',
    '',
    `[Unreleased]: ${REPO_URL}/compare/v1.0.0...HEAD`,
    `[1.0.0]: ${REPO_URL}/releases/tag/v1.0.0`,
    '',
  ].join('\n');

  it('dates the Unreleased section, opens a new one and updates the links', () => {
    expect(releaseChangelog(changelog, '1.0.0', '1.1.0', '2026-11-15')).toBe([
      '# Changelog',
      '',
      '## [Unreleased]',
      '',
      '## [1.1.0] - 2026-11-15',
      '',
      '### Added',
      '',
      '- A thing.',
      '',
      '## [1.0.0] - 2026-10-26',
      '',
      'Initial release',
      '',
      `[Unreleased]: ${REPO_URL}/compare/v1.1.0...HEAD`,
      `[1.1.0]: ${REPO_URL}/compare/v1.0.0...v1.1.0`,
      `[1.0.0]: ${REPO_URL}/releases/tag/v1.0.0`,
      '',
    ].join('\n'));
  });

  it('keeps Windows line endings', () => {
    const released = releaseChangelog(changelog.replace(/\n/g, '\r\n'), '1.0.0', '1.1.0', '2026-11-15');
    expect(released.split('\r\n')).toContain('## [1.1.0] - 2026-11-15');
    expect(released.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('refuses to release an empty Unreleased section', () => {
    const empty = changelog.replace('### Added\n\n- A thing.\n', '');
    expect(() => releaseChangelog(empty, '1.0.0', '1.1.0', '2026-11-15')).toThrow(/empty/);
  });

  it('refuses a changelog without an Unreleased section', () => {
    expect(() => releaseChangelog('# Changelog\n', '1.0.0', '1.1.0', '2026-11-15')).toThrow(/no "## \[Unreleased\]"/);
  });
});

describe('changelogSection', () => {
  const lines = ['# Changelog', '', '## [Unreleased]', '', '## [1.1.0] - 2026-11-15', '', '- B.', '', '## [1.0.0]', '- A.'];

  it('finds the heading of a version and its text up to the next version', () => {
    expect(changelogSection(lines, '1.1.0')).toEqual({start: 4, body: '- B.'});
    expect(changelogSection(lines, '1.0.0')).toEqual({start: 8, body: '- A.'});
    expect(changelogSection(lines, 'Unreleased')).toEqual({start: 2, body: ''});
  });

  it('finds nothing for a version without a section, or one it only starts like', () => {
    expect(changelogSection(lines, '2.0.0')).toBeUndefined();
    expect(changelogSection(lines, '1.1')).toBeUndefined();
  });
});

describe('releaseNotes', () => {
  const changelog = '## [Unreleased]\r\n\r\n## [1.1.0] - 2026-11-15\r\n\r\n### Added\r\n\r\n- B.\r\n\r\n## [1.0.0]\r\n';

  it('is the section of the version, with Unix line endings', () => {
    expect(releaseNotes(changelog, '1.1.0')).toBe('### Added\n\n- B.');
  });

  it('refuses a version without a section, or with an empty one', () => {
    expect(() => releaseNotes(changelog, '2.0.0')).toThrow(/no "## \[2\.0\.0\]" section/);
    expect(() => releaseNotes(changelog, '1.0.0')).toThrow(/section for 1\.0\.0 is empty/);
  });

  describe('the command', () => {
    const script = fileURLToPath(new URL('../../../scripts/release-notes.ts', import.meta.url));
    const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'});

    it('prints the notes of a released version from CHANGELOG.md', () => {
      const {version} = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8')) as {version: string};
      const result = run(version);
      expect(result.status, result.stderr).toBe(0);
      expect(result.stdout.trim()).not.toBe('');
      expect(result.stdout).not.toContain('## [');
    });

    it('fails without a version, or for one the changelog does not describe', () => {
      expect(run().status).toBe(1);
      const result = run('0.0.1');
      expect(result.status).toBe(1);
      expect(result.stderr).toMatch(/no "## \[0\.0\.1\]" section/);
    });
  });
});
