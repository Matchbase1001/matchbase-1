"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { updateWorkplaceAward } from "@/server/actions/payroll-settings";
import { WORKPLACE_INDUSTRIES, unpaidMealChoices, workplaceIndustryById } from "@/lib/workforce/industry-awards";
import { XeroPanel } from "@/components/payroll/payroll-chrome";

export function WorkplaceAwardForm({
  industryId,
  unpaidMealMinutes,
  canManage,
}: {
  industryId: string | null;
  unpaidMealMinutes: number | null;
  canManage: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [industry, setIndustry] = useState(industryId ?? "");
  const [meal, setMeal] = useState(String(unpaidMealMinutes ?? 30));
  const [error, setError] = useState<string | null>(null);
  const selected = workplaceIndustryById(industry);
  const adjustable = selected?.mealMax != null && selected.mealMin != null;
  const mealChoices = adjustable ? unpaidMealChoices(selected.mealMin!, selected.mealMax!) : [];

  const dirty = useMemo(() => {
    const nextMeal = adjustable ? Number(meal) : null;
    const savedMeal = unpaidMealMinutes ?? null;
    return industry !== (industryId ?? "") || (adjustable && nextMeal !== savedMeal);
  }, [adjustable, industry, industryId, meal, unpaidMealMinutes]);

  function save() {
    if (!canManage) {
      setError("You need payroll settings access to save the industry.");
      return;
    }
    if (!selected) {
      setError("Choose the industry this workplace operates in.");
      return;
    }
    start(async () => {
      setError(null);
      const res = await updateWorkplaceAward({
        industryId: selected.id,
        unpaidMealMinutes: adjustable ? Number(meal) : undefined,
      });
      if (!res.ok) {
        setError(res.error);
        toast.error(res.error);
        return;
      }
      toast.success("Industry and break settings saved");
      router.refresh();
    });
  }

  return (
    <XeroPanel>
      <div className="border-b border-[#dfe1e6] px-4 py-3 dark:border-border">
        <h2 className="text-[16px] font-semibold text-[#172b4d] dark:text-foreground">Industry and breaks</h2>
      </div>
      <div className="space-y-4 px-4 py-4">
        <p className="max-w-3xl text-[13px] leading-5 text-[#42526e] dark:text-muted-foreground">
          This is required for a workplace. Employees without their own confirmed award use this industry&apos;s Fair Work break table. Break times come from the award, not the ATO. A job title is not used.
        </p>
        <label className="block max-w-sm text-[13px] text-[#172b4d] dark:text-foreground">
          <span className="mb-1.5 block font-medium">Industry</span>
          <select
            value={industry}
            disabled={!canManage || pending}
            onChange={(event) => {
              setIndustry(event.target.value);
              setError(null);
            }}
            className="h-9 w-full rounded-md border border-[#dfe1e6] bg-white px-2 text-[14px] dark:border-border dark:bg-surface"
          >
            <option value="">Choose an industry</option>
            {WORKPLACE_INDUSTRIES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        {selected?.awardId ? (
          <p className="text-[13px] text-[#42526e] dark:text-muted-foreground">{selected.awardLabel}</p>
        ) : selected ? (
          <p className="text-[13px] text-[#42526e] dark:text-muted-foreground">
            This industry is saved. Its Fair Work break table is not applied automatically.
          </p>
        ) : null}
        {adjustable ? (
          <label className="block max-w-sm text-[13px] text-[#172b4d] dark:text-foreground">
            <span className="mb-1.5 block font-medium">Unpaid meal</span>
            <select
              value={mealChoices.includes(Number(meal)) ? meal : String(mealChoices[0])}
              disabled={!canManage || pending}
              onChange={(event) => {
                setMeal(event.target.value);
                setError(null);
              }}
              className="h-9 w-full rounded-md border border-[#dfe1e6] bg-white px-2 text-[14px] dark:border-border dark:bg-surface"
            >
              {mealChoices.map((minutes) => (
                <option key={minutes} value={String(minutes)}>
                  {minutes} minutes
                </option>
              ))}
            </select>
            <span className="mt-1.5 block text-[#6b7785]">
              MA000004 lets the workplace choose each unpaid meal from {selected?.mealMin} to {selected?.mealMax} minutes. 30 minutes is the starting length.
            </span>
          </label>
        ) : selected?.mealMin ? (
          <p className="text-[13px] text-[#42526e] dark:text-muted-foreground">
            The unpaid meal stays at {selected.mealMin} minutes. This award sets that minimum and does not give a 30 to 60 minute range.
          </p>
        ) : null}
        {error ? <p className="text-[13px] text-[#de350b]">{error}</p> : null}
        <button
          type="button"
          disabled={!canManage || pending || !dirty}
          onClick={save}
          className="inline-flex h-9 items-center rounded-md bg-[#0052cc] px-3 text-[14px] font-medium text-white disabled:opacity-50 dark:bg-primary"
        >
          {pending ? "Saving…" : "Save industry"}
        </button>
      </div>
    </XeroPanel>
  );
}
