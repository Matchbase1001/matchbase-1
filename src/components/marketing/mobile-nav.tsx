"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/overlay";

const NAV = [
  { href: "/features", label: "Features" },
  { href: "/solutions", label: "Solutions" },
  { href: "/for-employers", label: "For employers" },
  { href: "/for-candidates", label: "For candidates" },
  { href: "/pricing", label: "Pricing" },
  { href: "/login", label: "Log in" },
];

export function MobileNav() {
  const [open, setOpen] = useState(false);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu">
          <Menu />
        </Button>
      </SheetTrigger>
      <SheetContent title="Menu" className="max-w-xs">
        <nav aria-label="Mobile" className="flex flex-col p-3">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className="rounded-md px-3 py-2.5 text-[15px] font-medium hover:bg-neutral-bg">
              {n.label}
            </Link>
          ))}
          <Button asChild className="mt-3">
            <Link href="/signup" onClick={() => setOpen(false)}>
              Start hiring smarter
            </Link>
          </Button>
        </nav>
      </SheetContent>
    </Sheet>
  );
}
