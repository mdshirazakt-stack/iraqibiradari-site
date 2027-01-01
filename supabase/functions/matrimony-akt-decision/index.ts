// Supabase Edge Function: matrimony-akt-decision
// Emails a matrimony member (via Resend) when the site admin accepts or
// rejects the AKT profile link they shared.
//
// Called from the admin panel AFTER the decision has been saved on
// matrimony_members:
//   supabase.functions.invoke('matrimony-akt-decision', { body: { user_id } })
//
// The email content is decided by the member's stored akt_link_status
// ('accepted' | 'rejected'), never by the request body, so the function can't
// be used to send an arbitrary decision.
//
// Security: deployed WITH JWT verification. The caller's JWT must belong to
// the site admin (ADMIN_EMAIL below). Rows are read/stamped with the service role.
//
// Secrets (set with `supabase secrets set`, never committed):
//   RESEND_API_KEY  — required
//   RESEND_FROM     — optional, defaults to "Iraqi Biradari <admin@apnonkitalash.com>"
// SUPABASE_URL / SUPABASE_ANON_KEY / SUPABASE_SERVICE_ROLE_KEY are provided by the runtime.

import { createClient } from 'npm:@supabase/supabase-js@2';

const ADMIN_EMAIL = 'mdshiraz.ib@outlook.com';
const SITE_URL = 'https://iraqibiradari.com/matrimony/';
const DEFAULT_FROM = 'Iraqi Biradari <admin@apnonkitalash.com>';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

function escHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function firstName(full: unknown): string {
  return String(full || '').trim().split(/\s+/)[0] || 'there';
}

function istDate(iso: string | null): string {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric',
    hour: 'numeric', minute: '2-digit', hour12: true,
  }) + ' IST';
}

function wrap(inner: string): string {
  return `<!DOCTYPE html><html><body style="margin:0;padding:0;background:#f3ead8;font-family:Lato,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#f3ead8;padding:24px 12px;"><tr><td align="center">
<table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#fffaea;border:1px solid #e6d9b0;">
<tr><td style="background:#173f31;padding:22px 28px;"><div style="font-family:Georgia,serif;font-size:22px;color:#ead7a2;font-weight:bold;">Iraqi Biradari</div><div style="font-size:11px;letter-spacing:.14em;text-transform:uppercase;color:#f3ead8;margin-top:4px;">Matrimony</div></td></tr>
<tr><td style="padding:28px;">${inner}</td></tr>
<tr><td style="padding:16px 28px;background:#f3ead8;font-size:11px;color:#746b5f;">Iraqi Biradari community matrimony · <a href="${SITE_URL}" style="color:#173f31;">iraqibiradari.com/matrimony</a></td></tr>
</table></td></tr></table></body></html>`;
}

function p(s: string): string {
  return `<p style="margin:0 0 16px 0;font-size:15px;color:#3d3320;line-height:1.7;">${s}</p>`;
}

function button(label: string): string {
  return `<p style="margin:8px 0 22px 0;"><a href="${SITE_URL}" style="display:inline-block;background:#173f31;color:#ead7a2;text-decoration:none;font-weight:bold;font-size:13px;letter-spacing:.08em;text-transform:uppercase;padding:13px 26px;">${label}</a></p>`;
}

function noteBlock(note: string): string {
  if (!note) return '';
  return `<p style="margin:0 0 16px 0;padding:12px 16px;border-left:4px solid #b99045;background:#f3ead8;font-size:14px;color:#3d3320;line-height:1.6;"><strong>Note from the admin / एडमिन का संदेश:</strong><br/>${escHtml(note)}</p>`;
}

function buildEmail(decision: string, name: string, note: string, deadline: string) {
  const n = escHtml(name);
  if (decision === 'accepted') {
    const subject = 'Your AKT profile link is accepted / आपका AKT प्रोफ़ाइल लिंक स्वीकार कर लिया गया';
    const html = wrap(
      p(`Dear ${n},`) +
      p('Thank you. The <strong>Apno Ki Talash (AKT) profile link</strong> you shared has been reviewed and <strong>accepted</strong>. You can continue to use the Iraqi Biradari Matrimony section without interruption.') +
      noteBlock(note) + button('Open Matrimony') +
      '<hr style="border:none;border-top:1px solid #e6d9b0;margin:8px 0 22px;"/>' +
      p(`प्रिय ${n},`) +
      p('धन्यवाद। आपके द्वारा साझा किया गया <strong>अपनों की तलाश (AKT) प्रोफ़ाइल लिंक</strong> जाँच के बाद <strong>स्वीकार</strong> कर लिया गया है। अब आप इराक़ी बिरादरी मैट्रिमोनी का बिना रुकावट उपयोग जारी रख सकते हैं।'),
    );
    const text = `Dear ${name},\n\nYour AKT profile link has been reviewed and accepted. You can continue to use the matrimony section: ${SITE_URL}\n${note ? `\nNote: ${note}\n` : ''}\n---\n\nप्रिय ${name},\n\nआपका AKT प्रोफ़ाइल लिंक स्वीकार कर लिया गया है।`;
    return { subject, html, text };
  }

  const subject = 'Action needed: your AKT profile link was not accepted / आपका AKT लिंक स्वीकार नहीं हुआ';
  const by = deadline ? ` by <strong>${escHtml(deadline)}</strong>` : ' within <strong>72 hours</strong>';
  const byHi = deadline ? `<strong>${escHtml(deadline)}</strong> तक` : '<strong>72 घंटे</strong> के भीतर';
  const html = wrap(
    p(`Dear ${n},`) +
    p('We reviewed the <strong>Apno Ki Talash (AKT) profile link</strong> you shared, but could not accept it.') +
    noteBlock(note) +
    p(`Please sign in and submit the correct link to <strong>your own</strong> profile on apnonkitalash.com${by}. If no valid link is received by then, your access to the matrimony section will be paused.`) +
    button('Sign in and update link') +
    '<hr style="border:none;border-top:1px solid #e6d9b0;margin:8px 0 22px;"/>' +
    p(`प्रिय ${n},`) +
    p('आपके द्वारा साझा किया गया <strong>अपनों की तलाश (AKT) प्रोफ़ाइल लिंक</strong> हमने जाँचा, लेकिन उसे स्वीकार नहीं किया जा सका।') +
    p(`कृपया साइन इन करके apnonkitalash.com पर <strong>अपनी ही</strong> प्रोफ़ाइल का सही लिंक ${byHi} जमा करें। तब तक सही लिंक न मिलने पर मैट्रिमोनी सेक्शन में आपकी पहुँच रोक दी जाएगी।`),
  );
  const text = `Dear ${name},\n\nWe reviewed the AKT profile link you shared but could not accept it.\n${note ? `\nNote: ${note}\n` : ''}\nPlease sign in and submit the correct link to your own profile on apnonkitalash.com${deadline ? ` by ${deadline}` : ' within 72 hours'}, otherwise your matrimony access will be paused.\n${SITE_URL}\n\n---\n\nप्रिय ${name},\n\nआपका AKT लिंक स्वीकार नहीं किया जा सका। कृपया अपनी प्रोफ़ाइल का सही लिंक जमा करें।`;
  return { subject, html, text };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
  const authHeader = req.headers.get('Authorization') || '';

  // 1. Caller must be the site admin.
  const asCaller = createClient(supabaseUrl, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: userData, error: userErr } = await asCaller.auth.getUser();
  if (userErr || (userData?.user?.email || '').toLowerCase() !== ADMIN_EMAIL) {
    return json({ error: 'forbidden' }, 403);
  }

  const resendKey = Deno.env.get('RESEND_API_KEY');
  if (!resendKey) return json({ error: 'RESEND_API_KEY not configured' }, 500);

  let body: { user_id?: string };
  try { body = await req.json(); } catch { return json({ error: 'bad_json' }, 400); }
  const userId = String(body.user_id || '');
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return json({ error: 'bad_user_id' }, 400);

  // 2. Load the member with the service role.
  const admin = createClient(supabaseUrl, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: m, error: loadErr } = await admin
    .from('matrimony_members')
    .select('user_id,full_name,user_email,akt_link_status,akt_review_note,akt_deadline_at')
    .eq('user_id', userId)
    .maybeSingle();
  if (loadErr) return json({ error: 'load_failed', detail: loadErr.message }, 500);
  if (!m) return json({ error: 'not_found' }, 404);
  if (m.akt_link_status !== 'accepted' && m.akt_link_status !== 'rejected') {
    return json({ skipped: 'not_reviewed' });
  }

  const email = String(m.user_email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    await admin.from('matrimony_members').update({ akt_email_error: 'No valid email on record' }).eq('user_id', userId);
    return json({ skipped: 'no_email' });
  }

  // 3. Send via Resend.
  const { subject, html, text } = buildEmail(
    m.akt_link_status, firstName(m.full_name),
    String(m.akt_review_note || '').trim(),
    m.akt_link_status === 'rejected' ? istDate(m.akt_deadline_at) : '',
  );
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resendKey}` },
    body: JSON.stringify({
      from: Deno.env.get('RESEND_FROM') || DEFAULT_FROM,
      to: [email], subject, html, text,
    }),
  });
  const resBody = await res.json().catch(() => ({}));

  if (!res.ok) {
    const msg = String((resBody as { message?: string }).message || `Resend HTTP ${res.status}`).slice(0, 500);
    console.error(`[matrimony-akt-decision] Resend failed for ${userId}: ${msg}`);
    await admin.from('matrimony_members').update({ akt_email_error: msg }).eq('user_id', userId);
    return json({ error: 'send_failed', detail: msg }, 502);
  }

  const sentAt = new Date().toISOString();
  await admin.from('matrimony_members')
    .update({ akt_email_sent_at: sentAt, akt_email_error: null }).eq('user_id', userId);
  return json({ sent: true, sent_at: sentAt });
});
