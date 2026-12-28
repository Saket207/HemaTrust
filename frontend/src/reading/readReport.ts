/**
 * Reads a report file (PDF or photo) on this device. The file is never sent anywhere.
 * The reading tools are big, so they are loaded only when somebody chooses a file.
 */
import { parseReport, type ReportDetails } from './parseReport';

export interface ReadReport extends ReportDetails {
  /** Picture of the first page, to compare with */
  picture: string;
  /** "text": exact text from the PDF. "photo": letters recognised in a picture, so mistakes are possible. */
  how: 'text' | 'photo';
}

const MAX_PAGES = 3;
const CANNOT_READ = 'This browser cannot read the report by itself. You can type the details.';
const toolUrl = (name: string) => new URL(`${import.meta.env.BASE_URL}reader/${name}`, document.baseURI).href;

const loading = new Map<string, Promise<void>>();
function loadTool(name: string): Promise<void> {
  let job = loading.get(name);
  if (!job) {
    job = new Promise<void>((done, fail) => {
      const tag = document.createElement('script');
      tag.src = toolUrl(name);
      tag.onload = () => done();
      tag.onerror = () => { loading.delete(name); tag.remove(); fail(new Error('The report reader could not be loaded. You can type the details.')); };
      document.head.append(tag);
    });
    loading.set(name, job);
  }
  return job;
}

const newCanvas = (width: number, height: number) => {
  const c = document.createElement('canvas');
  c.width = Math.round(width);
  c.height = Math.round(height);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  return { c, g };
};

/** Words of one page, put back into lines from top to bottom and left to right. */
function toLines(items: { str: string; transform: number[]; height: number }[]): string[] {
  const rows: { y: number; h: number; words: { x: number; s: string }[] }[] = [];
  for (const it of items) {
    if (!it.str?.trim()) continue;
    const [x, y] = [it.transform[4], it.transform[5]];
    const row = rows.find((r) => Math.abs(r.y - y) < Math.max(3, r.h * 0.5));
    if (row) row.words.push({ x, s: it.str });
    else rows.push({ y, h: it.height || 8, words: [{ x, s: it.str }] });
  }
  return rows.sort((a, b) => b.y - a.y).map((r) => r.words.sort((a, b) => a.x - b.x).map((w) => w.s).join(' '));
}

async function openPdf(file: File) {
  await loadTool('pdf.js');
  const pdfjs = (globalThis as any).HemaTrustPdf;
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  try {
    const doc = await task.promise;
    const pages: HTMLCanvasElement[] = [];
    const lines: string[] = [];
    for (let i = 1; i <= Math.min(MAX_PAGES, doc.numPages); i++) {
      const page = await doc.getPage(i);
      lines.push(...toLines((await page.getTextContent()).items));
      const one = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(3, 1800 / one.width) });
      const { c, g } = newCanvas(viewport.width, viewport.height);
      await page.render({ canvas: c, canvasContext: g, viewport }).promise;
      pages.push(c);
    }
    return { pages, lines };
  } catch (err) {
    if ((err as Error)?.name === 'PasswordException') throw new Error('This PDF is locked with a password. Open it, then take a photo or a screenshot of it.');
    throw new Error('This PDF could not be opened. Try a photo of the report.');
  } finally {
    task.destroy?.();
  }
}

async function openPicture(file: File): Promise<HTMLCanvasElement> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // Small pictures are made bigger, very big ones smaller: the reader works best at this size.
    const scale = Math.min(3, Math.max(0.2, 1800 / img.naturalWidth));
    const { c, g } = newCanvas(img.naturalWidth * scale, img.naturalHeight * scale);
    g.imageSmoothingQuality = 'high';
    g.drawImage(img, 0, 0, c.width, c.height);
    return c;
  } catch {
    throw new Error('This picture could not be opened. Use a JPG, PNG, WebP or PDF file.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Grey, with the full range from black to white: helps with dark photos and pale stamps behind the text. */
function sharpen(source: HTMLCanvasElement): HTMLCanvasElement {
  const { c, g } = newCanvas(source.width, source.height);
  g.drawImage(source, 0, 0);
  const data = g.getImageData(0, 0, c.width, c.height);
  const px = data.data;
  const count = new Uint32Array(256);
  for (let i = 0; i < px.length; i += 4) {
    const grey = Math.round(0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]);
    px[i] = grey;
    count[grey]++;
  }
  const at = (share: number) => {
    let sum = 0;
    for (let v = 0; v < 256; v++) if ((sum += count[v]) >= share * (px.length / 4)) return v;
    return 255;
  };
  const dark = at(0.01);
  const light = Math.max(dark + 40, at(0.6) * 0.92);
  for (let i = 0; i < px.length; i += 4) {
    const v = Math.max(0, Math.min(255, ((px[i] - dark) / (light - dark)) * 255));
    px[i] = px[i + 1] = px[i + 2] = v;
  }
  g.putImageData(data, 0, 0);
  return c;
}

let progress: (share: number) => void = () => {};
let ready: Promise<any> | null = null;

/** Starts the photo reader once and keeps it, so the next file is faster. */
function startOcr(): Promise<any> {
  ready ??= (async () => {
    await Promise.all([loadTool('ocr.js'), loadTool('english.js')]);
    const { createWorker } = (globalThis as any).Tesseract;
    const letters = Uint8Array.from(atob((globalThis as any).HemaTrustLetters), (ch) => ch.charCodeAt(0));
    // When the start fails, the library only tells errorHandler. Without it we would wait forever.
    const worker = await new Promise<any>((done, fail) => {
      createWorker([{ code: 'eng', data: letters }], 1, {
        workerPath: toolUrl('ocr-worker.js'),
        corePath: toolUrl('ocr-core.js'),
        cacheMethod: 'none',
        errorHandler: () => fail(new Error(CANNOT_READ)),
        logger: (m: { status: string; progress: number }) => {
          if (m.status === 'recognizing text') progress(m.progress);
        },
      }).then(done, () => fail(new Error(CANNOT_READ)));
    });
    // 6: one block of text, read line by line. That keeps a test and its result together.
    await worker.setParameters({ tessedit_pageseg_mode: '6', preserve_interword_spaces: '1' });
    return worker;
  })();
  ready.catch(() => { ready = null; });
  return ready;
}

/** Called when the form opens: the tools load while the person looks for the file. */
export function warmUp() {
  loadTool('pdf.js').catch(() => {});
  startOcr().catch(() => {});
}

/** Called when the form closes: gives the memory back. */
export function coolDown() {
  const old = ready;
  ready = null;
  old?.then((worker) => worker.terminate()).catch(() => {});
}

async function recognise(pages: HTMLCanvasElement[], onProgress: (share: number) => void): Promise<string[]> {
  const worker = await startOcr();
  const lines: string[] = [];
  for (let i = 0; i < pages.length; i++) {
    progress = (share) => onProgress((i + share) / pages.length);
    lines.push(...(await worker.recognize(sharpen(pages[i]))).data.text.split('\n'));
    // Most reports are one page: stop as soon as all seven values are there.
    if (Object.keys(parseReport(lines).values).length === 7) break;
  }
  return lines;
}

/** Never lets the person wait without an end. */
function within<T>(seconds: number, job: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_, fail) => {
    timer = setTimeout(() => { coolDown(); fail(new Error('Reading took too long. Try a clearer photo, or type the details.')); }, seconds * 1000);
  });
  return Promise.race([job, late]).finally(() => clearTimeout(timer));
}

export function readReport(file: File, onProgress: (share: number) => void = () => {}): Promise<ReadReport> {
  return within(60, read(file, onProgress));
}

async function read(file: File, onProgress: (share: number) => void): Promise<ReadReport> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const { pages, lines } = isPdf ? await openPdf(file) : { pages: [await openPicture(file)], lines: [] as string[] };
  const picture = pages[0].toDataURL('image/jpeg', 0.8);
  if (lines.join('').length > 60) {
    const found = parseReport(lines);
    if (Object.keys(found.values).length) return { ...found, picture, how: 'text' };
  }
  return { ...parseReport(await recognise(pages, onProgress)), picture, how: 'photo' };
}
