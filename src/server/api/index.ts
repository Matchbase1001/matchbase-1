import "server-only";
import { perfSpan } from "@/server/perf-log";
import { createApiHandler } from "./router";
import { authRoutes } from "./routes/auth";
import { candidateRoutes } from "./routes/candidate";
import { employeeRoutes } from "./routes/employee";
import { rosterRoutes } from "./routes/roster";
import { employerJobRoutes } from "./routes/employer-jobs";
import { teamsRoutes } from "./routes/teams";
import { staffRoutes } from "./routes/staff";
import { chatRoutes } from "./routes/chat";
import { hiringStepRoutes } from "./routes/hiring-steps";
import { employerRoutes } from "./routes/employer";

const handle = createApiHandler([...authRoutes, ...candidateRoutes, ...employeeRoutes, ...rosterRoutes, ...staffRoutes, ...employerJobRoutes, ...teamsRoutes, ...chatRoutes, ...hiringStepRoutes, ...employerRoutes]);

/** Mobile JSON API, mounted at /api/v1 by src/app/api/v1/[...path]/route.ts. */
export async function handleApiRequest(req: Request): Promise<Response> {
  const url = new URL(req.url);
  return perfSpan(`api.v1 ${req.method} ${url.pathname}`, () => handle(req));
}
