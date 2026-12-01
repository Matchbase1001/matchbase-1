import { NextResponse } from "next/server";
import { requireCandidate } from "@/server/auth/session";
import { hasPremium } from "@/server/premium/access";
import { renderTextPdf } from "@/server/premium/pdf";
import { resumeById } from "@/server/premium/store";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { user, candidate } = await requireCandidate();
  if (!(await hasPremium(user.id))) return NextResponse.json({ error: "Premium required" }, { status: 403 });
  const { id } = await context.params;
  const resume = await resumeById(id, candidate.id);
  if (!resume || resume.userId !== user.id) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const bytes = await renderTextPdf(resume.name, [{ heading: "Summary", body: resume.summary }, ...resume.sections]);
  return new NextResponse(Buffer.from(bytes), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="${resume.name.replace(/[^a-z0-9]+/gi, "-").toLowerCase()}.pdf"`,
      "cache-control": "private, no-store",
    },
  });
}
