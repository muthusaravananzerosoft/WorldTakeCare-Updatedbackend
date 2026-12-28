import { env } from '../../config/env.config.js';

/**
 * Branded HTML email layout — shared by every outbound mail (activation,
 * password reset, contact, admin bulk mail).
 *
 * Built for real inboxes: table layout, inline styles only, solid brand
 * colors (no gradients/images-of-text), a single clear CTA button, and a
 * small footer. Verified pattern for Gmail / Outlook / Apple Mail.
 */

export interface EmailLayoutOptions {
  /** Bold heading inside the card, e.g. "Activate your account". */
  title: string;
  /** Card body HTML. Author-supplied or already sanitized/escaped — never raw user HTML. */
  bodyHtml: string;
  /** Optional primary call-to-action button. */
  cta?: { label: string; url: string };
  /** Small grey note under the CTA (e.g. "This link expires in 24 hours."). */
  hint?: string;
  /** Hidden inbox-preview snippet (preheader). Defaults to the title. */
  preheader?: string;
  /** Footer "why you received this" line. */
  reason?: string;
}

const BRAND_ORANGE = '#f26a21';
const BRAND_NAVY = '#0b577a';
const INK = '#1f2937';
const MUTED = '#64748b';
const BORDER = '#e5e9f0';
const PAGE_BG = '#eef0f6';

/** Escape a plain-text value for safe interpolation into the HTML body. */
export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Standard body paragraph. */
export function para(text: string): string {
  return `<p style="margin:0 0 14px;font-size:15px;line-height:1.65;color:${INK}">${text}</p>`;
}

export function emailLayout(opts: EmailLayoutOptions): string {
  const { title, bodyHtml, cta, hint, reason } = opts;
  const preheader = opts.preheader ?? title;
  const logoUrl = `${env.WEB_APP_URL}/images/logo-mark.png`;
  const year = new Date().getFullYear();

  const ctaBlock = cta
    ? `<tr><td align="center" style="padding:8px 0 4px">
        <a href="${cta.url}" target="_blank"
           style="display:inline-block;padding:14px 36px;border-radius:999px;background-color:${BRAND_ORANGE};
                  color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;letter-spacing:0.2px">
          ${cta.label}
        </a>
      </td></tr>`
    : '';

  const hintBlock = hint
    ? `<tr><td style="padding-top:14px"><p style="margin:0;font-size:12.5px;line-height:1.6;color:${MUTED}">${hint}</p></td></tr>`
    : '';

  const reasonLine = reason ? `${reason}<br>` : '';

  return `<!DOCTYPE html>
<html lang="en" xmlns="http://www.w3.org/1999/xhtml">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="X-UA-Compatible" content="IE=edge">
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:${PAGE_BG};font-family:Arial,Helvetica,sans-serif;-webkit-text-size-adjust:100%">
<span style="display:none!important;visibility:hidden;opacity:0;color:transparent;height:0;width:0;overflow:hidden;max-height:0">
  ${escapeHtml(preheader)}&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;&zwnj;&nbsp;
</span>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:${PAGE_BG}">
<tr><td align="center" style="padding:32px 16px">
  <table role="presentation" width="600" cellpadding="0" cellspacing="0"
         style="width:600px;max-width:100%;background-color:#ffffff;border:1px solid ${BORDER};border-radius:16px;overflow:hidden">

    <!-- header -->
    <tr><td style="padding:28px 32px 20px;border-bottom:3px solid ${BRAND_ORANGE}">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="padding-right:10px;vertical-align:middle">
          <img src="${logoUrl}" alt="WorldTaker" width="40" height="30"
               style="display:block;border:0;outline:none">
        </td>
        <td style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif">
          <span style="font-size:20px;font-weight:800;color:${BRAND_NAVY};letter-spacing:-0.2px">world</span><span style="font-size:20px;font-weight:800;color:${BRAND_ORANGE};letter-spacing:-0.2px">taker</span><br>
          <span style="font-size:9px;font-weight:700;letter-spacing:2px;color:${MUTED};text-transform:uppercase">Travel. Connect. Explore.</span>
        </td>
      </tr></table>
    </td></tr>

    <!-- body -->
    <tr><td style="padding:28px 32px 8px">
      <h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;font-weight:800;color:${BRAND_NAVY}">${escapeHtml(title)}</h1>
      ${bodyHtml}
    </td></tr>

    <tr><td style="padding:0 32px 24px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
        ${ctaBlock}
        ${hintBlock}
      </table>
    </td></tr>

    <!-- footer -->
    <tr><td style="padding:18px 32px;background-color:#f8f9fc;border-top:1px solid ${BORDER}">
      <p style="margin:0;font-size:11.5px;line-height:1.6;color:${MUTED};text-align:center">
        ${reasonLine}
        &copy; ${year} WorldTaker &middot; <a href="${env.WEB_APP_URL}" style="color:${BRAND_NAVY};text-decoration:none">${env.WEB_APP_URL.replace(/^https?:\/\//, '')}</a>
      </p>
    </td></tr>

  </table>
  <p style="margin:14px 0 0;font-size:11px;color:${MUTED};text-align:center">
    This is an automated message from WorldTaker. Please do not reply to this email.
  </p>
</td></tr>
</table>
</body>
</html>`;
}
