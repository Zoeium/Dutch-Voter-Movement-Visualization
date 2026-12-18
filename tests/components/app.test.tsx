import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {act, fireEvent, render, screen, within} from '@testing-library/react';
import App from '@/App';
import {ErrorBoundary} from '@/components/ErrorBoundary';
import {createDataStore, dataStore} from '@/data/loader';
import {translations} from '@/i18n';
import {chooseOption, dropdownValue} from './render';
import {serveData} from '../preload';

const en = translations.en;
const nl = translations.nl;

/** Open the app at a URL, as a visitor following a shared link would. */
function openApp(search = '') {
  window.history.replaceState({}, '', `/app/${search}`);
  return render(<App/>);
}

const createObjectURL = vi.fn<(blob: Blob) => string>(() => 'blob:test');

const tab = (label: string) => within(screen.getByRole('main')).getAllByRole('button', {name: label})[0] as HTMLElement;

describe('App', () => {
  beforeEach(() => {
    createObjectURL.mockClear();
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
  });
  afterEach(() => {
    vi.useRealTimers();
    document.documentElement.className = '';
  });

  it('opens on the home page of the Netherlands and opens a view from its card', () => {
    openApp();
    expect(screen.getByText(en.homeTitle)).toBeTruthy();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    fireEvent.click(screen.getByText(en.homeTurnout));
    expect(screen.getByText(en.turnoutTitle)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: en.homeLink}));
    expect(screen.getByText(en.homeTitle)).toBeTruthy();
  });

  it('restores a shared view from the URL', () => {
    openApp('?country=se&tab=alluvial&lang=nl&theme=light&party=s&ys=0&ye=2&sort=alphabetical');
    expect(screen.getByText(nl.alluvialTitle)).toBeTruthy();
    expect(document.documentElement.lang).toBe('nl');
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(screen.getByRole('button', {name: nl.sortAlphabetical}).className).toContain('bg-app-accent');
  });

  it('ignores URL values it does not know', () => {
    openApp('?country=xx&tab=nope&lang=fr&theme=pink&sort=random&ys=abc&cmpA=1800');
    expect(screen.getByText(en.homeTitle)).toBeTruthy();
    fireEvent.click(tab(en.tabAlluvial));
    expect(screen.getByRole('button', {name: en.sortByVotes}).className).toContain('bg-app-accent');
  });

  it('filters the voter movements by party, sorts them and narrows the years', () => {
    const {container} = openApp('?tab=alluvial');
    const partyButton = screen.getByRole('button', {name: 'VVD'});
    const allParties = screen.getByRole('button', {name: en.allParties});
    expect([partyButton, allParties].map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    fireEvent.click(partyButton);
    expect(partyButton.style.backgroundColor).not.toBe('');
    expect([partyButton, allParties].map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    fireEvent.click(partyButton);
    fireEvent.click(partyButton);
    fireEvent.click(screen.getByRole('button', {name: en.allParties}));
    expect(partyButton.style.backgroundColor).toBe('');

    const sort = within(screen.getByRole('group', {name: en.sort}));
    fireEvent.click(sort.getByRole('button', {name: en.sortAlphabetical}));
    expect(sort.getByRole('button', {name: en.sortAlphabetical}).getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(sort.getByRole('button', {name: en.sortByVotes}));

    fireEvent.change(screen.getByLabelText(en.rangeEnd), {target: {value: '1'}});
    fireEvent.change(screen.getByLabelText(en.rangeStart), {target: {value: '1'}});
    expect(screen.getByText(en.noFlowData)).toBeTruthy();
    expect(container.querySelector('svg[data-export-chart]')).toBeNull();
  });

  it('moves through every tab and narrows the turnout years', () => {
    openApp();
    fireEvent.click(tab(en.tabParliament));
    expect(screen.getByText(en.parliamentTitle)).toBeTruthy();
    fireEvent.click(tab(en.tabCoalition));
    expect(screen.getByText(en.coalitionSelectElection)).toBeTruthy();
    fireEvent.click(tab(en.tabCompare));
    expect(screen.getByText(en.compareTitle)).toBeTruthy();
    fireEvent.click(tab(en.tabTurnout));
    fireEvent.change(screen.getByLabelText(en.rangeStart), {target: {value: '3'}});
    fireEvent.change(screen.getByLabelText(en.rangeEnd), {target: {value: '5'}});
    expect(screen.getByText('1956 — 1963')).toBeTruthy();
  });

  it('keeps the URL in step with the view', () => {
    vi.useFakeTimers();
    openApp('?tab=compare');
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.search).toContain('tab=compare');
    expect(window.location.search).toContain('cmpA=');
    fireEvent.click(tab(en.tabTurnout));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.search).toContain('tys=');
  });

  it('switches the language and the theme', () => {
    openApp();
    chooseOption(en.language, 'Nederlands');
    expect(screen.getByText(nl.homeTitle)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: nl.lightMode}));
    expect(document.documentElement.classList.contains('light')).toBe(true);
    expect(screen.getByRole('button', {name: nl.darkMode})).toBeTruthy();
  });

  it('copies a link to the current view', async () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(navigator, 'clipboard', {value: {writeText}, configurable: true});
    openApp();
    const share = screen.getByRole('button', {name: en.share});
    await act(async () => {
      fireEvent.click(share);
      await Promise.resolve();
    });
    expect(screen.getByText(en.shareCopied)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2100);
    });
    expect(screen.queryByText(en.shareCopied)).toBeNull();
    await act(async () => {
      fireEvent.click(share);
      await Promise.resolve();
    });
    expect(screen.queryByText(en.shareCopied)).toBeNull();
  });

  it('exports the chart, and the compare table as CSV', () => {
    vi.useFakeTimers();
    openApp('?tab=turnout');
    fireEvent.click(screen.getByRole('button', {name: en.exportChart}));
    expect(createObjectURL).toHaveBeenCalledTimes(1);
    expect(screen.getByText(en.exportDone)).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(2100);
    });

    fireEvent.click(tab(en.tabCompare));
    fireEvent.click(screen.getByRole('button', {name: en.exportData}));
    expect(createObjectURL).toHaveBeenCalledTimes(2);
    act(() => {
      vi.advanceTimersByTime(2100);
    });

    // Comparing an election with itself has no rows, so nothing is exported.
    chooseOption(en.compareFirst, dropdownValue(en.compareSecond));
    fireEvent.click(screen.getByRole('button', {name: en.exportData}));
    expect(createObjectURL).toHaveBeenCalledTimes(2);
  });

  it('has nothing to export when the flow view has no flows', () => {
    // A range of one election has no voter movements to draw.
    openApp('?tab=alluvial&ys=1&ye=1');
    expect(screen.getByText(en.noFlowData)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: en.exportChart}));
    expect(createObjectURL).not.toHaveBeenCalled();
    expect(screen.queryByText(en.exportDone)).toBeNull();
  });

  it('switches country once its data is in, and leaves out the flow view where no movements are known', async () => {
    openApp('?tab=alluvial');
    chooseOption(en.countryData, 'France');
    expect(await screen.findByText(en.turnoutTitle)).toBeTruthy();
    expect(within(screen.getByRole('main')).queryByRole('button', {name: en.tabAlluvial})).toBeNull();
  });

  it('shows a loading note until a country’s data is downloaded on the first visit', async () => {
    // A new store has downloaded nothing yet, as on a visitor's first page load.
    window.history.replaceState({}, '', '/app/');
    render(<App store={createDataStore()}/>);
    expect(screen.getByText(en.loadingData)).toBeTruthy();
    expect(await screen.findByText(en.homeTitle)).toBeTruthy();
  });

  it('shows the error page when a country’s data cannot be downloaded', async () => {
    const offline = {
      ...dataStore,
      isCountryLoaded: () => false,
      loadCountryData: () => Promise.reject(new Error('offline')),
    };
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const silence = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', silence);
    window.history.replaceState({}, '', '/app/');
    render(<ErrorBoundary><App store={offline}/></ErrorBoundary>);
    expect(await screen.findByText('offline')).toBeTruthy();
    window.removeEventListener('error', silence);
  });

  it('shows a loading note in the visitor’s language, then the error page when the country list cannot be downloaded', async () => {
    globalThis.fetch = () => Promise.resolve(new Response('Server error', {status: 500}));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const silence = (event: ErrorEvent) => event.preventDefault();
    window.addEventListener('error', silence);
    window.history.replaceState({}, '', '/app/?lang=nl');
    render(<ErrorBoundary><App store={createDataStore()}/></ErrorBoundary>);
    expect(screen.getByText(nl.loadingData)).toBeTruthy();
    expect(await screen.findByText(/manifest\.json: 500/)).toBeTruthy();
    window.removeEventListener('error', silence);
    globalThis.fetch = serveData;
  });



  it('names the version and the day the data last changed in the footer', () => {
    openApp('?lang=nl');
    const footer = screen.getByRole('contentinfo');
    expect(footer.textContent).toContain(`${nl.version} ${__APP_VERSION__} · ${nl.dataUpdated} 3 dec 2026`);
  });

  it('names non-voters and other parties in the interface language', () => {
    const {container} = openApp('?tab=alluvial');
    const labels = [...container.querySelectorAll('svg text')].map((text) => text.textContent);
    expect(labels).toContain(en.didNotVote);
    expect(labels).not.toContain('Niet Gestemd');
    chooseOption(en.language, 'Nederlands');
    expect([...container.querySelectorAll('svg text')].map((text) => text.textContent)).toContain(nl.didNotVote);
  });

  it('keeps every view’s settings when switching tabs', () => {
    openApp('?tab=parliament');
    fireEvent.click(screen.getByRole('button', {name: en.all}));
    fireEvent.click(tab(en.tabTurnout));
    fireEvent.click(screen.getByText(en.percentage));
    fireEvent.click(screen.getByText(en.invalid));
    fireEvent.click(tab(en.tabCoalition));
    fireEvent.click(screen.getByText(en.coalitionSelectParties, {selector: 'button'}));

    fireEvent.click(tab(en.tabParliament));
    expect(screen.getByRole('button', {name: en.all}).className).toContain('bg-app-accent');
    fireEvent.click(tab(en.tabTurnout));
    expect(screen.getByText(en.pctOfElectorate)).toBeTruthy();
    expect(screen.getByText(en.invalid).className).toContain('line-through');
    fireEvent.click(tab(en.tabCoalition));
    expect(screen.getByText(en.coalitionClear)).toBeTruthy();
  });

  it('shares and restores every view’s settings through the URL', () => {
    vi.useFakeTimers();
    openApp('?tab=parliament&ps=0&pe=1');
    const firstCabinet = screen.getByText(/ — /).textContent;
    expect(firstCabinet).toMatch(/^Schermerhorn|^Beel/);
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(window.location.search).toContain('ps=0&pe=1');
  });

  it('opens Turnout and the Coalition Explorer from a shared link', () => {
    openApp('?tab=turnout&scale=percentage&hide=notVoted,bogus');
    expect(screen.getByText(en.pctOfElectorate)).toBeTruthy();
    expect(screen.getByText(en.didNotVote).className).toContain('line-through');

    openApp('?tab=coalition&cy=2021&cp=vvd,d66,cda,cu');
    expect(dropdownValue(en.coalitionSelectElection)).toBe('2021');
    expect(screen.getByText(en.coalitionClear)).toBeTruthy();
  });

  it('lists the data sources on request', () => {
    openApp();
    const toggle = screen.getByRole('button', {name: new RegExp(en.sources)});
    fireEvent.click(toggle);
    const list = document.getElementById('all-data-sources') as HTMLElement;
    expect(within(list).getAllByText(new RegExp(`^${en.totals} \\(`)).length).toBeGreaterThan(10);
    expect(within(list).getAllByText(new RegExp(`^${en.movements} \\(`)).length).toBeGreaterThan(0);
    expect(within(list).getAllByRole('link').length).toBeGreaterThan(10);
    fireEvent.click(toggle);
    expect(document.getElementById('all-data-sources')).toBeNull();
  });

  it('marks provisional results above every view and in the sources', () => {
    openApp('?country=es');
    expect(screen.getByRole('region', {name: `${en.provisionalTitle} 2026`})).toBeTruthy();
    fireEvent.click(tab(en.tabTurnout));
    expect(screen.getByRole('region', {name: `${en.provisionalTitle} 2026`})).toBeTruthy();
    fireEvent.click(screen.getByRole('button', {name: new RegExp(en.sources)}));
    const list = document.getElementById('all-data-sources') as HTMLElement;
    expect(within(list).getByText(`${en.totals} (2026, ${en.provisionalSource})`)).toBeTruthy();
    expect(within(list).getByText(`${en.totals} (2023)`)).toBeTruthy();
  });

  it('shows no provisional note for a country with only official results', () => {
    openApp('?country=nl');
    expect(screen.queryByRole('region', {name: new RegExp(en.provisionalTitle)})).toBeNull();
  });
});
