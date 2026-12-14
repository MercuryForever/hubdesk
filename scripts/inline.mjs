import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const dist = join(process.cwd(), 'dist');
const htmlPath = join(dist, 'index.html');
let html = readFileSync(htmlPath, 'utf8');

const readAsset = (rel) => readFileSync(join(dist, rel.replace(/^\.\//, '')), 'utf8');

html = html.replace(
  /<link rel="stylesheet"[^>]*href="(\.\/assets\/[^"]+\.css)"[^>]*>/g,
  (_, href) => `<style>${readAsset(href).replace(/<\/style/gi, '<\\/style')}</style>`,
);

html = html.replace(
  /<script type="module"[^>]*src="(\.\/assets\/[^"]+\.js)"[^>]*><\/script>/g,
  (_, src) => `<script type="module">${readAsset(src).replace(/<\/script/gi, '<\\/script')}</script>`,
);

writeFileSync(htmlPath, html);

const assetsDir = join(dist, 'assets');
if (existsSync(assetsDir)) rmSync(assetsDir, { recursive: true, force: true });

console.log(`Inlined assets into dist/index.html (${(html.length / 1024).toFixed(1)} kB)`);
