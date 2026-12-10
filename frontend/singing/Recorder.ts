"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { type MicCapture, startMicCapture } from "./micCapture";
import { alignToSong, type ClockPair, fitSegments } from "./recordAlign";
import { encodeWavMono, resampleMono, TARGET_SAMPLE_RATE } from "./wav";

export type RecorderState = "inactive" | "recording" | "paused";

/** 錄音要對齊的歌曲時鐘（通常是 StemPlayer） */
export interface SongClock {
  /** 目前歌曲播放位置（秒），例如 () => player.currentTime */
  getSongTime: () => number;
  /** 演唱範圍的開始（SingingSession.range.start） */
  songStart: number;
  /** 播放速度（SingingSession.playbackRate），預設 1 */
  rate?: number;
}

/**
 * 錄下麥克風聲音。stop() 回傳統一格式的 WAV mono 16 kHz Blob（沒有麥克風時回傳 null）。
 *
 * 傳入 SongClock 時，錄音會排到歌曲時間軸上：錄音第 0 秒 = 歌曲播到 songStart 的那一刻，
 * 暫停的空檔會剪掉、變速也對得上（見 recordAlign.ts）。請在 player.play() 之前呼叫 start()。
 * 延遲補償值不在這裡套用，而是寫進 SingingSession.latencyOffset 交給 C。
 */
export function useRecorder(stream: MediaStream | null) {
  const capture = useRef<Promise<MicCapture | null> | null>(null);
  const pairs = useRef<ClockPair[]>([]);
  const clock = useRef<Required<SongClock> | null>(null);
  const timer = useRef<number | null>(null);
  const [state, setState] = useState<RecorderState>("inactive");
  const stateRef = useRef<RecorderState>("inactive");
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const stopTimer = () => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
  };

  const start = useCallback(
    async (songClock?: SongClock) => {
      if (!stream) return;
      pairs.current = [];
      const pending = startMicCapture(stream).catch(() => null);
      capture.current = pending;
      const cap = await pending;
      if (!cap) return;
      if (capture.current !== pending) {
        void cap.stop(); // 等待中被 reset／重新 start 取代：釋放這個 AudioContext 和麥克風節點
        return;
      }

      // 沒有給歌曲時鐘時，用「錄音中的累積時間」當時鐘（暫停的部分一樣會剪掉）
      let virtual = 0;
      let lastCtx = cap.now();
      const fallback = () => virtual;
      clock.current = songClock
        ? { getSongTime: songClock.getSongTime, songStart: songClock.songStart, rate: songClock.rate ?? 1 }
        : { getSongTime: fallback, songStart: 0, rate: 1 };

      let lastSong = Number.NaN;
      timer.current = window.setInterval(() => {
        const now = cap.now();
        if (!songClock && stateRef.current === "recording") virtual += now - lastCtx;
        lastCtx = now;
        const song = clock.current!.getSongTime();
        if (song !== lastSong) {
          pairs.current.push({ ctxTime: now, songTime: song });
          lastSong = song;
        }
      }, 10);
      setState("recording");
    },
    [stream],
  );

  const pause = useCallback(() => setState((s) => (s === "recording" ? "paused" : s)), []);
  const resume = useCallback(() => setState((s) => (s === "paused" ? "recording" : s)), []);

  const stop = useCallback(async (): Promise<Blob | null> => {
    stopTimer();
    const pending = capture.current;
    capture.current = null;
    setState("inactive");
    const cap = await pending;
    if (!cap) return null;
    const rec = await cap.stop();
    const c = clock.current;
    if (!c || pairs.current.length < 2 || rec.samples.length === 0) return null;

    const input = await resampleMono(rec.samples, rec.sampleRate, TARGET_SAMPLE_RATE);
    const segments = fitSegments(pairs.current, c.rate);
    const lastSong = Math.max(...pairs.current.map((p) => p.songTime));
    // 多留 0.5 秒：最後一句的聲音要晚 latencyOffset 才進到麥克風
    const aligned = alignToSong(input, rec.startTime, TARGET_SAMPLE_RATE, segments, {
      songStart: c.songStart,
      songEnd: lastSong + 0.5 * c.rate,
      rate: c.rate,
    });
    return encodeWavMono(aligned, TARGET_SAMPLE_RATE);
  }, []);

  /** 丟掉這次錄音 */
  const reset = useCallback(() => {
    stopTimer();
    const pending = capture.current;
    capture.current = null;
    pairs.current = [];
    void pending?.then((cap) => cap?.stop());
    setState("inactive");
  }, []);

  useEffect(() => () => reset(), [reset]);

  return { state, start, pause, resume, stop, reset };
}
