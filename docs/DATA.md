# Data files

Every country lives in `resources/countries/<id>/`:

| Path                                     | Contents                                                        |
|------------------------------------------|-----------------------------------------------------------------|
| `country.yaml`                           | The country's name in English and Dutch                         |
| `elections/<id>/vote_totals.yaml`        | One election: date, electorate, turnout, votes per party, status |
| `elections/<id>/voters_movement/*.yaml`  | Optional voter movements into each party (with a `source.yaml`) |
| `coalitions/*.yaml`                      | One cabinet or government: date, parties and seats              |
| `parties/*.yaml`                         | One party: name, colour and relations to other parties          |

The flag in the "Election data" selector comes from the [flag-icons](https://flagicons.lipis.dev/) package, by the
country id as ISO 3166 code; `country.yaml` can name another code (`flag: gb` for `uk`). The site serves every flag
of flag-icons, so a new country needs no change to the app; compiling the data fails when flag-icons has no flag with
the country's code.

An election id is its year, or `YYYY-MM` when a country held two elections in one year (`1974-02`).
The data tests (`npm run test:data`) check every file; see `tests/data/consistency.test.ts`.

## Compiled data

The data is not part of the app: the site downloads it from `data/` next to the page. `resources/` is compiled into:

- `manifest.json`: the data layout version, when the data last changed, and every country with its names, flag
  and data file. The app downloads it on every visit, checking for a newer one;
- `<country>.<hash>.json`: every file of one country, parsed, downloaded when the country is first shown. The hash
  changes with the contents, so browsers can keep a country's file cached until it changes.

`npm run build` writes it to `dist/data/` with the app, and `npm run dev` serves it straight from `resources/`:
save a data file and the page reloads with it within a few seconds. `npm run build:data` compiles only the data (to `dist/data/`, or
the folder you pass: `npm run build:data -- out/data`).

Compiling stops at a broken or empty YAML file, and at a YAML file outside the layout above (a misspelt
`vote_total.yaml`, a `.yml` file), naming the file, so the build fails instead of the app skipping it.

The layout version is in `src/data/schema.json`. Raise it with any change to the data that needs new code in the
app, such as a new field the app has to understand, and release that app.

## Publishing the data

Data goes live without a new version of the app. Every push to `main` that changes `resources/` runs the Data
workflow (`.github/workflows/data.yml`):

1. it runs the data tests (`npm run test:data`);
2. it downloads the site of the latest release (`site-<version>.zip`) and compiles the data into its `data/`,
   checking every flag against the flags that site serves;
3. it publishes that site to GitHub Pages. The app stays as released; only its data changes.

When the latest release reads another layout version than the data on `main` (or predates downloadable data), the
workflow publishes nothing and warns that the data goes live with the next release. A release always publishes
the data of the commit it is made from. The workflow can also be started by hand from the Actions tab.

## Provisional results

Results published on election night are an early count, not the official results yet. Mark them in
`vote_totals.yaml`:

```yaml
date: 2026-11-29
status: provisional        # provisional | final; without a status the results are final
reported_at: 2026-11-30    # optional: when this count was published
counted_percent: 99.8      # optional: share of the votes counted
```

The app shows a note above every view and marks the totals as provisional in the sources. When the official
results are published, update the numbers and the source, then set `status: final` (or remove it) and remove
`reported_at` and `counted_percent`. Only a country's latest election may be provisional, so the data tests fail
when a provisional count is not updated before the next election is added.

## Cabinets and governments

```yaml
name: Rutte IV
inauguration: 2022-01-10
coalition: [vvd, d66, cda, christenunie]   # governing parties
support: []                                # parties supporting it from outside
seats: {vvd: 34, d66: 24, ...}             # seats from the election before it
```

The first cabinet after an election carries that election's seats. A technocratic government can have an empty
`coalition` and only `support`.

## Relations between parties

Party files can describe how parties relate over time. The parliament diagram draws them as lines between
cabinets: between the last cabinet before the change and the first one after it.

| Field            | Meaning                                                                                 | Example                                   |
|------------------|-----------------------------------------------------------------------------------------|-------------------------------------------|
| `previous_names` | The party continues, or merged, these parties.                                          | CDA: `[kvp, arp, chu]`                    |
| `split_off`      | The party split off from this party.                                                    | PVV: `[vvd]`                              |
| `alliance_of`    | The party is a temporary joint list or alliance of these parties, which may run separately again afterwards. | Unidas Podemos: `[podemos, iu]` |
| `rejoined`       | When the party ended, it went back into this party.                                     | KNP: `[kvp]` (split 1948, back 1955)      |

Lines are drawn whenever a party appears, reappears or disappears, not only the first time. A temporary split and
return, or an alliance that forms, breaks up and forms again, is therefore shown each time. A member that keeps
running on its own next to an alliance (the PP next to Navarra Suma) is not drawn into it.
