import { cpSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const dist = join(here, 'dist');

mkdirSync(dist, { recursive: true });
for (const file of ['index.html', 'style.css', 'app.js']) {
  cpSync(join(root, file), join(dist, file));
}
console.log('[soundtrack] frontend synced to desktop/dist');
