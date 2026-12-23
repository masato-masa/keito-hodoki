// アプリアイコン: クリーム色の地に、毛糸玉で遊ぶ子猫（public/art/cat.webp。ChatGPT 製）。  node scripts/build-icons.mjs
import sharp from 'sharp';

const BG = { r: 251, g: 241, b: 223, alpha: 1 };
async function icon(size, scale, file) {
  const inner = Math.round(size * scale);
  const cat = await sharp('public/art/cat.webp').resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } }).png().toBuffer();
  await sharp({ create: { width: size, height: size, channels: 4, background: BG } })
    .composite([{ input: cat, left: (size - inner) >> 1, top: Math.round((size - inner) / 2) }])
    .png({ compressionLevel: 9 })
    .toFile(`public/${file}`);
}
for (const [size, name] of [[192, 'icon-192.png'], [512, 'icon-512.png'], [180, 'apple-touch-icon.png'], [64, 'favicon.png']]) await icon(size, 0.9, name);
await icon(512, 0.68, 'icon-maskable-512.png');
console.log('icons done');
