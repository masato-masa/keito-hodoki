// 音はにゃんどくと同じ録音（ElevenLabs の効果音・Suno の BGM）。コードで音を合成しない（2026-12-22）。
// 効果音は 4 つの録音（cat / cross / conflict / win）の高さを変えて使い分ける。URL に ?mute を付けると鳴らさない。
import { settings } from './storage.ts';
import { createBgm } from './shared/bgm.ts';
import { keepAudioContext } from './shared/audio-wake.ts';

let master: GainNode | null = null;
const forceMute = typeof location !== 'undefined' && new URLSearchParams(location.search).has('mute');
let on = !forceMute && settings.sfx();

export const isOn = (): boolean => on;
export function setOn(v: boolean): void {
  on = v && !forceMute;
  settings.setSfx(v);
}

// AudioContext は shared-ui の audio-wake.ts が持つ（アプリに戻って止まっていたら作り直す）
const keepCtx = keepAudioContext((ac) => {
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 20;
  comp.ratio.value = 6;
  comp.attack.value = 0.003;
  comp.release.value = 0.15;
  master = ac.createGain();
  master.gain.value = 0.85;
  master.connect(comp).connect(ac.destination);
});
function audio(): AudioContext | null {
  if (!on) return null;
  try {
    return keepCtx();
  } catch {
    return null;
  }
}

// ---- BGM（にゃんどくと同じ曲。効果音とは別に入切） ----
const bgmUrl = Object.values(import.meta.glob('../assets/bgm/main.mp3', { eager: true, query: '?url', import: 'default' }) as Record<string, string>)[0];
const bgm = createBgm({ url: bgmUrl, on: !forceMute && settings.bgm() });
export const isBgmOn = (): boolean => bgm.isOn();
export function setBgmOn(v: boolean): void {
  settings.setBgm(v);
  bgm.setOn(v && !forceMute);
}

// ---- 録音 ----
type SampleName = 'cat' | 'cross' | 'conflict' | 'win';
const sampleUrls = import.meta.glob('../assets/sfx/*.wav', { eager: true, query: '?url', import: 'default' }) as Record<string, string>;
const buffers = new Map<SampleName, AudioBuffer>();
const SAMPLE_GAIN: Record<SampleName, number> = { cat: 0.26, cross: 0.14, conflict: 0.14, win: 0.4 };
let loading = false;
function loadSamples(c: AudioContext): void {
  if (loading) return;
  loading = true;
  for (const [path, url] of Object.entries(sampleUrls)) {
    const m = /\/(\w+)\.wav$/.exec(path);
    if (!m) continue;
    fetch(url)
      .then((r) => r.arrayBuffer())
      .then((d) => c.decodeAudioData(d))
      .then((buf) => buffers.set(m[1] as SampleName, buf))
      .catch(() => {
        /* 読めなければ鳴らさない */
      });
  }
}
const semis = (n: number): number => Math.pow(2, n / 12);
function sample(name: SampleName, rate = 1, gainScale = 1, at = 0): void {
  const c = audio();
  if (!c || !master) return;
  loadSamples(c);
  const buf = buffers.get(name);
  if (!buf) return;
  const src = c.createBufferSource();
  src.buffer = buf;
  src.playbackRate.value = rate;
  const g = c.createGain();
  g.gain.value = SAMPLE_GAIN[name] * gainScale;
  src.connect(g).connect(master);
  src.start(c.currentTime + at);
}
/** 最初の操作で録音を読み込んでおく（1 回目の音が抜けないように） */
export function warmUp(): void {
  const c = audio();
  if (c) loadSamples(c);
}

const last: Record<string, number> = {};
const gate = (k: string, ms: number): boolean => {
  const n = performance.now();
  if (n - (last[k] ?? -1e9) < ms) return false;
  last[k] = n;
  return true;
};
const buzz = (ms: number | number[]): void => {
  try {
    navigator.vibrate?.(ms);
  } catch {
    /* 無視 */
  }
};

export const sfx = {
  /** 玉をつかむ */
  grab(): void {
    if (!gate('grab', 60)) return;
    sample('cross', semis(5), 0.8);
    buzz(6);
  },
  /** 玉を置く */
  drop(): void {
    if (!gate('drop', 60)) return;
    sample('cross', semis(-3), 1);
    buzz(8);
  },
  /** 動かしながら、まじわりが減った（減った数が多いほど高い） */
  better(k = 1): void {
    if (!gate('better', 90)) return;
    sample('cat', semis(Math.min(k, 6) * 2), 0.7);
    buzz(5);
  },
  /** まじわりがふえた */
  worse(): void {
    if (!gate('worse', 140)) return;
    sample('cross', semis(-8), 0.7);
  },
  /** くぎ・動かせない玉をさわった */
  bump(): void {
    if (!gate('bump', 150)) return;
    sample('conflict');
    buzz([12, 30, 12]);
  },
  back(): void {
    if (!gate('back', 30)) return;
    sample('cross', semis(-5), 0.9);
  },
  hint(): void {
    sample('cat', semis(7), 0.7);
    buzz(10);
  },
  /** ほどけた！ */
  clear(): void {
    sample('win');
    buzz([30, 40, 60]);
  },
};
