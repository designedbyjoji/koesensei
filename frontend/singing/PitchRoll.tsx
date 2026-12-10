"use client";

/**
 * PitchRoll：音高捲軸（畫面 5、6 對比播放、7 共用）。
 * 灰色長條 = 原曲目標音（依 keyShift 換算），藍線 = 使用者音高，唱準的部分變綠。
 *
 * 用 canvas + 自己的 requestAnimationFrame 迴圈，每一幀從 getTime()／userTrack 讀最新資料，
 * 所以父元件不需要每幀 re-render。
 */
import { useEffect, useRef } from "react";
import type { LyricLine, LyricWord, ScoringMode, Seconds, Semitones, TimeRange } from "@/contracts";
import { foldCents, hzToMidi, type PitchSample, shiftHz } from "@/frontend/shared/music";
import { TOLERANCE_CENTS } from "@/frontend/coach/scoring";
import { registerFakeSingerTarget } from "./fakeMic";
import { shouldConnect, smoothTrack } from "./pitchSmoothing";

export interface PitchRollProps {
  lines: LyricLine[];
  keyShift: Semitones;
  mode: ScoringMode;
  /** 目前歌曲時間（秒） */
  getTime: () => Seconds;
  /** 回傳使用者音高（依時間排序）；每幀呼叫一次，可以回傳持續 push 的同一個陣列 */
  getUserTrack: () => PitchSample[];
  /** 固定顯示範圍（對比播放用）；不給就以 getTime() 為中心捲動 */
  range?: TimeRange;
  windowSeconds?: number;
  height?: number;
}


const COLORS = {
  ref: "rgba(255,255,255,0.22)",
  refHit: "rgba(16,185,129,0.55)",
  user: "#3B82F6",
  hit: "#10B981",
  grid: "rgba(255,255,255,0.05)",
  playhead: "rgba(255,255,255,0.6)",
};

export function PitchRoll({ lines, keyShift, mode, getTime, getUserTrack, range, windowSeconds = 8, height = 280 }: PitchRollProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const props = useRef({ lines, keyShift, mode, getTime, getUserTrack, range, windowSeconds });
  useEffect(() => {
    props.current = { lines, keyShift, mode, getTime, getUserTrack, range, windowSeconds };
  });

  // 模擬麥克風（/dev）跟著這個捲軸唱；對比播放（有 range）不需要
  useEffect(() => {
    if (range) return;
    return registerFakeSingerTarget({ getTime, lines, keyShift });
  }, [range, getTime, lines, keyShift]);

  useEffect(() => {
    const canvas = canvasRef.current!;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    // 歌詞與音高範圍只在 lines／keyShift 改變時重算（長歌每幀重算太浪費）
    let cache: { lines: LyricLine[]; keyShift: number; words: LyricWord[]; midis: number[]; lo: number; hi: number } | null = null;
    const layout = (lines: LyricLine[], keyShift: number) => {
      if (cache?.lines === lines && cache.keyShift === keyShift) return cache;
      const words = lines
        .flatMap((l) => l.words)
        .filter((wd) => wd.targetHz !== null)
        .sort((a, b) => a.start - b.start);
      const midis = words.map((wd) => hzToMidi(shiftHz(wd.targetHz!, keyShift)));
      let lo = 60;
      let hi = 60;
      for (const m of midis) {
        lo = Math.min(lo, m);
        hi = Math.max(hi, m);
      }
      cache = { lines, keyShift, words, midis, lo: Math.floor(lo) - 4, hi: Math.ceil(hi) + 4 };
      return cache;
    };

    const draw = () => {
      const { lines, keyShift, mode, getTime, getUserTrack, range, windowSeconds } = props.current;
      const userTrack = getUserTrack();
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      const h = canvas.clientHeight;
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      const now = getTime();
      const t0 = range ? range.start : now - windowSeconds * 0.35;
      const t1 = range ? range.end : t0 + windowSeconds;
      const x = (t: number) => ((t - t0) / (t1 - t0)) * w;

      const { words, midis, lo, hi } = layout(lines, keyShift);
      const y = (m: number) => h - ((m - lo) / (hi - lo)) * h;
      const tol = TOLERANCE_CENTS[mode];

      // 格線：每 2 個半音
      ctx.strokeStyle = COLORS.grid;
      ctx.lineWidth = 1;
      for (let m = lo; m <= hi; m += 2) {
        ctx.beginPath();
        ctx.moveTo(0, y(m));
        ctx.lineTo(w, y(m));
        ctx.stroke();
      }

      // 二分搜尋：最後一個 start <= t 的字
      const targetAt = (t: number) => {
        let a = 0;
        let b = words.length;
        while (a < b) {
          const mid = (a + b) >> 1;
          if (words[mid].start <= t) a = mid + 1;
          else b = mid;
        }
        const i = a - 1;
        const inside = i >= 0 && t < words[i].end;
        // 字與字之間沒有目標音：用時間上最近的字當折八度的基準，線才不會掉到畫面外
        const nearest =
          i < 0 ? midis[0] ?? null : i + 1 >= words.length || t - words[i].end <= words[i + 1].start - t ? midis[i] : midis[i + 1];
        return { target: inside ? midis[i] : null, ref: nearest };
      };

      // 原曲目標音長條（唱準過半的字變綠）
      const barH = Math.max(6, (h / (hi - lo)) * 0.7);
      for (let wi = 0; wi < words.length; wi++) {
        const wd = words[wi];
        if (wd.end < t0 || wd.start > t1) continue;
        const m = midis[wi];
        const inWord = userTrack.slice(lowerBound(userTrack, wd.start), lowerBound(userTrack, wd.end));
        const hits = inWord.filter((s) => s.hz !== null && Math.abs(foldCents((hzToMidi(s.hz) - m) * 100)) <= tol).length;
        const hitWord = wd.end < now && inWord.length > 0 && hits / inWord.length >= 0.5;
        ctx.fillStyle = hitWord ? COLORS.refHit : COLORS.ref;
        ctx.beginPath();
        ctx.roundRect(x(wd.start), y(m) - barH / 2, Math.max(2, x(wd.end) - x(wd.start)), barH, barH / 2);
        ctx.fill();
      }

      // 使用者音高線：先折到目標音同一個八度，再去尖刺＋平滑（pitchSmoothing.ts），只影響畫面
      const first = lowerBound(userTrack, t0 - 0.2); // 多取一點，平滑視窗在左邊界也有鄰居
      let last = first;
      while (last < userTrack.length && userTrack[last].t <= t1) last++;
      const ts = new Float64Array(last - first);
      const ms = new Float64Array(last - first);
      const targets: (number | null)[] = new Array(last - first);
      for (let i = first; i < last; i++) {
        const s = userTrack[i];
        const k = i - first;
        ts[k] = s.t;
        const { target, ref } = targetAt(s.t);
        targets[k] = target;
        if (s.hz === null) {
          ms[k] = Number.NaN;
          continue;
        }
        const raw = hzToMidi(s.hz);
        ms[k] = ref === null ? raw : ref + foldCents((raw - ref) * 100) / 100;
      }
      const smooth = smoothTrack(ts, ms);

      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      let prev: { px: number; py: number; t: number; m: number } | null = null;
      for (let k = 0; k < smooth.length; k++) {
        const m = smooth[k];
        if (Number.isNaN(m)) continue; // 短暫沒聲音：不斷線，由 shouldConnect 判斷要不要接起來
        const target = targets[k];
        const hit = target !== null && Math.abs((m - target) * 100) <= tol;
        const p = { px: x(ts[k]), py: y(m), t: ts[k], m };
        if (prev && shouldConnect(p.t - prev.t, m - prev.m)) {
          ctx.strokeStyle = hit ? COLORS.hit : COLORS.user;
          ctx.beginPath();
          ctx.moveTo(prev.px, prev.py);
          ctx.lineTo(p.px, p.py);
          ctx.stroke();
        }
        prev = p;
      }

      // 播放位置
      if (now >= t0 && now <= t1) {
        ctx.strokeStyle = COLORS.playhead;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x(now), 0);
        ctx.lineTo(x(now), h);
        ctx.stroke();
      }

      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className="relative">
      <canvas ref={canvasRef} style={{ height }} className="block w-full" aria-label="音高捲軸：灰色是原曲的音，藍色是你唱的音，唱準時變綠" />
      <div className="pointer-events-none absolute bottom-2 right-3 flex gap-3 text-[11px] text-ink-3">
        <Legend color="bg-ref" label="原曲的音" />
        <Legend color="bg-user" label="你唱的音" />
        <Legend color="bg-hit" label="唱準" />
      </div>
    </div>
  );
}

/** 第一個 t >= target 的 index（userTrack 依時間排序） */
function lowerBound(track: PitchSample[], target: number): number {
  let lo = 0;
  let hi = track.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (track[mid].t < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-1.5 w-4 rounded-full ${color}`} />
      {label}
    </span>
  );
}
