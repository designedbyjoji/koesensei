"use client";

/**
 * 畫面 1｜音域測試（首次使用，負責人：D）
 * 引導使用者從最低音唱到最高音（用 B 的 usePitch），算出音域存進 UserProfile。
 */
import { Mic } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useLayoutEffect, useState } from "react";
import { browser } from "react-dom";
import type { Hz } from "@/contracts";
import { centsBetween, noteName } from "@/frontend/shared/music";
import { Button, Card, Placeholder, cx } from "@/frontend/shared/ui";
import { useMicrophone } from "@/frontend/singing/useMicrophone";
import { usePitch } from "@/frontend/singing/usePitch";
import { updateProfile, useProfile } from "./store";

type Step = "intro" | "low" | "high" | "goal";
const GOALS = ["把一首喜歡的歌唱好", "唱 KTV 不走音", "擴展音域", "單純放鬆"]; // 待決

export default function OnboardingPage() {
  use(browser("Range test uses the microphone."));
  const router = useRouter();
  const profile = useProfile();
  const [step, setStep] = useState<Step>("intro");
  const mic = useMicrophone(profile.settings.micDeviceId, false);
  const pitch = usePitch(mic.stream, { enabled: step === "low" || step === "high" });
  const [low, setLow] = useState<Hz | null>(null);
  const [high, setHigh] = useState<Hz | null>(null);
  const [goal, setGoal] = useState<string | null>(null);
  const [rangeError, setRangeError] = useState<string | null>(null);

  // Next.js 離開頁面時只是把它藏起來（Activity），state 會留著；再進來時要從第一步重新開始
  useLayoutEffect(
    () => () => {
      setStep("intro");
      setLow(null);
      setHigh(null);
      setGoal(null);
      setRangeError(null);
    },
    [],
  );

  function confirmNote() {
    if (step === "low") return setStep("high");
    if (low !== null && high !== null && high <= low) {
      setHigh(null);
      setRangeError("最高音比最低音還低，請重唱一次最高音。");
      return;
    }
    setRangeError(null);
    setStep("goal");
  }

  // 穩定音：最近 0.8 秒都在 ±50 音分內。低音步驟記最低的，高音步驟記最高的
  const read = pitch.read;
  useEffect(() => {
    if (step !== "low" && step !== "high") return;
    const hist: { t: number; hz: Hz }[] = [];
    const id = setInterval(() => {
      const hz = read().hz;
      const now = performance.now();
      if (hz === null) {
        hist.length = 0;
        return;
      }
      hist.push({ t: now, hz });
      while (now - hist[0].t > 800) hist.shift();
      if (now - hist[0].t < 600 || !hist.every((h) => Math.abs(centsBetween(h.hz, hist[0].hz)) < 50)) return;
      if (step === "low") setLow((l) => (l === null || hz < l ? hz : l));
      else setHigh((h) => (h === null || hz > h ? hz : h));
    }, 50);
    return () => clearInterval(id);
  }, [step, read]);

  function save(range?: { low: Hz; high: Hz }) {
    updateProfile({
      onboarded: true,
      rangeLowHz: range?.low ?? low,
      rangeHighHz: range?.high ?? high,
      goal,
    });
    router.push("/");
  }

  const candidate = step === "low" ? low : high;

  return (
    <div className="mx-auto flex min-h-screen max-w-xl flex-col justify-center gap-6 px-6">
      <div className="flex gap-1">
        {(["intro", "low", "high", "goal"] as Step[]).map((s, i) => (
          <div key={s} className={cx("h-1 flex-1 rounded", ["intro", "low", "high", "goal"].indexOf(step) >= i ? "bg-user" : "bg-white/10")} />
        ))}
      </div>

      {step === "intro" && (
        <Card className="flex flex-col gap-4">
          <h1 className="text-xl font-semibold">先來測一下你的音域</h1>
          <p className="text-sm text-ink-2">等一下請你先唱一個最舒服的低音、再唱一個最高的音，各撐 1 秒就好。</p>
          <div className="flex gap-2">
            <Button
              variant="primary"
              onClick={async () => {
                if (await mic.request()) setStep("low");
              }}
            >
              <Mic className="h-4 w-4" />
              允許麥克風並開始
            </Button>
            <Button variant="ghost" onClick={() => save({ low: 196, high: 329.63 })}>
              跳過（用預設 G3–E4）
            </Button>
          </div>
          {mic.status === "denied" && <div className="text-sm text-fail">沒有麥克風權限，請在瀏覽器網址列允許。</div>}
        </Card>
      )}

      {(step === "low" || step === "high") && (
        <Card className="flex flex-col items-center gap-4 py-10 text-center">
          <div className="text-sm text-ink-2">{step === "low" ? "唱一個你能穩穩唱出的最低音，撐 1 秒" : "唱一個你能唱上去的最高音，撐 1 秒"}</div>
          <div className="tabular text-6xl font-semibold text-user">{noteName(pitch.hz)}</div>
          <div className="h-1.5 w-48 rounded bg-white/10">
            <div className="h-1.5 rounded bg-user transition-all" style={{ width: `${Math.min(100, pitch.rms * 800)}%` }} />
          </div>
          <div className="text-sm">
            {step === "low" ? "目前最低" : "目前最高"}：<span className="tabular font-medium text-hit">{noteName(candidate)}</span>
          </div>
          <div className="flex gap-2">
            <Button onClick={() => (step === "low" ? setLow(null) : setHigh(null))}>重來</Button>
            <Button variant="primary" disabled={candidate === null} onClick={confirmNote}>
              就是這個音
            </Button>
          </div>
          {step === "high" && rangeError && <div className="text-sm text-warn">{rangeError}</div>}
        </Card>
      )}

      {step === "goal" && (
        <Card className="flex flex-col gap-4">
          <h1 className="text-xl font-semibold">
            你的音域：{noteName(low)} – {noteName(high)}
          </h1>
          <div className="text-sm text-ink-2">最後，你練唱的目標是？</div>
          <div className="grid grid-cols-2 gap-2">
            {GOALS.map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setGoal(g)}
                className={cx("rounded-lg border px-3 py-2 text-left text-sm", goal === g ? "border-user text-user" : "border-line hover:border-white/20")}
              >
                {g}
              </button>
            ))}
          </div>
          <Placeholder owner="T">「設定目標」的內容待決</Placeholder>
          <Button variant="primary" className="self-start" onClick={() => save()}>
            完成，進入首頁
          </Button>
        </Card>
      )}

      <Link href="/" className="text-center text-xs text-ink-3 hover:text-ink-2">
        稍後再做
      </Link>
    </div>
  );
}
