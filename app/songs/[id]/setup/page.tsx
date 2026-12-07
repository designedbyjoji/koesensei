"use client";
import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { load, save } from "@/lib/storage";
import { runDeviceCheckStub, playChorusStub, recommendKeyStub } from "@/lib/stubs/audio-stubs";

type SetupState = { key: number; mode: "easy" | "strict" };

const KEYS = [-4, -3, -2, -1, 0, 1, 2, 3, 4];

function SetupContent() {
  const { id } = useParams<{ id: string }>();
  const recommendation = recommendKeyStub();
  const [setup, setSetup] = useState<SetupState>({ key: 0, mode: "easy" });
  const [deviceOk, setDeviceOk] = useState<boolean | null>(null);

  // Load this song's saved setup after mounting (localStorage is browser-only)
  useEffect(() => {
    setSetup(load<SetupState>(`setup:${id}`, { key: 0, mode: "easy" }));
  }, [id]);

  function update(patch: Partial<SetupState>) {
    const next = { ...setup, ...patch };
    setSetup(next);
    save(`setup:${id}`, next);
  }

  async function testDevice() {
    setDeviceOk(await runDeviceCheckStub());
  }

  return (
    <main style={{ padding: "2rem", maxWidth: 640 }}>
      <h1>唱前設定</h1>
      <p>Song: {id}</p>

      <section>
        <h2>key</h2>
        <button onClick={() => update({ key: setup.key - 1 })} disabled={setup.key <= -4}>−</button>{" "}
        <strong>{setup.key > 0 ? `+${setup.key}` : setup.key}</strong>{" "}
        <button onClick={() => update({ key: setup.key + 1 })} disabled={setup.key >= 4}>+</button>
        <p>
          AI suggestion: key {recommendation.key} — {recommendation.reason}{" "}
          <button onClick={() => update({ key: recommendation.key })}>採用建議</button>
        </p>
        <ul>
          {KEYS.map((k) => (
            <li key={k}>
              {k > 0 ? `+${k}` : k} — {k === setup.key ? "目前" : "可選"}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h2>評分模式</h2>
        <select value={setup.mode} onChange={(e) => update({ mode: e.target.value as SetupState["mode"] })}>
          <option value="easy">娛樂</option>
          <option value="strict">特訓</option>
        </select>
      </section>

      <section>
        <h2>裝置檢查</h2>
        <button onClick={testDevice}>試錄 3 秒</button>{" "}
        {deviceOk === true && <span>麥克風正常（示意）</span>}
      </section>

      <section>
        <h2>試聽副歌</h2>
        <button onClick={() => playChorusStub(setup.key)}>試聽 15 秒</button>
      </section>

      <section>
        <Link href={`/songs/${id}/sing`}>開始演唱</Link>
      </section>
    </main>
  );
}

export default function SetupPage() {
  return (
    <Suspense fallback={<p>Cargando...</p>}>
      <SetupContent />
    </Suspense>
  );
}