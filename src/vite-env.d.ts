/// <reference types="vite/client" />

/** Version from package.json, injected at build time (see vite.config.ts). */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** The GoatCounter site code; empty or missing counts nothing (see src/analytics.ts). */
  readonly VITE_GOATCOUNTER_CODE?: string;
}
