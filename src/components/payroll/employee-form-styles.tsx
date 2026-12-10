import { cn } from "@/lib/utils";

export function FormSection({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="border-b border-[#dfe1e6] py-6 last:border-0 dark:border-border">
      {title ? <h2 className="mb-4 text-[15px] font-semibold text-[#172b4d] dark:text-foreground">{title}</h2> : null}
      <div className="space-y-4">{children}</div>
    </section>
  );
}

export function Field({
  label,
  htmlFor,
  optional,
  hint,
  children,
  className,
}: {
  label: string;
  htmlFor: string;
  optional?: boolean;
  hint?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("min-w-0", className)}>
      <label htmlFor={htmlFor} className="mb-1.5 block text-[13px] font-semibold text-[#172b4d] dark:text-foreground">
        {label}
        {optional ? <span className="font-normal text-[#6b7785]"> (optional)</span> : null}
      </label>
      {children}
      {hint ? <p className="mt-1 text-[12px] text-[#6b7785]">{hint}</p> : null}
    </div>
  );
}

export const inputClass =
  "h-10 w-full rounded-md border border-[#dfe1e6] bg-white px-3 text-[14px] text-[#172b4d] placeholder:text-[#6b7785] focus-visible:border-[#4c9aff] focus-visible:outline-none dark:border-border dark:bg-surface dark:text-foreground";

export const selectClass = inputClass;
