/**
 * B｜錄下麥克風的原始樣本，並記錄每個樣本在 AudioContext 時鐘上的時間。
 * 延遲校正要精確到毫秒，所以不用 MediaRecorder（開始時間不準），改用 AudioWorklet。
 */

const WORKLET = `
// 每 2048 個樣本傳一次，長時間錄音（4 分鐘）時訊息量才不會太大
class KoeTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(2048);
    this.n = 0;
    this.t = 0;
    this.port.onmessage = () => this.flush(); // 主執行緒要停止時先把剩下的樣本送出
  }
  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    if (this.n + ch.length > this.buf.length) this.flush();
    if (this.n === 0) this.t = currentTime;
    this.buf.set(ch, this.n);
    this.n += ch.length;
    if (this.n >= this.buf.length) this.flush();
    return true;
  }
  flush() {
    if (this.n) this.port.postMessage({ t: this.t, data: this.buf.slice(0, this.n) });
    this.n = 0;
  }
}
registerProcessor("koe-tap", KoeTap);
`;

export interface CapturedAudio {
  samples: Float32Array;
  sampleRate: number;
  /** samples[0] 在 AudioContext 時鐘上的時間（秒） */
  startTime: number;
}

export interface MicCapture {
  /** 目前的 AudioContext 時間（秒），用來和 <audio>.currentTime 對時 */
  now(): number;
  stop(): Promise<CapturedAudio>;
}

export async function startMicCapture(stream: MediaStream): Promise<MicCapture> {
  const ctx = new AudioContext();
  await ctx.resume();
  const url = URL.createObjectURL(new Blob([WORKLET], { type: "application/javascript" }));
  try {
    await ctx.audioWorklet.addModule(url);
  } finally {
    URL.revokeObjectURL(url);
  }

  const source = ctx.createMediaStreamSource(stream);
  const tap = new AudioWorkletNode(ctx, "koe-tap", { channelCount: 1, channelCountMode: "explicit" });
  const mute = ctx.createGain();
  mute.gain.value = 0; // 接到 destination 才會一直被處理，但不要真的播出麥克風聲音
  source.connect(tap).connect(mute).connect(ctx.destination);

  const blocks: { t: number; data: Float32Array }[] = [];
  tap.port.onmessage = (e: MessageEvent<{ t: number; data: Float32Array }>) => blocks.push(e.data);
  const sampleRate = ctx.sampleRate;

  const finish = async (): Promise<CapturedAudio> => {
    tap.port.postMessage("flush");
    await new Promise((r) => setTimeout(r, 60));
    source.disconnect();
    tap.disconnect();
    tap.port.onmessage = null;
    if (ctx.state !== "closed") await ctx.close().catch(() => {});
    if (!blocks.length) return { samples: new Float32Array(0), sampleRate, startTime: 0 };
    // 依每個區塊的時間戳放回正確位置（中間如果掉了區塊會補 0，不會讓後面的時間錯位）
    const t0 = blocks[0].t;
    const last = blocks[blocks.length - 1];
    const samples = new Float32Array(Math.round((last.t - t0) * sampleRate) + last.data.length);
    for (const b of blocks) samples.set(b.data, Math.round((b.t - t0) * sampleRate));
    return { samples, sampleRate, startTime: t0 };
  };

  // stop() 可以重複呼叫（例如 reset 與 stop 同時發生）：都拿到同一份結果，AudioContext 只關一次
  let stopped: Promise<CapturedAudio> | null = null;
  return {
    now: () => ctx.currentTime,
    stop: () => (stopped ??= finish()),
  };
}
