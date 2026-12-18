import {describe, expect, it, vi} from 'vitest';
import {analytics, asksNotToTrack, createAnalytics, externalReferrer, isLocalHost, type PageInfo} from '@/analytics';

const PAGE: PageInfo = {path: '/voterflow/', title: 'Voter Flow', referrer: '', screen: '1920,1080,2'};

/** A counter that collects what it would send. */
function counter(options: {code?: string; enabled?: boolean; page?: Partial<PageInfo>} = {}) {
  const send = vi.fn<(url: string) => void>();
  const tracker = createAnalytics({
    code: options.code ?? 'voterflow',
    enabled: options.enabled ?? true,
    send,
    page: () => ({...PAGE, ...options.page}),
  });
  /** The URL of count `index`; fails the test when there is none. */
  const sent = (index = 0): URL => {
    const call = send.mock.calls[index];
    if (!call) throw new Error(`count ${index} was not sent`);
    return new URL(call[0]);
  };
  return {tracker, send, sent};
}

describe('createAnalytics', () => {
  it('counts a visit by its path, title and screen, at the site code', () => {
    const {tracker, sent} = counter();
    tracker.pageview();
    const url = sent();
    expect(url.origin + url.pathname).toBe('https://voterflow.goatcounter.com/count');
    expect(url.searchParams.get('p')).toBe('/voterflow/');
    expect(url.searchParams.get('t')).toBe('Voter Flow');
    expect(url.searchParams.get('s')).toBe('1920,1080,2');
    expect(url.searchParams.has('r')).toBe(false);
    expect(url.searchParams.has('e')).toBe(false);
    expect(url.searchParams.get('rnd')).toMatch(/^[a-z0-9]+$/);
  });

  it('sends the referring page when there is one', () => {
    const {tracker, sent} = counter({page: {referrer: 'https://news.example/article'}});
    tracker.pageview();
    expect(sent().searchParams.get('r')).toBe('https://news.example/article');
  });

  it('counts an event by its name', () => {
    const {tracker, sent} = counter();
    tracker.event('view/turnout');
    const params = sent().searchParams;
    expect(params.get('p')).toBe('view/turnout');
    expect(params.get('t')).toBe('view/turnout');
    expect(params.get('e')).toBe('true');
  });

  it('gives every count its own URL, so no cache answers it', () => {
    const {tracker, sent} = counter();
    tracker.event('share');
    tracker.event('share');
    expect(sent(0).href).not.toBe(sent(1).href);
  });

  it('sends nothing when not enabled', () => {
    const {tracker, send} = counter({enabled: false});
    tracker.pageview();
    tracker.event('share');
    expect(tracker.enabled).toBe(false);
    expect(send).not.toHaveBeenCalled();
  });

  it.each(['', 'Voterflow', 'evil.example/x?', '-voterflow', 'voterflow-'])(
    'sends nothing with the site code %j, which is no goatcounter.com subdomain',
    (code) => {
      const {tracker, send} = counter({code});
      tracker.pageview();
      expect(tracker.enabled).toBe(false);
      expect(send).not.toHaveBeenCalled();
    }
  );

  it('takes a site code with digits and hyphens', () => {
    expect(counter({code: 'voter-flow-2'}).tracker.enabled).toBe(true);
  });
});

describe('the site counter', () => {
  it('counts nothing outside a production build, such as in the tests', () => {
    expect(analytics.enabled).toBe(false);
  });
});

describe('asksNotToTrack', () => {
  it('honours Do Not Track and Global Privacy Control', () => {
    expect(asksNotToTrack({doNotTrack: '1'})).toBe(true);
    expect(asksNotToTrack({globalPrivacyControl: true})).toBe(true);
    expect(asksNotToTrack({doNotTrack: '0', globalPrivacyControl: false})).toBe(false);
    expect(asksNotToTrack({doNotTrack: null})).toBe(false);
  });
});

describe('isLocalHost', () => {
  it('knows this machine from the published site', () => {
    expect(isLocalHost('localhost')).toBe(true);
    expect(isLocalHost('127.0.0.1')).toBe(true);
    expect(isLocalHost('[::1]')).toBe(true);
    expect(isLocalHost('zoeium.github.io')).toBe(false);
  });
});

describe('externalReferrer', () => {
  const host = 'zoeium.github.io';

  it('keeps a page on another site', () => {
    expect(externalReferrer('https://www.google.com/', host)).toBe('https://www.google.com/');
  });

  it('leaves out the site itself, no referrer and a malformed one', () => {
    expect(externalReferrer('https://zoeium.github.io/Dutch-Voter-Movement-Visualization/?tab=turnout', host)).toBe('');
    expect(externalReferrer('', host)).toBe('');
    expect(externalReferrer('not a url', host)).toBe('');
  });
});
