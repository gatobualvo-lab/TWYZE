// Runs after `vite build`. Serves the freshly built dist/ locally, visits each public
// marketing/legal/help route with headless Chromium, and writes the fully-rendered HTML
// to dist/<route>/index.html. Netlify's redirect (`force = false` in .netlify/netlify.toml)
// already prefers a matching static file over the SPA catch-all, so these snapshots are
// served directly to crawlers that don't execute JavaScript — real users still get the
// live interactive app, since main.tsx calls createRoot(...).render(), which simply
// re-renders from scratch over the snapshot (no hydration mismatch to worry about).
//
// This must run AFTER vite build (not as a separate pre-pass) so the snapshot's
// script/link tags reference the asset files that actually exist in this same dist/ —
// their hashed filenames change on every build.
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { createReadStream, existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const distDir = join(__dirname, '..', 'dist');

const ROUTES = [
  '/landing',
  '/help',
  '/terms',
  '/privacy',
  '/refund',
  '/pricing',
  '/pos-system-kenya',
  '/inventory-management-kenya',
];

const MIME = {
  '.html': 'text/html', '.js': 'application/javascript', '.mjs': 'application/javascript',
  '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.woff2': 'font/woff2',
  '.woff': 'font/woff', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json',
  '.txt': 'text/plain', '.xml': 'application/xml',
};

function resolveFile(urlPath) {
  let filePath = join(distDir, urlPath);
  if (existsSync(filePath) && statSync(filePath).isDirectory()) {
    filePath = join(filePath, 'index.html');
  }
  if (!existsSync(filePath)) {
    filePath = join(distDir, 'index.html'); // SPA fallback, mirrors the Netlify redirect
  }
  return filePath;
}

function serveDist(port) {
  return new Promise(resolve => {
    const server = createServer((req, res) => {
      const urlPath = decodeURIComponent(req.url.split('?')[0]);
      const filePath = resolveFile(urlPath);
      res.writeHead(200, { 'Content-Type': MIME[extname(filePath)] || 'application/octet-stream' });
      createReadStream(filePath).pipe(res);
    });
    server.listen(port, () => resolve(server));
  });
}

async function main() {
  if (!existsSync(join(distDir, 'index.html'))) {
    console.error('prerender: dist/index.html not found — run `vite build` first.');
    process.exit(1);
  }

  const port = 4173 + Math.floor(Math.random() * 1000);
  const server = await serveDist(port);
  const baseUrl = `http://localhost:${port}`;

  const browser = await chromium.launch();
  try {
    for (const route of ROUTES) {
      const page = await browser.newPage();
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'load', timeout: 20000 });
      // Best-effort: give React (and any post-mount effects, e.g. the FAQ JSON-LD on
      // /landing) a moment to finish rendering. Not fatal if the page never fully quiesces.
      await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(300);

      const html = await page.content();
      const outDir = join(distDir, route.replace(/^\//, ''));
      mkdirSync(outDir, { recursive: true });
      writeFileSync(join(outDir, 'index.html'), html);
      console.log(`prerendered ${route} -> dist${route}/index.html (${html.length} bytes)`);
      await page.close();
    }
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch(err => {
  console.error('prerender failed:', err);
  process.exit(1);
});
