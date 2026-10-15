"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { KeyRound, Lock } from "lucide-react";
import { toast } from "sonner";
import { lockNow, setMyPasscode, unlockWithPasscode } from "@/server/actions/passcode";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";

function PasscodeInput(props: Omit<React.ComponentProps<typeof Input>, "type">) {
  return <Input type="password" inputMode="numeric" pattern="[0-9]*" maxLength={4} autoComplete="off" className="w-32 text-center font-mono tracking-[0.5em]" {...props} />;
}

export function PasscodePrompt({ area, hasPasscode, lockedUntil }: { area: string; hasPasscode: boolean; lockedUntil?: string }) {
  return (
    <Card className="max-w-md">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Lock className="size-4 text-muted-foreground" aria-hidden /> {hasPasscode ? `Enter your passcode to open ${area}` : "Create your personal passcode"}
        </CardTitle>
        <CardDescription>
          {hasPasscode
            ? "Your 4-digit personal passcode keeps billing, team and settings safe even if someone else is using your computer. It stays unlocked for 15 minutes."
            : `You need a 4-digit personal passcode to open ${area}. Confirm it's you with your account password, then choose a passcode only you know.`}
        </CardDescription>
      </CardHeader>
      <CardContent>{hasPasscode ? <UnlockForm lockedUntil={lockedUntil} /> : <PasscodeForm submitLabel="Create passcode and continue" />}</CardContent>
    </Card>
  );
}

function UnlockForm({ lockedUntil }: { lockedUntil?: string }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(lockedUntil ? `Too many wrong passcodes. Try again after ${new Date(lockedUntil).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}.` : null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await unlockWithPasscode(code);
          if (!res.ok) {
            setError(res.error);
            setCode("");
            return;
          }
          router.refresh();
        });
      }}
    >
      <Field label="Personal passcode" htmlFor="unlock-passcode" error={error ?? undefined}>
        <PasscodeInput id="unlock-passcode" autoFocus value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
      </Field>
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" disabled={pending || code.length !== 4}>
          <KeyRound /> {pending ? "Checking…" : "Unlock"}
        </Button>
        <Link href="/employer/account" className="text-sm text-primary hover:underline">
          Forgot your passcode?
        </Link>
      </div>
    </form>
  );
}

/** Create or change the signed-in member's passcode. */
export function PasscodeForm({ submitLabel, onDone }: { submitLabel: string; onDone?: () => void }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await setMyPasscode({ password, passcode: code, confirm });
          if (!res.ok) {
            setError(res.error);
            return;
          }
          setPassword("");
          setCode("");
          setConfirm("");
          setError(null);
          toast.success("Passcode saved");
          onDone?.();
          router.refresh();
        });
      }}
    >
      <Field label="Account password" htmlFor="pc-password" required>
        <Input id="pc-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </Field>
      <div className="flex flex-wrap gap-4">
        <Field label="New passcode" htmlFor="pc-new" required hint="4 digits">
          <PasscodeInput id="pc-new" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} />
        </Field>
        <Field label="Confirm passcode" htmlFor="pc-confirm" required>
          <PasscodeInput id="pc-confirm" value={confirm} onChange={(e) => setConfirm(e.target.value.replace(/\D/g, ""))} />
        </Field>
      </div>
      {error ? (
        <p role="alert" className="text-sm text-danger-fg">
          {error}
        </p>
      ) : null}
      <Button type="submit" disabled={pending || !password || code.length !== 4 || confirm.length !== 4}>
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}

export function LockNowButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      variant="secondary"
      size="sm"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await lockNow();
          router.refresh();
        })
      }
    >
      <Lock /> Lock now
    </Button>
  );
}
