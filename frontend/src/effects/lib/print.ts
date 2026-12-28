import { CanvasTexture, RepeatWrapping, SRGBColorSpace } from 'three';
import { STATUS, token, type Status, type Token } from './theme';

/** Everything printed in the 3D scenes is drawn here on a canvas: labels, plates, tags, the stamp and the wood. */

const LABEL_FONT = "'Courier Prime', 'Courier New', monospace";
const DISPLAY_FONT = "Gloock, 'Abril Fatface', Georgia, serif";

type Draw = (c: CanvasRenderingContext2D, w: number, h: number) => void;

/** Draws once now and once more when the page fonts have arrived. */
export function printTexture(w: number, h: number, draw: Draw): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const c = canvas.getContext('2d')!;
  const tex = new CanvasTexture(canvas);
  tex.colorSpace = SRGBColorSpace;
  tex.anisotropy = 8;
  const paint = () => {
    c.clearRect(0, 0, w, h);
    c.save();
    draw(c, w, h);
    c.restore();
    tex.needsUpdate = true;
  };
  paint();
  if (document.fonts) {
    Promise.all([document.fonts.load(`700 40px ${LABEL_FONT}`), document.fonts.load(`40px ${DISPLAY_FONT}`)])
      .then(paint)
      .catch(() => undefined);
  }
  return tex;
}

/** Repeatable random numbers, so the same name always prints the same bars. */
export function seeded(text: string) {
  let h = 2166136261;
  for (const ch of text) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    h ^= h >>> 16;
    return (h >>> 0) / 4294967296;
  };
}

function bars(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, code: string) {
  const rnd = seeded(code);
  let at = x;
  while (at < x + w) {
    const bw = [5, 5, 9, 14][Math.floor(rnd() * 4)];
    if (at + bw <= x + w) c.fillRect(at, y, bw, h);
    at += bw + [5, 6, 10][Math.floor(rnd() * 3)];
  }
}

function speckle(c: CanvasRenderingContext2D, w: number, h: number, n: number, code: string) {
  const rnd = seeded(code);
  c.fillStyle = token('ink-soft');
  for (let i = 0; i < n; i++) {
    c.globalAlpha = 0.05 + rnd() * 0.12;
    c.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 2.4, 1 + rnd() * 1.6);
  }
  c.globalAlpha = 1;
}

/** Text that shrinks until it fits. */
function fit(c: CanvasRenderingContext2D, text: string, x: number, y: number, max: number, size: number, font = LABEL_FONT, weight = 700) {
  let s = size;
  do { c.font = `${weight} ${s}px ${font}`; s -= 4; } while (c.measureText(text).width > max && s > 20);
  c.fillText(text, x, y);
}

const onBand = (t: Token): Token => (t === 'plasma' ? 'ink' : 'paper-3');

export const labelTexture = (name: string, bed: string, band: Token) =>
  printTexture(1024, 1000, (c, w, h) => {
    c.fillStyle = token('paper-3');
    c.fillRect(0, 0, w, h);
    speckle(c, w, h, 420, name);
    c.fillStyle = token(band);
    c.fillRect(0, 0, w, 178);
    c.textAlign = 'center';
    c.fillStyle = token(onBand(band));
    fit(c, 'BLOOD COUNT', w / 2, 120, 520, 84);
    c.fillStyle = token('ink');
    const words = name.toUpperCase().split(' ');
    if (name.length > 8 && words.length > 1) {
      const half = Math.ceil(words.length / 2);
      fit(c, words.slice(0, half).join(' '), w / 2, 330, 585, 130);
      fit(c, words.slice(half).join(' '), w / 2, 450, 585, 130);
    } else fit(c, words.join(' '), w / 2, 414, 585, 236);
    fit(c, bed, w / 2, 580, 520, 136);
    c.fillRect(120, 636, w - 240, 7);
    bars(c, 242, 690, 540, 210, name + bed);
    c.strokeStyle = token('ink');
    c.lineWidth = 6;
    c.strokeRect(26, 204, w - 52, h - 232);
  });

export const plateTexture = (name: string, bed: string, band: Token) =>
  printTexture(1024, 512, (c, w, h) => {
    c.fillStyle = token('paper-3');
    c.fillRect(0, 0, w, h);
    c.fillStyle = token(band);
    c.fillRect(0, 0, w, 132);
    c.strokeStyle = token('ink');
    c.lineWidth = 16;
    c.strokeRect(8, 8, w - 16, h - 16);
    c.textAlign = 'center';
    c.fillStyle = token(onBand(band));
    fit(c, 'BLOOD TAKEN FROM', w / 2, 95, w - 130, 82);
    c.fillStyle = token('ink');
    fit(c, name, w / 2, 342, w - 150, 230, DISPLAY_FONT, 400);
    fit(c, bed, w / 2, 454, w - 200, 92);
  });

/** The rubber stamp: two rings with the words running between them, and tired ink. */
export const ringTexture = (words: string) =>
  printTexture(1024, 1024, (c, w) => {
    const m = w / 2;
    c.strokeStyle = token('blood');
    c.fillStyle = token('blood');
    c.lineWidth = 26;
    c.beginPath(); c.arc(m, m, 486, 0, Math.PI * 2); c.stroke();
    c.lineWidth = 10;
    c.beginPath(); c.arc(m, m, 376, 0, Math.PI * 2); c.stroke();
    // paper between the rings, so the words stay readable over anything
    c.globalCompositeOperation = 'destination-over';
    c.fillStyle = token('paper-3');
    c.globalAlpha = 0.93;
    c.beginPath(); c.arc(m, m, 480, 0, Math.PI * 2); c.arc(m, m, 380, 0, Math.PI * 2, true); c.fill();
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'source-over';
    c.fillStyle = token('blood');
    c.font = `700 88px ${LABEL_FONT}`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const text = `${words} \u2022 ${words} \u2022 `;
    const step = (Math.PI * 2) / text.length;
    // The first phrase is centred at the top
    const start = -((words.length - 1) / 2) * step;
    [...text].forEach((ch, i) => {
      c.save();
      c.translate(m, m);
      c.rotate(start + i * step);
      c.fillText(ch, 0, -430);
      c.restore();
    });
    const rnd = seeded(words);
    c.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 900; i++) {
      const a = rnd() * Math.PI * 2;
      const r = 372 + rnd() * 130;
      c.globalAlpha = 0.25 + rnd() * 0.6;
      c.beginPath();
      c.arc(m + Math.cos(a) * r, m + Math.sin(a) * r, 0.8 + rnd() * 2.6, 0, Math.PI * 2);
      c.fill();
    }
  });

function icon(c: CanvasRenderingContext2D, status: Status, x: number, y: number, r: number) {
  c.lineWidth = r * 0.2;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.beginPath();
  if (status === 'released') {
    c.arc(x, y, r, 0, Math.PI * 2);
    c.moveTo(x - r * 0.45, y + r * 0.05); c.lineTo(x - r * 0.1, y + r * 0.4); c.lineTo(x + r * 0.5, y - r * 0.35);
  } else if (status === 'review') {
    c.moveTo(x, y - r); c.lineTo(x + r * 1.12, y + r * 0.9); c.lineTo(x - r * 1.12, y + r * 0.9); c.closePath();
    c.moveTo(x, y - r * 0.3); c.lineTo(x, y + r * 0.22);
    c.moveTo(x, y + r * 0.56); c.lineTo(x, y + r * 0.57);
  } else if (status === 'locked') {
    c.rect(x - r * 0.85, y - r * 0.1, r * 1.7, r * 1.1);
    c.moveTo(x - r * 0.5, y - r * 0.1); c.lineTo(x - r * 0.5, y - r * 0.5);
    c.arc(x, y - r * 0.5, r * 0.5, Math.PI, 0); c.lineTo(x + r * 0.5, y - r * 0.1);
  } else {
    // a drop
    c.moveTo(x, y - r);
    c.bezierCurveTo(x + r * 0.9, y - r * 0.1, x + r * 0.95, y + r, x, y + r);
    c.bezierCurveTo(x - r * 0.95, y + r, x - r * 0.9, y - r * 0.1, x, y - r);
  }
  c.stroke();
}

/** A paper tag with a hole on its left end. */
export const tagTexture = (status: Status) =>
  printTexture(1024, 512, (c, w, h) => {
    const s = STATUS[status];
    c.beginPath();
    c.moveTo(130, 8); c.lineTo(w - 8, 8); c.lineTo(w - 8, h - 8); c.lineTo(130, h - 8); c.lineTo(8, h - 130); c.lineTo(8, 130); c.closePath();
    c.fillStyle = token('paper-3');
    c.fill();
    c.save();
    c.clip();
    speckle(c, w, h, 260, status);
    c.fillStyle = token(s.token);
    c.fillRect(0, 0, w, 96);
    c.fillRect(0, h - 44, w, 44);
    c.restore();
    c.strokeStyle = token('ink');
    c.lineWidth = 9;
    c.stroke();
    c.fillStyle = token(s.token);
    c.beginPath(); c.arc(98, h / 2, 46, 0, Math.PI * 2); c.fill();
    c.globalCompositeOperation = 'destination-out';
    c.beginPath(); c.arc(98, h / 2, 23, 0, Math.PI * 2); c.fill();
    c.globalCompositeOperation = 'source-over';
    c.strokeStyle = token(s.ink);
    c.fillStyle = token(s.ink);
    icon(c, status, 252, 286, 72);
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    const words = s.word.split(' ');
    if (words.length === 1) fit(c, s.word, 362, 296, 610, 150);
    else words.forEach((word, i) => fit(c, word, 362, 218 + i * 142, 610, 138));
  });

/** Planed wood, long grain along the width. */
export const woodTexture = () => {
  const t = printTexture(1024, 512, (c, w, h) => {
    c.fillStyle = token('paper-2');
    c.fillRect(0, 0, w, h);
    c.fillStyle = token('plasma-ink');
    c.globalAlpha = 0.5;
    c.fillRect(0, 0, w, h);
    const rnd = seeded('wood');
    for (let i = 0; i < 190; i++) {
      const y = rnd() * h;
      c.strokeStyle = token(rnd() > 0.35 ? 'blood-deep' : 'paper-3');
      c.globalAlpha = 0.04 + rnd() * 0.13;
      c.lineWidth = 0.8 + rnd() * 4;
      const amp = 3 + rnd() * 9;
      const ph = rnd() * 6;
      c.beginPath();
      for (let x = 0; x <= w; x += 16) c.lineTo(x, y + Math.sin(x / 190 + ph) * amp + Math.sin(x / 61 + ph * 2) * 1.6);
      c.stroke();
    }
  });
  t.wrapS = t.wrapT = RepeatWrapping;
  return t;
};

/** A sheet of printed bench paper under the rack: frame, measure ticks and registration marks. */
export const matTexture = () =>
  printTexture(2048, 1152, (c, w, h) => {
    const ink = token('ink');
    c.strokeStyle = ink;
    c.fillStyle = ink;
    c.globalAlpha = 0.6;
    c.lineWidth = 5;
    c.strokeRect(120, 120, w - 240, h - 240);
    c.lineWidth = 2;
    c.strokeRect(138, 138, w - 276, h - 276);
    for (let i = 0; i <= 90; i++) {
      const x = 138 + (i * (w - 276)) / 90;
      const l = i % 10 === 0 ? 40 : i % 5 === 0 ? 28 : 16;
      c.fillRect(x - 1, h - 138 - l, 2, l);
    }
    for (const [x, y] of [[62, 62], [w - 62, 62], [62, h - 62], [w - 62, h - 62]]) {
      c.lineWidth = 3;
      c.beginPath(); c.arc(x, y, 24, 0, Math.PI * 2);
      c.moveTo(x - 44, y); c.lineTo(x + 44, y);
      c.moveTo(x, y - 44); c.lineTo(x, y + 44);
      c.stroke();
    }
  });

/** Soft round darkness for the spot where an object meets the bench. */
export const contactTexture = () =>
  printTexture(256, 256, (c, w) => {
    const g = c.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.32)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g;
    c.fillRect(0, 0, w, w);
  });
