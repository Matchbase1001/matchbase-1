import "server-only";
import { brand } from "@/config/brand";
import { env } from "@/config/env";
import { SIGNUP_FROM_ADDRESS, signupVerificationEmailReady } from "@/server/services/signup-email";

const USER_ERROR = "We couldn't send the reset email. Please try again in a moment.";

export function passwordResetEmailReady(): { ok: true } | { ok: false; error: string } {
  return signupVerificationEmailReady();
}

/** Reset mail always shows Matchbase as the sender name. */
export function passwordResetEmailFrom(): string {
  const configured = env.EMAIL_FROM?.trim() || SIGNUP_FROM_ADDRESS;
  const address = configured.includes("<") ? (configured.match(/<([^>]+)>/)?.[1] ?? SIGNUP_FROM_ADDRESS) : configured;
  return `${brand.name} <${address}>`;
}

function passwordResetText(href: string): string {
  return [
    `Reset your ${brand.name} password`,
    "",
    "Open this link to choose a new password:",
    href,
    "",
    "This link works once and lasts 30 minutes.",
    "If you didn't ask to reset your password, you can ignore this email.",
  ].join("\n");
}

function passwordResetHtml(href: string): string {
  return `<!doctype html>
<html>
  <body style="margin:0;padding:0;background:#f4f6f8;font-family:Arial,Helvetica,sans-serif;color:#102033;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6f8;padding:32px 16px;">
      <tr>
        <td align="center">
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;background:#ffffff;border:1px solid #e6ebf0;border-radius:16px;padding:32px 28px;">
            <tr>
              <td>
                <p style="margin:0 0 24px;font-size:22px;font-weight:700;letter-spacing:-0.03em;">
                  <span style="color:#102033;">match</span><span style="color:#0B57DE;">base</span>
                </p>
                <h1 style="margin:0 0 12px;font-size:20px;line-height:1.3;">Reset your Matchbase password</h1>
                <p style="margin:0 0 24px;font-size:15px;line-height:1.5;color:#3d4b5c;">Open the button below to choose a new password. This link works once and lasts 30 minutes.</p>
                <p style="margin:0 0 24px;">
                  <a href="${href}" style="display:inline-block;background:#0B57DE;color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:12px 18px;border-radius:8px;">Create a new password</a>
                </p>
                <p style="margin:0;font-size:13px;line-height:1.5;color:#3d4b5c;">If the button does not work, copy and paste this link into your browser:<br />${href}</p>
              </td>
            </tr>
          </table>
          <p style="max-width:480px;margin:16px 0 0;font-size:12px;line-height:1.5;color:#6b7785;">If you didn't ask to reset your Matchbase password, you can ignore this email.</p>
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

/** Sends the Matchbase reset email. The link is not logged. */
export async function sendPasswordResetEmail(to: string, href: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const ready = passwordResetEmailReady();
  if (!ready.ok) return { ok: false, error: USER_ERROR };
  if (process.env.NODE_ENV === "test") return { ok: true };

  const from = passwordResetEmailFrom();
  const subject = "Reset your Matchbase password";
  const html = passwordResetHtml(href);
  const text = passwordResetText(href);

  try {
    if (env.EMAIL_PROVIDER === "resend") {
      const response = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.EMAIL_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ from, to: [to], subject, html, text }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        const detail = (await response.text()).replaceAll(href, "[reset-link]").slice(0, 300);
        console.error(`Password reset email was rejected (${response.status}). ${detail}`);
        return { ok: false, error: USER_ERROR };
      }
      return { ok: true };
    }

    if (env.EMAIL_PROVIDER === "postmark") {
      const response = await fetch("https://api.postmarkapp.com/email", {
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "X-Postmark-Server-Token": env.EMAIL_API_KEY ?? "",
        },
        body: JSON.stringify({
          From: from,
          To: to,
          Subject: subject,
          HtmlBody: html,
          TextBody: text,
          MessageStream: "outbound",
        }),
        signal: AbortSignal.timeout(12_000),
      });
      if (!response.ok) {
        const detail = (await response.text()).replaceAll(href, "[reset-link]").slice(0, 300);
        console.error(`Password reset email was rejected (${response.status}). ${detail}`);
        return { ok: false, error: USER_ERROR };
      }
      return { ok: true };
    }
  } catch {
    return { ok: false, error: USER_ERROR };
  }

  return { ok: false, error: USER_ERROR };
}
