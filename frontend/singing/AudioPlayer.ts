"use client";

/**
 * AudioPlayer：同步播放伴奏＋人聲（導唱）兩軌。
 * - 可變速（0.75 倍音高不變，靠 HTMLMediaElement.preservesPitch）
 * - 指定起訖時間、循環播放
 * - 伴奏／人聲音量分開調（不影響錄音，錄音走麥克風）
 *
 * 時鐘以伴奏的 currentTime 為準。
 * echoReference：改成經過共用 AudioContext 播放（見 audioEngine.ts），讓 usePitch 的回音消除知道喇叭正在播什麼。
 * 只有 SingPage、/dev 開；不開時行為和以前完全一樣。
 * TODO(B)：若延遲或同步不夠準（目標 < 50 ms），改用 Web Audio AudioBufferSourceNode。
 */
import { useEffect, useState } from "react";
import type { Seconds, TimeRange } from "@/contracts";
import { getAudioEngine, resumeAudioEngine } from "./audioEngine";

export interface StemPlayerEvents {
  onLoop?: () => void;
  onEnded?: () => void;
}

export interface StemPlayerOptions {
  /** 經過共用 AudioContext 播放，當作回音消除的參考訊號（預設 false） */
  echoReference?: boolean;
}

export class StemPlayer {
  private inst: HTMLAudioElement;
  private voc: HTMLAudioElement | null;
  /** echoReference 時用 GainNode 調音量（<audio>.volume 保持 1） */
  private instGain: GainNode | null = null;
  private vocGain: GainNode | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private endedFired = false;
  private range: TimeRange | null = null;
  private loop = false;
  private events: StemPlayerEvents = {};

  constructor(instrumentalUrl: string, vocalsUrl?: string, options: StemPlayerOptions = {}) {
    this.inst = this.make(instrumentalUrl);
    this.voc = vocalsUrl ? this.make(vocalsUrl) : null;
    const engine = options.echoReference ? getAudioEngine() : null;
    if (engine) {
      const route = (el: HTMLAudioElement) => {
        const gain = engine.ctx.createGain();
        engine.ctx.createMediaElementSource(el).connect(gain).connect(engine.referenceBus);
        return gain;
      };
      this.instGain = route(this.inst);
      if (this.voc) this.vocGain = route(this.voc);
    }
    this.setVocalsVolume(0);
    this.inst.addEventListener("ended", () => this.handleEnd());
  }

  private make(url: string) {
    const el = new Audio(url);
    el.preload = "auto";
    el.preservesPitch = true;
    return el;
  }

  get currentTime(): Seconds {
    return this.inst.currentTime;
  }

  get playing() {
    return !this.inst.paused;
  }

  get duration(): Seconds {
    return this.inst.duration || 0;
  }

  async play() {
    this.endedFired = false;
    if (this.range && (this.inst.currentTime < this.range.start || this.inst.currentTime >= this.range.end)) {
      this.seek(this.range.start);
    }
    if (this.voc) this.voc.currentTime = this.inst.currentTime;
    if (this.instGain) await resumeAudioEngine(); // 經過 AudioContext 時，context 沒在跑就聽不到
    await Promise.all([this.inst.play(), this.voc?.play()]);
    this.startWatch();
  }

  pause() {
    this.inst.pause();
    this.voc?.pause();
    this.stopWatch();
  }

  seek(t: Seconds) {
    this.inst.currentTime = t;
    if (this.voc) this.voc.currentTime = t;
  }

  /** 只播放這個範圍（null = 整首） */
  setRange(range: TimeRange | null) {
    this.range = range;
  }

  setLoop(loop: boolean) {
    this.loop = loop;
  }

  /** 覆蓋事件 callback（onLoop：循環回到開頭時；onEnded：播到範圍結尾時） */
  setEvents(events: StemPlayerEvents) {
    this.events = events;
  }

  setRate(rate: number) {
    this.inst.playbackRate = rate;
    if (this.voc) this.voc.playbackRate = rate;
  }

  setInstrumentalVolume(v: number) {
    if (this.instGain) this.instGain.gain.value = v;
    else this.inst.volume = v;
  }

  /** 0 = 關閉導唱 */
  setVocalsVolume(v: number) {
    if (this.vocGain) this.vocGain.gain.value = v;
    else if (this.voc) this.voc.volume = v;
  }

  private handleEnd() {
    if (this.loop && this.range) {
      this.seek(this.range.start);
      this.events.onLoop?.();
      void this.play();
    } else {
      this.pause();
      if (this.endedFired) return;
      this.endedFired = true;
      this.events.onEnded?.();
    }
  }

  private startWatch() {
    this.stopWatch();
    this.timer = setInterval(() => {
      if (this.range && this.inst.currentTime >= this.range.end) this.handleEnd();
      // 兩軌漂移超過 50 ms 就重新對齊
      if (this.voc && Math.abs(this.voc.currentTime - this.inst.currentTime) > 0.05) {
        this.voc.currentTime = this.inst.currentTime;
      }
    }, 25);
  }

  private stopWatch() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}

/** 建立（並在網址改變時重建）StemPlayer；卸載時停止播放。只能在瀏覽器端元件使用。 */
export function useStemPlayer(instrumentalUrl: string, vocalsUrl?: string, options: StemPlayerOptions = {}) {
  const echoReference = options.echoReference ?? false;
  const key = `${instrumentalUrl}|${vocalsUrl ?? ""}|${echoReference}`;
  const [state, setState] = useState(() => ({ key, player: new StemPlayer(instrumentalUrl, vocalsUrl, { echoReference }) }));
  let current = state;
  if (state.key !== key) {
    // 網址改變（例如換 key）：在 render 期間更新衍生 state
    state.player.pause();
    current = { key, player: new StemPlayer(instrumentalUrl, vocalsUrl, { echoReference }) };
    setState(current);
  }
  const player = current.player;
  useEffect(() => () => player.pause(), [player]);
  return player;
}
