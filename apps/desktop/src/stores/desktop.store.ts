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
const SETTINGS_STORAGE_KEY = 'repo-brain:settings';

interface PersistedSettings {
  daemonUrl: string;
  autoCompileAfterScan: boolean;
  taskBundleMaxTokens: number;
}

const DEFAULT_PERSISTED_SETTINGS: PersistedSettings = {
  daemonUrl: DEFAULT_DAEMON_URL,
  autoCompileAfterScan: true,
  taskBundleMaxTokens: 5000,
};

function loadSavedSettings(): PersistedSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return DEFAULT_PERSISTED_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return {
      daemonUrl:
        typeof parsed.daemonUrl === 'string' && parsed.daemonUrl.trim()
          ? parsed.daemonUrl.trim().replace(/\/+$/, '')
          : DEFAULT_DAEMON_URL,
      autoCompileAfterScan:
        typeof parsed.autoCompileAfterScan === 'boolean' ? parsed.autoCompileAfterScan : true,
      taskBundleMaxTokens:
        typeof parsed.taskBundleMaxTokens === 'number' &&
        parsed.taskBundleMaxTokens >= 400 &&
        parsed.taskBundleMaxTokens <= 50000
          ? Math.round(parsed.taskBundleMaxTokens)
          : 5000,
    };
  } catch {
    return DEFAULT_PERSISTED_SETTINGS;
  }
}

function persistSettings(next: PersistedSettings): void {
  try {
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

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
  autoCompileAfterScan: boolean;
  taskBundleMaxTokens: number;
  activeProjectId: string | null;
  wsConnected: boolean;
  sidebarCollapsed: boolean;
  scanModalOpen: boolean;
  scanProgress: ScanProgressState;
  lastEvent: DaemonWsEvent | null;
  scanMetricsByProject: Record<string, ScanPerformanceRecord>;
  setActiveRoute: (route: DesktopRouteId) => void;
  setDaemonUrl: (url: string) => void;
  setAutoCompileAfterScan: (enabled: boolean) => void;
  setTaskBundleMaxTokens: (maxTokens: number) => void;
  resetSettings: () => void;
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

const initialSettings = loadSavedSettings();

export const useDesktopStore = create<DesktopState>((set) => ({
  activeRoute: 'dashboard',
  daemonUrl: initialSettings.daemonUrl,
  autoCompileAfterScan: initialSettings.autoCompileAfterScan,
  taskBundleMaxTokens: initialSettings.taskBundleMaxTokens,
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
  setDaemonUrl: (daemonUrl) =>
    set((state) => {
      persistSettings({
        daemonUrl,
        autoCompileAfterScan: state.autoCompileAfterScan,
        taskBundleMaxTokens: state.taskBundleMaxTokens,
      });
      return { daemonUrl };
    }),
  setAutoCompileAfterScan: (autoCompileAfterScan) =>
    set((state) => {
      persistSettings({
        daemonUrl: state.daemonUrl,
        autoCompileAfterScan,
        taskBundleMaxTokens: state.taskBundleMaxTokens,
      });
      return { autoCompileAfterScan };
    }),
  setTaskBundleMaxTokens: (taskBundleMaxTokens) =>
    set((state) => {
      const bounded = Math.min(50000, Math.max(400, Math.round(taskBundleMaxTokens)));
      persistSettings({
        daemonUrl: state.daemonUrl,
        autoCompileAfterScan: state.autoCompileAfterScan,
        taskBundleMaxTokens: bounded,
      });
      return { taskBundleMaxTokens: bounded };
    }),
  resetSettings: () =>
    set(() => {
      persistSettings(DEFAULT_PERSISTED_SETTINGS);
      return { ...DEFAULT_PERSISTED_SETTINGS };
    }),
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
