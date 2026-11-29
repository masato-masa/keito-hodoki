import { analyze } from '../../geom.ts';
import { catSvg } from '../art.ts';
import { iconGear } from '../icons.ts';
import { openDevSheet, openSettingsSheet } from '../sheets.ts';
import type { Deps } from '../types.ts';
import { BALL, YARN_BAD, YARN_OK, yarnSvg } from '../art.ts';

// ホームの絵: からまった毛糸が、ふわっとほどけて、また からまる（コード製の SVG。reduced-motion では ほどけた形で止める）
const EDGES: [number, number][] = [[0, 1], [1, 3], [3, 4], [4, 2], [2, 0], [5, 0], [5, 1], [5, 2], [5, 3], [5, 4]];
const SOLVED = [[50, 17], [19, 41], [81, 41], [31, 80], [69, 80], [50, 52]];
const TANGLED = [[50, 52], [78, 78], [24, 78], [76, 24], [24, 24], [50, 17]];
const COLORS = ['free', 'twin', 'mirror', 'rail', 'ring', 'leash'];

const heroHtml = (): string => {
  const lines = EDGES.map(() => '<line stroke-linecap="round" stroke-width="3.2"/>').join('');
  const balls = SOLVED.map((_, i) => {
    const b = BALL[COLORS[i]!]!;
    return `<g class="hb" data-i="${i}"><svg x="-9" y="-9" width="18" height="18" viewBox="0 0 100 100">${yarnSvg(b.fill, b.ink, `h${i}`)}</svg></g>`;
  }).join('');
  return `<svg class="hero-svg" viewBox="0 0 100 100" role="img" aria-label="からまった毛糸がほどける絵">
    <rect x="2" y="2" width="96" height="96" rx="14" fill="#fbf6ea" stroke="#d9cdb4" stroke-width="1.6"/>
    ${lines}${balls}
    <g transform="translate(-9 -15) scale(0.34)" class="hero-cat">${catSvg()}</g>
  </svg>`;
};

const ease = (t: number): number => {
  const c = 1.2;
  const u = Math.min(1, Math.max(0, t));
  return 1 + (c + 1) * Math.pow(u - 1, 3) + c * Math.pow(u - 1, 2);
};

export function renderHome(root: HTMLElement, deps: Deps): () => void {
  const { store } = deps;
  let raf = 0;
  const draw = (): void => {
    const total = store.total();
    root.innerHTML = `
      <div class="app app-home home-screen">
        <div class="home-top">
          <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
        </div>
        <div class="home">
          <div class="home-hero">${heroHtml()}</div>
          <h1 class="home-title">けいとほどき</h1>
          <p class="home-sub">からまった毛糸を ほどこう</p>
          <div class="home-buttons">
            <button class="home-btn primary resume-btn" type="button">${total > 0 ? 'つづきから' : 'はじめる'}</button>
            <button class="home-btn select-btn" type="button">ステージをえらぶ</button>
          </div>
        </div>
        <button class="dev-pill" type="button">テスト用</button>
      </div>`;
    startDemo();
  };

  const startDemo = (): void => {
    cancelAnimationFrame(raf);
    const svg = root.querySelector<SVGSVGElement>('.hero-svg');
    if (!svg) return;
    const lines = Array.from(svg.querySelectorAll<SVGLineElement>('line'));
    const balls = Array.from(svg.querySelectorAll<SVGGElement>('.hb'));
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pose = (u: number, now: number): void => {
      const pts = SOLVED.map((s, i) => ({
        x: TANGLED[i]![0]! + (s[0]! - TANGLED[i]![0]!) * u,
        y: TANGLED[i]![1]! + (s[1]! - TANGLED[i]![1]!) * u,
      }));
      const an = analyze(EDGES, pts.map((p) => ({ x: p.x / 100, y: p.y / 100 })), 0.012);
      EDGES.forEach((e, i) => {
        const l = lines[i]!;
        l.setAttribute('x1', String(pts[e[0]]!.x));
        l.setAttribute('y1', String(pts[e[0]]!.y));
        l.setAttribute('x2', String(pts[e[1]]!.x));
        l.setAttribute('y2', String(pts[e[1]]!.y));
        l.setAttribute('stroke', an.bad[i] ? YARN_BAD : YARN_OK);
        l.setAttribute('stroke-dasharray', an.bad[i] ? '4 3' : '');
      });
      balls.forEach((g, i) => {
        const hop = u >= 1 && !reduced ? Math.max(0, Math.sin((now / 1000) * 5 - i * 0.7)) * -1.6 : 0;
        g.setAttribute('transform', `translate(${pts[i]!.x} ${pts[i]!.y + hop})`);
      });
    };
    if (reduced) {
      pose(1, 0);
      return;
    }
    const t0 = performance.now();
    const frame = (now: number): void => {
      const t = ((now - t0) / 1000) % 7;
      // 0〜1.4 からまり / 1.4〜2.6 ほどける / 2.6〜5.4 ほどけた / 5.4〜6.4 また からまる / 6.4〜7 からまり
      const u = t < 1.4 ? 0 : t < 2.6 ? ease((t - 1.4) / 1.2) : t < 5.4 ? 1 : t < 6.4 ? 1 - Math.min(1, (t - 5.4) / 1) ** 2 : 0;
      pose(u, now);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
  };

  draw();
  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.resume-btn')) deps.go({ screen: 'play', levelId: store.firstUncleared() });
    else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.dev-pill')) openDevSheet(store, draw);
  };
  root.addEventListener('click', onClick);
  return () => {
    cancelAnimationFrame(raf);
    root.removeEventListener('click', onClick);
  };
}
