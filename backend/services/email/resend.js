import { countTotal } from '../../lib/totals.js';
import { alertEmail, leadEmail, magicLinkEmail, noticeEmail, orgInviteEmail } from './templates.js';

const RESEND_API_URL = 'https://api.resend.com/emails';

export function isResendConfigured() {
  return Boolean(process.env.RESEND_API_KEY && process.env.RESEND_FROM_EMAIL);
}

async function sendResendEmail({ to, subject, html, text, replyTo, headers }) {
  const response = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM_EMAIL,
      to: [to],
      subject,
      html,
      text,
      ...(replyTo ? { reply_to: replyTo } : {}),
      ...(headers ? { headers } : {}),
    }),
    signal: AbortSignal.timeout(15_000),
  });

  if (!response.ok) {
    const body = await response.text();
    throw Object.assign(new Error(`Resend error: ${body}`), { status: response.status });
  }
  await countTotal('email'); // alerts leave room for sign-in codes (lib/alerts.js)

  return response.json();
}

export async function sendMagicLinkEmail({ to, loginUrl, code, expiresMinutes = 15 }) {
  if (!isResendConfigured()) {
    console.warn('Resend not configured — magic link email skipped for', to);
    return { skipped: true };
  }

  const { html, text } = magicLinkEmail({ loginUrl, code, expiresMinutes });
  return sendResendEmail({
    to,
    subject: 'Your sign-in link for API Glimpse',
    html,
    text,
  });
}

export async function sendOrgInviteEmail({
  to,
  inviteUrl,
  organizationName,
  inviterName,
  role,
  expiresDays = 7,
}) {
  if (!isResendConfigured()) {
    console.warn('Resend not configured — org invite email skipped for', to);
    return { skipped: true };
  }

  const { html, text } = orgInviteEmail({
    inviteUrl,
    organizationName,
    inviterName,
    role,
    expiresDays,
  });

  return sendResendEmail({
    to,
    subject: `Join ${organizationName || 'your team'} on API Glimpse`,
    html,
    text,
  });
}

/** Tell the owner about a new contact message; replying answers the person directly. */
export async function sendLeadEmail({ to, lead, url, last }) {
  if (!isResendConfigured()) return { skipped: true };
  const { html, text } = leadEmail({ ...lead, url, last });
  const who = `${lead.name}${lead.company ? `, ${lead.company}` : ''}`.replace(/\s+/g, ' ');
  return sendResendEmail({
    to,
    subject: `New message on API Glimpse: ${who.slice(0, 120)}`,
    html,
    text,
    replyTo: lead.email,
  });
}

/** New findings. offApi: where mail programs post to for their own "unsubscribe" button. */
export async function sendAlertEmail({ to, offApi, ...alert }) {
  const { subject, html, text } = alertEmail(alert);
  return sendResendEmail({
    to,
    subject,
    html,
    text,
    ...(offApi
      ? { headers: { 'List-Unsubscribe': `<${offApi}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' } }
      : {}),
  });
}

/** A short word from us about alerts themselves: Slack stopped, or the day's limit is reached. */
export async function sendAlertNotice({ to, title, message, url }) {
  const { html, text } = noticeEmail({ title, message, url });
  return sendResendEmail({ to, subject: title, html, text });
}
