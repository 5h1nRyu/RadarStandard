export interface RenderOptions {
  kind: 'video' | 'png' | 'players' | 'frames';
  scale: number;
  start: number;
  end: number;
  quality: number;
}
export interface Desktop {
  open: (source?: string) => Promise<{ bytes: Uint8Array; path: string } | null>;
  save: (bytes: Uint8Array, name: string, mode: string) => Promise<string | null>;
  history: () => Promise<string[]>;
  dirty: (yes: boolean) => void;
  export: (bytes: Uint8Array, options: RenderOptions) => Promise<string | null>;
  control: (action: string) => void;
  progress: (listen: (s: string) => void) => void;
}
declare global {
  interface Window {
    desktop?: Desktop;
    renderSource?: () => Promise<Uint8Array>;
    studioReady?: Promise<unknown>;
    renderAt?: (t: number) => Promise<void>;
  }
}
