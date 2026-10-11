"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useTransition } from "react";
import { Select } from "./form-controls";
import { cn } from "@/lib/utils";

/** A native select bound to a URL search param, so filters are shareable and server-rendered. */
export function UrlSelect({
  param,
  value,
  options,
  label,
  className,
  resetParams = [],
}: {
  param: string;
  value: string;
  options: { value: string; label: string }[];
  label: string;
  className?: string;
  resetParams?: string[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [pending, start] = useTransition();
  return (
    <label className={cn("flex items-center gap-2", className)}>
      <span className="sr-only">{label}</span>
      <Select
        aria-label={label}
        value={value}
        disabled={pending}
        wrapperClassName="min-w-0"
        onChange={(e) => {
          const next = new URLSearchParams(sp.toString());
          if (e.target.value) next.set(param, e.target.value);
          else next.delete(param);
          for (const p of resetParams) next.delete(p);
          start(() => router.push(`${pathname}?${next.toString()}`, { scroll: false }));
        }}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </Select>
    </label>
  );
}
