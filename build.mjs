// Bundles core.js into template.html to produce index.html (and KenshiBiomeEditor.html)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const dir = path.dirname(fileURLToPath(import.meta.url));
const core = fs.readFileSync(path.join(dir, 'core.js'), 'utf8');
const tpl = fs.readFileSync(path.join(dir, 'template.html'), 'utf8');

const marker = '/* __CORE_JS__ */';
if (!tpl.includes(marker)) throw new Error('Missing core marker in template.html');

const out = tpl.replace(marker, () => core);
const indexPath = path.join(dir, 'index.html');
const standalonePath = path.join(dir, 'KenshiBiomeEditor.html');
fs.writeFileSync(indexPath, out, 'utf8');
fs.writeFileSync(standalonePath, out, 'utf8');
console.log(`Built index.html and KenshiBiomeEditor.html (${(out.length / 1024).toFixed(1)} KB)`);
