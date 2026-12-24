import type { TeamsWorkspace } from "@/api/teams";
import { Chip, ChipBar } from "@/components/ui";
import { setTeamsWorkspace } from "@/lib/area";

/** Workspace picker shown when a business has more than one store. */
export function WorkspaceBar({ workspaces, current }: { workspaces: TeamsWorkspace[]; current?: string }) {
  if (workspaces.length < 2) return null;
  return (
    <ChipBar>
      {workspaces.map((w) => (
        <Chip key={w.id} label={w.label} selected={w.id === current} onPress={() => setTeamsWorkspace(w.id)} />
      ))}
    </ChipBar>
  );
}
