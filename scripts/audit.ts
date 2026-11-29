// 全面の監査。  npm test   （--quick で でたらめ試行を減らす）
//
//  A 構造      40 面（8 ワールド × 5）・点 5〜30・辺はつながっていて重複なし
//  B 解の存在  解 T は余裕つき（EPS_GEN）で交差ゼロ = 平面の埋め込みを持つ。T は全部のしばりを満たす。
//              くぎは はじめの場所 = T の場所（くぎを保ったまま交差ゼロが存在する）
//  C はじめ    はじめの配置は しばりを守り、交差が 0 でなく、記録した cross0 と一致
//  D しばり    ランダムにドラッグしても しばりは破れない。単位を T へ動かすと、全員が T に着く
//  E par       証拠の単位の組を T へ動かすと交差ゼロ。枝刈り全探索で最少（全 40 面 exact）。独立の総当たり（14 単位以下）と一致
//              ヒントを辿るとはじめから ちょうど par 手
//  F ヒント    はじめの配置と、でたらめに乱した状態から、ヒントを辿ると必ず交差ゼロ。毎手「T にいない単位」が 1 つ減る
//  G 単調      ワールド内で 点数・辺の数が減らず、交差数が増え、par が減らない
//  H 新要素    ワールドの 1 面目に新しいしかけがあり、その単位が はじめに動かされている
//  I でたらめ  でたらめドラッグで解ける確率（ワールド別）
//  J 再現      生成器を回し直すと levels.json と一致
import { readFileSync } from 'node:fs';
import { EPS_GEN, analyze, countCross, dist, type Pt } from '../src/geom.ts';
import { WORLD_CONF, applyHint, compile, dragTo, hint, parExact, parUpper, satisfies, starLimits, unitAtSol, type Compiled, type LevelDef } from '../src/logic.ts';
import { mulberry32 } from '../src/rng.ts';
import { buildAll, randomPlace, toJson } from './gen-levels.ts';

const quick = process.argv.includes('--quick');
const data = JSON.parse(readFileSync(new URL('../src/levels.json', import.meta.url), 'utf8')) as { name: string; levels: LevelDef[] }[];
let fails = 0;
const fail = (m: string): void => {
  fails++;
  console.log('  NG:', m);
};
const check = (c: boolean, m: string): void => {
  if (!c) fail(m);
};

const levels = data.flatMap((w) => w.levels);
check(data.length === 8 && data.every((w) => w.levels.length === 5), '8 ワールド × 5 面');
check(levels.length === 40, '全 40 面');

// ---- A 構造 ----
function connected(n: number, edges: [number, number][]): boolean {
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of edges) {
    adj[a]!.push(b);
    adj[b]!.push(a);
  }
  const seen = new Set([0]);
  const st = [0];
  while (st.length)
    for (const w of adj[st.pop()!]!)
      if (!seen.has(w)) {
        seen.add(w);
        st.push(w);
      }
  return seen.size === n;
}
for (const l of levels) {
  const tag = `面 ${l.id}`;
  check(l.n >= 5 && l.n <= 30, `${tag}: 点の数 ${l.n}`);
  const keys = new Set(l.edges.map(([a, b]) => `${Math.min(a, b)}-${Math.max(a, b)}`));
  check(keys.size === l.edges.length && l.edges.every(([a, b]) => a !== b && a >= 0 && b >= 0 && a < l.n && b < l.n), `${tag}: 辺が重複・自己ループ・範囲外`);
  check(connected(l.n, l.edges), `${tag}: つながっていない`);
}

// ---- B〜F ----
const rows: string[][] = [];
const stat = { hintSteps: 0, hintRuns: 0, hintStepsTotal: 0, hintDecr: 0 };
const compiled = new Map<string, Compiled>();
for (const l of levels) {
  const C = compile(l);
  compiled.set(l.id, C);
  const tag = `面 ${l.id}`;
  // B
  check(analyze(C.edges, C.sol, EPS_GEN).count === 0, `${tag}: 解の配置に交差がある（余裕 ${EPS_GEN}）`);
  check(satisfies(C, C.sol, 3e-4), `${tag}: 解の配置がしばりを破っている`);
  let minD = 9;
  for (let i = 0; i < l.n; i++) for (let j = i + 1; j < l.n; j++) minD = Math.min(minD, dist(C.sol[i]!, C.sol[j]!));
  check(minD > 0.07, `${tag}: 解の点が近すぎる ${minD.toFixed(3)}`);
  for (let v = 0; v < l.n; v++) if (l.roles[v]?.t === 'pin') check(dist(C.init[v]!, C.sol[v]!) < 1e-9, `${tag}: くぎ ${v} が解の場所にない`);
  // C
  check(satisfies(C, C.init, 3e-4), `${tag}: はじめの配置がしばりを破っている`);
  const c0 = countCross(C.edges, C.init);
  check(c0 > 0, `${tag}: はじめから交差が 0`);
  check(c0 === l.cross0, `${tag}: cross0 ${l.cross0} ≠ ${c0}`);
  // D しばり: ランダムなドラッグ
  const rnd = mulberry32(777 + l.n);
  const pos = C.init.slice();
  let ok = true;
  for (let k = 0; k < 400; k++) {
    const v = Math.floor(rnd() * l.n);
    dragTo(C, pos, v, { x: rnd() * 1.4 - 0.2, y: rnd() * 1.8 - 0.2 });
    if (!satisfies(C, pos, 3e-4)) ok = false;
  }
  check(ok, `${tag}: ドラッグでしばりが破れた`);
  let reach = true;
  for (let u = 0; u < C.units.length; u++) {
    const p2 = C.init.slice();
    for (const v of C.units[u]!) {
      dragTo(C, p2, v, C.sol[v]!);
      for (const w of C.units[u]!) if (dist(p2[w]!, C.sol[w]!) > 3e-4) reach = false;
    }
  }
  check(reach, `${tag}: 単位を T へ動かせない`);
  // E par
  const pw = parUpper(C);
  check(pw.par === l.par, `${tag}: par ${l.par} ≠ 再計算 ${pw.par}`);
  const wp = C.init.slice();
  for (const u of pw.set) for (const v of C.units[u]!) wp[v] = C.sol[v]!;
  check(countCross(C.edges, wp) === 0, `${tag}: par の証拠で交差が残る`);
  const ex = parExact(C);
  if (ex !== null) check(ex === l.par, `${tag}: par ${l.par} ≠ 全探索 ${ex}`);
  check(pw.exact, `${tag}: par の探索が打ち切られた（上界のまま）`);
  // F ヒント（はじめ + でたらめな状態）
  const runHint = (start: Pt[], what: string): void => {
    const p = start.slice();
    let notAt = C.units.filter((_, u) => !unitAtSol(C, p, u)).length;
    let steps = 0;
    let prevC = countCross(C.edges, p);
    for (;;) {
      if (countCross(C.edges, p) === 0) break;
      const h = hint(C, p);
      if (!h) {
        fail(`${tag}: ${what}: ヒントが無いのに交差が残る`);
        return;
      }
      // 実際の操作（dragTo）で行き先に着けるか
      const q = p.slice();
      for (const { v, to } of h.moves) dragTo(C, q, v, to);
      for (const { v, to } of h.moves) if (dist(q[v]!, to) > 3e-4) fail(`${tag}: ${what}: ヒントの行き先に着けない`);
      applyHint(p, h);
      steps++;
      const na = C.units.filter((_, u) => !unitAtSol(C, p, u)).length;
      if (na !== notAt - 1) fail(`${tag}: ${what}: ヒントで「T にいない単位」が ${notAt}→${na}`);
      notAt = na;
      const cc = countCross(C.edges, p);
      stat.hintStepsTotal++;
      if (cc < prevC) stat.hintDecr++;
      prevC = cc;
      if (steps > C.units.length + 1) {
        fail(`${tag}: ${what}: ヒントが終わらない`);
        return;
      }
    }
    stat.hintRuns++;
    if (what === 'はじめ') {
      stat.hintSteps += steps;
      check(steps <= l.par, `${tag}: ヒントを辿った手数 ${steps} が par ${l.par} を超える`);
      check(steps >= l.par, `${tag}: ヒントを辿った手数 ${steps} が par ${l.par} より少ない（par が最少でない）`);
    }
  };
  runHint(C.init, 'はじめ');
  const hr = mulberry32(4242 + l.n);
  for (let k = 0; k < (quick ? 8 : 40); k++) {
    const p = C.init.slice();
    for (let u = 0; u < C.units.length; u++) if (hr() < 0.6) randomPlace(C, p, u, hr);
    runHint(p, 'でたらめ状態');
  }
  rows.push([l.id, String(l.n), String(l.edges.length), String(C.units.length), String(l.cross0), String(l.par), ex === null ? '-' : String(ex), starLimits(l.par).join('/')]);
}

// ---- G 単調 ----
for (let w = 0; w < 8; w++) {
  const lv = data[w]!.levels;
  for (let j = 1; j < 5; j++) {
    const a = lv[j - 1]!;
    const b = lv[j]!;
    check(b.n >= a.n, `${b.id}: 点の数が減った`);
    check(b.edges.length >= a.edges.length, `${b.id}: 辺の数が減った`);
    check(b.cross0 > a.cross0, `${b.id}: 交差 ${a.cross0}→${b.cross0}`);
    check(b.par >= a.par, `${b.id}: par ${a.par}→${b.par}`);
  }
}

// ---- H 新要素 ----
const NEW: (string | null)[] = [null, 'pin', 'twin', 'rail', 'mirror', 'leash', 'ring', null];
for (let w = 0; w < 8; w++) {
  const l = data[w]!.levels[0]!;
  const C = compiled.get(l.id)!;
  const want = NEW[w];
  if (want) {
    const vs = l.roles.map((r, v) => (r?.t === want ? v : -1)).filter((v) => v >= 0);
    check(vs.length > 0, `${l.id}: 新しいしかけ ${want} が無い`);
    if (want !== 'pin') check(vs.some((v) => !unitAtSol(C, C.init, C.unitOf[v]!)), `${l.id}: 新しいしかけの単位が動かされていない`);
    for (let pw = 0; pw < w; pw++) for (const pl of data[pw]!.levels) check(!pl.roles.some((r) => r?.t === want), `${pl.id}: ${want} が早すぎる`);
  }
  check(WORLD_CONF[w]!.teach.length > 0, `W${w + 1}: 説明が無い`);
}
{
  const kinds = new Set<string>(data[7]!.levels.flatMap((l) => l.roles.map((r) => r?.t ?? 'free')));
  for (const k of ['free', 'pin', 'twin', 'mirror', 'rail', 'ring', 'leash']) check(kinds.has(k), `W8: ${k} が無い`);
}

// ---- I でたらめドラッグ ----
// A: ぜんぶ でたらめ（動かす単位も、置き場所も一様ランダム）。B: ふつうの人くらい（からまっている毛糸の玉を選び、6 か所のうち交差が最少の所へ）
// どちらも 手数の上限 = 単位の数 × 2
function play(C: Compiled, mode: 'A' | 'B', seed: number): boolean {
  const rnd = mulberry32(seed);
  const pos = C.init.slice();
  const budget = C.units.length * 2;
  for (let m = 0; m < budget; m++) {
    if (mode === 'A') {
      randomPlace(C, pos, Math.floor(rnd() * C.units.length), rnd);
    } else {
      const an = analyze(C.edges, pos);
      const cand = new Set<number>();
      C.edges.forEach((e, i) => {
        if (an.bad[i]) for (const v of e) if (C.unitOf[v]! >= 0) cand.add(C.unitOf[v]!);
      });
      const list = [...cand];
      const u = list[Math.floor(rnd() * list.length)]!;
      let bestP: Pt[] | null = null;
      let bestC = Infinity;
      for (let t = 0; t < 6; t++) {
        const q = pos.slice();
        randomPlace(C, q, u, rnd);
        const c = countCross(C.edges, q);
        if (c < bestC) {
          bestC = c;
          bestP = q;
        }
      }
      for (let v = 0; v < pos.length; v++) pos[v] = bestP![v]!;
    }
    if (countCross(C.edges, pos) === 0) return true;
  }
  return false;
}
const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;
const avg = (a: number[]): number => a.reduce((x, y) => x + y, 0) / a.length;
const trialsA = quick ? 150 : 600;
const trialsB = quick ? 60 : 200;
const rate: { A: number[]; B: number[] }[] = [];
for (let w = 0; w < 8; w++) {
  const ra: number[] = [];
  const rb: number[] = [];
  for (const l of data[w]!.levels) {
    const C = compiled.get(l.id)!;
    let a = 0;
    let b = 0;
    for (let t = 0; t < trialsA; t++) if (play(C, 'A', 1000 + t * 31 + l.n)) a++;
    for (let t = 0; t < trialsB; t++) if (play(C, 'B', 5000 + t * 17 + l.n)) b++;
    ra.push(a / trialsA);
    rb.push(b / trialsB);
  }
  rate.push({ A: ra, B: rb });
}

// ワールド順に A も B も下がる（試行の揺れぶん A は 1 点、B は 2 点まで許す）。KH-3: W5 → W6 の逆転を防ぐ
for (let w = 1; w < 8; w++) {
  const aw = avg(rate[w]!.A);
  const ap = avg(rate[w - 1]!.A);
  const bw = avg(rate[w]!.B);
  const bp = avg(rate[w - 1]!.B);
  check(aw <= ap + 0.01, `W${w + 1}: でたらめ A の平均 ${pct(aw)} が W${w} の ${pct(ap)} を超える`);
  check(bw <= bp + 0.02, `W${w + 1}: でたらめ B の平均 ${pct(bw)} が W${w} の ${pct(bp)} を超える`);
}

// ---- J 再現 ----
if (!quick) {
  const regen = toJson(buildAll());
  const disk = JSON.stringify(data);
  check(regen === disk, '生成器を回し直すと levels.json と違う');
}

// ---- 出力 ----
console.log('面   点  辺  単位 交差 par 全探索 ★3/★2');
for (const r of rows) console.log(r.map((c, i) => c.padStart(i === 0 ? 3 : 4)).join(' '));
console.log(`\nでたらめドラッグの成功率（上限 = 単位数 × 2 手。A ${trialsA} 回 / B ${trialsB} 回ずつ）`);
for (let w = 0; w < 8; w++) {
  const A = rate[w]!.A;
  const B = rate[w]!.B;
  console.log(`W${w + 1} ${WORLD_CONF[w]!.name.padEnd(5, '　')} A: ${A.map(pct).map((s) => s.padStart(6)).join(' ')} 平均 ${pct(avg(A)).padStart(6)} | B: ${B.map(pct).map((s) => s.padStart(6)).join(' ')} 平均 ${pct(avg(B)).padStart(6)}`);
}
console.log(`\nヒント: ${stat.hintRuns} 回の完走（はじめ 40 面 + でたらめ状態）。はじめからの平均 ${(stat.hintSteps / 40).toFixed(1)} 手。手ごとに交差が減った割合 ${pct(stat.hintDecr / Math.max(1, stat.hintStepsTotal))}`);
console.log(fails ? `\n失敗 ${fails} 件` : '\nすべて OK');
process.exit(fails ? 1 : 0);
