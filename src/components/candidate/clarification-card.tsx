"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Clock, MessageCircleQuestion, Send, X } from "lucide-react";
import type { ClarificationAnswerType } from "@/lib/domain/types";
import { answerMyClarification, declineMyClarification } from "@/server/actions/candidate";
import { answerViaStatusLink, declineViaStatusLink } from "@/server/actions/apply";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/form-controls";
import { cn, relativeTime } from "@/lib/utils";

export interface ClarificationView {
  id: string;
  question: string;
  reason: string;
  answerType: ClarificationAnswerType;
  options?: string[];
  dueAt: string;
  /** Computed on the server so server and client render the same thing. */
  overdue: boolean;
  orgName: string;
  jobTitle: string;
}

export function ClarificationCard({ item, token }: { item: ClarificationView; token?: string }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const overdue = item.overdue;

  const send = (v: string | number | boolean) =>
    start(async () => {
      const res = token ? await answerViaStatusLink(token, item.id, v) : await answerMyClarification(item.id, v);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success(`Thanks — your answer was sent to ${item.orgName}.`);
      router.refresh();
    });

  const decline = () =>
    start(async () => {
      const res = token ? await declineViaStatusLink(token, item.id) : await declineMyClarification(item.id);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.success(`${item.orgName} will review your application with the information they already have.`);
      router.refresh();
    });

  const inputId = `clar-${item.id}`;
  return (
    <article data-clarification={item.id} className="rounded-xl border border-warning-fg/30 bg-surface p-5 shadow-xs" aria-labelledby={`${inputId}-q`}>
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-full bg-warning-bg text-warning-fg">
          <MessageCircleQuestion className="size-4" aria-hidden />
        </span>
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="text-xs text-muted-foreground">
              {item.orgName} · {item.jobTitle}
            </p>
            <h3 id={`${inputId}-q`} className="mt-0.5 text-[15px] font-semibold">
              {item.question}
            </h3>
            <p className="mt-1 text-[13px] text-muted-foreground">Why they&apos;re asking: {item.reason}</p>
          </div>

          {item.answerType === "yes_no" ? (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => send(true)} disabled={pending}>
                <Check /> Yes
              </Button>
              <Button variant="secondary" onClick={() => send(false)} disabled={pending}>
                <X /> No
              </Button>
            </div>
          ) : item.answerType === "choice" ? (
            <div className="flex flex-wrap gap-2">
              {(item.options ?? []).map((o) => (
                <Button key={o} variant="secondary" onClick={() => send(o)} disabled={pending}>
                  {o}
                </Button>
              ))}
            </div>
          ) : (
            <form
              className="flex flex-col gap-2 sm:flex-row sm:items-start"
              onSubmit={(e) => {
                e.preventDefault();
                if (!value.trim()) {
                  setError("Please enter an answer.");
                  return;
                }
                send(item.answerType === "number" || item.answerType === "money" ? value.trim() : value);
              }}
            >
              <label htmlFor={inputId} className="sr-only">
                Your answer
              </label>
              {item.answerType === "text" ? (
                <Textarea id={inputId} rows={3} maxLength={1000} value={value} onChange={(e) => setValue(e.target.value)} className="flex-1" />
              ) : (
                <Input
                  id={inputId}
                  type={item.answerType === "date" ? "date" : "text"}
                  inputMode={item.answerType === "number" || item.answerType === "money" ? "decimal" : undefined}
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  className="sm:max-w-56"
                  placeholder={item.answerType === "money" ? "Amount" : item.answerType === "number" ? "Number" : undefined}
                />
              )}
              <Button type="submit" disabled={pending}>
                <Send /> Send answer
              </Button>
            </form>
          )}

          {error ? (
            <p role="alert" className="text-xs text-danger-fg">
              {error}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
            <span className={cn("flex items-center gap-1", overdue && "text-warning-fg")}>
              <Clock className="size-3.5" aria-hidden /> {overdue ? "Past the suggested reply date — you can still answer" : `Reply suggested ${relativeTime(item.dueAt)}`}
            </span>
            <button type="button" onClick={decline} disabled={pending} className="underline-offset-2 hover:text-foreground hover:underline">
              I&apos;d rather not answer
            </button>
          </div>
        </div>
      </div>
    </article>
  );
}
