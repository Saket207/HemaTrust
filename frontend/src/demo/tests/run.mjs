/**
 * Checks the browser demo against the Python engine.
 *
 *   node frontend/src/demo/tests/run.mjs            (uses "python" from the path)
 *   PYTHON=/path/to/python node frontend/src/demo/tests/run.mjs
 *
 * 1. parity.ts: 220 made-up cases, same answers as Python
 * 2. walk.ts:   every api.ts function works with no server and no network
 * 3. reading.ts: finds the details in reports from different labs
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../../../package.json'));
const { build } = await import(pathToFileURL(require.resolve('esbuild')).href);
const work = mkdtempSync(join(tmpdir(), 'hematrust-demo-'));
let failed = false;
try {
  const cases = join(work, 'cases.json');
  execFileSync(process.env.PYTHON || 'python', ['-W', 'ignore', join(here, 'make_parity_cases.py'), cases], {
    stdio: 'inherit',
    env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' },
  });
  for (const name of ['parity', 'walk', 'reading']) {
    const outfile = join(work, `${name}.mjs`);
    await build({
      entryPoints: [join(here, `${name}.ts`)],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node20',
      define: { 'import.meta.env.VITE_DEMO': '"1"' },
      banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
      logLevel: 'warning',
    });
    try {
      execFileSync(process.execPath, [outfile, cases], { stdio: 'inherit' });
    } catch {
      failed = true;
    }
  }
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
