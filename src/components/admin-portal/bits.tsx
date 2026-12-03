import type { ReactNode } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function PortalHeading({ title, description }: { title: string; description?: string }) {
  return (
    <div className="mb-5">
      <h1 className="text-2xl font-semibold tracking-tight text-navy">{title}</h1>
      {description ? <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{description}</p> : null}
    </div>
  );
}

export function FilterForm({ action, children }: { action: string; children: ReactNode }) {
  return (
    <form action={action} className="mb-4 flex flex-wrap items-end gap-2">
      {children}
      <Button type="submit" size="sm" variant="secondary">
        Apply
      </Button>
    </form>
  );
}

const control = "h-9 rounded-lg border border-border bg-surface px-3 text-sm";

export function FilterSearch({ name = "q", label, defaultValue }: { name?: string; label: string; defaultValue?: string }) {
  return (
    <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <input name={name} defaultValue={defaultValue} className={control} />
    </label>
  );
}

export function FilterSelect({ name, label, defaultValue, options }: { name: string; label: string; defaultValue?: string; options: { value: string; label: string }[] }) {
  return (
    <label className="flex flex-col gap-1 text-xs text-muted-foreground">
      {label}
      <select name={name} defaultValue={defaultValue ?? ""} className={control}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Pager({ page, pages, total, href }: { page: number; pages: number; total: number; href: (page: number) => string }) {
  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
      <span>
        {total} record{total === 1 ? "" : "s"}
        {pages > 1 ? ` · Page ${page} of ${pages}` : ""}
      </span>
      {pages > 1 ? (
        <span className="flex gap-3">
          {page > 1 ? (
            <Link href={href(page - 1)} className="text-primary hover:underline">
              Previous
            </Link>
          ) : null}
          {page < pages ? (
            <Link href={href(page + 1)} className="text-primary hover:underline">
              Next
            </Link>
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

export function ActionNote({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="text-sm text-danger-fg">
      {error}
    </p>
  );
}
