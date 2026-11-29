// 効果音は WebAudio で合成する（音声ファイルを持たない）。URL に ?mute を付けると鳴らさない。
import { settings } from './storage.ts';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
const forceMute = typeof location !== 'undefined' && new URLSearchParams(location.search).has('mute');
let on = !forceMute && settings.sfx();

export const isOn = (): boolean => on;
export function setOn(v: boolean): void {
  on = v && !forceMute;
  settings.setSfx(v);
}

function audio(): AudioContext | null {
  if (!on) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -16;
      comp.knee.value = 20;
      comp.ratio.value = 6;
      comp.attack.value = 0.003;
      comp.release.value = 0.15;
      master = ctx.createGain();
      master.gain.value = 0.85;
      master.connect(comp).connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

const last: Record<string, number> = {};
const gate = (k: string, ms: number): boolean => {
  const n = performance.now();
  if (n - (last[k] ?? -1e9) < ms) return false;
  last[k] = n;
  return true;
};

function tone(freq: number, dur: number, type: OscillatorType, vol: number, at = 0, slideTo?: number, lp = 0): void {
  const c = audio();
  if (!c || !master) return;
  const t0 = c.currentTime + at;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(30, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  if (lp) {
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = lp;
    o.connect(f).connect(g);
  } else o.connect(g);
  g.connect(master);
  o.start(t0);
  o.stop(t0 + dur + 0.03);
}

const buzz = (ms: number | number[]): void => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 無視 */
  }
};

export const sfx = {
  /** 玉をつかむ（やわらかい「ぽっ」） */
  grab(): void {
    if (!gate('grab', 60)) return;
    tone(520, 0.07, 'sine', 0.07, 0, 700, 2600);
    buzz(6);
  },
  /** 玉を置く（「こと」） */
  drop(): void {
    if (!gate('drop', 60)) return;
    tone(300, 0.08, 'triangle', 0.07, 0, 190, 1800);
    buzz(8);
  },
  /** 動かしながら、交差が減った（上がる「ぴっ」。減った数が多いほど高い） */
  better(k = 1): void {
    if (!gate('better', 90)) return;
    tone(620 + Math.min(k, 6) * 55, 0.09, 'sine', 0.06, 0, 0, 3200);
    buzz(5);
  },
  /** 交差がふえた（低い「ぽこ」） */
  worse(): void {
    if (!gate('worse', 140)) return;
    tone(210, 0.1, 'triangle', 0.04, 0, 150, 900);
  },
  /** くぎ・動かせない玉をさわった */
  bump(): void {
    if (!gate('bump', 150)) return;
    tone(120, 0.09, 'square', 0.05, 0, 75, 500);
    buzz([12, 30, 12]);
  },
  back(): void {
    if (!gate('back', 30)) return;
    tone(380, 0.06, 'sine', 0.04, 0, 250, 2400);
  },
  hint(): void {
    tone(880, 0.12, 'sine', 0.08, 0, 0, 3000);
    tone(1318.5, 0.2, 'sine', 0.07, 0.1, 0, 3000);
    buzz(10);
  },
  /** ほどけた！ */
  clear(): void {
    [0, 4, 7, 12, 16, 19, 24].forEach((s, i) => {
      const f = 523.25 * Math.pow(2, s / 12);
      tone(f, 0.5, 'triangle', 0.075, 0.05 + i * 0.09, 0, 3400);
      tone(f * 2, 0.3, 'sine', 0.025, 0.07 + i * 0.09);
    });
    buzz([30, 40, 60]);
  },
};
