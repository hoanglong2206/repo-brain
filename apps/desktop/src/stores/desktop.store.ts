import { create } from 'zustand';
import type { DaemonWsEvent } from '@repo-brain/contracts';
import { DEFAULT_DAEMON_URL, type DesktopRouteId } from '@/constant';

export interface ScanProgressState {
  active: boolean;
  phase: string;
  percent: number;
  message: string;
}

interface DesktopState {
  activeRoute: DesktopRouteId;
  daemonUrl: string;
  activeProjectId: string | null;
  wsConnected: boolean;
  sidebarCollapsed: boolean;
  scanProgress: ScanProgressState;
  lastEvent: DaemonWsEvent | null;
  setActiveRoute: (route: DesktopRouteId) => void;
  setDaemonUrl: (url: string) => void;
  setActiveProjectId: (id: string | null) => void;
  setWsConnected: (connected: boolean) => void;
  toggleSidebar: () => void;
  applyWsEvent: (event: DaemonWsEvent) => void;
}

export const useDesktopStore = create<DesktopState>((set) => ({
  activeRoute: 'scan',
  daemonUrl: DEFAULT_DAEMON_URL,
  activeProjectId: null,
  wsConnected: false,
  sidebarCollapsed: false,
  scanProgress: {
    active: false,
    phase: 'idle',
    percent: 0,
    message: 'Ready',
  },
  lastEvent: null,
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  setDaemonUrl: (daemonUrl) => set({ daemonUrl }),
  setActiveProjectId: (activeProjectId) => set({ activeProjectId }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  applyWsEvent: (event) =>
    set((state) => {
      if (event.type === 'scan:started') {
        return {
          lastEvent: event,
          activeProjectId: event.projectId,
          scanProgress: {
            active: true,
            phase: 'walking',
            percent: 2,
            message: `Scanning ${event.projectRoot}...`,
          },
        };
      }
      if (event.type === 'scan:progress') {
        return {
          lastEvent: event,
          scanProgress: {
            active: true,
            phase: event.phase,
            percent: event.percent,
            message: event.message,
          },
        };
      }
      if (event.type === 'scan:completed') {
        return {
          lastEvent: event,
          activeProjectId: event.projectId,
          scanProgress: {
            active: false,
            phase: 'completed',
            percent: 100,
            message: `Completed (${event.filesCount} files, ${event.symbolsCount} symbols in ${event.durationMs}ms)`,
          },
        };
      }
      if (event.type === 'scan:failed') {
        return {
          lastEvent: event,
          scanProgress: {
            active: false,
            phase: 'failed',
            percent: state.scanProgress.percent,
            message: `Scan failed: ${event.error}`,
          },
        };
      }
      return { lastEvent: event };
    }),
}));
