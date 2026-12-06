// news-image-20261206 — "Sum up 6 December's world news in one image"
// A program that draws a one-page newspaper front page for Sunday 6 December
// 2026 and writes it as a PNG to /output/entry.png (or $MAKEFUN_OUTPUT_DIR).
// Node 22, standard library only: no dependencies, no network, deterministic
// output (the same bytes on every run).
//
// How it works: the researched news of the day is embedded below as data.
// A small rasterizer draws the page (masthead, lead story, four story cards,
// a ticker of further stories) onto an RGB buffer with a hand-designed 5x7
// bitmap font, and a hand-written PNG encoder (zlib via node:zlib) writes
// the file. Run locally with:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { closeSync, fstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';

// ---------------------------------------------------------------------------
// The day's news — researched 2026-12-06 from the NYT Sunday front page,
// Reuters/AP, Horizon, iqmia, intnews and While You Were Out. Only facts as
// reported; no speculation, no hype. (Sources listed in BUILD_LOG.md.)
// ---------------------------------------------------------------------------

const DATE_LINE = 'SUNDAY, 6 DECEMBER 2026';

interface Story {
  tag: string;
  headline: string[]; // lines, already broken to fit
  summary: string[]; // lines, already broken to fit
  accent: [number, number, number];
  icon: 'star' | 'gavel' | 'coin' | 'mountain' | 'pin';
}

const LEAD = {
  tag: 'MIDDLE EAST',
  headline: ['ISRAEL SAYS IT KILLED', 'HAMAS MILITARY CHIEF'],
  summary: [
    'OVERNIGHT STRIKE ON GAZA CITY KILLS THE HEAD',
    "OF HAMAS'S ARMED WING; SIX DEAD, INCLUDING",
    'TWO CHILDREN, MEDICS SAY.',
  ],
};

const CARDS: Story[] = [
  {
    tag: 'USA',
    headline: ['FORT HOOD SHOOTER', 'EXECUTED'],
    summary: ['NIDAL HASAN DIES BY', 'FIRING SQUAD IN TEXAS,', 'FIRST SINCE 1961'],
    accent: [193, 39, 45],
    icon: 'gavel',
  },
  {
    tag: 'MARKETS',
    headline: ['BITCOIN SINKS 26%', 'IN FIVE DAYS'],
    summary: ['BTC NEARS $44,300 AS', 'AI ENCRYPTION FEARS', 'RATTLE CRYPTO MARKETS'],
    accent: [15, 118, 110],
    icon: 'coin',
  },
  {
    tag: 'ASIA',
    headline: ['8 HOSTAGES KILLED', 'AT PAKISTAN MINE'],
    summary: ['ATTACK ON REKO DIQ', 'MINING SITE, 8 DEAD', 'IN BALOCHISTAN'],
    accent: [194, 87, 27],
    icon: 'mountain',
  },
  {
    tag: 'UKRAINE',
    headline: ['NO UKRAINE PEACE', 'BEFORE SPRING'],
    summary: ['PUTIN UNLIKELY TO SEEK', 'A DEAL BEFORE SPRING', '2027, CIA CHIEF SAYS'],
    accent: [27, 42, 74],
    icon: 'pin',
  },
];

const TICKER: string[] = [
  'SCHUMER TO RETIRE IN 2028 AFTER 50 YEARS IN CONGRESS',
  'GAIA MAPS 2 BILLION STARS IN LANDMARK SKY SURVEY',
  'F1: HADJAR TAKES MAIDEN POLE AT ABU DHABI FINALE',
  'GAMBIA VOTES AS BARROW SEEKS A THIRD TERM',
];

const FOOTER = 'SOURCES: AP, REUTERS, NYT, IDF, CIA';

// ---------------------------------------------------------------------------
// 5x7 bitmap font — designed for this entry. Each glyph is 7 rows of 5
// cells ('#' = ink). Uppercase A-Z, digits, and common punctuation only;
// all page text is set in capitals, newspaper-headline style.
// ---------------------------------------------------------------------------

type Glyph = string[];

const FONT: Record<string, Glyph> = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.###.', '#...#', '#....', '#.###', '#...#', '#...#', '.####'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  '0': ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '..##.', '.#...', '#....', '#####'],
  '3': ['#####', '...#.', '..#..', '...#.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['..##.', '.#...', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '...#.', '.##..'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.##..', '.##..'],
  ',': ['.....', '.....', '.....', '.....', '.##..', '..#..', '.#...'],
  ':': ['.....', '.##..', '.##..', '.....', '.##..', '.##..', '.....'],
  ';': ['.....', '.##..', '.##..', '.....', '.##..', '..#..', '.#...'],
  "'": ['..#..', '..#..', '.#...', '.....', '.....', '.....', '.....'],
  '"': ['.#.#.', '.#.#.', '.....', '.....', '.....', '.....', '.....'],
  '(': ['...#.', '..#..', '.#...', '.#...', '.#...', '..#..', '...#.'],
  ')': ['.#...', '..#..', '...#.', '...#.', '...#.', '..#..', '.#...'],
  '/': ['....#', '...#.', '...#.', '..#..', '.#...', '.#...', '#....'],
  '%': ['##..#', '##.#.', '...#.', '..#..', '.#...', '#.##.', '#..##'],
  $: ['..#..', '.####', '#.#..', '.###.', '..#.#', '####.', '..#..'],
  '&': ['.##..', '#..#.', '#.#..', '.#...', '#.#.#', '#..#.', '.##.#'],
  '-': ['.....', '.....', '.....', '.###.', '.....', '.....', '.....'],
  '+': ['.....', '..#..', '..#..', '.###.', '..#..', '..#..', '.....'],
  '=': ['.....', '.....', '.###.', '.....', '.###.', '.....', '.....'],
  '?': ['.###.', '#...#', '....#', '..##.', '..#..', '.....', '..#..'],
  '!': ['..#..', '..#..', '..#..', '..#..', '..#..', '.....', '..#..'],
};

const GLYPH_W = 5;
const GLYPH_H = 7;
const GLYPH_ADVANCE = 6; // glyph width + 1 cell spacing

/** Width in pixels of `text` rendered at `scale`. */
function textWidth(text: string, scale: number): number {
  if (text.length === 0) return 0;
  return text.length * GLYPH_ADVANCE * scale - scale;
}

// ---------------------------------------------------------------------------
// Rasterizer — draws into an RGB buffer with plain primitives.
// ---------------------------------------------------------------------------

type RGB = [number, number, number];

class Canvas {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array; // RGB, row-major

  constructor(width: number, height: number, bg: RGB) {
    this.width = width;
    this.height = height;
    this.data = new Uint8Array(width * height * 3);
    this.fillRect(0, 0, width, height, bg);
  }

  setPixel(x: number, y: number, c: RGB): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = (y * this.width + x) * 3;
    this.data[i] = c[0];
    this.data[i + 1] = c[1];
    this.data[i + 2] = c[2];
  }

  fillRect(x: number, y: number, w: number, h: number, c: RGB): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let yy = y0; yy < y1; yy++) {
      let i = (yy * this.width + x0) * 3;
      for (let xx = x0; xx < x1; xx++) {
        this.data[i] = c[0];
        this.data[i + 1] = c[1];
        this.data[i + 2] = c[2];
        i += 3;
      }
    }
  }

  fillCircle(cx: number, cy: number, r: number, c: RGB): void {
    const r2 = r * r;
    for (let y = Math.floor(cy - r); y <= Math.ceil(cy + r); y++) {
      for (let x = Math.floor(cx - r); x <= Math.ceil(cx + r); x++) {
        const dx = x + 0.5 - cx;
        const dy = y + 0.5 - cy;
        if (dx * dx + dy * dy <= r2) this.setPixel(x, y, c);
      }
    }
  }

  /** Filled triangle by scanline edge walking. */
  fillTriangle(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, c: RGB): void {
    const minY = Math.max(0, Math.floor(Math.min(ay, by, cy)));
    const maxY = Math.min(this.height - 1, Math.ceil(Math.max(ay, by, cy)));
    const pts: Array<[number, number]> = [[ax, ay], [bx, by], [cx, cy]].sort((p, q) => p[1] - q[1]);
    const [p0, p1, p2] = pts as [[number, number], [number, number], [number, number]];
    const edgeX = (a: [number, number], b: [number, number], y: number): number =>
      a[1] === b[1] ? a[0] : a[0] + ((y + 0.5 - a[1]) * (b[0] - a[0])) / (b[1] - a[1]);
    for (let y = minY; y <= maxY; y++) {
      const xs: number[] = [];
      if (y + 0.5 >= Math.min(p0[1], p1[1]) && y + 0.5 <= Math.max(p0[1], p1[1])) xs.push(edgeX(p0, p1, y));
      if (y + 0.5 >= Math.min(p1[1], p2[1]) && y + 0.5 <= Math.max(p1[1], p2[1])) xs.push(edgeX(p1, p2, y));
      if (y + 0.5 >= Math.min(p0[1], p2[1]) && y + 0.5 <= Math.max(p0[1], p2[1])) xs.push(edgeX(p0, p2, y));
      if (xs.length < 2) continue;
      const x0 = Math.max(0, Math.floor(Math.min(...xs)));
      const x1 = Math.min(this.width - 1, Math.ceil(Math.max(...xs)));
      for (let x = x0; x <= x1; x++) this.setPixel(x, y, c);
    }
  }

  /** Filled polygon (convex or concave) by even-odd scanline fill. */
  fillPolygon(points: Array<[number, number]>, c: RGB): void {
    let minY = Infinity;
    let maxY = -Infinity;
    for (const [, y] of points) {
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    for (let y = Math.max(0, Math.floor(minY)); y <= Math.min(this.height - 1, Math.ceil(maxY)); y++) {
      const yc = y + 0.5;
      const xs: number[] = [];
      for (let i = 0; i < points.length; i++) {
        const [x1, y1] = points[i]!;
        const [x2, y2] = points[(i + 1) % points.length]!;
        if ((y1 <= yc && y2 > yc) || (y2 <= yc && y1 > yc)) {
          xs.push(x1 + ((yc - y1) * (x2 - x1)) / (y2 - y1));
        }
      }
      xs.sort((a, b) => a - b);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const x0 = Math.max(0, Math.floor(xs[k]!));
        const x1 = Math.min(this.width - 1, Math.ceil(xs[k + 1]!));
        for (let x = x0; x <= x1; x++) this.setPixel(x, y, c);
      }
    }
  }

  /** Bresenham line, `w` pixels thick (square brush). */
  drawLine(x0: number, y0: number, x1: number, y1: number, w: number, c: RGB): void {
    const dx = Math.abs(x1 - x0);
    const dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1;
    const sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    let x = x0;
    let y = y0;
    const half = Math.floor(w / 2);
    for (;;) {
      this.fillRect(x - half, y - half, w, w, c);
      if (x === x1 && y === y1) break;
      const e2 = 2 * err;
      if (e2 >= dy) {
        err += dy;
        x += sx;
      }
      if (e2 <= dx) {
        err += dx;
        y += sy;
      }
    }
  }

  /** Draw one glyph cell block at (x, y), scaled by `scale`. */
  private drawGlyph(ch: string, x: number, y: number, scale: number, c: RGB): void {
    const g = FONT[ch] ?? FONT['?']!;
    for (let row = 0; row < GLYPH_H; row++) {
      const line = g[row]!;
      for (let col = 0; col < GLYPH_W; col++) {
        if (line[col] === '#') {
          this.fillRect(x + col * scale, y + row * scale, scale, scale, c);
        }
      }
    }
  }

  drawText(text: string, x: number, y: number, scale: number, c: RGB): void {
    let cx = x;
    for (const ch of text) {
      this.drawGlyph(ch, cx, y, scale, c);
      cx += GLYPH_ADVANCE * scale;
    }
  }

  drawTextCentered(text: string, centerX: number, y: number, scale: number, c: RGB): void {
    this.drawText(text, Math.round(centerX - textWidth(text, scale) / 2), y, scale, c);
  }
}

// ---------------------------------------------------------------------------
// PNG encoder — truecolour (colour type 2), filter 0, zlib level 9.
// Deterministic: no ancillary chunks, no timestamps.
// ---------------------------------------------------------------------------

const CRC_TABLE: Uint32Array = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const crcData = new Uint8Array(4 + data.length);
  crcData.set(out.subarray(4, 8), 0);
  crcData.set(data, 4);
  view.setUint32(8 + data.length, crc32(crcData));
  return out;
}

function encodePng(canvas: Canvas): Uint8Array {
  const w = canvas.width;
  const h = canvas.height;
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, w);
  iv.setUint32(4, h);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter
  ihdr[12] = 0; // interlace
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: None
    raw.set(canvas.data.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const parts = [sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Page layout — 1024x1024 newspaper front page.
// ---------------------------------------------------------------------------

const W = 1024;
const H = 1024;
const MARGIN = 28;

const PAPER: RGB = [247, 243, 234];
const INK: RGB = [22, 22, 22];
const RED: RGB = [193, 39, 45];
const NAVY: RGB = [27, 42, 74];
const GRAY: RGB = [107, 101, 96];
const WHITE: RGB = [255, 255, 255];
const LEAD_SUMMARY: RGB = [216, 221, 232];
const CARD_BG: RGB = [255, 255, 255];

function starPoints(cx: number, cy: number, rOuter: number, rInner: number): Array<[number, number]> {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

/** Small pictogram inside a coloured square, top-right of a card. */
function drawIcon(cv: Canvas, kind: Story['icon'], x: number, y: number, size: number, bg: RGB, fg: RGB): void {
  cv.fillRect(x, y, size, size, bg);
  const cx = x + size / 2;
  const cy = y + size / 2;
  if (kind === 'coin') {
    cv.fillCircle(cx, cy, size * 0.34, fg);
    cv.drawText('B', Math.round(cx - textWidth('B', 3) / 2), Math.round(cy - 11), 3, bg);
  } else if (kind === 'mountain') {
    cv.fillTriangle(x + 6, y + size - 7, x + size * 0.42, y + 8, x + size * 0.72, y + size - 7, fg);
    cv.fillTriangle(x + size * 0.45, y + size - 7, x + size * 0.72, y + 15, x + size - 6, y + size - 7, fg);
  } else if (kind === 'pin') {
    cv.fillCircle(cx, cy - 4, size * 0.26, fg);
    cv.fillTriangle(cx - 8, cy + 1, cx + 8, cy + 1, cx, cy + size * 0.42, fg);
    cv.fillCircle(cx, cy - 4, size * 0.11, bg);
  } else if (kind === 'gavel') {
    // Head (horizontal bar) + handle (vertical bar).
    cv.fillRect(x + 7, y + 8, size - 14, 8, fg);
    cv.fillRect(Math.round(cx - 2), y + 16, 4, size - 20, fg);
    cv.fillRect(x + 7, y + size - 8, size - 14, 4, fg);
  }
}

function drawPage(): Canvas {
  const cv = new Canvas(W, H, PAPER);

  // ---- Masthead ------------------------------------------------------------
  cv.fillRect(MARGIN, 28, W - 2 * MARGIN, 6, RED);
  cv.drawTextCentered('WORLD NEWS', W / 2, 46, 9, INK);
  cv.drawTextCentered(DATE_LINE, W / 2, 118, 4, RED);
  cv.fillRect(MARGIN, 156, W - 2 * MARGIN, 3, INK);

  // ---- Lead story (navy card) ----------------------------------------------
  const leadX = MARGIN;
  const leadY = 176;
  const leadW = W - 2 * MARGIN;
  const leadH = 252;
  cv.fillRect(leadX, leadY, leadW, leadH, NAVY);
  // Tag chip.
  const tagW = textWidth(LEAD.tag, 3) + 24;
  cv.fillRect(leadX + 24, leadY + 20, tagW, 30, RED);
  cv.drawText(LEAD.tag, leadX + 36, leadY + 24, 3, WHITE);
  // Star at top right.
  cv.fillPolygon(starPoints(leadX + leadW - 52, leadY + 36, 26, 11), WHITE);
  // Headline.
  cv.drawText(LEAD.headline[0]!, leadX + 24, leadY + 68, 6, WHITE);
  cv.drawText(LEAD.headline[1]!, leadX + 24, leadY + 118, 6, WHITE);
  // Summary.
  cv.drawText(LEAD.summary[0]!, leadX + 24, leadY + 174, 3, LEAD_SUMMARY);
  cv.drawText(LEAD.summary[1]!, leadX + 24, leadY + 198, 3, LEAD_SUMMARY);
  cv.drawText(LEAD.summary[2]!, leadX + 24, leadY + 222, 3, LEAD_SUMMARY);

  // ---- Four story cards, 2x2 -----------------------------------------------
  const cardW = 476;
  const cardH = 186;
  const gap = 16;
  const gridY = 448;
  CARDS.forEach((story, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const x = MARGIN + col * (cardW + gap);
    const y = gridY + row * (cardH + gap);
    cv.fillRect(x, y, cardW, cardH, CARD_BG);
    cv.fillRect(x, y, cardW, 8, story.accent);
    // Thin ink frame.
    cv.fillRect(x, y, cardW, 2, INK);
    cv.fillRect(x, y + cardH - 2, cardW, 2, INK);
    cv.fillRect(x, y, 2, cardH, INK);
    cv.fillRect(x + cardW - 2, y, 2, cardH, INK);
    // Tag.
    cv.drawText(story.tag, x + 16, y + 20, 2, story.accent);
    // Icon top right (34px: clear of the 17-char headlines, which end at x+424).
    drawIcon(cv, story.icon, x + cardW - 16 - 34, y + 14, 34, story.accent, WHITE);
    // Headline (2 lines).
    cv.drawText(story.headline[0]!, x + 16, y + 46, 4, INK);
    cv.drawText(story.headline[1]!, x + 16, y + 76, 4, INK);
    // Summary (3 lines).
    cv.drawText(story.summary[0]!, x + 16, y + 116, 3, GRAY);
    cv.drawText(story.summary[1]!, x + 16, y + 139, 3, GRAY);
    cv.drawText(story.summary[2]!, x + 16, y + 162, 3, GRAY);
  });

  // ---- Ticker: also today ---------------------------------------------------
  cv.fillRect(MARGIN, 848, W - 2 * MARGIN, 2, INK);
  cv.drawText('ALSO TODAY', MARGIN, 860, 3, RED);
  TICKER.forEach((item, i) => {
    const y = 888 + i * 23;
    cv.fillRect(MARGIN + 2, y + 5, 10, 10, RED);
    cv.drawText(item, MARGIN + 24, y, 3, INK);
  });

  // ---- Footer ---------------------------------------------------------------
  cv.drawTextCentered(FOOTER, W / 2, 986, 2, GRAY);

  return cv;
}

// ---------------------------------------------------------------------------
// Gate self-check (own implementation): the sealed gate refuses a picture
// over 1 MiB or over 1024x1024 px, so warn on stderr before submitting.
// ---------------------------------------------------------------------------

function gateWarnings(bytes: number, width: number, height: number): string[] {
  const found: string[] = [];
  if (bytes > 1048576) found.push(`picture cap: entry.png is ${bytes.toLocaleString('en-US')} bytes (max 1,048,576)`);
  if (width > 1024 || height > 1024) found.push(`picture cap: entry.png is ${width}x${height} pixels (max 1024x1024)`);
  return found;
}

function main(): void {
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  mkdirSync(outDir, { recursive: true, mode: 0o755 });
  const png = encodePng(drawPage());
  const outPath = join(outDir, 'entry.png');
  writeFileSync(outPath, png);
  chmodSync(outPath, 0o644); // world-readable, whatever the umask
  const warnings = gateWarnings(png.length, W, H);
  if (warnings.length > 0) {
    for (const line of warnings) console.error(line);
    process.exitCode = 1;
  } else {
    console.log(`wrote ${outPath} (${png.length.toLocaleString('en-US')} bytes, ${W}x${H})`);
  }
}

main();
