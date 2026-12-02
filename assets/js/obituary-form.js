// The "post an obituary" / "edit my obituary" form, and the confirmation screen
// with the ready-to-send WhatsApp message.
//
// Not stored anywhere but the poster's own browser: the residence address and the
// condolence phone numbers. They are used only to build the WhatsApp message.

import { rpc, clientId, esc } from './rpc.js';
import { createSupabaseClient, withTimeout } from './supabase-config.js';
import { buildMessage, whatsappLink, todayIst, addDays, weekdayName, isFriday, relationPhrase } from './obituary-message.js';

const TOKENS_KEY  = 'ib_obit_tokens';    // { [id]: editToken }   (this device only)
const PRIVATE_KEY = 'ib_obit_private';   // { [id]: {address, contacts} }   (this device only)

function readMap(key) { try { return JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch { return {}; } }
function writeMap(key, map) { try { localStorage.setItem(key, JSON.stringify(map)); } catch { /* private mode */ } }
export function getEditToken(id) { return readMap(TOKENS_KEY)[id] || ''; }
function saveEditToken(id, token) { const m = readMap(TOKENS_KEY); m[id] = token; writeMap(TOKENS_KEY, m); }
function loadPrivate(id) { return readMap(PRIVATE_KEY)[id] || { address: '', contacts: [] }; }
function savePrivate(id, priv) { const m = readMap(PRIVATE_KEY); m[id] = priv; writeMap(PRIVATE_KEY, m); }
function forgetObituary(id) {
  const t = readMap(TOKENS_KEY); delete t[id]; writeMap(TOKENS_KEY, t);
  const p = readMap(PRIVATE_KEY); delete p[id]; writeMap(PRIVATE_KEY, p);
}

const INPUT  = 'w-full border border-archive-line bg-white px-3 py-2 text-sm text-archive-ink focus:border-archive-green focus:outline-none';
const LABEL  = 'grid gap-1.5 text-sm font-bold text-archive-muted';
const HINT   = 'text-xs font-normal text-archive-muted';
const CHIP   = 'border border-archive-line bg-white px-3 py-1.5 text-xs font-bold text-archive-muted hover:border-archive-green hover:text-archive-green';
const PRIMARY = 'bg-archive-green px-6 py-3 text-sm font-black uppercase tracking-[0.12em] text-archive-cream hover:bg-archive-gold hover:text-archive-ink disabled:opacity-50';
const SECONDARY = 'border border-archive-green px-5 py-2.5 text-xs font-black uppercase tracking-[0.12em] text-archive-green hover:bg-archive-green hover:text-archive-cream';
const CARD   = 'grid gap-5 border border-archive-line bg-white p-5';
const LEGEND = 'text-xs font-black uppercase tracking-[0.16em] text-archive-gold';
const SUB    = 'text-sm font-bold text-archive-ink';

const TIMING_CHIPS = ['after Fajr Namaaz', 'after Zohar Namaaz', 'after Asr Namaaz', 'after Maghrib Namaaz', 'after Isha Namaaz'];
const BURIAL_CHIPS = ['at the same place', 'in the adjoining Qabristan'];
// Placeholders that show people how to fill the family lines.
const NAME_EXAMPLES = ['Late Abdul Qadir', 'Saif Qadir (Bunty)', 'Abdul Rashid'];
// Relations offered for each gender; anything else is typed under "Other".
const RELATIONS = {
  male:   ['son of', 'father of', 'brother of', 'husband of'],
  female: ['daughter of', 'mother of', 'wife of', 'sister of'],
};
const OTHER = '__other';

function relOptionsHtml(gender, current) {
  const list = RELATIONS[gender] || [];
  const known = list.find(o => o === current.toLowerCase());
  const chosen = known || (current ? OTHER : '');
  const opt = (value, text) => `<option value="${value}"${value === chosen ? ' selected' : ''}>${text}</option>`;
  return opt('', list.length ? 'Choose relation…' : 'First choose Male / Female')
    + list.map(o => opt(o, o)).join('')
    + opt(OTHER, 'Other (type it)…');
}
const rowLabel = (row) => {
  const v = row.querySelector('[data-rel-select]').value;
  return v === OTHER ? row.querySelector('[data-rel-other]').value.trim() : v;
};
const showOther = (row) => row.querySelector('[data-rel-other]')
  .classList.toggle('hidden', row.querySelector('[data-rel-select]').value !== OTHER);

/** Gender changed: offer that gender's relations, keeping anything typed under "Other". */
function refreshRelations(root, gender) {
  const standard = [...RELATIONS.male, ...RELATIONS.female];
  root.querySelectorAll('[data-rel-row]').forEach(row => {
    let current = rowLabel(row);
    // "son of" no longer applies once Female is chosen, so ask again.
    if (standard.includes(current) && !(RELATIONS[gender] || []).includes(current)) current = '';
    const keepOther = !current && row.querySelector('[data-rel-select]').value === OTHER;
    const select = row.querySelector('[data-rel-select]');
    select.innerHTML = relOptionsHtml(gender, current);
    if (keepOther) select.value = OTHER;
    row.querySelector('[data-rel-other]').value = select.value === OTHER ? current : '';
    showOther(row);
  });
}

function relRowHtml(r = {}, i = 0, gender = '') {
  const phN = NAME_EXAMPLES[Math.min(i, NAME_EXAMPLES.length - 1)];
  // Older records stored a keyword and a "late" flag, or free text such as "s/o".
  const label = relationPhrase({ label: r.label, rel: r.rel, name: '' });
  const name  = r.late && r.name && !/^late\s/i.test(r.name) ? `Late ${r.name}` : (r.name || '');
  const isOther = label && !(RELATIONS[gender] || []).includes(label.toLowerCase());
  return `<div data-rel-row class="grid grid-cols-[1fr_auto] items-start gap-2 sm:grid-cols-[190px_1fr_auto]">
    <div class="col-span-2 grid gap-2 sm:col-span-1">
      <select data-rel-select class="${INPUT}" aria-label="Relation">${relOptionsHtml(gender, label)}</select>
      <input data-rel-other type="text" maxlength="40" class="${INPUT}${isOther ? '' : ' hidden'}" placeholder="e.g. grandson of" aria-label="Type the relation" value="${esc(isOther ? label : '')}"/>
    </div>
    <input data-rel-name type="text" maxlength="80" class="${INPUT}" placeholder="e.g. ${esc(phN)}" aria-label="Name" value="${esc(name)}"/>
    <button type="button" data-remove-row class="py-2.5 text-xs font-bold text-archive-muted underline hover:text-archive-green" aria-label="Remove">Remove</button>
  </div>`;
}
function contactRowHtml(c = {}) {
  return `<div data-contact-row class="grid grid-cols-[1fr_1fr_auto] items-center gap-2">
    <input type="text" maxlength="60" class="${INPUT}" placeholder="Name" aria-label="Contact name" value="${esc(c.name || '')}"/>
    <input type="tel" maxlength="20" class="${INPUT}" placeholder="Mobile number" aria-label="Contact mobile number" value="${esc(c.number || '')}"/>
    <button type="button" data-remove-row class="text-xs font-bold text-archive-muted underline hover:text-archive-green" aria-label="Remove">Remove</button>
  </div>`;
}

// An admin correcting someone else's notice uses their admin sign-in (same
// browser) instead of the poster's private edit link.
async function adminLoad(id) {
  try {
    const sb = await createSupabaseClient();
    const { data } = await withTimeout(sb.from('obituaries').select('*').eq('id', id).maybeSingle());
    return data;                       // null unless signed in as an active admin
  } catch { return null; }
}
async function adminSave(id, pub) {
  const sb = await createSupabaseClient();
  const { error } = await withTimeout(sb.rpc('admin_update_obituary', { p_id: id, p_data: pub }));
  if (!error) return;
  if (error.code === 'PGRST202') throw new Error('Admin editing is not set up yet: run supabase/obituaries_admin_edit.sql.');
  throw new Error(error.code === 'P0001' ? error.message : 'Could not save. Please sign in to the admin page again and retry.');
}

function formHtml(v, priv, mode, admin) {
  const today = todayIst();
  const rels = (v.relations && v.relations.length) ? v.relations : [{}];
  const contacts = (priv.contacts && priv.contacts.length) ? priv.contacts : [{}];
  const leaves = v.leaves_from_kind || 'none';
  return `
  <form data-obit-form class="grid gap-6" novalidate>
    ${admin ? `<p class="border-l-4 border-archive-gold bg-archive-paper p-4 text-sm leading-6 text-archive-ink"><strong>Editing as admin.</strong> The street address and condolence phone numbers are never stored on the website, so those boxes are empty. The poster’s own details stay as they are.</p>` : ''}
    <fieldset class="${CARD}">
      <legend class="${LEGEND} px-1">About the person</legend>
      <div class="grid gap-4 sm:grid-cols-[140px_1fr]">
        <label class="${LABEL}">Title
          <input name="honorific" list="obit-titles" maxlength="20" class="${INPUT}" placeholder="Haji, Begum, Dr…" value="${esc(v.honorific || '')}"/>
          <datalist id="obit-titles"><option>Haji</option><option>Hafiz</option><option>Maulana</option><option>Dr.</option><option>Begum</option><option>Janab</option><option>Mohtarma</option></datalist>
        </label>
        <label class="${LABEL}">Full name *
          <input name="name" maxlength="80" class="${INPUT}" required placeholder="e.g. Shahzad Ahmed" value="${esc(v.name || '')}"/>
        </label>
      </div>
      <p class="${HINT} -mt-2">Only the person’s own name here. Add “son of”, “wife of” and so on under Family below. If the family does not wish to share a woman’s name, write for example “Wife of Abdul Qadir” and leave that line out of Family.</p>
      <div class="flex flex-wrap items-center gap-5 text-sm font-bold text-archive-muted">
        <span>Gender *</span>
        <label class="flex items-center gap-2"><input type="radio" name="gender" value="male"${v.gender === 'male' ? ' checked' : ''}/> Male</label>
        <label class="flex items-center gap-2"><input type="radio" name="gender" value="female"${v.gender === 'female' ? ' checked' : ''}/> Female</label>
        <label class="flex items-center gap-2 font-bold">Age <input name="age" type="number" min="0" max="130" class="${INPUT} w-20" value="${esc(v.age ?? '')}"/></label>
      </div>
      <div class="grid gap-2">
        <p class="${SUB}">Family</p>
        <p class="${HINT}"><strong>One relation on each line.</strong> Choose the relation, then type the name. Example: <em>wife of</em> Late Abdul Qadir · <em>mother of</em> Saif Qadir (Bunty). For any other relation choose “Other” and type it, such as <em>grandson of</em>. Put “Late” before the name if that person has passed away.</p>
        <div data-rel-rows class="grid gap-2">${rels.map((r, i) => relRowHtml(r, i, v.gender)).join('')}</div>
        <button type="button" data-add-rel class="${CHIP} justify-self-start">+ Add another</button>
      </div>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="${LABEL}">City * <span class="${HINT}">(“Demise in …”)</span>
          <input name="city" maxlength="60" class="${INPUT}" required value="${esc(v.city || '')}"/>
        </label>
        <label class="${LABEL}">Area / locality
          <input name="residence_area" maxlength="60" class="${INPUT}" placeholder="e.g. Defence Colony" value="${esc(v.residence_area || '')}"/>
        </label>
        <label class="${LABEL}">Native place <span class="${HINT}">(optional)</span>
          <input name="native_place" maxlength="60" class="${INPUT}" placeholder="e.g. Lar, Rasra" value="${esc(v.native_place || '')}"/>
        </label>
        <label class="${LABEL}">Date of passing *
          <span class="flex items-center gap-3">
            <input name="passed_on" type="date" class="${INPUT}" min="${addDays(today, -30)}" max="${addDays(today, 1)}" required value="${esc(v.passed_on || today)}"/>
            <span data-weekday-passed class="shrink-0 text-xs font-bold text-archive-gold"></span>
          </span>
        </label>
      </div>
    </fieldset>

    <fieldset class="${CARD}">
      <legend class="${LEGEND} px-1">Janaza and burial</legend>

      <div class="grid gap-2">
        <p class="${SUB}">Janaza leaves from</p>
        <div class="flex flex-wrap items-center gap-5 text-sm font-bold text-archive-muted">
          <label class="flex items-center gap-2"><input type="radio" name="leaves_kind" value="none"${leaves === 'none' ? ' checked' : ''}/> Not mentioned</label>
          <label class="flex items-center gap-2"><input type="radio" name="leaves_kind" value="residence"${leaves === 'residence' ? ' checked' : ''}/> The residence</label>
          <label class="flex items-center gap-2"><input type="radio" name="leaves_kind" value="other"${leaves === 'other' ? ' checked' : ''}/> Somewhere else</label>
        </div>
        <div data-leaves-details class="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <input name="address" data-leaves-address maxlength="200" class="${INPUT}" placeholder="Residence address, e.g. 488-D Defence Colony" aria-label="Residence address" value="${esc(priv.address || '')}"/>
          <input name="leaves_other" data-leaves-other maxlength="120" class="${INPUT}" placeholder="Where, e.g. the hospital" aria-label="Where the janaza leaves from" value="${esc(v.leaves_from_other || '')}"/>
          <input name="leaves_time" maxlength="40" class="${INPUT}" placeholder="Time, e.g. 12:30 PM" aria-label="Time the janaza leaves" value="${esc(v.leaves_from_time || '')}"/>
        </div>
      </div>

      <label class="${LABEL}">Janaza Namaaz place <span class="${HINT}">Only the place. Time and burial have their own boxes below.</span>
        <input name="janaza_place" maxlength="120" class="${INPUT}" placeholder="e.g. Sola Aana Masjid" value="${esc(v.janaza_place || '')}"/>
      </label>

      <div class="grid gap-3">
        <p class="${SUB}">Janaza Namaaz time</p>
        <div class="flex flex-wrap items-center gap-3">
          <input name="janaza_date" type="date" class="${INPUT} w-auto" aria-label="Janaza date" value="${esc(v.janaza_date || '')}"/>
          <span data-weekday-janaza class="text-xs font-bold text-archive-gold"></span>
          <button type="button" data-date-quick="0" class="${CHIP}">Today</button>
          <button type="button" data-date-quick="1" class="${CHIP}">Tomorrow</button>
        </div>
        <input name="janaza_timing" maxlength="120" class="${INPUT}" placeholder="e.g. after Zohar Namaaz (Jamaat time 1:30 PM)" aria-label="Janaza Namaaz timing" value="${esc(v.janaza_timing || '')}"/>
        <span data-timing-chips class="flex flex-wrap gap-2"></span>
      </div>

      <label class="${LABEL}">Burial (Tadfeen) location
        <input name="burial_text" maxlength="120" class="${INPUT}" placeholder="e.g. in the adjoining Qabristan" value="${esc(v.burial_text || '')}"/>
        <span class="flex flex-wrap gap-2 pt-1">${BURIAL_CHIPS.map(c => `<button type="button" data-burial-chip="${esc(c)}" class="${CHIP}">${c}</button>`).join('')}</span>
      </label>

      <label class="${LABEL}">Dua or message <span class="${HINT}">(optional)</span>
        <textarea name="message" rows="2" maxlength="500" class="${INPUT}">${esc(v.message || '')}</textarea>
      </label>
    </fieldset>

    <fieldset class="${CARD}">
      <legend class="${LEGEND} px-1">For condolence</legend>
      <div data-contact-rows class="grid gap-2">${contacts.map(contactRowHtml).join('')}</div>
      <button type="button" data-add-contact class="${CHIP} justify-self-start">+ Add another number</button>
    </fieldset>

    <fieldset class="${CARD}${admin ? ' hidden' : ''}">
      <legend class="${LEGEND} px-1">Who is posting this</legend>
      <div class="grid gap-4 sm:grid-cols-2">
        <label class="${LABEL}">Your name *
          <input name="poster_name" maxlength="60" class="${INPUT}" required autocomplete="name" value="${esc(v.poster_name || '')}"/>
        </label>
        <label class="${LABEL}">Your relationship <span class="${HINT}">(e.g. son, neighbour)</span>
          <input name="poster_relation" maxlength="40" class="${INPUT}" value="${esc(v.poster_relation || '')}"/>
        </label>
        <label class="${LABEL}">Your mobile number *
          <input name="poster_mobile" type="tel" maxlength="20" class="${INPUT}" required autocomplete="tel" value="${esc(v.poster_mobile || '')}"/>
        </label>
      </div>
    </fieldset>

    <p class="text-xs leading-6 text-archive-muted">Please post only a genuine, confirmed death. False or misleading posts will be removed.</p>
    <p data-form-msg class="text-sm font-bold text-red-700" role="alert"></p>
    <div class="flex flex-wrap items-center gap-4">
      <button type="submit" class="${PRIMARY}">${mode === 'edit' ? 'Preview changes' : 'Preview before publishing'}</button>
      ${mode === 'edit' && !admin ? `<button type="button" data-delete class="text-sm font-bold text-red-700 underline">Delete this obituary</button>` : ''}
    </div>
  </form>`;
}

function collect(root) {
  const f = root.querySelector('[data-obit-form]');
  const val = (n) => (f.elements[n]?.value ?? '').trim();
  const relations = [...root.querySelectorAll('[data-rel-row]')].map(r => ({
    label: rowLabel(r),
    name: r.querySelector('[data-rel-name]').value.trim(),
  })).filter(r => r.label || r.name);
  const contacts = [...root.querySelectorAll('[data-contact-row]')].map(r => {
    const [n, num] = r.querySelectorAll('input');
    return { name: n.value.trim(), number: num.value.trim() };
  }).filter(c => c.name || c.number);
  const kind = f.elements.leaves_kind.value;
  const pub = {
    honorific: val('honorific'), name: val('name'), gender: f.elements.gender.value || '',
    relations, city: val('city'), residence_area: val('residence_area'), native_place: val('native_place'),
    age: val('age'), passed_on: val('passed_on'), janaza_date: val('janaza_date'),
    janaza_place: val('janaza_place'), janaza_timing: val('janaza_timing'),
    leaves_from_kind: kind === 'none' ? '' : kind,
    leaves_from_other: kind === 'other' ? val('leaves_other') : '',
    leaves_from_time: kind === 'none' ? '' : val('leaves_time'),
    burial_text: val('burial_text'), message: val('message'),
    // Only the NAMES are sent to the website's database (so they can be searched); numbers stay on this device.
    condolence_names: contacts.map(c => c.name).filter(Boolean),
    poster_name: val('poster_name'), poster_relation: val('poster_relation'), poster_mobile: val('poster_mobile'),
  };
  return { pub, priv: { address: kind === 'residence' ? val('address') : '', contacts } };
}

function clientCheck(pub) {
  if (!pub.name) return 'Please enter the name.';
  if (!pub.gender) return 'Please choose male or female.';
  if (pub.relations.some(r => !r.label || !r.name)) return 'Please fill both parts of each family line (choose the relation and type the name), or press Remove.';
  if (!pub.city) return 'Please enter the city.';
  if (!pub.passed_on) return 'Please enter the date of passing.';
  if (!pub.poster_name) return 'Please enter your name.';
  if (pub.poster_mobile.replace(/[^0-9]/g, '').length < 8) return 'Please enter your mobile number.';
  return '';
}

// Gentle warnings shown on the preview. They never stop anyone from publishing.
const REL_WORDS = /\b([sdwh]\s*\/\s*o|(son|daughter|wife|widow|husband|mother|father|brother|sister)\s+of)\b/i;
const NOT_A_PLACE = /\b(nam+aa?[zj]|namaaz|fajr|zoh[ae]r|zuhr|asr|maghrib|isha|tadfeen|burial|qabr\w*|kabr\w*)\b/i;

function warningsFor(form, pub) {
  const out = [];
  const m = REL_WORDS.exec(pub.name);
  if (m && pub.relations.length) out.push('“Full name” includes a family relation and you have also filled Family, so it may appear twice. Keep only the person’s name in “Full name”.');
  else if (m && m.index > 0) out.push('“Full name” should have only the person’s name. Move the family details to Family.');
  if (pub.relations.some(r => REL_WORDS.test(r.name))) out.push('A Family line holds more than one relation. Put each one on its own line using “+ Add another”: for example “son of” + “Late Kabir Ahmed”, then “brother of” + “Irshad”.');
  if (NOT_A_PLACE.test(pub.janaza_place)) out.push('“Janaza Namaaz place” mentions a time or burial. Keep only the place there; time and burial have their own boxes.');
  if (pub.janaza_date && pub.passed_on && pub.janaza_date < pub.passed_on) out.push('The janaza date is before the date of passing.');
  const full = [...form.querySelectorAll('input[maxlength]:not([type="tel"]), textarea[maxlength]')]
    .some(el => el.maxLength > 0 && el.value.length >= el.maxLength);
  if (full) out.push('One of the boxes is completely full, so the end of the text may be cut off. Please check the message below.');
  return out;
}

function previewHtml(warnings, mode) {
  return `
  <div data-preview class="grid gap-6">
    ${warnings.length ? `<div class="border-l-4 border-archive-gold bg-archive-paper p-5" role="alert">
      <p class="${SUB}">Please check before you ${mode === 'edit' ? 'save' : 'publish'}</p>
      <ul class="mt-2 grid list-disc gap-1.5 pl-5 text-sm leading-6 text-archive-ink">${warnings.map(w => `<li>${esc(w)}</li>`).join('')}</ul>
    </div>` : ''}
    <section class="${CARD}">
      <p class="${LEGEND}">Preview: this is how the message will read</p>
      <p class="text-sm leading-6 text-archive-muted">Nothing is ${mode === 'edit' ? 'changed' : 'published'} yet. Read it through. If anything is wrong or repeated, go back and correct it.</p>
      <div class="flex flex-wrap items-center gap-3 text-sm font-bold text-archive-muted">
        <span>Message style</span>
        <button type="button" data-style="ru" class="${CHIP}">Roman Urdu</button>
        <button type="button" data-style="hi" class="${CHIP}">हिन्दी (Hindi)</button>
        <button type="button" data-style="en" class="${CHIP}">English</button>
      </div>
      <div data-preview-text class="whitespace-pre-wrap break-words border border-archive-line bg-archive-cream p-4 text-sm leading-7 text-archive-ink"></div>
      <p data-preview-msg class="text-sm font-bold text-red-700" role="alert"></p>
      <div class="flex flex-wrap gap-3">
        <button type="button" data-back class="${SECONDARY}">← Go back and edit</button>
        <button type="button" data-confirm class="${PRIMARY}">${mode === 'edit' ? 'Save changes' : 'Publish obituary'}</button>
      </div>
    </section>
  </div>`;
}

const markStyle = (chips, style) => chips.forEach(c => { c.style.cssText = c.dataset.style === style ? 'background:#173f31;color:#fbf7ed;border-color:#173f31' : ''; });

function wireForm(root) {
  const f = root.querySelector('[data-obit-form]');

  const refreshDates = () => {
    const p = f.elements.passed_on.value, j = f.elements.janaza_date.value;
    root.querySelector('[data-weekday-passed]').textContent = p ? weekdayName(p) : '';
    root.querySelector('[data-weekday-janaza]').textContent = j ? weekdayName(j) : '';
    // "after Jumma Namaaz" only makes sense on a Friday.
    const chips = [...TIMING_CHIPS];
    if (isFriday(j)) chips.unshift('after Jumma Namaaz');
    root.querySelector('[data-timing-chips]').innerHTML =
      chips.map(c => `<button type="button" data-timing-chip="${esc(c)}" class="${CHIP}">${c.replace('after ', 'After ')}</button>`).join('');
  };
  const refreshLeaves = () => {
    const k = f.elements.leaves_kind.value;
    root.querySelector('[data-leaves-details]').style.display = k === 'none' ? 'none' : '';
    root.querySelector('[data-leaves-address]').style.display = k === 'residence' ? '' : 'none';
    root.querySelector('[data-leaves-other]').style.display = k === 'other' ? '' : 'none';
  };
  refreshDates(); refreshLeaves();

  f.addEventListener('input', (e) => { if (e.target.type === 'date') refreshDates(); });
  f.addEventListener('change', (e) => {
    if (e.target.name === 'leaves_kind') refreshLeaves();
    if (e.target.name === 'gender') refreshRelations(root, e.target.value);
    if (e.target.matches('[data-rel-select]')) {
      const row = e.target.closest('[data-rel-row]');
      showOther(row);
      if (e.target.value === OTHER) row.querySelector('[data-rel-other]').focus();
    }
  });

  root.addEventListener('click', (e) => {
    const t = e.target;
    if (t.matches('[data-add-rel]')) {
      const n = root.querySelectorAll('[data-rel-row]').length;
      if (n < 8) root.querySelector('[data-rel-rows]').insertAdjacentHTML('beforeend', relRowHtml({}, n, f.elements.gender.value));
    } else if (t.matches('[data-add-contact]')) {
      if (root.querySelectorAll('[data-contact-row]').length < 5) root.querySelector('[data-contact-rows]').insertAdjacentHTML('beforeend', contactRowHtml());
    } else if (t.matches('[data-remove-row]')) {
      const row = t.closest('[data-rel-row],[data-contact-row]');
      const sel = row.matches('[data-rel-row]') ? '[data-rel-row]' : '[data-contact-row]';
      if (root.querySelectorAll(sel).length > 1) row.remove();
      else {
        row.querySelectorAll('input, select').forEach(i => { i.value = ''; });
        if (sel === '[data-rel-row]') showOther(row);
      }
    } else if (t.matches('[data-date-quick]')) {
      f.elements.janaza_date.value = addDays(todayIst(), Number(t.dataset.dateQuick));
      refreshDates();
    } else if (t.matches('[data-timing-chip]')) {
      f.elements.janaza_timing.value = t.dataset.timingChip;
    } else if (t.matches('[data-burial-chip]')) {
      f.elements.burial_text.value = t.dataset.burialChip;
    }
  });
}

// ── Confirmation: the live link + the WhatsApp message ───────────────────
function successHtml(id, token, isEdit, admin) {
  const base = location.origin;
  const page = `${base}/obituaries/detail/?id=${encodeURIComponent(id)}`;
  const edit = `${base}/obituaries/edit/?id=${encodeURIComponent(id)}&${admin ? 'admin=1' : `k=${encodeURIComponent(token)}`}`;
  return `
  <div class="grid gap-6">
    <div class="border-l-4 border-archive-green bg-white p-5">
      <p class="font-display text-2xl font-bold text-archive-green">${isEdit ? 'Changes saved.' : 'The obituary is now live.'}</p>
      <p class="mt-2 text-sm leading-6 text-archive-muted"><a class="font-bold text-archive-green underline" href="${esc(page)}">View the obituary page →</a></p>
      <p class="mt-2 text-sm leading-6 text-archive-muted">Something wrong? <a class="font-bold text-archive-green underline" href="${esc(edit)}">Correct the details</a></p>
      ${admin ? '<p class="mt-2 text-sm leading-6 text-archive-muted">Condolence phone numbers and the street address are not stored, so the message below will not include them unless you typed them in.</p>' : ''}
    </div>

    <section class="${CARD}" data-wa-panel>
      <p class="${LEGEND}">Send it to the community on WhatsApp</p>
      <div class="flex flex-wrap items-center gap-3 text-sm font-bold text-archive-muted">
        <span>Message style</span>
        <button type="button" data-style="ru" class="${CHIP}">Roman Urdu</button>
        <button type="button" data-style="hi" class="${CHIP}">हिन्दी (Hindi)</button>
        <button type="button" data-style="en" class="${CHIP}">English</button>
      </div>
      <textarea data-wa-text rows="14" class="${INPUT} font-mono leading-6" aria-label="WhatsApp message"></textarea>
      <p class="text-xs leading-5 text-archive-muted">You can make small wording changes above before sending. They change only this message, not the website; to correct the details, use “Correct the details” above. Delete the last line if you do not want to include the link.</p>
      <div class="flex flex-wrap gap-3">
        <button type="button" data-copy-msg class="${PRIMARY}">Copy message</button>
        <a data-send-wa target="_blank" rel="noopener" class="${SECONDARY} inline-flex items-center">Send on WhatsApp</a>
      </div>
      <p data-copy-note class="text-sm font-bold text-archive-green" role="status"></p>
    </section>

    ${isEdit ? '' : `
    <section class="${CARD}">
      <p class="${LEGEND}">Your private edit link</p>
      <p class="text-sm leading-6 text-archive-muted">Use this link to correct the details (for example if the janaza time changes) or to delete the obituary. <strong>Keep it private</strong> — anyone with the link can edit. It is also remembered on this device.</p>
      <input readonly value="${esc(edit)}" class="${INPUT} text-xs" aria-label="Edit link" onfocus="this.select()"/>
      <div><button type="button" data-copy-edit="${esc(edit)}" class="${SECONDARY}">Copy edit link</button></div>
    </section>`}
  </div>`;
}

function wireSuccess(root, id, pub, priv, startStyle) {
  const url = `${location.origin}/obituaries/detail/?id=${encodeURIComponent(id)}`;
  const ta = root.querySelector('[data-wa-text]');
  const send = root.querySelector('[data-send-wa]');
  const note = root.querySelector('[data-copy-note]');
  const chips = [...root.querySelectorAll('[data-style]')];
  let style = startStyle;

  const build = () => {
    ta.value = buildMessage(style, pub, priv, url);
    send.href = whatsappLink(ta.value);
    markStyle(chips, style);
  };
  build();
  chips.forEach(c => c.addEventListener('click', () => { style = c.dataset.style; build(); }));
  ta.addEventListener('input', () => { send.href = whatsappLink(ta.value); });

  const copy = async (text, el, msg) => {
    try { await navigator.clipboard.writeText(text); }
    catch { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); }
    el.textContent = msg; setTimeout(() => { el.textContent = ''; }, 3000);
  };
  root.querySelector('[data-copy-msg]').addEventListener('click', () => copy(ta.value, note, '✓ Message copied — paste it into WhatsApp.'));
  root.querySelector('[data-copy-edit]')?.addEventListener('click', (e) =>
    copy(e.currentTarget.dataset.copyEdit, note, '✓ Edit link copied. Keep it private.'));
}

/**
 * Mounts the form.
 * mode 'create': blank form.   mode 'edit': loads the obituary using {id, token}.
 */
export async function mountObituaryForm(root, { mode = 'create', id = '', token = '', admin = false } = {}) {
  let initial = {};
  let priv = { address: '', contacts: [] };

  if (mode === 'edit') {
    if (admin) initial = await adminLoad(id);
    else try { initial = await rpc('get_obituary_for_edit', { p_id: id, p_token: token }); } catch { initial = null; }
    if (!initial && admin) {
      root.innerHTML = `<div class="${CARD}"><p class="font-display text-2xl font-bold text-archive-green">Admin sign-in needed.</p>
        <p class="text-sm text-archive-muted">Sign in on the <a class="font-bold text-archive-green underline" href="/admin/">admin page</a> in this browser, then press Edit again.</p></div>`;
      return;
    }
    if (!initial) {
      root.innerHTML = `<div class="${CARD}"><p class="font-display text-2xl font-bold text-archive-green">This edit link is not valid.</p>
        <p class="text-sm text-archive-muted">The obituary may have been removed, or the link is incomplete. Use the full link you were given when you posted it.</p></div>`;
      return;
    }
    priv = loadPrivate(id);
    // Names come from the server; numbers (if this device has them) from local storage.
    const names = initial.condolence_names || [];
    if (names.length) {
      const numbers = new Map((priv.contacts || []).map(c => [String(c.name || '').toLowerCase(), c.number]));
      priv = { ...priv, contacts: names.map(n => ({ name: n, number: numbers.get(n.toLowerCase()) || '' })) };
    }
  }

  root.innerHTML = formHtml(initial, priv, mode, admin);
  wireForm(root);

  const f = root.querySelector('[data-obit-form]');
  const msg = root.querySelector('[data-form-msg]');
  const submitBtn = f.querySelector('button[type="submit"]');

  let style = 'ru';       // Roman Urdu is the default message style
  let busy = false;
  const closePreview = () => {
    root.querySelector('[data-preview]')?.remove();
    f.classList.remove('hidden');
  };
  // The phone's own Back button should return to the form, not leave the page.
  window.addEventListener('popstate', () => {
    if (!root.querySelector('[data-preview]')) return;
    closePreview();
    submitBtn.scrollIntoView({ block: 'center' });
  });

  const publish = async (pub, p) => {
    const box = root.querySelector('[data-preview]');
    const confirmBtn = box.querySelector('[data-confirm]');
    const backBtn = box.querySelector('[data-back]');
    const err = box.querySelector('[data-preview-msg]');
    const label = confirmBtn.textContent;
    busy = true; err.textContent = '';
    confirmBtn.disabled = backBtn.disabled = true;
    confirmBtn.textContent = mode === 'edit' ? 'Saving…' : 'Publishing…';
    try {
      let useId = id, useToken = token;
      if (admin) {
        await adminSave(id, pub);
      } else if (mode === 'edit') {
        await rpc('update_obituary', { p_id: id, p_token: token, p_data: pub });
      } else {
        const r = await rpc('create_obituary', { p_data: pub, p_client: clientId() });
        useId = r.id; useToken = r.edit_token;
        saveEditToken(useId, useToken);
      }
      savePrivate(useId, p);
      root.innerHTML = successHtml(useId, useToken, mode === 'edit', admin);
      wireSuccess(root, useId, pub, p, style);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (e) {
      err.textContent = e.message;
      confirmBtn.disabled = backBtn.disabled = false;
      confirmBtn.textContent = label;
    } finally { busy = false; }
  };

  // Submitting the form only opens the preview; nothing is sent until "Publish".
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    msg.textContent = '';
    if (busy || root.querySelector('[data-preview]')) return;
    const { pub, priv: p } = collect(root);
    const problem = clientCheck(pub);
    if (problem) { msg.textContent = problem; msg.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }

    f.classList.add('hidden');
    f.insertAdjacentHTML('afterend', previewHtml(warningsFor(f, pub), mode));
    const box = root.querySelector('[data-preview]');
    const chips = [...box.querySelectorAll('[data-style]')];
    const pageUrl = mode === 'edit' ? `${location.origin}/obituaries/detail/?id=${encodeURIComponent(id)}` : '';
    const show = () => {
      const text = buildMessage(style, pub, p, pageUrl);
      box.querySelector('[data-preview-text]').textContent = pageUrl ? text : `${text}\n🔗 (the link is added after publishing)`;
      markStyle(chips, style);
    };
    show();
    chips.forEach(c => c.addEventListener('click', () => { style = c.dataset.style; show(); }));
    box.querySelector('[data-back]').addEventListener('click', () => history.back());
    box.querySelector('[data-confirm]').addEventListener('click', () => publish(pub, p));
    history.pushState({ obitPreview: true }, '');
    root.scrollIntoView({ block: 'start', behavior: 'smooth' });
  });

  root.querySelector('[data-delete]')?.addEventListener('click', async () => {
    if (!confirm('Delete this obituary permanently? This cannot be undone.')) return;
    try {
      await rpc('delete_obituary', { p_id: id, p_token: token });
      forgetObituary(id);
      root.innerHTML = `<div class="${CARD}"><p class="font-display text-2xl font-bold text-archive-green">The obituary has been deleted.</p>
        <p class="text-sm"><a class="font-bold text-archive-green underline" href="/obituaries/">Back to Obituaries</a></p></div>`;
    } catch (err) { msg.textContent = err.message; }
  });
}
