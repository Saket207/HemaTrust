/**
 * Puts the report reader into public/reader. It runs before every start and build.
 * Plain script files, loaded only when somebody chooses a report. Nothing comes from another website.
 *
 *   pdf.js      reads PDF files        (pdfjs-dist)
 *   ocr*.js     reads photos and scans (tesseract.js)
 *   english.js  the English letters for the photo reader
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { build } from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public/reader');
const lib = (path) => join(root, 'node_modules', path);
const version = (name) => createRequire(import.meta.url)(lib(`${name}/package.json`)).version;
const stamp = `2|${version('pdfjs-dist')}|${version('tesseract.js')}`;
const stampFile = join(out, 'version.txt');

if (existsSync(stampFile) && readFileSync(stampFile, 'utf8') === stamp) process.exit(0);
mkdirSync(out, { recursive: true });

await build({
  stdin: {
    contents: `
      import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.min.mjs';
      import * as worker from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs';
      globalThis.pdfjsWorker = worker;
      globalThis.HemaTrustPdf = pdfjs;`,
    resolveDir: root,
  },
  outfile: join(out, 'pdf.js'),
  bundle: true,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  define: { 'import.meta.url': '"about:blank"' },
  logLevel: 'error',
});
copyFileSync(lib('tesseract.js/dist/tesseract.min.js'), join(out, 'ocr.js'));
// tesseract.js 7.0.0 mixes up the name of a language and its data when the data is given directly.
const mixUp = '"string"==typeof t?t:t.data})).join("+")';
const workerCode = readFileSync(lib('tesseract.js/dist/worker.min.js'), 'utf8');
if (workerCode.split(mixUp).length !== 2) throw new Error('tesseract.js has changed. Check the fix in build-reader.mjs');
writeFileSync(join(out, 'ocr-worker.js'), workerCode.replace(mixUp, mixUp.replace('t.data', 't.code')));
copyFileSync(lib('tesseract.js-core/tesseract-core-simd-lstm.wasm.js'), join(out, 'ocr-core.js'));
const letters = gunzipSync(readFileSync(lib('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')));
writeFileSync(join(out, 'english.js'), `globalThis.HemaTrustLetters="${letters.toString('base64')}";`);
writeFileSync(stampFile, stamp);
console.log('Report reader is ready in public/reader');
