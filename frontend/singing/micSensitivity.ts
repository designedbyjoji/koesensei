/**
 * B｜麥克風靈敏度（噪音門檻）。
 *
 * 我們關掉了瀏覽器的自動增益（AGC），音高偵測才準；代價是不同麥克風的音量差很多：
 * MacBook 內建麥克風離遠一點，歌聲的 RMS 可能只有 0.005，固定門檻 0.01 會把小聲的地方整段丟掉。
 * 所以門檻（RMS 低於多少視為沒聲音）改成每支麥克風各自校正：
 * 先安靜 2 秒量環境噪音，再唱 3 秒量歌聲，門檻取兩者中間（幾何平均）。也可以手動用滑桿調。
 *
 * YIN 本身對音量不敏感（差分函數有正規化），所以「靈敏度」只需要調這個門檻，不需要放大訊號。
 * 設定存在這個瀏覽器的 localStorage，依麥克風名稱分開存；usePitch 會自動套用。
 */
import { useSyncExternalStore } from "react";

export interface MicSensitivity {
  /** RMS 低於這個值視為沒聲音（不做音高偵測） */
  gate: number;
  /** 校正時量到的環境噪音 RMS（95 百分位） */
  noise?: number;
  /** 校正時量到的歌聲 RMS（中位數） */
  voice?: number;
  calibratedAt?: string;
}

/** 沒校正過時的門檻 */
export const DEFAULT_GATE = 0.004;
/** 滑桿範圍（對數刻度）：最靈敏 ～ 最不靈敏 */
export const GATE_MIN = 0.0005;
export const GATE_MAX = 0.03;

const KEY = "koe:micSensitivity";
const listeners = new Set<() => void>();
let cached: Record<string, MicSensitivity> | null = null;

function readAll(): Record<string, MicSensitivity> {
  if (typeof window === "undefined") return {};
  if (!cached) {
    try {
      cached = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, MicSensitivity>;
    } catch {
      cached = {};
    }
  }
  return cached;
}

/** 麥克風的識別名稱：優先用名稱（例如「MacBook Pro 麥克風」），換插孔或重開瀏覽器都不變 */
export function micKey(stream: MediaStream | null): string {
  const track = stream?.getAudioTracks()[0];
  return track?.label || track?.getSettings().deviceId || "default";
}

const DEFAULT_SETTING: MicSensitivity = { gate: DEFAULT_GATE };

export function getMicSensitivity(key: string): MicSensitivity {
  return readAll()[key] ?? DEFAULT_SETTING;
}

export function setMicSensitivity(key: string, value: MicSensitivity | null) {
  const all = { ...readAll() };
  if (value) all[key] = value;
  else delete all[key];
  cached = all;
  try {
    localStorage.setItem(KEY, JSON.stringify(all));
  } catch {
    // 無痕模式等存不進去：只在這次有效
  }
  listeners.forEach((l) => l());
}

export function useMicSensitivity(key: string): MicSensitivity {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => getMicSensitivity(key),
    () => DEFAULT_SETTING,
  );
}

// ── 純函式（有測試）─────────────────────────────────────────────

/** 滑桿 0..100（越大越靈敏 = 門檻越低）↔ 門檻，對數刻度 */
export function sliderToGate(v: number): number {
  const x = Math.min(100, Math.max(0, v)) / 100;
  return GATE_MAX * (GATE_MIN / GATE_MAX) ** x;
}

export function gateToSlider(gate: number): number {
  const g = Math.min(GATE_MAX, Math.max(GATE_MIN, gate));
  return (100 * Math.log(g / GATE_MAX)) / Math.log(GATE_MIN / GATE_MAX);
}

/** RMS → dBFS（顯示用；0 → -100） */
export const rmsToDb = (rms: number) => (rms > 0 ? Math.max(-100, 20 * Math.log10(rms)) : -100);

function quantile(xs: number[], q: number): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const pos = (s.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return s[lo] + (s[hi] - s[lo]) * (pos - lo);
}

export type CalibrationProblem = "quiet" | "noisy";

export interface CalibrationResult extends Required<Omit<MicSensitivity, "calibratedAt">> {
  /** 歌聲比噪音大幾 dB */
  snrDb: number;
  problem: CalibrationProblem | null;
}

/**
 * 從「安靜時」與「唱歌時」各一串 RMS 量測值決定門檻。
 * - 噪音取 95 百分位（偶爾的聲響不算），歌聲取「比噪音明顯大」那些值的中位數（換氣的空檔不算）
 * - 門檻 = 兩者的幾何平均，並保證至少比噪音大 1.5 倍
 * - 歌聲太小（< -50 dBFS）或和噪音差不到 10 dB 時回報問題，但仍給一個能用的門檻
 */
export function chooseGate(silence: number[], singing: number[]): CalibrationResult {
  const noise = Math.max(quantile(silence, 0.95), 1e-5);
  const loud = singing.filter((r) => r > noise * 2);
  const voice = loud.length >= singing.length * 0.2 ? quantile(loud, 0.5) : quantile(singing, 0.5);
  const snrDb = rmsToDb(voice) - rmsToDb(noise);
  const gate = Math.min(GATE_MAX, Math.max(GATE_MIN, Math.sqrt(noise * voice), noise * 1.5));
  const problem: CalibrationProblem | null = voice < 0.003 ? "quiet" : snrDb < 10 ? "noisy" : null;
  return { gate, noise, voice, snrDb, problem };
}
