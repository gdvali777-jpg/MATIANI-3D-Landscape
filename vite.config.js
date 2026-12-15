import { defineConfig } from 'vite';
import { AR_ENABLED, STRINGS } from './src/i18n.js';

// Pre-render the Georgian UI strings into index.html so text paints before JS runs.
const prefillI18n = () => ({
  name: 'prefill-i18n',
  transformIndexHtml(html) {
    const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const withFlag = html.replaceAll('__AR_ENABLED__', AR_ENABLED ? 'true' : 'false');
    return withFlag.replace(/data-i18n="([\w]+)"([^>]*)><\/(\w+)>/g, (m, k, rest, tag) => `data-i18n="${k}"${rest}>${esc(STRINGS.ka[k] ?? '')}</${tag}>`);
  },
});

// GitHub Pages has no redirect rules. /ar/ is not a built page, so answer 404 in dev too.
const arabicPathGone = () => ({
  name: 'arabic-path-gone',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      if (AR_ENABLED) { next(); return; }
      const path = (req.url || '').split('?')[0];
      if (path === '/ar' || path.startsWith('/ar/')) {
        res.statusCode = 404;
        res.setHeader('content-type', 'text/plain; charset=utf-8');
        res.end('Not found');
        return;
      }
      next();
    });
  },
});

// Inline the (small) stylesheet into index.html to remove a render-blocking request.
const inlineCss = () => ({
  name: 'inline-css',
  enforce: 'post',
  generateBundle(_, bundle) {
    const html = Object.values(bundle).find((f) => f.fileName === 'index.html');
    if (!html) return;
    for (const [name, f] of Object.entries(bundle)) {
      if (!name.endsWith('.css')) continue;
      const tag = new RegExp(`<link rel="stylesheet"[^>]*href="[^"]*${name.split('/').pop()}"[^>]*>`);
      const css = String(f.source).replaceAll('../fonts/', './fonts/');
      html.source = String(html.source).replace(tag, `<style>${css}</style>`);
      delete bundle[name];
    }
  },
});

// Custom domain matiani.biograpi.ge, served from the site root.
// Vite prefixes public URLs and `import.meta.env.BASE_URL` with this.
const PAGES_BASE = '/';

export default defineConfig({
  base: PAGES_BASE,
  plugins: [prefillI18n(), arabicPathGone(), inlineCss()],
  build: { target: 'es2020', assetsInlineLimit: 0, chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: { three: ['three'] } } } },
});
