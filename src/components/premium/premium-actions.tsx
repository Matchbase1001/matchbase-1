"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Select, Textarea } from "@/components/ui/form-controls";
import type { PremiumInterval } from "@/lib/premium/pricing";
import type { CoverTone, PremiumSearchPrefs, ResumeTemplateId } from "@/lib/premium/types";
import { RESUME_TEMPLATES } from "@/lib/premium/resume-draft";
import {
  addMatchNote,
  answerInterview,
  beginPremiumCheckout,
  createResumeFromProfile,
  explainMatch,
  generateCoverLetter,
  openPremiumBillingPortal,
  recordJobSignal,
  refreshResumeFromProfile,
  rewriteResumeSummary,
  runMyAlerts,
  saveCareerTarget,
  saveCoverLetter,
  saveJobAlert,
  savePremiumSearch,
  saveResumeEdits,
  setAlertPaused,
  setDemoPremium,
  setPremiumCancellation,
  startInterview,
  tailorToJob,
} from "@/server/actions/premium";

function useAct() {
  const router = useRouter();
  const [pending, start] = useTransition();
  function go(work: () => Promise<{ ok: boolean; error?: string }>, success: string) {
    start(async () => {
      const res = await work();
      if (res.ok) {
        toast.success(success);
        router.refresh();
      } else toast.error(res.error);
    });
  }
  return { pending, go };
}

export function DemoPremiumSwitch({ enabled }: { enabled: boolean }) {
  const { pending, go } = useAct();
  return (
    <Button type="button" variant="secondary" disabled={pending} onClick={() => go(() => setDemoPremium(!enabled), enabled ? "Demo Premium turned off. No charge was made." : "Demo Premium turned on. No charge was made.")}>
      {enabled ? "Turn off demo Premium" : "Turn on demo Premium"}
    </Button>
  );
}

export function CheckoutButton({ interval, ready }: { interval: PremiumInterval; ready: boolean }) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      disabled={pending || !ready}
      onClick={() =>
        start(async () => {
          const res = await beginPremiumCheckout(interval);
          if (!res.ok || !res.data?.url) {
            toast.error(res.ok ? "Stripe did not return a checkout page." : res.error);
            return;
          }
          window.location.assign(res.data.url);
        })
      }
    >
      {ready ? (pending ? "Opening Stripe…" : "Continue to Stripe") : "Stripe is not configured"}
    </Button>
  );
}

export function PortalButton() {
  const [pending, start] = useTransition();
  return (
    <Button type="button" variant="secondary" disabled={pending} onClick={() => start(async () => {
      const res = await openPremiumBillingPortal();
      if (!res.ok || !res.data?.url) toast.error(res.ok ? "No billing portal is available." : res.error);
      else window.location.assign(res.data.url);
    })}>
      Update billing details
    </Button>
  );
}

export function CancelPremiumButton({ cancelAtPeriodEnd }: { cancelAtPeriodEnd: boolean }) {
  const { pending, go } = useAct();
  return (
    <Button type="button" variant="secondary" disabled={pending} onClick={() => go(() => setPremiumCancellation(!cancelAtPeriodEnd), cancelAtPeriodEnd ? "Cancellation removed." : "Premium will end at the close of this period.")}>
      {cancelAtPeriodEnd ? "Keep Premium" : "Cancel at period end"}
    </Button>
  );
}

export function CreateResumeButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [template, setTemplate] = useState<ResumeTemplateId>("modern");
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={template} onChange={(event) => setTemplate(event.target.value as ResumeTemplateId)} aria-label="Resume template">
        {RESUME_TEMPLATES.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </Select>
      <Button type="button" disabled={pending} onClick={() => start(async () => {
        const res = await createResumeFromProfile(template);
        if (!res.ok || !res.data) toast.error(res.ok ? "Could not create the resume." : res.error);
        else router.push(`/candidate/premium/resume/${res.data.id}`);
      })}>
        Create from profile
      </Button>
    </div>
  );
}

export function ResumeEditor({ id, name, summary, sections, templateId }: { id: string; name: string; summary: string; sections: { id: string; heading: string; body: string }[]; templateId: ResumeTemplateId }) {
  const { pending, go } = useAct();
  const [draftName, setName] = useState(name);
  const [draftSummary, setSummary] = useState(summary);
  const [draftSections, setSections] = useState(sections);
  const [template, setTemplate] = useState(templateId);
  return (
    <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); go(() => saveResumeEdits(id, { name: draftName, summary: draftSummary, sections: draftSections, templateId: template }), "Resume saved. Your edits will not be overwritten."); }}>
      <Input aria-label="Resume name" value={draftName} onChange={(event) => setName(event.target.value)} />
      <Select aria-label="Template" value={template} onChange={(event) => setTemplate(event.target.value as ResumeTemplateId)}>
        {RESUME_TEMPLATES.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
      </Select>
      <Textarea aria-label="Summary" value={draftSummary} onChange={(event) => setSummary(event.target.value)} />
      {draftSections.map((section, index) => (
        <label key={section.id} className="block space-y-1 text-sm">
          <span className="font-medium">{section.heading}</span>
          <Textarea value={section.body} onChange={(event) => setSections((current) => current.map((item, itemIndex) => itemIndex === index ? { ...item, body: event.target.value } : item))} />
        </label>
      ))}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>Save edits</Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => go(() => rewriteResumeSummary(id), "Summary rewritten from your profile text.")}>Rewrite summary</Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => go(() => refreshResumeFromProfile(id), "Resume refreshed from your profile.")}>Refresh from profile</Button>
      </div>
    </form>
  );
}

export function TailorButton({ jobId }: { jobId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button type="button" disabled={pending} onClick={() => start(async () => {
      const res = await tailorToJob(jobId);
      if (!res.ok || !res.data) toast.error(res.ok ? "Could not prepare the application." : res.error);
      else {
        toast.success(res.data.letterSkipped ? "A separate resume copy was saved. The cover letter needs AI, which is not configured, so it was left blank." : "A separate resume and cover letter were saved.");
        router.push(`/candidate/premium/resume/${res.data.resumeId}`);
      }
    })}>
      Prepare tailored application
    </Button>
  );
}

export function ExplainMatchButton({ jobId }: { jobId: string }) {
  const [text, setText] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3">
      <Button type="button" variant="secondary" disabled={pending} onClick={() => start(async () => {
        const res = await explainMatch(jobId);
        if (!res.ok) toast.error(res.error);
        else setText(res.data?.text ?? "");
      })}>
        {pending ? "Writing…" : "Write the explanation"}
      </Button>
      {text ? <p className="whitespace-pre-wrap text-sm leading-relaxed">{text}</p> : null}
    </div>
  );
}

export function MatchNoteForm({ jobId }: { jobId: string }) {
  const { pending, go } = useAct();
  const [note, setNote] = useState("");
  return (
    <form className="space-y-2" onSubmit={(event) => { event.preventDefault(); go(async () => { const res = await addMatchNote(jobId, "correction", note); if (res.ok) setNote(""); return res; }, "Correction saved. The score was not changed."); }}>
      <Textarea aria-label="Correction" value={note} onChange={(event) => setNote(event.target.value)} placeholder="Tell us what the match got wrong." />
      <Button type="submit" size="sm" variant="secondary" disabled={pending || note.trim().length < 3}>Save correction</Button>
    </form>
  );
}

export function LetterForm({ jobId }: { jobId?: string }) {
  const { pending, go } = useAct();
  const [tone, setTone] = useState<CoverTone>("professional");
  const [name, setName] = useState("Cover letter");
  const [body, setBody] = useState("");
  return (
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); go(() => saveCoverLetter({ name, body, tone, jobId }), "Letter saved."); }}>
      <Input aria-label="Letter name" value={name} onChange={(event) => setName(event.target.value)} />
      <Select aria-label="Tone" value={tone} onChange={(event) => setTone(event.target.value as CoverTone)}>
        <option value="professional">Professional</option>
        <option value="warm">Warm</option>
        <option value="direct">Direct</option>
        <option value="confident">Confident</option>
      </Select>
      <Textarea aria-label="Letter" value={body} onChange={(event) => setBody(event.target.value)} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>Save draft</Button>
        <Button type="button" variant="secondary" disabled={pending} onClick={() => go(async () => {
          const res = await generateCoverLetter({ jobId, tone });
          if (res.ok && res.data) setBody(res.data.body);
          return res;
        }, "Letter drafted from your profile.")}>Generate</Button>
      </div>
    </form>
  );
}

export function InterviewStarter({ jobId, label = "Start practice" }: { jobId?: string; label?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button type="button" disabled={pending} onClick={() => start(async () => {
      const res = await startInterview(jobId ?? null);
      if (!res.ok || !res.data) toast.error(res.ok ? "Could not start." : res.error);
      else router.push(`/candidate/premium/interview?session=${res.data.id}`);
    })}>
      {label}
    </Button>
  );
}

export function InterviewReply({ sessionId }: { sessionId: string }) {
  const { pending, go } = useAct();
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<string | null>(null);
  return (
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); go(async () => {
      const res = await answerInterview(sessionId, answer);
      if (res.ok && res.data) setFeedback(res.data.feedback);
      setAnswer("");
      return res;
    }, "Answer saved."); }}>
      <Textarea aria-label="Your answer" value={answer} onChange={(event) => setAnswer(event.target.value)} />
      <Button type="submit" disabled={pending || answer.trim().length < 2}>Send answer</Button>
      {feedback ? <p className="whitespace-pre-wrap text-sm text-muted-foreground">{feedback}</p> : null}
    </form>
  );
}

export function CareerForm({ initialTitle, initialNotes }: { initialTitle: string; initialNotes: string }) {
  const { pending, go } = useAct();
  const [title, setTitle] = useState(initialTitle);
  const [notes, setNotes] = useState(initialNotes);
  return (
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); go(() => saveCareerTarget(title, notes), "Career target saved."); }}>
      <Input aria-label="Target occupation" value={title} onChange={(event) => setTitle(event.target.value)} placeholder="Target occupation" />
      <Textarea aria-label="Notes" value={notes} onChange={(event) => setNotes(event.target.value)} />
      <Button type="submit" disabled={pending}>Save target</Button>
    </form>
  );
}

export function DiscoverTools({ prefs }: { prefs: PremiumSearchPrefs }) {
  const { pending, go } = useAct();
  const [name, setName] = useState("My search");
  return (
    <div className="flex flex-wrap gap-2">
      <Input aria-label="Search name" value={name} onChange={(event) => setName(event.target.value)} className="max-w-xs" />
      <Button type="button" variant="secondary" disabled={pending} onClick={() => go(() => savePremiumSearch(name, prefs), "Search saved.")}>Save search</Button>
    </div>
  );
}

export function SignalButtons({ jobId }: { jobId: string }) {
  const { pending, go } = useAct();
  return (
    <div className="flex gap-2">
      <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => go(() => recordJobSignal(jobId, "saved"), "Saved.")}>Save</Button>
      <Button type="button" size="sm" variant="ghost" disabled={pending} onClick={() => go(() => recordJobSignal(jobId, "dismissed"), "Dismissed. It will be left out of recommendations.")}>Dismiss</Button>
    </div>
  );
}

export function AlertEditor({ prefs }: { prefs: PremiumSearchPrefs }) {
  const { pending, go } = useAct();
  const [name, setName] = useState("Job alert");
  const [frequency, setFrequency] = useState<"instant" | "daily" | "weekly">("daily");
  return (
    <form className="space-y-3" onSubmit={(event) => { event.preventDefault(); go(() => saveJobAlert({ name, frequency, prefs }), "Alert saved. Matching jobs can notify you."); }}>
      <Input aria-label="Alert name" value={name} onChange={(event) => setName(event.target.value)} />
      <Select aria-label="Frequency" value={frequency} onChange={(event) => setFrequency(event.target.value as typeof frequency)}>
        <option value="instant">Instant for strong matches</option>
        <option value="daily">Daily digest</option>
        <option value="weekly">Weekly digest</option>
      </Select>
      <Button type="submit" disabled={pending}>Save alert</Button>
    </form>
  );
}

export function AlertPauseButton({ id, paused }: { id: string; paused: boolean }) {
  const { pending, go } = useAct();
  return <Button type="button" size="sm" variant="secondary" disabled={pending} onClick={() => go(() => setAlertPaused(id, !paused), paused ? "Alert resumed." : "Alert paused.")}>{paused ? "Resume" : "Pause"}</Button>;
}

export function RunAlertsButton() {
  const { pending, go } = useAct();
  return <Button type="button" variant="secondary" disabled={pending} onClick={() => go(() => runMyAlerts(), "Alerts checked.")}>Check for jobs now</Button>;
}
