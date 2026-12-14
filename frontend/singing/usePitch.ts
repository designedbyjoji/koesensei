"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Hz } from "@/contracts";
import { createEchoCanceller, type EchoCanceller } from "./audioEngine";
import { micKey, useMicSensitivity } from "./micSensitivity";
import { createPitchTracker } from "./pitchTracker";
import { detectPitch, type PitchEstimate } from "./yin";

export const PITCH_WINDOW = 2048;
/**
 * YIN 的退讓門檻（yin.ts 預設 0.25）。即時偵測用寬一點的 0.35：寧可偶爾多抓到雜音，也不要漏掉使用者的聲音。
 * 用真實歌曲錄音回放：唱歌時抓到 78.5% → 82%，沒唱時誤判 2.6% → 6%（尖刺由 pitchTracker 去掉）。
 */
export const LIVE_YIN_FALLBACK = 0.35;

export interface PitchReading extends PitchEstimate {
  /**
   * 這個估計值大約代表多久以前的聲音（秒）：分析的是最近 PITCH_WINDOW 個樣本，
   * 實測起音後約 22～38 ms 才偵測得到（低音較慢），取窗長一半（約 21～23 ms）。
   * 記錄音高的時間要再減掉它：t = currentTime - (latencyOffset + lag) * playbackRate
   */
  lag: number;
  /** 這一幀實際用的噪音門檻（開回音消除時會隨伴奏音量自動提高） */
  gate?: number;
}

/**
 * 回音消除剛開始學（第一次播放、或濾波器發散被重設後）的前幾秒，伴奏還消不乾淨，
 * 殘留的伴奏（尤其是第一次出現的低音）會被當成歌聲。這段期間門檻至少 = 原始麥克風音量 × 0.5：
 * 伴奏殘留在消除後只剩原始音量的 0.1～0.6 倍，會被擋掉；人聲幾乎不會被消掉，通常仍高於一半。
 * 用實測錄音回放：前奏誤判 36 幀 → 7 幀；就算一開始就唱，人聲幀仍保留約 86%（最差情況估計）。
 * 學夠之後恢復原本的低門檻（消除喇叭聲就是為了能用低門檻抓到小聲的歌聲）。
 */
export const AEC_WARMUP_SECONDS = 3;
/** 回音消除時門檻跟著殘留伴奏提高的比例（寧可偶爾多抓到雜音，也不要漏掉小聲的歌聲） */
export const ECHO_GATE_RATIO = 0.5;
export const AEC_WARMUP_MIC_RATIO = 0.5;

/** 開回音消除時這一幀的門檻（純函式，方便測試） */
export function echoGate(
  calibrated: number,
  floorLow: number,
  aec: { echoRms: number; micRms: number; trainedSeconds: number; playing: boolean },
): number {
  // 0.5 倍：消除後殘留的伴奏比估計回音小很多；用真實歌曲錄音回放，小聲唱的句子抓到 8% → 29%，沒唱時誤判 6.1% → 7.3%
  let gate = Math.max(calibrated, ECHO_GATE_RATIO * Math.min(2 * floorLow, aec.echoRms));
  if (aec.playing && aec.trainedSeconds < AEC_WARMUP_SECONDS) gate = Math.max(gate, AEC_WARMUP_MIC_RATIO * aec.micRms);
  return gate;
}

const DEFAULT_LAG = PITCH_WINDOW / 2 / 48000;
const SILENT: PitchReading = { hz: null, clarity: 0, rms: 0, lag: DEFAULT_LAG };

/**
 * 即時音高偵測（YIN）。
 *
 * - read()：讀「這一刻」的估計值 { hz, clarity, rms, lag }，給 requestAnimationFrame 迴圈用（不觸發 re-render）
 * - hz / rms：約 10 Hz 更新一次的 React state，給畫面顯示用
 *
 * 用在畫面 1（音域測試）、5（完整演唱）、7（段落練習）。
 *
 * echoCancel：分析「消掉喇叭聲」後的麥克風（audioEngine.ts；要搭配 useStemPlayer 的 echoReference）。
 * 這時門檻 = max(校正門檻, 0.5 × min(最近 4 秒消除後音量最低值 × 2, 估計的回音音量))：
 * 伴奏大聲、還沒消乾淨的地方門檻跟著提高，避免把殘留的伴奏當成歌聲；沒播放時和平常一樣。
 * 剛開始學的前 AEC_WARMUP_SECONDS 秒另外至少 = 原始麥克風音量 × 0.5（見 echoGate）。
 */
export function usePitch(
  stream: MediaStream | null,
  { enabled = true, echoCancel = false }: { enabled?: boolean; echoCancel?: boolean } = {},
) {
  const latest = useRef<PitchReading>(SILENT);
  const [display, setDisplay] = useState<{ hz: Hz | null; rms: number }>({ hz: null, rms: 0 });
  // 噪音門檻依麥克風各自校正（micSensitivity.ts）；放 ref，調滑桿時不用重開 AudioContext
  const { gate } = useMicSensitivity(micKey(stream));
  const gateRef = useRef(gate);
  useEffect(() => {
    gateRef.current = gate;
  }, [gate]);

  useEffect(() => {
    if (!stream || !enabled) return;
    let raf = 0;
    let disposed = false;
    let teardown = () => {};

    const run = (ctx: BaseAudioContext, input: AudioNode, aec: EchoCanceller | null) => {
      const analyser = ctx.createAnalyser();
      analyser.fftSize = PITCH_WINDOW;
      input.connect(analyser);
      const lag = PITCH_WINDOW / 2 / ctx.sampleRate;
      const buf = new Float32Array(analyser.fftSize);
      // 去掉一兩幀突然跳很遠的音高，先在附近重新判斷（pitchTracker.ts）
      const tracker = createPitchTracker();
      // 最近 4 秒（每 100 ms 一格）消除後的音量，取最低值當「底噪」
      const floor = new Float32Array(40).fill(Infinity);
      let fi = 0;
      let lastFloor = performance.now(); // 第一格要等真的量到音量後才記
      let lastUi = 0;
      let lastRms = 0;
      const loop = (now: number) => {
        analyser.getFloatTimeDomainData(buf);
        let gate = gateRef.current;
        if (aec) {
          if (now - lastFloor >= 100) {
            lastFloor = now;
            floor[fi] = lastRms;
            fi = (fi + 1) % floor.length;
          }
          let lo = Infinity;
          for (const v of floor) lo = Math.min(lo, v);
          gate = echoGate(gate, lo, {
            echoRms: aec.echoRms(),
            micRms: aec.micRms(),
            trainedSeconds: aec.trainedSeconds(),
            playing: aec.playing(),
          });
        }
        const opts = { minRms: gate, fallback: LIVE_YIN_FALLBACK };
        const est = tracker.next(ctx.currentTime, detectPitch(buf, ctx.sampleRate, opts), (fmin, fmax) =>
          detectPitch(buf, ctx.sampleRate, { ...opts, fmin, fmax }),
        );
        latest.current = { ...est, lag, gate };
        lastRms = latest.current.rms;
        if (now - lastUi > 100) {
          lastUi = now;
          setDisplay({ hz: latest.current.hz, rms: latest.current.rms });
        }
        raf = requestAnimationFrame(loop);
      };
      raf = requestAnimationFrame(loop);
      return () => {
        cancelAnimationFrame(raf);
        input.disconnect(analyser);
      };
    };

    if (echoCancel) {
      void createEchoCanceller(stream).then((aec) => {
        if (disposed) return aec?.dispose();
        if (aec) {
          void aec.ctx.resume().catch(() => {});
          const stop = run(aec.ctx, aec.output, aec);
          teardown = () => {
            stop();
            aec.dispose();
          };
        } else teardown = plain(); // 不支援 AudioWorklet：退回不消除
      });
    } else teardown = plain();

    function plain() {
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(stream!);
      const stop = run(ctx, source, null);
      return () => {
        stop();
        source.disconnect();
        if (ctx.state !== "closed") void ctx.close().catch(() => {});
      };
    }

    return () => {
      disposed = true;
      teardown();
      latest.current = SILENT;
    };
  }, [stream, enabled, echoCancel]);

  const read = useCallback(() => latest.current, []);
  return { read, hz: display.hz, rms: display.rms };
}
