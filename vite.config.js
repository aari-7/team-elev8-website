import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';

const root = import.meta.dirname;
const PAGES = ['index', 'about', 'seasons', 'outreach', 'support', 'contact', 'live', 'privacy', 'terms', '404'];

// Swaps <!-- @header --> and <!-- @footer --> for the shared partials, and
// marks the current page's nav link, so every page shares one header and footer.
function partials() {
  const read = (name) => readFileSync(resolve(root, 'partials', `${name}.html`), 'utf8');
  return {
    name: 'elev8-partials',
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        const page = basename(ctx.filename, '.html');
        const header = read('header').replace(`data-nav="${page}"`, `data-nav="${page}" aria-current="page"`);
        return html.replace('<!-- @header -->', header).replace('<!-- @footer -->', read('footer'));
      },
    },
    handleHotUpdate({ file, server }) {
      if (file.includes('/partials/')) server.ws.send({ type: 'full-reload' });
    },
  };
}

export default defineConfig({
  plugins: [partials()],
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
