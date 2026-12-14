"use client";

/**
 * 畫面 6｜分析報告（負責人：C）
 * 唱完後 AI 用白話說明「哪一段、哪個字、偏多少」，標示自己的信心，讓使用者能糾正 AI，也能直接追問。
 */
import { Check, Play } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { use, useState } from "react";
import { browser } from "react-dom";
import type { AnalysisResult, Confidence, SongData, Timing } from "@/contracts";
import { useAnalyses, usePracticeMap, useProfile } from "@/frontend/practice/store";
import { formatKey } from "@/frontend/shared/music";
import { useAsync } from "@/frontend/shared/useAsync";
import { Badge, Button, Card, ErrorNote, LinkButton, PageFallback, PageHeader, PASS_BG, PASS_LABEL, PASS_TONE, Stat, cx } from "@/frontend/shared/ui";
import { songApi } from "@/frontend/song/api";
import { AiSummary } from "./AiSummary";
import { coachApi } from "./api";
import { CoachChat } from "./CoachChat";
import { ComparePlayback } from "./ComparePlayback";

const TIMING_LABEL: Record<Timing, string> = { early: "稍早", onTime: "準", late: "稍晚" };
const CONF_LABEL: Record<Confidence, string> = { high: "高", medium: "中", low: "低" };

export default function ReportPage() {
  use(browser("Report reads analyses from localStorage."));
  const id = useSearchParams().get("analysis");
  const analyses = useAnalyses();
  const analysis = id ? analyses[id] : undefined;
  const { data: song, error } = useAsync(() => (analysis ? songApi.getSong(analysis.songId) : Promise.resolve(null)), [analysis?.songId]);

  if (!analysis)
    return (
      <Card className="max-w-md text-sm">
        找不到這份分析報告。<Link href="/" className="ml-2 underline">回首頁</Link>
      </Card>
    );
  if (error) return <ErrorNote error={error} />;
  if (!song) return <PageFallback />;
  return <Report analysis={analysis} song={song} />;
}

function Report({ analysis, song }: { analysis: AnalysisResult; song: SongData }) {
  const profile = useProfile();
  const record = usePracticeMap()[song.id];
  const [comparing, setComparing] = useState<string | null>(null);
  const [confirmingIssueId, setConfirmingIssueId] = useState<string | null>(null);
  const [submittedIssueIds, setSubmittedIssueIds] = useState<string[]>([]);
  const [submittingIssueId, setSubmittingIssueId] = useState<string | null>(null);
  const [feedbackErrorIssueId, setFeedbackErrorIssueId] = useState<string | null>(null);

  const history = [...(record?.history ?? [])].sort((a, b) => a.at.localeCompare(b.at));
  const idx = history.findIndex((h) => h.analysisId === analysis.id);
  const prev = idx > 0 ? history[idx - 1] : null;
  const delta = prev ? analysis.totalScore - prev.totalScore : null;

  const label = (sectionId: string) => song.sections.find((s) => s.id === sectionId)?.label ?? sectionId;
  const drillHref = (sectionId: string) =>
    `/drill?song=${song.id}&section=${sectionId}&key=${analysis.keyShift}&mode=${analysis.mode}`;
  const rec = analysis.recommendedSectionId;

  function openIssueConfirmation(issueId: string) {
    setConfirmingIssueId(issueId);
    setComparing(issueId);
    setFeedbackErrorIssueId(null);
  }
  
  function cancelIssueConfirmation() {
    setConfirmingIssueId(null);
    setComparing(null);
    setFeedbackErrorIssueId(null);
  }
  
  async function submitIssueFeedback(issueId: string) {
    setSubmittingIssueId(issueId);
    setFeedbackErrorIssueId(null);
  
    try {
      await coachApi.feedback({
        type: "issueDismissed",
        analysisId: analysis.id,
        issueId,
      });
  
      setSubmittedIssueIds((prev) =>
        prev.includes(issueId) ? prev : [...prev, issueId],
      );
      setConfirmingIssueId(null);
    } catch {
      setFeedbackErrorIssueId(issueId);
    } finally {
      setSubmittingIssueId(null);
    }
  }
  
  return (
    <div className="grid max-w-7xl grid-cols-1 gap-6 xl:grid-cols-[1fr_360px]">
      <div className="min-w-0">
        <PageHeader
          title="分析報告"
          back={{ href: "/", label: "回首頁" }}
          actions={
            <span className="text-xs text-ink-3">
              {song.title}・key {formatKey(analysis.keyShift)}・{analysis.mode === "training" ? "特訓模式" : "娛樂模式"}
              {analysis.guideVocal && "・有導唱"}
            </span>
          }
        />

        <div className="grid grid-cols-3 gap-4">
          <Stat
            label="總分"
            value={analysis.totalScore}
            sub={
              delta !== null && (
                <span className={cx("text-xs", delta >= 0 ? "text-hit" : "text-fail")}>
                  比上次 {delta >= 0 ? "+" : ""}
                  {delta}
                </span>
              )
            }
          />
          <Stat label={`音準命中率（±${analysis.mode === "training" ? 50 : 100} 音分）`} value={`${Math.round(analysis.hitRate * 100)}%`} />
          <Stat label="進拍" value={TIMING_LABEL[analysis.timing]} />
        </div>

        <AiSummary analysis={analysis} song={song} />

        <Card className="mt-4 p-0">
          {analysis.sectionScores.map((s) => (
            <div key={s.sectionId} className="flex items-center gap-4 border-b border-line px-5 py-3 text-sm last:border-0">
              <span className={cx("h-2 w-2 rounded-full", PASS_BG[s.state])} />
              <span className="w-20">{label(s.sectionId)}</span>
              <span className="tabular w-14 text-ink-2">{s.score} 分</span>
              <Badge tone={PASS_TONE[s.state]}>{PASS_LABEL[s.state]}</Badge>
              {s.state !== "pass" && (
                <Link href={drillHref(s.sectionId)} className="ml-auto text-xs text-user hover:underline">
                  練這段
                </Link>
              )}
            </div>
          ))}
        </Card>

        <h2 className="mb-3 mt-8 text-sm font-medium">AI 找到的 {analysis.issues.length} 個重點</h2>
        <Card className="p-0">
          {analysis.issues.length === 0 && <div className="p-5 text-sm text-ink-3">這次沒有找到明顯的問題，唱得很好！</div>}
          {analysis.issues.map((issue) => (
            <div key={issue.id} className="border-b border-line px-5 py-4 last:border-0">
              <div className="flex items-start gap-4">
                <span className={cx("tabular text-sm font-semibold", issue.rank === 1 ? "text-fail" : "text-warn")}>{issue.rank}</span>
                <div className={cx("flex-1", issue.dismissed && "text-ink-3 line-through")}>
                  <div className="text-sm font-medium">{issue.title}</div>
                  <div className="mt-1 text-sm text-ink-2">{issue.detail}</div>
                </div>
                <span className="text-xs text-ink-3">AI 信心：{CONF_LABEL[issue.confidence]}</span>
                <Button className="px-3 py-1 text-xs" onClick={() => setComparing(comparing === issue.id ? null : issue.id)}>
                  <Play className="h-3.5 w-3.5" />
                  對比播放
                </Button>
              </div>
              {!issue.dismissed && !submittedIssueIds.includes(issue.id) && (
                <button
                  type="button"
                  onClick={() =>
                    confirmingIssueId === issue.id
                      ? cancelIssueConfirmation()
                      : openIssueConfirmation(issue.id)
                  }
                  className="ml-8 mt-2 rounded-md border border-line px-2 py-1 text-xs text-ink-2 hover:text-ink"
                >
                  {confirmingIssueId === issue.id ? "收起確認" : "我其實唱對了"}
                </button>
              )}
              
              {comparing === issue.id && (
                <ComparePlayback
                  song={song}
                  analysis={analysis}
                  range={issue.compareRange}
                  latencyOffset={profile.settings.latencyOffset}
                />
              )}
              
              {confirmingIssueId === issue.id && (
                <div className="ml-8 mt-3 rounded-lg border border-line bg-bg/40 p-4">
                  <div className="text-sm font-medium">再次確認這段演唱</div>
                  <p className="mt-1 text-xs text-ink-2">
                    請先聽原音與自己的錄音，再確認是否要回報。提交後不會立即修改本次評分或分析結果。
                  </p>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <Button
                      className="px-3 py-1 text-xs"
                      onClick={() => void submitIssueFeedback(issue.id)}
                      disabled={submittingIssueId === issue.id}
                    >
                      {submittingIssueId === issue.id ? "提交中…" : "確認回報"}
                    </Button>
                    <Button
                      className="px-3 py-1 text-xs"
                      onClick={cancelIssueConfirmation}
                      disabled={submittingIssueId === issue.id}
                    >
                      取消
                    </Button>
                  </div>
                  {feedbackErrorIssueId === issue.id && (
                    <p className="mt-2 text-xs text-fail">
                      回報未能送出，請稍後再試。
                    </p>
                  )}
                </div>
              )}
              
              {submittedIssueIds.includes(issue.id) && (
                <p className="ml-8 mt-2 text-xs text-hit">
                  已收到回報。本次分析結果暫時不變。
                </p>
              )}
            </div>
          ))}
        </Card>

        <div className="mt-3 flex items-center gap-2 text-xs text-hit">
          <Check className="h-3.5 w-3.5" />
          已存入下次的提醒筆記
          <Link href="/progress" className="text-user hover:underline">
            編輯筆記
          </Link>
        </div>

        <div className="mt-8 flex justify-end gap-3">
          <LinkButton href={`/setup?song=${song.id}`}>再唱一次</LinkButton>
          {rec && (
            <LinkButton variant="primary" href={drillHref(rec)}>
              開始練「{label(rec)}」
            </LinkButton>
          )}
        </div>
      </div>

      <div className="xl:sticky xl:top-8 xl:h-[calc(100vh-4rem)]">
        <CoachChat analysis={analysis} song={song} drillHref={drillHref} />
      </div>
    </div>
  );
}
