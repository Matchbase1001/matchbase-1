import "server-only";
import { brand } from "@/config/brand";

export const MATCHBASE_EMAIL_LOGO_PATH = "/matchbase-logo.png";

/** Inbox clients need an absolute image URL that stays reachable after send. */
export function matchbaseEmailOrigin(): string {
  try {
    const url = new URL(brand.siteUrl);
    if (url.hostname === "matchbase.com.au" || url.hostname === "www.matchbase.com.au") {
      return "https://www.matchbase.com.au";
    }
    return url.origin;
  } catch {
    return "https://www.matchbase.com.au";
  }
}

export function matchbaseEmailLogoUrl(): string {
  return `${matchbaseEmailOrigin()}${MATCHBASE_EMAIL_LOGO_PATH}`;
}

/** Logo mark plus wordmark. Alt text keeps the name visible when images are blocked. */
export function matchbaseEmailHeaderHtml(): string {
  const logo = matchbaseEmailLogoUrl();
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
                  <tr>
                    <td style="padding:0 10px 0 0;vertical-align:middle;">
                      <img src="${logo}" width="56" height="56" alt="${brand.name}" style="display:block;width:56px;height:56px;border:0;outline:none;text-decoration:none;border-radius:50%;" />
                    </td>
                    <td style="vertical-align:middle;font-size:22px;font-weight:700;letter-spacing:-0.03em;line-height:1;">
                      <span style="color:#102033;">${brand.wordmark.lead}</span><span style="color:#0B57DE;">${brand.wordmark.accent}</span>
                    </td>
                  </tr>
                </table>`;
}
