// Writes rust/src/package-shape.json and builtins.json from ts/src/package-shape.ts and builtins.ts. Run `npm run build` first.
import { writeFile } from 'node:fs/promises';
import { BUILTINS } from '../dist/builtins.js';
import { PACKAGE_SHAPE } from '../dist/package-shape.js';

await writeFile(new URL('../../rust/src/package-shape.json', import.meta.url), JSON.stringify(PACKAGE_SHAPE) + '\n');
await writeFile(new URL('../../rust/src/builtins.json', import.meta.url), JSON.stringify(BUILTINS, null, 1) + '\n');
