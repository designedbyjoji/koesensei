import { afterEach, describe, expect, it, vi } from "vitest";
import { StemPlayer } from "./AudioPlayer";

/** 最小的 <audio> 替身：測試時沒有 DOM，只需要事件、play/pause 和 error */
class FakeAudio extends EventTarget {
  static instances: FakeAudio[] = [];
  preload = "";
  preservesPitch = false;
  currentTime = 0;
  volume = 1;
  paused = true;
  error: { code: number } | null = null;
  constructor(public src: string) {
    super();
    FakeAudio.instances.push(this);
  }
  play() {
    if (this.error) return Promise.reject(new DOMException("no source", "NotSupportedError"));
    this.paused = false;
    return Promise.resolve();
  }
  pause() {
    this.paused = true;
  }
  /** 模擬瀏覽器載入失敗（例如 404） */
  failToLoad() {
    this.error = { code: 4 };
    this.dispatchEvent(new Event("error"));
  }
}

function setup() {
  FakeAudio.instances = [];
  vi.stubGlobal("Audio", FakeAudio);
  const player = new StemPlayer("/inst.wav", "/voc.wav");
  const [inst, voc] = FakeAudio.instances;
  return { player, inst, voc };
}

afterEach(() => vi.unstubAllGlobals());

describe("StemPlayer load errors", () => {
  it("has no error while the audio loads fine", async () => {
    const { player } = setup();
    await player.play();
    expect(player.error).toBeNull();
    expect(player.playing).toBe(true);
  });

  it("reports a missing instrumental and notifies subscribers once", () => {
    const { player, inst } = setup();
    const cb = vi.fn();
    player.subscribeError(cb);
    inst.failToLoad();
    inst.dispatchEvent(new Event("error"));
    expect(player.error).toContain("伴奏");
    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("names the guide vocal when only it fails", () => {
    const { player, voc } = setup();
    voc.failToLoad();
    expect(player.error).toContain("導唱");
  });

  it("marks the error even when play() rejects before the error event arrives", async () => {
    const { player, inst } = setup();
    inst.error = { code: 4 }; // 瀏覽器已知道載入失敗，但 error 事件還沒派送
    await expect(player.play()).rejects.toThrow();
    expect(player.error).toContain("伴奏");
    expect(player.playing).toBe(false);
  });

  it("stops notifying after unsubscribe", () => {
    const { player, inst } = setup();
    const cb = vi.fn();
    const off = player.subscribeError(cb);
    off();
    inst.failToLoad();
    expect(cb).not.toHaveBeenCalled();
  });
});
