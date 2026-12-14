import { ENV } from "./env";
import { BANK_DETAILS } from "./bank";
import * as db from "../db";
import { captureSystemError } from "./monitoring";

export type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text?: string;
  // Base64-encoded file content — used for the scheduled database backup
  // email today, but generic enough for anything else that needs to attach
  // a file (a report export, say) later.
  attachments?: { filename: string; content: string }[];
};

export function escapeHtml(value: unknown) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function safeHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? escapeHtml(url.toString()) : "#";
  } catch {
    return "#";
  }
}

function htmlToText(html: string) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sends an email via Resend's REST API. Missing configuration is treated as
 * a real delivery failure so quote/invoice workflows cannot claim an email
 * was sent when it was not. Callers that intentionally degrade gracefully
 * (for example password reset enumeration protection) catch this error.
 */
export async function sendEmail({ to, subject, html, text, attachments }: SendEmailInput) {
  // The real, admin-configured company name (Administration → Settings) —
  // substituted here, once, rather than threading it through every single
  // template function. Falls back to "Boatology" if never set.
  let companyName = "Boatology";
  try {
    const settings = await db.getSettings();
    const setting = settings.find((s) => s.key === "company_name");
    if (setting?.value) companyName = setting.value;
  } catch (error) {
    console.error("Failed to read company_name setting, using default:", error);
  }
  const finalHtml = html.split("{{COMPANY_NAME}}").join(escapeHtml(companyName));
  // Keep admin-configured/company-supplied values out of email headers. Resend
  // also validates headers, but stripping CR/LF here prevents header injection
  // and gives every subject a predictable maximum size.
  const finalSubject = subject
    .split("{{COMPANY_NAME}}")
    .join(companyName)
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 200);

  const recipientDomain = to.includes("@") ? to.split("@").pop() : "unknown";
  if (!ENV.resendApiKey) {
    const error = new Error("Email sending is not set up yet. Ask your administrator to complete the email setup before sending customer emails.");
    captureSystemError(error, { source: "email", severity: "warning", route: "resend.send", context: { recipientDomain, subject: finalSubject } });
    throw error;
  }

  const payload = JSON.stringify({
    from: ENV.emailFrom,
    to: [to],
    subject: finalSubject,
    html: finalHtml,
    text: text || htmlToText(finalHtml),
    ...(attachments && attachments.length > 0 ? { attachments } : {}),
  });

  // A brief Resend outage or a dropped connection shouldn't fail a
  // customer-facing send outright — retry twice (three attempts total)
  // with a short backoff before giving up. Only for transient failures: a
  // network-level throw, or a 429/5xx from Resend itself. A 4xx like a bad
  // recipient address will never succeed on retry, so those fail fast.
  const maxAttempts = 3;
  let res: Response | undefined;
  let lastNetworkError: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${ENV.resendApiKey}`,
          "Content-Type": "application/json",
        },
        body: payload,
      });
      lastNetworkError = undefined;
    } catch (error) {
      lastNetworkError = error;
      res = undefined;
    }

    const shouldRetry = attempt < maxAttempts && (lastNetworkError !== undefined || (res && (res.status === 429 || res.status >= 500)));
    if (!shouldRetry) break;
    await new Promise((resolve) => setTimeout(resolve, attempt * 750));
  }

  if (lastNetworkError !== undefined || !res) {
    captureSystemError(lastNetworkError, { source: "email", route: "resend.send", context: { recipientDomain, subject: finalSubject } });
    throw lastNetworkError instanceof Error ? lastNetworkError : new Error("Could not reach the email provider.");
  }

  if (!res.ok) {
    const body = await res.text();
    console.error(`[Email] Resend API error (${res.status}):`, body);

    let providerMessage = "";
    try {
      const parsed = JSON.parse(body) as { message?: string; name?: string };
      providerMessage = parsed.message || parsed.name || "";
    } catch {
      providerMessage = body.trim();
    }

    let userMessage = `Email provider rejected the message (${res.status}).`;
    if (res.status === 401) {
      userMessage = "The email service did not accept the current credentials. Ask your administrator to update the email settings.";
    } else if (res.status === 403) {
      userMessage = ENV.emailFrom.includes("onboarding@resend.dev")
        ? "The email service blocked this message because the sender address is not yet verified. Ask your administrator to verify the business domain in the email service."
        : "The email service blocked this sender. Ask your administrator to confirm the business email domain is verified.";
    } else if (res.status === 422) {
      userMessage = "The email could not be sent. Check the customer email address is correct, then try again.";
    } else if (res.status === 429) {
      userMessage = "Email delivery is temporarily limited. Wait a minute, then send the email again.";
    } else if (res.status >= 500) {
      userMessage = "The email service is temporarily unavailable. Wait a few minutes, then retry from the quote or invoice page.";
    }
    const error = new Error(userMessage);
    captureSystemError(error, {
      source: "email",
      route: "resend.send",
      context: { recipientDomain, subject: finalSubject, status: res.status, providerMessage: providerMessage.slice(0, 300) },
    });
    throw error;
  }

  return (await res.json()) as { id: string };
}

// Boatology's own logo, hosted on the company's live marketing site — a
// white mark, meant for the navy header bar below. Email clients need a
// hosted image URL (inline SVG/data URIs render inconsistently across
// Gmail/Outlook), so this hotlinks the real asset rather than embedding one.
const LOGO_URL = "https://boatology.com.au/wp-content/uploads/2026/02/boatology-white-logo.png";

function wrapLayout(title: string, bodyHtml: string) {
  return `
    <div style="font-family: -apple-system, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; color: #2F3B45;">
      <div style="background:#0c1e38; padding: 20px 24px; border-radius: 8px 8px 0 0; text-align:center;">
        <img src="${LOGO_URL}" alt="{{COMPANY_NAME}}" height="32" style="height:32px; width:auto; display:inline-block;" />
      </div>
      <div style="border:1px solid #D9E1E8; border-top:none; border-radius: 0 0 8px 8px; padding: 24px;">
        <h2 style="color:#0c1e38; margin-top:0;">${title}</h2>
        ${bodyHtml}
      </div>
      <p style="color:#5B6B78; font-size:12px; margin-top:16px;">
        {{COMPANY_NAME}} Management System — this is an automated message.
      </p>
    </div>
  `;
}

export const emailTemplates = {
  // customerName/quoteNumber/jobNumber/invoiceNumber params below are kept
  // even where no longer rendered, so every call site (routers.ts) doesn't
  // need to change argument order — internal reference numbers are
  // deliberately never shown to customers (staff-facing surfaces like the
  // Morning Briefing still show them; this is customer email content only).
  quoteSent: (customerName: string, _quoteNumber: string, totalAmount: number, expiryDate: string | null | undefined, reviewUrl: string) =>
    wrapLayout(
      "New quote ready for your review",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>Your quote is ready — total <strong>$${totalAmount.toFixed(2)} AUD</strong>.</p>
       ${expiryDate ? `<p>This quote is valid until <strong>${escapeHtml(expiryDate)}</strong>.</p>` : ""}
       <p>Open the quote below to review the work, line items, and total before accepting or declining it.</p>
       <p style="margin-top:20px;">
         <a href="${safeHttpUrl(reviewUrl)}" style="background:#0c1e38;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">Review Your Quote</a>
       </p>
       <p style="margin-top:16px;font-size:12px;color:#5B6B78;">If the button doesn't work, copy this link: ${safeHttpUrl(reviewUrl)}</p>`
    ),
  quoteAccepted: (_quoteNumber: string) =>
    wrapLayout(
      "Quote accepted",
      `<p>Your quote has been accepted. We will contact you with the next steps shortly.</p>`
    ),
  quoteRejected: (_quoteNumber: string, reason?: string | null) =>
    wrapLayout(
      "Quote declined",
      `<p>Your quote was declined.${reason ? ` Reason recorded: &quot;${escapeHtml(reason)}&quot;` : ""}</p>`
    ),
  jobScheduled: (_jobNumber: string, scheduledDate: string) =>
    wrapLayout(
      "Job scheduled",
      `<p>Your job has been scheduled for <strong>${escapeHtml(scheduledDate)}</strong>.</p>`
    ),
  jobCreated: (customerName: string, _jobNumber: string, dueDate?: string | null) =>
    wrapLayout(
      "Your job has been created",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>We've created a job for your vessel.</p>
       ${dueDate ? `<p>Estimated completion date: <strong>${escapeHtml(dueDate)}</strong>.</p>` : ""}
       <p>We'll keep you updated with progress photos as the work is completed — you can check in any time through your customer portal.</p>`
    ),
  jobCompleted: (_jobNumber: string) =>
    wrapLayout(
      "Job completed",
      `<p>Your job has been marked complete. Your invoice will follow shortly.</p>`
    ),
  jobDelayed: (customerName: string, _jobNumber: string, note?: string | null) =>
    wrapLayout(
      "An update on your job",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>We wanted to let you know your job is taking a little longer than originally estimated.</p>
       ${note ? `<p>${escapeHtml(note)}</p>` : ""}
       <p>We're on it and will keep you posted — thanks for your patience.</p>`
    ),
  additionalWorkRequested: (customerName: string, _jobNumber: string, notes: string, portalUrl: string) =>
    wrapLayout(
      "Extra work needs your approval",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>While working on your vessel, our technician found some
       additional work that needs your approval before it can go ahead:</p>
       <p style="margin:16px 0;padding:16px;background:#F5F7FA;border-radius:8px;">${escapeHtml(notes).replace(/\n/g, "<br>")}</p>
       <p>Work on this job is paused until you approve or decline this — please review it in your
       customer portal as soon as you can so we can keep things moving.</p>
       <p style="margin-top:20px;">
         <a href="${safeHttpUrl(portalUrl)}" style="background:#0c1e38;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">Review and respond</a>
       </p>`
    ),
  customerMessageReply: (customerName: string, originalMessage: string, reply: string) =>
    wrapLayout(
      "Reply to your message",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>${escapeHtml(reply).replace(/\n/g, "<br>")}</p>
       <p style="margin-top:24px;padding:12px 16px;border-left:3px solid #d0d5dd;color:#5B6B78;font-size:13px;">
         <strong>Your message:</strong><br>${escapeHtml(originalMessage).replace(/\n/g, "<br>")}
       </p>`
    ),
  staffInvite: (roleLabel: string, acceptUrl: string) =>
    wrapLayout(
      "You've been invited to {{COMPANY_NAME}}",
      `<p>You've been invited to join {{COMPANY_NAME}} as <strong>${escapeHtml(roleLabel)}</strong>.</p>
       <p>Click the button below to set your name and password and activate your account. This link expires in 7 days.</p>
       <p style="margin-top:20px;">
         <a href="${safeHttpUrl(acceptUrl)}" style="background:#0c1e38;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">Accept invite</a>
       </p>
       <p style="margin-top:20px;font-size:12px;color:#5B6B78;">If the button doesn't work, copy this link: ${safeHttpUrl(acceptUrl)}</p>`
    ),
  customerPortalInvite: (customerName: string, acceptUrl: string) =>
    wrapLayout(
      "Your {{COMPANY_NAME}} customer portal",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>You've been invited to the {{COMPANY_NAME}} customer portal, where you can view and approve quotes, follow the progress of work on your vessel, and view and pay invoices.</p>
       <p>Click the button below to choose a password and open your portal. This link expires in 7 days and can be used once.</p>
       <p style="margin-top:20px;">
         <a href="${safeHttpUrl(acceptUrl)}" style="background:#0c1e38;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">Set up portal access</a>
       </p>
       <p style="margin-top:20px;font-size:12px;color:#5B6B78;">If you weren't expecting this, you can ignore this email — no account is created unless you use the link.</p>
       <p style="margin-top:8px;font-size:12px;color:#5B6B78;">If the button doesn't work, copy this link: ${safeHttpUrl(acceptUrl)}</p>`
    ),
  passwordReset: (name: string, resetUrl: string) =>
    wrapLayout(
      "Reset your password",
      `<p>Hi ${escapeHtml(name)},</p>
       <p>We received a request to reset your {{COMPANY_NAME}} password. Click the button below to choose a new one. This link expires in 1 hour.</p>
       <p style="margin-top:20px;">
         <a href="${safeHttpUrl(resetUrl)}" style="background:#0c1e38;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">Reset Password</a>
       </p>
       <p style="margin-top:20px;font-size:12px;color:#5B6B78;">If you didn't request this, you can safely ignore this email — your password won't change unless you click the link above and set a new one.</p>
       <p style="margin-top:8px;font-size:12px;color:#5B6B78;">If the button doesn't work, copy this link: ${safeHttpUrl(resetUrl)}</p>`
    ),
  depositInvoiceSent: (
    customerName: string,
    _invoiceNumber: string,
    depositAmount: number,
    quoteTotal: number,
    depositPercentage: number,
    payUrl: string
  ) =>
    wrapLayout(
      `${depositPercentage}% deposit required to begin work`,
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>Thanks for accepting your quote - A <strong>${depositPercentage}% deposit</strong> is required prior to the commencement of work.</p>
       <div style="margin:16px 0;padding:16px;background:#F5F7FA;border-radius:8px;">
         <div style="display:flex;justify-content:space-between;font-size:14px;"><span>Quote total</span><strong>$${quoteTotal.toFixed(2)}</strong></div>
         <div style="display:flex;justify-content:space-between;font-size:14px;margin-top:6px;"><span>Deposit due now (${depositPercentage}%)</span><strong>$${depositAmount.toFixed(2)}</strong></div>
       </div>
       <p>Once the deposit is received, we will schedule your job and get started. The final invoice will be adjusted to reflect the actual costs incurred upon completion of the project.</p>
       <p style="margin-top:20px;">
         <a href="${safeHttpUrl(payUrl)}" style="background:#0c1e38;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">Pay Deposit</a>
       </p>
       <p style="margin-top:20px;"><strong>Payment method:</strong> Bank Transfer<br />
       <strong>${escapeHtml(BANK_DETAILS.accountName)}</strong><br />
       BSB: ${escapeHtml(BANK_DETAILS.bsb)}<br />
       Account: ${escapeHtml(BANK_DETAILS.accountNumber)}</p>
       <p>Please email your payment receipt to <a href="mailto:${escapeHtml(BANK_DETAILS.receiptEmail)}">${escapeHtml(BANK_DETAILS.receiptEmail)}</a></p>`
    ),
  zeroBalanceInvoice: (customerName: string, _invoiceNumber: string) =>
    wrapLayout(
      "Invoice settled — no payment required",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>Your invoice has a zero balance after deposits and discounts.</p>
       <p>No payment is required.</p>`
    ),
  paymentReceipt: (customerName: string, _invoiceNumber: string, amount: number, method: string) =>
    wrapLayout(
      "Payment received",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>We've received your payment of <strong>$${amount.toFixed(2)} AUD</strong>.</p>
       <p>Payment method: <strong>${escapeHtml(method)}</strong>.</p>
       <p>Thank you — no further payment is required for this invoice.</p>`
    ),
  invoiceSent: (
    customerName: string,
    _invoiceNumber: string,
    totalDue: number,
    payUrl: string,
    reviewOfferActive: boolean,
    discountAmount: number,
    adjustment?: { originalAmount: number; reason: string }
  ) =>
    wrapLayout(
      "Your invoice is ready",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>Your invoice is ready — total due <strong>$${totalDue.toFixed(2)} AUD</strong>.</p>
       ${
         adjustment
           ? `<div style="margin-top:16px;padding:16px;background:#FFF4E5;border-radius:8px;">
                <p style="margin:0;font-weight:600;color:#92400E;">This amount is different from your original quote</p>
                <p style="margin:8px 0 0;font-size:14px;">Original quote: $${adjustment.originalAmount.toFixed(2)}. ${adjustment.reason ? `Reason: ${escapeHtml(adjustment.reason)}` : ""}</p>
                <p style="margin:8px 0 0;font-size:14px;">Please review and approve the new amount before paying — you'll see this when you open the invoice.</p>
              </div>`
           : ""
       }
       <p style="margin-top:20px;">
         <a href="${safeHttpUrl(payUrl)}" style="background:#0c1e38;color:#fff;padding:12px 24px;border-radius:8px;text-decoration:none;display:inline-block;">${adjustment ? "Review invoice" : "Pay this invoice"}</a>
       </p>
       ${
         reviewOfferActive
           ? `<div style="margin-top:24px;padding:16px;background:#EAFAFA;border-radius:8px;">
                <p style="margin:0;font-weight:600;color:#0c1e38;">Leave a review, save $${discountAmount.toFixed(0)}</p>
                <p style="margin:8px 0 0;font-size:14px;">Leave us a review on Google and we'll take $${discountAmount.toFixed(0)} off this invoice — just click "Pay this invoice" and you'll see the option there.</p>
              </div>`
           : ""
       }`
    ),
  welcomeEmail: (customerName: string) =>
    wrapLayout(
      "Welcome to {{COMPANY_NAME}}",
      `<p>Hi ${escapeHtml(customerName)},</p>
       <p>Thanks for choosing {{COMPANY_NAME}} — you've been added as a customer in our system.</p>
       <p>We'll reach out here by email as your quotes, jobs, and invoices are ready, and you can review and act on them any time through your customer portal.</p>`
    ),
  jobCancelled: (_jobNumber: string, reason?: string | null) =>
    wrapLayout(
      "Job cancelled",
      `<p>Your job has been cancelled.${reason ? ` Reason: &quot;${escapeHtml(reason)}&quot;` : ""}</p>
       <p>If you believe this is a mistake or have any questions, please get in touch.</p>`
    ),
  jobUpdated: (jobNumber: string, summary: string) =>
    wrapLayout(
      "Job details updated",
      `<p>Job <strong>${escapeHtml(jobNumber)}</strong> has been updated.</p>
       <p>${escapeHtml(summary)}</p>`
    ),
  testEmail: () =>
    wrapLayout(
      "Test email from {{COMPANY_NAME}}",
      `<p>This is a test email sent from the Administration &rarr; Settings page.</p>
       <p>If you received this, outgoing email is configured correctly.</p>`
    ),
  morningBriefing: (data: MorningBriefingEmailData) => renderMorningBriefing(data),
};

// ---------------------------------------------------------------------------
// Morning Briefing - the daily staff email. Table-based with inline styles so
// it renders the same in Gmail, Apple Mail and desktop Outlook (which ignores
// flexbox/grid). Task Centre comes first, then everything that is due.
// ---------------------------------------------------------------------------

export type MorningBriefingEmailData = {
  generatedAt: string;
  taskCentre?: {
    title: string;
    priority: string | null;
    status: string;
    dueDate: string | null;
    ownerName: string | null;
    overdue: boolean;
  }[];
  jobsOverdue: { jobNumber: string | null; customerName: string; dueDate?: string | null }[];
  jobsToday: { jobNumber: string | null; customerName: string }[];
  quotesAwaiting: { quoteNumber: string | null; amount: number }[];
  depositsUnpaid: { invoiceNumber: string | null; amount: number }[];
  invoicesUnpaid: { invoiceNumber: string | null; amount: number }[];
  lowStock: { name: string; currentStock: number; minimumStock: number }[];
  pendingMaterialRequests: { materialName: string; quantity: number; urgency: string }[];
  unassignedTasks: { title: string; priority: string | null }[];
};

const BRIEF = {
  navy: "#0c1e38",
  marine: "#2d4160",
  ink: "#1d1d1f",
  muted: "#6e6e73",
  faint: "#86868b",
  page: "#f5f5f7",
  card: "#ffffff",
  line: "#ececf0",
  red: "#e5484d",
  orange: "#f08a00",
  blue: "#0a7aff",
  green: "#2f9e62",
  font: "-apple-system, BlinkMacSystemFont, 'SF Pro Text', 'Helvetica Neue', Helvetica, Arial, sans-serif",
};

const PRIORITY_ORDER: Record<string, number> = { urgent: 0, high: 1, medium: 2, low: 3 };
const PRIORITY_COLOR: Record<string, string> = { urgent: BRIEF.red, high: BRIEF.orange, medium: BRIEF.blue, low: BRIEF.faint };
const MAX_ROWS = 8;

const briefMoney = (n: number) =>
  `$${(n || 0).toLocaleString("en-AU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function briefDate(iso: string | null | undefined) {
  if (!iso) return "";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-AU", { timeZone: "Australia/Sydney", day: "numeric", month: "short" });
}

type BriefRow = { left: string; sub?: string; right?: string; rightColor?: string; dot?: string };

function briefRow(row: BriefRow, last: boolean) {
  const border = last ? "" : `border-bottom:1px solid ${BRIEF.line};`;
  return `
    <tr>
      <td style="padding:13px 20px;${border}">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
          <tr>
            ${row.dot ? `<td width="20" valign="top" style="padding-top:5px;"><div style="width:8px;height:8px;border-radius:4px;background:${row.dot};font-size:0;line-height:0;">&nbsp;</div></td>` : ""}
            <td valign="top" style="font-family:${BRIEF.font};font-size:15px;line-height:21px;color:${BRIEF.ink};">
              ${escapeHtml(row.left)}
              ${row.sub ? `<div style="font-size:13px;line-height:18px;color:${BRIEF.faint};">${escapeHtml(row.sub)}</div>` : ""}
            </td>
            ${row.right ? `<td valign="top" align="right" style="font-family:${BRIEF.font};font-size:14px;line-height:21px;color:${row.rightColor || BRIEF.muted};white-space:nowrap;padding-left:12px;font-weight:500;">${escapeHtml(row.right)}</td>` : ""}
          </tr>
        </table>
      </td>
    </tr>`;
}

function briefSection(title: string, accent: string, rows: BriefRow[], opts: { note?: string; emptyText?: string } = {}) {
  if (rows.length === 0 && !opts.emptyText) return "";
  const shown = rows.slice(0, MAX_ROWS);
  const extra = rows.length - shown.length;
  const body =
    rows.length === 0
      ? `<tr><td style="padding:16px 20px;font-family:${BRIEF.font};font-size:14px;color:${BRIEF.green};">${escapeHtml(opts.emptyText || "")}</td></tr>`
      : shown.map((r, i) => briefRow(r, i === shown.length - 1 && extra <= 0)).join("") +
        (extra > 0
          ? `<tr><td style="padding:12px 20px;font-family:${BRIEF.font};font-size:13px;color:${BRIEF.faint};border-top:1px solid ${BRIEF.line};">+ ${extra} more in the CRM</td></tr>`
          : "");
  return `
    <tr><td style="padding:0 0 16px 0;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRIEF.card};border-radius:16px;overflow:hidden;">
        <tr>
          <td style="padding:18px 20px 12px 20px;font-family:${BRIEF.font};">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>
              <td style="font-size:13px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${accent};">${escapeHtml(title)}</td>
              ${rows.length > 0 ? `<td align="right" style="font-size:13px;font-weight:600;color:${BRIEF.faint};">${rows.length}</td>` : ""}
            </tr></table>
            ${opts.note ? `<div style="font-size:13px;color:${BRIEF.faint};margin-top:2px;">${escapeHtml(opts.note)}</div>` : ""}
          </td>
        </tr>
        ${body}
      </table>
    </td></tr>`;
}

function briefStat(value: number, label: string, color: string) {
  return `
    <td width="25%" align="center" valign="top" style="padding:0 4px;">
      <div style="font-family:${BRIEF.font};font-size:30px;line-height:34px;font-weight:700;color:${value > 0 ? color : "#c7c7cc"};">${value}</div>
      <div style="font-family:${BRIEF.font};font-size:12px;line-height:16px;color:${BRIEF.faint};margin-top:2px;">${escapeHtml(label)}</div>
    </td>`;
}

function renderMorningBriefing(data: MorningBriefingEmailData) {
  const when = new Date(data.generatedAt);
  const dateLabel = when.toLocaleDateString("en-AU", { timeZone: "Australia/Sydney", weekday: "long", day: "numeric", month: "long" });
  const hour = Number(when.toLocaleTimeString("en-AU", { timeZone: "Australia/Sydney", hour: "numeric", hour12: false }));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  // Task Centre: use the full open list when provided, otherwise fall back to
  // the unassigned pool (older callers).
  const tasks = (data.taskCentre ?? data.unassignedTasks.map((t) => ({ ...t, status: "pending", dueDate: null, ownerName: null, overdue: false })))
    .slice()
    .sort((a, b) => Number(b.overdue) - Number(a.overdue) || (PRIORITY_ORDER[a.priority || "medium"] ?? 2) - (PRIORITY_ORDER[b.priority || "medium"] ?? 2));
  const taskRows: BriefRow[] = tasks.map((t) => {
    const owner = t.ownerName ? t.ownerName : "Unassigned";
    const due = t.dueDate ? `${t.overdue ? "Overdue " : "Due "}${briefDate(t.dueDate)}` : "";
    return {
      left: t.title,
      sub: [owner, due].filter(Boolean).join("  ·  "),
      right: t.priority && t.priority !== "medium" ? t.priority.charAt(0).toUpperCase() + t.priority.slice(1) : "",
      rightColor: PRIORITY_COLOR[t.priority || "medium"],
      dot: t.overdue ? BRIEF.red : PRIORITY_COLOR[t.priority || "medium"],
    };
  });
  const urgentTasks = tasks.filter((t) => t.overdue || t.priority === "urgent" || t.priority === "high").length;

  const owed = [...data.depositsUnpaid, ...data.invoicesUnpaid].reduce((sum, i) => sum + (i.amount || 0), 0);

  const sections = [
    briefSection("Task Centre", BRIEF.navy, taskRows, {
      note: urgentTasks > 0 ? `${urgentTasks} need attention first` : undefined,
      emptyText: "All clear. No open tasks.",
    }),
    briefSection(
      "Overdue jobs",
      BRIEF.red,
      data.jobsOverdue.map((j) => ({ left: j.customerName, sub: j.jobNumber || "", right: j.dueDate ? `Due ${briefDate(j.dueDate)}` : "Overdue", rightColor: BRIEF.red }))
    ),
    briefSection(
      "Due today",
      BRIEF.blue,
      data.jobsToday.map((j) => ({ left: j.customerName, sub: j.jobNumber || "" }))
    ),
    briefSection(
      "Quotes awaiting a reply",
      BRIEF.marine,
      data.quotesAwaiting.map((q) => ({ left: q.quoteNumber || "Quote", right: briefMoney(q.amount), rightColor: BRIEF.ink }))
    ),
    briefSection(
      "Deposits unpaid",
      BRIEF.orange,
      data.depositsUnpaid.map((i) => ({ left: i.invoiceNumber || "Invoice", right: briefMoney(i.amount), rightColor: BRIEF.ink }))
    ),
    briefSection(
      "Invoices outstanding",
      BRIEF.orange,
      data.invoicesUnpaid.map((i) => ({ left: i.invoiceNumber || "Invoice", right: briefMoney(i.amount), rightColor: BRIEF.ink }))
    ),
    briefSection(
      "Material requests",
      BRIEF.marine,
      data.pendingMaterialRequests.map((r) => ({
        left: `${r.quantity} x ${r.materialName}`,
        right: r.urgency ? r.urgency.charAt(0).toUpperCase() + r.urgency.slice(1) : "",
        rightColor: r.urgency === "urgent" || r.urgency === "high" ? BRIEF.red : BRIEF.muted,
      }))
    ),
    briefSection(
      "Low stock",
      BRIEF.orange,
      data.lowStock.map((i) => ({ left: i.name, right: `${i.currentStock} of ${i.minimumStock}`, rightColor: i.currentStock <= 0 ? BRIEF.red : BRIEF.muted }))
    ),
  ].join("");

  const taskUrl = `${(ENV.appUrl || "").replace(/\/$/, "")}/task-centre`;

  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"></head>
<body style="margin:0;padding:0;background:${BRIEF.page};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:${BRIEF.page};">
    <tr><td align="center" style="padding:24px 12px 32px 12px;">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;">

        <tr><td style="background:${BRIEF.navy};border-radius:16px 16px 0 0;padding:22px 24px;" align="center">
          <img src="${LOGO_URL}" alt="{{COMPANY_NAME}}" height="30" style="height:30px;width:auto;display:inline-block;border:0;" />
        </td></tr>

        <tr><td style="background:${BRIEF.card};border-radius:0 0 16px 16px;padding:28px 24px 24px 24px;">
          <div style="font-family:${BRIEF.font};font-size:13px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:${BRIEF.faint};">${escapeHtml(dateLabel)}</div>
          <div style="font-family:${BRIEF.font};font-size:30px;line-height:36px;font-weight:700;letter-spacing:-0.02em;color:${BRIEF.navy};margin-top:4px;">${greeting}.</div>
          <div style="font-family:${BRIEF.font};font-size:15px;line-height:22px;color:${BRIEF.muted};margin-top:4px;">Here is what needs you today.</div>

          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:24px;">
            <tr>
              ${briefStat(tasks.length, "Open tasks", BRIEF.navy)}
              ${briefStat(data.jobsOverdue.length, "Overdue jobs", BRIEF.red)}
              ${briefStat(data.jobsToday.length, "Due today", BRIEF.blue)}
              ${briefStat(data.quotesAwaiting.length, "Quotes waiting", BRIEF.marine)}
            </tr>
          </table>
          ${owed > 0 ? `<div style="font-family:${BRIEF.font};font-size:14px;color:${BRIEF.muted};margin-top:20px;text-align:center;">${escapeHtml(briefMoney(owed))} outstanding across deposits and invoices</div>` : ""}
        </td></tr>

        <tr><td style="height:16px;font-size:0;line-height:0;">&nbsp;</td></tr>

        <tr><td>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
            ${sections}
          </table>
        </td></tr>

        <tr><td align="center" style="padding:8px 0 4px 0;">
          <a href="${safeHttpUrl(taskUrl)}" style="display:inline-block;background:${BRIEF.navy};color:#ffffff;font-family:${BRIEF.font};font-size:15px;font-weight:600;text-decoration:none;padding:13px 28px;border-radius:980px;">Open Task Centre</a>
        </td></tr>

        <tr><td align="center" style="padding:20px 12px 0 12px;font-family:${BRIEF.font};font-size:12px;line-height:18px;color:${BRIEF.faint};">
          {{COMPANY_NAME}} daily briefing. Sent automatically each morning.
        </td></tr>

      </table>
    </td></tr>
  </table>
</body></html>`;
}
