import { NextResponse } from "next/server";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { renderTextPdf } from "@/server/premium/pdf";
import { listLetters } from "@/server/premium/store";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) return NextResponse.json({ error: "Premium required" }, { status: 403 });
  const { id } = await context.params;
  const letter = (await listLetters(candidate.id)).find((row) => row.id === id && row.userId === user.id);
  if (!letter) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const bytes = await renderTextPdf(letter.name, [{ heading: "Cover letter", body: letter.body }]);
  return new NextResponse(Buffer.from(bytes), {
    headers: { "content-type": "application/pdf", "content-disposition": "attachment; filename=cover-letter.pdf", "cache-control": "private, no-store" },
  });
}
