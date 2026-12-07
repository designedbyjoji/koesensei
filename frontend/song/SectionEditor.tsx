"use client";

/**
 * 段落條：可拖動相鄰段落的邊界、點名稱改名。修改結果透過 onChange 交回（由呼叫者存回 SongData）。
 */
import { useRef, useState } from "react";
import type { Section } from "@/contracts";
import { formatTime } from "@/frontend/shared/music";
import { cx } from "@/frontend/shared/ui";

const MIN_SECTION = 1; // 秒

export function SectionEditor({
  sections,
  duration,
  editable,
  onChange,
}: {
  sections: Section[];
  duration: number;
  editable: boolean;
  onChange: (next: Section[]) => void;
}) {
  const barRef = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState<string | null>(null);

  function startDrag(boundary: number, e: React.PointerEvent) {
    if (!editable || !barRef.current) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = barRef.current.getBoundingClientRect();
    const move = (ev: PointerEvent) => {
      const t = ((ev.clientX - rect.left) / rect.width) * duration;
      const left = sections[boundary];
      const right = sections[boundary + 1];
      const clamped = Math.min(right.end - MIN_SECTION, Math.max(left.start + MIN_SECTION, t));
      const at = Math.round(clamped * 10) / 10;
      onChange(sections.map((s, i) => (i === boundary ? { ...s, end: at } : i === boundary + 1 ? { ...s, start: at } : s)));
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  return (
    <div>
      <div ref={barRef} className="relative flex h-12 select-none overflow-hidden rounded-lg border border-line">
        {sections.map((s, i) => (
          <div
            key={s.id}
            style={{ width: `${((s.end - s.start) / duration) * 100}%` }}
            className={cx(
              "relative flex items-center justify-center border-r border-bg/60 text-xs",
              s.kind === "chorus" ? "bg-user/25" : s.kind === "verse" ? "bg-user/10" : "bg-white/5",
            )}
          >
            {renaming === s.id ? (
              <input
                autoFocus
                defaultValue={s.label}
                className="w-20 rounded bg-bg px-1 text-center text-xs outline-none"
                onBlur={(e) => {
                  onChange(sections.map((x) => (x.id === s.id ? { ...x, label: e.target.value || x.label } : x)));
                  setRenaming(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
              />
            ) : (
              <button
                type="button"
                disabled={!editable}
                onClick={() => setRenaming(s.id)}
                className={cx("truncate px-1", editable && "underline decoration-dotted underline-offset-4")}
              >
                {s.label}
              </button>
            )}
            {editable && i < sections.length - 1 && (
              <div
                role="separator"
                aria-label={`${s.label} 與 ${sections[i + 1].label} 的邊界`}
                onPointerDown={(e) => startDrag(i, e)}
                className="absolute -right-1.5 top-0 z-10 h-full w-3 cursor-ew-resize hover:bg-white/30"
              />
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-ink-3 tabular">
        <span>0:00</span>
        <span>{formatTime(duration)}</span>
      </div>
    </div>
  );
}
