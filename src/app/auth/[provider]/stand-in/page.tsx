import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FlaskConical } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/form-controls";
import { isOAuthProvider, PROVIDER_LABELS, standInAvailable } from "@/server/auth/oidc";
import { DEMO_IDS } from "@/server/demo/seed";
import { db } from "@/server/demo/store";

export const metadata: Metadata = { title: "Sign-in stand-in", robots: { index: false } };

/**
 * Development only: plays the part of Google or Apple until real keys are
 * added, so the whole sign-in and signup flow can be tried locally.
 */
export default async function StandInPage({ params, searchParams }: PageProps<"/auth/[provider]/stand-in">) {
  const { provider } = await params;
  if (!isOAuthProvider(provider) || !standInAvailable(provider)) notFound();
  const sp = await searchParams;
  const state = typeof sp.state === "string" ? sp.state : "";
  const label = PROVIDER_LABELS[provider];
  const users = db().users;
  const presets = [DEMO_IDS.maya, DEMO_IDS.sam].map((id) => users.find((u) => u.id === id)).filter((u) => !!u);
  const action = `/auth/${provider}/stand-in/finish`;

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <p className="mb-2 inline-flex w-fit items-center gap-1.5 rounded-full bg-warning-bg px-2.5 py-0.5 text-xs font-medium text-warning-fg">
            <FlaskConical className="size-3.5" aria-hidden /> Test stand-in · only on this computer
          </p>
          <CardTitle className="text-xl">Continue with {label}</CardTitle>
          <CardDescription>
            {label} keys aren&apos;t added yet, so this screen plays {label}&apos;s part. Enter what {label} would share. Nothing is sent to {label}, and this screen never appears
            on the live site.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-5">
          {presets.length > 0 ? (
            <form method="post" action={action} className="space-y-2">
              <input type="hidden" name="state" value={state} />
              <p className="text-[13px] font-medium">Try an existing demo account</p>
              {presets.map((u) => (
                <button
                  key={u.id}
                  type="submit"
                  name="preset"
                  value={u.id}
                  className="flex w-full items-center justify-between rounded-lg border border-border px-3 py-2 text-left text-sm hover:border-primary/50 hover:bg-primary-soft/40 focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="font-medium">{u.name}</span>
                  <span className="text-xs text-muted-foreground">{u.email}</span>
                </button>
              ))}
            </form>
          ) : null}

          <form method="post" action={action} className="space-y-4 border-t border-border pt-4">
            <input type="hidden" name="state" value={state} />
            <p className="text-[13px] font-medium">Or act as someone new</p>
            <Field label="Name" htmlFor="si-name" hint={`Leave blank to see what happens when ${label} doesn't share a name.`}>
              <Input id="si-name" name="name" autoComplete="off" maxLength={80} />
            </Field>
            <Field label="Email" htmlFor="si-email" hint="Leave blank to see the extra email question.">
              <Input id="si-email" name="email" type="email" autoComplete="off" maxLength={120} />
            </Field>
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" name="emailVerified" defaultChecked className="mt-0.5 size-4 accent-[var(--primary)]" />
              <span>{label} has confirmed this email</span>
            </label>
            <div className="flex flex-wrap gap-2">
              <Button type="submit">Continue</Button>
              <Button type="submit" name="cancel" value="1" variant="secondary">
                Cancel
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </main>
  );
}
