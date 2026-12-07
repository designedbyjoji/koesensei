/**
 * C｜從分析結果產生提醒筆記（Note）。由 D 的 store 儲存，B 在畫面 5 顯示。
 */
import type { AnalysisResult, Issue, Note, SongData } from "@/contracts";
import { newId } from "@/frontend/shared/api-client";

function noteText(issue: Issue, song: SongData): string {
  const word = issue.wordIndex !== null ? song.lines[issue.lineIndex]?.words[issue.wordIndex]?.text : null;
  switch (issue.kind) {
    case "flat":
      return word ? `「${word}」要再抬高一點` : "這句整體再抬高一點";
    case "sharp":
      return word ? `「${word}」收一點，不要衝太高` : "這句整體收一點";
    case "unstable":
      return "長音結尾撐住，不要往下掉";
    case "early":
      return "等伴奏鼓點再進，不要搶拍";
    case "late":
      return "早一點吸氣準備，跟上拍子";
  }
}

export function notesFromAnalysis(analysis: AnalysisResult, song: SongData, max = 3): Note[] {
  return analysis.issues
    .filter((i) => !i.dismissed)
    .sort((a, b) => a.rank - b.rank)
    .slice(0, max)
    .map((issue) => ({
      id: newId("note"),
      songId: analysis.songId,
      sectionId: issue.sectionId,
      lineIndex: issue.lineIndex,
      wordIndex: issue.wordIndex,
      text: noteText(issue, song),
      source: "ai",
      enabled: true,
      createdAt: analysis.createdAt,
    }));
}
