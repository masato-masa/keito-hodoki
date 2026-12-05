import { H, M, analyze, dist, EPS, type Analysis, type Pt } from '../../geom.ts';
import { getLevel, nextLevelId, ALL_LEVELS } from '../../levels.ts';
import { WORLD_CONF, compile, dragTo, hint as getHint, railRange, satisfies, starsOf, worldIndexOf, type Hint } from '../../logic.ts';
import { BALL, YARN_BAD, YARN_DONE, YARN_OK } from '../art.ts';
import { iconBack, iconGear, iconHelp, iconHint, iconReset, iconUndo } from '../icons.ts';
import { openHelpSheet, openSettingsSheet } from '../sheets.ts';
import { sfx } from '../sfx.ts';
import type { Deps } from '../types.ts';


/** 画面の見出し用: 全ステージを通した番号（1 始まり） */
const stageNo = (id: string): number => ALL_LEVELS.findIndex((l) => l.id === id) + 1;
const stars = (n: number): string => [0, 1, 2].map((i) => `<span class="star${i < n ? ' on' : ''}">★</span>`).join('');

const DRAG_START = 7; // ドラッグとタップを分ける距離（px）。ここを超えるまで玉は動かない
const MIN_HIT = 26; // 指で玉をつかめる半径（px）。玉の半径 + これ ≥ 22px
const reduced = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  color: string;
}

export function renderGame(root: HTMLElement, levelId: string, deps: Deps): () => void {
  const def = getLevel(levelId);
  if (!def) {
    deps.go({ screen: 'home' });
    return () => {};
  }
  const level = def;
  const C = compile(level);
  const n = C.n;
  const wi = worldIndexOf(level.id);
  const next = nextLevelId(level.id);
  const noMotion = reduced();

  let pos: Pt[] = C.init.map((p) => ({ ...p }));
  let history: Pt[][] = []; // ドラッグの前の配置（もどす用）
  let baseMoves = 0; // 前回までの手数（途中から再開したとき）
  let stash: { pos: Pt[]; history: Pt[][]; base: number } | null = null; // やりなおしを取り消す用
  let an: Analysis = analyze(C.edges, pos, EPS, true);
  let cleared = false;
  let disposed = false;
  let hintState: { h: Hint; t0: number } | null = null;
  let bump: { v: number; t0: number } | null = null;
  let winT0 = 0;
  let sparks: Spark[] = [];
  let noteTimer = 0;
  let overlayTimer = 0;
  let dirty = true;
  let raf = 0;

  // ドラッグ中の状態
  let gid = -1;
  let gv = -1; // つかんだ玉
  let started = false;
  let downX = 0;
  let downY = 0;
  let grabPos: Pt = { x: 0, y: 0 }; // つかんだときの玉の位置
  let before: Pt[] = [];
  let lastCount = 0;

  const moveCount = (): number => baseMoves + history.length;

  // ---- DOM ----
  root.innerHTML = `
    <div class="app game-screen">
      <header class="header">
        <div class="header-row">
          <div class="header-left"><button class="icon-btn back-btn" type="button" aria-label="戻る">${iconBack()}</button></div>
          <h1 class="title">ステージ ${stageNo(level.id)}</h1>
          <div class="header-actions">
            <button class="icon-btn help-btn" type="button" aria-label="遊びかた">${iconHelp()}</button>
            <button class="icon-btn settings-btn" type="button" aria-label="設定">${iconGear()}</button>
          </div>
        </div>
        <div class="status-bar">
          <span class="stat"><span class="stat-label">手数</span><span class="stat-num moves">0</span><span class="stat-label">/ 目安 ${level.par}</span></span>
          <span class="stat"><span class="stat-label">まじわり</span><span class="stat-num cross">0</span></span>
        </div>
      </header>
      <div class="board-wrap"><div class="board"><canvas role="img" aria-label="毛糸玉と毛糸の盤。玉をドラッグして、毛糸がまじわらないようにする"></canvas></div></div>
      <p class="msg" aria-live="polite"></p>
      <p class="sr-only" aria-live="polite"></p>
      <footer class="footer tools">
        <button class="tool undo-btn" type="button" aria-label="一つ戻す" disabled>${iconUndo()}</button>
        <button class="tool retry-btn" type="button" aria-label="やり直し">${iconReset()}</button>
        <button class="tool hint-btn" type="button" aria-label="ヒント">${iconHint()}</button>
      </footer>
      <div class="overlay game-message" hidden>
        <div class="sheet message-card">
          <p class="message-title">ほどけた！</p>
          <p class="message-stars"></p>
          <p class="message-sub"></p>
          <div class="message-buttons">
            <button class="sheet-btn next-btn" type="button">次へ</button>
            <button class="sheet-btn quiet again-btn" type="button">もう一度</button>
            <button class="sheet-btn quiet select-btn" type="button">ステージへ</button>
          </div>
        </div>
      </div>
    </div>`;
  const q = <T extends HTMLElement>(s: string): T => root.querySelector<T>(s)!;
  const boardEl = q('.board');
  const boardWrap = q('.board-wrap');
  const canvas = q<HTMLCanvasElement>('canvas');
  const msgEl = q('.msg');
  const srEl = q('.sr-only');
  const undoBtn = q<HTMLButtonElement>('.undo-btn');
  const ctx = canvas.getContext('2d')!;
  if (!next) q('.next-btn').setAttribute('hidden', '');

  // ---- レイアウト（盤は正方形。大きさは JS が決めて、操作では 1px も動かない）----
  let S = 300;
  let dpr = 1;
  let R = 10;
  let hitR = MIN_HIT;
  const layout = (): void => {
    const w = boardWrap.clientWidth;
    const h = boardWrap.clientHeight;
    S = Math.max(200, Math.floor(Math.min(w, h / H)));
    dpr = Math.min(3, window.devicePixelRatio || 1);
    boardEl.style.width = `${S}px`;
    boardEl.style.height = `${Math.round(S * H)}px`;
    boardEl.style.setProperty('--cell', `${S / 12}px`);
    canvas.width = Math.round(S * dpr);
    canvas.height = Math.round(S * H * dpr);
    R = Math.max(9, Math.min(15, S * 0.034));
    hitR = Math.max(MIN_HIT, R + 14);
    dirty = true;
  };

  // ---- 表示 ----
  const refresh = (): void => {
    q('.moves').textContent = String(moveCount());
    q('.cross').textContent = String(an.count);
    undoBtn.disabled = (history.length === 0 && !stash) || cleared;
  };
  const baseMsg = (): string => (level.id.endsWith('-1') ? WORLD_CONF[wi]!.teach : '');
  const setMsg = (text: string, note = false, ms = 0): void => {
    window.clearTimeout(noteTimer);
    msgEl.textContent = text;
    msgEl.classList.toggle('note', note);
    if (ms) noteTimer = window.setTimeout(() => setMsg(baseMsg()), ms);
  };
  const persist = (): void => {
    if (cleared) return;
    if (moveCount() === 0) deps.store.dropSave(level.id);
    else deps.store.setProgress(level.id, { p: pos.flatMap((p) => [Math.round(p.x * 10000) / 10000, Math.round(p.y * 10000) / 10000]), m: moveCount() });
  };
  const reanalyze = (): void => {
    an = analyze(C.edges, pos, EPS, true);
    q('.cross').textContent = String(an.count);
    dirty = true;
  };

  // ---- 描く ----
  const X = (p: Pt): number => p.x * S;
  const Y = (p: Pt): number => p.y * S;
  const roleOf = (v: number): string => C.roles[v]?.t ?? 'free';

  const drawGuides = (now: number): void => {
    ctx.lineCap = 'round';
    for (let v = 0; v < n; v++) {
      const r = C.roles[v] ?? null;
      if (!r) continue;
      if (r.t === 'rail') {
        const T = C.sol[v]!;
        const [lo, hi] = railRange(T, r.a);
        const c = Math.cos(r.a);
        const s = Math.sin(r.a);
        const a = { x: T.x + c * lo, y: T.y + s * lo };
        const b = { x: T.x + c * hi, y: T.y + s * hi };
        ctx.strokeStyle = 'rgba(122,160,232,0.28)';
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.moveTo(X(a), Y(a));
        ctx.lineTo(X(b), Y(b));
        ctx.stroke();
        ctx.strokeStyle = 'rgba(74,115,196,0.55)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.moveTo(X(a), Y(a));
        ctx.lineTo(X(b), Y(b));
        ctx.stroke();
        ctx.setLineDash([]);
      } else if (r.t === 'ring') {
        ctx.strokeStyle = 'rgba(120,200,110,0.3)';
        ctx.lineWidth = 11;
        ctx.beginPath();
        ctx.arc(r.cx * S, r.cy * S, r.r * S, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = 'rgba(74,154,60,0.6)';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      } else if (r.t === 'leash') {
        ctx.fillStyle = 'rgba(243,216,120,0.16)';
        ctx.strokeStyle = 'rgba(168,132,42,0.7)';
        ctx.lineWidth = 1.8;
        ctx.setLineDash([6, 5]);
        ctx.beginPath();
        ctx.arc(r.cx * S, r.cy * S, r.r * S, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        // 綱とくい
        ctx.strokeStyle = 'rgba(150,110,50,0.8)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(r.cx * S, r.cy * S);
        ctx.lineTo(X(pos[v]!), Y(pos[v]!));
        ctx.stroke();
        ctx.fillStyle = '#8a6a3a';
        ctx.beginPath();
        ctx.arc(r.cx * S, r.cy * S, 3.6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }
    // ふたご・かがみ: 組の玉を結ぶ細い点線（毛糸とは区別できる細さ・間隔）
    for (const mem of C.units) {
      if (mem.length < 2) continue;
      const t = C.roles[mem[0]!]!.t;
      const a = pos[mem[0]!]!;
      const b = pos[mem[1]!]!;
      ctx.strokeStyle = t === 'twin' ? 'rgba(201,119,42,0.75)' : 'rgba(47,143,130,0.75)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([1.5, 5]);
      ctx.beginPath();
      ctx.moveTo(X(a), Y(a));
      ctx.lineTo(X(b), Y(b));
      ctx.stroke();
      ctx.setLineDash([]);
      if (t === 'mirror') {
        const cx = ((C.sol[mem[0]!]!.x + C.sol[mem[1]!]!.x) / 2) * S;
        const cy = ((C.sol[mem[0]!]!.y + C.sol[mem[1]!]!.y) / 2) * S;
        ctx.fillStyle = '#fff';
        ctx.strokeStyle = '#2f8f82';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 6);
        ctx.lineTo(cx + 6, cy);
        ctx.lineTo(cx, cy + 6);
        ctx.lineTo(cx - 6, cy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
    void now;
  };

  const drawEdges = (now: number): void => {
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const win = cleared;
    const pulse = noMotion ? 0 : Math.sin(now / 150);
    // 毛糸が密で、交差が多い面（8-5 など）: 細くして、色だけに頼らず 形（点線・交点の印）で読ませる
    const dense = !win && an.count > 24;
    // つかんでいる玉につながる毛糸は くっきり、ほかは うすく（どの毛糸を動かしているかが分かる）
    const focus = started && gv >= 0 && !win ? gv : -1;
    const onFocus = (i: number): boolean => focus >= 0 && (C.edges[i]![0] === focus || C.edges[i]![1] === focus);
    const build = (i: number): void => {
      const [a, b] = C.edges[i]!;
      ctx.beginPath();
      ctx.moveTo(X(pos[a]!), Y(pos[a]!));
      ctx.lineTo(X(pos[b]!), Y(pos[b]!));
    };
    const paint = (i: number, bad: boolean, thick: number): void => {
      ctx.globalAlpha = focus >= 0 && !onFocus(i) ? 0.38 : 1;
      if (!bad) {
        build(i);
        ctx.strokeStyle = 'rgba(255,255,255,0.75)';
        ctx.lineWidth = 6.6 * thick;
        ctx.stroke();
        build(i);
        ctx.strokeStyle = win ? YARN_DONE : YARN_OK;
        ctx.lineWidth = 3.6 * thick;
        ctx.stroke();
      } else {
        const w = dense ? 3.8 : 5.4 + pulse * 1.1;
        build(i);
        ctx.strokeStyle = 'rgba(255,255,255,0.9)';
        ctx.lineWidth = (dense ? 6.4 : 9) * thick;
        ctx.setLineDash([]);
        ctx.stroke();
        build(i);
        ctx.strokeStyle = YARN_BAD;
        ctx.lineWidth = w * thick;
        ctx.setLineDash(dense ? [8, 5] : [11, 7]);
        ctx.lineDashOffset = noMotion ? 0 : -now / 45;
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineDashOffset = 0;
      }
      ctx.globalAlpha = 1;
    };
    // 順番: ふつう → 交差 → つかんでいる玉の毛糸（いちばん上）
    for (let i = 0; i < C.edges.length; i++) if (!an.bad[i] && !onFocus(i)) paint(i, false, 1);
    for (let i = 0; i < C.edges.length; i++) if (an.bad[i] && !onFocus(i) && !win) paint(i, true, 1);
    for (let i = 0; i < C.edges.length; i++) if (onFocus(i)) paint(i, !!an.bad[i], 1.25);
    if (win) return;
    // 交わっている場所の印。少ないうちは ×、多い面では 小さな丸（重なって潰れないように）
    const many = an.marks.length > 30;
    for (const m of an.marks) {
      const cx = X(m);
      const cy = Y(m);
      if (many) {
        ctx.beginPath();
        ctx.arc(cx, cy, 3.4, 0, Math.PI * 2);
        ctx.fillStyle = '#b8261d';
        ctx.fill();
        ctx.lineWidth = 1.6;
        ctx.strokeStyle = '#fff';
        ctx.stroke();
        continue;
      }
      const k = 6.5;
      ctx.lineWidth = 6;
      ctx.strokeStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(cx - k, cy - k);
      ctx.lineTo(cx + k, cy + k);
      ctx.moveTo(cx + k, cy - k);
      ctx.lineTo(cx - k, cy + k);
      ctx.stroke();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#b8261d';
      ctx.stroke();
    }
  };

  const drawBall = (v: number, now: number, lift: boolean): void => {
    const p = pos[v]!;
    const role = roleOf(v);
    const st = BALL[role]!;
    let cx = X(p);
    let cy = Y(p);
    let r = R * (lift ? 1.22 : 1);
    if (bump && bump.v === v) {
      const e = (now - bump.t0) / 320;
      if (e < 1 && !noMotion) cx += Math.sin(e * Math.PI * 6) * 3 * (1 - e);
    }
    if (cleared && !noMotion) {
      const e = (now - winT0) / 1000 - v * 0.035;
      if (e > 0 && e < 0.7) cy -= Math.sin((e / 0.7) * Math.PI) * 9;
    }
    // かげ
    ctx.fillStyle = 'rgba(70,50,40,0.18)';
    ctx.beginPath();
    ctx.ellipse(cx + 1, cy + r * (lift ? 1.0 : 0.82), r * 0.9, r * 0.38, 0, 0, Math.PI * 2);
    ctx.fill();
    // 玉
    const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.4, r * 0.1, cx, cy, r * 1.05);
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.35, st.fill);
    g.addColorStop(1, st.ink);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = role === 'pin' ? g : st.fill;
    ctx.fill();
    ctx.save();
    ctx.clip();
    if (role !== 'pin') {
      ctx.strokeStyle = st.ink;
      ctx.globalAlpha = 0.5;
      ctx.lineWidth = Math.max(1.4, r * 0.18);
      ctx.lineCap = 'round';
      for (const k of [-0.5, 0, 0.5]) {
        ctx.beginPath();
        ctx.moveTo(cx - r, cy + k * r + r * 0.25);
        ctx.quadraticCurveTo(cx, cy + k * r - r * 0.55, cx + r, cy + k * r + r * 0.3);
        ctx.stroke();
      }
      ctx.globalAlpha = 0.4;
      ctx.beginPath();
      ctx.moveTo(cx - r * 0.3, cy - r);
      ctx.quadraticCurveTo(cx + r * 0.25, cy, cx - r * 0.2, cy + r);
      ctx.stroke();
      ctx.globalAlpha = 1;
      const hg = ctx.createRadialGradient(cx - r * 0.4, cy - r * 0.45, 0, cx - r * 0.4, cy - r * 0.45, r * 0.8);
      hg.addColorStop(0, 'rgba(255,255,255,0.7)');
      hg.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hg;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    }
    ctx.restore();
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = st.ink;
    ctx.lineWidth = Math.max(2, r * 0.2);
    ctx.stroke();
    // しるし（色だけに頼らない）
    ctx.strokeStyle = '#fff';
    ctx.fillStyle = '#fff';
    ctx.lineWidth = Math.max(1.8, r * 0.17);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const k = r * 0.5;
    if (role === 'pin') {
      ctx.strokeStyle = '#4b5563';
      ctx.lineWidth = Math.max(2, r * 0.2);
      ctx.beginPath();
      ctx.moveTo(cx - k, cy);
      ctx.lineTo(cx + k, cy);
      ctx.moveTo(cx, cy - k);
      ctx.lineTo(cx, cy + k);
      ctx.stroke();
    } else if (role === 'twin') {
      ctx.beginPath();
      ctx.moveTo(cx - k, cy - k * 0.45);
      ctx.lineTo(cx + k, cy - k * 0.45);
      ctx.moveTo(cx - k, cy + k * 0.45);
      ctx.lineTo(cx + k, cy + k * 0.45);
      ctx.stroke();
    } else if (role === 'mirror') {
      ctx.beginPath();
      ctx.moveTo(cx, cy - k * 1.05);
      ctx.lineTo(cx + k * 0.95, cy);
      ctx.lineTo(cx, cy + k * 1.05);
      ctx.lineTo(cx - k * 0.95, cy);
      ctx.closePath();
      ctx.stroke();
    } else if (role === 'rail') {
      const a = (C.roles[v] as { a: number }).a;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const e = k * 1.15;
      ctx.beginPath();
      ctx.moveTo(cx - c * e, cy - s * e);
      ctx.lineTo(cx + c * e, cy + s * e);
      for (const sg of [-1, 1]) {
        const tx = cx + c * e * sg;
        const ty = cy + s * e * sg;
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - sg * (c * 0.55 - s * 0.45) * k, ty - sg * (s * 0.55 + c * 0.45) * k);
        ctx.moveTo(tx, ty);
        ctx.lineTo(tx - sg * (c * 0.55 + s * 0.45) * k, ty - sg * (s * 0.55 - c * 0.45) * k);
      }
      ctx.stroke();
    } else if (role === 'ring') {
      ctx.beginPath();
      ctx.arc(cx, cy, k * 0.9, -Math.PI * 0.2, Math.PI * 1.35);
      ctx.stroke();
      const ax = cx + Math.cos(-Math.PI * 0.2) * k * 0.9;
      const ay = cy + Math.sin(-Math.PI * 0.2) * k * 0.9;
      ctx.beginPath();
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - k * 0.55, ay - k * 0.1);
      ctx.moveTo(ax, ay);
      ctx.lineTo(ax - k * 0.05, ay + k * 0.55);
      ctx.stroke();
    }
    if (gv === v && started) {
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(145,121,209,0.7)';
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }
  };

  const drawHint = (now: number): void => {
    if (!hintState) return;
    const a = noMotion ? 0.9 : 0.65 + 0.35 * Math.sin(now / 170);
    for (const { v, to } of hintState.h.moves) {
      const p = pos[v]!;
      const tx = X(to);
      const ty = Y(to);
      ctx.save();
      ctx.globalAlpha = a;
      ctx.fillStyle = 'rgba(255,157,46,0.2)';
      ctx.strokeStyle = '#ff9d2e';
      ctx.lineWidth = 3;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.arc(tx, ty, R * 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.setLineDash([]);
      // やじるし（いまの場所 → 行き先）
      const dx = tx - X(p);
      const dy = ty - Y(p);
      const len = Math.hypot(dx, dy);
      if (len > R * 3) {
        const ux = dx / len;
        const uy = dy / len;
        const sx = X(p) + ux * (R + 4);
        const sy = Y(p) + uy * (R + 4);
        const ex = tx - ux * (R * 1.35 + 3);
        const ey = ty - uy * (R * 1.35 + 3);
        ctx.strokeStyle = '#ff9d2e';
        ctx.lineWidth = 3.4;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - ux * 9 + uy * 6, ey - uy * 9 - ux * 6);
        ctx.moveTo(ex, ey);
        ctx.lineTo(ex - ux * 9 - uy * 6, ey - uy * 9 + ux * 6);
        ctx.stroke();
      }
      // 動かす玉の輪
      ctx.beginPath();
      ctx.arc(X(p), Y(p), R + 6, 0, Math.PI * 2);
      ctx.strokeStyle = '#ff9d2e';
      ctx.lineWidth = 3;
      ctx.stroke();
      ctx.restore();
    }
  };

  const drawSparks = (): void => {
    for (const s of sparks) {
      ctx.globalAlpha = Math.max(0, Math.min(1, s.life));
      ctx.fillStyle = s.color;
      ctx.beginPath();
      for (let i = 0; i < 8; i++) {
        const rr = i % 2 === 0 ? 5 : 2;
        const aa = (i * Math.PI) / 4 - Math.PI / 2;
        ctx.lineTo(s.x + Math.cos(aa) * rr, s.y + Math.sin(aa) * rr);
      }
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  };

  const needAnim = (now: number): boolean =>
    dirty || (!noMotion && (an.count > 0 || !!hintState)) || sparks.length > 0 || (!!bump && now - bump.t0 < 340) || (cleared && now - winT0 < 1200);

  const frame = (now: number): void => {
    raf = 0;
    if (disposed) return;
    if (sparks.length) {
      sparks = sparks.filter((s) => s.life > 0);
      for (const s of sparks) {
        s.x += s.vx;
        s.y += s.vy;
        s.vy += 0.12;
        s.life -= 0.022;
      }
    }
    if (needAnim(now)) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, S, S * H);
      drawGuides(now);
      drawEdges(now);
      for (let v = 0; v < n; v++) if (!(started && gv === v)) drawBall(v, now, false);
      if (started && gv >= 0) drawBall(gv, now, true);
      drawHint(now);
      drawSparks();
      dirty = false;
    }
    raf = requestAnimationFrame(frame);
  };

  // ---- 操作 ----
  const clearHint = (): void => {
    if (!hintState) return;
    hintState = null;
    dirty = true;
  };
  const toLocal = (ev: PointerEvent): Pt => {
    const r = canvas.getBoundingClientRect();
    const k = S / r.width;
    return { x: (ev.clientX - r.left) * k, y: (ev.clientY - r.top) * k };
  };
  /**
   * 指の近くの玉を選ぶ（半径 hitR 以内で いちばん近いもの）。
   * くぎは動かせないので、動かせる玉が範囲内にいるときは そちらを優先する（くぎのそばの玉をつかみ損ねない）。
   */
  const pick = (lp: Pt): number => {
    let best = -1;
    let bd = hitR;
    let pin = -1;
    let pd = hitR;
    for (let v = 0; v < n; v++) {
      const d = Math.hypot(pos[v]!.x * S - lp.x, pos[v]!.y * S - lp.y);
      if (roleOf(v) === 'pin') {
        if (d < pd) (pd = d), (pin = v);
      } else if (d < bd) {
        bd = d;
        best = v;
      }
    }
    return best >= 0 ? best : pin;
  };

  const win = (): void => {
    cleared = true;
    gid = -1;
    started = false;
    gv = -1;
    boardEl.classList.remove('grabbing');
    clearHint();
    window.clearTimeout(noteTimer);
    setMsg('');
    const s = deps.store.record(level.id, moveCount(), level.par);
    refresh();
    sfx.clear();
    winT0 = performance.now();
    if (!noMotion) {
      const cols = ['#ffc27a', '#86d9cc', '#9dbcf3', '#f4a6b8', '#f3d878', '#a8de9a'];
      for (let v = 0; v < n; v++)
        for (let k = 0; k < 2; k++)
          sparks.push({ x: X(pos[v]!), y: Y(pos[v]!), vx: (Math.random() - 0.5) * 3.4, vy: -1.2 - Math.random() * 2.4, life: 1 + Math.random() * 0.4, color: cols[(v + k) % cols.length]! });
    }
    dirty = true;
    srEl.textContent = 'ほどけた！';
    overlayTimer = window.setTimeout(() => {
      if (disposed) return;
      q('.message-stars').innerHTML = stars(s);
      const m = moveCount();
      q('.message-sub').textContent = `${m} 手（目安 ${level.par} 手）`;
      q('.game-message').hidden = false;
    }, noMotion ? 250 : 1000);
  };

  const onDown = (ev: PointerEvent): void => {
    if (cleared || gid >= 0 || (ev.pointerType === 'mouse' && ev.button !== 0)) return;
    const lp = toLocal(ev);
    const v = pick(lp);
    if (v < 0) return;
    if (roleOf(v) === 'pin') {
      bump = { v, t0: performance.now() };
      dirty = true;
      sfx.bump();
      setMsg('くぎは動かせないよ', true, 1800);
      return;
    }
    gid = ev.pointerId;
    gv = v;
    started = false;
    downX = ev.clientX;
    downY = ev.clientY;
    grabPos = { ...pos[v]! };
    before = pos.map((p) => ({ ...p }));
    lastCount = an.count;
    try {
      canvas.setPointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
    ev.preventDefault();
  };
  const onMove = (ev: PointerEvent): void => {
    if (ev.pointerId !== gid || cleared) return;
    const dxp = ev.clientX - downX;
    const dyp = ev.clientY - downY;
    if (!started) {
      if (Math.hypot(dxp, dyp) < DRAG_START) return;
      started = true;
      clearHint();
      boardEl.classList.add('grabbing');
      sfx.grab();
    }
    const k = S / canvas.getBoundingClientRect().width;
    dragTo(C, pos, gv, { x: grabPos.x + (dxp * k) / S, y: grabPos.y + (dyp * k) / S });
    reanalyze();
    if (an.count !== lastCount) {
      if (an.count < lastCount) sfx.better(lastCount - an.count);
      else sfx.worse();
      lastCount = an.count;
    }
    if (an.count === 0) {
      history.push(before);
      refresh();
      persist();
      win();
    }
  };
  const endDrag = (ev: PointerEvent): void => {
    if (ev.pointerId !== gid) return;
    gid = -1;
    boardEl.classList.remove('grabbing');
    const moved = started;
    started = false;
    gv = -1;
    dirty = true;
    try {
      canvas.releasePointerCapture(ev.pointerId);
    } catch {
      /* 無視 */
    }
    if (!moved || cleared) return;
    // 動かしたぶんだけ 1 手
    if (before.some((p, i) => dist(p, pos[i]!) > 1e-6)) {
      history.push(before);
      stash = null;
      sfx.drop();
      refresh();
      persist();
    }
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('lostpointercapture', endDrag);
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());
  // iOS Safari はピンチ（gesture*）と touch-action の扱いが別。盤の上のピンチ・ダブルタップ拡大を止める
  const stopGesture = (ev: Event): void => ev.preventDefault();
  for (const t of ['gesturestart', 'gesturechange', 'gestureend']) root.addEventListener(t, stopGesture);

  const doHint = (): void => {
    if (cleared) return;
    const h = getHint(C, pos);
    sfx.hint();
    if (!h) return;
    hintState = { h, t0: performance.now() };
    dirty = true;
    const names = h.moves.length > 1 ? 'この玉たち' : 'この玉';
    setMsg(`ヒント: ${names}を点線の場所へ`, true, 3000);
    srEl.textContent = `ヒント: ${names}を点線の場所へドラッグ`;
  };
  const doUndo = (): void => {
    if (cleared || started) return;
    clearHint();
    if (history.length) {
      pos = history.pop()!;
    } else if (stash) {
      pos = stash.pos;
      history = stash.history;
      baseMoves = stash.base;
      stash = null;
    } else return;
    sfx.back();
    reanalyze();
    lastCount = an.count;
    refresh();
    persist();
  };
  const doReset = (): void => {
    if (cleared || started || moveCount() === 0) return;
    clearHint();
    stash = { pos, history, base: baseMoves };
    pos = C.init.map((p) => ({ ...p }));
    history = [];
    baseMoves = 0;
    sfx.back();
    reanalyze();
    refresh();
    persist();
  };

  // ---- 途中からの再開 ----
  const restore = (): void => {
    const s = deps.store.progress(level.id);
    if (!s) return;
    if (s.p.length !== n * 2 || s.m < 1 || s.m > 999 || s.p.some((v) => typeof v !== 'number' || !Number.isFinite(v))) return deps.store.dropSave(level.id);
    const p: Pt[] = [];
    for (let i = 0; i < n; i++) p.push({ x: s.p[i * 2]!, y: s.p[i * 2 + 1]! });
    if (!satisfies(C, p, 3e-4) || analyze(C.edges, p).count === 0) return deps.store.dropSave(level.id);
    pos = p;
    baseMoves = s.m;
  };

  const onClick = (ev: Event): void => {
    const t = ev.target as HTMLElement;
    if (t.closest('.back-btn')) deps.go({ screen: 'select' });
    else if (t.closest('.help-btn')) openHelpSheet();
    else if (t.closest('.settings-btn')) openSettingsSheet();
    else if (t.closest('.undo-btn')) doUndo();
    else if (t.closest('.retry-btn')) doReset();
    else if (t.closest('.hint-btn')) doHint();
    else if (t.closest('.next-btn') && next) deps.go({ screen: 'play', levelId: next });
    else if (t.closest('.again-btn')) {
      deps.store.dropSave(level.id);
      deps.go({ screen: 'play', levelId: level.id });
    } else if (t.closest('.select-btn')) deps.go({ screen: 'select' });
  };
  root.addEventListener('click', onClick);
  const onKey = (ev: KeyboardEvent): void => {
    if (ev.metaKey || ev.ctrlKey || ev.altKey) return;
    if (document.querySelector('.overlay:not([hidden])')) return;
    if (ev.key === 'z') doUndo();
    else if (ev.key === 'h') doHint();
  };
  document.addEventListener('keydown', onKey);

  restore();
  reanalyze();
  lastCount = an.count;
  layout();
  setMsg(baseMsg());
  refresh();
  const ro = new ResizeObserver(() => layout());
  ro.observe(boardWrap);
  raf = requestAnimationFrame(frame);

  // 画面の確認用（?debug で盤の状態を読める）
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as Record<string, unknown>).__game = {
      level,
      state: () => ({ pos: pos.map((p) => ({ ...p })), moves: moveCount(), cleared, count: an.count }),
      layout: () => ({ S, R, hitR, dpr }),
      /** 玉 v の画面上の座標（clientX/Y） */
      screen: (v: number) => {
        const r = canvas.getBoundingClientRect();
        return { x: r.left + pos[v]!.x * r.width, y: r.top + pos[v]!.y * r.width };
      },
      /** 解の位置 v の画面上の座標 */
      screenAt: (p: Pt) => {
        const r = canvas.getBoundingClientRect();
        return { x: r.left + p.x * r.width, y: r.top + p.y * r.width };
      },
      hint: () => getHint(C, pos),
      roles: C.roles,
      sol: C.sol,
      starsOf,
      M,
    };
  }

  return () => {
    disposed = true;
    if (raf) cancelAnimationFrame(raf);
    ro.disconnect();
    window.clearTimeout(noteTimer);
    window.clearTimeout(overlayTimer);
    root.removeEventListener('click', onClick);
    for (const t of ['gesturestart', 'gesturechange', 'gestureend']) root.removeEventListener(t, stopGesture);
    document.removeEventListener('keydown', onKey);
  };
}
