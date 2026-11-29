import axios from 'axios';
import { DEFAULT_DAEMON_URL } from '@/constant';
import { useDesktopStore } from '@/stores';

export const daemonAxios = axios.create({
  baseURL: DEFAULT_DAEMON_URL,
  timeout: 120_000,
  headers: {
    'Content-Type': 'application/json',
  },
});

daemonAxios.interceptors.request.use((config) => {
  const daemonUrl = useDesktopStore.getState().daemonUrl;
  config.baseURL = daemonUrl || DEFAULT_DAEMON_URL;
  return config;
});

daemonAxios.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error)) {
      const serverData = error.response?.data as { error?: unknown } | string | undefined;
      const serverMessage =
        typeof serverData === 'string'
          ? serverData
          : typeof serverData?.error === 'string'
            ? serverData.error
            : serverData?.error
              ? JSON.stringify(serverData.error)
              : error.message;
      return Promise.reject(new Error(serverMessage || `HTTP ${error.response?.status ?? 500}`));
    }
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  },
);
