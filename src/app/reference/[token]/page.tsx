import type { Metadata } from "next";
import { referenceView } from "@/server/actions/references";
import { ReferenceForm } from "./form";

export const metadata: Metadata = { title: "Give a reference", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function ReferencePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await referenceView(token);
  return (
    <main className="mx-auto max-w-xl px-4 py-10">
      {!v.ok ? (
        <p className="rounded-lg border border-border p-6">{v.error}</p>
      ) : v.data!.done ? (
        <p className="rounded-lg border border-border p-6">Thank you, {v.data!.refereeName.split(" ")[0]}. Your reference has been sent to {v.data!.orgName}.</p>
      ) : (
        <ReferenceForm token={token} orgName={v.data!.orgName} refereeName={v.data!.refereeName} questions={[...v.data!.questions]} />
      )}
    </main>
  );
}
