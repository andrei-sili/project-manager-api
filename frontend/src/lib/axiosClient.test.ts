import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import axios, { type AxiosRequestConfig } from "axios";
import MockAdapter from "axios-mock-adapter";
import apiClient, { setSessionExpiredHandler } from "@/lib/axiosClient";

// apiClient carries the interceptors; the refresh call goes through the global
// axios instance, so each gets its own mock.
let api: MockAdapter;
let auth: MockAdapter;
let unregister: () => void;
const onSessionExpired = vi.fn();

/** Reply 200 only to requests carrying the refreshed access token. */
function okWithFreshToken(config: AxiosRequestConfig): [number, unknown?] {
  return config.headers?.Authorization === "Bearer a2" ? [200, { ok: true }] : [401];
}

describe("apiClient interceptors", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("access", "a1");
    localStorage.setItem("refresh", "r1");
    api = new MockAdapter(apiClient);
    auth = new MockAdapter(axios);
    onSessionExpired.mockReset();
    unregister = setSessionExpiredHandler(onSessionExpired);
  });

  afterEach(() => {
    unregister();
    api.restore();
    auth.restore();
  });

  it("sends the stored access token", async () => {
    api.onGet("/x").reply((config) => [200, { auth: config.headers?.Authorization }]);

    const res = await apiClient.get("/x");

    expect(res.data.auth).toBe("Bearer a1");
  });

  it("refreshes once on 401, stores the rotated tokens and retries", async () => {
    api.onGet("/x").reply(okWithFreshToken);
    auth.onPost("/token/refresh/").reply(200, { access: "a2", refresh: "r2" });

    const res = await apiClient.get("/x");

    expect(res.data).toEqual({ ok: true });
    expect(auth.history.post).toHaveLength(1);
    expect(JSON.parse(auth.history.post[0].data)).toEqual({ refresh: "r1" });
    expect(localStorage.getItem("access")).toBe("a2");
    expect(localStorage.getItem("refresh")).toBe("r2");
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("shares one refresh across concurrent 401s", async () => {
    api.onGet("/a").reply(okWithFreshToken);
    api.onGet("/b").reply(okWithFreshToken);
    api.onGet("/c").reply(okWithFreshToken);
    auth.onPost("/token/refresh/").reply(200, { access: "a2", refresh: "r2" });

    const results = await Promise.all([apiClient.get("/a"), apiClient.get("/b"), apiClient.get("/c")]);

    expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(auth.history.post).toHaveLength(1);
  });

  it("ends the session once when the refresh fails, without looping", async () => {
    api.onGet("/a").reply(401);
    api.onGet("/b").reply(401);
    auth.onPost("/token/refresh/").reply(401);

    const results = await Promise.allSettled([apiClient.get("/a"), apiClient.get("/b")]);

    expect(results.map((r) => r.status)).toEqual(["rejected", "rejected"]);
    for (const r of results) {
      expect((r as PromiseRejectedResult).reason.response.status).toBe(401);
    }
    expect(auth.history.post).toHaveLength(1);
    expect(onSessionExpired).toHaveBeenCalledTimes(1);
  });

  it("does not retry a request a second time", async () => {
    api.onGet("/x").reply(401);
    auth.onPost("/token/refresh/").reply(200, { access: "a2", refresh: "r2" });

    await expect(apiClient.get("/x")).rejects.toMatchObject({ response: { status: 401 } });

    expect(api.history.get).toHaveLength(2);
    expect(auth.history.post).toHaveLength(1);
  });

  it("lets a 401 through for requests that opt out of refreshing", async () => {
    api.onPost("/token_obtain_pair/").reply(401);

    await expect(
      apiClient.post("/token_obtain_pair/", {}, { skipAuthRefresh: true }),
    ).rejects.toMatchObject({ response: { status: 401 } });

    expect(auth.history.post).toHaveLength(0);
    expect(onSessionExpired).not.toHaveBeenCalled();
  });

  it("passes non-401 errors through without refreshing", async () => {
    api.onGet("/x").reply(500);

    await expect(apiClient.get("/x")).rejects.toMatchObject({ response: { status: 500 } });

    expect(auth.history.post).toHaveLength(0);
  });
});
