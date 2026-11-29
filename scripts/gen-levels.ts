// 面の生成。  node --experimental-strip-types scripts/gen-levels.ts [--stats]
//
// 作り方（決定的: 面番号と試行番号 → 種）
//  1. 点をでこぼこなく散らし（best-candidate）、ドロネー三角形分割を作る = 平面グラフ（直線の交差ゼロの配置 = 解 T が先にある）
//  2. 辺を間引いて密度を決める（つながりは保つ）。解 T は余裕つき（EPS_GEN）で交差ゼロ
//  3. しかけ（くぎ・ふたご・かがみ・レール・わっか・ひも）を点に割り当てる。くぎは T の場所に打つ。ほかも T が必ずしばりを満たす
//  4. 動かす単位のうち一部を、しばりの範囲でめちゃくちゃな場所へ動かす = はじめの配置（しばりは満たす。T へは必ず戻せる）
//  5. 交差数が前の面より多く・par が前の面以上（ワールド内で単調）になる候補のうち、par が k の 65% に最も近いものを選ぶ（同点なら交差が少ないもの）
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { EPS_GEN, H, M, analyze, countCross, dist, type Edge, type Pt } from '../src/geom.ts';
import { WORLD_CONF, compile, dragTo, parUpper, railRange, satisfies, unitAtSol, type LevelDef, type RoleDef } from '../src/logic.ts';
import { hash2, mulberry32 } from '../src/rng.ts';

const LO = M;
const HI = 1 - M;
const HY = H - M;

export interface Spec {
  n: number;
  /** 辺の密度 0（木）〜 1（三角形分割そのまま） */
  frac: number;
  /** 動かして乱す単位の数（上限は動かせる単位の数） */
  k: number;
  pins: number;
  twins: number;
  mirrors: number;
  rails: number;
  rings: number;
  leashes: number;
  /** その世界で初めて出るしかけの単位を 1 つは必ず動かす */
  teach: keyof Pick<Spec, 'twins' | 'mirrors' | 'rails' | 'rings' | 'leashes'> | null;
}

const N_TABLE = [
  [5, 5, 6, 6, 7],
  [7, 8, 8, 9, 10],
  [9, 10, 11, 12, 12],
  [10, 11, 12, 13, 14],
  [12, 13, 14, 15, 16],
  [14, 15, 16, 17, 18],
  [16, 18, 19, 20, 22],
  [20, 22, 25, 27, 30],
];
const K_TABLE = [
  [2, 2, 3, 3, 4],
  [3, 3, 4, 4, 5],
  [4, 4, 5, 6, 6],
  [5, 5, 6, 7, 8],
  [6, 6, 7, 8, 9],
  [8, 9, 9, 10, 11],
  [8, 9, 10, 11, 12],
  [10, 11, 13, 14, 16],
];
const ROLE_TABLE: Record<number, number[]> = {
  1: [1, 2, 2, 3, 3], // pins
  2: [1, 1, 2, 2, 3], // twins
  3: [2, 2, 3, 4, 5], // rails
  4: [1, 1, 2, 2, 3], // mirrors
  5: [3, 3, 4, 5, 6], // leashes
  6: [3, 3, 4, 5, 6], // rings
};

export function specOf(idx: number): Spec {
  const w = Math.floor(idx / 5);
  const j = idx % 5;
  const s: Spec = {
    n: N_TABLE[w]![j]!,
    frac: 0.5 + 0.3 * (idx / 39),
    k: K_TABLE[w]![j]!,
    pins: 0,
    twins: 0,
    mirrors: 0,
    rails: 0,
    rings: 0,
    leashes: 0,
    teach: null,
  };
  const r = ROLE_TABLE[w]?.[j] ?? 0;
  if (w === 1) s.pins = r;
  if (w === 2) (s.twins = r), (s.teach = 'twins');
  if (w === 3) (s.rails = r), (s.teach = 'rails');
  if (w === 4) (s.mirrors = r), (s.teach = 'mirrors');
  if (w === 5) (s.leashes = r), (s.teach = 'leashes');
  if (w === 6) (s.rings = r), (s.teach = 'rings');
  if (w === 7) {
    const k = [0, 1, 2, 3, 4][j]!;
    s.pins = 2 + (k >= 2 ? 1 : 0);
    s.twins = 1 + (k >= 3 ? 1 : 0);
    s.mirrors = 1 + (k >= 2 ? 1 : 0);
    s.rails = 2 + (k >= 3 ? 1 : 0);
    s.rings = 2 + (k >= 1 ? 1 : 0);
    s.leashes = 2 + (k >= 4 ? 1 : 0);
  }
  return s;
}

// ---- 平面グラフ ----
function scatter(n: number, rnd: () => number): Pt[] {
  const pts: Pt[] = [];
  const a = 0.1;
  const b = 0.9;
  for (let i = 0; i < n; i++) {
    let best: Pt | null = null;
    let bd = -1;
    for (let k = 0; k < 28; k++) {
      const p = { x: a + rnd() * (b - a), y: a + rnd() * (b + (H - 1) - a) };
      let d = Infinity;
      for (const q of pts) d = Math.min(d, dist(p, q));
      if (d > bd) (bd = d), (best = p);
    }
    pts.push(best!);
  }
  return pts;
}

/** ドロネー三角形分割（総当たり。n ≤ 30 なので十分）の辺 */
function delaunayEdges(P: Pt[]): Edge[] {
  const n = P.length;
  const set = new Set<number>();
  const key = (a: number, b: number): number => (a < b ? a * 64 + b : b * 64 + a);
  for (let i = 0; i < n; i++)
    for (let j = i + 1; j < n; j++)
      for (let k = j + 1; k < n; k++) {
        const a = P[i]!;
        const b = P[j]!;
        const c = P[k]!;
        const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
        if (Math.abs(d) < 1e-9) continue;
        const ux = ((a.x ** 2 + a.y ** 2) * (b.y - c.y) + (b.x ** 2 + b.y ** 2) * (c.y - a.y) + (c.x ** 2 + c.y ** 2) * (a.y - b.y)) / d;
        const uy = ((a.x ** 2 + a.y ** 2) * (c.x - b.x) + (b.x ** 2 + b.y ** 2) * (a.x - c.x) + (c.x ** 2 + c.y ** 2) * (b.x - a.x)) / d;
        const r2 = (a.x - ux) ** 2 + (a.y - uy) ** 2;
        let empty = true;
        for (let m = 0; m < n && empty; m++) {
          if (m === i || m === j || m === k) continue;
          if ((P[m]!.x - ux) ** 2 + (P[m]!.y - uy) ** 2 < r2 - 1e-9) empty = false;
        }
        if (empty) {
          set.add(key(i, j));
          set.add(key(j, k));
          set.add(key(i, k));
        }
      }
  return [...set].sort((x, y) => x - y).map((v) => [Math.floor(v / 64), v % 64] as Edge);
}

function connected(n: number, edges: Edge[]): boolean {
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) (adj[a]!.push(b), adj[b]!.push(a));
  const seen = new Array<boolean>(n).fill(false);
  const st = [0];
  seen[0] = true;
  let c = 1;
  while (st.length) {
    const v = st.pop()!;
    for (const w of adj[v]!) if (!seen[w]) (seen[w] = true, c++, st.push(w));
  }
  return c === n;
}

/** 木と全辺のあいだの密度 frac になるよう、つながりを保ったまま辺を間引く（葉はなるべく作らない） */
function thin(n: number, full: Edge[], frac: number, rnd: () => number): Edge[] {
  const target = Math.round(n - 1 + frac * (full.length - (n - 1)));
  let edges = full.slice();
  const order = edges.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  const deg = new Array<number>(n).fill(0);
  for (const [a, b] of edges) (deg[a]!++, deg[b]!++);
  for (const pass of [2, 1]) {
    for (const ei of order) {
      if (edges.length <= target) break;
      const e = full[ei]!;
      if (!edges.includes(e)) continue;
      if (deg[e[0]]! <= pass || deg[e[1]]! <= pass) continue;
      const rest = edges.filter((x) => x !== e);
      if (!connected(n, rest)) continue;
      edges = rest;
      deg[e[0]]!--;
      deg[e[1]]!--;
    }
  }
  return edges;
}

// ---- しかけの割り当て ----
interface Built {
  roles: RoleDef[];
  /** ふたご・かがみ・… の「教える単位」の先頭の点 */
  teachV: number | null;
}

function assignRoles(n: number, edges: Edge[], T: Pt[], s: Spec, rnd: () => number): Built | null {
  const roles: RoleDef[] = new Array<RoleDef>(n).fill(null);
  const free = (v: number): boolean => roles[v] === null;
  const pick = (): number => {
    const c: number[] = [];
    for (let v = 0; v < n; v++) if (free(v)) c.push(v);
    return c.length ? c[Math.floor(rnd() * c.length)]! : -1;
  };
  let teachV: number | null = null;
  const teachNow = (key: Spec['teach'], v: number): void => {
    if (s.teach === key && teachV === null) teachV = v;
  };
  let g = 0;
  // くぎ
  for (let i = 0; i < s.pins; i++) {
    const v = pick();
    if (v < 0) return null;
    roles[v] = { t: 'pin' };
  }
  // ふたご: つながった 2 点（長さが短めのもの）
  for (let i = 0; i < s.twins; i++) {
    let done = false;
    for (let tr = 0; tr < 60 && !done; tr++) {
      const e = edges[Math.floor(rnd() * edges.length)]!;
      const [a, b] = e;
      if (!free(a) || !free(b)) continue;
      const ox = Math.abs(T[b]!.x - T[a]!.x);
      const oy = Math.abs(T[b]!.y - T[a]!.y);
      if (HI - LO - ox < 0.3 || HY - LO - oy < 0.3) continue;
      roles[a] = { t: 'twin', g };
      roles[b] = { t: 'twin', g };
      g++;
      teachNow('twins', a);
      done = true;
    }
    if (!done) return null;
  }
  // かがみ: 離れた 2 点。動ける範囲に余裕があること
  g = 0;
  for (let i = 0; i < s.mirrors; i++) {
    let done = false;
    for (let tr = 0; tr < 120 && !done; tr++) {
      const a = pick();
      const b = pick();
      if (a < 0 || b < 0 || a === b) continue;
      if (dist(T[a]!, T[b]!) < 0.25) continue;
      const sx = T[a]!.x + T[b]!.x;
      const sy = T[a]!.y + T[b]!.y;
      const wx = Math.min(HI, sx - LO) - Math.max(LO, sx - HI);
      const wy = Math.min(HY, sy - LO) - Math.max(LO, sy - HY);
      if (wx < 0.3 || wy < 0.3) continue;
      roles[a] = { t: 'mirror', g };
      roles[b] = { t: 'mirror', g };
      g++;
      teachNow('mirrors', a);
      done = true;
    }
    if (!done) return null;
  }
  // レール
  for (let i = 0; i < s.rails; i++) {
    let done = false;
    for (let tr = 0; tr < 60 && !done; tr++) {
      const v = pick();
      if (v < 0) return null;
      const a = (Math.floor(rnd() * 4) * Math.PI) / 4;
      const [lo, hi] = railRange(T[v]!, a);
      if (hi - lo < 0.4) continue;
      roles[v] = { t: 'rail', a };
      teachNow('rails', v);
      done = true;
    }
    if (!done) return null;
  }
  // わっか
  for (let i = 0; i < s.rings; i++) {
    let done = false;
    for (let tr = 0; tr < 80 && !done; tr++) {
      const v = pick();
      if (v < 0) return null;
      const r = 0.1 + rnd() * 0.08;
      const th = rnd() * Math.PI * 2;
      const cx = T[v]!.x - r * Math.cos(th);
      const cy = T[v]!.y - r * Math.sin(th);
      if (cx - r < LO || cx + r > HI || cy - r < LO || cy + r > HY) continue;
      roles[v] = { t: 'ring', cx: round(cx), cy: round(cy), r: round(r) };
      teachNow('rings', v);
      done = true;
    }
    if (!done) return null;
  }
  // ひも
  for (let i = 0; i < s.leashes; i++) {
    let done = false;
    for (let tr = 0; tr < 80 && !done; tr++) {
      const v = pick();
      if (v < 0) return null;
      const r = 0.11 + rnd() * 0.08; // 円は小さめ・解は円の端寄り（大きな円は、でたらめでも解の近くに散ってしまい W5 より易しくなった。KH-3）
      const off = rnd() * 0.8 * r;
      const th = rnd() * Math.PI * 2;
      const cx = T[v]!.x - off * Math.cos(th);
      const cy = T[v]!.y - off * Math.sin(th);
      if (cx - r < LO || cx + r > HI || cy - r < LO || cy + r > HY) continue;
      roles[v] = { t: 'leash', cx: round(cx), cy: round(cy), r: round(r) };
      teachNow('leashes', v);
      done = true;
    }
    if (!done) return null;
  }
  return { roles, teachV };
}

const round = (v: number): number => Math.round(v * 10000) / 10000;

/**
 * しばりの範囲でランダムな場所へ（ひとつの単位）。radius を渡すと、解の場所からその距離以内に限る（面の生成用。
 * 盤じゅうに散らすと毛糸が団子になって読めないので、生成では近場に散らす。audit のでたらめ操作は radius なし = 盤ぜんぶ）。
 */
export function randomPlace(C: ReturnType<typeof compile>, pos: Pt[], u: number, rnd: () => number, radius = Infinity): void {
  const v = C.units[u]![0]!;
  const r = C.roles[v] ?? null;
  const T = C.sol;
  const near = (): Pt => {
    if (!Number.isFinite(radius)) return { x: LO + rnd() * (HI - LO), y: LO + rnd() * (HY - LO) };
    const th = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * radius;
    return { x: T[v]!.x + Math.cos(th) * d, y: T[v]!.y + Math.sin(th) * d };
  };
  if (!r || r.t === 'twin' || r.t === 'mirror') {
    dragTo(C, pos, v, near()); // 範囲の外は端に寄せる
  } else if (r.t === 'rail') {
    let [lo, hi] = railRange(T[v]!, r.a);
    lo = Math.max(lo, -radius);
    hi = Math.min(hi, radius);
    const t = lo + rnd() * (hi - lo);
    dragTo(C, pos, v, { x: T[v]!.x + Math.cos(r.a) * t, y: T[v]!.y + Math.sin(r.a) * t });
  } else if (r.t === 'ring') {
    const th = rnd() * Math.PI * 2;
    dragTo(C, pos, v, { x: r.cx + Math.cos(th) * r.r, y: r.cy + Math.sin(th) * r.r });
  } else if (r.t === 'leash') {
    const th = rnd() * Math.PI * 2;
    const d = Math.sqrt(rnd()) * r.r;
    dragTo(C, pos, v, { x: r.cx + Math.cos(th) * d, y: r.cy + Math.sin(th) * d });
  }
}

export interface Cand {
  def: LevelDef;
  cross0: number;
}

export function attempt(idx: number, att: number, s: Spec): Cand | null {
  const rnd = mulberry32(hash2(idx + 1, att));
  const P = scatter(s.n, rnd);
  const full = delaunayEdges(P);
  const edges = thin(s.n, full, s.frac, rnd);
  const T = P.map((p) => ({ x: round(p.x), y: round(p.y) }));
  if (analyze(edges, T, EPS_GEN).count !== 0) return null; // 細すぎる三角形など
  const built = assignRoles(s.n, edges, T, s, rnd);
  if (!built) return null;
  const def: LevelDef = {
    id: '',
    n: s.n,
    edges,
    sol: T.map((p) => [p.x, p.y]),
    init: T.map((p) => [p.x, p.y]),
    roles: built.roles,
    par: 0,
    cross0: 0,
  };
  const C = compile(def);
  // 動かす単位を選ぶ
  const freeUnits = C.units.map((_, u) => u);
  const k = Math.max(1, Math.min(freeUnits.length, s.k));
  const chosen = new Set<number>();
  if (built.teachV !== null) chosen.add(C.unitOf[built.teachV]!);
  const order = freeUnits.slice();
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  for (const u of order) {
    if (chosen.size >= k) break;
    chosen.add(u);
  }
  const pos = T.slice();
  for (const u of chosen) {
    for (let tr = 0; tr < 12; tr++) {
      randomPlace(C, pos, u, rnd, 0.5 - 0.1 * (idx / 39));
      if (dist(pos[C.units[u]![0]!]!, T[C.units[u]![0]!]!) > 0.16) break;
    }
  }
  for (const u of chosen) if (unitAtSol(C, pos, u)) return null;
  const rp = pos.map((p) => ({ x: round(p.x), y: round(p.y) }));
  // 丸めたあとも、しばりを守っているか（丸めでずれるのは 1e-4 以下。角度・円は許容を少しゆるめる）
  def.init = rp.map((p) => [p.x, p.y]);
  const C2 = compile(def);
  if (!satisfies(C2, C2.init, 3e-4)) return null;
  const cross0 = countCross(edges, C2.init);
  if (cross0 === 0) return null;
  // くぎのある面は、くぎにつながった毛糸が交差のなかにいること（くぎを動かそうとしてしまう場面を作る）
  if (s.pins > 0) {
    const bad = analyze(edges, C2.init).bad;
    if (!edges.some((e, i) => bad[i] && (C2.roles[e[0]]?.t === 'pin' || C2.roles[e[1]]?.t === 'pin'))) return null;
  }
  return { def, cross0 };
}

export interface BuiltLevel extends LevelDef {
  attempt: number;
}

/** 全 40 面。ワールド内で 点数・交差数（増える）・par（減らない）が単調になる候補のうち、par が k の 65% に最も近いものを選ぶ（同点なら交差が少ないもの）。 */
export function buildAll(log = false, only: number[] = [0, 1, 2, 3, 4, 5, 6, 7]): BuiltLevel[][] {
  const worlds: BuiltLevel[][] = [];
  for (let w = 0; w < 8; w++) {
    if (!only.includes(w)) {
      worlds.push([]);
      continue;
    }
    const levels: BuiltLevel[] = [];
    let prevCross = 0;
    let prevPar = 0;
    let prevE = 0;
    for (let j = 0; j < 5; j++) {
      const idx = w * 5 + j;
      const s = specOf(idx);
      let best: { c: Cand; att: number; par: number; score: number } | null = null;
      let valid = 0;
      for (let att = 0; att < 6000 && valid < 24; att++) {
        const c = attempt(idx, att, s);
        if (!c) continue;
        if (c.cross0 < prevCross + (j > 0 ? 1 : 0) || c.def.edges.length < prevE) continue;
        const C = compile(c.def);
        const par = parUpper(C).par;
        if (par < prevPar) continue;
        valid++;
        const score = Math.abs(par - Math.round(0.65 * s.k)) + c.cross0 * 0.001;
        if (!best || score < best.score) best = { c, att, par, score };
      }
      if (!best) throw new Error(`面 ${w + 1}-${j + 1} を作れなかった`);
      const lv: BuiltLevel = { ...best.c.def, id: `${w + 1}-${j + 1}`, par: best.par, cross0: best.c.cross0, attempt: best.att };
      levels.push(lv);
      prevCross = lv.cross0;
      prevPar = lv.par;
      prevE = lv.edges.length;
      if (log) console.log(lv.id, 'n', lv.n, 'E', lv.edges.length, 'cross', lv.cross0, 'par', lv.par, 'att', best.att, 'valid', valid);
    }
    worlds.push(levels);
  }
  return worlds;
}

export function toJson(worlds: BuiltLevel[][]): string {
  const out = worlds.map((lv, i) => ({
    name: WORLD_CONF[i]!.name,
    levels: lv.map(({ attempt: _a, ...rest }) => rest),
  }));
  return JSON.stringify(out);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const worlds = buildAll(true);
  writeFileSync(new URL('../src/levels.json', import.meta.url), toJson(worlds));
  console.log('src/levels.json を書きました');
}
