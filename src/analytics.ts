/**
 * Visitor counts with GoatCounter (https://www.goatcounter.com). It sets no cookies, stores
 * nothing in the browser and keeps no personal data, so the site needs no consent banner.
 *
 * Only the published site counts: a production build with `VITE_GOATCOUNTER_CODE` set (see
 * `.env.production`). The dev server, `vite preview` on this machine and the tests send nothing,
 * and neither do browsers that ask not to be tracked (Do Not Track or Global Privacy Control).
 *
 * A page load counts once, by its path without the `?…` part: the app rewrites that part on every
 * change of a setting. What a visitor then looks at counts as events (see App.tsx).
 */

/** The page a visit is counted for. */
export interface PageInfo {
  /** The path, without the query or hash. */
  path: string;
  title: string;
  /** The page the visitor came from; empty when they came from this site or nowhere. */
  referrer: string;
  /** Width, height and pixel ratio of the screen, as GoatCounter reads them: "1920,1080,2". */
  screen: string;
}

export interface AnalyticsOptions {
  /** The GoatCounter site code: "voterflow" counts at voterflow.goatcounter.com. */
  code: string;
  /** Whether this page may count at all. */
  enabled: boolean;
  /** Sends one count to GoatCounter. */
  send: (url: string) => void;
  page: () => PageInfo;
}

export interface Analytics {
  /** Whether visits are counted, so the page can say so. */
  readonly enabled: boolean;
  /** Counts the visit; call once per page load. */
  pageview(): void;
  /** Counts an event, such as "view/turnout". */
  event(name: string): void;
}

// A site code is a subdomain of goatcounter.com, so nothing else may reach the URL.
const SITE_CODE = /^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/;

/** A random value that keeps browsers and proxies from answering a count from their cache. */
function cacheBuster(): string {
  return Math.random().toString(36).slice(2);
}

/** Counts visits and events of one site in GoatCounter; does nothing when not enabled. */
export function createAnalytics({code, enabled, send, page}: AnalyticsOptions): Analytics {
  const active = enabled && SITE_CODE.test(code);
  const count = (params: Record<string, string>) => {
    if (!active) return;
    const query = new URLSearchParams({...params, rnd: cacheBuster()});
    send(`https://${code}.goatcounter.com/count?${query.toString()}`);
  };
  return {
    enabled: active,
    pageview() {
      const {path, title, referrer, screen} = page();
      count({p: path, t: title, s: screen, ...(referrer ? {r: referrer} : {})});
    },
    event(name) {
      count({p: name, t: name, e: 'true'});
    },
  };
}

/** Whether the browser asks sites not to track it. */
export function asksNotToTrack(nav: {doNotTrack?: string | null; globalPrivacyControl?: boolean}): boolean {
  return nav.doNotTrack === '1' || nav.globalPrivacyControl === true;
}

/** Whether the page is served from this machine, such as by `vite preview`. */
export function isLocalHost(hostname: string): boolean {
  return hostname === 'localhost' || hostname === '[::1]' || hostname.startsWith('127.');
}

/** The referring page, unless it is on this site: moving around the site is no referral. */
export function externalReferrer(referrer: string, host: string): string {
  if (!referrer) return '';
  try {
    return new URL(referrer).host === host ? '' : referrer;
  } catch {
    return '';
  }
}

function browserPage(): PageInfo {
  return {
    path: window.location.pathname,
    title: document.title,
    referrer: externalReferrer(document.referrer, window.location.host),
    screen: `${window.screen.width},${window.screen.height},${window.devicePixelRatio}`,
  };
}

/** A count is an image request, as GoatCounter's own script makes it: it needs no CORS. */
function sendPixel(url: string): void {
  const image = new Image();
  image.src = url;
}

/** The site's counter: only counts on the published site (see the top of this file). */
export const analytics: Analytics = createAnalytics({
  code: import.meta.env.VITE_GOATCOUNTER_CODE ?? '',
  enabled:
    import.meta.env.PROD &&
    typeof window !== 'undefined' &&
    !isLocalHost(window.location.hostname) &&
    !asksNotToTrack(navigator),
  send: sendPixel,
  page: browserPage,
});
