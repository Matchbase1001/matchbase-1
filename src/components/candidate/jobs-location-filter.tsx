"use client";

import { useRef, useState } from "react";
import { MapPin } from "lucide-react";
import { localityLabel, type AuLocality } from "@/lib/geo/au-localities";
import { LocalitySuggestions } from "@/components/jobs/locality-suggestions";

/** Same suburb/postcode lookup as employer job create, so searches match stored "Suburb 2010" labels. */
export function JobsLocationFilter({ defaultValue = "" }: { defaultValue?: string }) {
  const [value, setValue] = useState(defaultValue);
  const inputRef = useRef<HTMLInputElement>(null);

  const pick = (loc: AuLocality) => {
    const next = localityLabel(loc);
    setValue(next);
    // Submit the parent search form so the filter applies immediately
    requestAnimationFrame(() => {
      if (inputRef.current) inputRef.current.value = next;
      inputRef.current?.form?.requestSubmit();
    });
  };

  return (
    <div className="relative min-w-48 flex-1 sm:max-w-xs">
      <MapPin className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
      <label htmlFor="job-location" className="sr-only">
        Suburb or postcode (optional)
      </label>
      <input
        ref={inputRef}
        id="job-location"
        name="location"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Suburb or postcode (optional)"
        autoComplete="off"
        aria-autocomplete="list"
        aria-controls="job-location-suggestions"
        className="h-9 w-full rounded-md border border-border bg-surface pr-3 pl-8 text-sm focus-visible:border-primary focus-visible:outline-2 focus-visible:outline-primary/30"
      />
      <LocalitySuggestions listId="job-location-suggestions" query={value} onSelect={pick} />
    </div>
  );
}
