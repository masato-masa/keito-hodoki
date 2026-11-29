// 絵はぜんぶ コード製（SVG / canvas。画像ファイルなし）。
// 玉の色は しかけごとに決めてあるが、色だけに頼らない（くぎ = 金具、ふたご = ＝、かがみ = ◇、レール = ↔、わっか = ↻、ひも = くい + 綱）。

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

/** 毛糸玉（viewBox 0 0 100 100） */
export function yarnSvg(fill: string, ink: string, id = 'y'): string {
  return (
    `<defs><clipPath id="${id}c"><circle cx="50" cy="50" r="38"/></clipPath>` +
    `<radialGradient id="${id}g" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="#fff" stop-opacity="0.6"/><stop offset="0.5" stop-color="${fill}" stop-opacity="0"/><stop offset="1" stop-color="${ink}" stop-opacity="0.35"/></radialGradient></defs>` +
    `<circle cx="50" cy="50" r="38" fill="${fill}"/>` +
    `<g clip-path="url(#${id}c)" fill="none" stroke="${ink}" stroke-width="4.2" stroke-linecap="round" opacity="0.55">` +
    `<path d="M8 38 Q50 14 92 40"/><path d="M6 54 Q50 28 94 56"/><path d="M8 72 Q50 46 92 74"/><path d="M30 10 Q48 50 28 92"/><path d="M60 8 Q78 50 58 94"/></g>` +
    `<circle cx="50" cy="50" r="38" fill="url(#${id}g)"/>` +
    `<circle cx="50" cy="50" r="38" fill="none" stroke="${ink}" stroke-width="3.2"/>`
  );
}

/** ねこの顔（viewBox 0 0 100 100） */
export function catSvg(body = '#f5a54f', ear = '#f58f8f', belly = '#ffe6b8', line = '#d9822b'): string {
  return (
    `<path d="M17 50 L19 12 Q20 8 24 10 L48 27 Z" fill="${body}"/><path d="M83 50 L81 12 Q80 8 76 10 L52 27 Z" fill="${body}"/>` +
    `<path d="M24 38 L24 19 L40 30 Z" fill="${ear}"/><path d="M76 38 L76 19 L60 30 Z" fill="${ear}"/>` +
    `<ellipse cx="50" cy="58" rx="37" ry="31" fill="${body}"/><ellipse cx="50" cy="68" rx="17" ry="11" fill="${belly}"/>` +
    `<path d="M44 33 v7 M50 31 v8 M56 33 v7" stroke="${line}" stroke-width="3" stroke-linecap="round" fill="none"/>` +
    `<ellipse cx="34" cy="55" rx="5.4" ry="7" fill="#3a2a35"/><ellipse cx="66" cy="55" rx="5.4" ry="7" fill="#3a2a35"/>` +
    `<circle cx="36" cy="52" r="2" fill="#fff"/><circle cx="68" cy="52" r="2" fill="#fff"/>` +
    `<path d="M46.5 64 h7 l-3.5 4 Z" fill="#e98a96"/>` +
    `<path d="M50 68 v3 M50 71 q-4 4 -8 1 M50 71 q4 4 8 1" stroke="#3a2a35" stroke-width="2.2" stroke-linecap="round" fill="none"/>` +
    `<path d="M18 62 l-10 -2 M18 68 l-10 3 M82 62 l10 -2 M82 68 l10 3" stroke="rgba(60,40,50,.45)" stroke-width="2" stroke-linecap="round"/>`
  );
}

/** アプリアイコン・表紙（viewBox 0 0 100 100）: 木目のない クリーム色の盤に、ほどけた三角形と毛糸玉 */
export function iconSvg(): string {
  const dot = (x: number, y: number, c: string, i: string): string =>
    `<circle cx="${x}" cy="${y}" r="7.5" fill="${c}" stroke="${i}" stroke-width="2.4"/><path d="M${x - 4} ${y - 1} Q${x} ${y - 4} ${x + 4} ${y - 1}" stroke="${i}" stroke-width="1.6" fill="none" opacity="0.6"/>`;
  return (
    `<rect width="100" height="100" fill="#f6f5ef"/>` +
    `<rect x="7" y="7" width="86" height="86" rx="17" fill="#9179d1"/>` +
    `<rect x="12" y="12" width="76" height="76" rx="13" fill="#fbf6ea"/>` +
    `<g stroke="#7f95dc" stroke-width="5" stroke-linecap="round" stroke-linejoin="round" fill="none">` +
    `<path d="M70 24 L82 66 L52 78 Z"/><path d="M70 24 L38 46"/><path d="M38 46 L52 78"/></g>` +
    dot(70, 24, '#ffc27a', '#c9772a') +
    dot(82, 66, '#86d9cc', '#2f8f82') +
    dot(52, 78, '#9dbcf3', '#4a73c4') +
    `<g transform="translate(14 28) scale(0.44)">${yarnSvg('#f4a6b8', '#c2607e', 'ic')}</g>` +
    ''
  );
}

export const iconDataUri = (size = 200): string =>
  `data:image/svg+xml;base64,${typeof btoa === 'function' ? btoa(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="${size}" height="${size}">${iconSvg()}</svg>`) : ''}`;
