import axios from "axios";

const ACCESS_KEY = "access";
const REFRESH_KEY = "refresh";

export function getAccessToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(ACCESS_KEY);
}

export function getRefreshToken(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(REFRESH_KEY);
}

/** Persist the access token and, when rotation returns one, the new refresh token. */
export function setTokens(access: string, refresh?: string): void {
  localStorage.setItem(ACCESS_KEY, access);
  if (refresh) localStorage.setItem(REFRESH_KEY, refresh);
}

export function clearTokens(): void {
  localStorage.removeItem(ACCESS_KEY);
  localStorage.removeItem(REFRESH_KEY);
}

let refreshInFlight: Promise<string> | null = null;

/**
 * Exchange the stored refresh token for a fresh access token.
 *
 * With ROTATE_REFRESH_TOKENS the backend also returns a new refresh token and
 * blacklists the old one, so we must persist it. For the same reason concurrent
 * callers share one request: two parallel refreshes with the same token race,
 * and the loser fails with an already-blacklisted token. Returns the new access
 * token.
 */
export function refreshAccessToken(): Promise<string> {
  refreshInFlight ??= requestAccessToken().finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

async function requestAccessToken(): Promise<string> {
  const refresh = getRefreshToken();
  if (!refresh) throw new Error("No refresh token");
  // The global axios instance, not apiClient: a 401 from /token/refresh/ must
  // not go through apiClient's interceptor and trigger yet another refresh.
  const res = await axios.post<{ access: string; refresh?: string }>(
    "/token/refresh/",
    { refresh },
    { baseURL: process.env.NEXT_PUBLIC_API_URL },
  );
  setTokens(res.data.access, res.data.refresh);
  return res.data.access;
}
