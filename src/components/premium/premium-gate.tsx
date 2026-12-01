import Link from "next/link";
import { Lock } from "lucide-react";
import { Button } from "@/components/ui/button";

export function PremiumGate({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-xl border border-primary/20 bg-primary-soft/40 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold">
        <Lock className="size-3.5 text-primary" aria-hidden />
        {title}
        <span className="rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-primary">Premium</span>
      </p>
      <p className="mt-1 text-sm text-muted-foreground">{body}</p>
      <Button asChild size="sm" className="mt-3">
        <Link href="/candidate/premium">Explore Matchbase Premium</Link>
      </Button>
    </div>
  );
}
