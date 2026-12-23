// 毛糸玉・くい・ねこは ChatGPT で描いた絵（public/art/*.webp。scripts/slice-art.mjs で切り出す）。
// 玉の色は しかけごとに決めてあるが、色だけに頼らない（くぎ = 画びょう、ふたご = ＝、かがみ = ◇、レール = ↔、わっか = ↻、ひも = くい + 綱）。

const ART = `${import.meta.env?.BASE_URL ?? "/"}art/`;
/** 毛糸玉の絵（玉の直径は 絵の 2/3。中心は 絵の中心） */
export const yarnUrl = (role: string): string => `${ART}yarn-${role}.webp`;
export const STAKE_URL = `${ART}stake.webp`;
export const CAT_URL = `${ART}cat.webp`;

const cache = new Map<string, HTMLImageElement>();
/** 読みこみ済みの絵（まだなら null。読みこめたら onload を呼ぶ） */
export function artImage(url: string, onload?: () => void): HTMLImageElement | null {
  let im = cache.get(url);
  if (!im) {
    im = new Image();
    im.decoding = 'async';
    im.src = url;
    cache.set(url, im);
  }
  if (im.complete && im.naturalWidth > 0) return im;
  if (onload) im.addEventListener('load', onload, { once: true });
  return null;
}
export function preloadArt(): void {
  for (const r of Object.keys(BALL)) artImage(yarnUrl(r));
  artImage(STAKE_URL);
  artImage(CAT_URL);
}

export interface BallStyle {
  fill: string;
  ink: string;
}
export const BALL: Record<string, BallStyle> = {
  free: { fill: '#f4a6b8', ink: '#c2607e' },
  pin: { fill: '#b9bec9', ink: '#6b7280' },
  twin: { fill: '#ffc27a', ink: '#c9772a' },
  mirror: { fill: '#86d9cc', ink: '#2f8f82' },
  rail: { fill: '#9dbcf3', ink: '#4a73c4' },
  ring: { fill: '#a8de9a', ink: '#4a9a3c' },
  leash: { fill: '#f3d878', ink: '#a8842a' },
};
export const YARN_OK = '#7f95dc';
export const YARN_BAD = '#e5483d';
export const YARN_DONE = '#43b36a';
