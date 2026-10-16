"use client";

import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Mail, MapPin, Pencil, Phone } from "lucide-react";
import { toast } from "sonner";
import { updateProfileContact } from "@/server/actions/candidate";
import { AUSTRALIAN_REGIONS, postcodeFromLabel } from "@/lib/jobs/details";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";

const ContactContext = createContext<{
  open: boolean;
  toggle: () => void;
  email: string;
  phone?: string;
  locationLabel?: string;
  locationCity?: string;
  editable?: boolean;
} | null>(null);

function useContact() {
  const ctx = useContext(ContactContext);
  if (!ctx) throw new Error("Contact info controls must sit inside ContactInfo");
  return ctx;
}

export function ContactInfo({
  email,
  phone,
  locationLabel,
  locationCity,
  editable,
  children,
}: {
  email: string;
  phone?: string;
  locationLabel?: string;
  locationCity?: string;
  editable?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <ContactContext.Provider value={{ open, toggle: () => setOpen((v) => !v), email, phone, locationLabel, locationCity, editable }}>
      {children}
    </ContactContext.Provider>
  );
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
  const { open, email, phone, locationLabel, locationCity, editable } = useContact();
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [pending, start] = useTransition();
  const preset = Math.max(
    0,
    AUSTRALIAN_REGIONS.findIndex((p) => p.city === locationCity),
  );
  const [draftPhone, setDraftPhone] = useState(phone ?? "");
  const [draftPostcode, setDraftPostcode] = useState(locationLabel ? postcodeFromLabel(locationLabel) : "");
  const [draftPreset, setDraftPreset] = useState(preset);

  if (!open) return null;

  const startEdit = () => {
    setDraftPhone(phone ?? "");
    setDraftPostcode(locationLabel ? postcodeFromLabel(locationLabel) : "");
    setDraftPreset(Math.max(0, AUSTRALIAN_REGIONS.findIndex((p) => p.city === locationCity)));
    setEditing(true);
  };

  const save = () =>
    start(async () => {
      const res = await updateProfileContact({ phone: draftPhone, postcode: draftPostcode, locationPreset: draftPreset });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success("Contact details saved");
      setEditing(false);
      router.refresh();
    });

  return (
    <section id="contact" className="mt-6 scroll-mt-24">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">Contact Info</h3>
        {editable && !editing ? (
          <Button type="button" variant="ghost" size="sm" onClick={startEdit}>
            <Pencil /> Edit
          </Button>
        ) : null}
      </div>

      {editing ? (
        <form
          className="mt-3 grid gap-3 sm:grid-cols-2"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field label="Email" htmlFor="contact-email" hint="Managed on your account.">
            <Input id="contact-email" value={email} disabled />
          </Field>
          <Field label="Phone" htmlFor="contact-phone">
            <Input id="contact-phone" type="tel" autoComplete="tel" maxLength={40} value={draftPhone} onChange={(e) => setDraftPhone(e.target.value)} placeholder="e.g. 04xx xxx xxx" />
          </Field>
          <Field label="City" htmlFor="contact-city" hint="Australia only.">
            <Select id="contact-city" value={String(draftPreset)} onChange={(e) => setDraftPreset(Number(e.target.value))}>
              {AUSTRALIAN_REGIONS.map((p, i) => (
                <option key={p.label} value={i}>
                  {p.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Postcode" htmlFor="contact-postcode" required>
            <Input
              id="contact-postcode"
              inputMode="numeric"
              autoComplete="postal-code"
              maxLength={4}
              pattern="[0-9]{4}"
              placeholder="e.g. 2000"
              value={draftPostcode}
              onChange={(e) => setDraftPostcode(e.target.value.replace(/\D/g, "").slice(0, 4))}
              className="max-w-32"
            />
          </Field>
          <div className="flex gap-2 sm:col-span-2">
            <Button type="submit" size="sm" disabled={pending}>
              {pending ? "Saving…" : "Save"}
            </Button>
            <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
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
          {locationLabel ? (
            <li className="inline-flex items-center gap-2 text-muted-foreground">
              <MapPin className="size-4" aria-hidden />
              {locationLabel}
              {locationCity && !locationLabel.includes(locationCity) ? `, ${locationCity}` : ""}
            </li>
          ) : null}
        </ul>
      )}
    </section>
  );
}
