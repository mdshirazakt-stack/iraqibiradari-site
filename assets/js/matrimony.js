import { createSupabaseClient, withTimeout } from './supabase-config.js';

(async function () {

// ── DOM refs ───────────────────────────────────────────────────────────────────
const stages = {};
document.querySelectorAll('[data-stage]').forEach(el => { stages[el.dataset.stage] = el; });

const authBar        = document.getElementById('auth-bar');
const authEmailDisp  = document.getElementById('auth-email-display');
const btnSignout     = document.getElementById('btn-signout');

// auth
const btnGoogleSignin = document.getElementById('btn-google-signin');
const authGoogleErr   = document.getElementById('auth-google-err');

// auth chip
const authChipWrap  = document.getElementById('auth-chip-wrap');
const authChipBtn   = document.getElementById('auth-chip-btn');
const authChipDrop  = document.getElementById('auth-chip-drop');
const authChipAv    = document.getElementById('auth-chip-av');
const authChipName  = document.getElementById('auth-chip-name');
const authChipEmail = document.getElementById('auth-chip-email');
const authSubsBadge = document.getElementById('auth-subs-badge');

// consent
const consentForm    = document.getElementById('consent-form');
const consentSignedAs= document.getElementById('consent-signed-as');
const consentErr     = document.getElementById('consent-err');

// mobile number combo (consent form)
const mobileCC     = document.getElementById('mobile-cc');
const mobileNum    = document.getElementById('mobile-num');
const mobileHidden = document.getElementById('mobile-hidden');
const mobileHint   = document.getElementById('mobile-hint');
const mobileErr    = document.getElementById('mobile-err');

// AKT profile URL (consent form)
const aktUrlInput  = document.getElementById('akt-url-input');
const aktUrlErr    = document.getElementById('akt-url-err');

// gate
const gateFirstname  = document.getElementById('gate-firstname');
const gateCardCand   = document.getElementById('gate-card-cand');
const gateCardReq    = document.getElementById('gate-card-req');
const gateStatusCand = document.getElementById('gate-status-cand');
const gateStatusReq  = document.getElementById('gate-status-req');
const gateCtaCand    = document.getElementById('gate-cta-cand');
const gateCtaReq     = document.getElementById('gate-cta-req');
const gateUnlock     = document.getElementById('gate-unlock');
const gateUnlockH    = document.getElementById('gate-unlock-h');
const gateUnlockSub  = document.getElementById('gate-unlock-sub');
const gateUnlockIcon = document.getElementById('gate-unlock-icon');
const btnBrowse      = document.getElementById('btn-browse');

// forms
const candidateForm  = document.getElementById('candidate-form');
const candErr        = document.getElementById('cand-err');
const candOk         = document.getElementById('cand-ok');
const requirementForm= document.getElementById('requirement-form');
const reqErr         = document.getElementById('req-err');
const reqOk          = document.getElementById('req-ok');

// browse
const browseFilters  = document.getElementById('browse-filters');
const browseGrid     = document.getElementById('browse-grid');
const browseSummary  = document.getElementById('browse-summary');

// detail
const detailHeroBody = document.getElementById('detail-hero-body');
const detailMain     = document.getElementById('detail-main');
const detailSidebar  = document.getElementById('detail-sidebar');

// ── App state ──────────────────────────────────────────────────────────────────
let supabase, currentUser, memberRecord;
let subs = { candidates: [], requirement: null };
let browseData = [], browseFilter = 'all';
let shortlistedIds = new Set();

const POLICY_VERSION = 'May2026-v1';

// ── Bootstrap ──────────────────────────────────────────────────────────────────
supabase = await createSupabaseClient();

// ── Activity logger ────────────────────────────────────────────────────────────
async function logActivity(event_type, meta = {}) {
  if (!currentUser) return;
  try {
    await supabase.from('matrimony_activity_log').insert({
      user_id:    currentUser.id,
      user_email: currentUser.email,
      event_type,
      // Every event carries who the viewer is (name + mobile) for the audit trail
      meta: Object.assign(
        memberRecord ? { viewer_name: memberRecord.full_name || null, viewer_mobile: memberRecord.mobile || null } : {},
        meta
      ),
    });
  } catch (_) { /* never block UX */ }
}

// ── Mobile number validation ───────────────────────────────────────────────────
function validateMobile(showErr = true) {
  if (!mobileCC || !mobileNum) return true; // elements not present — skip
  const cc  = mobileCC.value;
  const num = mobileNum.value.replace(/[\s\-().]/g, '');
  const opt = mobileCC.options[mobileCC.selectedIndex];
  const pattern = opt?.dataset.pattern;
  const hint    = opt?.dataset.hint || 'valid digits';

  // update hint text whenever country changes
  if (!cc) {
    if (mobileHint) mobileHint.textContent = 'Enter your full number including country code (e.g. +33612345678).';
    if (mobileNum)  mobileNum.placeholder  = '+33612345678';
  } else {
    if (mobileHint) mobileHint.textContent = `Digits only — no spaces or dashes. ${cc}: ${hint}.`;
    if (mobileNum)  mobileNum.placeholder  = hint.match(/(\d+) digit/)?.[1] === '10' ? '9876543210' : '5XXXXXXXX';
  }

  if (!num) {
    if (mobileErr) mobileErr.classList.add('hidden');
    if (mobileHidden) mobileHidden.value = '';
    return false;
  }

  // "Other country" — no regex, accept any 6–15 digit string as-is
  if (!cc) {
    const digitsOnly = num.replace(/\D/g, '');
    const ok = digitsOnly.length >= 6 && digitsOnly.length <= 15;
    if (ok) {
      if (mobileErr) mobileErr.classList.add('hidden');
      if (mobileHidden) mobileHidden.value = num; // store as typed (user includes own code)
      return true;
    } else {
      if (showErr && mobileErr) {
        mobileErr.textContent = 'Please enter your full number including country code (6–15 digits).';
        mobileErr.classList.remove('hidden');
      }
      if (mobileHidden) mobileHidden.value = '';
      return false;
    }
  }

  const ok = pattern ? new RegExp(pattern).test(num) : num.length >= 6;
  if (ok) {
    if (mobileErr) mobileErr.classList.add('hidden');
    if (mobileHidden) mobileHidden.value = cc + num;
    return true;
  } else {
    if (showErr && mobileErr) {
      mobileErr.textContent = `Invalid number for ${cc} — expected: ${hint}.`;
      mobileErr.classList.remove('hidden');
    }
    if (mobileHidden) mobileHidden.value = '';
    return false;
  }
}

if (mobileCC)  { mobileCC.addEventListener('change', () => validateMobile(false)); }
if (mobileNum) {
  mobileNum.addEventListener('input', () => validateMobile(false));
  mobileNum.addEventListener('blur',  () => validateMobile(true));
}

// ── AKT profile URL validation ────────────────────────────────────────────────
function validateAktUrl(showErr = true) {
  if (!aktUrlInput) return true;
  const val = aktUrlInput.value.trim();
  if (!val) { // optional field — blank is fine
    if (aktUrlErr) aktUrlErr.classList.add('hidden');
    return true;
  }
  const ok = /^https:\/\/(www\.)?apnonkitalash\.com\//i.test(val);
  if (ok) {
    if (aktUrlErr) aktUrlErr.classList.add('hidden');
    return true;
  }
  if (showErr && aktUrlErr) {
    aktUrlErr.textContent = 'Link must start with https://apnonkitalash.com/ — please check the URL.';
    aktUrlErr.classList.remove('hidden');
  }
  return false;
}

if (aktUrlInput) {
  aktUrlInput.addEventListener('blur',  () => validateAktUrl(true));
  aktUrlInput.addEventListener('input', () => { if (aktUrlErr && !aktUrlErr.classList.contains('hidden')) validateAktUrl(false); });
}

// data-go routing (event delegation)
document.addEventListener('click', e => {
  const btn = e.target.closest('[data-go]');
  if (!btn) return;
  if (authChipDrop) authChipDrop.style.display = 'none';
  const dest = btn.dataset.go;
  if (dest === 'landing')        { showStage('landing'); return; }
  if (dest === 'auth')           { showStage('auth'); return; }
  if (dest === 'gate')           { renderGate(); return; }
  if (dest === 'browse')         { openBrowse(); return; }
  if (dest === 'candidate')      { showStage('candidate'); return; }
  if (dest === 'requirement')    { showStage('requirement'); return; }
  if (dest === 'my-submissions') { renderMySubmissions(); return; }
});

supabase.auth.onAuthStateChange((event, session) => {
  if (event === 'TOKEN_REFRESHED') return;
  if (session?.user) {
    const wasSignedIn = !!currentUser;
    currentUser = session.user;
    showAuthBar(session.user);
    // Only navigate on a genuine new sign-in — not on tab-refocus re-fires
    if (!wasSignedIn) afterSignIn();
  } else {
    currentUser = null;
    hideAuthBar();
    showStage('landing');
  }
});

const { data: { session } } = await supabase.auth.getSession();
if (session?.user) {
  currentUser = session.user;
  showAuthBar(session.user);
  afterSignIn();
} else {
  showStage('landing');
}
loadPreview(); // public teaser tiles on the landing page (non-blocking)

// ── Landing preview (public, non-identifying) ─────────────────────────────────
// Uses the matrimony_public_preview() RPC (supabase/matrimony_public_preview.sql).
// Falls back to a limited direct select if the RPC has not been created yet.
// Never requests names, photos or contact details.
async function loadPreview() {
  const section = document.getElementById('prev-section');
  if (!section) return;
  try {
    let preview = null;
    const rpc = await withTimeout(supabase.rpc('matrimony_public_preview', { tile_limit: 6 }), 8000);
    if (!rpc.error && rpc.data) {
      preview = rpc.data;
    } else {
      const { data, error } = await withTimeout(
        supabase.from('matrimony_profiles')
          .select('candidate_gender,marital_status,native_location,current_location,profession,akt_verified,dob')
          .eq('status', 'approved')
          .order('created_at', { ascending: false })
          .limit(200),
        8000
      );
      if (error || !data) return;
      const ageOf = d => d ? Math.floor((Date.now() - new Date(d).getTime()) / (365.25 * 86400000)) : null;
      const rows = data.map(r => ({
        gender: r.candidate_gender, age: ageOf(r.dob), marital_status: r.marital_status,
        native_location: r.native_location, current_location: r.current_location,
        profession: r.profession, akt_verified: r.akt_verified,
      }));
      preview = {
        total: rows.length,
        verified: rows.filter(r => r.akt_verified).length,
        cities: new Set(rows.map(r => (r.current_location || '').trim().toLowerCase()).filter(Boolean)).size,
        tiles: rows.slice(0, 6),
      };
    }
    renderPreview(preview);
  } catch (err) {
    console.warn('[preview] skipped:', err.message);
  }
}

function renderPreview(pv) {
  const section = document.getElementById('prev-section');
  const grid    = document.getElementById('prev-grid');
  const stats   = document.getElementById('prev-stats');
  if (!section || !grid || !pv || !pv.total || !(pv.tiles || []).length) return;

  const bits = [`<span><strong>${pv.total}</strong>${pv.total === 1 ? 'profile' : 'profiles'} listed</span>`];
  if (pv.cities >= 2)  bits.push(`<span><strong>${pv.cities}</strong>cities</span>`);
  if (pv.verified > 0) bits.push(`<span><strong>${pv.verified}</strong>AKT verified</span>`);
  if (stats) stats.innerHTML = bits.join('');

  const tiles = pv.tiles.map(t => {
    const ms  = normMs(t.marital_status);
    const who = [t.gender, t.age || ''].filter(Boolean).join(', ');
    const verified = t.akt_verified
      ? `<span class="akt-badge"><svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 5l2 2 4-4"/></svg>AKT Verified</span>` : '';
    return `
    <button type="button" class="prev-tile" data-go="auth">
      <div class="prev-tile__top">
        <span class="cand-badge cand-badge-${esc(ms)}">${esc(cap(ms))}</span>
        ${verified}
      </div>
      <div class="prev-tile__title">${esc(who || 'Candidate')}</div>
      ${t.profession ? `<div class="prev-tile__occ">${esc(t.profession)}</div>` : ''}
      ${t.current_location ? `<div class="prev-tile__loc">Lives in ${esc(t.current_location)}</div>` : ''}
      ${t.native_location  ? `<div class="prev-tile__loc">Native: ${esc(t.native_location)}</div>` : ''}
      ${(t.views != null || t.shortlists != null) ? `<div class="prev-tile__loc" style="margin-top:6px;font-weight:700">👁 ${Number(t.views) || 0} ${Number(t.views) === 1 ? 'view' : 'views'} · ♥ ${Number(t.shortlists) || 0} shortlisted</div>` : ''}
      <div class="prev-tile__lock">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 1 1 8 0v3"/></svg>
        <span class="prev-blur">Candidate Name</span><span>Sign in</span>
      </div>
    </button>`;
  });

  const more = pv.total - pv.tiles.length;
  if (more > 0) {
    tiles.push(`
    <button type="button" class="prev-tile prev-more" data-go="auth">
      <div class="prev-more__n">+${more}</div>
      <div class="prev-tile__occ" style="margin-top:6px">more ${more === 1 ? 'profile' : 'profiles'}</div>
      <div class="prev-tile__lock" style="border:none;margin-top:6px;padding-top:0">Sign in to view →</div>
    </button>`);
  }
  grid.innerHTML = tiles.join('');
  section.style.display = '';
}

// ── Stage helper ───────────────────────────────────────────────────────────────
function showStage(name) {
  Object.values(stages).forEach(el => el.classList.remove('active'));
  if (stages[name]) stages[name].classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

// ── Auth bar / chip ────────────────────────────────────────────────────────────
function showAuthBar(user) {
  if (authBar) authBar.classList.add('visible');
  const fullName = user.user_metadata?.full_name || user.user_metadata?.name || user.email.split('@')[0];
  const initials = fullName.split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();
  if (authChipAv)    authChipAv.textContent    = initials;
  if (authChipName)  authChipName.textContent  = fullName;
  if (authChipEmail) authChipEmail.textContent = user.email;
}
function hideAuthBar() {
  if (authBar) authBar.classList.remove('visible');
  if (authChipDrop) authChipDrop.style.display = 'none';
}
function updateSubsBadge() {
  if (!authSubsBadge) return;
  const total = subs.candidates.length + (subs.requirement ? 1 : 0);
  authSubsBadge.textContent  = total;
  authSubsBadge.style.display = total > 0 ? '' : 'none';
}

// Chip dropdown toggle
authChipBtn?.addEventListener('click', e => {
  e.stopPropagation();
  if (!authChipDrop) return;
  const open = authChipDrop.style.display !== 'none';
  authChipDrop.style.display = open ? 'none' : 'block';
});
document.addEventListener('click', e => {
  if (authChipWrap && !authChipWrap.contains(e.target)) {
    if (authChipDrop) authChipDrop.style.display = 'none';
  }
});

btnSignout?.addEventListener('click', async () => { await supabase.auth.signOut(); });

// ── Auth — Google OAuth ────────────────────────────────────────────────────────
btnGoogleSignin?.addEventListener('click', async () => {
  btnGoogleSignin.disabled    = true;
  btnGoogleSignin.textContent = 'Redirecting to Google…';
  if (authGoogleErr) authGoogleErr.classList.add('hidden');

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: 'https://iraqibiradari.com/matrimony/' },
  });

  // Only reached if OAuth fails to redirect (e.g. provider not enabled)
  btnGoogleSignin.disabled    = false;
  btnGoogleSignin.textContent = 'Sign in with Google';
  if (error && authGoogleErr) {
    authGoogleErr.textContent = error.message;
    authGoogleErr.classList.remove('hidden');
  }
});

// ── After sign-in routing ──────────────────────────────────────────────────────
async function afterSignIn() {
  logActivity('login');
  const { data: member } = await supabase
    .from('matrimony_members')
    .select('*')
    .eq('user_id', currentUser.id)
    .maybeSingle();

  if (!member) {
    // First time — show consent
    if (consentSignedAs) consentSignedAs.textContent = currentUser.email;
    const nameEl = consentForm?.elements['full_name'];
    if (nameEl && currentUser.user_metadata?.full_name && !nameEl.value) {
      nameEl.value = currentUser.user_metadata.full_name;
    }
    showStage('consent');
    return;
  }

  memberRecord = member;

  // Existing member hasn't agreed to the policy yet — intercept before gate
  if (!member.policy_agreed_at) {
    showStage('policy-gate');
    return;
  }

  await enterApp();
}

// ── Enter the app: blocked check, then straight to browse ──────────────────────
async function enterApp() {
  await refreshMember();
  await loadSubs();
  if (accessState(memberRecord).blocked) { showBlocked(); return; }
  await openBrowse();
}

async function refreshMember() {
  if (!currentUser) return;
  const { data } = await supabase.from('matrimony_members').select('*').eq('user_id', currentUser.id).maybeSingle();
  if (data) memberRecord = data;
}

// ── AKT link gate ──────────────────────────────────────────────────────────────
// Sharing an AKT link is encouraged but optional. Only an admin block stops access.
// 'pending' (submitted, awaiting admin) and 'accepted' are never blocked.
// If the gate columns don't exist yet (migration not run) nothing is blocked.
function accessState(m) {
  if (!m) return { blocked: false };
  if (m.is_blocked) return { blocked: true, kind: 'admin', reason: m.blocked_reason || '' };
  // Sharing an AKT link is encouraged (trust), not required: no deadline, no AKT-based block.
  return { blocked: false };
}

function istStamp(iso) {
  return new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true }) + ' IST';
}
function timeLeft(iso) {
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return 'now';
  const h = Math.floor(ms / 3600000);
  if (h >= 48) return `${Math.floor(h / 24)} days ${h % 24} hours`;
  if (h >= 1)  return `${h} hour${h === 1 ? '' : 's'}`;
  return `${Math.max(1, Math.floor(ms / 60000))} minutes`;
}

const AKT_FORM_HTML = `
  <form class="akt-form akt-banner-form" novalidate>
    <input type="url" name="akt" placeholder="https://apnonkitalash.com/person.html?uid=…" required/>
    <button type="submit" class="m-btn m-btn-primary">Submit link</button>
  </form>
  <p class="akt-banner-err hidden mt-2 text-xs font-bold text-red-700"></p>`;

function aktBannerHtml(m) {
  if (!m) return '';
  const st = m.akt_link_status || 'none';
  if (st === 'accepted') return '';
  const help = `<a href="https://apnonkitalash.com/" target="_blank" rel="noopener" style="text-decoration:underline;font-weight:700">Find your profile on apnonkitalash.com</a>, open it, and paste the page link here.`;
  if (st === 'pending') {
    return `<div class="akt-banner akt-banner--info"><strong>Your AKT profile link is under review.</strong> You will get an email once the admin has checked it. You can keep browsing in the meantime.</div>`;
  }
  if (st === 'rejected') {
    return `<div class="akt-banner akt-banner--bad"><strong>Your AKT profile link was not accepted.</strong>
      ${m.akt_review_note ? `<br>Admin note: ${esc(m.akt_review_note)}` : ''}
      <br>Please submit the correct link to <em>your own</em> profile, so other families can trust your listing. ${help}
      ${AKT_FORM_HTML}</div>`;
  }
  return `<div class="akt-banner akt-banner--info"><strong>Add your AKT profile link to build trust.</strong>
    Members with a verified Apno Ki Talash profile get a green <em>AKT Verified</em> badge and more credibility with other families. It is optional, but strongly encouraged. ${help}
    ${AKT_FORM_HTML}</div>`;
}

function renderAktBanners() {
  const html = aktBannerHtml(memberRecord);
  ['akt-banner-browse', 'akt-banner-gate'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  });
}

// Returns null on success or an error string
async function saveAktLink(url) {
  url = String(url || '').trim();
  if (!/^https:\/\/(www\.)?apnonkitalash\.com\/./i.test(url)) return 'The link must start with https://apnonkitalash.com/ — please check it.';
  if (memberRecord?.akt_link_status === 'rejected' && url === (memberRecord.akt_profile_url || '').trim()) {
    return 'That is the same link that was rejected. Please paste the corrected link.';
  }
  const { error } = await supabase.from('matrimony_members').update({ akt_profile_url: url }).eq('user_id', currentUser.id);
  if (error) return error.message;
  logActivity('akt_link_submit', { url });
  await refreshMember();
  return null;
}

document.addEventListener('submit', async e => {
  const form = e.target.closest('.akt-banner-form');
  if (!form) return;
  e.preventDefault();
  const errEl = form.parentElement.querySelector('.akt-banner-err');
  const btn = form.querySelector('button');
  btn.disabled = true;
  const err = await saveAktLink(form.elements['akt'].value);
  btn.disabled = false;
  if (err) { if (errEl) { errEl.textContent = err; errEl.classList.remove('hidden'); } return; }
  renderAktBanners();
});

function showBlocked() {
  const st = accessState(memberRecord);
  const h = document.getElementById('blocked-h');
  const body = document.getElementById('blocked-body');
  const wrap = document.getElementById('blocked-form-wrap');
  if (st.kind === 'admin') {
    h.textContent = 'Your access has been paused';
    body.textContent = 'The matrimony admin has paused your access.' + (st.reason ? ` Reason: ${st.reason}` : '') + ' If you think this is a mistake, please contact the team through the WhatsApp community below.';
    wrap.style.display = 'none';
  } else {
    h.textContent = st.rejected ? 'Your AKT link was not accepted' : 'Please share your AKT profile link';
    body.textContent = (st.rejected
      ? 'The AKT profile link you shared was not accepted and the time to correct it has passed.'
      : 'Your 72 hours to share an Apno Ki Talash (AKT) profile link have passed.')
      + ' Paste the link to your own profile on apnonkitalash.com below and your access returns right away; the admin will then review the link.';
    wrap.style.display = '';
  }
  logActivity('blocked_view', { kind: st.kind });
  showStage('blocked');
}

document.getElementById('blocked-form')?.addEventListener('submit', async e => {
  e.preventDefault();
  const errEl = document.getElementById('blocked-err');
  const btn = e.target.querySelector('button');
  errEl.classList.add('hidden');
  btn.disabled = true;
  const err = await saveAktLink(document.getElementById('blocked-akt').value);
  btn.disabled = false;
  if (err) { errEl.textContent = err; errEl.classList.remove('hidden'); return; }
  await enterApp();
});
document.getElementById('blocked-signout')?.addEventListener('click', async () => { await supabase.auth.signOut(); });

// ── Policy gate (existing members who haven't agreed yet) ──────────────────────
const policyGateForm = document.getElementById('policy-gate-form');
const policyGateErr  = document.getElementById('policy-gate-err');

policyGateForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const btn = policyGateForm.querySelector('button[type="submit"]');
  btn.disabled = true; btn.textContent = 'Saving…';
  if (policyGateErr) policyGateErr.classList.add('hidden');

  const now = new Date().toISOString();
  const { error } = await supabase
    .from('matrimony_members')
    .update({ policy_agreed_at: now, policy_version: POLICY_VERSION, user_email: currentUser.email })
    .eq('user_id', currentUser.id);

  btn.disabled = false; btn.textContent = 'I agree — continue →';

  if (error) {
    if (policyGateErr) { policyGateErr.textContent = error.message; policyGateErr.classList.remove('hidden'); }
    return;
  }

  logActivity('policy_agree', { policy_version: POLICY_VERSION, existing_member: true });
  memberRecord = { ...memberRecord, policy_agreed_at: now, policy_version: POLICY_VERSION };
  await enterApp();
});

// ── Submissions check ──────────────────────────────────────────────────────────
// Gate-only: minimal columns that are guaranteed to exist.
async function loadSubs() {
  const [pRes, rRes] = await Promise.all([
    supabase.from('matrimony_profiles')
      .select('id,candidate_name,candidate_gender,marital_status,status,created_at')
      .eq('user_id', currentUser.id)
      .order('created_at', { ascending: true }),
    supabase.from('matrimony_requirements')
      .select('id,seeker_name,seeking_for,status,created_at')
      .eq('user_id', currentUser.id)
      .maybeSingle(),
  ]);
  if (pRes.error) console.error('[loadSubs] profiles error:', pRes.error);
  if (rRes.error) console.error('[loadSubs] requirements error:', rRes.error);
  subs.candidates  = pRes.data  || [];
  subs.requirement = rRes.data  || null;
  // admin notes (e.g. why a profile was returned) come from a function: the column is not readable directly
  const notesRes = await supabase.rpc('matrimony_my_profile_notes');
  let notes = notesRes.data;
  if (notesRes.error) {
    const fb = await supabase.from('matrimony_profiles').select('id,admin_notes').eq('user_id', currentUser.id);
    notes = fb.data || [];
  }
  const nm = {}; (notes || []).forEach(n => { nm[n.id] = n.admin_notes; });
  subs.candidates.forEach(p => { p.admin_notes = nm[p.id] || null; });
  updateSubsBadge();
}

// Detailed load for My Submissions — tries extended columns, falls back gracefully.
async function loadSubsDetailed() {
  // Try with extended columns first (requires matrimony_submissions_migration.sql)
  const [pRes, rRes] = await Promise.all([
    supabase.from('matrimony_profiles')
      .select('id,candidate_name,candidate_gender,marital_status,status,created_at,updated_at,closed_on,admin_feedback,meta,photo_path')
      .eq('user_id', currentUser.id)
      .order('created_at', { ascending: true }),
    supabase.from('matrimony_requirements')
      .select('id,seeker_name,seeking_for,status,created_at,updated_at,closed_on,admin_feedback,meta')
      .eq('user_id', currentUser.id)
      .maybeSingle(),
  ]);

  // If extended columns missing (400), fall back to minimal
  const pData = pRes.error ? subs.candidates : (pRes.data || []);
  const rData = rRes.error ? subs.requirement : (rRes.data || null);

  if (pRes.error) console.warn('[loadSubsDetailed] profiles extended columns missing — using cached minimal data');
  if (rRes.error) console.warn('[loadSubsDetailed] requirements extended columns missing — using cached minimal data');

  subs.candidates  = pData;
  subs.requirement = rData;
  const pm = await signPhotos(pData.map(c => c.photo_path));
  subs.candidates.forEach(c => { c.photo_src = c.photo_path ? (pm[c.photo_path] || '') : ''; });
  updateSubsBadge();
}

// ── Gate render ────────────────────────────────────────────────────────────────
async function renderGate() {
  await loadSubs();

  // ── Revocation notices ──────────────────────────────────────────────────────
  const noticeEl       = document.getElementById('gate-revoke-notice');
  const revokedProfiles = subs.candidates.filter(c => c.status === 'revoked');
  if (noticeEl) {
    if (revokedProfiles.length) {
      noticeEl.style.display = 'block';
      noticeEl.innerHTML = revokedProfiles.map(p => `
        <div style="background:#fef2f2;border:1.5px solid #fca5a5;border-radius:6px;padding:18px 22px;margin-bottom:12px">
          <p style="font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.14em;color:#dc2626;margin:0 0 8px">
            ⚠ Profile returned for correction
          </p>
          <p style="font-size:15px;font-weight:700;color:#1f3a2a;margin:0 0 6px">${esc(p.candidate_name)}</p>
          ${p.admin_notes
            ? `<p style="font-size:13px;color:#746b5f;line-height:1.65;margin:0 0 14px">${esc(p.admin_notes)}</p>`
            : `<p style="font-size:13px;color:#746b5f;margin:0 0 14px">Please review and resubmit this profile with accurate information.</p>`
          }
          <button data-go="candidate"
            style="padding:9px 18px;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:.1em;background:#dc2626;color:#fff;border:none;border-radius:3px;cursor:pointer">
            Fix and resubmit →
          </button>
        </div>`).join('');
    } else {
      noticeEl.style.display = 'none';
      noticeEl.innerHTML = '';
    }
  }

  const first = memberRecord?.full_name?.split(' ')[0] || '';
  if (gateFirstname) gateFirstname.textContent = first ? `, ${first}` : '';

  const candCount = subs.candidates.length;
  const candDone  = candCount > 0;
  const reqDone   = Boolean(subs.requirement);
  const both      = true; // listings are open to every signed-in member

  const doneClass    = 'text-xs font-bold text-green-700 bg-green-50 border border-green-200 px-2 py-0.5 rounded-full';
  const pendingClass = 'text-xs font-bold text-archive-muted border border-archive-line px-2 py-0.5 rounded-full';

  // ── Candidate card ──
  gateCardCand?.classList.toggle('done', candDone);

  if (gateStatusCand) {
    gateStatusCand.textContent = candDone ? `✓ ${candCount} submitted` : 'Not added';
    gateStatusCand.className   = candDone ? doneClass : pendingClass;
  }

  // Name pills
  const pillsEl = document.getElementById('gate-cand-pills');
  if (pillsEl) {
    if (candDone) {
      const shown = subs.candidates.slice(0, 3);
      const extra = subs.candidates.length - 3;
      pillsEl.innerHTML =
        shown.map(c => `<span style="font-size:12px;font-weight:700;padding:3px 10px;background:rgba(31,58,42,.1);border:1px solid rgba(31,58,42,.2);border-radius:999px;color:#1f3a2a;white-space:nowrap">${esc(c.candidate_name || '—')}</span>`).join('') +
        (extra > 0 ? `<span style="font-size:12px;color:#746b5f;padding:3px 6px">+${extra} more</span>` : '');
      pillsEl.style.display = 'flex';
    } else {
      pillsEl.style.display = 'none';
    }
  }

  // Actions inside card
  const actionsEl = document.getElementById('gate-cand-actions');
  if (actionsEl) {
    if (candDone) {
      actionsEl.innerHTML = `
        <div style="display:flex;flex-direction:column;gap:8px;padding-top:12px;border-top:1px solid #e6d9b0;margin-top:4px">
          <button data-go="candidate"
            style="padding:9px 16px;font-size:11px;font-weight:900;letter-spacing:.1em;text-transform:uppercase;background:transparent;border:1.5px solid #1f3a2a;border-radius:3px;cursor:pointer;color:#1f3a2a;text-align:left">
            Manage submissions →
          </button>
          <button data-go="candidate"
            style="padding:8px 14px;font-size:11px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;background:transparent;border:1px dashed #b08840;border-radius:3px;cursor:pointer;color:#b08840;text-align:left">
            ＋ Add another candidate
          </button>
        </div>`;
      if (gateCardCand) { gateCardCand.onclick = null; gateCardCand.style.cursor = 'default'; }
    } else {
      actionsEl.innerHTML = `<span class="text-xs font-black uppercase tracking-[.1em] text-archive-gold" style="margin-top:8px;display:block">Begin →</span>`;
      if (gateCardCand) { gateCardCand.onclick = () => showStage('candidate'); gateCardCand.style.cursor = 'pointer'; }
    }
  }

  // ── Requirement card ──
  gateCardReq?.classList.toggle('done', reqDone);
  if (gateStatusReq)  { gateStatusReq.textContent = reqDone ? '✓ Submitted' : 'Not added'; gateStatusReq.className = reqDone ? doneClass : pendingClass; }
  if (gateCtaReq)     gateCtaReq.textContent = reqDone ? 'Edit submission →' : 'Begin →';
  if (gateCardReq)    gateCardReq.onclick = () => showStage('requirement');

  // ── Unlock bar ──
  gateUnlock?.classList.toggle('ready', both);
  if (gateUnlockIcon) gateUnlockIcon.innerHTML = both
    ? `<svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="#1f3a2a" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l5 5L21 7"/></svg>`
    : `<svg width="26" height="26" viewBox="0 0 26 26" fill="none" stroke="#6b5a3f" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="12" width="14" height="10" rx="2"/><path d="M9 12V9a4 4 0 1 1 8 0v3"/></svg>`;
  if (gateUnlockH)   gateUnlockH.textContent   = 'Listings are open';
  if (gateUnlockSub) gateUnlockSub.textContent  = 'Browse approved profiles, filter by marital status, and shortlist the ones you like.';
  if (btnBrowse) {
    btnBrowse.disabled    = !both;
    btnBrowse.textContent = 'Browse matches →';
    btnBrowse.style.opacity = both ? '1' : '0.4';
    btnBrowse.style.cursor  = both ? 'pointer' : 'not-allowed';
    btnBrowse.onclick = both ? () => openBrowse() : null;
  }

  renderAktBanners();
  showStage('gate');
}

// ── My submissions ─────────────────────────────────────────────────────────────
const STATUS_META = {
  new:       { label: 'Under review',      cls: 'sbadge--new',       kind: 'open'   },
  review:    { label: 'Under review',      cls: 'sbadge--review',    kind: 'open'   },
  approved:  { label: 'Approved & listed', cls: 'sbadge--approved',  kind: 'open'   },
  changes:   { label: 'Needs changes',     cls: 'sbadge--changes',   kind: 'open'   },
  engaged:   { label: 'Engaged',           cls: 'sbadge--engaged',   kind: 'closed' },
  married:   { label: 'Married',           cls: 'sbadge--married',   kind: 'closed' },
  closed:    { label: 'Closed',            cls: 'sbadge--closed',    kind: 'closed' },
  withdrawn: { label: 'Withdrawn',         cls: 'sbadge--withdrawn', kind: 'closed' },
  archived:  { label: 'Archived',          cls: 'sbadge--archived',  kind: 'closed' },
};

let mySubsTab = 'candidates';
let pendingClose = null; // { kind, id }
let pendingCloseReason = null;

async function renderMySubmissions() {
  await loadSubsDetailed();
  showStage('my-submissions');

  const candCt = document.getElementById('mysubs-cand-ct');
  const reqCt  = document.getElementById('mysubs-req-ct');
  if (candCt) candCt.textContent = subs.candidates.length;
  if (reqCt)  reqCt.textContent  = subs.requirement ? 1 : 0;

  // Tab wiring
  document.querySelectorAll('.mysubs-tab').forEach(tab => {
    tab.addEventListener('click', () => {
      mySubsTab = tab.dataset.subtab;
      document.querySelectorAll('.mysubs-tab').forEach(t => t.classList.toggle('mysubs-tab--on', t.dataset.subtab === mySubsTab));
      renderMySubsList();
    });
  });

  renderMySubsList();
}

function renderMySubsList() {
  const listEl = document.getElementById('mysubs-list');
  if (!listEl) return;

  let items = [];
  if (mySubsTab === 'candidates') {
    items = subs.candidates.map(c => ({
      id: c.id, kind: 'candidate',
      title: c.candidate_name,
      subtitle: [c.candidate_gender, cap(normMs(c.marital_status))].filter(Boolean).join(' · '),
      status: c.status || 'new',
      submittedOn: c.created_at, updatedOn: c.updated_at,
      closedOn: c.closed_on, adminFeedback: c.admin_feedback, meta: c.meta,
      photoSrc: c.photo_src || '',
    }));
  } else if (subs.requirement) {
    const r = subs.requirement;
    items = [{
      id: r.id, kind: 'requirement',
      title: r.seeker_name,
      subtitle: r.seeking_for ? `Seeking for ${r.seeking_for}` : 'Match requirement',
      status: r.status || 'new',
      submittedOn: r.created_at, updatedOn: r.updated_at,
      closedOn: r.closed_on, adminFeedback: r.admin_feedback, meta: r.meta,
    }];
  }

  if (!items.length) {
    listEl.innerHTML = `<div style="padding:32px 0;color:#746b5f;font-size:15px">No ${mySubsTab} submitted yet.</div>`;
    return;
  }

  const open   = items.filter(i => (STATUS_META[i.status]||{}).kind !== 'closed');
  const closed = items.filter(i => (STATUS_META[i.status]||{}).kind === 'closed');

  let html = '';
  if (open.length)   html += `<div class="text-xs font-black uppercase tracking-[.12em] text-archive-muted mb-3 mt-1">Active · ${open.length}</div>` + open.map(subRowHtml).join('');
  if (closed.length) html += `<div class="text-xs font-black uppercase tracking-[.12em] text-archive-muted mb-3 mt-6">Closed · ${closed.length}</div>` + closed.map(subRowHtml).join('');

  listEl.innerHTML = html;

  // Wire action buttons
  listEl.querySelectorAll('[data-act]').forEach(btn => {
    const { act, id, kind } = btn.dataset;
    if (act === 'edit')   btn.addEventListener('click', () => showStage(kind === 'candidate' ? 'candidate' : 'requirement'));
    if (act === 'close')  btn.addEventListener('click', () => openCloseModal(kind, id));
    if (act === 'reopen') btn.addEventListener('click', () => doReopen(kind, id));
    if (act === 'photo')  btn.addEventListener('click', () => pickPhotoFor(id));
    if (act === 'visitors') btn.addEventListener('click', () => loadDetail(id));
  });

  // Fill in view / shortlist counts for each of the member's own candidate listings
  listEl.querySelectorAll('[data-sub-stats]').forEach(async el => {
    const { data } = await supabase.rpc('matrimony_profile_visitors', { p_id: el.dataset.subStats });
    if (!data) return;
    const people = (data.visitors || []).length;
    el.textContent = `👁 ${data.views} ${data.views === 1 ? 'view' : 'views'} · ${people} ${people === 1 ? 'visitor' : 'visitors'} · ♥ ${data.shortlists} shortlisted`;
  });
}

function subRowHtml(item) {
  const st       = STATUS_META[item.status] || STATUS_META.new;
  const isClosed = st.kind === 'closed';
  const isChanges= item.status === 'changes';
  const dateStr  = item.submittedOn ? new Date(item.submittedOn).toLocaleDateString('en-IN', { day:'numeric', month:'short', year:'numeric' }) : '';

  return `
  <div class="sub-row${isClosed ? ' sub-row--closed' : ''}">
    <div class="sub-row__top">
      <span class="sbadge ${st.cls}">${st.label}</span>
      <span class="sub-row__dates">Submitted ${esc(dateStr)}</span>
    </div>
    ${item.kind === 'candidate' ? `<div style="display:flex;align-items:center;gap:12px;margin:6px 0 4px">
      ${item.photoSrc ? `<img src="${esc(item.photoSrc)}" alt="" style="width:56px;height:72px;object-fit:cover;object-position:top;border-radius:6px;border:1px solid #e6d9b0"/>` : `<div style="width:56px;height:72px;border-radius:6px;border:1px dashed #d8c9a0;display:flex;align-items:center;justify-content:center;font-size:10px;font-weight:900;letter-spacing:.06em;text-transform:uppercase;color:#a09080;text-align:center">No photo</div>`}
      ${!isClosed ? `<button class="abt abt-ghost" data-act="photo" data-id="${esc(item.id)}" data-kind="candidate">${item.photoSrc ? 'Change photo' : 'Add photo'}</button>` : ''}
    </div>` : ''}
    ${item.kind === 'candidate' ? `<div data-sub-stats="${esc(item.id)}" style="font-size:12px;color:#746b5f;font-weight:700;margin:2px 0 4px"></div>` : ''}
    <div class="sub-row__name">${esc(item.title)}</div>
    <div class="sub-row__sub">${esc(item.subtitle)}</div>
    ${item.adminFeedback ? `<div class="sub-row__fb"><strong>Admin feedback:</strong> ${esc(item.adminFeedback)}</div>` : ''}
    ${item.meta && !item.adminFeedback ? `<div style="font-size:13px;color:#746b5f;margin-top:2px">${esc(item.meta)}</div>` : ''}
    <div class="sub-row__acts">
      ${item.kind === 'candidate' ? `<button class="abt abt-ghost" data-act="visitors" data-id="${esc(item.id)}">Views &amp; visitors</button>` : ''}
      ${!isClosed ? `
        <button class="abt abt-${isChanges?'changes':'ghost'}" data-act="edit" data-id="${esc(item.id)}" data-kind="${esc(item.kind)}">${isChanges?'Edit &amp; resubmit':'Edit'}</button>
        <button class="abt abt-warn" data-act="close" data-id="${esc(item.id)}" data-kind="${esc(item.kind)}">Close listing… ▾</button>
      ` : `
        <button class="abt abt-ghost" data-act="reopen" data-id="${esc(item.id)}" data-kind="${esc(item.kind)}">Re-open</button>
      `}
    </div>
  </div>`;
}

// ── Close modal ────────────────────────────────────────────────────────────────
function openCloseModal(kind, id) {
  pendingClose = { kind, id };
  pendingCloseReason = null;

  const backdrop = document.getElementById('cl-backdrop');
  const reasons  = document.getElementById('cl-reasons');
  const confirmSec = document.getElementById('cl-confirm-section');
  const nextBtn  = document.getElementById('cl-next');
  const noteEl   = document.getElementById('cl-note');

  document.getElementById('cl-h').textContent    = 'Close this listing';
  document.getElementById('cl-body').textContent = 'Choose how you want to close this submission.';
  if (reasons)     reasons.style.display     = '';
  if (confirmSec)  confirmSec.style.display  = 'none';
  if (noteEl)      noteEl.value = '';
  if (nextBtn) { nextBtn.textContent = 'Select a reason'; nextBtn.disabled = true; }

  // Reason buttons
  document.querySelectorAll('.cl-reason').forEach(btn => {
    btn.classList.remove('cl-reason--on');
    btn.onclick = () => {
      document.querySelectorAll('.cl-reason').forEach(b => b.classList.remove('cl-reason--on'));
      btn.classList.add('cl-reason--on');
      pendingCloseReason = btn.dataset.reason;
      if (nextBtn) { nextBtn.textContent = 'Continue →'; nextBtn.disabled = false; }
    };
  });

  // Next / confirm
  if (nextBtn) {
    nextBtn.onclick = async () => {
      if (!pendingCloseReason) return;
      if (reasons && reasons.style.display !== 'none') {
        // Step 1 → Step 2: show confirm section
        const COPY = {
          engaged:   { h: 'MashaAllah — Mark as engaged?',   body: 'This marks the listing as engaged and removes it from the active directory.' },
          married:   { h: 'Alhamdulillah — Mark as married?', body: 'Alhamdulillah. This closes the listing as a successful match.' },
          closed:    { h: 'Close this listing?',              body: 'This closes the listing without specifying an outcome.' },
          withdrawn: { h: 'Withdraw this listing?',           body: 'This takes the listing down immediately. You can re-submit at any time.' },
        };
        const c = COPY[pendingCloseReason] || COPY.closed;
        document.getElementById('cl-confirm-h').textContent    = c.h;
        document.getElementById('cl-confirm-body').textContent = c.body;
        if (reasons)    reasons.style.display    = 'none';
        if (confirmSec) confirmSec.style.display = '';
        nextBtn.textContent = 'Confirm';
        const isPositive = pendingCloseReason === 'engaged' || pendingCloseReason === 'married';
        nextBtn.style.background   = isPositive ? '#1f3a2a' : '#743a32';
        nextBtn.style.borderColor  = isPositive ? '#1f3a2a' : '#743a32';
        return;
      }
      // Step 2 → submit
      await doClose(pendingClose.kind, pendingClose.id, pendingCloseReason, noteEl?.value || '');
    };
  }

  document.getElementById('cl-cancel').onclick = () => { backdrop.style.display = 'none'; };
  backdrop.onclick = e => { if (e.target === backdrop) backdrop.style.display = 'none'; };
  backdrop.style.display = 'flex';
}

async function doClose(kind, id, statusId, note) {
  const table   = kind === 'candidate' ? 'matrimony_profiles' : 'matrimony_requirements';
  const today   = new Date().toISOString().slice(0, 10);
  const ST_META = STATUS_META[statusId] || {};
  const metaStr = note || `Marked ${(ST_META.label || statusId).toLowerCase()} on ${new Date().toLocaleDateString('en-IN', {day:'numeric',month:'long',year:'numeric'})}.`;

  const { error } = await supabase.from(table).update({
    status: statusId, closed_on: today, meta: metaStr,
  }).eq('id', id).eq('user_id', currentUser.id);

  document.getElementById('cl-backdrop').style.display = 'none';

  if (error) { alert('Could not update: ' + error.message); return; }

  // Update local cache
  if (kind === 'candidate') {
    const c = subs.candidates.find(x => x.id === id);
    if (c) { c.status = statusId; c.closed_on = today; c.meta = metaStr; }
  } else if (subs.requirement?.id === id) {
    subs.requirement.status    = statusId;
    subs.requirement.closed_on = today;
    subs.requirement.meta      = metaStr;
  }
  updateSubsBadge();
  renderMySubsList();
}

function pickPhotoFor(profileId) {
  const input = document.createElement('input');
  input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp';
  input.onchange = async () => {
    const file = input.files?.[0];
    if (!file) return;
    const c = subs.candidates.find(x => x.id === profileId);
    try {
      const path = await uploadPhoto(file);
      const { error } = await supabase.from('matrimony_profiles')
        .update({ photo_path: path }).eq('id', profileId).eq('user_id', currentUser.id);
      if (error) { await removePhotoObject(path); throw new Error(error.message); }
      await removePhotoObject(c?.photo_path);
      logActivity('photo_upload', { profile_id: profileId });
      browseData = []; // refresh listings next time
      await loadSubsDetailed();
      renderMySubsList();
    } catch (err) {
      alert('Could not upload the photo: ' + err.message);
    }
  };
  input.click();
}

async function doReopen(kind, id) {
  const table = kind === 'candidate' ? 'matrimony_profiles' : 'matrimony_requirements';
  const { error } = await supabase.from(table).update({
    status: 'review', closed_on: null, meta: 'Re-opened and submitted for review.',
  }).eq('id', id).eq('user_id', currentUser.id);

  if (error) { alert('Could not reopen: ' + error.message); return; }

  if (kind === 'candidate') {
    const c = subs.candidates.find(x => x.id === id);
    if (c) { c.status = 'review'; c.closed_on = null; c.meta = 'Re-opened and submitted for review.'; }
  } else if (subs.requirement?.id === id) {
    subs.requirement.status    = 'review';
    subs.requirement.closed_on = null;
    subs.requirement.meta      = 'Re-opened and submitted for review.';
  }
  updateSubsBadge();
  renderMySubsList();
}

// ── Consent form ───────────────────────────────────────────────────────────────
consentForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const btn = consentForm.querySelector('button[type="submit"]');
  if (consentErr) consentErr.classList.add('hidden');

  // Validate mobile before anything else
  if (!validateMobile(true)) {
    if (mobileNum) mobileNum.focus();
    return;
  }

  // Validate AKT URL format (optional field — only fails if something is typed)
  if (!validateAktUrl(true)) {
    if (aktUrlInput) aktUrlInput.focus();
    return;
  }

  const data = new FormData(consentForm);
  btn.disabled = true; btn.textContent = 'Saving…';

  const payload = {
    user_id:           currentUser.id,
    user_email:        currentUser.email,
    full_name:         str(data, 'full_name'),
    mobile:            str(data, 'mobile'),
    native_location:   str(data, 'native_location'),
    current_location:  str(data, 'current_location'),
    akt_profile_url:   str(data, 'akt_profile_url'),
    policy_agreed_at:  new Date().toISOString(),
    policy_version:    POLICY_VERSION,
  };

  logActivity('policy_agree', { policy_version: POLICY_VERSION });
  const { error } = await supabase.from('matrimony_members').upsert(payload, { onConflict: 'user_id' });

  btn.disabled = false; btn.textContent = 'Continue to next step →';
  if (error) { if (consentErr) { consentErr.textContent = error.message; consentErr.classList.remove('hidden'); } return; }

  const { data: member } = await supabase.from('matrimony_members').select('*').eq('user_id', currentUser.id).maybeSingle();
  memberRecord = member;
  await enterApp();
});

// ── Candidate form ─────────────────────────────────────────────────────────────
candidateForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const btn  = candidateForm.querySelector('button[type="submit"]');
  const data = new FormData(candidateForm);
  btn.disabled = true; btn.textContent = 'Submitting…';
  candErr?.classList.add('hidden'); candOk?.classList.add('hidden');

  // Upload the photo first (if one was chosen)
  let photoPath = null;
  const photoFile = document.getElementById('cand-photo')?.files?.[0];
  if (photoFile) {
    try { photoPath = await uploadPhoto(photoFile); }
    catch (err) {
      btn.disabled = false; btn.textContent = 'Submit candidate details →';
      if (candErr) { candErr.textContent = 'Photo: ' + err.message; candErr.classList.remove('hidden'); }
      return;
    }
  }

  const payload = {
    user_id:                   currentUser.id,
    candidate_name:            str(data, 'candidate_name'),
    dob:                       str(data, 'dob') || null,
    candidate_gender:          str(data, 'candidate_gender'),
    marital_status:            str(data, 'marital_status') || null,
    native_location:           str(data, 'native_location') || null,
    birth_location:            str(data, 'birth_location') || null,
    current_location:          str(data, 'current_location') || null,
    education:                 str(data, 'education') || null,
    profession:                str(data, 'profession') || null,
    family_background:         str(data, 'family_background') || null,
    expectations:              str(data, 'expectations') || null,
    contact_person_name:       str(data, 'contact_person_name'),
    relationship_to_candidate: str(data, 'relationship_to_candidate') || null,
    phone_whatsapp:            str(data, 'phone_whatsapp'),
    akt_profile_url:           str(data, 'akt_profile_url') || null,
    photo_path:                photoPath,
    consent_confirmed:         true,
    status:                    'new',
    published:                 false,
  };

  const { data: inserted, error } = await supabase.from('matrimony_profiles').insert(payload).select('id,candidate_name,candidate_gender,marital_status').single();

  btn.disabled = false; btn.textContent = 'Submit candidate details →';
  if (error) {
    await removePhotoObject(photoPath); // don't leave an orphan upload behind
    if (candErr) { candErr.textContent = error.message; candErr.classList.remove('hidden'); }
    return;
  }

  logActivity('candidate_submit', { name: payload.candidate_name });
  candidateForm.reset();
  const prevEl = document.getElementById('cand-photo-preview'); if (prevEl) prevEl.style.display = 'none';
  if (candOk) { candOk.textContent = 'Candidate profile submitted — returning to dashboard…'; candOk.classList.remove('hidden'); }
  subs.candidates.push(inserted || { id: 'new', candidate_name: payload.candidate_name });
  setTimeout(() => renderGate(), 1200);
});

// ── Requirement form ───────────────────────────────────────────────────────────
requirementForm?.addEventListener('submit', async e => {
  e.preventDefault();
  const btn  = requirementForm.querySelector('button[type="submit"]');
  const data = new FormData(requirementForm);
  btn.disabled = true; btn.textContent = 'Submitting…';
  reqErr?.classList.add('hidden'); reqOk?.classList.add('hidden');

  const payload = {
    user_id:                  currentUser.id,
    seeker_name:              str(data, 'seeker_name'),
    seeking_for:              str(data, 'seeking_for') || null,
    preferred_gender:         str(data, 'preferred_gender') || null,
    preferred_marital_status: str(data, 'preferred_marital_status') || 'any',
    preferred_age_range:      str(data, 'preferred_age_range') || null,
    preferred_location:       str(data, 'preferred_location') || null,
    preferred_education:      str(data, 'preferred_education') || null,
    preferred_occupation:     str(data, 'preferred_occupation') || null,
    notes:                    str(data, 'notes') || null,
    consent_confirmed:        true,
    status:                   'new',
  };

  // Always check DB for an existing row — don't rely on in-memory state
  const { data: existing } = await supabase
    .from('matrimony_requirements')
    .select('id')
    .eq('user_id', currentUser.id)
    .maybeSingle();

  let saveError;
  if (existing?.id) {
    const { error } = await supabase
      .from('matrimony_requirements')
      .update({ ...payload, updated_at: new Date().toISOString() })
      .eq('id', existing.id)
      .eq('user_id', currentUser.id);
    saveError = error;
    if (!error) subs.requirement = { ...(subs.requirement || {}), id: existing.id, seeker_name: payload.seeker_name };
  } else {
    const { data: inserted, error } = await supabase
      .from('matrimony_requirements')
      .insert(payload)
      .select('id,seeker_name,seeking_for,status')
      .single();
    saveError = error;
    if (!error && inserted) subs.requirement = inserted;
  }

  btn.disabled = false; btn.textContent = 'Submit match requirement →';
  if (saveError) {
    console.error('[req submit]', saveError);
    if (reqErr) { reqErr.textContent = saveError.message; reqErr.classList.remove('hidden'); }
    return;
  }

  logActivity('requirement_submit', { seeker_name: payload.seeker_name });
  if (reqOk) { reqOk.textContent = 'Match requirement submitted — returning to dashboard…'; reqOk.classList.remove('hidden'); }
  if (!subs.requirement) subs.requirement = { id: 'new', seeker_name: payload.seeker_name };
  setTimeout(() => renderGate(), 1200);
});

// ── Browse ─────────────────────────────────────────────────────────────────────
async function openBrowse() {
  await refreshMember();
  if (accessState(memberRecord).blocked) { showBlocked(); return; }
  renderAktBanners();
  showStage('browse');
  logActivity('browse_open');

  if (!browseData.length) {
    if (browseGrid) browseGrid.innerHTML = `<div class="bg-archive-paper p-12 text-center text-sm text-archive-muted" style="grid-column:1/-1">Loading listings…</div>`;

    const BROWSE_COLS = 'id,candidate_name,initials,candidate_gender,marital_status,education,profession,native_location,current_location,dob,contact_person_name,relationship_to_candidate,akt_profile_url,akt_verified';
    const fetchProfiles = cols => withTimeout(
      supabase.from('matrimony_profiles').select(cols).eq('status', 'approved').order('created_at', { ascending: false })
    );
    const slPromise = supabase.from('matrimony_shortlists').select('profile_id').eq('user_id', currentUser.id);
    let profileRes = await fetchProfiles(BROWSE_COLS + ',photo_path');
    if (profileRes.error) profileRes = await fetchProfiles(BROWSE_COLS); // photo column not created yet
    const slRes = await slPromise;
    const { data, error } = profileRes;
    shortlistedIds = new Set((slRes.data || []).map(r => r.profile_id));

    if (error) {
      if (browseGrid) browseGrid.innerHTML = `<div class="bg-archive-paper p-12 text-center text-sm text-red-700" style="grid-column:1/-1">${esc(error.message)}</div>`;
      return;
    }
    const photoMap = await signPhotos((data || []).map(p => p.photo_path));

    browseData = (data || []).map(p => ({
      ...p,
      photo_src: p.photo_path ? (photoMap[p.photo_path] || '') : '',
      marital_status: normMs(p.marital_status),
      age: p.dob ? Math.floor((Date.now() - new Date(p.dob).getTime()) / (365.25 * 86400000)) : null,
    }));
  }

  try {
    const { data: cts, error: ce } = await supabase.rpc('matrimony_profile_counts');
    if (!ce && cts) {
      const m = {}; cts.forEach(r => { m[r.profile_id] = r; });
      browseData.forEach(c => { c.counts = m[c.id] || null; });
    }
  } catch (_) {}
  updateCounts();
  renderBrowseGrid();
}

function updateCounts() {
  const cnt = (id, val) => { const e = document.getElementById(id); if (e) e.textContent = val; };
  cnt('cnt-all', browseData.length);
  ['fresh','divorced','widowed','separated'].forEach(s => {
    cnt(`cnt-${s}`, browseData.filter(c => c.marital_status === s).length);
  });
}

function renderBrowseGrid() {
  const list = browseFilter === 'all' ? browseData : browseData.filter(c => c.marital_status === browseFilter);

  if (browseSummary) {
    const label = browseFilter === 'all' ? 'in the community directory' : `· <em style="text-transform:capitalize">${browseFilter}</em>`;
    browseSummary.innerHTML = `<strong>${list.length}</strong> candidates ${label} <span class="text-archive-muted text-xs">· Updated by community admins</span>`;
  }

  if (!list.length) {
    if (browseGrid) browseGrid.innerHTML = `<div class="bg-archive-paper p-12 text-center text-sm text-archive-muted" style="grid-column:1/-1">No listings in this category yet.</div>`;
    return;
  }

  if (browseGrid) browseGrid.innerHTML = list.map(c => {
    const initials  = c.initials || initialsOf(c.candidate_name) || (c.candidate_gender === 'Male' ? 'M' : 'F');
    const ms        = c.marital_status || 'fresh';
    const badgeTxt  = cap(ms);
    const edu       = (c.education || '').split(',')[0].split('(')[0].trim();
    const ageStr    = c.age ? `, ${c.age}` : '';
    const rel       = c.relationship_to_candidate || c.contact_person_name ? (c.relationship_to_candidate || 'Contact') : '';
    const aktBadge = c.akt_verified
      ? `<span class="akt-badge"><svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:10px;height:10px;flex-shrink:0"><path d="M2 5l2 2 4-4"/></svg>AKT Verified</span>`
      : c.akt_profile_url
        ? `<span class="akt-badge" style="background:#fef9ec;color:#92701a;border-color:#e8d48a">⏳ AKT Pending</span>`
        : '';
    const slOn = shortlistedIds.has(c.id);
    const heartSvg = (on) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="${on?'#c07060':'none'}" stroke="${on?'#c07060':'#746b5f'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`;
    const ico = (d) => `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
    const eye  = ico('<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/><circle cx="12" cy="12" r="3"/>');
    const heart= ico('<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/>');
    const chat = ico('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>');
    const ver = c.akt_verified
      ? `<span class="c2-ver"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><path d="M8 12l3 3 5-6"/></svg>AKT verified</span>`
      : c.akt_profile_url ? `<span class="c2-pend">⏳ AKT pending</span>` : '';
    const lives  = c.current_location || c.city || '';
    const rows = [
      edu ? ['Education', edu] : null,
      lives ? ['Lives in', lives] : null,
      c.native_location ? ['Native', c.native_location] : null,
      rel ? ['Posted by', `${rel}, verified`] : null,
    ].filter(Boolean).map(([k, v]) => `<div class="c2-row"><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('');
    const ct = c.counts;
    return `
    <article class="cand-card c2" onclick="window.__openDetail('${esc(c.id)}')">
      <div class="c2-top">
        ${c.photo_src
          ? `<img class="c2-img" src="${esc(c.photo_src)}" alt="Photo of ${esc(c.candidate_name || 'candidate')}" loading="lazy"/>`
          : `<div class="c2-av">${esc(initials)}</div>`}
        <div style="min-width:0">
          <h3 class="c2-name">${esc(c.candidate_name || initials)}</h3>
          <div class="c2-sub">${c.age ? `${c.age} yrs, ` : ''}${esc(c.candidate_gender || '')}</div>
          <div class="c2-tags"><span class="c2-tag c2-tag-${esc(ms)}">${esc(badgeTxt)}</span>${ver}</div>
        </div>
      </div>
      <div class="c2-occ">${esc(c.profession || '')}</div>
      <dl class="c2-rows" style="margin-bottom:0">${rows}</dl>
      <div class="c2-foot">
        <div class="c2-stats-wrap">${ct ? `<div class="c2-stats"><span title="Profile views">${eye}${Number(ct.views)}</span><span title="Shortlisted by">${heart}${Number(ct.shortlists)}</span><span title="WhatsApp contact clicks">${chat}${Number(ct.whatsapp)}</span></div><div class="c2-hint">views · shortlisted · contacted</div>` : ''}</div>
        <button class="heart-btn${slOn ? ' heart-btn--on' : ''}" data-sl="${esc(c.id)}"
          onclick="event.stopPropagation();window.__toggleShortlist('${esc(c.id)}')"
          title="${slOn ? 'Remove from shortlist' : 'Save to shortlist'}" type="button">${heartSvg(slOn)}</button>
        <button class="c2-btn" type="button">View profile</button>
      </div>
    </article>`;
  }).join('');
}

// Filter pills
browseFilters?.addEventListener('click', e => {
  const pill = e.target.closest('[data-filter]');
  if (!pill) return;
  browseFilter = pill.dataset.filter;
  document.querySelectorAll('#browse-filters .m-pill').forEach(p => p.classList.toggle('on', p.dataset.filter === browseFilter));
  renderBrowseGrid();
});

window.__openDetail = (id) => { loadDetail(id); };

window.__toggleShortlist = async (profileId) => {
  const btn = browseGrid?.querySelector(`[data-sl="${profileId}"]`);
  const wasOn = shortlistedIds.has(profileId);
  // Optimistic UI
  if (wasOn) { shortlistedIds.delete(profileId); } else { shortlistedIds.add(profileId); }
  const nowOn = !wasOn;
  if (btn) {
    btn.classList.toggle('heart-btn--on', nowOn);
    btn.title = nowOn ? 'Remove from shortlist' : 'Save to shortlist';
    btn.innerHTML = `<svg width="18" height="18" viewBox="0 0 24 24" fill="${nowOn?'#c07060':'none'}" stroke="${nowOn?'#c07060':'#746b5f'}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>`;
  }
  if (wasOn) {
    logActivity('shortlist_remove', { profile_id: profileId, candidate_name: browseData.find(x => x.id === profileId)?.candidate_name || null });
    await supabase.from('matrimony_shortlists').delete().eq('user_id', currentUser.id).eq('profile_id', profileId);
  } else {
    logActivity('shortlist_add', { profile_id: profileId, candidate_name: browseData.find(x => x.id === profileId)?.candidate_name || null });
    await supabase.from('matrimony_shortlists').insert({ user_id: currentUser.id, profile_id: profileId });
  }
};

// ── Detail ─────────────────────────────────────────────────────────────────────
let currentAudit = null, currentRevealId = null, currentRevealLegacyPhone = null;
// Sidebar actions: the AKT link click is logged from the browser; the WhatsApp button asks the
// server for the number (the server records the click and refuses blocked members).
detailSidebar?.addEventListener('click', async e => {
  const a = e.target.closest('[data-audit]');
  if (a && currentAudit) { logActivity(a.dataset.audit, { ...currentAudit, target: a.getAttribute('href') }); return; }
  const btn = e.target.closest('[data-reveal]');
  if (!btn || !currentRevealId) return;
  const win = window.open('', '_blank');   // opened now so the popup is not blocked
  btn.disabled = true;
  try {
    let phone = currentRevealLegacyPhone;
    if (phone) { logActivity('whatsapp_click', currentAudit || {}); }
    else {
      const { data, error } = await supabase.rpc('matrimony_reveal_contact', { p_id: currentRevealId });
      if (error) throw new Error(/rate_limited/.test(error.message) ? 'You have opened many contacts in a short time. Please try again later.' : 'Contact could not be opened. Please try again.');
      phone = data;
    }
    const num = String(phone || '').replace(/\D/g, '');
    if (!num) throw new Error('No contact number available.');
    if (win) { win.opener = null; win.location.href = `https://wa.me/${num}`; }
  } catch (err) {
    if (win) win.close();
    alert(err.message);
  } finally { btn.disabled = false; }
});

async function loadDetail(profileId) {
  showStage('detail');
  if (detailHeroBody) detailHeroBody.innerHTML = `<p class="text-sm text-archive-paper/60">Loading…</p>`;
  if (detailMain)    detailMain.innerHTML    = '';
  if (detailSidebar) detailSidebar.innerHTML = '';

  // The server function records who opened the profile (audit) and hides the raw phone number.
  let c = null, error = null, serverAudited = true;
  const rpc = await supabase.rpc('matrimony_open_profile', { p_id: profileId });
  if (rpc.error && /matrimony_open_profile|PGRST202|schema cache/i.test(`${rpc.error.code} ${rpc.error.message}`)) {
    // SQL step 1 not run yet: old behaviour (client-side audit)
    serverAudited = false;
    const old = await supabase.from('matrimony_profiles').select('*').eq('id', profileId).eq('status', 'approved').single();
    c = old.data; error = old.error;
    if (c) { c.phone_masked = c.phone_whatsapp ? maskPhone(c.phone_whatsapp) : null; c.has_phone = !!c.phone_whatsapp; }
  } else {
    c = rpc.data; error = rpc.error;
  }
  if (!c) error = error || { message: 'not found' };

  if (error || !c) {
    if (detailHeroBody) detailHeroBody.innerHTML = `<p class="text-archive-paper">Profile not found.</p>`;
    return;
  }

  const age      = c.dob ? Math.floor((Date.now() - new Date(c.dob).getTime()) / (365.25 * 86400000)) : null;
  const initials = c.initials || initialsOf(c.candidate_name) || (c.candidate_gender === 'Male' ? 'M' : 'F');
  const ms       = normMs(c.marital_status);
  const badgeCls = `mbadge mbadge-${ms}`;
  const badgeTxt = cap(ms);
  const dobLabel = c.dob ? new Date(c.dob + 'T00:00:00').toLocaleDateString('en-IN', { day:'numeric', month:'long', year:'numeric' }) : '';

  const heroPhoto = c.photo_path ? (await signPhotos([c.photo_path]))[c.photo_path] : '';
  if (detailHeroBody) detailHeroBody.innerHTML = `
    <div style="display:flex;align-items:flex-start;gap:24px;flex-wrap:wrap">
      ${heroPhoto
        ? `<img src="${esc(heroPhoto)}" alt="Photo of ${esc(c.candidate_name || 'candidate')}" style="width:140px;height:180px;object-fit:cover;object-position:top;border-radius:8px;border:2px solid rgba(234,215,162,.5);background:#f3ead8"/>`
        : `<div class="m-avatar m-avatar--lg">${esc(initials)}</div>`}
      <div>
        <h1 class="font-display text-3xl font-bold text-white">${esc(c.candidate_name || initials)}</h1>
        <p class="mt-1 text-sm font-bold text-archive-goldSoft">${esc(c.candidate_gender || '')}${age ? `, ${age} years` : ''}</p>
        ${c.profession ? `<p class="mt-1 text-archive-paper/80">${esc(c.profession)}</p>` : ''}
        <div class="mt-3 flex items-center gap-3 flex-wrap">
          <span class="${badgeCls}">${badgeTxt}</span>
          ${c.akt_verified
            ? `<a href="${esc(c.akt_profile_url)}" target="_blank" rel="noopener" class="akt-badge" style="text-decoration:none"><svg viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:10px;height:10px;flex-shrink:0"><path d="M2 5l2 2 4-4"/></svg>AKT Verified</a>`
            : c.akt_profile_url
              ? `<span class="akt-badge" style="background:#fef9ec;color:#92701a;border-color:#e8d48a">⏳ AKT Pending Verification</span>`
              : ''}
          ${c.current_location ? `<span class="text-sm text-archive-paper/60">${esc(c.current_location)}</span>` : ''}
        </div>
      </div>
    </div>`;

  // Build main sections
  function detailSec(title, rows) {
    const filtered = rows.filter(([, v]) => v);
    if (!filtered.length) return '';
    return `
      <div style="border-top:1px solid #e6d9b0;padding-top:20px;margin-top:8px">
        <h3 class="text-xs font-black uppercase tracking-[.14em] text-archive-gold mb-3">${title}</h3>
        <dl>${filtered.map(([k, v]) => `<div class="detail-row"><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
      </div>`;
  }

  if (detailMain) detailMain.innerHTML = `
    <div>
      ${detailSec('Personal', [
        ['Name', esc(c.candidate_name)],
        ['Date of birth', dobLabel],
        ['Age', age ? `${age} years` : ''],
        ['Gender', c.candidate_gender],
        ['Marital status', badgeTxt],
      ])}
      ${detailSec('Locations', [
        ['Native place', c.native_location],
        ['Birth place', c.birth_location],
        ['Current place', c.current_location || c.city],
      ])}
      ${detailSec('Education & occupation', [
        ['Education', c.education],
        ['Occupation', c.profession],
      ])}
      ${c.family_background ? `<div style="border-top:1px solid #e6d9b0;padding-top:20px;margin-top:8px"><h3 class="text-xs font-black uppercase tracking-[.14em] text-archive-gold mb-3">Family background</h3><p class="text-sm leading-7 text-archive-muted">${esc(c.family_background)}</p></div>` : ''}
      ${c.expectations ? `<div style="border-top:1px solid #e6d9b0;padding-top:20px;margin-top:8px"><h3 class="text-xs font-black uppercase tracking-[.14em] text-archive-gold mb-3">Expectations</h3><p class="text-sm leading-7 text-archive-muted">${esc(c.expectations)}</p></div>` : ''}
    </div>`;

  // Audit trail: who opened which profile, and the contact number that was made available
  currentAudit = { profile_id: c.id, candidate_name: c.candidate_name || null, contact_person: c.contact_person_name || null, candidate_phone: c.phone_whatsapp || null };
  if (!serverAudited) logActivity('profile_view', currentAudit);
  currentRevealId = c.id;
  currentRevealLegacyPhone = serverAudited ? null : (c.phone_whatsapp || null);

  if (currentUser && c.user_id === currentUser.id) loadVisitors(c.id);

  if (detailSidebar) detailSidebar.innerHTML = `
    <div class="border border-archive-line bg-white p-5 shadow-soft flex flex-col gap-4">
      <p class="text-xs font-black uppercase tracking-[.14em] text-archive-gold">Candidate contact</p>
      ${c.contact_person_name ? `<div class="text-sm"><span class="block text-xs text-archive-muted mb-0.5">Contact person</span><strong>${esc(c.contact_person_name)}</strong></div>` : ''}
      ${c.relationship_to_candidate ? `<div class="text-sm"><span class="block text-xs text-archive-muted mb-0.5">Relationship</span>${esc(c.relationship_to_candidate)}</div>` : ''}
      ${c.has_phone ? `<div class="text-sm"><span class="block text-xs text-archive-muted mb-0.5">Mobile / WhatsApp</span><span style="font-family:monospace">${esc(c.phone_masked || '')}</span></div>` : ''}
      ${c.akt_profile_url ? `<div class="text-sm"><span class="block text-xs text-archive-muted mb-0.5">AKT profile</span><a href="${esc(c.akt_profile_url)}" data-audit="akt_profile_click" target="_blank" class="text-archive-gold underline underline-offset-2 text-xs break-all">${esc(c.akt_profile_url)}</a></div>` : ''}
      ${c.has_phone ? `<button type="button" data-reveal class="m-btn m-btn-primary" style="justify-content:center">Contact on WhatsApp →</button>
      <p class="text-xs text-archive-muted" style="line-height:1.5;margin:0">For safety, profile views and contact requests are recorded. The person who posted this profile can see your name, mobile, email and places.</p>` : ''}
    </div>`;
}

// ── Owner-only: who visited my profile ─────────────────────────────────────────
async function loadVisitors(profileId) {
  if (!detailMain) return;
  const box = document.createElement('div');
  box.id = 'visitors-box';
  box.style.cssText = 'border-top:1px solid #e6d9b0;padding-top:20px;margin-top:24px';
  box.innerHTML = '<h3 class="text-xs font-black uppercase tracking-[.14em] text-archive-gold mb-3">Who visited your profile</h3><p class="text-sm text-archive-muted">Loading…</p>';
  detailMain.appendChild(box);
  const { data, error } = await supabase.rpc('matrimony_profile_visitors', { p_id: profileId });
  if (error || !data) { box.remove(); return; }
  const fmt = t => new Date(t).toLocaleString('en-IN', { day:'numeric', month:'short', year:'numeric', hour:'numeric', minute:'2-digit' });
  const list = data.visitors || [];
  const head = `<h3 class="text-xs font-black uppercase tracking-[.14em] text-archive-gold mb-3">Who visited your profile</h3>
    <p class="text-sm" style="margin:0 0 12px"><strong>${data.views}</strong> ${data.views === 1 ? 'view' : 'views'} · <strong>${list.length}</strong> ${list.length === 1 ? 'person' : 'people'} · <strong>${data.shortlists}</strong> shortlisted</p>
    <p class="text-xs text-archive-muted" style="margin:0 0 14px;line-height:1.5;font-weight:700">Only you can see this. Please use these details respectfully and only to respond to genuine interest.</p>`;
  if (!list.length) { box.innerHTML = head + '<p class="text-sm text-archive-muted">No one has viewed this profile yet.</p>'; return; }
  const th = 'text-align:left;padding:8px 10px;font-size:11px;font-weight:900;letter-spacing:.08em;text-transform:uppercase;color:#b08840;border-bottom:1px solid #e6d9b0;white-space:nowrap';
  const td = 'padding:10px;vertical-align:top;border-bottom:1px solid #f0e6c8;font-size:13px';
  box.innerHTML = head + `<div style="overflow-x:auto;border:1px solid #e6d9b0;border-radius:8px;background:#fffdf7">
    <table style="width:100%;border-collapse:collapse;min-width:760px">
      <thead><tr>
        <th style="${th}">Name</th><th style="${th}">Mobile</th><th style="${th}">Email</th>
        <th style="${th}">Native place</th><th style="${th}">Current place</th>
        <th style="${th};text-align:right">Visits</th><th style="${th}">Last visit</th>
      </tr></thead>
      <tbody>${list.map(v => `<tr>
        <td style="${td};font-weight:700">${esc(v.name || 'Member')}</td>
        <td style="${td};font-family:monospace;white-space:nowrap">${esc(v.mobile || '—')}</td>
        <td style="${td};word-break:break-all">${esc(v.email || '—')}</td>
        <td style="${td}">${esc(v.native_place || '—')}</td>
        <td style="${td}">${esc(v.current_place || '—')}</td>
        <td style="${td};text-align:right">${v.visits}</td>
        <td style="${td};white-space:nowrap">${esc(fmt(v.last_visit))}
          ${v.visits > 1 ? `<details style="margin-top:4px"><summary style="cursor:pointer;color:#746b5f;font-size:11px">All visits</summary><div style="font-size:11px;line-height:1.6;margin-top:3px">${(v.times || []).map(t => esc(fmt(t))).join('<br>')}</div></details>` : ''}
        </td></tr>`).join('')}</tbody>
    </table></div>`;
}

// ── Candidate photos (private bucket, signed links for signed-in members) ──────
const PHOTO_BUCKET = 'matrimony-photos';

// Resize in the browser (longest side 1200px, JPEG) so uploads stay small
async function shrinkPhoto(file) {
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error('Please choose a JPG, PNG or WebP picture.');
  if (file.size > 20 * 1024 * 1024) throw new Error('That picture is too large (over 20 MB). Please choose a smaller one.');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bmp) throw new Error('This file is not a picture the browser can read.');
  const scale = Math.min(1, 1200 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width  = Math.max(1, Math.round(bmp.width * scale));
  c.height = Math.max(1, Math.round(bmp.height * scale));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
  if (!blob) throw new Error('Could not process that picture.');
  return blob;
}

async function uploadPhoto(file) {
  const blob = await shrinkPhoto(file);
  const rand = Math.random().toString(36).slice(2, 8);
  const path = `${currentUser.id}/${Date.now()}-${rand}.jpg`;
  const { error } = await supabase.storage.from(PHOTO_BUCKET).upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw new Error(error.message);
  return path;
}

async function removePhotoObject(path) {
  if (!path) return;
  try { await supabase.storage.from(PHOTO_BUCKET).remove([path]); } catch (_) {}
}

// Returns { path: signedUrl } for every path given (6-hour links)
async function signPhotos(paths) {
  const list = [...new Set((paths || []).filter(Boolean))];
  if (!list.length) return {};
  const { data, error } = await supabase.storage.from(PHOTO_BUCKET).createSignedUrls(list, 6 * 3600);
  if (error || !data) return {};
  const map = {};
  data.forEach(d => { if (d.signedUrl) map[d.path] = d.signedUrl; });
  return map;
}

// Preview under the candidate form's file input
document.getElementById('cand-photo')?.addEventListener('change', e => {
  const f = e.target.files?.[0];
  const prev = document.getElementById('cand-photo-preview');
  const err  = document.getElementById('cand-photo-err');
  if (err) err.classList.add('hidden');
  if (!f) { if (prev) prev.style.display = 'none'; return; }
  if (!/^image\/(jpeg|png|webp)$/i.test(f.type)) {
    if (err) { err.textContent = 'Please choose a JPG, PNG or WebP picture.'; err.classList.remove('hidden'); }
    e.target.value = ''; if (prev) prev.style.display = 'none'; return;
  }
  if (prev) { prev.src = URL.createObjectURL(f); prev.style.display = 'block'; }
});

// ── Utilities ──────────────────────────────────────────────────────────────────
function str(fd, k) { return String(fd.get(k) || '').trim(); }
function esc(v)  { return String(v || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function initialsOf(name) { return String(name || '').split(/\s+/).filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase(); }
function cap(s)  { return s ? s.charAt(0).toUpperCase() + s.slice(1) : ''; }
function maskPhone(p) {
  const s = String(p);
  return s.length <= 5 ? s : s.slice(0, 3) + '•'.repeat(Math.max(s.length - 6, 2)) + s.slice(-3);
}
// Normalise legacy marital_status values → canonical set used by CSS + filters
function normMs(v) {
  const s = (v || '').toLowerCase().trim();
  if (!s || s === 'never married' || s === 'unmarried' || s === 'single') return 'fresh';
  if (s === 'divorced') return 'divorced';
  if (s === 'widowed')  return 'widowed';
  if (s === 'separated') return 'separated';
  return s || 'fresh';
}

})();
