import Link from "next/link";
import { ENQUIRY_ABOUT_LABEL, type EnquirySubjectCard } from "@/lib/workforce/record-enquiry";

/**
 * Compact subject card for record-linked team enquiries.
 * Approval stays on the source screen — this is conversation context only.
 */
export function RecordEnquiryCard({
  card,
  recipientName,
}: {
  card: EnquirySubjectCard;
  recipientName?: string;
}) {
  const kind = ENQUIRY_ABOUT_LABEL[card.about];
  return (
    <aside
      className="mb-4 rounded-lg border border-[#dfe1e6] bg-[#f4f5f7] px-4 py-3 text-[13px] text-[#172b4d] dark:border-border dark:bg-surface-subtle dark:text-foreground"
      role="status"
      aria-label={`Question about this ${kind}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium">Question about this {kind}</p>
          <p className="mt-0.5 text-[12px] text-[#6b7785] dark:text-muted-foreground">
            Private conversation only. Approving or rejecting the {kind} stays on its own screen — chat does not change
            approval state.
          </p>
        </div>
        {card.statusLabel ? (
          <span className="shrink-0 rounded-md border border-[#dfe1e6] bg-white px-2 py-0.5 text-[11px] font-medium capitalize text-[#42526e] dark:border-border dark:bg-surface dark:text-muted-foreground">
            {card.statusLabel}
          </span>
        ) : null}
      </div>

      <div className="mt-3 rounded-md border border-[#dfe1e6] bg-white px-3 py-2.5 dark:border-border dark:bg-surface">
        <p className="font-medium text-[#172b4d] dark:text-foreground">{card.title}</p>
        <p className="mt-0.5 text-[12px] text-[#6b7785] dark:text-muted-foreground">{card.dateLabel}</p>
        {card.details.length ? (
          <ul className="mt-1.5 space-y-0.5 text-[12px] text-[#42526e] dark:text-muted-foreground">
            {card.details.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        ) : null}
        {card.netPayLabel ? (
          <p className="mt-1.5 text-[12px] tabular-nums text-[#172b4d] dark:text-foreground">
            Net {card.netPayLabel}
          </p>
        ) : null}
      </div>

      {recipientName ? (
        <p className="mt-2 text-[12px] text-[#6b7785] dark:text-muted-foreground">
          Opening chat with <span className="font-medium text-[#172b4d] dark:text-foreground">{recipientName}</span>
        </p>
      ) : null}

      <p className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1">
        <Link href={card.openRecordHref} className="font-medium text-[#0052cc] hover:underline dark:text-primary">
          Open record
        </Link>
        <Link href={card.returnHref} className="font-medium text-[#0052cc] hover:underline dark:text-primary">
          Return
        </Link>
      </p>
    </aside>
  );
}

export function RecordEnquiryUnavailable({
  aboutLabel,
}: {
  aboutLabel?: string;
}) {
  return (
    <aside
      className="mb-4 rounded-lg border border-[#dfe1e6] bg-[#f4f5f7] px-4 py-3 text-[13px] text-[#172b4d] dark:border-border dark:bg-surface-subtle dark:text-foreground"
      role="status"
    >
      <p className="font-medium">Couldn’t open that {aboutLabel ?? "record"}</p>
      <p className="mt-0.5 text-[12px] text-[#6b7785] dark:text-muted-foreground">
        The record wasn’t found or you don’t have access. Formal approval still happens on the source screen when you
        have permission.
      </p>
    </aside>
  );
}
