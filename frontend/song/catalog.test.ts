import { beforeEach, describe, expect, it, vi } from "vitest";
import { getCatalogSong, isCatalogSong, listCatalog, resetCatalogCache } from "./catalog";

const summary = { id: "plum", title: "烏梅子醬", artist: null, duration: 52.6, jobState: "done", createdAt: "2026-12-14T00:00:00Z" };

function fakeFetch(files: Record<string, unknown>) {
  return vi.fn(async (url: string) =>
    url in files
      ? new Response(JSON.stringify(files[url]), { status: 200 })
      : new Response("not found", { status: 404 }),
  );
}

describe("catalog", () => {
  beforeEach(() => resetCatalogCache());

  it("lists published songs from /songs/index.json", async () => {
    const f = fakeFetch({ "/songs/index.json": [summary] });
    expect(await listCatalog(f)).toEqual([summary]);
    expect(await isCatalogSong("plum", f)).toBe(true);
    expect(await isCatalogSong("nope", f)).toBe(false);
    expect(f).toHaveBeenCalledTimes(1); // 有快取
  });

  it("returns an empty list when nothing is published or the file is malformed", async () => {
    expect(await listCatalog(fakeFetch({}))).toEqual([]);
    resetCatalogCache();
    expect(await listCatalog(fakeFetch({ "/songs/index.json": { not: "a list" } }))).toEqual([]);
    resetCatalogCache();
    expect(await listCatalog(vi.fn(async () => Promise.reject(new Error("offline"))))).toEqual([]);
  });

  it("loads a song's SongData and errors clearly when missing", async () => {
    const f = fakeFetch({ "/songs/plum/song.json": { id: "plum", title: "烏梅子醬" } });
    expect((await getCatalogSong("plum", f)).title).toBe("烏梅子醬");
    await expect(getCatalogSong("nope", f)).rejects.toThrow("讀不到歌曲 nope（404）");
  });
});
