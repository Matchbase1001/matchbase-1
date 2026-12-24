import type { Metadata } from "next";
import QRCode from "qrcode";
import { brand } from "@/config/brand";
import { bookingView } from "@/server/actions/interview-booking";
import { BookingPicker } from "./picker";

export const metadata: Metadata = { title: "Book your interview", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/** Private link an applicant uses to pick their interview time. */
export default async function BookInterviewPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const view = await bookingView(token);
  // Shown once booked: the interviewer scans it at the venue to check the applicant in.
  const checkinQr = view.ok && view.data!.booked ? await QRCode.toDataURL(`${brand.siteUrl.replace(/\/$/, "")}/employer/interviews/checkin/${token}`, { margin: 1, width: 240 }) : null;
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      {!view.ok ? (
        <div className="rounded-lg border border-border p-6">
          <h1 className="text-xl font-semibold">Booking link</h1>
          <p className="mt-2 text-muted-foreground">{view.error}</p>
        </div>
      ) : (
        <BookingPicker token={token} view={view.data!} checkinQr={checkinQr} />
      )}
    </main>
  );
}
