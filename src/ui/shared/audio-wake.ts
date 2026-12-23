// 音の見張り（パズル共通。shared-ui が唯一の出どころ。生成物なので配り先で直接編集しない）。
//
// 何を解決するか（2026-12-16）:
//  iPhone アプリ版で、ホーム画面に出てから開き直すと BGM も効果音も鳴らなくなった。原因は 3 つ。
//   1. iOS はバックグラウンドで AudioContext を 'interrupted'（WebKit 独自の状態）にする。効果音は
//      'suspended' のときしか resume() していなかったので、戻ってからずっと止まったままだった。
//      'interrupted' からの resume() は効かないことがあるので、ダメなら AudioContext を作り直す。
//   2. Capacitor 9（シーン方式）は、アプリに戻ったことを document の 'resume' イベントで知らせる。
//      visibilitychange・pageshow・focus だけを見ていたので、WKWebView がそれらを出さないと戻りに気づけない。
//   3. BGM は一度鳴り始めると「最初の操作」の見張りを外していたので、戻ったあと画面を触っても再開しなかった。
//      → 操作の見張りは外さない。鳴っていなければ、その操作の中（同期）で直す。
//
// 使い方:
//   onAudioWake((hard) => ...)   戻ったとき（hard=false、そのあと 0.6 秒・1.8 秒にも hard=true でもう一度）と、
//                                 画面を触ったとき（hard=true、操作の中で同期）に呼ばれる。
//   onAudioSleep(() => ...)       バックグラウンドに行ったとき。
//   const audio = keepAudioContext((ac) => { master = ac.createGain(); ... });  効果音の AudioContext。
//     audio() で今使える AudioContext を返す。止まっていれば戻し、戻らなければ作り直して setup をやり直す。

type WakeFn = (hard: boolean) => void;
type SleepFn = () => void;

const wakeFns: WakeFn[] = [];
const sleepFns: SleepFn[] = [];
let installed = false;
let lastForeground = -1e9;

const isHidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';

function emitWake(hard: boolean): void {
  for (const fn of wakeFns) {
    try {
      fn(hard);
    } catch {
      /* 1 つが落ちても他は続ける */
    }
  }
}

function emitSleep(): void {
  for (const fn of sleepFns) {
    try {
      fn();
    } catch {
      /* 同上 */
    }
  }
}

/** 戻った。'resume' は前面に来る直前に届くので、少し待ってからも試す。 */
function foreground(): void {
  if (typeof window === 'undefined') return;
  const now = performance.now();
  if (now - lastForeground < 300) return; // visibilitychange・focus・resume が続けて来ても 1 回にする
  lastForeground = now;
  emitWake(false);
  window.setTimeout(() => emitWake(true), 600);
  window.setTimeout(() => emitWake(true), 1800);
}

function install(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  installed = true;
  // 操作の中で直す（setTimeout に回すと「操作の中」と見なされないブラウザがある）。
  // iOS はタッチの pointerdown を操作と数えないので、touchend / pointerup / click / keydown を見る。
  for (const ev of ['touchend', 'pointerup', 'click', 'keydown']) {
    window.addEventListener(ev, () => emitWake(true), true);
  }
  document.addEventListener('visibilitychange', () => (isHidden() ? emitSleep() : foreground()));
  window.addEventListener('pageshow', () => foreground());
  window.addEventListener('focus', () => foreground());
  // Capacitor（アプリ版）がシーンの前面・背面の切り替えで document に出すイベント。
  document.addEventListener('resume', () => foreground());
  document.addEventListener('pause', () => emitSleep());
}

export function onAudioWake(fn: WakeFn): void {
  install();
  wakeFns.push(fn);
}

export function onAudioSleep(fn: SleepFn): void {
  install();
  sleepFns.push(fn);
}

export { isHidden };

type Ctor = typeof AudioContext;
const audioCtor = (): Ctor | null => {
  if (typeof window === 'undefined') return null;
  return window.AudioContext ?? (window as unknown as { webkitAudioContext?: Ctor }).webkitAudioContext ?? null;
};

/**
 * 効果音の AudioContext を持ち、止まったら戻す。戻らなければ作り直して setup をやり直す。
 * setup では出力までのつなぎ（マスター音量・コンプレッサなど）を作る。録音の AudioBuffer は
 * 別の AudioContext でも鳴らせるので、作り直しても読み込み直さなくてよい。
 */
export function keepAudioContext(setup: (ac: AudioContext) => void): () => AudioContext | null {
  let ctx: AudioContext | null = null;
  let bornAt = 0; // 作った時刻（作った直後は作り直さない。1 回のタップで touchend・pointerup・click が続けて来るため）
  let triedAt = 0; // resume() を試し始めた時刻（0 = 試していない）

  const make = (): AudioContext | null => {
    const C = audioCtor();
    if (!C) return null;
    try {
      ctx = new C();
      setup(ctx);
    } catch {
      ctx = null;
      return null;
    }
    bornAt = performance.now();
    triedAt = 0;
    if (ctx.state !== 'running') resume();
    return ctx;
  };

  const drop = (): void => {
    const old = ctx;
    ctx = null;
    try {
      void old?.close().catch(() => undefined);
    } catch {
      /* すでに閉じていれば何もしない */
    }
  };

  function resume(): void {
    if (!ctx) return;
    if (!triedAt) triedAt = performance.now();
    const c = ctx;
    void c.resume().then(
      () => {
        if (ctx === c && c.state === 'running') triedAt = 0;
      },
      () => undefined,
    );
  }

  /** hard: 戻らなければ作り直してよい（操作の中、または戻ってから少し待ったあと）。 */
  function nudge(hard: boolean): void {
    if (!ctx || isHidden()) return;
    const s = ctx.state as string;
    if (s === 'running') {
      triedAt = 0;
      return;
    }
    const young = performance.now() - bornAt < 1000;
    const failed = triedAt > 0 && performance.now() - triedAt > 300;
    if (!young && (s === 'closed' || (hard && (s === 'interrupted' || failed)))) {
      drop();
      make();
      return;
    }
    resume();
  }

  onAudioWake(nudge);

  return () => {
    if (!ctx || (ctx.state as string) === 'closed') return make();
    if (ctx.state !== 'running') resume();
    return ctx;
  };
}
