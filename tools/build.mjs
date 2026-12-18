// Bundles src/ into one self-contained index.html at the repo root, which is what GitHub Pages serves.
import { build } from 'esbuild';
import fs from 'node:fs';

const result = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: true,
  write: false,
  format: 'iife',
  target: 'es2021',
  legalComments: 'none',
});
const js = result.outputFiles[0].text.replace(/<\/script/g, '<\\/script');
const font = fs
  .readFileSync('node_modules/@fontsource/share-tech-mono/files/share-tech-mono-latin-400-normal.woff2')
  .toString('base64');
const page = fs
  .readFileSync('src/page.html', 'utf8')
  .replace('__FONT__', () => font)
  .replace('__JS__', () => js);

fs.writeFileSync('index.html', page);
console.log(`index.html  ${Math.round(page.length / 1024)} KB`);
