"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { load, save } from "@/lib/storage";
import type { UserProfile } from "@/lib/types";
import { usePitch } from "@/lib/stubs/usePitch";

const DEFAULT_PROFILE: UserProfile = {
  voiceLow: null,
  voiceHigh: null,
  goal: "",
  strictness: "normal",
  micId: "default",
  keepRecordings: true,
};

export default function OnboardingPage() {
  const router = useRouter();
  const { hz, start, stop } = usePitch();
  const [step, setStep] = useState(0); // 0 = lowest note, 1 = highest note, 2 = goal
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);

  // localStorage only exists in the browser, so load after mounting
  useEffect(() => {
    setProfile(load<UserProfile>("profile", DEFAULT_PROFILE));
  }, []);

  function saveNote(field: "voiceLow" | "voiceHigh") {
    if (hz === null) return;
    const next = { ...profile, [field]: hz };
    setProfile(next);
    save("profile", next);
    stop();
    setStep((s) => s + 1);
  }

  function finish(goal: string) {
    const next = { ...profile, goal };
    save("profile", next);
    router.push("/");
  }

  return (
    <main style={{ padding: "2rem", maxWidth: 640 }}>
      <h1>音域測試</h1>

      {step === 0 && (
        <section>
          <h2>Step 1: sing your lowest note</h2>
          <p>Current pitch: {hz === null ? "—" : `${hz} Hz`}</p>
          <button onClick={start}>開始偵測</button>{" "}
          <button onClick={() => saveNote("voiceLow")} disabled={hz === null}>
            儲存最低音
          </button>
        </section>
      )}

      {step === 1 && (
        <section>
          <h2>Step 2: sing your highest note</h2>
          <p>Current pitch: {hz === null ? "—" : `${hz} Hz`}</p>
          <p>Lowest saved: {profile.voiceLow ?? "—"} Hz</p>
          <button onClick={start}>開始偵測</button>{" "}
          <button onClick={() => saveNote("voiceHigh")} disabled={hz === null}>
            儲存最高音
          </button>
        </section>
      )}

      {step === 2 && (
        <section>
          <h2>Step 3: set your goal</h2>
          <GoalForm onFinish={finish} />
        </section>
      )}
    </main>
  );
}

function GoalForm({ onFinish }: { onFinish: (goal: string) => void }) {
  const [goal, setGoal] = useState("");
  return (
    <>
      <input
        value={goal}
        onChange={(e) => setGoal(e.target.value)}
        placeholder="設定目標（例如：唱準副歌）"
        style={{ width: "100%" }}
      />
      <div style={{ marginTop: 8 }}>
        <button onClick={() => onFinish(goal)}>完成</button>
      </div>
    </>
  );
}