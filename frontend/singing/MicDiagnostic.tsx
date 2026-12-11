"use client";

/**
 * /dev｜麥克風診斷錄音：查「為什麼音高線斷斷續續／不夠靈敏」。
 * 同時錄下麥克風原始聲音（原始取樣率，不重取樣）和每一幀即時偵測到的結果（hz、clarity、rms），
 * 停止後下載兩個檔案：
 * - koe-mic-<時間>.wav：麥克風原始聲音（mono 16-bit）；
 *   開著「消除喇叭聲」時改成 3 聲道：1 = 麥克風原始、2 = 參考訊號（正在播的伴奏＋導唱）、3 = 消除後（音高偵測實際分析的聲音）
 * - koe-mic-<時間>.json：每幀的偵測結果（時間和 WAV 對齊）、當時的門檻、麥克風實際設定（AGC／回音消除有沒有真的關掉）
 * 離線重跑同一段聲音，就能分清楚每一個沒抓到的地方是太小聲、不夠「像音高」（氣音／雜音），還是八度誤判。
 */
import { Download, Loader2, Mic, Square } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button, cx } from "@/frontend/shared/ui";
import { getActiveEchoCanceller } from "./audioEngine";
import { startMicCapture } from "./micCapture";
import { micKey, useMicSensitivity } from "./micSensitivity";
import { LIVE_YIN_FALLBACK, PITCH_WINDOW, type PitchReading } from "./usePitch";
import { encodeWavChannels, encodeWavMono } from "./wav";

const MAX_SECONDS = 60;

interface Frame {
  /** 錄音 AudioContext 的時間（秒），和 JSON 的 wavStartTime 相減 = WAV 裡的秒數 */
  ctxTime: number;
  songTime: number;
  hz: number | null;
  clarity: number;
  rms: number;
  /** 這一幀用的門檻（開回音消除時會隨伴奏變動） */
  gate: number | null;
}

export function MicDiagnostic({
  stream,
  readPitch,
  getSongTime,
}: {
  stream: MediaStream | null;
  readPitch: () => PitchReading;
  getSongTime: () => number;
}) {
  const key = micKey(stream);
  const { gate } = useMicSensitivity(key);
  const [state, setState] = useState<"idle" | "recording" | "saving">("idle");
  const [elapsed, setElapsed] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const stopRef = useRef<(() => Promise<void>) | null>(null);
  useEffect(() => () => void stopRef.current?.(), []);

  async function start() {
    if (!stream) return;
    setError(null);
    // 有回音消除在跑：錄三軌（同一個時鐘）；沒有就錄原始麥克風
    const aec = getActiveEchoCanceller();
    let cap: { now(): number; stop(): Promise<{ channels: Float32Array[]; sampleRate: number; startTime: number }> };
    try {
      if (aec) {
        const stopRec = aec.record();
        cap = {
          now: () => aec.ctx.currentTime,
          stop: async () => {
            const r = await stopRec();
            return { channels: [r.mic, r.ref, r.out], sampleRate: r.sampleRate, startTime: r.startTime };
          },
        };
      } else {
        const raw = await startMicCapture(stream);
        cap = {
          now: raw.now,
          stop: async () => {
            const r = await raw.stop();
            return { channels: [r.samples], sampleRate: r.sampleRate, startTime: r.startTime };
          },
        };
      }
    } catch (e) {
      setError(`無法開始錄音：${(e as Error).message}`);
      return;
    }
    const frames: Frame[] = [];
    const startedAt = performance.now();
    const startedIso = new Date().toISOString();
    let raf = 0;
    let lastUi = 0;
    let stopping = false;

    const stop = async () => {
      if (stopping) return;
      stopping = true;
      stopRef.current = null;
      cancelAnimationFrame(raf);
      setState("saving");
      const rec = await cap.stop();
      const track = stream.getAudioTracks()[0];
      const stamp = startedIso.replace(/[:.]/g, "-");
      download(
        rec.channels.length === 1 ? encodeWavMono(rec.channels[0], rec.sampleRate) : encodeWavChannels(rec.channels, rec.sampleRate),
        `koe-mic-${stamp}.wav`,
      );
      const meta = {
        version: 2,
        channels: rec.channels.length === 1 ? ["mic"] : ["mic", "reference", "cleaned"],
        echoCancel: rec.channels.length > 1,
        recordedAt: startedIso,
        userAgent: navigator.userAgent,
        mic: key,
        trackSettings: track?.getSettings() ?? null,
        trackConstraints: track?.getConstraints() ?? null,
        wavSampleRate: rec.sampleRate,
        wavStartTime: rec.startTime,
        gate,
        detector: { algorithm: "yin", window: PITCH_WINDOW, threshold: 0.15, fallback: LIVE_YIN_FALLBACK, fmin: 70, fmax: 1000, spikeTracker: true },
        frames,
      };
      download(new Blob([JSON.stringify(meta)], { type: "application/json" }), `koe-mic-${stamp}.json`);
      setState("idle");
      setElapsed(0);
    };

    const loop = (now: number) => {
      const p = readPitch();
      frames.push({ ctxTime: cap.now(), songTime: getSongTime(), hz: p.hz, clarity: p.clarity, rms: p.rms, gate: p.gate ?? null });
      const sec = (now - startedAt) / 1000;
      if (now - lastUi > 200) {
        lastUi = now;
        setElapsed(sec);
      }
      if (sec >= MAX_SECONDS) {
        void stop();
        return;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    stopRef.current = stop;
    setState("recording");
  }

  return (
    <div className="flex flex-col gap-2 rounded-lg border border-line p-3 text-sm">
      <div className="flex items-center gap-2">
        <Mic className="h-4 w-4 text-ink-3" />
        麥克風診斷錄音
        <span className="text-xs text-ink-3">（門檻 {gate.toFixed(4)}）</span>
        {state === "recording" ? (
          <Button className="ml-auto" onClick={() => void stopRef.current?.()}>
            <Square className="h-4 w-4 text-fail" />
            停止並下載（{Math.floor(elapsed)} 秒）
          </Button>
        ) : (
          <Button className="ml-auto" onClick={() => void start()} disabled={!stream || state === "saving"}>
            {state === "saving" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            開始錄
          </Button>
        )}
      </div>
      <p className={cx("text-xs", error ? "text-warn" : "text-ink-3")}>
        {error ??
          (stream
            ? `照平常的方式唱（可以邊播放伴奏邊唱），最多 ${MAX_SECONDS} 秒。停止後會下載 .wav（${getActiveEchoCanceller() ? "3 軌：麥克風原始／播出的伴奏／消除後" : "麥克風原始聲音"}）和 .json（每一幀的偵測結果），用來離線找出沒抓到音高的原因。`
            : "麥克風還沒開啟。")}
      </p>
    </div>
  );
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
