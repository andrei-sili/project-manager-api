import axios, { type AxiosError, type InternalAxiosRequestConfig } from "axios";
import { getAccessToken, refreshAccessToken } from "./token";

declare module "axios" {
  interface AxiosRequestConfig {
    /** Let a 401 through without refreshing the session (login, logout, session restore). */
    skipAuthRefresh?: boolean;
  }
}

type RetriableConfig = InternalAxiosRequestConfig & { _retry?: boolean };

const apiClient = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL,
});

let onSessionExpired: (() => void) | null = null;

/**
 * Register what to run when the session cannot be refreshed (AuthProvider passes
 * its logout). Returns a function that unregisters it.
 */
export function setSessionExpiredHandler(handler: () => void): () => void {
  onSessionExpired = handler;
  return () => {
    if (onSessionExpired === handler) onSessionExpired = null;
  };
}

let pendingRefresh: Promise<string> | null = null;

/** One refresh for all concurrent 401s, so a failed refresh ends the session only once. */
function refreshSession(): Promise<string> {
  pendingRefresh ??= refreshAccessToken()
    .catch((error: unknown) => {
      onSessionExpired?.();
      throw error;
    })
    .finally(() => {
      pendingRefresh = null;
    });
  return pendingRefresh;
}

// Both interceptors are registered once, at module load. Registering them in a
// React effect left a gap on every re-render: the effect ejected them, and the
// newly mounted page's effects (which run before their parent's) sent requests
// with no 401 handling at all.
apiClient.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const config = error.config as RetriableConfig | undefined;
    if (error.response?.status !== 401 || !config || config._retry || config.skipAuthRefresh) {
      return Promise.reject(error);
    }
    config._retry = true;
    try {
      await refreshSession();
    } catch {
      return Promise.reject(error);
    }
    // The request interceptor attaches the refreshed access token.
    return apiClient.request(config);
  },
);

export default apiClient;
