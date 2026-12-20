import "server-only";
import { AsyncLocalStorage } from "node:async_hooks";
import type { DemoState } from "@/server/demo/state";

export type LivePayrollHolder = { state: DemoState; dirty: boolean; orgIds: string[] };

export const livePayrollAls = new AsyncLocalStorage<LivePayrollHolder>();

const LIVE_MARK = Symbol.for("matchbase.livePayrollWorkspace");

export function markLivePayrollState(state: DemoState): DemoState {
  (state as DemoState & { [LIVE_MARK]?: boolean })[LIVE_MARK] = true;
  return state;
}

export function isLivePayrollWorkspace(state: DemoState | undefined | null): boolean {
  return Boolean(state && (state as DemoState & { [LIVE_MARK]?: boolean })[LIVE_MARK]);
}

export function livePayrollStore(): DemoState | null {
  return livePayrollAls.getStore()?.state ?? null;
}

export function markLivePayrollDirty() {
  const holder = livePayrollAls.getStore();
  if (holder) holder.dirty = true;
}
