// Baut die auslieferbare App in den Ordner dist/ (index.html enthält Programm, Stil und Bibliotheken)
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
const ziel = new URL('./dist/', import.meta.url).pathname; mkdirSync(ziel, { recursive: true });
const hier = new URL('./', import.meta.url).pathname;
const js = (await build({ entryPoints: [hier + 'src/app.js'], bundle: true, minify: true, format: 'esm', target: ['es2021', 'safari15'], write: false, legalComments: 'inline', charset: 'utf8' })).outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync(hier + 'src/stil.css', 'utf8');
const html = readFileSync(hier + 'src/index.html', 'utf8').replace('/*STIL*/', () => css).replace('/*APP*/', () => js);
writeFileSync(ziel + 'index.html', html);
writeFileSync(ziel + 'sw.js', readFileSync(hier + 'src/sw.js', 'utf8').replace('VERSION', createHash('sha256').update(html).digest('hex').slice(0, 12)));
for (const f of ['manifest.json', 'icon.svg', 'icon-192.png', 'icon-512.png']) copyFileSync(hier + 'src/' + f, ziel + f);
console.log('dist/index.html', Math.round(html.length / 1024) + ' KB');
