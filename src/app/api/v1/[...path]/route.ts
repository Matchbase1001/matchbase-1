import { handleApiRequest } from "@/server/api";

// One route handler delegates to a small router so authentication, error
// mapping and CORS are applied identically to every endpoint.
export const dynamic = "force-dynamic";

export const GET = handleApiRequest;
export const POST = handleApiRequest;
export const PUT = handleApiRequest;
export const PATCH = handleApiRequest;
export const DELETE = handleApiRequest;
export const OPTIONS = handleApiRequest;
