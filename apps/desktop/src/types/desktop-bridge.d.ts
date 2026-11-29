export interface RepoBrainDesktopBridge {
  selectDirectory: () => Promise<string | null>;
}

declare global {
  interface Window {
    repoBrainDesktop?: RepoBrainDesktopBridge;
  }
}

export {};
