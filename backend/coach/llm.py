"""
問 AI 教練（C 負責串接，prompt 文字由 T 寫在 prompts/）。

有 Claude 憑證（ANTHROPIC_API_KEY 或 `ant auth login`）時呼叫 Claude；
沒有憑證、呼叫失敗或 KOE_LLM=off 時，改用只根據分析資料產生的模板回覆。
"""
from __future__ import annotations

import json
import logging
from typing import Optional

from .. import config
from ..contracts import AnalysisResult, ChatMessage, ChatReply, DrillAction, Issue, SongData

log = logging.getLogger(__name__)

MODEL = "claude-opus-5-5"
DRILL_WORDS = ("練", "開始", "幫我")


# ---------------------------------------------------------------- prompt 組裝
def system_prompt(mode: str) -> str:
    base = (config.PROMPTS_DIR / "coach-system.md").read_text(encoding="utf-8")
    tone_file = config.PROMPTS_DIR / ("tone-casual.md" if mode == "casual" else "tone-training.md")
    tone = tone_file.read_text(encoding="utf-8") if tone_file.exists() else ""
    return f"{base.strip()}\n\n{tone.strip()}"


def analysis_context(analysis: AnalysisResult, song: Optional[SongData]) -> str:
    """把分析資料壓成 JSON 給模型（不含逐 frame 的音高曲線）。"""
    data = analysis.model_dump(by_alias=True, exclude={"user_pitch"})
    data["issues"] = [i for i in data["issues"] if not i["dismissed"]]
    if song is not None:
        data["song"] = {
            "title": song.title,
            "sections": [{"id": s.id, "label": s.label, "start": s.start, "end": s.end} for s in song.sections],
            "lines": [
                {"index": l.index, "sectionId": l.section_id, "text": "".join(w.text for w in l.words)} for l in song.lines
            ],
        }
    return "這次的分析資料（JSON）：\n" + json.dumps(data, ensure_ascii=False, separators=(",", ":"))


# ---------------------------------------------------------------- 對外函式
def chat(analysis: AnalysisResult, messages: list[ChatMessage], song: Optional[SongData] = None) -> ChatReply:
    action = _drill_action(analysis, messages)
    if config.llm_enabled():
        text = _call_claude(analysis, messages, song)
        if text:
            return ChatReply(reply=text, action=action)
    return template_reply(analysis, messages, song)


def explain(analysis: AnalysisResult, song: Optional[SongData] = None) -> str:
    """一段話的白話總結（目前前端沒用到，留給 C 擴充）。"""
    return chat(analysis, [ChatMessage(role="user", content="用白話幫我整理這次最重要的一件事。")], song).reply


# ---------------------------------------------------------------- Claude
def _call_claude(analysis: AnalysisResult, messages: list[ChatMessage], song: Optional[SongData]) -> Optional[str]:
    try:
        import anthropic
    except ImportError:
        return None

    try:
        client = anthropic.Anthropic(timeout=60.0, max_retries=1)
        response = client.beta.messages.create(
            model=MODEL,
            max_tokens=2000,
            betas=["server-side-fallback-2026-07-01"],
            fallbacks="default",
            output_config={"effort": "low"},
            system=[
                {"type": "text", "text": system_prompt(analysis.mode)},
                {"type": "text", "text": analysis_context(analysis, song)},
            ],
            messages=[{"role": m.role, "content": m.content} for m in messages],
        )
    except anthropic.AuthenticationError:
        log.info("Claude credentials rejected; using template reply")
        return None
    except anthropic.RateLimitError:
        log.warning("Claude rate limited; using template reply")
        return None
    except anthropic.APIStatusError as e:
        log.warning("Claude API error %s; using template reply", e.status_code)
        return None
    except anthropic.APIConnectionError:
        log.warning("Cannot reach Claude API; using template reply")
        return None
    except Exception as e:  # 沒有任何憑證時 SDK 會在送出前丟出非 API 錯誤
        log.info("Claude unavailable (%s); using template reply", type(e).__name__)
        return None

    if response.stop_reason == "refusal":
        return None
    text = "".join(block.text for block in response.content if block.type == "text").strip()
    return text or None


# ---------------------------------------------------------------- 模板回覆（只用分析資料）
def _section_label(song: Optional[SongData], section_id: Optional[str]) -> str:
    if song is not None and section_id:
        for s in song.sections:
            if s.id == section_id:
                return s.label
    return section_id or "這段"


def _active_issues(analysis: AnalysisResult) -> list[Issue]:
    return sorted((i for i in analysis.issues if not i.dismissed), key=lambda i: i.rank)


def _drill_action(analysis: AnalysisResult, messages: list[ChatMessage]) -> Optional[DrillAction]:
    last = messages[-1].content if messages else ""
    target = analysis.recommended_section_id or next((i.section_id for i in _active_issues(analysis)), None)
    if target and any(w in last for w in DRILL_WORDS):
        return DrillAction(section_id=target)
    return None


def template_reply(analysis: AnalysisResult, messages: list[ChatMessage], song: Optional[SongData] = None) -> ChatReply:
    last = messages[-1].content if messages else ""
    issues = _active_issues(analysis)
    casual = analysis.mode == "casual"
    opener = "唱得不錯～" if casual and analysis.total_score >= 70 else ""
    target = analysis.recommended_section_id or (issues[0].section_id if issues else None)
    target_label = _section_label(song, target)
    action = _drill_action(analysis, messages)

    if action is not None:
        reply = (
            f"{opener}好，我們從「{target_label}」開始。先放慢到 0.75 倍，"
            f"練到連續 3 次都在範圍內，再回來唱整首。"
        )
    elif "key" in last.lower() or "調" in last:
        flat_high = [i for i in issues if i.kind == "flat"]
        if flat_high:
            reply = (
                f"{opener}這次用 key {analysis.key_shift:+d}，總分 {round(analysis.total_score)}。"
                f"「{_section_label(song, flat_high[0].section_id)}」還是偏低，建議先維持這個 key，"
                f"這段練到連續 3 次達標後再挑戰升一階。"
            )
        else:
            reply = (
                f"{opener}這次用 key {analysis.key_shift:+d}，沒有明顯唱不上去的地方。"
                f"可以試試看往原調升一階。"
            )
    elif "長音" in last or "撐" in last:
        unstable = next((i for i in issues if i.kind == "unstable"), None)
        where = f"這次「{_section_label(song, unstable.section_id)}」的長音結尾有往下掉。" if unstable else ""
        reply = (
            f"{opener}{where}長音前先吸飽氣，唱的時候用肚子慢慢推，"
            f"最後一拍想像聲音往上提，而不是往下放。"
        )
    elif issues:
        top = issues[0]
        reply = (
            f"{opener}這次最需要注意的是：{top.title}。{top.detail}"
            f"建議先練「{_section_label(song, top.section_id)}」，練到連續 3 次達標再唱整首。"
        )
    else:
        reply = f"{opener}這次沒有找到明顯的問題，總分 {round(analysis.total_score)}。可以試著升一個 key 挑戰看看。"

    return ChatReply(reply=reply, action=action)
