import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const root = import.meta.dirname;

// STATIC_SITE=1 builds for GitHub Pages: no server, served from /team-elev8-website/.
const STATIC = process.env.STATIC_SITE === '1';
const BASE = STATIC ? '/team-elev8-website/' : '/';
const PAGES = ['index', 'about', 'seasons', 'outreach', 'support', 'contact', 'live', 'privacy', 'terms', '404'];

// Swaps <!-- @header --> and <!-- @footer --> for the shared partials, and
// marks the current page's nav link, so every page shares one header and footer.
// Pages serves the site from a sub-folder, so root-relative links in the pages need the prefix.
function prefixLinks() {
  return {
    name: 'elev8-prefix-links',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/(href|src|action)="\/(?!\/|team-elev8-website\/)/g, `$1="${BASE}`),
    },
  };
}

function partials() {
  const read = (name) => readFileSync(resolve(root, 'partials', `${name}.html`), 'utf8');
  return {
    name: 'elev8-partials',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const page = basename(ctx.filename, '.html');
        const header = read('header').replace(`data-nav="${page}"`, `data-nav="${page}" aria-current="page"`);
        let out = html.replace('<!-- @header -->', header).replace('<!-- @footer -->', read('footer'));
        // On the static host the webinar room has no server, so it gets a notice page instead.
        if (STATIC) out = out.replace('/src/live.js', '/src/live-static.js');
        return out;
      },
    },
    handleHotUpdate({ file, server }) {
      if (file.includes('/partials/')) server.ws.send({ type: 'full-reload' });
    },
  };
}

export default defineConfig({
  base: BASE,
  define: { 'import.meta.env.VITE_STATIC': JSON.stringify(STATIC) },
  plugins: [partials(), ...(STATIC ? [prefixLinks()] : [])],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8787',
      '/ws': { target: 'ws://localhost:8787', ws: true },
    },
  },
  build: {
    target: 'es2022',
    rollupOptions: {
      input: Object.fromEntries(PAGES.map((p) => [p, resolve(root, `${p}.html`)])),
    },
  },
});
