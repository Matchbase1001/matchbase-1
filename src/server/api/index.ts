import "server-only";
import { createApiHandler } from "./router";
import { authRoutes } from "./routes/auth";
import { candidateRoutes } from "./routes/candidate";
import { employeeRoutes } from "./routes/employee";
import { employerRoutes } from "./routes/employer";

/** Mobile JSON API, mounted at /api/v1 by src/app/api/v1/[...path]/route.ts. */
export const handleApiRequest = createApiHandler([...authRoutes, ...candidateRoutes, ...employeeRoutes, ...employerRoutes]);
