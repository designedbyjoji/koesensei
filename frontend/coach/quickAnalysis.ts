/**
 * C｜前端簡化版分析：mock 模式下用畫面 5 即時收到的音高樣本產生 AnalysisResult，
 * 讓沒有後端時報告也反映「這次真的唱了什麼」。正式版在 backend/coach/scoring.py（pYIN + 精確判定）。
 */
import type { AnalysisResult, Issue, SectionScore, SingingSession, SongData, Timing } from "@/contracts";
import { newId } from "@/frontend/shared/api-client";
import type { PitchSample } from "@/frontend/shared/music";
import { passState, scoreLine, TIMING_TOLERANCE } from "./scoring";

const HOP = 0.02;

export function quickAnalysis(song: SongData, session: SingingSession, samples: PitchSample[]): AnalysisResult {
  const { start, end } = session.range;
  // 提早結束時只算有唱到的句子
  const reached = samples.reduce((m, s) => Math.max(m, s.t), start);
  const lines = song.lines.filter((l) => l.start >= start && l.end <= Math.min(end, reached));
  const scored = lines.map((l) => scoreLine(l, samples, session.keyShift, session.mode));

  const sectionScores: SectionScore[] = song.sections
    .map((sec) => {
      const inSec = scored.filter((s) => song.lines[s.lineIndex].sectionId === sec.id);
      if (!inSec.length) return null;
      const score = Math.round(inSec.reduce((a, s) => a + s.score, 0) / inSec.length);
      return { sectionId: sec.id, score, state: passState(score, session.mode) };
    })
    .filter((s): s is SectionScore => s !== null);

  const frames = scored.flatMap((s) => s.words).reduce((a, w) => a + w.frames, 0);
  const hits = scored.flatMap((s) => s.words).reduce((a, w) => a + w.hits, 0);
  const offsets = scored.map((s) => s.timingOffset).filter((x): x is number => x !== null);
  const timingOffset = offsets.length ? offsets.reduce((a, b) => a + b, 0) / offsets.length : 0;
  const timing: Timing = timingOffset < -TIMING_TOLERANCE ? "early" : timingOffset > TIMING_TOLERANCE ? "late" : "onTime";

  // 重點：偏差最大的字
  const sectionLabel = (id: string) => song.sections.find((s) => s.id === id)?.label ?? id;
  const issues: Issue[] = scored
    .flatMap((ls) =>
      ls.words
        .filter((w) => w.meanCents !== null && w.voiced >= 5 && Math.abs(w.meanCents) >= 25)
        .map((w) => ({ ls, w })),
    )
    .sort((a, b) => Math.abs(b.w.meanCents!) - Math.abs(a.w.meanCents!))
    .slice(0, 3)
    .map(({ ls, w }, i) => {
      const line = song.lines[ls.lineIndex];
      const word = line.words[w.wordIndex];
      const flat = w.meanCents! < 0;
      const cents = Math.round(Math.abs(w.meanCents!));
      const lineNo = song.lines.filter((l) => l.sectionId === line.sectionId).indexOf(line) + 1;
      return {
        id: newId("iss"),
        rank: i + 1,
        kind: flat ? "flat" : "sharp",
        sectionId: line.sectionId,
        lineIndex: line.index,
        wordIndex: w.wordIndex,
        title: `${sectionLabel(line.sectionId)}第 ${lineNo} 句「${word.text}」平均${flat ? "偏低" : "偏高"} ${cents} 音分`,
        detail: flat ? "這個字要再往上抬一點。" : "這個字衝太高了，收一點。",
        centsOffset: Math.round(w.meanCents!),
        confidence: w.voiced / Math.max(1, w.frames) > 0.7 ? "high" : "medium",
        compareRange: { start: line.start, end: line.end },
        dismissed: false,
      } satisfies Issue;
    });

  const worst = [...sectionScores].sort((a, b) => a.score - b.score)[0];
  const totalScore = scored.length ? Math.round(scored.reduce((a, s) => a + s.score, 0) / scored.length) : 0;

  // 把樣本重新取樣成等間距曲線
  const n = Math.ceil((end - start) / HOP);
  const hz: (number | null)[] = new Array(n).fill(null);
  for (const s of samples) {
    const i = Math.round((s.t - start) / HOP);
    if (i >= 0 && i < n && s.hz !== null) hz[i] = Math.round(s.hz * 100) / 100;
  }

  return {
    id: newId("an"),
    sessionId: session.id,
    songId: song.id,
    keyShift: session.keyShift,
    mode: session.mode,
    guideVocal: session.guideVocal,
    createdAt: new Date().toISOString(),
    totalScore,
    hitRate: frames ? hits / frames : 0,
    timing,
    timingOffset,
    sectionScores,
    issues,
    recommendedSectionId: worst?.sectionId ?? null,
    userPitch: { hopSeconds: HOP, startTime: start, hz },
    recordingUrl: null,
  };
}

/** 樣本裡有聲音的比例（太低代表沒接麥克風或沒唱） */
export function voicedRatio(samples: PitchSample[]): number {
  return samples.length ? samples.filter((s) => s.hz !== null).length / samples.length : 0;
}
