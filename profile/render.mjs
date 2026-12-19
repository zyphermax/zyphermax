// Draws every profile card as an animated SVG (light and dark) into profile/cards/ and writes README.md.
// Edit profile/config.json, not this file, to change what the cards say.
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as si from 'simple-icons';
import subsetFont from 'subset-font';

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const OUT = path.join(HERE, 'cards');
const cfg = JSON.parse(await fs.readFile(path.join(HERE, 'config.json'), 'utf8'));

let data = null;
try {
  data = JSON.parse(await fs.readFile(path.join(HERE, 'data', 'github.json'), 'utf8'));
} catch {}
const SAMPLE = !data;
if (SAMPLE) data = sampleData();

// ---------- look ----------
const THEMES = {
  light: {
    card: '#F5F8FF', border: '#D6E0F5', text: '#0B1630', sub: '#5A6A8A',
    sq: ['#E3EAF7', '#BFD3FF', '#7FA6FF', '#3D7BFF', '#1B4FCC'], hi: '#0A2A80',
    langs: ['#1B4FCC', '#3D7BFF', '#7FA6FF', '#0B2A6B', '#A9C4FF', '#C3CCDC'],
  },
  dark: {
    card: '#0A0F1C', border: '#1A2440', text: '#EEF3FF', sub: '#8B9BBF',
    sq: ['#141C30', '#12306E', '#1B4FCC', '#3D7BFF', '#7FB0FF'], hi: '#D6E6FF',
    langs: ['#7FB0FF', '#3D7BFF', '#1B4FCC', '#BFD6FF', '#12306E', '#3A4560'],
  },
};
const MODES = ['light', 'dark'];

const fontDir = path.dirname(require.resolve('@fontsource/jetbrains-mono/package.json'));
const FONT = {
  400: await fs.readFile(path.join(fontDir, 'files', 'jetbrains-mono-latin-400-normal.woff2')),
  700: await fs.readFile(path.join(fontDir, 'files', 'jetbrains-mono-latin-700-normal.woff2')),
};

// ---------- helpers ----------
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const r2 = (n) => Math.round(n * 100) / 100;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const CW = 0.6; // JetBrains Mono advance, in em

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
function hexRgb(h) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbHex(c) {
  return '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
}
function mix(a, b, t) {
  const x = hexRgb(a), y = hexRgb(b);
  return rgbHex(x.map((v, i) => v + (y[i] - v) * t));
}
function lum(h) {
  const c = hexRgb(h).map((v) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function contrast(a, b) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
// 7 shades for the face, from empty to full.
function ramp7(th) {
  const s = th.sq;
  return [0, 1, 2, 3, 4, 5, 6].map((i) => {
    const t = (i / 6) * 4;
    const k = Math.min(3, Math.floor(t));
    return mix(s[k], s[k + 1], t - k);
  });
}

class Card {
  constructor(w, h, mode, period = 12, { sample = false } = {}) {
    Object.assign(this, { w, h, mode, T: period, th: THEMES[mode], parts: [], defs: [], chars: { 400: new Set(), 700: new Set() } });
    this.sample = sample;
  }
  add(s) {
    this.parts.push(s);
    return this;
  }
  d(frac) {
    return `animation-delay:${r2(frac * this.T)}s`;
  }
  text(x, y, s, { size = 16, fill = this.th.text, weight = 400, anchor = 'start', cls = '', delay = null, extra = '' } = {}) {
    for (const ch of String(s)) this.chars[weight].add(ch);
    const st = delay == null ? '' : ` style="${this.d(delay)}"`;
    return `<text x="${r2(x)}" y="${r2(y)}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}"${cls ? ` class="${cls}"` : ''}${st}${extra}>${esc(s)}</text>`;
  }
  title(s) {
    this.add(this.text(32, 46, s, { size: 15, fill: this.th.sub, weight: 700 }));
    if (this.sample) {
      const w = 'Sample data'.length * 12 * CW + 20;
      this.add(`<rect x="${this.w - 32 - w}" y="28" width="${w}" height="24" rx="12" fill="none" stroke="${this.th.border}"/>`);
      this.add(this.text(this.w - 32 - w / 2, 44, 'Sample data', { size: 12, fill: this.th.sub, anchor: 'middle' }));
    }
  }
  async svg() {
    const { w, h, th, T } = this;
    let fonts = '';
    for (const wt of [400, 700]) {
      const chars = [...this.chars[wt]].join('');
      if (!chars) continue;
      const sub = await subsetFont(FONT[wt], chars + ' ', { targetFormat: 'woff2' });
      fonts += `@font-face{font-family:JBM;font-weight:${wt};src:url(data:font/woff2;base64,${sub.toString('base64')}) format('woff2')}`;
    }
    const k = (name, from, to) => `@keyframes ${name}{0%{opacity:0;${from}}5%{opacity:1;${to}}86%{opacity:1;${to}}92%,100%{opacity:0;${from}}}`;
    const css = `${fonts}
text{font-family:JBM,ui-monospace,SFMono-Regular,Menlo,monospace;white-space:pre}
.p,.f,.dr,.fl,.sw,.ln{animation-duration:${T}s;animation-iteration-count:infinite;animation-fill-mode:backwards;transform-box:fill-box;transform-origin:center}
.p{animation-name:pop;animation-timing-function:cubic-bezier(.2,.9,.3,1.3)}
.f{animation-name:fade;animation-timing-function:ease}
.dr{animation-name:drop;animation-timing-function:cubic-bezier(.3,1.4,.5,1)}
.fl{animation-name:flip;animation-timing-function:ease-out}
.sw{animation-name:sweep;animation-timing-function:ease-in-out;transform-box:view-box}
.ln{animation-name:draw;animation-timing-function:ease-out}
${k('pop', 'transform:scale(.2)', 'transform:scale(1)')}
${k('fade', '', '')}
${k('drop', 'transform:translateY(-70px)', 'transform:translateY(0)')}
${k('flip', 'transform:scaleX(0)', 'transform:scaleX(1)')}
@keyframes sweep{0%,30%{opacity:0;transform:translateX(0)}33%{opacity:1}52%{opacity:1;transform:translateX(var(--dx))}55%,100%{opacity:0;transform:translateX(var(--dx))}}
@keyframes draw{0%{stroke-dashoffset:var(--len);opacity:1}25%{stroke-dashoffset:0}86%{stroke-dashoffset:0;opacity:1}92%,100%{stroke-dashoffset:0;opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">
<style>${css}</style>
${this.defs.length ? `<defs>${this.defs.join('')}</defs>` : ''}
<rect x=".5" y=".5" width="${w - 1}" height="${h - 1}" rx="16" fill="${th.card}" stroke="${th.border}"/>
${this.parts.join('\n')}
</svg>
`;
  }
}

function sq(x, y, s, fill, delay, c, { rx = 3, cls = 'p' } = {}) {
  return `<rect x="${r2(x)}" y="${r2(y)}" width="${r2(s)}" height="${r2(s)}" rx="${rx}" fill="${fill}" class="${cls}" style="${c.d(delay)}"/>`;
}

function icon(slug) {
  if (!slug) return null;
  const key = 'si' + slug[0].toUpperCase() + slug.slice(1);
  return si[key] ?? null;
}
// Simple line icons for tools simple-icons does not carry.
const LINE_ICONS = {
  windows: 'M3 5l8-1v8H3zM13 3.8L21 3v9h-8zM3 13h8v8l-8-1zM13 13h8v8l-8-.8z',
  powershell: 'M3 4h18v16H3zM6 8l4 4-4 4M12 16h6',
  'vs code': 'M17 3l4 2v14l-4 2-10-9zM17 3L7 12l10 9M7 12l-4-3v6z',
  linkedin: 'M4 9h3v11H4zM5.5 4a1.6 1.6 0 110 3.2 1.6 1.6 0 010-3.2zM10 9h3v1.6c.6-1 1.8-1.8 3.4-1.8 2.6 0 3.6 1.7 3.6 4.6V20h-3v-5.8c0-1.5-.5-2.4-1.8-2.4s-2.2 1-2.2 2.5V20h-3z',
  email: 'M3 5h18v14H3zM3 5l9 7 9-7',
  default: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
};
function drawIcon(x, y, size, { slug, name }, th, { mono = false } = {}) {
  const ic = icon(slug);
  if (ic) {
    let col = '#' + ic.hex;
    if (mono || contrast(col, th.card) < 2.2) col = th.text;
    return `<svg x="${r2(x)}" y="${r2(y)}" width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${ic.path}" fill="${col}"/></svg>`;
  }
  const key = (name || '').toLowerCase();
  const p = LINE_ICONS[key] ?? LINE_ICONS.default;
  const filled = key === 'linkedin';
  return `<svg x="${r2(x)}" y="${r2(y)}" width="${size}" height="${size}" viewBox="0 0 24 24"><path d="${p}" fill="${filled ? th.text : 'none'}" stroke="${filled ? 'none' : th.text}" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
}

// ---------- data ----------
function sampleData() {
  const rnd = rng(7);
  const days = [];
  const end = new Date();
  for (let i = 370; i >= 0; i--) {
    const d = new Date(end);
    d.setUTCDate(d.getUTCDate() - i);
    const r = rnd();
    let count = r < 0.45 ? 0 : Math.floor(rnd() * (r > 0.9 ? 14 : 6)) + 1;
    if (i >= 150 && i < 172) count = Math.max(1, count);
    days.push({ date: d.toISOString().slice(0, 10), count });
  }
  return {
    calendar: { total: days.reduce((s, d) => s + d.count, 0), days },
    stats: { commits: 412, prs: 18, issues: 9, stars: 12, repos: 6, followers: 3 },
    languages: [
      { name: 'Rust', size: 620 }, { name: 'Python', size: 140 }, { name: 'JavaScript', size: 120 },
      { name: 'HTML', size: 70 }, { name: 'PowerShell', size: 50 },
    ],
  };
}

function weeksOf(days) {
  const first = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const cells = [];
  days.forEach((d, i) => {
    const k = i + first;
    cells.push({ ...d, col: Math.floor(k / 7), row: k % 7 });
  });
  return cells;
}
function streaks(days) {
  let best = { len: 0, from: null, to: null }, run = 0, start = null;
  days.forEach((d, i) => {
    if (d.count > 0) {
      if (run === 0) start = i;
      run++;
      if (run > best.len) best = { len: run, from: start, to: i };
    } else run = 0;
  });
  let i = days.length - 1;
  if (days[i] && days[i].count === 0) i--; // today may still be empty
  let cur = 0, curFrom = null;
  while (i >= 0 && days[i].count > 0) {
    cur++;
    curFrom = i;
    i--;
  }
  return { best, cur, curFrom, curTo: curFrom == null ? null : curFrom + cur - 1 };
}
const fmtDate = (s) => {
  const d = new Date(s + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};

// ---------- face ----------
async function faceGrid() {
  const N = cfg.photoGrid ?? 40, M = N * 4;
  const c = cfg.photoCrop ?? {};
  let img = sharp(path.join(HERE, 'avatar.jpg'));
  const meta = await img.metadata();
  const size = c.size ?? Math.min(meta.width, meta.height);
  img = img.extract({ left: c.left ?? Math.floor((meta.width - size) / 2), top: c.top ?? 0, width: size, height: size });
  const { data: px } = await img.resize(M, M).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const L = new Float32Array(M * M), sat = new Float32Array(M * M);
  for (let i = 0; i < M * M; i++) {
    const r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2];
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    L[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    sat[i] = mx ? (mx - mn) / mx : 0;
  }
  // Background: plain, low-colour areas reached from the edges.
  const bg = new Uint8Array(M * M), q = [];
  const mode = cfg.photoBackground ?? 'plain';
  // 'keep': whole picture. 'plain': a plain, grey background. 'edges': whatever colours the top and
  // side edges have (sky, clouds, a wall), wherever they reach from those edges.
  const edges = [];
  for (let k = 0; k < M; k += 2) edges.push(k, k * M, k * M + M - 1);
  const pal = edges.map((i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]]);
  const nearEdge = (i) => {
    const r = px[i * 3], g = px[i * 3 + 1], b = px[i * 3 + 2];
    for (const c of pal) if (Math.abs(c[0] - r) + Math.abs(c[1] - g) + Math.abs(c[2] - b) < (cfg.photoTolerance ?? 40)) return true;
    return false;
  };
  const isBg = mode === 'keep' ? () => false : mode === 'edges' ? nearEdge : (i) => sat[i] < 0.16 && L[i] > 95;
  const seeds = mode === 'edges' ? edges : [...Array(M).keys()].flatMap((k) => [k, (M - 1) * M + k, k * M, k * M + M - 1]);
  for (const i of seeds) if (!bg[i] && isBg(i)) { bg[i] = 1; q.push(i); }
  while (q.length) {
    const i = q.pop(), x = i % M, y = (i / M) | 0;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx >= M || ny >= M) continue;
      const j = ny * M + nx;
      if (!bg[j] && isBg(j)) { bg[j] = 1; q.push(j); }
    }
  }
  const cells = [], vals = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    let n = 0, s = 0;
    for (let dy = 0; dy < 4; dy++) for (let dx = 0; dx < 4; dx++) {
      const i = (y * 4 + dy) * M + x * 4 + dx;
      if (!bg[i]) { n++; s += L[i]; }
    }
    const v = n >= 8 ? s / n : null;
    cells.push(v);
    if (v != null) vals.push(v);
  }
  vals.sort((a, b) => a - b);
  const lo = vals[Math.floor(vals.length * 0.03)], hi = vals[Math.floor(vals.length * 0.97)];
  // where a brightness sits among all the picture's cells (equalised: every shade gets used)
  const rank = (v) => {
    let a = 0, b = vals.length;
    while (a < b) { const m = (a + b) >> 1; if (vals[m] < v) a = m + 1; else b = m; }
    return a / vals.length;
  };
  const eq = cfg.photoTone === 'equalize';
  // darkness level 1..6 (6 = darkest)
  return cells.map((v) => (v == null ? 0 : 1 + Math.round(5 * (1 - (eq ? rank(v) : clamp((v - lo) / (hi - lo || 1), 0, 1))))));
}

// 5x7 pixel font
const GLYPHS = {
  A: '.###.#...##...#######...##...##...#', B: '####.#...##...#####.#...##...#####.', C: '.###.#...##....#....#....#...#.###.',
  D: '####.#...##...##...##...##...#####.', E: '######....#....####.#....#....#####', F: '######....#....####.#....#....#....',
  G: '.###.#...##....#.####...##...#.####', H: '#...##...##...#######...##...##...#', I: '.###...#....#....#....#....#...###.',
  J: '..###...#....#....#....##..#..##...', K: '#...##..#.#.#..##...#.#..#..#.#...#', L: '#....#....#....#....#....#....#####',
  M: '#...###.###.#.##.#.##...##...##...#', N: '#...##...###..##.#.##..###...##...#', O: '.###.#...##...##...##...##...#.###.',
  P: '####.#...##...#####.#....#....#....', Q: '.###.#...##...##...##.#.##..#..##.#', R: '####.#...##...#####.#.#..#..#.#...#',
  S: '.#####....#.....###.....#....#####.', T: '#####..#....#....#....#....#....#..', U: '#...##...##...##...##...##...#.###.',
  V: '#...##...##...##...##...#.#.#...#..', W: '#...##...##...##.#.##.#.##.#.#.#.#.', X: '#...##...#.#.#...#...#.#.#...##...#',
  Y: '#...##...#.#.#...#....#....#....#..', Z: '#####....#...#...#...#...#....#####',
  0: '.###.#...##..###.#.###..##...#.###.', 1: '..#...##....#....#....#....#...###.', 2: '.###.#...#....#...#...#...#...#####',
  3: '####.....#....#.###.....#....#####.', 4: '...#...##..#.#.#..#.#####...#....#.', 5: '######....####.....#....##...#.###.',
  6: '.###.#....#....####.#...##...#.###.', 7: '#####....#...#...#...#....#....#...', 8: '.###.#...##...#.###.#...##...#.###.',
  9: '.###.#...##...#.####....#....#.###.', '-': '...............#####...............', ' ': '...................................',
};

// ---------- cards ----------
async function header(mode, face) {
  const c = new Card(1280, 420, mode, 13);
  const { th } = c;
  const ramp = ramp7(th);
  const N = Math.round(Math.sqrt(face.length)), P = 360 / N, S = P - Math.max(0.8, P / 9), X0 = 40, Y0 = 30;
  face.forEach((lv, i) => {
    const x = i % N, y = (i / N) | 0;
    const shade = lv === 0 ? 0 : mode === 'light' ? lv : 7 - lv;
    c.add(sq(X0 + x * P, Y0 + y * P, S, ramp[shade], ((x + y) / (2 * N)) * 0.2 + ((x * 7 + y * 13) % 5) * 0.004, c, { rx: r2(P * 0.18) }));
  });

  const name = String(cfg.name || cfg.username).toUpperCase().slice(0, 8);
  const cols = name.length * 6 - 1 + 4, rows = 11;
  const AX = 460, AW = 780;
  const pitch = Math.min(20, Math.floor(AW / cols)), s = pitch - 3;
  const gx = AX + (AW - cols * pitch) / 2, gy = 58;
  const rnd = rng(name.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 3));
  const on = new Set();
  [...name].forEach((ch, li) => {
    const g = GLYPHS[ch] ?? GLYPHS[' '];
    for (let r = 0; r < 7; r++) for (let k = 0; k < 5; k++) if (g[r * 5 + k] === '#') on.add(`${2 + li * 6 + k},${2 + r}`);
  });
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) {
    const r = rnd();
    const lv = r < 0.62 ? 0 : r < 0.9 ? 1 : 2;
    c.add(sq(gx + x * pitch, gy + y * pitch, s, th.sq[lv], (x / cols) * 0.12 + rnd() * 0.03, c, { rx: 3 }));
  }
  for (const k of on) {
    const [x, y] = k.split(',').map(Number);
    c.add(sq(gx + x * pitch, gy + y * pitch, s, th.sq[4], 0.17 + (x / cols) * 0.12, c, { rx: 3 }));
  }
  const gw = cols * pitch, gh = rows * pitch;
  c.defs.push(`<linearGradient id="sg" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${mode === 'dark' ? 0.28 : 0.55}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
  c.defs.push(`<clipPath id="gc"><rect x="${gx}" y="${gy}" width="${gw}" height="${gh}"/></clipPath>`);
  c.add(`<g clip-path="url(#gc)"><rect x="${gx - 180}" y="${gy}" width="160" height="${gh}" fill="url(#sg)" class="sw" style="--dx:${r2(gw + 200)}px"/></g>`);

  const ty = gy + gh + 52;
  c.add(c.text(gx, ty, cfg.role || '', { size: 24, weight: 700, cls: 'f', delay: 0.3 }));
  const sub = [cfg.location, `github.com/${cfg.username}`].filter(Boolean).join('  ·  ');
  c.add(c.text(gx, ty + 36, sub, { size: 18, fill: th.sub, cls: 'f', delay: 0.33 }));
  return c;
}

function about(mode) {
  const items = cfg.about ?? [];
  const c = new Card(1280, 112 + items.length * 62, mode, 12);
  const { th } = c;
  c.title('$ git log --graph --oneline');
  const bx = 56, y0 = 100;
  const yEnd = y0 + (items.length - 1) * 62;
  const len = Math.max(1, yEnd - y0 + 10);
  c.add(`<path d="M${bx} ${y0 - 10}V${yEnd}" stroke="${th.sq[2]}" stroke-width="3" stroke-linecap="round" stroke-dasharray="${len}" class="ln" style="--len:${len};${c.d(0)}"/>`);
  items.forEach((it, i) => {
    const y = y0 + i * 62, dl = 0.03 + (i / Math.max(1, items.length)) * 0.2;
    const hash = crypto.createHash('sha1').update(it.message).digest('hex').slice(0, 7);
    c.add(`<circle cx="${bx}" cy="${y}" r="9" fill="${th.sq[3]}" stroke="${th.card}" stroke-width="3" class="p" style="${c.d(dl)}"/>`);
    let x = 88;
    const parts = [c.text(x, y + 7, hash, { size: 20, weight: 700, fill: mode === 'dark' ? th.sq[4] : th.sq[4] })];
    x += 8 * 20 * CW + 12;
    if (i === 0) {
      parts.push(c.text(x, y + 7, '(HEAD -> main)', { size: 20, weight: 700, fill: th.sq[3] }));
      x += 15 * 20 * CW + 12;
    }
    const room = Math.floor((1240 - 140 - x) / (20 * CW));
    const msg = it.message.length > room ? it.message.slice(0, room - 1) + '…' : it.message;
    parts.push(c.text(x, y + 7, msg, { size: 20 }));
    parts.push(c.text(1248, y + 7, it.date ?? '', { size: 16, fill: th.sub, anchor: 'end' }));
    c.add(`<g class="f" style="${c.d(dl)}">${parts.join('')}</g>`);
  });
  return c;
}

function stack(mode) {
  const items = (cfg.stack ?? []).slice(0, 16);
  const per = 8, gap = 16, tw = (1280 - 64 - (per - 1) * gap) / per, thh = 118;
  const rows = Math.ceil(items.length / per);
  const c = new Card(1280, 80 + rows * (thh + gap) + 16, mode, 12);
  const { th } = c;
  c.title('// stack');
  items.forEach((it, i) => {
    const x = 32 + (i % per) * (tw + gap), y = 72 + Math.floor(i / per) * (thh + gap);
    const g = [
      `<rect x="${r2(x)}" y="${y}" width="${r2(tw)}" height="${thh}" rx="14" fill="${th.sq[0]}" stroke="${th.border}"/>`,
      drawIcon(x + tw / 2 - 22, y + 20, 44, { slug: it.icon, name: it.name }, th),
      c.text(x + tw / 2, y + 96, it.name.slice(0, 13), { size: 15, anchor: 'middle' }),
    ];
    c.add(`<g class="fl" style="${c.d(0.02 + i * 0.012)}">${g.join('')}</g>`);
  });
  return c;
}

function stats(mode) {
  const c = new Card(630, 380, mode, 12, { sample: SAMPLE });
  const { th } = c;
  c.title('// stats');
  const st = data.stats;
  const list = [['commits', st.commits], ['PRs', st.prs], ['issues', st.issues], ['stars', st.stars], ['repos', st.repos]];
  const base = 318, bw = 70, colw = (630 - 64) / list.length;
  list.forEach(([label, v], i) => {
    const n = clamp(Math.round(Math.log10((v ?? 0) + 1) * 3.6), 1, 11);
    const x = 32 + i * colw + (colw - bw) / 2;
    for (let j = 0; j < n; j++) {
      const col = mix(th.sq[1], th.sq[4], n === 1 ? 0 : j / (n - 1));
      c.add(`<rect x="${r2(x)}" y="${base - (j + 1) * 18}" width="${bw}" height="14" rx="3" fill="${col}" class="dr" style="${c.d(0.02 + i * 0.03 + j * 0.012)}"/>`);
    }
    c.add(c.text(x + bw / 2, base - n * 18 - 14, String(v ?? 0), { size: 22, weight: 700, anchor: 'middle', cls: 'f', delay: 0.05 + i * 0.03 + n * 0.012 }));
    c.add(c.text(x + bw / 2, base + 30, label, { size: 14, fill: th.sub, anchor: 'middle' }));
  });
  return c;
}

function languages(mode) {
  const c = new Card(630, 380, mode, 12, { sample: SAMPLE });
  const { th } = c;
  c.title('// languages');
  const langs = data.languages.filter((l) => l.size > 0);
  const total = langs.reduce((s, l) => s + l.size, 0) || 1;
  let top = langs.slice(0, 5).map((l) => ({ name: l.name, v: (l.size / total) * 100 }));
  const rest = 100 - top.reduce((s, l) => s + l.v, 0);
  if (rest > 0.5) top.push({ name: 'Other', v: rest });
  // whole squares that add up to 100
  let floor = top.map((l) => ({ ...l, n: Math.floor(l.v) }));
  let left = 100 - floor.reduce((s, l) => s + l.n, 0);
  [...floor].sort((a, b) => (b.v % 1) - (a.v % 1)).slice(0, left).forEach((l) => l.n++);
  floor = floor.filter((l) => l.n > 0);
  if (!floor.length) floor = [{ name: 'None yet', n: 100 }];
  const colors = floor.map((l, i) => (l.name === 'Other' ? th.langs[5] : th.langs[i % 5]));
  const fill = floor.flatMap((l, i) => Array(l.n).fill(colors[i]));
  const gx = 32, gy = 84, P = 26, S = 22;
  fill.forEach((col, k) => {
    const x = k % 10, y = (k / 10) | 0;
    c.add(sq(gx + x * P, gy + y * P, S, col, 0.02 + (k / 100) * 0.22, c, { rx: 4 }));
  });
  floor.forEach((l, i) => {
    const y = 104 + i * 40;
    c.add(`<g class="f" style="${c.d(0.05 + i * 0.03)}"><rect x="318" y="${y - 14}" width="16" height="16" rx="4" fill="${colors[i]}"/>${c.text(346, y, l.name.slice(0, 14), { size: 17 })}${c.text(598, y, l.n + '%', { size: 17, weight: 700, anchor: 'end' })}</g>`);
  });
  return c;
}

function streak(mode) {
  const c = new Card(1280, 300, mode, 14, { sample: SAMPLE });
  const { th } = c;
  c.title('// contributions');
  const days = data.calendar.days.slice(-371);
  const cells = weeksOf(days);
  const nz = days.map((d) => d.count).filter((n) => n > 0).sort((a, b) => a - b);
  const qt = (p) => nz[Math.floor((nz.length - 1) * p)] ?? 1;
  const cuts = [qt(0.25), qt(0.5), qt(0.75)];
  const level = (n) => (n === 0 ? 0 : n <= cuts[0] ? 1 : n <= cuts[1] ? 2 : n <= cuts[2] ? 3 : 4);
  const gx = 32, gy = 96, P = 17, S = 14;
  const ncol = cells[cells.length - 1].col + 1;
  let lastMonth = -1;
  cells.forEach((d) => {
    if (d.row === 0) {
      const m = new Date(d.date + 'T00:00:00Z').getUTCMonth();
      if (m !== lastMonth && d.col < ncol - 2) {
        c.add(c.text(gx + d.col * P, gy - 12, new Date(d.date + 'T00:00:00Z').toLocaleString('en-US', { month: 'short', timeZone: 'UTC' }), { size: 12, fill: th.sub }));
        lastMonth = m;
      }
    }
    c.add(sq(gx + d.col * P, gy + d.row * P, S, th.sq[level(d.count)], (d.col / ncol) * 0.14, c, { rx: 3 }));
  });
  const s = streaks(days);
  if (s.best.len > 0) {
    const step = Math.min(0.006, 0.22 / s.best.len);
    for (let i = s.best.from; i <= s.best.to; i++) {
      const d = cells[i];
      c.add(sq(gx + d.col * P, gy + d.row * P, S, th.hi, 0.2 + (i - s.best.from) * step, c, { rx: 3 }));
    }
  }
  const px = gx + ncol * P + 40;
  const block = (y, big, cap, dates, dl) =>
    `<g class="f" style="${c.d(dl)}">${c.text(px, y, big, { size: 30, weight: 700 })}${c.text(px, y + 22, cap, { size: 14, fill: th.sub })}${dates ? c.text(px, y + 40, dates, { size: 12, fill: th.sub }) : ''}</g>`;
  const range = (a, b) => (a == null ? '' : `${fmtDate(days[a].date)} - ${fmtDate(days[b].date)}`);
  c.add(block(96, String(data.calendar.total), 'contributions, last year', '', 0.1));
  c.add(block(170, `${s.cur} days`, 'current streak', range(s.curFrom, s.curTo), 0.14));
  c.add(block(244, `${s.best.len} days`, 'longest streak', range(s.best.from, s.best.to), 0.18));
  c.add(c.text(gx, 254, 'less', { size: 12, fill: th.sub }));
  th.sq.forEach((col, i) => c.add(`<rect x="${gx + 42 + i * 18}" y="243" width="13" height="13" rx="3" fill="${col}"/>`));
  c.add(c.text(gx + 42 + 5 * 18 + 6, 254, 'more', { size: 12, fill: th.sub }));
  c.add(`<rect x="${gx + 170}" y="243" width="13" height="13" rx="3" fill="${th.hi}"/>`);
  c.add(c.text(gx + 190, 254, 'longest streak', { size: 12, fill: th.sub }));
  return c;
}

function projectsHead(mode) {
  const c = new Card(1280, 96, mode, 12);
  c.add(c.text(32, 46, '// projects', { size: 15, fill: c.th.sub, weight: 700 }));
  c.add(c.text(32, 74, 'Things I build. Click a card to open the repo.', { size: 17, cls: 'f', delay: 0.02 }));
  return c;
}

const LANG_DOT = { Rust: '#DEA584', Python: '#3572A5', JavaScript: '#F1E05A', TypeScript: '#3178C6', HTML: '#E34C26', CSS: '#563D7C', PowerShell: '#012456', 'C++': '#F34B7D', C: '#555555', Go: '#00ADD8', Java: '#B07219', Kotlin: '#A97BFF', Swift: '#F05138', Shell: '#89E051' };
function wrap(s, n) {
  const out = [];
  let line = '';
  for (const w of s.split(/\s+/)) {
    if ((line + ' ' + w).trim().length > n) {
      out.push(line);
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) out.push(line);
  return out;
}
function project(mode, p, i) {
  const c = new Card(630, 190, mode, 12);
  const { th } = c;
  const g = [];
  g.push(`<rect x="32" y="30" width="22" height="22" rx="5" fill="none" stroke="${th.sq[3]}" stroke-width="2"/><rect x="38" y="36" width="10" height="10" rx="2" fill="${th.sq[3]}"/>`);
  g.push(c.text(66, 49, p.name, { size: 22, weight: 700 }));
  wrap(p.description ?? '', 52).slice(0, 2).forEach((l, k) => g.push(c.text(32, 92 + k * 24, l, { size: 16, fill: th.sub })));
  g.push(`<circle cx="40" cy="${154}" r="7" fill="${LANG_DOT[p.language] ?? th.sq[3]}"/>`);
  g.push(c.text(54, 159, p.language ?? '', { size: 15 }));
  let x = 54 + (p.language ?? '').length * 15 * CW + 24;
  for (const t of (p.tags ?? []).slice(0, 3)) {
    const w = t.length * 13 * CW + 22;
    if (x + w > 600) break;
    g.push(`<rect x="${r2(x)}" y="141" width="${r2(w)}" height="26" rx="13" fill="${th.sq[0]}" stroke="${th.border}"/>`);
    g.push(c.text(x + w / 2, 158, t, { size: 13, fill: th.sub, anchor: 'middle' }));
    x += w + 10;
  }
  c.add(`<g class="f" style="${c.d(0.02 + i * 0.04)}">${g.join('')}</g>`);
  return c;
}

function linkBtn(mode, l, i) {
  const c = new Card(300, 84, mode, 12);
  const { th } = c;
  const w = 30 + 14 + l.label.length * 20 * CW;
  const x = (300 - w) / 2;
  c.add(`<g class="p" style="${c.d(0.02 + i * 0.04)}">${drawIcon(x, 27, 30, { slug: l.icon, name: l.label }, th)}${c.text(x + 44, 50, l.label, { size: 20, weight: 700 })}</g>`);
  return c;
}

function footer(mode) {
  const c = new Card(1280, 210, mode, 12);
  const { th } = c;
  c.add(c.text(32, 52, `$ git push origin main`, { size: 20, weight: 700, cls: 'f', delay: 0 }));
  c.add(c.text(32, 86, `To github.com/${cfg.username}/${cfg.username}.git`, { size: 16, fill: th.sub, cls: 'f', delay: 0.04 }));
  const n = 48, P = 24, S = 18;
  for (let i = 0; i < n; i++) c.add(sq(32 + i * P, 104, S, th.sq[Math.min(4, 2 + ((i / 16) | 0))], 0.06 + i * 0.0035, c, { rx: 3 }));
  c.add(c.text(32, 168, 'Everything up-to-date', { size: 20, weight: 700, fill: th.sq[3], cls: 'f', delay: 0.25 }));
  return c;
}

// ---------- write ----------
await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });
const face = await faceGrid();
const files = {};
async function save(name, make) {
  for (const mode of MODES) {
    const card = await make(mode);
    const svg = await card.svg();
    await fs.writeFile(path.join(OUT, `${name}-${mode}.svg`), svg);
  }
  files[name] = true;
}
await save('header', (m) => header(m, face));
await save('about', about);
await save('stack', stack);
await save('stats', stats);
await save('languages', languages);
await save('streak', streak);
await save('projects', projectsHead);
for (const [i, p] of (cfg.projects ?? []).slice(0, 4).entries()) await save(`project-${i + 1}`, (m) => project(m, p, i));
for (const [i, l] of (cfg.links ?? []).slice(0, 4).entries()) await save(`link-${i + 1}`, (m) => linkBtn(m, l, i));
await save('footer', footer);

const pic = (name, alt, width) =>
  `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg"><img src="profile/cards/${name}-light.svg" width="${width}" alt="${esc(alt)}"></picture>`;
const link = (url, inner) => `<a href="${esc(url)}">${inner}</a>`;
const st = data.stats;
const md = [
  '<!-- Made by profile/render.mjs. Edit profile/config.json, not this file. -->',
  `<p align="center">${pic('header', `${cfg.name}: ${cfg.role}`, '100%')}</p>`,
  `<p align="center">${pic('about', 'About me: ' + (cfg.about ?? []).map((a) => a.message).join('; '), '100%')}</p>`,
  `<p align="center">${pic('stack', 'Stack: ' + (cfg.stack ?? []).map((s) => s.name).join(', '), '100%')}</p>`,
  `<p align="center">${pic('stats', `Stats: ${st.commits} commits, ${st.prs} PRs, ${st.issues} issues, ${st.stars} stars, ${st.repos} repos`, '49%')} ${pic('languages', 'Languages: ' + data.languages.slice(0, 5).map((l) => l.name).join(', '), '49%')}</p>`,
  `<p align="center">${pic('streak', `${data.calendar.total} contributions in the last year`, '100%')}</p>`,
  `<p align="center">${pic('projects', 'Projects', '100%')}</p>`,
  `<p align="center">${(cfg.projects ?? []).slice(0, 4).map((p, i) => link(p.link, pic(`project-${i + 1}`, `${p.name}: ${p.description}`, '49%'))).join(' ')}</p>`,
  `<p align="center">${(cfg.links ?? []).slice(0, 4).map((l, i) => link(l.url, pic(`link-${i + 1}`, l.label, '23%'))).join(' ')}</p>`,
  `<p align="center">${pic('footer', 'git push origin main: Everything up-to-date', '100%')}</p>`,
  '',
].join('\n\n');
await fs.writeFile(path.join(ROOT, 'README.md'), md);

// Local preview: README width, light and dark side by side.
const body = (mode) =>
  md
    .replace(/<!--.*?-->/g, '')
    .replace(/<picture><source[^>]*><img src="profile\/cards\/([\w-]+)-light\.svg"/g, `<picture><img src="cards/$1-${mode}.svg"`);
const page = `<!doctype html><meta charset="utf-8"><title>Profile preview</title>
<style>body{margin:0;display:flex;gap:24px;padding:24px;background:#888;font-family:sans-serif}
.col{width:830px;padding:24px;border-radius:12px}.light{background:#fff}.dark{background:#0d1117}
p{margin:0 0 12px}img{vertical-align:top}a{text-decoration:none}</style>
<div class="col light">${body('light')}</div><div class="col dark">${body('dark')}</div>`;
await fs.writeFile(path.join(HERE, 'preview.html'), page);
console.log(`Rendered ${Object.keys(files).length * 2} cards${SAMPLE ? ' (sample data)' : ''}.`);
