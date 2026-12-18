import {useMemo, useState, useEffect, useLayoutEffect, useCallback, useRef, type ReactNode} from 'react';
import {Users, Sun, Moon, Languages, Share2, Download, Check, ChevronDown, ChevronUp} from 'lucide-react';
import CountrySelect from '@/components/CountrySelect';
import {Dropdown} from '@/components/Dropdown';
import HomePage, {type HomeView} from '@/components/HomePage';
import ProvisionalNotice from '@/components/ProvisionalNotice';
import type {PartyInfo} from '@/types';
import {dataStore, type CountryInfo, type DataSourceEntry, type DataStore} from '@/data/loader';
import {formatElectionLabel, formatFullDate, toggleButtonClass} from '@/components/diagramUtils';
import {useFlash} from '@/components/useFlash';
import {ThemeContext, useTheme, type Theme} from '@/theme';
import {LanguageContext, translations, useI18n, type Language, type TranslationKey} from '@/i18n';
import {updateUrl, copyShareUrl, exportSvg, exportCsv, type UrlState} from '@/utils/export';
import {
  FALLBACK_VIEW,
  VIEWS,
  VIEW_KEYS,
  availableViews,
  exportsTable,
  readViewSettings,
  viewTable,
  viewUrlState,
} from '@/views/registry';
import {pickOption, type CountryData, type ViewKey, type ViewProps, type ViewSettings} from '@/views/settings';
import {analytics} from '@/analytics';

/** The front page, or one of the views of the country's data. */
type TabKey = 'home' | ViewKey;

/** A country's data, with the sources it comes from. */
interface AppData extends CountryData {
  dataSources: DataSourceEntry[];
}

function loadAppData(store: DataStore, country: string): AppData {
  try {
    return {
      parties: store.loadParties(country),
      flowElections: store.loadElections(country),
      elections: store.loadAllElections(country),
      dataSources: store.loadDataSources(country),
      coalitions: store.loadCoalitions(country),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Failed to load election data: ${message}`, {cause: error});
  }
}

// Non-voters and "other parties" are not parties: their names in the data files are in
// each country's own language, so every view shows the interface's words instead.
const INTERFACE_PARTY_NAMES: Partial<Record<string, TranslationKey>> = {
  not_voted: 'didNotVote',
  other: 'otherParties',
};

/** The parties with the non-party groups named in the interface language. */
function localizeParties(parties: PartyInfo[], t: (key: TranslationKey) => string): PartyInfo[] {
  return parties.map((party) => {
    const key = INTERFACE_PARTY_NAMES[party.party];
    return key ? {...party, display_name: t(key)} : party;
  });
}

const DEFAULT_COUNTRY = 'nl';

/** The requested country when it has data, else the default country, else the first one. */
function pickCountry(countryIds: string[], requested: string): string {
  if (countryIds.includes(requested)) return requested;
  if (countryIds.includes(DEFAULT_COUNTRY)) return DEFAULT_COUNTRY;
  return countryIds[0] ?? '';
}

const TAB_KEYS: readonly TabKey[] = ['home', ...VIEW_KEYS];
const THEMES: readonly Theme[] = ['dark', 'light'];
const LANGUAGES: readonly Language[] = ['en', 'nl'];
// Each language named in itself, so a visitor finds their own.
const LANGUAGE_OPTIONS = [{value: 'en', label: 'English'}, {value: 'nl', label: 'Nederlands'}];

/** Parse the state that survives a country switch from the URL. */
function getInitialAppStateFromUrl(countries: CountryInfo[]) {
  const params = new URLSearchParams(window.location.search);
  return {
    country: pickCountry(countries.map((c) => c.id), params.get('country') ?? ''),
    tab: pickOption(params.get('tab'), TAB_KEYS, 'home'),
    theme: pickOption(params.get('theme'), THEMES, 'dark'),
    lang: pickOption(params.get('lang'), LANGUAGES, 'en'),
  };
}

/** A loading note in the language from the URL, before the app's own state exists. */
function LoadingNote({text}: Readonly<{ text: string }>) {
  return <p className="min-h-screen flex items-center justify-center bg-app-bg text-app-muted">{text}</p>;
}

/**
 * The app once the list of countries is downloaded; until then a loading note. A failed
 * download is thrown during render, so the error boundary shows it. The data comes from
 * `store`: the app's own, unless a test gives another.
 */
export default function App({store = dataStore}: Readonly<{ store?: DataStore }>) {
  const [countries, setCountries] = useState<CountryInfo[] | null>(store.isManifestLoaded() ? store.loadCountries() : null);
  const [loadError, setLoadError] = useState<Error | null>(null);
  useEffect(() => {
    if (countries) return;
    let current = true;
    store.loadManifest().then(
      (loaded) => {
        if (current) setCountries(loaded);
      },
      (error: unknown) =>
        setLoadError(error instanceof Error ? error : new Error('Could not load the election data', {cause: error}))
    );
    return () => {
      current = false;
    };
  }, [countries, store]);
  if (loadError) throw loadError;
  if (!countries) {
    const lang = pickOption(new URLSearchParams(window.location.search).get('lang'), LANGUAGES, 'en');
    return <LoadingNote text={translations[lang].loadingData}/>;
  }
  return <CountriesApp store={store} countries={countries}/>;
}

function CountriesApp({store, countries}: Readonly<{ store: DataStore; countries: CountryInfo[] }>) {
  const initialAppState = useMemo(() => getInitialAppStateFromUrl(countries), [countries]);

  const [country, setCountry] = useState<string>(initialAppState.country);
  const [readUrl, setReadUrl] = useState(true);
  const [activeTab, setActiveTab] = useState<TabKey>(initialAppState.tab);
  const [theme, setTheme] = useState<Theme>(initialAppState.theme);
  const [lang, setLang] = useState<Language>(initialAppState.lang);

  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  const changeCountry = useCallback((id: string) => {
    setReadUrl(false);
    setCountry(id);
  }, []);

  // A country's data is downloaded when it is first shown. Until it is in, the previous
  // country stays on screen (or, on the first visit, a short loading note).
  const [shownCountry, setShownCountry] = useState<string | null>(store.isCountryLoaded(country) ? country : null);
  const [loadError, setLoadError] = useState<Error | null>(null);
  useEffect(() => {
    let current = true;
    store.loadCountryData(country).then(
      () => {
        if (current) setShownCountry(country);
      },
      (error: unknown) =>
        setLoadError(error instanceof Error ? error : new Error('Could not load the election data', {cause: error}))
    );
    return () => {
      current = false;
    };
  }, [country, store]);
  // What visitors look at, counted on the published site only (see src/analytics.ts). The
  // first country, view and language count too, so links that open a view are included.
  useEffect(() => {
    if (shownCountry) analytics.event(`country/${shownCountry}`);
  }, [shownCountry]);
  useEffect(() => {
    analytics.event(`view/${activeTab}`);
  }, [activeTab]);
  useEffect(() => {
    analytics.event(`language/${lang}`);
  }, [lang]);

  // Thrown during render, so the error boundary shows it like any other loading failure.
  if (loadError) throw loadError;

  const t = useCallback((key: TranslationKey) => translations[lang][key], [lang]);
  // Stable context values: a new object every render would re-render every consumer.
  const themeContext = useMemo(() => ({theme, toggleTheme}), [theme, toggleTheme]);
  const languageContext = useMemo(() => ({lang, t}), [lang, t]);

  return (
    <ThemeContext.Provider value={themeContext}>
      <LanguageContext.Provider value={languageContext}>
        {shownCountry === null ? (
          <LoadingNote text={t('loadingData')}/>
        ) : (
          // Keyed by country: every country starts with its own fresh diagram state.
          <Dashboard
            key={shownCountry}
            store={store}
            country={shownCountry}
            countries={countries}
            onCountryChange={changeCountry}
            readUrl={readUrl}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onLangChange={setLang}
          />
        )}
      </LanguageContext.Provider>
    </ThemeContext.Provider>
  );
}

const HEADER_BUTTON_CLASS = 'flex items-center gap-1.5 px-3 py-2 rounded-lg text-sm font-medium transition-all bg-app-btn text-app-btn-text hover:bg-app-btn-hover';

/** Title and introduction shown above every tab. */
function TabHeading({title, description}: Readonly<{ title: string; description: string }>) {
  return (
    <div className="mb-6 sm:mb-8">
      <h2 className="text-2xl sm:text-3xl font-bold mb-2 text-app-heading">{title}</h2>
      <p className="text-app-muted max-w-2xl">{description}</p>
    </div>
  );
}

/** The view `key` of the country's data. */
function renderView<K extends ViewKey>(key: K, props: ViewProps<K>): ReactNode {
  const {Component} = VIEWS[key];
  return <Component {...props}/>;
}

/** Header button that briefly shows a check mark and `doneLabel` after it was used. */
function FeedbackButton({done, icon, label, doneLabel, onClick}: Readonly<{
  done: boolean;
  icon: ReactNode;
  label: string;
  doneLabel: string;
  onClick: () => void;
}>) {
  return (
    <button type="button" onClick={onClick} className={HEADER_BUTTON_CLASS} aria-label={label} title={label}>
      {done ? <Check className="w-4 h-4 text-app-good"/> : icon}
      {/* Phones show the icon only; the label stays available through aria-label. */}
      <span className="hidden sm:inline">{done ? doneLabel : label}</span>
    </button>
  );
}

/** Says that visits are counted, and how: shown on the published site only. */
function VisitCountingNote() {
  const {t} = useI18n();
  const [before, after = ''] = t('visitCounting').split('{tool}');
  return (
    <p className="mt-4 text-xs text-app-subtle">
      {before}
      <a href="https://www.goatcounter.com" target="_blank" rel="noreferrer"
         className="text-app-link underline decoration-dotted underline-offset-4 hover:text-app-link-hover">
        GoatCounter
      </a>
      {after}
    </p>
  );
}

/** Collapsible list of every data source of the selected country. */
export function SourcesFooter({dataSources, dataUpdated, countsVisits = analytics.enabled}: Readonly<{
  dataSources: DataSourceEntry[];
  /** The day the data last changed (YYYY-MM-DD), when known. */
  dataUpdated: string | null;
  /** Whether the site counts visits, so the footer says so. */
  countsVisits?: boolean;
}>) {
  const {lang, t} = useI18n();
  const [isOpen, setIsOpen] = useState(false);

  const totalsLabel = (source: DataSourceEntry) => {
    const election = formatElectionLabel(source.year, lang);
    const details = source.provisional ? [election, t('provisionalSource')].join(', ') : election;
    return `${t('totals')} (${details})`;
  };
  const getSourceLabel = (source: DataSourceEntry) =>
    source.kind === 'totals'
      ? totalsLabel(source)
      : `${t('movements')} (${formatElectionLabel(source.fromYear ?? source.year, lang)} → ${formatElectionLabel(source.toYear ?? source.year, lang)})`;

  return (
    <footer className="border-t border-app-border mt-12 py-8">
      <div className="max-w-[1600px] mx-auto px-6">
        <div className="flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => setIsOpen((open) => !open)}
            aria-expanded={isOpen}
            aria-controls="all-data-sources"
            className="flex items-center gap-2 text-sm font-semibold uppercase tracking-[0.14em] text-app-muted hover:text-app-text"
          >
            {t('sources')}
            <span className="normal-case tracking-normal">
              — {isOpen ? t('sourcesHide') : t('sourcesShow')}
            </span>
            {isOpen ? <ChevronUp className="w-4 h-4"/> : <ChevronDown className="w-4 h-4"/>}
          </button>
          <span className="text-xs text-app-subtle text-right">
            {t('version')} {__APP_VERSION__}
            {dataUpdated && <> · {t('dataUpdated')} {formatFullDate(dataUpdated, lang)}</>}
          </span>
        </div>
        {isOpen && (
          <ul id="all-data-sources" className="mt-4 space-y-3 text-sm text-app-subtle">
            {dataSources.map((source) => (
              <li key={`${source.year}-${source.kind}-${source.name}`}
                  className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
                <span className="text-app-text font-medium min-w-[170px]">{getSourceLabel(source)}</span>
                {source.url ? (
                  <a href={source.url} target="_blank" rel="noreferrer"
                     className="text-app-link underline decoration-dotted underline-offset-4 hover:text-app-link-hover">
                    {source.name}
                  </a>
                ) : (
                  <span>{source.name}</span>
                )}
              </li>
            ))}
          </ul>
        )}
        {countsVisits && <VisitCountingNote/>}
      </div>
    </footer>
  );
}

interface DashboardProps {
  store: DataStore;
  country: string;
  countries: CountryInfo[];
  onCountryChange: (country: string) => void;
  readUrl: boolean;
  activeTab: TabKey;
  onTabChange: (tab: TabKey) => void;
  onLangChange: (lang: Language) => void;
}

function Dashboard({
  store,
  country,
  countries,
  onCountryChange,
  readUrl,
  activeTab: requestedTab,
  onTabChange,
  onLangChange,
}: Readonly<DashboardProps>) {
  const {theme, toggleTheme} = useTheme();
  const {lang, t} = useI18n();
  const appData = useMemo(() => loadAppData(store, country), [store, country]);
  const data = useMemo(
    (): CountryData => ({...appData, parties: localizeParties(appData.parties, t)}),
    [appData, t]
  );

  // Each view's settings, kept here so they survive a tab switch and go into the URL. After
  // a country switch the URL still describes the previous country, so `readUrl` is false
  // and every view starts from its defaults.
  const [settings, setSettings] = useState<ViewSettings>(
    () => readViewSettings(new URLSearchParams(readUrl ? window.location.search : ''), data)
  );
  const changeSettings = useCallback(<K extends ViewKey>(key: K, value: ViewSettings[K]) => {
    setSettings((current) => ({...current, [key]: value}));
  }, []);

  const views = availableViews(data);
  const activeTab: TabKey = requestedTab === 'home' || views.includes(requestedTab) ? requestedTab : FALLBACK_VIEW;
  const setActiveTab = onTabChange;
  const setLang = onLangChange;

  const urlState = useMemo((): UrlState => ({
    country,
    tab: activeTab,
    theme,
    lang,
    ...(activeTab === 'home' ? {} : viewUrlState(activeTab, settings[activeTab], data)),
  }), [country, activeTab, theme, lang, settings, data]);

  // Debounced: dragging a slider changes urlState on every step, and Safari/Firefox
  // throw once replaceState is called more than ~100-200 times in 10 seconds.
  useEffect(() => {
    const timeout = setTimeout(() => updateUrl(urlState), 300);
    return () => clearTimeout(timeout);
  }, [urlState]);

  // Share & export state
  const [shareFeedback, flashShareFeedback] = useFlash();
  const [exportFeedback, flashExportFeedback] = useFlash();
  const viewRef = useRef<HTMLDivElement>(null);
  const exportsData = activeTab !== 'home' && exportsTable(activeTab);

  const handleShare = useCallback(async () => {
    if (await copyShareUrl(urlState)) {
      flashShareFeedback();
      analytics.event('share');
    }
  }, [urlState, flashShareFeedback]);

  // The view's chart as SVG, or its table as CSV with the headings in the interface language.
  const handleExport = useCallback(() => {
    if (activeTab === 'home') return;
    if (exportsTable(activeTab)) {
      const table = viewTable(activeTab, settings[activeTab], data, t, lang);
      if (!table) return;
      exportCsv(table.headers, table.rows, `voterflow-${activeTab}-${Date.now()}.csv`);
    } else {
      const svg = viewRef.current?.querySelector<SVGSVGElement>('svg[data-export-chart]');
      if (!svg) return;
      exportSvg(svg, `voterflow-${activeTab}-${Date.now()}.svg`);
    }
    flashExportFeedback();
    analytics.event(`export/${activeTab}`);
  }, [activeTab, settings, data, t, lang, flashExportFeedback]);

  // The front page offers the same views, in the same order, as cards.
  const homeViews: HomeView[] = views.map((key) => {
    const {label, summary, icon: Icon} = VIEWS[key];
    return {key, title: t(label), description: t(summary), icon: <Icon className="w-5 h-5"/>};
  });
  const currentCountry = countries.find((c) => c.id === country);

  return (
    <div className="min-h-screen bg-app-bg text-app-text">
      {/* Header. Phones: brand and action icons on the first row, data and language on the
          second, scrolling away with the page. Wider screens: one sticky row. */}
      <header className="border-b border-app-border bg-app-header backdrop-blur-xs sm:sticky top-0 z-10">
        <div className="max-w-[1600px] mx-auto px-4 sm:px-6 py-3 sm:py-4 flex flex-wrap items-center gap-x-4 gap-y-3">
          {/* Logo and title lead back to the front page. */}
          <button
            type="button"
            onClick={() => setActiveTab('home')}
            aria-label={t('homeLink')}
            title={t('homeLink')}
            className="flex items-center gap-3 min-w-0 flex-1 lg:flex-none text-left rounded-lg"
          >
            <span
              className="w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-lg bg-app-accent flex items-center justify-center">
              <Users className="w-5 h-5 text-app-on-accent"/>
            </span>
            <h1 className="text-base sm:text-lg font-bold leading-tight tracking-tight text-app-heading">{t('appTitle')}</h1>
          </button>

          {/* Data and language: their own full-width row on phones. The data selector stays at
              the start and the language at the end, so the two never read as one choice. */}
          <div className="order-3 lg:order-2 w-full lg:w-auto lg:flex-1 flex items-end lg:items-center justify-between gap-3">
            {countries.length > 1 && (
              <div className="lg:pl-4 lg:border-l border-app-border">
                <CountrySelect countries={countries} value={country} onChange={onCountryChange}/>
              </div>
            )}

            <div className="ml-auto">
              <Dropdown
                label={t('language')}
                hideLabel
                hint={t('languageHint')}
                buttonIcon={<Languages className="w-4 h-4 text-app-muted"/>}
                options={LANGUAGE_OPTIONS}
                value={lang}
                onChange={(value) => setLang(pickOption(value, LANGUAGES, lang))}
              />
            </div>
          </div>

          <div className="order-2 lg:order-3 flex items-center gap-2">
            <FeedbackButton
              done={shareFeedback}
              icon={<Share2 className="w-4 h-4"/>}
              label={t('share')}
              doneLabel={t('shareCopied')}
              onClick={() => void handleShare()}
            />
            {/* A view exports its chart as SVG, or its table as CSV (compare). The front page
                has nothing to export. */}
            {activeTab !== 'home' && (
              <FeedbackButton
                done={exportFeedback}
                icon={<Download className="w-4 h-4"/>}
                label={exportsData ? t('exportData') : t('exportChart')}
                doneLabel={t('exportDone')}
                onClick={handleExport}
              />
            )}

            {/* Theme toggle */}
            <button
              type="button"
              onClick={toggleTheme}
              className={HEADER_BUTTON_CLASS}
              aria-label={theme === 'dark' ? t('lightMode') : t('darkMode')}
            >
              {theme === 'dark' ? <Sun className="w-4 h-4"/> : <Moon className="w-4 h-4"/>}
              <span className="hidden sm:inline">{theme === 'dark' ? t('lightMode') : t('darkMode')}</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {/* Tabs */}
        <div className="mb-6 sm:mb-8 flex gap-2 flex-wrap">
          {views.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setActiveTab(key)}
              className={`px-3 py-2 sm:px-6 sm:py-3 rounded-lg text-sm font-medium transition-all ${toggleButtonClass(activeTab === key)}`}
            >
              {t(VIEWS[key].label)}
            </button>
          ))}
        </div>

        <ProvisionalNotice elections={data.elections}/>

        {activeTab === 'home' ? (
          <HomePage
            countryName={currentCountry?.name[lang] ?? country}
            electionYears={data.elections.map((election) => election.year)}
            governmentCount={data.coalitions.length}
            views={homeViews}
            onOpen={(key) => setActiveTab(pickOption(key, TAB_KEYS, 'home'))}
          />
        ) : (
          // The export button finds the view's chart in here.
          <div ref={viewRef}>
            <TabHeading title={t(VIEWS[activeTab].title)} description={t(VIEWS[activeTab].description)}/>
            {renderView(activeTab, {
              data,
              settings: settings[activeTab],
              onChange: (value) => changeSettings(activeTab, value),
            })}
          </div>
        )}
      </main>

      <SourcesFooter dataSources={appData.dataSources} dataUpdated={store.getDataUpdated()}/>
    </div>
  );
}
