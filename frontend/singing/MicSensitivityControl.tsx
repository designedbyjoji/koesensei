"use client";

/**
 * 麥克風靈敏度（放在 DeviceCheck 裡，畫面 4、9）。
 * 音量表顯示目前音量與門檻；「自動校正」先量 2 秒環境噪音、再量 3 秒歌聲，門檻設在兩者中間；
 * 滑桿可以手動微調。設定依麥克風分開存，usePitch 會自動套用（見 micSensitivity.ts）。
 */
import { Loader2, SlidersHorizontal } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { noteName } from "@/frontend/shared/music";
import { Button, Toggle, cx } from "@/frontend/shared/ui";
import { setEchoCancelEnabled, useEchoCancelEnabled } from "./audioEngine";
import {
  chooseGate,
  gateToSlider,
  micKey,
  rmsToDb,
  setMicSensitivity,
  sliderToGate,
  useMicSensitivity,
} from "./micSensitivity";
import { usePitch } from "./usePitch";

const SILENCE_SECONDS = 2;
const VOICE_SECONDS = 3;
const METER_MIN_DB = -70;
const METER_MAX_DB = -10;
const meterPos = (rms: number) =>
  `${Math.min(100, Math.max(0, ((rmsToDb(rms) - METER_MIN_DB) / (METER_MAX_DB - METER_MIN_DB)) * 100))}%`;

type Step = "silence" | "voice";

export function MicSensitivityControl({
  stream,
  requestStream,
}: {
  stream: MediaStream | null;
  requestStream: () => Promise<MediaStream | null>;
}) {
  const key = micKey(stream);
  const setting = useMicSensitivity(key);
  const pitch = usePitch(stream);
  const echoCancel = useEchoCancelEnabled();
  const [step, setStep] = useState<Step | null>(null);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState<{ tone: "ok" | "warn"; text: string } | null>(null);
  const cancelled = useRef(false);
  useEffect(() => {
    cancelled.current = false;
    return () => {
      cancelled.current = true;
    };
  }, []);

  /** 每 50 ms 記一次音量，持續 seconds 秒 */
  async function measure(seconds: number): Promise<number[]> {
    const values: number[] = [];
    const t0 = performance.now();
    while (performance.now() - t0 < seconds * 1000) {
      if (cancelled.current) throw new Error("cancelled");
      await new Promise((r) => setTimeout(r, 50));
      values.push(pitch.read().rms);
      setProgress((performance.now() - t0) / (seconds * 1000));
    }
    return values;
  }

  async function calibrate() {
    const s = stream ?? (await requestStream());
    if (!s) return;
    setMessage(null);
    try {
      await new Promise((r) => setTimeout(r, 400)); // 等音高偵測開始跑
      setStep("silence");
      const silence = await measure(SILENCE_SECONDS);
      setStep("voice");
      const singing = await measure(VOICE_SECONDS);
      const r = chooseGate(silence, singing);
      setMicSensitivity(micKey(s), { gate: r.gate, noise: r.noise, voice: r.voice, calibratedAt: new Date().toISOString() });
      setMessage(
        r.problem === "quiet"
          ? { tone: "warn", text: "歌聲太小：靠近麥克風一點，或到系統設定調高輸入音量，再校正一次。" }
          : r.problem === "noisy"
            ? { tone: "warn", text: `環境噪音偏大（歌聲只比噪音大 ${Math.round(r.snrDb)} dB），小聲的地方可能抓不到。` }
            : { tone: "ok", text: `校正完成：歌聲比環境噪音大 ${Math.round(r.snrDb)} dB。` },
      );
    } catch {
      // 卸載時中止
    } finally {
      if (!cancelled.current) setStep(null);
    }
  }

  const gate = setting.gate;
  const above = pitch.rms >= gate;

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="mb-2 flex items-center gap-2 text-sm">
        <SlidersHorizontal className="h-4 w-4 text-ink-3" />
        麥克風靈敏度
        <Button className="ml-auto" onClick={() => void calibrate()} disabled={step !== null}>
          {step && <Loader2 className="h-4 w-4 animate-spin" />}
          自動校正
        </Button>
      </div>

      {/* 音量表：藍 = 抓到音高，淺灰 = 有聲音但不是穩定的音（氣音、噪音），深灰 = 低於門檻 */}
      <div className="relative h-3 overflow-hidden rounded-full bg-white/5">
        <div
          className={cx("h-full rounded-full transition-[width] duration-100", pitch.hz ? "bg-user" : above ? "bg-ink-2" : "bg-ink-3")}
          style={{ width: stream ? meterPos(pitch.rms) : "0%" }}
        />
        <div className="absolute top-0 h-full w-0.5 bg-warn" style={{ left: meterPos(gate) }} title="門檻" />
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-ink-3">
        <span>{stream ? (pitch.hz ? `偵測到 ${noteName(pitch.hz)}` : above ? "有聲音，但沒有穩定的音高" : "低於門檻（視為安靜）") : "麥克風未開啟"}</span>
        <span>黃線 = 門檻</span>
      </div>

      {step && (
        <div className="mt-3 rounded-lg border border-user/30 bg-user/10 px-3 py-2 text-sm">
          {step === "silence" ? `1/2　請保持安靜 ${SILENCE_SECONDS} 秒…` : `2/2　用平常唱歌的音量唱「啊——」${VOICE_SECONDS} 秒`}
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-user" style={{ width: `${Math.round(progress * 100)}%` }} />
          </div>
        </div>
      )}

      <label className="mt-3 flex items-center gap-3 text-sm text-ink-2">
        <span className="shrink-0 text-xs text-ink-3">低</span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(gateToSlider(gate))}
          onChange={(e) => setMicSensitivity(key, { ...setting, gate: sliderToGate(Number(e.target.value)) })}
          className="w-full accent-user"
          aria-label="麥克風靈敏度"
        />
        <span className="shrink-0 text-xs text-ink-3">高</span>
      </label>
      <div className="mt-1 flex items-center gap-2 text-xs text-ink-3">
        {setting.calibratedAt && setting.noise !== undefined && setting.voice !== undefined
          ? `已校正：噪音 ${Math.round(rmsToDb(setting.noise))} dB、歌聲 ${Math.round(rmsToDb(setting.voice))} dB`
          : "尚未校正，使用預設值"}
        {setting.calibratedAt && (
          <button type="button" className="ml-auto underline hover:text-ink-2" onClick={() => setMicSensitivity(key, null)}>
            恢復預設
          </button>
        )}
      </div>
      <p className="mt-1 text-xs text-ink-3">唱歌時音高線常斷掉就調高；安靜時也出現亂跳的線就調低。</p>
      {message && <div className={cx("mt-2 text-sm", message.tone === "ok" ? "text-hit" : "text-warn")}>{message.text}</div>}

      <div className="mt-3 flex flex-col gap-1">
        <Toggle checked={echoCancel} onChange={setEchoCancelEnabled} label="唱歌時消除喇叭播出的伴奏" />
        <p className="text-xs text-ink-3">
          用喇叭外放時，伴奏會被麥克風收進去，蓋過歌聲、讓音高線斷斷續續；開著會即時把它減掉。戴耳機唱可以關掉。
        </p>
      </div>
    </div>
  );
}
