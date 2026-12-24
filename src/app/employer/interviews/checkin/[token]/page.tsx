import { redirect } from "next/navigation";
import { checkInByToken } from "@/server/actions/interview-booking";

export const dynamic = "force-dynamic";

/** Opened by scanning the applicant's QR at the interview venue: checks them in, then opens the scoring sheet. */
export default async function CheckInPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const res = await checkInByToken(token);
  if (res.ok) redirect(`/employer/interviews/${res.data!.interviewId}/score?checkedIn=1`);
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-xl font-semibold">Check-in</h1>
      <p className="mt-2 text-muted-foreground">{res.error}</p>
    </main>
  );
}
