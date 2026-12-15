"use client";

/**
 * 畫面 3｜上傳歌曲與 AI 解構（負責人：A）
 */
import { AlertTriangle, Check, Loader2, Upload } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { use, useEffect, useState } from "react";
import { browser } from "react-dom";
import type { Section, SongData, SongJob } from "@/contracts";
import { Badge, Button, Card, CardTitle, LinkButton, PageHeader, cx } from "@/frontend/shared/ui";
import { SectionEditor } from "./SectionEditor";
import { USE_MOCK } from "@/frontend/shared/config";
import { ACCEPTED_EXTENSIONS, STEP_LABEL, songApi, validateAudioFile } from "./api";

export default function UploadPage() {
  use(browser("Upload uses File APIs and localStorage."));
  const router = useRouter();
  const params = useSearchParams();
  const songId = params.get("song");

  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [lyrics, setLyrics] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [job, setJob] = useState<SongJob | null>(null);
  const [song, setSong] = useState<SongData | null>(null);
  const [sections, setSections] = useState<Section[] | null>(null);
  const [editing, setEditing] = useState(false);

  // 輪詢解構進度（URL 帶 ?song= 時，離開再回來也能看到進度）
  useEffect(() => {
    if (!songId) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      try {
        const j = await songApi.getJob(songId);
        if (!alive) return;
        setJob(j);
        if (j.state === "done") {
          const s = await songApi.getSong(songId);
          if (alive) {
            setSong(s);
            setSections(s.sections);
          }
          return;
        }
        if (j.state === "processing" || j.state === "queued") timer = setTimeout(tick, 500);
      } catch {
        if (alive) setJob(null);
      }
    };
    tick();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [songId]);

  function pickFile(f: File | undefined) {
    if (!f) return;
    const err = validateAudioFile(f);
    setFileError(err);
    setFile(err ? null : f);
  }

  async function start() {
    if (!file || !confirmed) return;
    setSubmitting(true);
    try {
      const j = await songApi.uploadSong({ file, lyrics, copyrightConfirmed: confirmed });
      // 送出後清空表單：離開再回來（Next.js 會保留頁面狀態）時不會用同一個檔案再解構一次
      setFile(null);
      setLyrics("");
      setConfirmed(false);
      setJob(null);
      router.replace(`/upload?song=${j.songId}`);
    } finally {
      setSubmitting(false);
    }
  }

  async function cancel() {
    if (!songId || !confirm("確定要停止解構並刪除這次上傳嗎？")) return;
    await songApi.cancelSong(songId);
    setJob(null);
    setSong(null);
    setFile(null);
    setConfirmed(false);
    router.replace("/upload");
  }

  async function saveSections() {
    if (!songId || !sections) return;
    const s = await songApi.updateSections(songId, sections);
    setSong(s);
    setEditing(false);
  }

  const processing = job && job.state !== "done";

  return (
    <div className="max-w-6xl">
      <PageHeader title="上傳歌曲" back={{ href: "/", label: "回首頁" }} />
      {USE_MOCK && (
        <Card className="mb-5 flex items-start gap-3 border-warn/40">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warn" />
          <div className="text-sm">
            <div className="font-medium text-warn">這個網站只能模擬解構</div>
            <div className="mt-1 text-ink-2">
              沒有接解構伺服器：上傳後會跑一次模擬流程，練習時用的是範例歌的音樂和歌詞，只有歌名是你的檔名。要真的解構，請在自己電腦執行 <code className="text-ink">npm run dev:all</code>。
            </div>
          </div>
        </Card>
      )}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* 左：上傳表單 */}
        <Card className="flex flex-col gap-5">
          <label
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragOver(false);
              pickFile(e.dataTransfer.files[0]);
            }}
            className={cx(
              "flex cursor-pointer flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center transition-colors",
              dragOver ? "border-user bg-user/5" : "border-white/15 hover:border-white/30",
            )}
          >
            <Upload className="h-6 w-6 text-ink-2" />
            <div className="text-sm">把音檔拖到這裡，或</div>
            <span className="rounded-lg border border-line bg-surface-2 px-4 py-2 text-sm">選擇檔案</span>
            <div className="text-xs text-ink-3">MP3、WAV、M4A</div>
            <input
              type="file"
              accept={ACCEPTED_EXTENSIONS.join(",")}
              className="hidden"
              onChange={(e) => pickFile(e.target.files?.[0])}
            />
          </label>
          {file && (
            <div className="rounded-lg bg-surface-2 px-3 py-2 text-sm">
              {file.name} <span className="text-ink-3">已選擇</span>
            </div>
          )}
          {fileError && <div className="text-sm text-fail">{fileError}</div>}

          <div>
            <div className="mb-2 text-sm">歌詞（選填）</div>
            <textarea
              value={lyrics}
              onChange={(e) => setLyrics(e.target.value)}
              rows={6}
              placeholder="貼上歌詞，AI 會把它對齊到每一個字"
              className="w-full rounded-lg border border-line bg-bg px-3 py-2 text-sm outline-none focus:border-white/25"
            />
            <div className="mt-1 text-xs text-ink-3">不貼也可以，AI 會自動辨識；貼上可以讓對字更準。</div>
          </div>

          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
            我確認這個音檔只用於個人練習
          </label>

          <Button
            variant="primary"
            className="mt-auto self-start"
            disabled={!file || !confirmed || submitting || !!processing}
            onClick={start}
          >
            {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
            開始 AI 解構
          </Button>
        </Card>

        {/* 右：進度與段落 */}
        <div className="flex flex-col gap-5">
          <Card>
            <CardTitle
              action={
                processing && (
                  <Button variant="ghost" onClick={cancel}>
                    取消
                  </Button>
                )
              }
            >
              AI 解構進度
            </CardTitle>
            {!job && <div className="text-sm text-ink-3">選好音檔並按「開始 AI 解構」後，這裡會顯示進度。</div>}
            {job && (
              <ol className="flex flex-col gap-3">
                {job.steps.map((s, i) => (
                  <li key={s.name}>
                    <div className="flex items-center gap-3 text-sm">
                      <span
                        className={cx(
                          "flex h-5 w-5 items-center justify-center rounded-full border text-[11px]",
                          s.state === "done" ? "border-hit bg-hit/15 text-hit" : s.state === "running" ? "border-user text-user" : "border-line text-ink-3",
                        )}
                      >
                        {s.state === "done" ? <Check className="h-3 w-3" /> : i + 1}
                      </span>
                      <span className={s.state === "pending" ? "text-ink-3" : ""}>{STEP_LABEL[s.name]}</span>
                      {s.name === "align" && s.state === "running" && (
                        <span className="ml-auto tabular text-xs text-ink-2">{Math.round(s.progress * 100)}%</span>
                      )}
                    </div>
                    {s.name === "align" && s.state === "running" && (
                      <div className="ml-8 mt-2 h-1 rounded bg-white/10">
                        <div className="h-1 rounded bg-user" style={{ width: `${s.progress * 100}%` }} />
                      </div>
                    )}
                  </li>
                ))}
              </ol>
            )}
            {processing && <div className="mt-4 text-xs text-ink-3">可以先離開這頁，完成後首頁會通知你。</div>}
            {job?.state === "failed" && <div className="mt-4 text-sm text-fail">解構失敗：{job.error}</div>}
          </Card>

          <Card className={cx(!song && "opacity-50")}>
            <CardTitle action={song && <Badge tone="hit">解構完成</Badge>}>解構完成後</CardTitle>
            <div className="mb-3 text-xs text-ink-3">AI 切好的段落，可以拖動邊界修正、點名稱改名：</div>
            {song && sections ? (
              <SectionEditor sections={sections} duration={song.duration} editable={editing} onChange={setSections} />
            ) : (
              <div className="h-12 rounded-lg border border-line bg-white/5" />
            )}
            <div className="mt-4 flex gap-2">
              {editing ? (
                <Button onClick={saveSections}>儲存段落</Button>
              ) : (
                <Button disabled={!song} onClick={() => setEditing(true)}>
                  調整段落
                </Button>
              )}
              <LinkButton
                variant="primary"
                href={song ? `/setup?song=${song.id}` : "#"}
                aria-disabled={!song}
                className={cx(!song && "pointer-events-none opacity-40")}
              >
                前往唱前設定
              </LinkButton>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
