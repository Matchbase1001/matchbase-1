"use client";

import Link from "next/link";
import { useState } from "react";
import { Menu, X } from "lucide-react";
import { Button } from "@/components/ui/button";

export interface NavLink {
  href: string;
  label: string;
}

/** Same links as the website header. A plain button, not a dialog, so the tap registers on iPhone. */
export function MobileNav({ links, cta }: { links: NavLink[]; cta: NavLink }) {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 lg:hidden"
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X /> : <Menu />}
      </Button>
      {open ? (
        <nav aria-label="Mobile" className="fixed inset-x-0 top-16 z-40 border-b border-border bg-background px-4 py-3 shadow-md lg:hidden">
          <div className="mx-auto flex max-w-7xl flex-col">
            {links.map((item) => (
              <Link key={item.href} href={item.href} onClick={close} className="rounded-md px-3 py-3 text-[15px] font-medium hover:bg-neutral-bg">
                {item.label}
              </Link>
            ))}
            <Button asChild className="mt-2">
              <Link href={cta.href} onClick={close}>
                {cta.label}
              </Link>
            </Button>
          </div>
        </nav>
      ) : null}
    </>
  );
}
