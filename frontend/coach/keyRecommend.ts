/**
 * Key 推薦（前端版，mock 模式用）。規則與 backend/coach/key_recommend.py 完全相同，改其中一邊要同步改另一邊：
 *
 * - 每個有歌詞的段落取原調最低／最高音（MIDI）。
 * - 某個 key 下，段落最高音 > 使用者最高音 - 1 半音 → 偏高；最低音 < 使用者最低音 - 1 半音 → 偏低。
 * - 選 cost 最小的 key：偏高的半音數 × 1.0 + 偏低的半音數 × 0.5（唱不上去比唱不下去難受）。
 * - 上次最難的段落平均偏低超過 20 音分 → 稍微偏好低一點的 key。
 * - 同分時選最接近原調的。
 */
import type { KeyOption, KeyRecommendation, KeyRecommendationRequest, SectionKeyHint, SongData } from "@/contracts";
import { hzToMidi } from "@/frontend/shared/music";

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const HIGH_WEIGHT = 1.0;
const LOW_WEIGHT = 0.5;
const FLAT_BIAS = 0.25;
const FLAT_BIAS_CENTS = -20;

interface SectionRange {
  sectionId: string;
  label: string;
  lo: number;
  hi: number;
}

const round2 = (x: number) => Math.round(x * 100) / 100;

export function midiName(m: number): string {
  const r = Math.round(m);
  return `${NOTE_NAMES[((r % 12) + 12) % 12]}${Math.floor(r / 12) - 1}`;
}

function sectionRanges(song: SongData): SectionRange[] {
  return song.sections.flatMap((s) => {
    const ms = song.lines
      .filter((l) => l.sectionId === s.id)
      .flatMap((l) => l.words.flatMap((w) => (w.targetHz ? [round2(hzToMidi(w.targetHz))] : [])));
    return ms.length ? [{ sectionId: s.id, label: s.label, lo: Math.min(...ms), hi: Math.max(...ms) }] : [];
  });
}

function hints(ranges: SectionRange[], k: number, userLow: number, userHigh: number): SectionKeyHint[] {
  return ranges.map(({ sectionId, lo: lo0, hi: hi0 }) => {
    const lo = lo0 + k;
    const hi = hi0 + k;
    if (hi > userHigh - 1) return { sectionId, tendency: "high", detail: `最高音 ${midiName(hi)} 接近或超過你的最高音，容易唱不上去` };
    if (lo < userLow - 1) return { sectionId, tendency: "low", detail: `最低音 ${midiName(lo)} 低於你的最低音，聲音可能會虛` };
    return { sectionId, tendency: "ok", detail: `落在 ${midiName(lo)}–${midiName(hi)}，在你的音域內` };
  });
}

function summary(hs: SectionKeyHint[]): string {
  const highs = hs.filter((h) => h.tendency === "high").length;
  const lows = hs.filter((h) => h.tendency === "low").length;
  if (!highs && !lows) return "每一段都在你的音域內。";
  return [highs && `${highs} 段可能偏高`, lows && `${lows} 段可能偏低`].filter(Boolean).join("、") + "。";
}

function cost(ranges: SectionRange[], k: number, userLow: number, userHigh: number): number {
  return ranges.reduce(
    (c, { lo, hi }) => c + Math.max(0, hi + k - (userHigh - 1)) * HIGH_WEIGHT + Math.max(0, userLow - 1 - (lo + k)) * LOW_WEIGHT,
    0,
  );
}

function reason(ranges: SectionRange[], hardest: SectionRange, k: number, userLow: number, userHigh: number, flatCents: number | null) {
  const last = flatCents !== null ? `，上次在這段平均偏低 ${Math.abs(Math.round(flatCents))} 音分` : "";
  if (k === 0) return `原調每一段大致都在你的音域內（你的音域 ${midiName(userLow)}–${midiName(userHigh)}），直接用原調唱就好${last}。`;
  if (k < 0)
    return (
      `原調${hardest.label}落在 ${midiName(hardest.lo)}–${midiName(hardest.hi)}，貼近你的最高音 ${midiName(userHigh)}${last}。` +
      `降 ${-k} key 後落在 ${midiName(hardest.lo + k)}–${midiName(hardest.hi + k)}，比較不容易唱不上去。`
    );
  const lowest = ranges.reduce((a, b) => (b.lo < a.lo ? b : a));
  return (
    `原調${lowest.label}最低到 ${midiName(lowest.lo)}，低於你的最低音 ${midiName(userLow)}。` +
    `升 ${k} key 後落在 ${midiName(lowest.lo + k)}–${midiName(lowest.hi + k)}，聲音比較不會虛。`
  );
}

export function recommendKey(song: SongData, req: Pick<KeyRecommendationRequest, "profile" | "previousSectionOffsets">): KeyRecommendation {
  const ranges = sectionRanges(song);
  const keys = song.availableKeys.length ? [...song.availableKeys].sort((a, b) => a - b) : [0];
  const { rangeLowHz, rangeHighHz } = req.profile;

  if (rangeLowHz === null || rangeHighHz === null || !ranges.length) {
    return {
      songId: song.id,
      recommendedKey: keys.includes(0) ? 0 : keys[Math.floor(keys.length / 2)],
      reason: "還沒做音域測試，先用原調；做完音域測試後會給你更準的建議。",
      options: keys.map((k) => ({ keyShift: k, summary: "還沒做音域測試，無法判斷。", sectionHints: [] })),
    };
  }

  const userLow = hzToMidi(rangeLowHz);
  const userHigh = hzToMidi(rangeHighHz);
  const hardest = ranges.reduce((a, b) => (b.hi > a.hi ? b : a));
  const offsets = new Map(req.previousSectionOffsets.map((o) => [o.sectionId, o.meanCents]));
  const hardestOffset = offsets.get(hardest.sectionId) ?? 0;
  const flatLastTime = hardestOffset < FLAT_BIAS_CENTS;

  const totalCost = (k: number) => Math.round((cost(ranges, k, userLow, userHigh) + (flatLastTime ? FLAT_BIAS * k : 0)) * 1e6) / 1e6;
  const best = [...keys].sort((a, b) => totalCost(a) - totalCost(b) || Math.abs(a) - Math.abs(b) || a - b)[0];
  const options: KeyOption[] = keys.map((k) => {
    const hs = hints(ranges, k, userLow, userHigh);
    return { keyShift: k, summary: summary(hs), sectionHints: hs };
  });

  return {
    songId: song.id,
    recommendedKey: best,
    reason: reason(ranges, hardest, best, userLow, userHigh, flatLastTime ? hardestOffset : null),
    options,
  };
}
