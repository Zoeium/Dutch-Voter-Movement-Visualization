# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/):

- **Major** – a change that breaks how the app or its data files are used, such as a new data layout.
- **Minor** – new features, such as a new view.
- **Patch** – corrections to the app that change nothing else.

New and corrected election data goes live without a new version (see `docs/RELEASING.md`), so later data changes
are not listed here.

## [Unreleased]

## [1.4.1] - 2026-12-18

### Fixed

- Visitor statistics now count on the published site, and the footer says so: 1.4.0 was published without a
  GoatCounter site, so it counted nothing and did not show the note.

## [1.4.0] - 2026-12-18

### Added

- Visitor statistics with GoatCounter, without cookies or personal data: visits, and which countries, views and
  languages are opened. The footer says so. Browsers that ask not to be tracked are not counted.

## [1.3.0] - 2026-12-18

### Added

- Election results and governments for Belgium (1946–2024, Spaak II to De Wever), Denmark (1945–2026, Kristensen to
  Frederiksen III) and Norway (1945–2025, Gerhardsen II to Støre).
- Voter movements for Belgium from 2019 to 2024 (Flanders and Wallonia).
- Results of the Swedish general election of 13 September 2026, and the Kristersson II government.
- Voter movements for Sweden from 2022 to 2026, from SVT's exit poll.
- Provisional results of the Spanish general election of 29 November 2026, with Sánchez III as an acting government
  until a new one is formed.
- Provisional results: an election's vote totals can be marked as an early count (`status: provisional`, with when
  it was published and how much was counted). The app shows a note above every view and marks the totals as
  provisional in the sources until the official results replace them.
- New and corrected election data goes live as soon as it is merged into `main`, without a new version of the app.
  The footer shows the day the data last changed.
- Coalition explorer: a line in the chamber shows where the chosen seats reach a majority; it runs between the seats.
- Parliament: the flows between cabinets name the seats before and after, and the mergers and splits they show.

### Changed

- The election data is no longer built into the app: the site downloads a list of countries, and each country's
  data as one file when it is first shown. Browsers keep a country's file until its data changes. A broken data
  file, or one in the wrong place, now fails the build instead of being skipped.
- Flags: the site carries the flag of every country, and the country list downloads only the flags it shows, so a
  new country needs no new version of the app. A flag that cannot be downloaded shows as a plain block.
- Voter movements: small parties are drawn tall enough for their names, so the labels no longer overlap, and the
  chart grows with the number of parties. Labels stay readable where they lie on a flow. Pointing at a party
  highlights it and its flows in every election; pointing at a flow makes the others fade.
- Turnout:
  - The axis shows round values (0, 5M, 10M) and counts people, since non-voters are not votes.
  - A line on each bar marks where voters end and non-voters begin, with the turnout written right above it.
  - The stripes for combined blank and invalid votes are easier to see, and only the ends of a bar are rounded.
- Parliament: the legend items follow each other at the width of their text, so they no longer overlap, and the
  election labels above the columns are larger.
- Coalition explorer: seats of parties that are not chosen show a pale tint of the party colour, and the middle of
  the chamber shows the chosen seats out of the whole parliament.
- Toggle buttons, the party buttons of the voter movements and the coalition explorer included, tell screen readers
  whether they are on, and screen readers name the sort and scale choices.
- The comparison downloaded as CSV has its headings in the interface language, and spreadsheet programs such as
  Excel show accented names in it correctly.
- Pointing at a party or flow in the voter movements and parliament charts highlights it faster: only the
  highlighting changes, not the whole chart.

### Fixed

- Parliament: a party in the first cabinet shown leaves its whole block to its own flow again. Another party that
  split off from it before that cabinet used to leave part of the block empty.
- Share and export: a second click within two seconds no longer hides the confirmation early.

## [1.2.0] - 2026-11-20

### Added

- Voter movements for the United Kingdom (2015–2017, 2017–2019 and 2019–2024), Sweden (every election from 2002 to 2022),
  Germany (2002–2005 and 2005–2009), Spain (every election from 2015 to 2023) and Italy (2013–2018 and 2018–2022).

### Changed

- The app loads faster: it downloads only the election data of the country shown (a 6–17 kB download per
  country instead of all of them at once), and React is a separate file that browsers keep cached between versions.
- The views work the same way:
  - Voter movements, turnout and the parliament share one range control with quick ranges, and all three start
    with the last ten elections or cabinets.
  - Every chart names what is under the pointer in the same kind of tooltip.
  - Every election list runs from newest to oldest.
  - Every view without data shows the same note.
- Each view keeps its settings when you switch tabs, and a shared link now also includes the parliament's range,
  the turnout chart's scale and hidden categories, and the coalition explorer's election and parties.
- Non-voters and "other parties" are named in the interface language in every view, and months in election names
  follow the interface language too.
- Screen readers hear the range sliders and the coalition chamber in the interface language.
- Every dropdown (country, language, the elections to compare, the coalition explorer's election) looks and works
  like the country selector, with its flags or icons and full keyboard support.
- Accessibility: every dropdown has a name screen readers announce, the two compared elections are labelled
  "Election" and "compared with", and headings no longer skip a level.
- Colour contrast meets WCAG AA in both themes: darker greys, links, status colours and active buttons in the light
  theme, stronger outlines on dropdowns and sliders, fully opaque turnout bars, and black or white text on every
  party colour, whichever reads better.
- Each column of the parliament diagram is as wide as its cabinet's time in office.

### Fixed

- Three Dutch voter movements now match the NOS publication: BBB's voters from the SGP and the CDA's from DENK in
  2023, and the SGP's from GL-PvdA in 2025. The 2023 and 2025 sources link to the NOS graphics.
- Parliament columns could end up to 16 px taller than columns with as many seats.

## [1.1.0] - 2026-10-27

### Added

- The app is usable on phones: a compact header, charts that scroll sideways instead of shrinking, and a comparison
  table that keeps the party names in view.
- Election data for France (1958–2024), Spain (1977–2023) and Italy (1948–2022), with their governments.
- A front page introducing the app and each view, reachable from the logo.
- The parliament diagram marks the cabinets formed after an election.
- The parliament diagram shows temporary alliances and parties that split off and later rejoin, and the relations
  between parties were reviewed for every country.
- A description of the data files and the relations between parties, in `docs/DATA.md`.
- The Burnham government (United Kingdom, July 2026).
- A release script: `npm run release:minor` (or `release:patch`, `release:major`) bumps the version, dates the
  changelog, commits and tags.

### Changed

- The flags in the "Election data" selector come from the flag-icons library, so they are complete (Spain's coat of
  arms was missing), and the countries are listed alphabetically by name.
- Parliament Composition comes before Turnout Overview in the tabs.
- In the parliament diagram, each party's block matches its share of the seats, and a cabinet's column is as tall as
  its parliament is large, however many parties it has.
- Where parties merge in the parliament diagram, the merged party is divided between them by the votes each won at
  the previous election, instead of evenly.

### Fixed

- Every party in the parliament diagram is named, including the smallest, which previously had no label.
- The coalition explorer draws every seat of large parliaments.
- The note about combined blank and invalid votes only appears for elections where they are combined.

## [1.0.0] - 2026-10-26

Initial release

[Unreleased]: https://github.com/Zoeium/Dutch-Voter-Movement-Visualization/compare/v1.4.1...HEAD
[1.4.1]: https://github.com/Zoeium/Dutch-Voter-Movement-Visualization/compare/v1.4.0...v1.4.1
[1.4.0]: https://github.com/Zoeium/Dutch-Voter-Movement-Visualization/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/Zoeium/Dutch-Voter-Movement-Visualization/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/Zoeium/Dutch-Voter-Movement-Visualization/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/Zoeium/Dutch-Voter-Movement-Visualization/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/Zoeium/Dutch-Voter-Movement-Visualization/releases/tag/v1.0.0
