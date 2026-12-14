/**
 * B｜模擬麥克風（開發／UI 測試用）。
 *
 * 開啟後（/dev 頁面），useMicrophone 不會開真的麥克風，而是回傳一個用振盪器「唱歌」的 MediaStream：
 * - 畫面上有 PitchRoll 在跑（畫面 5、7）時，跟著 PitchRoll 的歌詞與時間唱目標音，並依選擇的「歌手」故意唱錯。
 * - 沒有 PitchRoll 時（畫面 1 音域測試、裝置檢查），每 4 秒在 G3 和 E4 之間換一個長音。
 * 模擬歌手會依設定的延遲補償晚一點「被收到」，就像真的麥克風一樣。
 * 設定存在這個瀏覽器的 localStorage，只影響自己。
 */
import { useSyncExternalStore } from "react";
import type { LyricLine } from "@/contracts";
import { getProfile } from "@/frontend/practice/store";
import { shiftHz } from "@/frontend/shared/music";

export type FakeSinger = "accurate" | "flatChorus" | "sharp" | "early" | "random" | "silent";

export const FAKE_SINGERS: { value: FakeSinger; label: string; hint: string }[] = [
  { value: "accurate", label: "唱得準", hint: "±10 音分內的自然顫音" },
  { value: "flatChorus", label: "副歌偏低", hint: "副歌整段低 70 音分" },
  { value: "sharp", label: "全部偏高", hint: "每個字高 40 音分" },
  { value: "early", label: "搶拍", hint: "每句早 0.25 秒" },
  { value: "random", label: "亂唱", hint: "每個字隨機偏 ±150 音分" },
  { value: "silent", label: "不出聲", hint: "麥克風沒有聲音" },
];

export interface FakeMicSettings {
  enabled: boolean;
  singer: FakeSinger;
}

const KEY = "koe:dev:fakeMic";
const DEFAULT: FakeMicSettings = { enabled: false, singer: "accurate" };
const listeners = new Set<() => void>();
let cached: FakeMicSettings | null = null;

export function getFakeMicSettings(): FakeMicSettings {
  if (typeof window === "undefined") return DEFAULT;
  if (!cached) {
    try {
      cached = { ...DEFAULT, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
    } catch {
      cached = DEFAULT;
    }
  }
  return cached!;
}

export function setFakeMicSettings(patch: Partial<FakeMicSettings>) {
  cached = { ...getFakeMicSettings(), ...patch };
  localStorage.setItem(KEY, JSON.stringify(cached));
  listeners.forEach((l) => l());
}

export function useFakeMicSettings(): FakeMicSettings {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getFakeMicSettings,
    () => DEFAULT,
  );
}

// ── 模擬歌手要唱什麼：由畫面上的 PitchRoll 登記 ─────────────────────────

export interface FakeSingerTarget {
  getTime: () => number;
  lines: LyricLine[];
  keyShift: number;
}

let target: FakeSingerTarget | null = null;

/** PitchRoll 掛載時呼叫；回傳取消登記的函式 */
export function registerFakeSingerTarget(t: FakeSingerTarget): () => void {
  target = t;
  return () => {
    if (target === t) target = null;
  };
}

/** 這一刻模擬歌手要唱的頻率（Hz）；null = 不出聲。純函式，方便測試。 */
export function fakeSingerHz(
  singer: FakeSinger,
  t: FakeSingerTarget | null,
  now: number,
  latency: number,
): number | null {
  if (singer === "silent") return null;
  const vibrato = 8 * Math.sin(2 * Math.PI * 5.5 * now);
  if (!t) return (Math.floor(now / 4) % 2 ? 329.63 : 196) * cents(vibrato);

  // 使用者在聽到 songTime 時唱，麥克風晚 latency 秒才收到 → 現在收到的是 songTime - latency 時唱的音
  const songTime = t.getTime() - latency + (singer === "early" ? 0.25 : 0);
  for (const line of t.lines) {
    if (songTime < line.start || songTime >= line.end) continue;
    const wi = line.words.findIndex((w) => songTime >= w.start && songTime < w.end);
    const word = line.words[wi];
    if (!word?.targetHz) return null;
    let offset = vibrato;
    if (singer === "flatChorus" && line.sectionId.startsWith("chorus")) offset -= 70;
    if (singer === "sharp") offset += 40;
    if (singer === "random") offset += (hash(line.index * 97 + wi) * 2 - 1) * 150;
    return shiftHz(word.targetHz, t.keyShift) * cents(offset);
  }
  return null;
}

const cents = (c: number) => 2 ** (c / 1200);

/** 固定的偽隨機 0..1，讓同一個字每次唱錯的方向一樣 */
function hash(n: number) {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
}

/** 產生模擬麥克風的 MediaStream；track.stop() 時會一併釋放資源。 */
export function createFakeMicStream(): MediaStream {
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  osc.type = "sawtooth"; // 有泛音，比純正弦波更像人聲，也更考驗音高偵測
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 2000;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  const dest = ctx.createMediaStreamDestination();
  osc.connect(filter).connect(gain).connect(dest);
  osc.start();

  // 瀏覽器要求使用者互動後才能出聲；第一次點擊時恢復
  const resume = () => void ctx.resume();
  resume();
  window.addEventListener("pointerdown", resume, { once: true });

  const timer = window.setInterval(() => {
    const hz = fakeSingerHz(getFakeMicSettings().singer, target, ctx.currentTime, getProfile().settings.latencyOffset);
    const now = ctx.currentTime;
    if (hz === null) {
      gain.gain.setTargetAtTime(0, now, 0.01);
    } else {
      osc.frequency.setTargetAtTime(hz, now, 0.01);
      gain.gain.setTargetAtTime(0.3, now, 0.01);
    }
  }, 10);

  const stream = dest.stream;
  for (const track of stream.getAudioTracks()) {
    const stop = track.stop.bind(track);
    track.stop = () => {
      stop();
      window.clearInterval(timer);
      window.removeEventListener("pointerdown", resume);
      // stop() 可能被呼叫不只一次；關閉已關閉的 AudioContext 會丟 InvalidStateError
      if (ctx.state !== "closed") void ctx.close().catch(() => {});
    };
  }
  return stream;
}
