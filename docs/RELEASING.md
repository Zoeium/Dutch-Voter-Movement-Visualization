# Releasing

A release publishes a new version of the app. The election data goes live on its own: new elections, countries
and parties, corrections, and official results replacing provisional ones need no release (see
[Data changes](#data-changes)).

Every release is a [semantic version](https://semver.org/) (`MAJOR.MINOR.PATCH`) with a matching git tag
(`v1.2.0`). Pushing the tag starts the release workflow, which:

1. runs the same checks as CI: lint, type check, the code and data consistency tests with coverage, and a build;
2. checks that the tag matches the `version` in `package.json`;
3. publishes the site that build made, with the data of the tagged commit, to GitHub Pages;
4. creates the GitHub release, with the notes from `CHANGELOG.md` and the site as a zip file.

## One-time setup

1. In **Settings → Pages**, set **Source** to **GitHub Actions**.
2. In **Settings → Environments → github-pages → Deployment branches and tags**, add a rule of type **Tag** with
   the pattern `v*`. GitHub only lets the default branch deploy to Pages until version tags are allowed there.
   Keep the default branch allowed too: the Data workflow deploys from `main`.

## Making a release

1. Make sure CI is green on `main`, your working tree is clean, and the `## [Unreleased]` section of `CHANGELOG.md`
   describes everything in the release.
2. Run the release script with the kind of release (see below):

   ```
   npm run release:minor    # or: release:patch, release:major
   ```

   It works out the new version from `package.json` (1.0.0 becomes 1.1.0 for a minor release), then:
   - renames the Unreleased section of `CHANGELOG.md` to the new version with today's date, adds a new empty
     Unreleased section above it, and updates the links at the bottom;
   - sets the version in `package.json` and `package-lock.json`;
   - commits this as `Release v1.1.0` and creates the tag `v1.1.0`.

   It refuses to run on a branch other than `main` (unless you add `--any-branch`:
   `npm run release -- minor --any-branch`), with uncommitted changes, with an empty Unreleased section, or when the
   tag already exists. To undo it before pushing, delete the tag and the commit, as the script prints.
3. Check the commit, then push it and the tag:

   ```
   git push --follow-tags
   ```

The release workflow refuses to publish when the tag and `package.json` disagree, or when `CHANGELOG.md` has no section
for the version.

## Data changes

Merge the change into `main`. The Data workflow (`.github/workflows/data.yml`) checks the data, compiles it into the
site of the latest release and publishes it, usually within a few minutes; the footer of the site shows the day the
data last changed. A failing data check publishes nothing, so the site keeps the data it had. See
[`docs/DATA.md`](DATA.md#publishing-the-data) for what the workflow does.

Data changes need no version and no changelog entry: the history of `resources/` records them.

A change the app needs new code for, such as a new field in a data file, does need a release:

1. raise the layout version in `src/data/schema.json` together with the code that reads the new layout;
2. merge it. From then on the Data workflow publishes nothing, warning that the data waits for the next release,
   because the released app cannot read the new layout;
3. make a major release. It publishes the new app with the data, and the Data workflow takes over again.

Visitors who still have the old app open get a message to reload the page when they next download the data.

## Which number to bump

- **Major**: a change that breaks how the app or its data files are used, such as a new data layout (a new version
  in `src/data/schema.json`).
- **Minor**: new features, such as a new view.
- **Patch**: corrections to the app that change nothing else.

Data changes need no new version (see [Data changes](#data-changes)).
