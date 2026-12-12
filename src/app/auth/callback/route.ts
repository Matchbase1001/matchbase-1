import { NextResponse, type NextRequest } from "next/server";
import { previewHostsGoogle } from "@/server/auth/oidc";
import { dataMode } from "@/server/db/mode";
import { finishSupabaseGoogle } from "@/server/auth/supabase-google";

/** Supabase Auth returns here after Google. Demo mode has no Supabase session to exchange, except a Vercel preview that offers both. */
export async function GET(request: NextRequest) {
  if (dataMode() !== "supabase" && !previewHostsGoogle()) return new NextResponse("Not found", { status: 404 });
  return finishSupabaseGoogle(request);
}
