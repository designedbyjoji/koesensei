/**
 * 音高相關的純函式。單位：Hz、cents、半音、秒（見 contracts/common.ts）。
 */
import type { Cents, Hz, PitchCurve, Seconds, Semitones } from "@/contracts";

export const hzToMidi = (hz: Hz): number => 69 + 12 * Math.log2(hz / 440);
export const midiToHz = (midi: number): Hz => 440 * 2 ** ((midi - 69) / 12);

/** 原調 Hz 依 keyShift 換算（contracts 約定：目標音高一律存原調） */
export const shiftHz = (hz: Hz, keyShift: Semitones): Hz => hz * 2 ** (keyShift / 12);

/** hz 相對 refHz 的偏差（cents），正 = 偏高 */
export const centsBetween = (hz: Hz, refHz: Hz): Cents => 1200 * Math.log2(hz / refHz);

/** 把音分折到 [-600, 600)：唱高／低八度視為同一個音（男生唱女生的歌） */
export function foldCents(c: Cents): Cents {
  const m = (((c + 600) % 1200) + 1200) % 1200;
  return m - 600;
}

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
export function noteName(hz: Hz | null): string {
  if (hz === null || hz <= 0) return "—";
  const m = Math.round(hzToMidi(hz));
  return `${NOTE_NAMES[((m % 12) + 12) % 12]}${Math.floor(m / 12) - 1}`;
}

/** 曲線在時間 t 的值（最近的 frame） */
export function curveAt(curve: PitchCurve, t: Seconds): Hz | null {
  const i = Math.round((t - curve.startTime) / curve.hopSeconds);
  return i >= 0 && i < curve.hz.length ? curve.hz[i] : null;
}

export interface PitchSample {
  t: Seconds;
  hz: Hz | null;
}

export function curveToSamples(curve: PitchCurve): PitchSample[] {
  return curve.hz.map((hz, i) => ({ t: curve.startTime + i * curve.hopSeconds, hz }));
}

export function formatKey(k: Semitones): string {
  if (k === 0) return "原調";
  return k > 0 ? `+${k}` : `${k}`;
}

export function formatTime(s: Seconds): string {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${sec.toString().padStart(2, "0")}`;
}

export const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
