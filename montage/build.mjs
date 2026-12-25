// Baut die auslieferbaren Seiten in den Ordner dist/: index.html (Monteur-App) und buero.html (Freigabe), je mit allem darin
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const hier = new URL('./', import.meta.url).pathname, ziel = hier + 'dist/'; mkdirSync(ziel, { recursive: true });
const css = readFileSync(hier + 'src/stil.css', 'utf8');
const baue = async (js, html) => {
  const code = (await build({ entryPoints: [hier + 'src/' + js], bundle: true, minify: true, format: 'esm', target: ['es2021', 'safari15'], write: false, legalComments: 'inline', charset: 'utf8' })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  const t = readFileSync(hier + 'src/' + html, 'utf8').replace('/*STIL*/', () => css).replace('/*APP*/', () => code); writeFileSync(ziel + html, t); console.log('dist/' + html, Math.round(t.length / 1024) + ' KB'); return t;
};
const app = await baue('app.js', 'index.html'); await baue('buero.js', 'buero.html');
writeFileSync(ziel + 'sw.js', readFileSync(hier + 'src/sw.js', 'utf8').replace('VERSION', createHash('sha256').update(app).digest('hex').slice(0, 12)));
for (const f of ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png']) copyFileSync(hier + 'src/' + f, ziel + f);
