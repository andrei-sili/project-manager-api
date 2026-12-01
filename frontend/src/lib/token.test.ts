import { describe, it, expect, beforeEach, afterEach } from "vitest";
import axios from "axios";
import MockAdapter from "axios-mock-adapter";
import {
  refreshAccessToken,
  setTokens,
  getAccessToken,
  getRefreshToken,
  clearTokens,
} from "@/lib/token";

describe("token storage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("stores access and refresh", () => {
    setTokens("a1", "r1");
    expect(getAccessToken()).toBe("a1");
    expect(getRefreshToken()).toBe("r1");
  });

  it("keeps the existing refresh when none is provided", () => {
    setTokens("a1", "r1");
    setTokens("a2");
    expect(getAccessToken()).toBe("a2");
    expect(getRefreshToken()).toBe("r1");
  });

  it("clears both tokens", () => {
    setTokens("a1", "r1");
    clearTokens();
    expect(getAccessToken()).toBeNull();
    expect(getRefreshToken()).toBeNull();
  });
});

describe("refreshAccessToken", () => {
  // The refresh call uses the global axios instance, outside apiClient's interceptors.
  let auth: MockAdapter;

  beforeEach(() => {
    localStorage.clear();
    auth = new MockAdapter(axios);
  });

  afterEach(() => {
    auth.restore();
  });

  it("persists the rotated refresh token returned by the backend", async () => {
    setTokens("old-access", "old-refresh");
    auth.onPost("/token/refresh/").reply(200, { access: "new-access", refresh: "new-refresh" });

    const access = await refreshAccessToken();

    expect(JSON.parse(auth.history.post[0].data)).toEqual({ refresh: "old-refresh" });
    expect(access).toBe("new-access");
    expect(getAccessToken()).toBe("new-access");
    // The key fix: the rotated refresh token must replace the old one.
    expect(getRefreshToken()).toBe("new-refresh");
  });

  it("keeps the old refresh token when the backend does not rotate", async () => {
    setTokens("old-access", "old-refresh");
    auth.onPost("/token/refresh/").reply(200, { access: "new-access" });

    await refreshAccessToken();

    expect(getRefreshToken()).toBe("old-refresh");
  });

  it("sends a single request for concurrent callers", async () => {
    setTokens("old-access", "old-refresh");
    auth.onPost("/token/refresh/").reply(200, { access: "new-access", refresh: "new-refresh" });

    const tokens = await Promise.all([refreshAccessToken(), refreshAccessToken(), refreshAccessToken()]);

    expect(tokens).toEqual(["new-access", "new-access", "new-access"]);
    expect(auth.history.post).toHaveLength(1);
  });

  it("refreshes again once the previous refresh has settled", async () => {
    setTokens("old-access", "r1");
    auth.onPost("/token/refresh/").replyOnce(200, { access: "a2", refresh: "r2" });
    auth.onPost("/token/refresh/").replyOnce(200, { access: "a3", refresh: "r3" });

    await refreshAccessToken();
    await refreshAccessToken();

    expect(auth.history.post).toHaveLength(2);
    expect(JSON.parse(auth.history.post[1].data)).toEqual({ refresh: "r2" });
    expect(getAccessToken()).toBe("a3");
  });

  it("throws when there is no refresh token", async () => {
    await expect(refreshAccessToken()).rejects.toThrow("No refresh token");
    expect(auth.history.post).toHaveLength(0);
  });
});
