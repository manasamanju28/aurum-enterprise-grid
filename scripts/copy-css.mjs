import { readdirSync, copyFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
const src = join(process.cwd(), 'src');
mkdirSync(join(process.cwd(), 'dist'), { recursive: true });
for (const f of readdirSync(src)) if (f.endsWith('.css')) copyFileSync(join(src, f), join(process.cwd(), 'dist', f));
