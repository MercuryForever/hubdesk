import { createHash } from 'node:crypto';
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

const inlineScriptHashes = [];
html = html.replace(
  /<script type="module"[^>]*src="(\.\/assets\/[^"]+\.js)"[^>]*><\/script>/g,
  (_, src) => {
    const code = readAsset(src).replace(/<\/script/gi, '<\\/script');
    // 主脚本内联后 CSP script-src 'self' 会拦截，必须把其 hash 注入 CSP meta
    inlineScriptHashes.push(
      `'sha256-${createHash('sha256').update(code, 'utf8').digest('base64')}'`,
    );
    return `<script type="module">${code}</script>`;
  },
);

if (inlineScriptHashes.length > 0) {
  html = html.replace(
    /(<meta http-equiv="Content-Security-Policy" content="[^"]*script-src)([^;"]*)/,
    `$1$2 ${inlineScriptHashes.join(' ')}`,
  );
}

writeFileSync(htmlPath, html);

const assetsDir = join(dist, 'assets');
if (existsSync(assetsDir)) rmSync(assetsDir, { recursive: true, force: true });

console.log(`Inlined assets into dist/index.html (${(html.length / 1024).toFixed(1)} kB)`);
