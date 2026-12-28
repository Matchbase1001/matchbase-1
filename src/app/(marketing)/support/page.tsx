import type { Metadata } from "next";
import Link from "next/link";
import { brand } from "@/config/brand";

export const metadata: Metadata = { title: "Help and support", description: "Get help with Matchbase: signing in, clocking in, shifts, pay, deleting your account and reporting a problem." };

const QUESTIONS: { q: string; a: React.ReactNode }[] = [
  {
    q: "I can't sign in",
    a: "Use the same email, Google or Apple account you signed up with. To reset a password, tap “Forgot password” on the sign-in screen. If you were added by an employer, sign in with the email they used.",
  },
  {
    q: "How do I clock in?",
    a: "Open the Matchbase app at work. On the Today screen, hold the clock-in ring, or tap “Scan QR code” and scan the code on your workplace's tablet. Allow location and camera when the app asks; they're only used at that moment.",
  },
  {
    q: "It says I'm not at the venue",
    a: "Move near a window or outside the entrance so your phone can find its location, then try again. If your workplace has a tablet, scan its QR code instead. If it still fails, ask your manager to record the time for you.",
  },
  {
    q: "My shift, timesheet or pay looks wrong",
    a: "Shifts and pay are set by your employer. Open the shift or timesheet in the app and request a correction, or message your manager in team chat.",
  },
  {
    q: "How do I report a message or block someone?",
    a: "In team chat, long-press the message and choose “Report message” or “Block”. Reports go to the business's managers and to Matchbase support, and we look at them within 24 hours.",
  },
  {
    q: "How do I delete my account?",
    a: (
      <>
        In the app: Account, then <strong>Delete my account</strong>. On the website: Settings, then <strong>Delete my account</strong>. The{" "}
        <Link href="/privacy" className="text-primary hover:underline">
          privacy policy
        </Link>{" "}
        explains what employers keep after that.
      </>
    ),
  },
];

/** Public help page (also the App Store support link). */
export default function SupportPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-navy">Help and support</h1>
      <p className="mt-3 text-[15px] text-muted-foreground">
        Email us at{" "}
        <a href={`mailto:${brand.supportEmail}`} className="font-medium text-primary hover:underline">
          {brand.supportEmail}
        </a>{" "}
        and we&apos;ll reply within one business day. For a reported message or someone&apos;s safety, we respond within 24 hours. In an emergency, call 000.
      </p>
      <div className="mt-8 divide-y divide-border rounded-3xl border border-card-border bg-surface shadow-card">
        {QUESTIONS.map((x) => (
          <details key={x.q} className="group p-5">
            <summary className="cursor-pointer list-none text-[15px] font-semibold text-foreground marker:hidden">{x.q}</summary>
            <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{x.a}</p>
          </details>
        ))}
      </div>
      <p className="mt-6 text-sm text-muted-foreground">
        See also our{" "}
        <Link href="/terms" className="text-primary hover:underline">
          terms of use
        </Link>{" "}
        and{" "}
        <Link href="/privacy" className="text-primary hover:underline">
          privacy policy
        </Link>
        .
      </p>
    </article>
  );
}
