import { defineConfig } from 'astro/config';
import tailwindcss from '@tailwindcss/vite';
import sitemap from '@astrojs/sitemap';
import { readFileSync } from 'node:fs';
import { appendFile, glob } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { parseEnv } from 'node:util';

// The R2 host champion photos are served from, so <Picture> in
// ChampionCard.astro can resize them. Cloudflare sets the variable in the
// build environment; locally it comes from .env.
function r2Host() {
  let base = process.env.PUBLIC_R2_BASE_URL;
  if (!base) {
    try {
      base = parseEnv(readFileSync('.env', 'utf8')).PUBLIC_R2_BASE_URL;
    } catch {
      // no .env
    }
  }
  try {
    return [new URL(base.trim()).hostname];
  } catch {
    return [];
  }
}

const buildTime = new Date();

export default defineConfig({
  site: 'https://mattsvolleyball.com',
  output: 'static',
  redirects: {
    '/home/': '/',
  },
  integrations: [
    {
      name: 'build-timestamp',
      hooks: {
        'astro:build:done': async ({ dir }) => {
          const cwd = fileURLToPath(dir);
          const comment = `\n<!-- Built: ${buildTime.toISOString()} -->\n`;
          for await (const page of glob('**/*.html', { cwd })) {
            await appendFile(join(cwd, page), comment);
          }
        },
      },
    },
    sitemap({
      filter: (page) => {
        const excludes = ['/leagues/schedule', '/leagues/teams', '/leagues/team/', '/leagues/standings', '/leagues/scores', '/leagues/playoffs', '/image-gallery', '/home', '/register', '/404', '/offline', '/vote'];
        return !page.includes('_') && !excludes.some((p) => page.includes(p));
      },
      serialize: (item) => {
        item.lastmod = new Date();
        return item;
      },
    }),
  ],
  build: {
    assets: '_assets',
  },
  image: {
    domains: r2Host(),
  },
  // Keep spaces between inline elements. Astro 7's default ('jsx') strips
  // them, which runs words together around links and bold text.
  compressHTML: true,
  // Start loading a page before it's opened: on hover/focus by default, and
  // as soon as the mobile menu shows its links (see Header.astro). Astro skips
  // this on data-saver and very slow connections.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  vite: {
    plugins: [tailwindcss()],
    // Pins the date-driven season switches in src/lib/seasonConfig.ts to the
    // build, in the server render and the browser bundle alike.
    define: {
      __BUILD_TIME__: JSON.stringify(buildTime.getTime()),
    },
    // Keep the existing JavaScript targets. Tailwind 4 CSS requires modern browsers.
    build: {
      target: ['edge88', 'firefox78', 'chrome87', 'safari14'],
    },
  },
});
