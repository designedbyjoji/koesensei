"use client";

/**
 * B｜共用的 AudioContext：讓「喇叭正在播什麼」和「麥克風收到什麼」在同一個時鐘上，回音消除才做得到。
 *
 *   伴奏 <audio> ─ MediaElementSource ─ Gain(音量) ─┐
 *   導唱 <audio> ─ MediaElementSource ─ Gain(音量) ─┴─ referenceBus ─┬─ 喇叭（destination）
 *                                                                   └─ AEC 輸入 1（參考訊號）
 *   麥克風 ─ MediaStreamSource ───────────────────────────────────────── AEC 輸入 0
 *                                                     AEC 輸出（消掉伴奏的麥克風）→ usePitch 的 analyser
 *
 * - 只有 StemPlayer 開了 echoReference（SingPage、/dev）才會經過這裡；其他頁面照舊直接用 <audio> 播放。
 * - 錄音（Recorder → 後端分析）仍然錄原始麥克風，不經過 AEC。
 * - 開關存在 localStorage（koe:echoCancel，預設開）；戴耳機時沒有回音，關掉也可以。
 * - 開著時 referenceBus 把伴奏混成單聲道再播：筆電左右喇叭位置不同，立體聲歌曲會有兩條不同的回音路徑，
 *   單一參考訊號只學得到一條（實測真實歌曲只消掉約 7 dB）；兩邊播一樣的聲音就只剩一條路徑。
 */
import { useSyncExternalStore } from "react";
import { AEC_WORKLET } from "./aecCore";

export interface AudioEngine {
  ctx: AudioContext;
  /** 所有「要消掉的播放聲音」都接到這裡，再接到喇叭 */
  referenceBus: GainNode;
}

let engine: AudioEngine | null = null;
let workletReady: Promise<void> | null = null;

/** 取得（第一次呼叫時建立）共用 AudioContext；伺服器端或不支援時回傳 null */
export function getAudioEngine(): AudioEngine | null {
  if (engine) return engine;
  if (typeof window === "undefined" || typeof AudioContext === "undefined") return null;
  const ctx = new AudioContext({ latencyHint: "interactive" });
  const referenceBus = ctx.createGain();
  referenceBus.connect(ctx.destination);
  engine = { ctx, referenceBus };
  applyMono(referenceBus, getEchoCancelEnabled());
  // 瀏覽器要使用者互動後才能開始播放：還沒開始前，任何點擊／按鍵都順便喚醒
  const wake = () => {
    if (ctx.state === "running") {
      window.removeEventListener("pointerdown", wake, true);
      window.removeEventListener("keydown", wake, true);
    } else void ctx.resume().catch(() => {});
  };
  window.addEventListener("pointerdown", wake, true);
  window.addEventListener("keydown", wake, true);
  return engine;
}

/** 開回音消除時混成單聲道（GainNode 的輸入依 channelCount 自動降混，喇叭端再把單聲道送到左右） */
function applyMono(bus: GainNode, mono: boolean) {
  bus.channelCount = mono ? 1 : 2;
  bus.channelCountMode = mono ? "explicit" : "max";
  bus.channelInterpretation = "speakers";
}

/** 確保共用 AudioContext 在跑（從使用者點擊觸發的流程裡呼叫） */
export async function resumeAudioEngine() {
  const e = getAudioEngine();
  if (e && e.ctx.state !== "running") await e.ctx.resume().catch(() => {});
}

// ---------- 回音消除節點

export interface EchoRecording {
  /** 原始麥克風／參考訊號（播出的伴奏＋導唱）／消除後，三者逐樣本對齊 */
  mic: Float32Array;
  ref: Float32Array;
  out: Float32Array;
  sampleRate: number;
  /** 第一個樣本在共用 AudioContext 時鐘上的時間（秒） */
  startTime: number;
}

export interface EchoCanceller {
  ctx: AudioContext;
  /** 消掉伴奏後的麥克風訊號 */
  output: AudioNode;
  /** 最近 2048 個樣本中「估計收進麥克風的伴奏」的 RMS */
  echoRms(): number;
  /** 最近 2048 個樣本原始麥克風（還沒消除）的 RMS */
  micRms(): number;
  /** 濾波器上次重設後跟著播放學了幾秒（暫停再繼續不歸零）；還沒學夠時消除效果不可靠 */
  trainedSeconds(): number;
  /** 伴奏／導唱現在有沒有在播 */
  playing(): boolean;
  /** 開始錄三軌（診斷用），回傳停止函式 */
  record(): () => Promise<EchoRecording>;
  dispose(): void;
}

let active: EchoCanceller | null = null;
/** 目前正在運作的回音消除（給 /dev 的診斷錄音用） */
export function getActiveEchoCanceller() {
  return active;
}

export async function createEchoCanceller(stream: MediaStream): Promise<EchoCanceller | null> {
  const e = getAudioEngine();
  if (!e) return null;
  const { ctx, referenceBus } = e;
  workletReady ??= (async () => {
    const url = URL.createObjectURL(new Blob([AEC_WORKLET], { type: "application/javascript" }));
    try {
      await ctx.audioWorklet.addModule(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  })();
  try {
    await workletReady;
  } catch {
    workletReady = null;
    return null;
  }

  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, "koe-echo-canceller", {
    numberOfInputs: 2,
    numberOfOutputs: 1,
    outputChannelCount: [1],
    channelCount: 1,
    channelCountMode: "explicit", // 兩個輸入都混成單聲道
    processorOptions: { filterMs: 200, mu: 0.2 },
  });
  const mute = ctx.createGain();
  mute.gain.value = 0; // 接到 destination 才會一直被處理，但不能真的播出麥克風
  source.connect(node, 0, 0);
  referenceBus.connect(node, 0, 1);
  node.connect(mute).connect(ctx.destination);

  let stats = { echoRms: 0, micRms: 0, trained: 0, playing: false };
  type Chunk = { t: number; mic: Float32Array; ref: Float32Array; out: Float32Array };
  let chunks: Chunk[] | null = null;
  let onStopped: (() => void) | null = null;
  node.port.onmessage = (ev: MessageEvent) => {
    const m = ev.data as { type: string } & Partial<Chunk> & Partial<typeof stats>;
    if (m.type === "stats") {
      stats = { echoRms: m.echoRms ?? 0, micRms: m.micRms ?? 0, trained: m.trained ?? 0, playing: m.playing ?? false };
    }
    else if (m.type === "chunk") chunks?.push(m as Chunk);
    else if (m.type === "stopped") onStopped?.();
  };

  const handle: EchoCanceller = {
    ctx,
    output: node,
    echoRms: () => stats.echoRms,
    micRms: () => stats.micRms,
    trainedSeconds: () => stats.trained,
    playing: () => stats.playing,
    record() {
      chunks = [];
      node.port.postMessage("record");
      return async () => {
        const stopped = new Promise<void>((r) => (onStopped = r));
        node.port.postMessage("stop");
        await Promise.race([stopped, new Promise((r) => setTimeout(r, 500))]);
        const list = chunks ?? [];
        chunks = null;
        const sampleRate = ctx.sampleRate;
        if (!list.length) {
          const empty = new Float32Array(0);
          return { mic: empty, ref: empty, out: empty, sampleRate, startTime: 0 };
        }
        // 依時間戳放回正確位置（掉了區塊補 0，後面不會錯位）
        const t0 = list[0].t;
        const last = list[list.length - 1];
        const n = Math.round((last.t - t0) * sampleRate) + last.mic.length;
        const rec = { mic: new Float32Array(n), ref: new Float32Array(n), out: new Float32Array(n), sampleRate, startTime: t0 };
        for (const c of list) {
          const at = Math.round((c.t - t0) * sampleRate);
          rec.mic.set(c.mic, at);
          rec.ref.set(c.ref, at);
          rec.out.set(c.out, at);
        }
        return rec;
      };
    },
    dispose() {
      if (active === handle) active = null;
      node.port.onmessage = null;
      source.disconnect();
      try {
        referenceBus.disconnect(node);
      } catch {
        // 已經斷開
      }
      node.disconnect();
      mute.disconnect();
    },
  };
  active = handle;
  return handle;
}

// ---------- 開關（localStorage）

const KEY = "koe:echoCancel";
const listeners = new Set<() => void>();
let enabledCache: boolean | null = null;

export function getEchoCancelEnabled(): boolean {
  if (typeof window === "undefined") return true;
  if (enabledCache === null) {
    try {
      enabledCache = localStorage.getItem(KEY) !== "off";
    } catch {
      enabledCache = true;
    }
  }
  return enabledCache;
}

export function setEchoCancelEnabled(on: boolean) {
  enabledCache = on;
  if (engine) applyMono(engine.referenceBus, on);
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    // 存不進去：只在這次有效
  }
  listeners.forEach((l) => l());
}

/** 播放時消除喇叭聲（預設開） */
export function useEchoCancelEnabled(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    getEchoCancelEnabled,
    () => true,
  );
}
