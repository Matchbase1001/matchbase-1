"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Search, Loader2 } from "lucide-react";
import { searchAddresses, type AddressSuggestion } from "@/server/actions/address-search";
import { inputClass } from "@/components/payroll/employee-form-styles";
import { cn } from "@/lib/utils";

/**
 * Xero-style address search: type → live AU matches → pick one to fill the field.
 * “Enter address manually” switches to free-text when search isn’t suitable.
 */
export function AddressAutocomplete({
  name = "address",
  id,
  defaultValue = "",
  labelId,
}: {
  name?: string;
  id?: string;
  defaultValue?: string;
  labelId?: string;
}) {
  const autoId = useId();
  const fieldId = id ?? `address-${autoId}`;
  const listId = `${fieldId}-list`;
  const [manual, setManual] = useState(false);
  const [query, setQuery] = useState(defaultValue);
  const [selected, setSelected] = useState(Boolean(defaultValue));
  const [results, setResults] = useState<AddressSuggestion[]>([]);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const wrapRef = useRef<HTMLDivElement>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!wrapRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  function runSearch(value: string) {
    if (value.trim().length < 3) {
      setResults([]);
      setError("");
      return;
    }
    start(async () => {
      const res = await searchAddresses(value);
      if (!res.ok) {
        setError(res.error);
        setResults([]);
        setOpen(true);
        return;
      }
      setError("");
      setResults(res.results);
      setOpen(true);
    });
  }

  function onChange(value: string) {
    setQuery(value);
    setSelected(false);
    if (debounceRef.current) clearTimeout(debounceRef.current);
    if (manual) return;
    debounceRef.current = setTimeout(() => runSearch(value), 350);
  }

  function pick(s: AddressSuggestion) {
    setQuery(s.label);
    setSelected(true);
    setResults([]);
    setOpen(false);
    setError("");
  }

  if (manual) {
    return (
      <div>
        <textarea
          id={fieldId}
          name={name}
          rows={2}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={cn(inputClass, "h-auto py-2")}
          placeholder="Street, suburb, state, postcode"
          aria-labelledby={labelId}
        />
        <button
          type="button"
          className="mt-1 text-[12px] font-medium text-[#0052cc] hover:underline dark:text-primary"
          onClick={() => {
            setManual(false);
            setSelected(false);
            if (query.trim().length >= 3) runSearch(query);
          }}
        >
          Search address instead
        </button>
      </div>
    );
  }

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative">
        {pending ? (
          <Loader2 className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 animate-spin text-[#6b7785]" aria-hidden />
        ) : (
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-[#6b7785]" aria-hidden />
        )}
        <input
          id={fieldId}
          name={name}
          value={query}
          autoComplete="off"
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-labelledby={labelId}
          placeholder="Start typing a street or suburb…"
          className={cn(inputClass, "pl-9")}
          onChange={(e) => onChange(e.target.value)}
          onFocus={() => {
            if (results.length || error) setOpen(true);
            else if (query.trim().length >= 3 && !selected) runSearch(query);
          }}
        />
      </div>
      <button
        type="button"
        className="mt-1 text-[12px] font-medium text-[#0052cc] hover:underline dark:text-primary"
        onClick={() => {
          setManual(true);
          setOpen(false);
          setResults([]);
        }}
      >
        Enter address manually
      </button>
      {open && (results.length > 0 || error || (query.trim().length >= 3 && !pending && !selected)) ? (
        <ul
          id={listId}
          role="listbox"
          className="absolute z-40 mt-1 max-h-60 w-full overflow-auto rounded-md border border-[#dfe1e6] bg-white py-1 shadow-lg dark:border-border dark:bg-surface"
        >
          {error ? <li className="px-3 py-2 text-[13px] text-[#6b7785]">{error}</li> : null}
          {!error && !results.length && !pending ? (
            <li className="px-3 py-2 text-[13px] text-[#6b7785]">No matches — try another query or enter manually.</li>
          ) : null}
          {results.map((r) => (
            <li key={r.id} role="option">
              <button
                type="button"
                className="w-full px-3 py-2 text-left text-[14px] text-[#172b4d] hover:bg-[#deebff] dark:text-foreground dark:hover:bg-primary-soft"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(r)}
              >
                {r.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
