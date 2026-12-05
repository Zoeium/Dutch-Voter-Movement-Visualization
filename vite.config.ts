import { defineConfig } from 'vitest/config';
import type { Plugin, ViteDevServer } from 'vite';
import react from '@vitejs/plugin-react';
import { readdirSync, readFileSync } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, URL } from 'node:url';
import { buildData, FLAGS_DIR, gitInfo, type BuiltData } from './scripts/build-data.mjs';

const flagsDir = resolve(fileURLToPath(new URL(`./${FLAGS_DIR}`, import.meta.url)));

/**
 * The name of a file the dev server is asked for straight under `<base><folder>/`, such as
 * "manifest.json" for /data/manifest.json; undefined for anything else, so the app's own
 * source files (src/data/loader.ts) and deeper paths are left to Vite.
 */
function devFileName(server: ViteDevServer, url: string | undefined, folder: string): string | undefined {
  const path = (url ?? '').split('?')[0] ?? '';
  const prefix = `${server.config.base}${folder}/`;
  const name = path.startsWith(prefix) ? path.slice(prefix.length) : '';
  return name && !name.includes('/') ? name : undefined;
}

/** When each file under `dir` was last changed, by its path. */
async function fileTimes(dir: string): Promise<Map<string, number>> {
  const files = (await readdir(dir, {recursive: true, withFileTypes: true}))
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  const times = await Promise.all(files.map((file) => stat(file).then((info) => info.mtimeMs, () => -1)));
  return new Map(files.map((file, index) => [file, times[index] ?? -1]));
}

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')) as { version: string };

/**
 * The election data, compiled from resources/ (scripts/build-data.mjs): the dev server
 * serves it under data/ and reloads the page when a data file changes; a build writes it
 * to dist/data/, so the built site is complete. A broken data file, or a country without
 * a flag, fails the build.
 */
function electionData(): Plugin {
  const resources = resolve(fileURLToPath(new URL('./resources', import.meta.url)));
  // Reading every data file takes seconds (especially from a Windows drive under WSL), so
  // the dev server compiles once and then re-reads only the files that change.
  const parsed = new Map<string, object>();
  let compiled: BuiltData | null = null;
  const compile = () => (compiled ??= buildData(resources, {...gitInfo(resources), flagsDir, cache: parsed}));
  return {
    name: 'election-data',
    configureServer(server) {
      // WSL reports no changes to files on a Windows drive, so the data folder is checked
      // for changes in the background instead of watched; requests never wait for it.
      // Only a server that serves pages needs it (Vitest starts Vite without one).
      const {httpServer} = server;
      let stopped = httpServer === null;
      httpServer?.on('close', () => {
        stopped = true;
      });
      const poll = async (previous: Map<string, number> | null) => {
        if (stopped) return;
        const started = Date.now();
        const current = await fileTimes(resources).catch(() => previous);
        if (current) {
          // New or changed since the last check; on the first check, changed while checking,
          // as the data may have been compiled before that change was seen.
          const changed = [...current]
            .filter(([path, time]) => (previous ? previous.get(path) !== time : time >= started - 1000))
            .map(([path]) => path);
          const removed = previous !== null && [...previous.keys()].some((path) => !current.has(path));
          for (const path of changed) parsed.delete(path);
          if (changed.length > 0 || removed) {
            compiled = null;
            server.ws.send({type: 'full-reload'});
          }
        }
        // unref: the next check never keeps Node running on its own.
        setTimeout(() => void poll(current), 1000).unref();
      };
      void poll(null);
      server.middlewares.use((request, response, next) => {
        const name = devFileName(server, request.url, 'data');
        if (!name) {
          next();
          return;
        }
        try {
          // Compiled again after a data file changes, so an edit shows on the next reload.
          const files: Partial<Record<string, string>> = compile().files;
          const body = files[name];
          response.statusCode = body === undefined ? 404 : 200;
          response.setHeader('Content-Type', 'application/json');
          response.setHeader('Cache-Control', 'no-cache');
          response.end(body ?? '');
        } catch (error) {
          response.statusCode = 500;
          response.end(error instanceof Error ? error.message : String(error));
        }
      });
    },
    generateBundle() {
      for (const [name, source] of Object.entries(compile().files)) {
        this.emitFile({type: 'asset', fileName: `data/${name}`, source});
      }
    },
  };
}

/**
 * Every flag of flag-icons, served under flags/<code>.svg (the dev server) and written to
 * dist/flags/ (a build), so the data can name any country without a new version of the
 * app. A visitor downloads only the flags the country list shows.
 */
function flags(): Plugin {
  return {
    name: 'flags',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const code = /^([a-z0-9-]+)\.svg$/.exec(devFileName(server, request.url, 'flags') ?? '')?.[1];
        if (!code) {
          next();
          return;
        }
        try {
          const svg = readFileSync(resolve(flagsDir, `${code}.svg`));
          response.setHeader('Content-Type', 'image/svg+xml');
          response.end(svg);
        } catch {
          response.statusCode = 404;
          response.end();
        }
      });
    },
    generateBundle() {
      for (const file of readdirSync(flagsDir).filter((name) => name.endsWith('.svg'))) {
        this.emitFile({type: 'asset', fileName: `flags/${file}`, source: readFileSync(resolve(flagsDir, file))});
      }
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  // Relative asset URLs, so the build works from any folder - including the
  // /<repository>/ subfolder GitHub Pages serves it from.
  base: './',
  plugins: [react(), electionData(), flags()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  optimizeDeps: {
    exclude: ['lucide-react'],
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // React rarely changes, so browsers keep it cached across new versions of the app.
            {name: 'react', test: /node_modules[\\/](react|react-dom|scheduler)[\\/]/},
          ],
        },
      },
    },
  },
  test: {
    coverage: {
      provider: 'v8',
      // Every source file counts, also those no test imports, so untested code shows up.
      include: ['src/**/*.{ts,tsx}'],
      // main.tsx only mounts the app; types.ts and the .d.ts files hold types, no code.
      exclude: ['src/main.tsx', 'src/types.ts', 'src/**/*.d.ts'],
      reporter: ['text-summary', 'text', 'html', 'lcov', 'json-summary'],
      reportsDirectory: 'coverage',
      // A run fails when any file drops below these: every file stays green (80% or more
      // in the report). Pure logic modules are held to more, except on branches, where
      // they handle malformed data files that the data tests keep out.
      thresholds: {
        perFile: true,
        statements: 80,
        branches: 80,
        functions: 80,
        lines: 80,
        'src/data/**/*.ts': {statements: 90, branches: 80, functions: 95, lines: 90},
        'src/components/*.ts': {statements: 90, branches: 80, functions: 95, lines: 90},
      },
    },
    projects: [
      // Code: behaviour of the loader, comparison and formatting logic on small fixtures.
      { extends: true, test: { name: 'unit', include: ['tests/unit/**/*.test.ts'], environment: 'node', setupFiles: ['tests/preload.ts'] } },
      // Data: consistency of every country's resource files, read through the real loader.
      { extends: true, test: { name: 'data', include: ['tests/data/**/*.test.ts'], environment: 'node', setupFiles: ['tests/preload.ts'] } },
      // Components: the views rendered in a simulated browser and used like a visitor would.
      {
        extends: true,
        test: {
          name: 'components',
          include: ['tests/components/**/*.test.tsx'],
          environment: 'jsdom',
          setupFiles: ['tests/preload.ts', 'tests/components/setup.ts'],
        },
      },
    ],
  },
});
