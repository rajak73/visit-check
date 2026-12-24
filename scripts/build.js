// Puts the page, its style, its code and a made-up example into one file that opens without a server.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { EXAMPLE } from './example.js';
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const plain = (code) => code.replace(/^import .*;$/gm, '').replace(/^export /gm, '');
const script = `(() => {\n'use strict';\nconst EXAMPLE = ${JSON.stringify(EXAMPLE)};\n${['src/visits.js', 'src/x12.js', 'src/files.js', 'web/app.js'].map((f) => plain(read(f))).join('\n')}\n})();`;
if (/<\/script/i.test(script)) throw new Error('The code would close its own script tag.');
const page = read('web/index.html').replace('/*STYLE*/', () => read('web/style.css')).replace('/*SCRIPT*/', () => script);
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/visit-check.html', import.meta.url), page);
console.log(`dist/visit-check.html, ${Math.round(page.length / 1024)} KB`);
