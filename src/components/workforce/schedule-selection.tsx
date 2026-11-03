"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type ScheduleSelectionContextValue = {
  selectedShiftIds: Set<string>;
  selectedCount: number;
  isSelected: (shiftId: string) => boolean;
  toggle: (shiftId: string) => void;
  selectMany: (shiftIds: string[]) => void;
  clear: () => void;
  selectionMode: boolean;
  setSelectionMode: (on: boolean) => void;
};

const ScheduleSelectionContext = createContext<ScheduleSelectionContextValue | null>(null);

export function ScheduleSelectionProvider({ children }: { children: ReactNode }) {
  const [selectedShiftIds, setSelected] = useState<Set<string>>(() => new Set());
  const [selectionMode, setSelectionMode] = useState(false);

  const toggle = useCallback((shiftId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(shiftId)) next.delete(shiftId);
      else next.add(shiftId);
      return next;
    });
  }, []);

  const selectMany = useCallback((shiftIds: string[]) => {
    setSelected(new Set(shiftIds));
  }, []);

  const clear = useCallback(() => setSelected(new Set()), []);

  const value = useMemo<ScheduleSelectionContextValue>(
    () => ({
      selectedShiftIds,
      selectedCount: selectedShiftIds.size,
      isSelected: (id) => selectedShiftIds.has(id),
      toggle,
      selectMany,
      clear,
      selectionMode,
      setSelectionMode: (on) => {
        setSelectionMode(on);
        if (!on) setSelected(new Set());
      },
    }),
    [selectedShiftIds, toggle, selectMany, clear, selectionMode],
  );

  return <ScheduleSelectionContext.Provider value={value}>{children}</ScheduleSelectionContext.Provider>;
}

export function useScheduleSelection() {
  const ctx = useContext(ScheduleSelectionContext);
  if (!ctx) throw new Error("useScheduleSelection must be used within ScheduleSelectionProvider");
  return ctx;
}

/** Optional hook when provider may be absent (e.g. isolated drawer). */
export function useOptionalScheduleSelection() {
  return useContext(ScheduleSelectionContext);
}
