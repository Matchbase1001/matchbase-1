"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Menu, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export interface NavLink {
  href: string;
  label: string;
}

/** Same links as the website header. A disclosure, not a dialog. */
export function MobileNav({ links, cta }: { links: NavLink[]; cta: NavLink }) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const pathname = usePathname();
  const close = () => setOpen(false);

  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        className={cn(buttonVariants({ variant: "ghost", size: "icon" }), "size-11 lg:hidden")}
        aria-expanded={open}
        aria-controls="public-mobile-menu"
        aria-label={open ? "Close menu" : "Open menu"}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? <X /> : <Menu />}
      </button>
      {open ? (
        <nav id="public-mobile-menu" aria-label="Mobile" className="fixed inset-x-0 top-16 z-40 max-h-[calc(100dvh-4rem)] overflow-y-auto border-b border-border bg-background px-4 py-3 shadow-md lg:hidden">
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
