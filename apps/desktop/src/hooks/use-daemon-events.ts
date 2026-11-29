import { useEffect } from 'react';
import type { DaemonWsEvent } from '@repo-brain/contracts';
import { POLLING_INTERVALS, WS_EVENTS_PATH } from '@/constant';
import { appQueryClient } from '@/lib/react-query';
import { useDesktopStore } from '@/stores';

export function useDaemonEvents(): void {
  const daemonUrl = useDesktopStore((state) => state.daemonUrl);
  const setWsConnected = useDesktopStore((state) => state.setWsConnected);
  const applyWsEvent = useDesktopStore((state) => state.applyWsEvent);

  useEffect(() => {
    const wsUrl = `${daemonUrl.replace(/^http/, 'ws')}${WS_EVENTS_PATH}`;
    let ws: WebSocket | null = null;
    let closed = false;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;

    const connect = (): void => {
      if (closed) return;
      ws = new WebSocket(wsUrl);
      ws.onopen = () => setWsConnected(true);
      ws.onclose = () => {
        setWsConnected(false);
        if (!closed) {
          retryTimer = setTimeout(connect, POLLING_INTERVALS.WS_RECONNECT_MS);
        }
      };
      ws.onmessage = (msg) => {
        try {
          const event = JSON.parse(String(msg.data)) as DaemonWsEvent;
          applyWsEvent(event);
          if (
            event.type === 'scan:completed' ||
            event.type === 'sync:completed' ||
            event.type === 'compile:completed' ||
            event.type === 'learned-rule:updated'
          ) {
            void appQueryClient.invalidateQueries();
          }
        } catch {
          // Ignore malformed WS message
        }
      };
    };

    connect();
    return () => {
      closed = true;
      if (retryTimer) clearTimeout(retryTimer);
      ws?.close();
    };
  }, [daemonUrl, setWsConnected, applyWsEvent]);
}
