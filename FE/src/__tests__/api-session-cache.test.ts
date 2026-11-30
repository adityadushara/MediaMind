import { afterEach, describe, expect, it, vi } from "vitest";
import { getLibraryStats, peekCachedList, setCachedAccessToken } from "@/lib/api";

const statsResponse = (total: number) => new Response(JSON.stringify({ total }));

afterEach(() => {
  setCachedAccessToken(null);
  vi.unstubAllGlobals();
});

describe("account-scoped API cache", () => {
  it("reuses cached data on token refresh but clears it on sign out", async () => {
    const fetch = vi.fn().mockResolvedValueOnce(statsResponse(11));
    vi.stubGlobal("fetch", fetch);
    setCachedAccessToken("first-token", "first-user");
    await expect(getLibraryStats()).resolves.toEqual({ total: 11 });

    setCachedAccessToken("refreshed-token", "first-user");
    await expect(getLibraryStats()).resolves.toEqual({ total: 11 });
    expect(fetch).toHaveBeenCalledTimes(1);

    setCachedAccessToken(null);
    expect(peekCachedList("/api/v1/library/stats")).toBeNull();
  });

  it("does not reuse or cache a previous account's in-flight response", async () => {
    let finishFirst!: (response: Response) => void;
    const fetch = vi.fn()
      .mockReturnValueOnce(new Promise<Response>((resolve) => { finishFirst = resolve; }))
      .mockResolvedValueOnce(statsResponse(22));
    vi.stubGlobal("fetch", fetch);
    setCachedAccessToken("first-token", "first-user");
    const previous = expect(getLibraryStats()).rejects.toMatchObject({ name: "AbortError" });

    setCachedAccessToken("second-token", "second-user");
    await expect(getLibraryStats()).resolves.toEqual({ total: 22 });
    finishFirst(statsResponse(11));
    await previous;
    expect(peekCachedList("/api/v1/library/stats")).toEqual({ total: 22 });
    expect(fetch.mock.calls.map(([, init]) => init.headers.Authorization)).toEqual([
      "Bearer first-token",
      "Bearer second-token",
    ]);
  });
});
