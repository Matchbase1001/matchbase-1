import { NextResponse, type NextRequest } from "next/server";
import { ESSENTIAL_LABELS, SOURCE_CHANNEL_LABELS, STAGE_LABELS } from "@/lib/domain/labels";
import { AuthorizationError, getEmployerContext } from "@/server/auth/session";
import { db } from "@/server/demo/store";
import { dataMode } from "@/server/db/mode";
import { loadApplicationsSource } from "@/server/queries/hiring-data";
import { parseApplicationFilters, queryApplications } from "@/server/queries/applications";
import { audit } from "@/server/services/audit";
import { commit } from "@/server/demo/store";
import { newId } from "@/server/util/ids";

/** Neutralises spreadsheet formula injection. */
function cell(v: unknown): string {
  let s = v === null || v === undefined ? "" : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

export async function GET(req: NextRequest) {
  const ctx = await getEmployerContext();
  if (!ctx) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  if (!ctx.can("export:run")) return NextResponse.json({ error: new AuthorizationError("Your role cannot export data.").message }, { status: 403 });

  const sp = Object.fromEntries(req.nextUrl.searchParams.entries());
  const ids = sp.ids ? new Set(sp.ids.split(",").slice(0, 5000)) : null;
  const f = parseApplicationFilters(sp);
  const source = dataMode() === "demo" ? undefined : await loadApplicationsSource(ctx, f.jobId);
  const { allRows } = queryApplications(ctx, { ...f, page: 1, pageSize: 1_000_000 }, source);
  const rows = ids ? allRows.filter((r) => ids.has(r.id)) : allRows;
  const cands = new Map((source ? source.candidates : db().candidates).map((c) => [c.id, c]));

  const header = ["Candidate", "Email", "Job", "Stage", "Essential outcome", "Preference score", "Missing information", "Source", "Applied"];
  const lines = [header.join(",")];
  for (const r of rows) {
    lines.push(
      [
        r.candidateName,
        cands.get(r.candidateId)?.email ?? "",
        r.jobTitle,
        STAGE_LABELS[r.stage],
        ESSENTIAL_LABELS[r.essential],
        r.score ?? "",
        r.firstMissing ?? "",
        SOURCE_CHANNEL_LABELS[r.source],
        r.appliedAt.slice(0, 10),
      ]
        .map(cell)
        .join(","),
    );
  }
  if (dataMode() === "demo") {
    const state = db();
    for (const r of rows.slice(0, 2000))
      state.dataAccessLogs.push({ id: newId("dal"), orgId: ctx.org.id, actorId: ctx.user.id, candidateId: r.candidateId, purpose: "export", at: new Date().toISOString() });
    commit();
  } else {
    const { serviceClient } = await import("@/server/supabase/clients");
    const at = new Date().toISOString();
    const logs = rows.slice(0, 2000).map((r) => ({ org_id: ctx.org.id, actor_id: ctx.user.id, candidate_id: r.candidateId, purpose: "export", at }));
    if (logs.length) await serviceClient().from("data_access_logs").insert(logs);
  }
  audit({ orgId: ctx.org.id, actorId: ctx.user.id, action: "applications.exported", targetType: "export", targetId: f.jobId ?? "all", detail: `${rows.length} rows` });

  return new NextResponse(lines.join("\n"), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="applications-${new Date().toISOString().slice(0, 10)}.csv"`,
      "cache-control": "no-store",
    },
  });
}
