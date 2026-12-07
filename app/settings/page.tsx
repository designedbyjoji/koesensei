"use client";
import { useEffect, useState } from "react";
import { load, save } from "@/lib/storage";
import type { UserProfile } from "@/lib/types";

const DEFAULT_PROFILE: UserProfile = {
  voiceLow: null,
  voiceHigh: null,
  goal: "",
  strictness: "normal",
  micId: "default",
  keepRecordings: true,
};

export default function SettingsPage() {
  const [profile, setProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [message, setMessage] = useState("");

  // localStorage solo existe en el navegador, por eso se carga después de montar
  useEffect(() => {
    setProfile(load<UserProfile>("profile", DEFAULT_PROFILE));
  }, []);

  function update(patch: Partial<UserProfile>) {
    const next = { ...profile, ...patch };
    setProfile(next);
    save("profile", next);
  }

  return (
    <main style={{ padding: "2rem", maxWidth: 640 }}>
      <h1>設定</h1>

      <section>
        <h2>嚴格度</h2>
        <select
          value={profile.strictness}
          onChange={(e) => update({ strictness: e.target.value as UserProfile["strictness"] })}
        >
          <option value="easy">娛樂</option>
          <option value="normal">標準</option>
          <option value="strict">特訓</option>
        </select>
      </section>

      <section>
        <h2>麥克風</h2>
        <select value={profile.micId} onChange={(e) => update({ micId: e.target.value })}>
          <option value="default">預設麥克風</option>
        </select>
      </section>

      <section>
        <h2>隱私</h2>
        <label>
          <input
            type="checkbox"
            checked={profile.keepRecordings}
            onChange={(e) => update({ keepRecordings: e.target.checked })}
          />
          保留錄音
        </label>
        <div style={{ marginTop: 8 }}>
          <button
            onClick={() => {
              if (confirm("確定要刪除所有錄音嗎？")) setMessage("已刪除錄音（示意，尚未接後端）");
            }}
          >
            刪除錄音
          </button>
        </div>
        <p>{message}</p>
      </section>
    </main>
  );
}