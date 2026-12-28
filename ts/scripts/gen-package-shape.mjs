// Writes rust/src/package-shape.json from ts/src/package-shape.ts. Run `npm run build` first.
import { writeFile } from 'node:fs/promises';
import { PACKAGE_SHAPE } from '../dist/package-shape.js';

await writeFile(new URL('../../rust/src/package-shape.json', import.meta.url), JSON.stringify(PACKAGE_SHAPE) + '\n');
