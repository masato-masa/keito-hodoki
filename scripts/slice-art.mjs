// ChatGPT で描いた素材（assets-src/、マゼンタ地）を public/art/*.webp に切り出す。  node scripts/slice-art.mjs
//
// - yarn-sheet.png: 横 4 × 縦 2 の格子。ピンク・オレンジ・ミント・水色 / 黄緑・クリーム・画びょうつきの灰色・木のくい
// - cat.png: 毛糸玉で遊ぶ子猫（ホームとクリア画面）
// マゼンタ地は P = a·F + (1−a)·マゼンタ として F と a を戻して抜く。格子の各マスで いちばん大きい かたまりを切り出す。
import sharp from 'sharp';
import { existsSync, mkdirSync } from 'node:fs';

const OUT = 'public/art';
mkdirSync(OUT, { recursive: true });

async function keyed(file) {
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const d = Float32Array.from(data);
  for (let i = 0; i < d.length; i += 4) {
    const m = Math.min(d[i], d[i + 2]) - d[i + 1];
    let a = m <= 0 ? 1 : 1 - m / 255;
    if (a < 0.1) a = 0;
    if (a > 0 && a < 1) {
      d[i] = Math.min(255, Math.max(0, (d[i] - (1 - a) * 255) / a));
      d[i + 2] = Math.min(255, Math.max(0, (d[i + 2] - (1 - a) * 255) / a));
      d[i + 1] = Math.min(255, d[i + 1] / a);
    }
    d[i + 3] = a * 255;
  }
  // 縁からつながる マゼンタ寄りの画素だけ抜く（ピンクの毛糸が 線の内側で 透けないように）
  const w = info.width, h = info.height, n = w * h;
  const bg = new Uint8Array(n);
  const st = [];
  for (let x = 0; x < w; x++) st.push(x, (h - 1) * w + x);
  for (let y = 0; y < h; y++) st.push(y * w, y * w + w - 1);
  while (st.length) {
    const p = st.pop();
    if (bg[p] || d[p * 4 + 3] > 0.97 * 255) continue;
    bg[p] = 1;
    const x = p % w, y = (p / w) | 0;
    if (x > 0) st.push(p - 1);
    if (x < w - 1) st.push(p + 1);
    if (y > 0) st.push(p - w);
    if (y < h - 1) st.push(p + w);
  }
  for (let p = 0; p < n; p++)
    if (!bg[p]) {
      for (let k = 0; k < 3; k++) d[p * 4 + k] = data[p * 4 + k];
      d[p * 4 + 3] = 255;
    }
  return { d: Uint8ClampedArray.from(d), w, h };
}

/** (x0,y0,w,h) の中の 不透明な画素の外接矩形（ノイズの点を拾わないよう、6 画素以上 不透明な行・列だけ数える） */
function bbox(img, x0, y0, w, h) {
  const rows = new Int32Array(h);
  const cols = new Int32Array(w);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      if (img.d[((y + y0) * img.w + x + x0) * 4 + 3] > 160) {
        rows[y]++;
        cols[x]++;
      }
  const first = (a) => a.findIndex((v) => v >= 6);
  const lastI = (a) => a.length - 1 - [...a].reverse().findIndex((v) => v >= 6);
  const a = first(cols), b = first(rows);
  if (a < 0 || b < 0) return null;
  const c = lastI(cols), e = lastI(rows);
  return { x: x0 + a, y: y0 + b, w: c - a + 1, h: e - b + 1 };
}

async function save(img, box, file, size, pad = 0.04) {
  const raw = sharp(Buffer.from(img.d), { raw: { width: img.w, height: img.h, channels: 4 } });
  const buf = await raw.extract({ left: box.x, top: box.y, width: box.w, height: box.h }).png().toBuffer();
  const inner = Math.round(size * (1 - pad * 2));
  await sharp(buf)
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({ top: (size - inner) >> 1, bottom: size - inner - ((size - inner) >> 1), left: (size - inner) >> 1, right: size - inner - ((size - inner) >> 1), background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .webp({ quality: 88, alphaQuality: 90 })
    .toFile(`${OUT}/${file}.webp`);
  console.log(file);
}

const NAMES = [
  ['yarn-free', 'yarn-twin', 'yarn-mirror', 'yarn-rail'],
  ['yarn-ring', 'yarn-leash', 'yarn-pin', 'stake'],
];
if (existsSync('assets-src/yarn-sheet.png')) {
  const img = await keyed('assets-src/yarn-sheet.png');
  const cw = img.w / 4;
  const ch = img.h / 2;
  // 毛糸玉は同じ縮尺にそろえる: 玉の直径 D の 1.5 倍の正方形を 玉の中心で切る（画びょうの頭も入る）。玉は 絵の 2/3 の大きさ
  const boxes = NAMES.map((row, r) => row.map((_, c) => bbox(img, Math.round(c * cw), Math.round(r * ch), Math.round(cw), Math.round(ch))));
  const D = boxes[0][0].w;
  for (let r = 0; r < 2; r++)
    for (let c = 0; c < 4; c++) {
      const b = boxes[r][c];
      if (!b) continue;
      const name = NAMES[r][c];
      if (name === 'stake') {
        await save(img, b, name, 160, 0.04);
        continue;
      }
      // 玉の中心（画びょうは右上に出るので、左下を基準にする）
      const cx = b.x + D / 2;
      const cy = b.y + b.h - D / 2;
      const S = Math.round(D * 1.5);
      // 窓（玉の中心から S 四方）と その玉の マスの 重なりだけを 写す（となりの玉が 入らないように）
      const cx0 = Math.round(c * cw), cy0 = Math.round(r * ch), cx1 = Math.round((c + 1) * cw), cy1 = Math.round((r + 1) * ch);
      const wx = Math.round(cx - S / 2), wy = Math.round(cy - S / 2);
      const ix = Math.max(wx, cx0), iy = Math.max(wy, cy0), ix1 = Math.min(wx + S, cx1), iy1 = Math.min(wy + S, cy1);
      const part = await sharp(Buffer.from(img.d), { raw: { width: img.w, height: img.h, channels: 4 } })
        .extract({ left: ix, top: iy, width: ix1 - ix, height: iy1 - iy }).png().toBuffer();
      const sq = await sharp({ create: { width: S, height: S, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([{ input: part, left: ix - wx, top: iy - wy }])
        .png()
        .toBuffer();
      await sharp(sq)
        .resize(192, 192)
        .webp({ quality: 88, alphaQuality: 90 })
        .toFile(`${OUT}/${name}.webp`);
      console.log(name);
    }
}
if (existsSync('assets-src/cat.png')) {
  const img = await keyed('assets-src/cat.png');
  const box = bbox(img, 0, 0, img.w, img.h);
  if (box) await save(img, box, 'cat', 512, 0.02);
}
