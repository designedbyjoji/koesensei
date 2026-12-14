"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Hz } from "@/contracts";
import { detectPitch, type PitchEstimate } from "./yin";

export const PITCH_WINDOW = 2048;

export interface PitchReading extends PitchEstimate {
  /**
   * 這個估計值大約代表多久以前的聲音（秒）：分析的是最近 PITCH_WINDOW 個樣本，
   * 實測起音後約 22～38 ms 才偵測得到（低音較慢），取窗長一半（約 21～23 ms）。
   * 記錄音高的時間要再減掉它：t = currentTime - (latencyOffset + lag) * playbackRate
   */
  lag: number;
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
 */
export function usePitch(stream: MediaStream | null, { enabled = true }: { enabled?: boolean } = {}) {
  const latest = useRef<PitchReading>(SILENT);
  const [display, setDisplay] = useState<{ hz: Hz | null; rms: number }>({ hz: null, rms: 0 });

  useEffect(() => {
    if (!stream || !enabled) return;
    const ctx = new AudioContext();
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = PITCH_WINDOW;
    const lag = PITCH_WINDOW / 2 / ctx.sampleRate;
    source.connect(analyser);
    const buf = new Float32Array(analyser.fftSize);
    let raf = 0;
    let lastUi = 0;
    const loop = (now: number) => {
      analyser.getFloatTimeDomainData(buf);
      latest.current = { ...detectPitch(buf, ctx.sampleRate), lag };
      if (now - lastUi > 100) {
        lastUi = now;
        setDisplay({ hz: latest.current.hz, rms: latest.current.rms });
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      source.disconnect();
      void ctx.close();
      latest.current = SILENT;
    };
  }, [stream, enabled]);

  const read = useCallback(() => latest.current, []);
  return { read, hz: display.hz, rms: display.rms };
}
