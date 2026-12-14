"use client";

/**
 * 對比播放：先播原曲那一句，再播使用者唱的那一句，PitchRoll 同步畫出兩條音高線。
 */
import { Play, Square } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { AnalysisResult, SongData, TimeRange } from "@/contracts";
import { curveToSamples } from "@/frontend/shared/music";
import { Button } from "@/frontend/shared/ui";
import { useStemPlayer } from "@/frontend/singing/AudioPlayer";
import { PitchRoll } from "@/frontend/singing/PitchRoll";
import { stemUrl } from "@/frontend/song/api";
import { useRecordingUrl } from "./api";

export function ComparePlayback({
  song,
  analysis,
  range,
  latencyOffset,
}: {
  song: SongData;
  analysis: AnalysisResult;
  range: TimeRange;
  latencyOffset: number;
}) {
  const refPlayer = useStemPlayer(stemUrl(song, analysis.keyShift, "vocals"));
  const { url: recUrl, loading: recLoading } = useRecordingUrl(analysis);
  const userAudio = useRef<HTMLAudioElement | null>(null);
  const [phase, setPhase] = useState<"idle" | "reference" | "user">("idle");
  const phaseRef = useRef(phase);
  const [userTrack] = useState(() => curveToSamples(analysis.userPitch));

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    if (!recUrl) return;
    const a = new Audio(recUrl);
    userAudio.current = a;
    return () => a.pause();
  }, [recUrl]);

  const getTime = useCallback(() => {
    if (phaseRef.current === "user" && userAudio.current) return userAudio.current.currentTime - latencyOffset;
    if (phaseRef.current === "reference") return refPlayer.currentTime;
    return range.start;
  }, [refPlayer, latencyOffset, range.start]);

  function stop() {
    refPlayer.pause();
    userAudio.current?.pause();
    setPhase("idle");
  }

  async function play() {
    refPlayer.setRange(range);
    refPlayer.setLoop(false);
    refPlayer.setInstrumentalVolume(1);
    refPlayer.setEvents({ onEnded: playUser });
    refPlayer.seek(range.start);
    setPhase("reference");
    await refPlayer.play();
  }

  function playUser() {
      const a = userAudio.current;
      if (!a) return setPhase("idle");
      a.currentTime = range.start + latencyOffset;
      setPhase("user");
      void a.play();
      const watch = setInterval(() => {
        if (a.paused || a.currentTime - latencyOffset >= range.end) {
          a.pause();
          clearInterval(watch);
          setPhase("idle");
        }
      }, 30);
  }

  return (
    <div className="mt-3 rounded-lg border border-line bg-bg/40 p-3">
      <div className="mb-2 flex items-center gap-3 text-xs text-ink-2">
        {phase === "idle" ? (
          <Button onClick={play} className="px-3 py-1 text-xs">
            <Play className="h-3.5 w-3.5" />
            播放對比
          </Button>
        ) : (
          <Button onClick={stop} className="px-3 py-1 text-xs">
            <Square className="h-3.5 w-3.5" />
            停止
          </Button>
        )}
        <span>{phase === "reference" ? "正在播：原曲" : phase === "user" ? "正在播：你唱的" : "先播原曲，再播你唱的"}</span>
        {!recUrl && !recLoading && <span className="text-ink-3">（找不到這次的錄音，只能播原曲。設定頁關掉「保留我的錄音」時不會保存）</span>}
      </div>
      <PitchRoll
        lines={song.lines}
        keyShift={analysis.keyShift}
        mode={analysis.mode}
        getTime={getTime}
        getUserTrack={() => userTrack}
        range={range}
        height={160}
      />
    </div>
  );
}
