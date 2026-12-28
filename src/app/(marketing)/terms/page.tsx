import type { Metadata } from "next";
import Link from "next/link";
import { brand } from "@/config/brand";

export const metadata: Metadata = { title: "Terms of use" };

/** Terms of use for the website and the Matchbase app. */
export default function TermsPage() {
  return (
    <article className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
      <h1 className="text-3xl font-semibold tracking-tight text-navy">Terms of use</h1>
      <p className="mt-2 text-sm text-muted-foreground">Effective 28 December 2026</p>
      <div className="mt-6 space-y-5 text-[15px] leading-relaxed text-muted-foreground [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:text-foreground [&_li]:ml-5 [&_li]:list-disc">
        <p>
          These terms apply when you use {brand.name} on the website or in the {brand.name} app, whether you are looking for work, working for a business that uses {brand.name}, or running a
          business that hires and manages staff with it. By creating an account or using {brand.name} you agree to them. Our{" "}
          <Link href="/privacy" className="text-primary hover:underline">
            privacy policy
          </Link>{" "}
          explains how we handle personal information.
        </p>

        <h2>1. Your account</h2>
        <ul>
          <li>Give accurate details and keep your sign-in to yourself. You&apos;re responsible for what happens under your account.</li>
          <li>You must be at least 15. If you&apos;re under 18, a parent or guardian should know you&apos;re using {brand.name} to find or do work.</li>
          <li>Clock in and out only for yourself, and only when you&apos;re actually at work. Clocking in for someone else, or faking your location, is not allowed.</li>
          <li>You can delete your account at any time in the app or on the website. The privacy policy explains what employers keep after that.</li>
        </ul>

        <h2>2. No abusive or objectionable content</h2>
        <p>
          We have no tolerance for abusive content or behaviour. In messages, profiles, job ads and anything else you post, you must not include or send anything that is harassing, bullying,
          threatening, hateful, discriminatory, sexually explicit, violent, misleading, spam, or that breaks the law or someone else&apos;s rights.
        </p>
        <ul>
          <li>You can report a message (long-press it in the app) and block a person. Reports go to the business&apos;s managers and to {brand.name} support.</li>
          <li>We look at reports within 24 hours. We can remove content and suspend or close the account of anyone who breaks these rules, without notice.</li>
          <li>To report something urgent, email {brand.supportEmail}. If someone is in danger, call 000.</li>
        </ul>

        <h2>3. Businesses using {brand.name}</h2>
        <ul>
          <li>You make your own hiring, rostering and pay decisions, and you&apos;re responsible for following employment, award, anti-discrimination, work health and safety, tax and privacy laws.</li>
          <li>
            Pay estimates, award loadings and labour costs shown in {brand.name} are a guide. Check them against the Fair Work award and your payroll system before you pay anyone.
          </li>
          <li>Don&apos;t set job requirements that discriminate on protected characteristics. Language requirements must genuinely be needed for the job.</li>
          <li>Use applicants&apos; and employees&apos; information only for hiring and employing them, and keep records for as long as the law requires.</li>
          <li>Don&apos;t send bulk invitations or messages to people who haven&apos;t asked to hear from you.</li>
        </ul>

        <h2>4. People looking for work</h2>
        <ul>
          <li>Employers decide who they hire. {brand.name} doesn&apos;t guarantee interviews, jobs or shifts.</li>
          <li>Match results compare your details with what the employer asked for. They are not a judgement of you.</li>
        </ul>

        <h2>5. Paid plans</h2>
        <p>
          Some features for businesses, and {brand.name} Premium, are paid. Prices are shown before you buy, and payments are handled by Stripe on the website. You can cancel at any time; access
          continues to the end of the period you paid for. Nothing in these terms limits your rights under the Australian Consumer Law.
        </p>

        <h2>6. Your content</h2>
        <p>
          You keep ownership of what you upload or write. You let us store, show and process it so {brand.name} can work, for example showing your application to the employer you applied to.
        </p>

        <h2>7. The service</h2>
        <ul>
          <li>We work to keep {brand.name} available and secure, but it may sometimes be unavailable or change.</li>
          <li>Connections to other services, such as Xero, Square, Google or Apple, also follow those companies&apos; terms.</li>
          <li>
            To the extent the law allows, we aren&apos;t liable for indirect losses, or for decisions a business makes using {brand.name}. Your rights under the Australian Consumer Law are not
            affected.
          </li>
        </ul>

        <h2>8. Changes and contact</h2>
        <p>
          If we change these terms we&apos;ll update the date above and, for important changes, tell you in the app or by email. These terms are governed by the laws of Victoria, Australia.
          Questions: {brand.supportEmail}, or see{" "}
          <Link href="/support" className="text-primary hover:underline">
            Help and support
          </Link>
          .
        </p>
      </div>
    </article>
  );
}
