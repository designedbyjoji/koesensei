"use client";

/** key 階梯：已達標／目前／未解鎖。已解鎖的階可點一下切換，未解鎖的顯示達成條件。 */
import { Lock } from "lucide-react";
import type { KeyLadder as Ladder, Semitones, SongData } from "@/contracts";
import { formatKey } from "@/frontend/shared/music";
import { cx } from "@/frontend/shared/ui";
import { isStepUnlocked } from "./store";

export const UNLOCK_RULE = "在前一階讓副歌連續 3 次達標"; // 待決：解鎖條件

/** key 階梯以哪一段判定達標：第一個副歌（沒有副歌就用第一個有歌詞的段落） */
export function ladderSectionId(song: SongData): string | undefined {
  return (song.sections.find((s) => s.kind === "chorus") ?? song.sections.find((s) => song.lines.some((l) => l.sectionId === s.id)))?.id;
}

export function KeyLadder({ ladder, current, onPick }: { ladder: Ladder | null; current: Semitones; onPick?: (k: Semitones) => void }) {
  if (!ladder) return <div className="text-xs text-ink-3">唱完第一次後會建立 key 階梯。</div>;
  return (
    <div className="flex flex-wrap items-center gap-2">
      {ladder.steps.map((k, i) => {
        const passed = ladder.passed.includes(k);
        const unlocked = isStepUnlocked(ladder, k);
        const isCurrent = k === current;
        return (
          <div key={k} className="flex items-center gap-2">
            {i > 0 && <span className="text-ink-3">→</span>}
            <button
              type="button"
              disabled={!unlocked || !onPick}
              onClick={() => onPick?.(k)}
              title={unlocked ? undefined : `未解鎖：${UNLOCK_RULE}`}
              className={cx(
                "flex items-center gap-1 rounded-full border px-3 py-1 text-xs tabular transition-colors",
                isCurrent && "border-user text-user",
                !isCurrent && passed && "border-hit/40 bg-hit/10 text-hit",
                !isCurrent && !passed && unlocked && "border-line text-ink-2 hover:border-white/25",
                !unlocked && "border-line text-ink-3",
              )}
            >
              {!unlocked && <Lock className="h-3 w-3" />}
              {formatKey(k)}
              {passed && !isCurrent && " 已達標"}
              {isCurrent && " 目前"}
            </button>
          </div>
        );
      })}
    </div>
  );
}
