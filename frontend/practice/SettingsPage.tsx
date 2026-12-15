"use client";

/**
 * 畫面 9｜設定（負責人：D）：嚴格度、麥克風選擇、延遲補償、AI 教練、隱私。
 */
import Link from "next/link";
import { use, useEffect, useState } from "react";
import { browser } from "react-dom";
import { noteName } from "@/frontend/shared/music";
import { AiSettingsForm } from "@/frontend/coach/AiSettingsForm";
import { Button, Card, CardTitle, PageHeader, Placeholder, Segmented, Toggle } from "@/frontend/shared/ui";
import { DeviceCheck } from "@/frontend/singing/DeviceCheck";
import { LatencyCalibration } from "@/frontend/singing/LatencyCalibration";
import { listMicrophones } from "@/frontend/singing/useMicrophone";
import { CLOUD } from "@/frontend/shared/supabase";
import { clearRecordings } from "./recordings";
import { loadDemoData, resetAll, updateProfile, useProfile } from "./store";

export default function SettingsPage() {
  use(browser("Settings reads local data and media devices."));
  const profile = useProfile();
  const s = profile.settings;
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    void listMicrophones().then(setMics);
  }, []);

  return (
    <div className="max-w-3xl">
      <PageHeader title="設定" />
      <div className="flex flex-col gap-5">
        <Card>
          <CardTitle>嚴格度（預設評分模式）</CardTitle>
          <Segmented
            value={s.defaultMode}
            onChange={(v) => updateProfile({ settings: { defaultMode: v } })}
            options={[
              { value: "casual", label: "娛樂", hint: "±100 音分內算準" },
              { value: "training", label: "特訓", hint: "±50 音分內算準" },
            ]}
          />
          <div className="mt-3">
            <Placeholder owner="T">待決：這裡的嚴格度和畫面 4 的評分模式是否為同一個設定（目前當作預設值）</Placeholder>
          </div>
        </Card>

        <Card>
          <CardTitle>音域</CardTitle>
          <div className="flex items-center justify-between text-sm">
            <span>
              {profile.rangeLowHz ? `${noteName(profile.rangeLowHz)} – ${noteName(profile.rangeHighHz)}` : "尚未測試"}
            </span>
            <Link href="/onboarding" className="text-xs text-user hover:underline">
              重新做音域測試
            </Link>
          </div>
        </Card>

        <Card className="flex flex-col gap-4">
          <CardTitle>麥克風</CardTitle>
          <select
            value={s.micDeviceId ?? ""}
            onChange={(e) => updateProfile({ settings: { micDeviceId: e.target.value || null } })}
            className="rounded-lg border border-line bg-bg px-3 py-2 text-sm"
          >
            <option value="">系統預設</option>
            {mics.map((m, i) => (
              <option key={m.deviceId || i} value={m.deviceId}>
                {m.label || `麥克風 ${i + 1}（允許權限後顯示名稱）`}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-3 text-sm">
            延遲補償
            <input
              type="range"
              min={0}
              max={0.4}
              step={0.01}
              value={s.latencyOffset}
              onChange={(e) => updateProfile({ settings: { latencyOffset: Number(e.target.value) } })}
              className="flex-1 accent-user"
            />
            <span className="tabular w-16 text-right text-ink-2">{Math.round(s.latencyOffset * 1000)} ms</span>
          </label>
          <LatencyCalibration
            deviceId={s.micDeviceId}
            headphones={s.headphones}
            current={s.latencyOffset}
            onApply={(v) => updateProfile({ settings: { latencyOffset: v } })}
          />
        </Card>

        <DeviceCheck deviceId={s.micDeviceId} headphones={s.headphones} onHeadphonesChange={(v) => updateProfile({ settings: { headphones: v } })} />

        <Card>
          <CardTitle>AI 教練</CardTitle>
          <AiSettingsForm />
        </Card>

        <Card className="flex flex-col gap-4">
          <CardTitle>隱私</CardTitle>
          <Toggle
            checked={s.keepRecordings}
            onChange={(v) => {
              if (!v && !confirm(`關閉後會刪除${CLOUD ? "你帳號裡" : "這台裝置上"}保存的錄音，報告頁就不能再播你唱的部分。確定嗎？`)) return;
              if (!v) void clearRecordings();
              updateProfile({ settings: { keepRecordings: v } });
            }}
            label={CLOUD ? "保留我的錄音（壓縮後存在你的帳號，用於對比播放）" : "保留我的錄音（存在這台裝置，用於對比播放）"}
          />
          <Placeholder owner="T">隱私設定包含哪些項目待決</Placeholder>
          <div className="flex gap-2">
            <Button
              variant="danger"
              onClick={() => confirm(CLOUD ? "確定要清除你帳號裡的所有紀錄、筆記、錄音和音域設定嗎？帳號本身會保留；歌曲庫是大家共用的，不會被清除。" : "確定要清除所有紀錄、筆記和音域設定嗎？歌曲庫是大家共用的，不會被清除。") && resetAll()}
            >
              清除所有紀錄
            </Button>
            <Button onClick={() => loadDemoData()}>載入 demo 資料（開發用）</Button>
          </div>
        </Card>
      </div>
    </div>
  );
}
