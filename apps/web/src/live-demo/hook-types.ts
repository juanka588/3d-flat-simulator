import type { LiveState } from '@flat/scene/live';

/** What the e2e specs (and a curious console) can read and drive. */
export interface LiveDemoHook {
  /** Demo clock, seconds. */
  t(): number;
  /** Freezes the animation and shows the state at `t` seconds. */
  setT(t: number): void;
  /** Resumes the animation from the current time. */
  play(): void;
  state(): LiveState;
  /** Shells built so far (`shellFor` misses): must stay put while the state changes. */
  shellBuilds(): number;
  /** Renders committed so far with the current state. */
  highlighted(): string[];
  ready(): boolean;
  setMode(mode: 'orbit' | 'top'): void;
}
declare global {
  interface Window {
    __flatLive?: LiveDemoHook;
  }
}

export {};
