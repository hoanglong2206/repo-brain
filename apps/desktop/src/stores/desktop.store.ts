import { create } from 'zustand';
import type { DaemonWsEvent } from '@repo-brain/contracts';
import { DEFAULT_DAEMON_URL, type DesktopRouteId } from '@/constant';

export interface ScanProgressState {
  active: boolean;
  phase: string;
  percent: number;
  message: string;
}

export interface ScanPerformanceRecord {
  projectId: string;
  durationMs: number;
  filesCount: number;
  symbolsCount: number;
  flowsCount: number;
  completedAt: string;
}

const SCAN_METRICS_STORAGE_KEY = 'repo-brain:scan-metrics';

function loadSavedScanMetrics(): Record<string, ScanPerformanceRecord> {
  try {
    const raw = localStorage.getItem(SCAN_METRICS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ScanPerformanceRecord>) : {};
  } catch {
    return {};
  }
}

function persistScanMetrics(map: Record<string, ScanPerformanceRecord>): void {
  try {
    localStorage.setItem(SCAN_METRICS_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors
  }
}

interface DesktopState {
  activeRoute: DesktopRouteId;
  daemonUrl: string;
  activeProjectId: string | null;
  wsConnected: boolean;
  sidebarCollapsed: boolean;
  scanModalOpen: boolean;
  scanProgress: ScanProgressState;
  lastEvent: DaemonWsEvent | null;
  scanMetricsByProject: Record<string, ScanPerformanceRecord>;
  setActiveRoute: (route: DesktopRouteId) => void;
  setDaemonUrl: (url: string) => void;
  setActiveProjectId: (id: string | null) => void;
  openProjectWorkspace: (projectId: string) => void;
  setWsConnected: (connected: boolean) => void;
  toggleSidebar: () => void;
  openScanModal: () => void;
  closeScanModal: () => void;
  recordScanMetric: (record: ScanPerformanceRecord) => void;
  removeScanMetric: (projectId: string) => void;
  applyWsEvent: (event: DaemonWsEvent) => void;
}

export const useDesktopStore = create<DesktopState>((set) => ({
  activeRoute: 'dashboard',
  daemonUrl: DEFAULT_DAEMON_URL,
  activeProjectId: null,
  wsConnected: false,
  sidebarCollapsed: false,
  scanModalOpen: false,
  scanProgress: {
    active: false,
    phase: 'idle',
    percent: 0,
    message: 'Ready',
  },
  lastEvent: null,
  scanMetricsByProject: loadSavedScanMetrics(),
  setActiveRoute: (activeRoute) => set({ activeRoute }),
  setDaemonUrl: (daemonUrl) => set({ daemonUrl }),
  setActiveProjectId: (activeProjectId) => set({ activeProjectId }),
  openProjectWorkspace: (projectId) =>
    set({ activeProjectId: projectId, activeRoute: 'project' }),
  setWsConnected: (wsConnected) => set({ wsConnected }),
  toggleSidebar: () => set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
  openScanModal: () => set({ scanModalOpen: true }),
  closeScanModal: () => set({ scanModalOpen: false }),
  recordScanMetric: (record) =>
    set((state) => {
      const next = { ...state.scanMetricsByProject, [record.projectId]: record };
      persistScanMetrics(next);
      return { scanMetricsByProject: next };
    }),
  removeScanMetric: (projectId) =>
    set((state) => {
      if (!(projectId in state.scanMetricsByProject)) return state;
      const next = { ...state.scanMetricsByProject };
      delete next[projectId];
      persistScanMetrics(next);
      return { scanMetricsByProject: next };
    }),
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
        const nextMetrics: Record<string, ScanPerformanceRecord> = {
          ...state.scanMetricsByProject,
          [event.projectId]: {
            projectId: event.projectId,
            durationMs: event.durationMs,
            filesCount: event.filesCount,
            symbolsCount: event.symbolsCount,
            flowsCount: event.flowsCount,
            completedAt: event.timestamp,
          },
        };
        persistScanMetrics(nextMetrics);
        return {
          lastEvent: event,
          activeProjectId: event.projectId,
          scanMetricsByProject: nextMetrics,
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
