import { NextResponse, type NextRequest } from "next/server";
import { dataMode } from "@/server/db/mode";
import { finishSupabaseGoogle } from "@/server/auth/supabase-google";

/** Supabase Auth returns here after Google. Demo mode has no Supabase session to exchange. */
export async function GET(request: NextRequest) {
  if (dataMode() !== "supabase") return new NextResponse("Not found", { status: 404 });
  return finishSupabaseGoogle(request);
}
