"use client";

import { createContext, useContext, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Mail, MapPin, Pencil, Phone, Users, type LucideIcon } from "lucide-react";
import { toast } from "sonner";
import { updateProfileContact } from "@/server/actions/candidate";
import { AUSTRALIAN_REGIONS, postcodeFromLabel } from "@/lib/jobs/details";
import { formatDate } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";

const ContactContext = createContext<{
  open: boolean;
  setOpen: (open: boolean) => void;
  email: string;
  phone?: string;
  locationLabel?: string;
  locationCity?: string;
  memberSince?: string;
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
  memberSince,
  editable,
  children,
}: {
  email: string;
  phone?: string;
  locationLabel?: string;
  locationCity?: string;
  memberSince?: string;
  editable?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <ContactContext.Provider value={{ open, setOpen, email, phone, locationLabel, locationCity, memberSince, editable }}>
      {children}
    </ContactContext.Provider>
  );
}

export function ContactInfoButton() {
  const { open, setOpen } = useContact();
  return (
    <Button type="button" variant="secondary" aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      <Phone /> Contact Info
    </Button>
  );
}

function ContactRow({ icon: Icon, label, children }: { icon: LucideIcon; label: string; children: ReactNode }) {
  return (
    <li className="flex items-start gap-3">
      <Icon className="mt-0.5 size-5 shrink-0 text-foreground" aria-hidden />
      <div className="min-w-0">
        <p className="text-sm font-semibold text-foreground">{label}</p>
        <div className="mt-0.5 text-sm break-words">{children}</div>
      </div>
    </li>
  );
}

const linkClass = "text-primary hover:underline";

export function ContactInfoDetails() {
  const { open, setOpen, email, phone, locationLabel, locationCity, memberSince, editable } = useContact();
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
  const location = [locationLabel, locationCity && locationLabel && !locationLabel.includes(locationCity) ? locationCity : ""].filter(Boolean).join(", ");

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
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setEditing(false);
      }}
    >
      <DialogContent title="Contact info" className="max-w-md">
        {editing ? (
          <form
            className="grid gap-3 sm:grid-cols-2"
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
          <>
            <ul className="space-y-5">
              <ContactRow icon={Mail} label="Email">
                <a href={`mailto:${email}`} className={linkClass}>
                  {email}
                </a>
              </ContactRow>
              <ContactRow icon={Phone} label="Phone">
                {phone ? (
                  <a href={`tel:${phone.replace(/\s/g, "")}`} className={linkClass}>
                    {phone}
                  </a>
                ) : (
                  <span className="text-muted-foreground">No phone number yet</span>
                )}
              </ContactRow>
              {location ? (
                <ContactRow icon={MapPin} label="Location">
                  <span className="text-muted-foreground">{location}</span>
                </ContactRow>
              ) : null}
              {memberSince ? (
                <ContactRow icon={Users} label="Member since">
                  <span className="text-muted-foreground">{formatDate(memberSince, { day: "numeric", month: "long", year: "numeric" })}</span>
                </ContactRow>
              ) : null}
            </ul>
            {editable ? (
              <div className="mt-5 border-t border-border pt-4">
                <Button type="button" variant="ghost" size="sm" onClick={startEdit}>
                  <Pencil /> Edit
                </Button>
              </div>
            ) : null}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
