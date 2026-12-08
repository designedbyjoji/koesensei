/**
 * B｜把錄音排到歌曲時間軸上（純函式，方便測試）。
 *
 * 錄音時一直記下「AudioContext 時間 ↔ 歌曲播放位置」的對照（ClockPair）。停止時依對照重建錄音：
 * 輸出的第 r 秒 = 歌曲播到 songStart + r × rate 的那一刻麥克風收到的聲音。
 * 所以暫停的空檔會被剪掉、0.75 倍速也對得上，C 就能直接用 AGENTS.md 的公式
 *   songTime = range.start + (recTime - latencyOffset) * playbackRate
 * （延遲補償不在這裡套用，原樣留給 C。）
 */

export interface ClockPair {
  ctxTime: number;
  songTime: number;
}

/** 一段連續播放：ctxTime = offset + songTime / rate，適用於 songTime ∈ [from, to] */
export interface PlaySegment {
  offset: number;
  from: number;
  to: number;
}

/**
 * 把對照點切成連續播放的段落（暫停、跳轉會讓 offset 突然改變），每段的 offset 取中位數，
 * 抵消 <audio>.currentTime 更新時間不規則造成的誤差。
 */
export function fitSegments(pairs: ClockPair[], rate: number, jump = 0.05): PlaySegment[] {
  const groups: { offsets: number[]; from: number; to: number }[] = [];
  let prevOffset = Number.NaN;
  for (const p of pairs) {
    const offset = p.ctxTime - p.songTime / rate;
    const g = groups.at(-1);
    if (!g || Math.abs(offset - prevOffset) > jump || p.songTime < g.to) {
      groups.push({ offsets: [offset], from: p.songTime, to: p.songTime });
    } else {
      g.offsets.push(offset);
      g.to = p.songTime;
    }
    prevOffset = offset;
  }
  return groups.map((g) => ({ offset: median(g.offsets), from: g.from, to: g.to }));
}

export interface AlignOptions {
  songStart: number;
  songEnd: number;
  rate: number;
}

/**
 * 依播放段落從原始錄音取樣，輸出排在歌曲時間軸上的錄音（取樣率和輸入相同）。
 * input[0] 在 AudioContext 時鐘上的時間是 inputStart。沒有對應錄音的地方補 0。
 */
export function alignToSong(
  input: Float32Array,
  inputStart: number,
  sampleRate: number,
  segments: PlaySegment[],
  { songStart, songEnd, rate }: AlignOptions,
): Float32Array {
  const n = Math.max(0, Math.round(((songEnd - songStart) / rate) * sampleRate));
  const out = new Float32Array(n);
  if (!segments.length) return out;
  let si = 0;
  for (let k = 0; k < n; k++) {
    const s = songStart + (k / sampleRate) * rate;
    // 用「已經開始」的最後一段；第一段之前就往前外插
    while (si + 1 < segments.length && segments[si + 1].from <= s) si++;
    const ctxTime = segments[si].offset + s / rate;
    const pos = (ctxTime - inputStart) * sampleRate;
    const i = Math.floor(pos);
    if (i < 0 || i + 1 >= input.length) continue;
    const frac = pos - i;
    out[k] = input[i] * (1 - frac) + input[i + 1] * frac;
  }
  return out;
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
