// けいとほどき: 面のデータ・点の動かし方（しばり）・ヒント・★。
// 画面と生成器と audit が同じものを使う。乱数は持たない（決定的）。
import { H, M, analyze, countCross, dist, edgePairHit, type Edge, type Pt } from './geom.ts';
import { mulberry32 } from './rng.ts';

/** 点ごとのしばり。null = じゆうに動かせる点。 */
export type RoleDef =
  | null
  | { t: 'pin' } // くぎ: 動かせない
  | { t: 'twin'; g: number } // ふたご: 同じ向きに同じだけ一緒に動く
  | { t: 'mirror'; g: number } // かがみ: 逆向きに同じだけ動く（中心は動かない）
  | { t: 'rail'; a: number } // レール: 角度 a の直線の上だけ
  | { t: 'ring'; cx: number; cy: number; r: number } // わっか: 円の上だけ
  | { t: 'leash'; cx: number; cy: number; r: number }; // ひも: 円の中だけ

export interface LevelDef {
  id: string;
  n: number;
  edges: Edge[];
  /** 交差ゼロの配置（正解の 1 つ。くぎはここと同じ場所に打ってある） */
  sol: [number, number][];
  /** はじめの配置 */
  init: [number, number][];
  roles: RoleDef[];
  /** 点を動かす回数の上界（解の配置へ 1 つずつ移す手数の最小） */
  par: number;
  /** はじめの交差の数 */
  cross0: number;
}

export interface WorldConf {
  name: string;
  teach: string;
}
export const WORLD_CONF: WorldConf[] = [
  { name: 'ほどく', teach: '毛糸玉を ドラッグして、毛糸が まじわらないように ほどこう' },
  { name: 'くぎ', teach: 'くぎで とまった玉は うごかせない。まわりを うごかして ほどこう' },
  { name: 'ふたご', teach: '同じ色の ふたごは いっしょに うごく（同じ向きに、同じだけ）' },
  { name: 'レール', teach: '線の入った玉は レールの上だけ すべる' },
  { name: 'かがみ', teach: '◇の玉は ペア。まん中を はさんで 逆向きに うごく' },
  { name: 'くいとひも', teach: 'ひもの玉は 点線の円の中から 出られない' },
  { name: 'わっか', teach: 'わっかの玉は 輪の上を ぐるっと まわるだけ' },
  { name: 'ミックス', teach: 'ぜんぶの しかけが まざる。ヒントは「この玉を ここへ」' },
];

const BOX_LO = M;
const BOX_HI = 1 - M;
const BOX_HY = H - M;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

export interface Compiled {
  def: LevelDef;
  n: number;
  edges: Edge[];
  sol: Pt[];
  init: Pt[];
  roles: RoleDef[];
  /** 動かす単位（ふたご・かがみは 1 組で 1 単位）。くぎは入らない */
  units: number[][];
  /** 点 → 単位の番号（くぎは -1） */
  unitOf: number[];
}

export function compile(def: LevelDef): Compiled {
  const sol = def.sol.map(([x, y]) => ({ x, y }));
  const init = def.init.map(([x, y]) => ({ x, y }));
  const units: number[][] = [];
  const unitOf: number[] = new Array<number>(def.n).fill(-1);
  const gUnit = new Map<string, number>();
  for (let v = 0; v < def.n; v++) {
    const r = def.roles[v] ?? null;
    if (r && r.t === 'pin') continue;
    if (r && (r.t === 'twin' || r.t === 'mirror')) {
      const key = `${r.t}${r.g}`;
      let u = gUnit.get(key);
      if (u === undefined) {
        u = units.length;
        units.push([]);
        gUnit.set(key, u);
      }
      units[u]!.push(v);
      unitOf[v] = u;
    } else {
      unitOf[v] = units.length;
      units.push([v]);
    }
  }
  return { def, n: def.n, edges: def.edges, sol, init, roles: def.roles, units, unitOf };
}

/** その点を p のほうへ動かす。しばりに合わせて、同じ単位の点も一緒に動かす（pos を書きかえる）。 */
export function dragTo(C: Compiled, pos: Pt[], m: number, p: Pt): void {
  const role = C.roles[m] ?? null;
  const T = C.sol;
  if (!role) {
    pos[m] = { x: clamp(p.x, BOX_LO, BOX_HI), y: clamp(p.y, BOX_LO, BOX_HY) };
    return;
  }
  switch (role.t) {
    case 'pin':
      return;
    case 'twin': {
      const mem = C.units[C.unitOf[m]!]!;
      let lx = BOX_LO;
      let hx = BOX_HI;
      let ly = BOX_LO;
      let hy = BOX_HY;
      for (const j of mem) {
        const ox = T[j]!.x - T[m]!.x;
        const oy = T[j]!.y - T[m]!.y;
        lx = Math.max(lx, BOX_LO - ox);
        hx = Math.min(hx, BOX_HI - ox);
        ly = Math.max(ly, BOX_LO - oy);
        hy = Math.min(hy, BOX_HY - oy);
      }
      const q = { x: clamp(p.x, lx, hx), y: clamp(p.y, ly, hy) };
      for (const j of mem) pos[j] = { x: q.x + T[j]!.x - T[m]!.x, y: q.y + T[j]!.y - T[m]!.y };
      return;
    }
    case 'mirror': {
      const mem = C.units[C.unitOf[m]!]!;
      const o = mem[0] === m ? mem[1]! : mem[0]!;
      const sx = T[m]!.x + T[o]!.x;
      const sy = T[m]!.y + T[o]!.y;
      const q = {
        x: clamp(p.x, Math.max(BOX_LO, sx - BOX_HI), Math.min(BOX_HI, sx - BOX_LO)),
        y: clamp(p.y, Math.max(BOX_LO, sy - BOX_HY), Math.min(BOX_HY, sy - BOX_LO)),
      };
      pos[m] = q;
      pos[o] = { x: sx - q.x, y: sy - q.y };
      return;
    }
    case 'rail': {
      const [lo, hi] = railRange(T[m]!, role.a);
      const c = Math.cos(role.a);
      const s = Math.sin(role.a);
      const t = clamp((p.x - T[m]!.x) * c + (p.y - T[m]!.y) * s, lo, hi);
      pos[m] = { x: T[m]!.x + c * t, y: T[m]!.y + s * t };
      return;
    }
    case 'ring': {
      const dx = p.x - role.cx;
      const dy = p.y - role.cy;
      const l = Math.hypot(dx, dy);
      if (l < 1e-9) return;
      pos[m] = { x: role.cx + (dx / l) * role.r, y: role.cy + (dy / l) * role.r };
      return;
    }
    case 'leash': {
      const dx = p.x - role.cx;
      const dy = p.y - role.cy;
      const l = Math.hypot(dx, dy);
      pos[m] = l > role.r ? { x: role.cx + (dx / l) * role.r, y: role.cy + (dy / l) * role.r } : { x: p.x, y: p.y };
      return;
    }
  }
}

/** レールの上で動ける範囲（解の位置 T からの符号つき距離 [lo, hi]） */
export function railRange(T: Pt, a: number): [number, number] {
  const c = Math.cos(a);
  const s = Math.sin(a);
  let lo = -Infinity;
  let hi = Infinity;
  for (const [d, o, hi0] of [[c, T.x, BOX_HI], [s, T.y, BOX_HY]] as const) {
    if (Math.abs(d) < 1e-9) continue;
    const t1 = (BOX_LO - o) / d;
    const t2 = (hi0 - o) / d;
    lo = Math.max(lo, Math.min(t1, t2));
    hi = Math.min(hi, Math.max(t1, t2));
  }
  return [lo, hi];
}

/** しばりを守っているか（audit 用） */
export function satisfies(C: Compiled, pos: Pt[], tol = 1e-6): boolean {
  const T = C.sol;
  for (let v = 0; v < C.n; v++) {
    const p = pos[v]!;
    if (p.x < BOX_LO - tol || p.x > BOX_HI + tol || p.y < BOX_LO - tol || p.y > BOX_HY + tol) return false;
    const r = C.roles[v] ?? null;
    if (!r) continue;
    if (r.t === 'pin' && dist(p, T[v]!) > tol) return false;
    if (r.t === 'rail') {
      const c = Math.cos(r.a);
      const s = Math.sin(r.a);
      if (Math.abs((p.x - T[v]!.x) * -s + (p.y - T[v]!.y) * c) > tol) return false;
    }
    if (r.t === 'ring' && Math.abs(Math.hypot(p.x - r.cx, p.y - r.cy) - r.r) > tol) return false;
    if (r.t === 'leash' && Math.hypot(p.x - r.cx, p.y - r.cy) > r.r + tol) return false;
    if (r.t === 'twin' || r.t === 'mirror') {
      const mem = C.units[C.unitOf[v]!]!;
      const a = mem[0]!;
      if (v === a) continue;
      if (r.t === 'twin') {
        const ox = T[v]!.x - T[a]!.x;
        const oy = T[v]!.y - T[a]!.y;
        if (Math.abs(p.x - pos[a]!.x - ox) > tol || Math.abs(p.y - pos[a]!.y - oy) > tol) return false;
      } else {
        const sx = T[v]!.x + T[a]!.x;
        const sy = T[v]!.y + T[a]!.y;
        if (Math.abs(p.x + pos[a]!.x - sx) > tol || Math.abs(p.y + pos[a]!.y - sy) > tol) return false;
      }
    }
  }
  return true;
}

/** 「ここ」に着いたとみなす距離 */
export const AT_TOL = 0.012;
export const unitAtSol = (C: Compiled, pos: Pt[], u: number): boolean =>
  C.units[u]!.every((v) => dist(pos[v]!, C.sol[v]!) < AT_TOL);

export interface Hint {
  unit: number;
  /** 動かす点と、行き先 */
  moves: { v: number; to: Pt }[];
}

/**
 * ヒント: 「この単位を、解の場所へ」の 1 手。
 * いまの配置から「解の場所へ移すだけ」で交差ゼロにする最少の組（minMoveSet）の中から、動かしたあとの交差が最も少なくなる単位を選ぶ。
 * 組の残りは、1 つ動かすごとに ちょうど 1 つ減る（最少なので）。だから はじめの配置から辿ると、手数は par と同じになる。
 * 探索が打ち切られたとき（ほぼ無い）は、組は上界になるだけで、毎手「解の場所にいない単位」が 1 つ減ることは変わらない。
 */
export function hint(C: Compiled, pos: Pt[]): Hint | null {
  const { set } = minMoveSet(C, pos, 3e5, 20);
  let best: Hint | null = null;
  let bestScore = Infinity;
  for (const u of set) {
    const mem = C.units[u]!;
    const next = pos.slice();
    for (const v of mem) next[v] = C.sol[v]!;
    const score = countCross(C.edges, next);
    if (score < bestScore) {
      bestScore = score;
      best = { unit: u, moves: mem.map((v) => ({ v, to: C.sol[v]! })) };
    }
  }
  return best;
}

export function applyHint(pos: Pt[], h: Hint): void {
  for (const { v, to } of h.moves) pos[v] = to;
}

/**
 * 「いまの配置から、動かす単位を解の場所へ移すだけ」で交差ゼロにする、最少の単位の組（枝刈りつき全探索）。
 * 交差の判定は毛糸 2 本ごとに決まるので、「その 2 本の端点の単位をどちらへ置くか」が決まった時点で調べて枝を切る。
 * 探索は「動かさない」を先に試し、見つかった最良より少ない組だけを探す。nodeCap を超えたら打ち切って、
 * そのときまでの最良（初期値は貪欲に外した組）を返す（exact = false）。同じ入力から同じ答え（乱数は固定の種）。
 */
export function minMoveSet(C: Compiled, pos: Pt[], nodeCap = 4e6, greedyTries = 60): { set: number[]; exact: boolean } {
  const move: number[] = [];
  for (let u = 0; u < C.units.length; u++) if (!unitAtSol(C, pos, u)) move.push(u);
  if (move.length === 0) return { set: [], exact: true };
  const cur = pos.slice();
  const ok = (set: number[]): boolean => {
    const p = pos.slice();
    for (const u of set) for (const v of C.units[u]!) p[v] = C.sol[v]!;
    return countCross(C.edges, p) === 0;
  };
  // 初期の上界: 貪欲（動かさなくても交差ゼロになる単位を、順番を変えて外していく）
  const rnd = mulberry32(0xc0ffee);
  let best = move.slice();
  for (let t = 0; t < greedyTries; t++) {
    const order = move.slice();
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [order[i], order[j]] = [order[j]!, order[i]!];
    }
    let c = move.slice();
    for (const u of order) {
      const trial = c.filter((x) => x !== u);
      if (ok(trial)) c = trial;
    }
    if (c.length < best.length) best = c;
  }
  // 毛糸の組ごとに、関わる「動かす単位」を調べる
  const rank = new Map<number, number>(); // 単位 → 順位（関わる組が多い順）
  const touch = new Map<number, number>();
  const E = C.edges.length;
  const unitsOfPair = (i: number, j: number): number[] => {
    const us: number[] = [];
    for (const v of [C.edges[i]![0], C.edges[i]![1], C.edges[j]![0], C.edges[j]![1]]) {
      const u = C.unitOf[v]!;
      if (u >= 0 && move.includes(u) && !us.includes(u)) us.push(u);
    }
    return us;
  };
  const pairs: { i: number; j: number; us: number[] }[] = [];
  for (let i = 0; i < E; i++)
    for (let j = i + 1; j < E; j++) {
      const us = unitsOfPair(i, j);
      if (!us.length) continue;
      pairs.push({ i, j, us });
      for (const u of us) touch.set(u, (touch.get(u) ?? 0) + 1);
    }
  const ord = move.slice().sort((x, y) => (touch.get(y) ?? 0) - (touch.get(x) ?? 0) || x - y);
  ord.forEach((u, k) => rank.set(u, k));
  const byLast: [number, number][][] = ord.map(() => []);
  for (const { i, j, us } of pairs) byLast[Math.max(...us.map((u) => rank.get(u)!))]!.push([i, j]);
  let nodes = 0;
  let capped = false;
  const chosen: number[] = [];
  const dfs = (d: number): void => {
    if (capped) return;
    if (++nodes > nodeCap) {
      capped = true;
      return;
    }
    if (d === ord.length) {
      if (chosen.length < best.length) best = chosen.slice();
      return;
    }
    const u = ord[d]!;
    for (const mv of [false, true]) {
      if (mv && chosen.length + 1 >= best.length) continue;
      if (mv) for (const v of C.units[u]!) cur[v] = C.sol[v]!;
      let fine = true;
      for (const [i, j] of byLast[d]!) if (edgePairHit(cur, C.edges[i]!, C.edges[j]!)) {
        fine = false;
        break;
      }
      if (fine) {
        if (mv) chosen.push(u);
        dfs(d + 1);
        if (mv) chosen.pop();
      }
      if (mv) for (const v of C.units[u]!) cur[v] = pos[v]!;
    }
  };
  dfs(0);
  return { set: best.slice().sort((x, y) => x - y), exact: !capped };
}

/**
 * 解の配置へ 1 単位ずつ移す手数（はじめの配置から）と、その単位の組（証拠）。
 * minMoveSet が最後まで探せたら最少（exact）。打ち切ったときだけ上界。
 */
export function parUpper(C: Compiled): { par: number; set: number[]; exact: boolean } {
  const r = minMoveSet(C, C.init);
  return { par: r.set.length, set: r.set, exact: r.exact };
}

/** 動かす単位が少ないときは、全部の組み合わせを調べて「解の場所へ移すだけ」での最少手数を出す（実測） */
export function parExact(C: Compiled): number | null {
  const move: number[] = [];
  for (let u = 0; u < C.units.length; u++) if (!unitAtSol(C, C.init, u)) move.push(u);
  if (move.length > 14) return null;
  let best = move.length;
  const total = 1 << move.length;
  for (let mask = 0; mask < total; mask++) {
    let pc = 0;
    for (let b = 0; b < move.length; b++) if (mask & (1 << b)) pc++;
    if (pc >= best) continue;
    const p = C.init.slice();
    for (let b = 0; b < move.length; b++) if (mask & (1 << b)) for (const v of C.units[move[b]!]!) p[v] = C.sol[v]!;
    if (countCross(C.edges, p) === 0) best = pc;
  }
  return best;
}

/** ★: さいたん以内（に少しの余裕）で 3、その 2 倍弱で 2 */
export function starLimits(par: number): [number, number] {
  return [par + Math.max(2, Math.round(par * 0.4)), par * 2 + 3];
}
export function starsOf(moves: number, par: number): 1 | 2 | 3 {
  const [a, b] = starLimits(par);
  return moves <= a ? 3 : moves <= b ? 2 : 1;
}

export const worldIndexOf = (id: string): number => Number(id.split('-')[0]) - 1;

export { analyze, countCross };
