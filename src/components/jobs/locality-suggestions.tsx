"use client";

import { localityLabel, searchLocalities, type AuLocality } from "@/lib/geo/au-localities";

/** Shared suburb/postcode suggestion list used by employer job create and candidate Jobs search. */
export function LocalitySuggestions({
  query,
  onSelect,
  listId = "suburb-suggestions",
  disabled,
}: {
  query: string;
  onSelect: (loc: AuLocality) => void;
  listId?: string;
  disabled?: boolean;
}) {
  const detail = query.trim();
  const suggestions = searchLocalities(detail, 8);
  if (!suggestions.length || detail.length < 2 || /^.+\s\d{4}$/.test(detail)) return null;

  return (
    <ul id={listId} role="listbox" className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-border bg-surface shadow-sm">
      {suggestions.map((loc) => (
        <li key={`${loc.suburb}-${loc.postcode}`}>
          <button
            type="button"
            role="option"
            disabled={disabled}
            className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-surface-subtle focus-visible:bg-surface-subtle focus-visible:outline-none"
            onClick={() => onSelect(loc)}
          >
            <span className="font-medium">{loc.suburb}</span>
            <span className="text-xs whitespace-nowrap text-muted-foreground">
              {loc.postcode} · {loc.city}, {loc.state}
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export { localityLabel };
