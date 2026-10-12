"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { Mail, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";

const ContactContext = createContext<{
  open: boolean;
  toggle: () => void;
  email: string;
  phone?: string;
} | null>(null);

function useContact() {
  const ctx = useContext(ContactContext);
  if (!ctx) throw new Error("Contact info controls must sit inside ContactInfo");
  return ctx;
}

export function ContactInfo({ email, phone, children }: { email: string; phone?: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return <ContactContext.Provider value={{ open, toggle: () => setOpen((v) => !v), email, phone }}>{children}</ContactContext.Provider>;
}

export function ContactInfoButton() {
  const { open, toggle } = useContact();
  return (
    <Button type="button" variant="secondary" aria-expanded={open} aria-controls="contact" onClick={toggle}>
      <Phone /> Contact Info
    </Button>
  );
}

export function ContactInfoDetails() {
  const { open, email, phone } = useContact();
  if (!open) return null;
  return (
    <section id="contact" className="mt-6 scroll-mt-24">
      <h3 className="text-sm font-semibold">Contact Info</h3>
      <ul className="mt-2 space-y-2 text-sm">
        <li>
          <a href={`mailto:${email}`} className="inline-flex items-center gap-2 text-primary hover:underline">
            <Mail className="size-4" aria-hidden />
            {email}
          </a>
        </li>
        <li>
          {phone ? (
            <a href={`tel:${phone.replace(/\s/g, "")}`} className="inline-flex items-center gap-2 text-primary hover:underline">
              <Phone className="size-4" aria-hidden />
              {phone}
            </a>
          ) : (
            <span className="inline-flex items-center gap-2 text-muted-foreground">
              <Phone className="size-4" aria-hidden />
              No phone number yet
            </span>
          )}
        </li>
      </ul>
    </section>
  );
}
