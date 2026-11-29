// 幾何の下ごしらえ。盤は 幅 1 × 高さ H の長方形（縦長。画面を使い切る）。点の中心が行ける範囲は x: [M, 1-M]、y: [M, H-M]。
// 交差の判定は、遊ぶ画面・生成器・audit の 3 か所で同じ関数を使う（食い違いを作らない）。

export interface Pt {
  x: number;
  y: number;
}

/** 盤の高さ（幅 = 1 に対して。x も y も同じ縮尺で描く） */
export const H = 1.2;
/** 盤のふち（点の中心はここより外に出ない） */
export const M = 0.06;
/** 遊ぶときの「触れている」判定。点が他の毛糸から EPS 以内にいたら交差あつかい（点の絵が毛糸に重なる） */
export const EPS = 0.02;
/** 生成・audit で解の配置に要求する余裕（遊ぶときの 2 倍。ぎりぎりの解を作らない） */
export const EPS_GEN = 0.04;

export const dist = (a: Pt, b: Pt): number => Math.hypot(a.x - b.x, a.y - b.y);

/** 点 p から線分 ab への最短距離と、その線分上の点 */
export function segClosest(p: Pt, a: Pt, b: Pt): { d: number; q: Pt } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  let t = l2 < 1e-12 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const q = { x: a.x + dx * t, y: a.y + dy * t };
  return { d: Math.hypot(p.x - q.x, p.y - q.y), q };
}

const orient = (a: Pt, b: Pt, c: Pt): number => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);

/** 端点を共有しない 2 線分が、きちんと交わるときの交点 */
function properCross(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (((o1 > 0 && o2 < 0) || (o1 < 0 && o2 > 0)) && ((o3 > 0 && o4 < 0) || (o3 < 0 && o4 > 0))) {
    const t = o3 / (o3 - o4);
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }
  return null;
}

export type Edge = [number, number];

export interface Analysis {
  /** 交差している毛糸の組の数 */
  count: number;
  /** 毛糸ごと: どれかと交差しているか */
  bad: boolean[];
  /** ×印を置く場所 */
  marks: Pt[];
}

/** 2 本の毛糸が交差（または触れている）なら、その場所。端点を共有する組は「重なって寝ている」ときだけ。 */
export function edgePairHit(pos: Pt[], e1: Edge, e2: Edge, eps: number = EPS): Pt | null {
  const [a1, a2] = e1;
  const [b1, b2] = e2;
  const pa1 = pos[a1]!;
  const pa2 = pos[a2]!;
  const pb1 = pos[b1]!;
  const pb2 = pos[b2]!;
  let hit: Pt | null = null;
  if (a1 === b1 || a1 === b2 || a2 === b1 || a2 === b2) {
    const s = a1 === b1 || a1 === b2 ? a1 : a2;
    const x = a1 === s ? a2 : a1;
    const y = b1 === s ? b2 : b1;
    const ps = pos[s]!;
    const c1 = segClosest(pos[x]!, ps, pos[y]!);
    if (c1.d < eps) hit = c1.q;
    else {
      const c2 = segClosest(pos[y]!, ps, pos[x]!);
      if (c2.d < eps) hit = c2.q;
    }
  } else {
    hit = properCross(pa1, pa2, pb1, pb2);
    if (!hit) {
      const cs = [segClosest(pa1, pb1, pb2), segClosest(pa2, pb1, pb2), segClosest(pb1, pa1, pa2), segClosest(pb2, pa1, pa2)];
      for (const c of cs) {
        if (c.d < eps) {
          hit = c.q;
          break;
        }
      }
    }
  }
  return hit;
}

/** 毛糸の交差を数える。EPS 以内に近づいた（触れた）ものも交差に入れる。 */
export function analyze(edges: Edge[], pos: Pt[], eps: number = EPS, wantMarks = false): Analysis {
  const E = edges.length;
  const bad: boolean[] = new Array<boolean>(E).fill(false);
  const marks: Pt[] = [];
  let count = 0;
  const minx: number[] = [];
  const maxx: number[] = [];
  const miny: number[] = [];
  const maxy: number[] = [];
  for (let i = 0; i < E; i++) {
    const a = pos[edges[i]![0]]!;
    const b = pos[edges[i]![1]]!;
    minx[i] = Math.min(a.x, b.x) - eps;
    maxx[i] = Math.max(a.x, b.x) + eps;
    miny[i] = Math.min(a.y, b.y) - eps;
    maxy[i] = Math.max(a.y, b.y) + eps;
  }
  for (let i = 0; i < E; i++) {
    for (let j = i + 1; j < E; j++) {
      if (maxx[i]! < minx[j]! || maxx[j]! < minx[i]! || maxy[i]! < miny[j]! || maxy[j]! < miny[i]!) continue;
      const hit = edgePairHit(pos, edges[i]!, edges[j]!, eps);
      if (hit) {
        count++;
        bad[i] = true;
        bad[j] = true;
        if (wantMarks) marks.push(hit);
      }
    }
  }
  return { count, bad, marks };
}

export const countCross = (edges: Edge[], pos: Pt[], eps: number = EPS): number => analyze(edges, pos, eps).count;
