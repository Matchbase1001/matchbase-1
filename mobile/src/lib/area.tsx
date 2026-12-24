import { router } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";
import { getItem, setItem } from "@/auth/storage";
import { SegmentedControl } from "@/components/ui";

/** Which part of the app was last open: hiring or Teams for employers, job search or work for staff. */
export const AREA_KEYS = { employer: "matchbase.employer-area", candidate: "matchbase.candidate-area", workspace: "matchbase.teams-workspace" } as const;

export type EmployerArea = "hiring" | "teams";
export type CandidateArea = "jobs" | "work";

export async function rememberArea(kind: "employer" | "candidate", area: EmployerArea | CandidateArea) {
  await setItem(AREA_KEYS[kind], area);
}

export async function lastArea(kind: "employer" | "candidate"): Promise<string | null> {
  return getItem(AREA_KEYS[kind]);
}

/** Hiring | Teams switch shown at the top of employer home screens. */
export function EmployerAreaSwitch({ value }: { value: EmployerArea }) {
  return (
    <SegmentedControl<EmployerArea>
      accessibilityLabel="Hiring or Teams"
      value={value}
      onChange={(next) => {
        if (next === value) return;
        void rememberArea("employer", next);
        router.replace(next === "teams" ? "/teams/home" : "/employer/dashboard");
      }}
      segments={[
        { value: "hiring", label: "Hiring" },
        { value: "teams", label: "Teams" },
      ]}
    />
  );
}

/** Job search | Work switch for people who have a job through Matchbase. */
export function CandidateAreaSwitch({ value }: { value: CandidateArea }) {
  return (
    <SegmentedControl<CandidateArea>
      accessibilityLabel="Job search or Work"
      value={value}
      onChange={(next) => {
        if (next === value) return;
        void rememberArea("candidate", next);
        router.replace(next === "work" ? "/work/today" : "/candidate/discover");
      }}
      segments={[
        { value: "jobs", label: "Job search" },
        { value: "work", label: "Work" },
      ]}
    />
  );
}

/* Selected Teams workspace, shared by every Teams screen and remembered between launches. */
let workspaceId: string | undefined;
let loaded = false;
const listeners = new Set<() => void>();
function emit() {
  for (const l of listeners) l();
}

export function setTeamsWorkspace(id: string) {
  workspaceId = id;
  void setItem(AREA_KEYS.workspace, id);
  emit();
}

export function useTeamsWorkspace(): string | undefined {
  useEffect(() => {
    if (loaded) return;
    loaded = true;
    void getItem(AREA_KEYS.workspace).then((v) => {
      if (v && !workspaceId) {
        workspaceId = v;
        emit();
      }
    });
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => workspaceId,
    () => workspaceId,
  );
}

/** The workspace Teams screens should show: the remembered one if it still exists, else the first. */
export function useActiveWorkspaceId(overviewWorkspaceId: string | undefined): string | undefined {
  const ws = useTeamsWorkspace();
  return overviewWorkspaceId ?? ws;
}
