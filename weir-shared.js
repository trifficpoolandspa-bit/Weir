// weir-shared.js
//
// The rules the phone app (app.html) and the website (customer-intake.html) both use, kept in ONE place.
// Both pages load this file before their own code. Fix a rule here and it is fixed in both.
//
// Only code that is the same on both sides lives here. Anything that works with a page's own screens stays in
// that page. If a rule is needed on both sides, add it here; do not copy it into a page again.
// (tests/run_tests.py checks that none of these functions is written out again inside either page.)
//
// Everything here is read at the moment it runs, so it can use the page's own globals (lsGet, customers, ...).
// This file is listed in sw.js so it is available offline.

const WEIR_SHARED_VERSION = '2';

// ---- The rules ----
// A Clean & refill is a task that came from a pool drain (refillOf), or one titled "Clean & refill" however it was
// typed ("Clean and refill", "Clean &amp; refill", with extra words after). Everything that has to know whether a
// task is a refill asks this, so the app and the website can never disagree.
function weirIsRefill(t){
  return !!(t && (t.refillOf || /^clean\s*(?:&amp;|&|and)\s*refill\b/i.test(String(t.title || '').trim())));
}

// The most email addresses kept for one customer
const MAX_CUSTOMER_EMAILS = 3;

// ================== PROBLEMS LOG (Dec 1) ==================
// Many steps here used to fail without a word (a photo that did not save, a sync step that threw, an email that
// did not go). They are written down now: what, where, how often, when. The Sync card shows a line when there are
// any, with the details to read, copy or clear. It only records; it never changes what the step does.
const WEIR_PROBLEMS_KEY = 'weirProblemsLog';
const WEIR_PROBLEMS_MAX = 40;
let weirProblemsMem = null, weirProblemsSaveTimer = null;
function weirProblemsLoad(){
  if(weirProblemsMem) return weirProblemsMem;
  try{ weirProblemsMem = JSON.parse(localStorage.getItem(WEIR_PROBLEMS_KEY) || '[]'); }catch(e){ weirProblemsMem = []; }
  if(!Array.isArray(weirProblemsMem)) weirProblemsMem = [];
  return weirProblemsMem;
}
function weirProblem(area, err, extra){
  try{
    const list = weirProblemsLoad();
    let msg = (err && err.message) ? err.message : String(err == null ? 'unknown' : err);
    msg = String(msg).replace(/\s+/g, ' ').slice(0, 160);
    const now = new Date().toISOString();
    let row = list.find(r => r.area === area && r.msg === msg);
    if(row){ row.count++; row.last = now; if(extra) row.extra = String(extra).slice(0, 120); }
    else{
      list.push({area: String(area || '?'), msg: msg, count: 1, first: now, last: now, extra: extra ? String(extra).slice(0, 120) : ''});
      while(list.length > WEIR_PROBLEMS_MAX) list.shift();
    }
    // Written out a moment later, not on every call: a failing step in a loop must not slow the phone down
    if(!weirProblemsSaveTimer) weirProblemsSaveTimer = setTimeout(()=>{
      weirProblemsSaveTimer = null;
      try{ localStorage.setItem(WEIR_PROBLEMS_KEY, JSON.stringify(weirProblemsLoad())); }catch(e){}
      try{ weirProblemsShow(); }catch(e){}
    }, 1500);
  }catch(e){}
}
function weirProblemsShow(){
  const host = document.getElementById('fieldSyncStatus') || document.getElementById('syncStatus');
  if(!host) return;
  let line = document.getElementById('weirProblemsLine');
  const list = weirProblemsLoad();
  if(!list.length){ if(line) line.remove(); return; }
  if(!line){
    line = document.createElement('p');
    line.id = 'weirProblemsLine';
    line.style.cssText = 'font-size:12.5px;margin:8px 0 0;color:var(--rust,#B4532A);';
    host.insertAdjacentElement('afterend', line);
  }
  const total = list.reduce((n, r) => n + r.count, 0);
  line.innerHTML = '';
  line.appendChild(document.createTextNode('⚠ ' + total + (total === 1 ? ' step' : ' steps') + ' on this device didn’t go as expected. '));
  const b = document.createElement('button');
  b.type = 'button'; b.textContent = 'See details';
  b.style.cssText = 'background:none;border:none;padding:0;font:inherit;font-weight:700;color:inherit;text-decoration:underline;cursor:pointer;';
  b.addEventListener('click', weirProblemsOpen);
  line.appendChild(b);
}
function weirProblemsText(){
  return weirProblemsLoad().map(r => r.area + ' — ' + r.msg + (r.extra ? ' [' + r.extra + ']' : '') + ' — ' + r.count + 'x, last ' + r.last).join('\n');
}
function weirProblemsOpen(){
  const list = weirProblemsLoad().slice().reverse();
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay'; overlay.id = 'weirProblemsWindow';
  const esc = t => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;');
  overlay.innerHTML = '<div class="confirm-box" style="max-width:520px;max-height:80vh;overflow:auto;">'
    + '<p style="font-weight:700;margin:0 0 8px;">Steps that didn’t go as expected</p>'
    + '<p style="font-size:12.5px;margin:0 0 10px;color:var(--muted);">Nothing here has stopped the app. If something looks missing, this shows what happened. Send a copy to whoever is fixing it.</p>'
    + list.map(r => '<div style="font-size:12.5px;padding:7px 0;border-top:1px solid rgba(0,0,0,.08);"><b>' + esc(r.area) + '</b> ×' + r.count + '<br>' + esc(r.msg)
        + (r.extra ? '<br><span style="color:var(--muted);">' + esc(r.extra) + '</span>' : '')
        + '<br><span style="color:var(--muted);">last ' + esc(new Date(r.last).toLocaleString()) + '</span></div>').join('')
    + '<div class="btn-row" style="margin-top:12px;"><button class="btn btn-ghost" id="wpClose">Close</button>'
    + '<button class="btn btn-ghost" id="wpCopy">Copy</button><button class="btn btn-primary" id="wpClear">Clear list</button></div></div>';
  document.body.appendChild(overlay);
  const close = () => overlay.remove();
  overlay.addEventListener('click', e => { if(e.target === overlay) close(); });
  overlay.querySelector('#wpClose').addEventListener('click', close);
  overlay.querySelector('#wpCopy').addEventListener('click', ()=>{
    const t = weirProblemsText();
    try{ navigator.clipboard.writeText(t).then(()=>{ try{ showToast('Copied'); }catch(e){} }); }catch(e){}
  });
  overlay.querySelector('#wpClear').addEventListener('click', ()=>{
    weirProblemsMem = []; try{ localStorage.removeItem(WEIR_PROBLEMS_KEY); }catch(e){}
    close(); weirProblemsShow();
  });
}
window.addEventListener('error', e => { try{ weirProblem('page', e && (e.error || e.message), (e && e.filename ? '' : '') ); }catch(x){} });
window.addEventListener('unhandledrejection', e => { try{ weirProblem('promise', e && e.reason); }catch(x){} });
setTimeout(()=>{ try{ weirProblemsShow(); }catch(e){} }, 2500);
// ================== end of problems log ==================

// Several addresses go one email each (Nov 30): the email service takes a single address per "to", and
// a comma list ("a@x.com, b@y.com") comes back "invalid to field" -- which is what a customer with two
// emails got. Done here for every report, estimate and message, so it holds whichever version of the
// send-report function is deployed. It counts as sent when at least one went.
(function sendEachAddress(){
  if(window.__sendEachAddress) return;
  window.__sendEachAddress = true;
  const orig = window.fetch.bind(window);
  window.fetch = async function(url, opts){
    try{
      if(String(url).indexOf('/functions/v1/send-report') !== -1 && opts && typeof opts.body === 'string'){
        const b = JSON.parse(opts.body);
        const list = cleanEmailTo(b.to).split(',').map(x => x.trim()).filter(Boolean);
        if(list.length > 1){
          let good = null, bad = null;
          for(const a of list){
            const r = await orig(url, Object.assign({}, opts, {body: JSON.stringify(Object.assign({}, b, {to: a}))}));
            if(r && r.ok){ if(!good) good = r; } else if(!bad) bad = r;
          }
          return good || bad;
        }
        if(list.length === 1 && list[0] !== String(b.to || '').trim()) return orig(url, Object.assign({}, opts, {body: JSON.stringify(Object.assign({}, b, {to: list[0]}))}));
      }
    }catch(e){ weirProblem('cleanEmailTo', e); }
    return orig(url, opts);
  };
})();

// ---- Rescheduling a pool drain also asks for its Clean & refill day (Dec 2) ----
// Both Move windows (the app's calendar, the website's calendar and Today's Route) show this second question when the
// drain has a Clean & refill that is not done yet.
function weirAddDaysISO(iso, n){
  const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// How many days after its drain a Clean & refill is set for: the drain's own cleaning day if it has one, otherwise the
// customer's Cleaning setting, otherwise the next day
function weirRefillGap(entry, customer){
  const own = Math.round(Number(entry && entry.cleanDays) || 0);
  if(own >= 1) return Math.min(30, own);
  const n = Math.round(Number(customer && customer.drainCleanDays) || 1);
  return Math.max(1, Math.min(30, n));
}

// A filter clean's id (Dec 4). Worked out from its group, customer, filter and the round it
// was sent in, so the phone and the website give the same clean the same id. Before, each
// made up its own, and when a group reached the website ahead of the phone's clean the
// website made a second one for the same day. `taken(id)` says an id is already used here.
function weirFilterCleanId(group, customerId, filterKey, taken){
  const stamp = String((group && group.scheduledAt) || '').replace(/\D/g, '').slice(0, 17);
  const base = 'fc_' + String((group && group.id) || '') + '_' + String(customerId) + (filterKey ? '_' + String(filterKey) : '') + (stamp ? '_' + stamp : '');
  let id = base, n = 2;
  while(typeof taken === 'function' && taken(id)) id = base + '_' + (n++);
  return id;
}

// The open Clean & refill of a drain calendar entry, from a list of tasks: {id, iso, gap} or null. gap = the set number
// of days after the drain (see weirRefillGap), which the Move window starts from
function weirOpenRefillOf(taskList, entryId, gap){
  const t = (taskList || []).find(x => x && x.refillOf === entryId && !x.done && x.date);
  return t ? {id: t.id, iso: t.date, gap: Math.max(1, Math.round(Number(gap) || 1))} : null;
}

// Adds "Clean & refill day" to a Move window, just above `beforeEl`. It starts on the set number of days after the drain's
// new day, so one press of Move is enough, and follows the drain's date until the person picks a day themselves.
// Returns {sync(drainIso), value(), valid()}.
function weirRefillQuestion(box, beforeEl, refill, from){
  const nice = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const wrap = document.createElement('div');
  wrap.setAttribute('data-refill-q', '1');
  wrap.style.cssText = 'margin:0 0 12px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--teal-pale,#EAF4F2);';
  wrap.innerHTML = '<div style="font-size:12.5px;font-weight:700;color:var(--ink);margin-bottom:2px;">Clean &amp; refill day</div>'
    + '<div data-refill-now style="font-size:12px;color:var(--muted);margin-bottom:6px;"></div>'
    + '<input type="date" data-refill-date data-nopast style="margin:0;">'
    + '<div data-refill-err style="display:none;font-size:12px;font-weight:600;color:#B4532A;margin-top:5px;">Pick a day after the drain.</div>';
  const gap = Math.max(1, Math.round(Number(refill.gap) || 1));
  wrap.querySelector('[data-refill-now]').textContent = 'Set for ' + (gap === 1 ? 'the next day' : gap + ' days') + ' after the drain (now ' + nice(refill.iso) + '). Change it only if it should be another day.';
  box.insertBefore(wrap, beforeEl);
  const inp = wrap.querySelector('[data-refill-date]'), err = wrap.querySelector('[data-refill-err]');
  let touched = false, drainIso = from;
  const check = () => {
    const bad = !inp.value || inp.value <= drainIso;
    err.style.display = bad ? 'block' : 'none';
    return !bad;
  };
  inp.addEventListener('input', () => { touched = true; check(); inp.dispatchEvent(new CustomEvent('weir-refill-change', {bubbles: true})); });
  inp.addEventListener('change', () => { touched = true; check(); inp.dispatchEvent(new CustomEvent('weir-refill-change', {bubbles: true})); });
  return {
    sync(newDrainIso){
      drainIso = newDrainIso || from;
      if(!touched && newDrainIso){
        inp.value = weirAddDaysISO(newDrainIso, gap);
      }
      check();
    },
    value(){ return inp.value; },
    valid(){ return check(); },
    el: wrap
  };
}

// ---- Shared functions ----

function customerEmailList(c){
  const out = [];
  // Two emails typed or imported on one line ("a@x.com, b@y.com") are two
  // emails, each sent to on its own (Oct 20)
  [c && c.email].concat((c && Array.isArray(c.extraEmails)) ? c.extraEmails : []).forEach(e=>{
    String(e || '').split(/[\s,;]+/).forEach(part=>{
      const v = part.replace(/^[<("']+|[>)"'.]+$/g, '').trim();
      if(emailAddrOk(v) && !out.some(x => x.toLowerCase() === v.toLowerCase())) out.push(v);
    });
  });
  return out.slice(0, MAX_CUSTOMER_EMAILS);
}

function weirServerHere(){
  try{
    // The first part of the path is the repository: /Weir-Beta/… or /Weir/…
    const first = (location.pathname.split('/')[1] || '').toLowerCase();
    if(WEIR_SERVERS[first]) return WEIR_SERVERS[first];
  }catch(e){}
  return WEIR_SERVERS.live;          // anywhere else, including a file opened by hand
}

function recordError(kind, message, source, line, col, stack){
  const entry = {
    when: new Date().toISOString(),
    version: APP_VERSION,
    kind: kind,
    message: String(message || 'Unknown error'),
    where: (source ? String(source).split('/').pop() : '') + (line ? ':' + line : '')
      + (col ? ':' + col : ''),
    stack: stack ? String(stack).split('\n').slice(0, 5).join('\n') : '',
    page: location.pathname.split('/').pop(),
    screen: (window.innerWidth || 0) + 'x' + (window.innerHeight || 0),
    agent: navigator.userAgent
  };

  try{
    const log = JSON.parse(localStorage.getItem(ERROR_LOG_KEY) || '[]');
    log.push(entry);
    while(log.length > ERROR_LOG_MAX) log.shift();
    localStorage.setItem(ERROR_LOG_KEY, JSON.stringify(log));
  }catch(e){
    // Storage may be full or blocked — showing the error still matters more
  }

  return entry;
}

function errorText(entry){
  return 'Weir problem report\n'
    + '----------------------\n'
    + 'When:    ' + entry.when + '\n'
    + 'Version: ' + entry.version + '\n'
    + 'Page:    ' + entry.page + '\n'
    + 'Type:    ' + entry.kind + '\n'
    + 'Message: ' + entry.message + '\n'
    + 'Where:   ' + (entry.where || 'unknown') + '\n'
    + 'Screen:  ' + entry.screen + '\n'
    + 'Device:  ' + entry.agent + '\n'
    + (entry.stack ? '\nDetail:\n' + entry.stack + '\n' : '');
}

function showErrorBanner(entry){
  // One at a time — a loop of failures must not bury the screen in banners
  if(errorBannerUp) return;
  errorBannerUp = true;

  const bar = document.createElement('div');
  bar.setAttribute('data-error-banner', '1');
  bar.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:9999;'
    + 'background:#8C3B2A;color:#fff;padding:14px 16px;'
    + 'font-family:-apple-system,BlinkMacSystemFont,"Inter",sans-serif;font-size:13px;'
    + 'box-shadow:0 -4px 18px rgba(0,0,0,0.25);line-height:1.45;';

  const head = document.createElement('div');
  head.style.cssText = 'font-weight:700;margin-bottom:4px;';
  head.textContent = 'Something went wrong';
  bar.appendChild(head);

  const body = document.createElement('div');
  body.style.cssText = 'opacity:0.92;margin-bottom:10px;word-break:break-word;';
  body.textContent = entry.message;
  bar.appendChild(body);

  const note = document.createElement('div');
  note.style.cssText = 'opacity:0.8;font-size:11.5px;margin-bottom:10px;';
  note.textContent = 'Your saved work is not affected. Copy the details and send them over, '
    + 'then carry on \u2014 or reload if the app stops responding.';
  bar.appendChild(note);

  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;';

  const mkBtn = (label, onClick, solid)=>{
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.style.cssText = 'padding:7px 13px;border-radius:8px;font-size:12.5px;font-weight:600;'
      + 'cursor:pointer;font-family:inherit;'
      + (solid ? 'background:#fff;color:#8C3B2A;border:none;'
               : 'background:transparent;color:#fff;border:1px solid rgba(255,255,255,0.5);');
    b.addEventListener('click', onClick);
    return b;
  };

  const copy = mkBtn('Copy details', ()=>{
    const text = errorText(entry);
    const done = ()=>{ copy.textContent = 'Copied'; };
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(text).then(done).catch(()=> fallbackCopy(text, done));
    } else {
      fallbackCopy(text, done);
    }
  }, true);

  function fallbackCopy(text, done){
    // Older iOS Safari refuses the clipboard API outside a few contexts
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    try{ document.execCommand('copy'); done(); }catch(e){ copy.textContent = 'Could not copy'; }
    document.body.removeChild(ta);
  }

  row.appendChild(copy);
  row.appendChild(mkBtn('Reload', ()=> location.reload()));
  row.appendChild(mkBtn('Dismiss', ()=>{
    if(bar.parentNode) bar.parentNode.removeChild(bar);
    errorBannerUp = false;
  }));

  bar.appendChild(row);

  if(document.body) document.body.appendChild(bar);
  else document.addEventListener('DOMContentLoaded', ()=> document.body.appendChild(bar));
}

// Errors that come from the browser's own injected scripts (Brave and Firefox on iPhone add
// "__firefox__" helpers, some browsers add a "Script error." with no file) are not this
// page's and say nothing is wrong with it, so they don't get a banner
function isBrowserInjectedError(message, filename){
  const m = String(message || '');
  if(/__firefox__|webkit\.messageHandlers|window\.webkit/i.test(m)) return true;
  if(/^script error\.?$/i.test(m.trim()) && !filename) return true;
  return false;
}

// Storage filling up is silent otherwise: the write fails and the visit is lost
function reportStorageFailure(where, err){
  const entry = recordError('Could not save',
    'Saving failed' + (where ? ' while writing ' + where : '')
    + '. Your device storage may be full.', '', '', '', err && err.stack);
  showErrorBanner(entry);
}

// ---------- The move from PoolLog to Weir ----------
// Every device files its data under names that used to start "poollog". They
// are copied across to "weir" once, the first time this runs, and the old ones
// are left where they are: if anything goes wrong, nothing has been lost.
function weirRenameStoredKeys(){
  try{
    if(WEIR_STORE) return;                    // only the live copy inherits the old data
    if(localStorage.getItem('weir:__renamed')) return;
    const old = [];
    for(let i = 0; i < localStorage.length; i++){
      const k = localStorage.key(i);
      if(k && k.indexOf('poollog') === 0) old.push(k);
    }
    old.forEach(k=>{
      const moved = 'weir' + k.slice('poollog'.length);
      if(localStorage.getItem(moved) === null){
        try{ localStorage.setItem(moved, localStorage.getItem(k)); }catch(e){ weirProblem('weirRenameStoredKeys', e); }
      }
    });
    localStorage.setItem('weir:__renamed', new Date().toISOString());
  }catch(e){ weirProblem('weirRenameStoredKeys', e); }
}

// ---------- Leading zero on decimals ----------
// Typing ".5" is quicker than "0.5", so accept it and tidy it up. One
// delegated listener covers every number field, including any added later.
function padLeadingZero(v){
  if(typeof v !== 'string') return v;
  const t = v.trim();
  if(t === '' || t === '.' || t === '-' || t === '-.') return t;
  if(t.charAt(0) === '.') return '0' + t;
  if(t.slice(0, 2) === '-.') return '-0' + t.slice(1);
  return t;
}

function btnValue(b){ return (b && typeof b === 'object') ? b.v : b; }

function btnColorKey(b){ return (b && typeof b === 'object' && b.c) ? b.c : 'blue'; }

function btnPalette(b){ return QUICK_BUTTON_COLORS[btnColorKey(b)] || QUICK_BUTTON_COLORS.blue; }

function statusOf(chem, value){
  if(value === null || value === undefined || value === '') return null;
  const v = parseFloat(value);
  if(isNaN(v)) return null;
  if(v < chem.idealLow) return 'low';
  if(v > chem.idealHigh) return 'high';
  return 'ideal';
}

function lsGet(key){
  try{
    const raw = localStorage.getItem(STORAGE_PREFIX + key);
    return raw !== null ? JSON.parse(raw) : null;
  }catch(e){
    return null;
  }
}

function cbKindKey(kind){ return {'task': 'TK', 'filter clean': 'FC', 'pool drain': 'PD', 'clean refill': 'CR'}[kind] || 'WO'; }

function setColourBlind(on){
  try{ localStorage.setItem(STORAGE_PREFIX + 'colourBlind', on ? 'true' : 'false'); }catch(e){ weirProblem('setColourBlind', e); }
  // Every colour is set as the page draws, so it starts afresh in the new colours
  setTimeout(()=> location.reload(), 250);
}

function stripPhotosFromOldReadings(keepCount){
  const keep = keepCount || PHOTO_KEEP_VISITS;
  let removed = 0;
  let keys = [];
  try{
    for(let i = 0; i < localStorage.length; i++){
      const k = localStorage.key(i);
      if(k && k.indexOf(STORAGE_PREFIX) === 0
         && (k.indexOf('readings:') !== -1 || k.indexOf('Readings:') !== -1)){
        keys.push(k.slice(STORAGE_PREFIX.length));
      }
    }
  }catch(e){ return 0; }

  keys.forEach(key=>{
    const list = lsGet(key);
    if(!Array.isArray(list) || list.length <= keep) return;
    // Newest first, so anything past the cut loses its images
    const sorted = list.slice().sort((a,b)=> String(b.date||'').localeCompare(String(a.date||'')));
    let changed = false;
    sorted.forEach((r, i)=>{
      if(i < keep) return;
      ['photo','beforePhoto','gatePhoto'].forEach(p=>{
        if(r[p]){ r[p] = null; r.photosCleared = true; removed++; changed = true; }
      });
    });
    if(changed){
      try{ localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(sorted)); }catch(e){ weirProblem('stripPhotosFromOldReadings', e); }
    }
  });
  return removed;
}

// Called when a save fails: free space, then let the caller try again
function makeRoomForSave(){
  let freed = stripPhotosFromOldReadings(PHOTO_KEEP_VISITS);
  if(freed === 0) freed = stripPhotosFromOldReadings(2);
  if(freed === 0) freed = stripPhotosFromOldReadings(1);
  return freed;
}

function syncStableString(v){
  if(v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
  if(Array.isArray(v)) return '[' + v.map(syncStableString).join(',') + ']';
  return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined)
    .map(k => JSON.stringify(k) + ':' + syncStableString(v[k])).join(',') + '}';
}

function syncHash(obj){
  const str = syncStableString(obj);
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for(let i = 0; i < str.length; i++){
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function syncIsItemList(v){
  if(!Array.isArray(v)) return false;
  const ids = new Set();
  for(const it of v){
    if(!it || typeof it !== 'object' || Array.isArray(it)) return false;
    if(typeof it.id !== 'string' && typeof it.id !== 'number') return false;
    const id = String(it.id);
    if(id === SYNC_ORDER || ids.has(id)) return false;
    ids.add(id);
  }
  return true;
}

function syncExplode(c){
  const flat = {};
  Object.keys(c || {}).forEach(k=>{
    const v = c[k];
    if(v === undefined) return;
    if(SYNC_LIST_FIELDS.indexOf(k) !== -1 && syncIsItemList(v)){
      flat[k + SYNC_SEP + SYNC_ORDER] = v.map(it => String(it.id));
      v.forEach(it=>{ flat[k + SYNC_SEP + String(it.id)] = it; });
    } else {
      flat[k] = v;
    }
  });
  return flat;
}

// How close storage is to full, so it can be shown before it becomes a problem
function storageUsage(){
  let bytes = 0;
  try{
    for(let i = 0; i < localStorage.length; i++){
      const k = localStorage.key(i);
      if(k && k.startsWith(STORAGE_PREFIX)){
        bytes += k.length + (localStorage.getItem(k) || '').length;
      }
    }
  }catch(e){ weirProblem('storageUsage', e); }
  return bytes;
}

function openPhotoDb(){
  if(photoDbPromise) return photoDbPromise;
  photoDbPromise = new Promise((resolve, reject)=>{
    if(!window.indexedDB){ reject(new Error('no indexeddb')); return; }
    let req;
    try{ req = indexedDB.open(PHOTO_DB, 1); }
    catch(e){ reject(e); return; }
    req.onupgradeneeded = ()=>{
      const db = req.result;
      if(!db.objectStoreNames.contains(PHOTO_STORE)) db.createObjectStore(PHOTO_STORE);
    };
    req.onsuccess = ()=> resolve(req.result);
    req.onerror = ()=> reject(req.error || new Error('indexeddb failed'));
  });
  return photoDbPromise;
}

async function savePhotoData(id, dataUrl){
  await photoDbDo('readwrite', s => s.put(dataUrl, id));
  return id;
}

async function loadPhotoData(id){
  if(!id) return null;
  try{
    const v = await photoDbDo('readonly', s => s.get(id));
    return v === undefined ? null : v;
  }catch(e){ return null; }
}

async function deletePhotoData(id){
  if(!id) return;
  try{ await photoDbDo('readwrite', s => s.delete(id)); }catch(e){ weirProblem('deletePhotoData', e); }
}

function isPhotoRef(v){
  return typeof v === 'string' && v.indexOf(PHOTO_REF) === 0;
}

function photoCutoffDate(){
  const d = new Date();
  d.setFullYear(d.getFullYear() - PHOTO_KEEP_YEARS);
  return d;
}

function emptyState(message){
  return `<div class="empty">
    <svg width="30" height="30" viewBox="0 0 24 24" fill="none"><path d="M12 3C12 3 5 12 5 17C5 20.9 8.1 24 12 24C15.9 24 19 20.9 19 17C19 12 12 3 12 3Z" stroke="#5B7370" stroke-width="1.6"/></svg>
    <p>${message}</p>
  </div>`;
}

function ensureEquipmentItem(type){
  let it = currentEquipmentItems.find(i => i.type === type);
  if(!it){
    it = {id: 'equip_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), type, photos: []};
    currentEquipmentItems.push(it);
    persistCurrentEquipmentItems();
  }
  return it;
}

function reorderEquipmentType(draggedType, targetType){
  const fromIndex = currentEquipmentTypeOptions.indexOf(draggedType);
  const toIndex = currentEquipmentTypeOptions.indexOf(targetType);
  if(fromIndex === -1 || toIndex === -1 || fromIndex === toIndex) return;
  currentEquipmentTypeOptions.splice(fromIndex, 1);
  currentEquipmentTypeOptions.splice(toIndex, 0, draggedType);
  renderEquipmentTypeList();
  persistCurrentEquipmentTypeOptions();
}

function fmtDate(iso){
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'});
}

// Stops covered for a technician on time off (Oct 20) come after the cover's
// own, in the order the away technician's day has
function timeOffTail(iso, ids, order){
  try{
    const day = DAYS_OF_WEEK[new Date(iso + 'T12:00:00').getDay()];
    const ro = (lsGet('routeOrders') || {})[day];
    const froms = [];
    (lsGet('rescheduledVisits') || []).forEach(r=>{
      if(r && r.toDate === iso && r.timeOffId && r.coverFrom && ids.includes(r.customerId) && !froms.includes(String(r.coverFrom))) froms.push(String(r.coverFrom));
    });
    froms.forEach(f=>{
      const theirs = ro && !Array.isArray(ro) && typeof ro === 'object' ? ro[f] : null;
      (Array.isArray(theirs) ? theirs : []).forEach(id=>{ if(ids.includes(id) && !order.includes(id)) order.push(id); });
    });
  }catch(e){ weirProblem('timeOffTail', e); }
  return order;
}

// Water balance is opt-in. Plenty of technicians never use LSI, so nothing
// about it appears — and no extra reading is asked for — unless it is on.
function waterBalanceOn(){
  return appSettings.showWaterBalance === true;
}

function tempFactor(f){
  if(f <= 32) return 0.0;
  if(f >= 105) return 0.9;
  for(let i = 0; i < TEMP_FACTORS.length - 1; i++){
    const [t1, v1] = TEMP_FACTORS[i];
    const [t2, v2] = TEMP_FACTORS[i + 1];
    if(f >= t1 && f <= t2){
      return v1 + (f - t1) * (v2 - v1) / (t2 - t1);
    }
  }
  return 0.9;
}

// Cyanuric acid contributes alkalinity that does nothing for water balance,
// so it has to come out before the alkalinity factor is worked out. A third
// of the CYA reading is the accepted approximation near normal pool pH.
function carbonateAlkalinity(totalAlk, cya){
  const corrected = totalAlk - ((cya || 0) / 3);
  return corrected > 0 ? corrected : 0;
}

function tdsFactor(tds){
  if(!tds || tds <= 1000) return 12.1;
  if(tds <= 4000) return 12.2;
  return 12.29;                      // salt pools sit up here
}

// Returns {value, balance, missing} — missing lists what could not be read,
// because a partial LSI is worse than none at all.
function calcLSI(r){
  const need = [
    ['pH', r.ph],
    ['water temperature', r.tempF],
    ['calcium hardness', r.calcium],
    ['total alkalinity', r.alkalinity]
  ];
  const missing = need.filter(([, v]) => v === null || v === undefined || v === ''
                                      || isNaN(parseFloat(v))).map(([n]) => n);
  if(missing.length) return {value: null, balance: null, missing};

  const ph = parseFloat(r.ph);
  const ch = parseFloat(r.calcium);
  const ta = parseFloat(r.alkalinity);
  const cya = parseFloat(r.cya || 0) || 0;
  const tds = parseFloat(r.tds || 0) || 0;

  if(ch <= 0 || ta <= 0) return {value: null, balance: null, missing: ['a usable reading']};

  const ca = carbonateAlkalinity(ta, cya);
  if(ca <= 0){
    return {value: null, balance: null,
            missing: ['usable alkalinity (cyanuric acid is too high for the alkalinity reading)']};
  }

  const value = ph
    + tempFactor(parseFloat(r.tempF))
    + (Math.log10(ch) - 0.4)
    + Math.log10(ca)
    - tdsFactor(tds);

  const rounded = Math.round(value * 100) / 100;
  let balance;
  if(rounded < -0.3) balance = 'corrosive';
  else if(rounded > 0.3) balance = 'scaling';
  else balance = 'balanced';

  return {value: rounded, balance, missing: []};
}

// Which reading key holds each LSI input. Readings are user-configurable, so
// these are matched by key first and label second, and anything missing is
// reported rather than assumed.
function lsiReadingsFrom(reading, chemList){
  const find = (keys, labelWords)=>{
    for(const k of keys){
      if(reading[k] !== undefined && reading[k] !== '') return reading[k];
    }
    const hit = (chemList || []).find(c=>{
      const l = ((c.label || '') + ' ' + (c.full || '')).toLowerCase();
      return labelWords.some(wd => l.indexOf(wd) !== -1);
    });
    return hit ? reading[hit.key] : undefined;
  };

  return {
    ph:         find(['ph'], ['ph']),
    tempF:      find(['temp','temperature','watertemp'], ['temperature', 'temp']),
    calcium:    find(['calcium','ch','hardness'], ['calcium', 'hardness']),
    alkalinity: find(['alkalinity','alk','ta'], ['alkalinity']),
    cya:        find(['cya','stabiliser','stabilizer'], ['cyanuric', 'stabil']),
    tds:        find(['tds','salt'], ['tds', 'salt'])
  };
}

// Everything needed to draw the readout for one body of water
function lsiFor(reading, chemList){
  return calcLSI(lsiReadingsFrom(reading, chemList));
}

function lsiColour(balance){
  if(balance === 'corrosive') return '#8C3B2A';
  if(balance === 'scaling') return '#8A5A22';
  return '#0F766E';
}

function lsiWording(balance){
  if(balance === 'corrosive') return 'Aggressive \u2014 this water will attack plaster and metal';
  if(balance === 'scaling') return 'Scaling \u2014 this water will leave deposits';
  return 'Balanced';
}

// ---- Every other week off (Oct 9) ----
// A technician can work one week and have the next off for part of the year
// (Nov to Mar, say), and do repairs in the off weeks. Kept on the technician
// (offWeeks: {on, from: 'MM-DD', to: 'MM-DD', firstOff: Monday 'YYYY-MM-DD',
// keep: [customer ids still serviced on off weeks]}), so it travels to the
// phones with the technician. Weeks run Monday to Sunday.
function owLocalISO(d){ return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

function owMonday(iso){
  const d = new Date(iso + 'T12:00:00');
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return owLocalISO(d);
}

// In the stretch of the year it covers; one running over New Year works too
function owInSeason(ow, iso){
  const md = String(iso).slice(5), f = ow.from || '11-01', t = ow.to || '03-31';
  return f <= t ? (md >= f && md <= t) : (md >= f || md <= t);
}

function owWork(ow){ return Math.min(8, Math.max(1, Number(ow && ow.work) || 1)); }

function owOff(ow){ return Math.min(8, Math.max(1, Number(ow && ow.off) || 1)); }

function owIsOffWeek(ow, iso){
  if(!ow || !ow.on || !ow.firstOff || !iso || !owInSeason(ow, iso)) return false;
  const weeks = Math.round((new Date(owMonday(iso) + 'T12:00:00') - new Date(owMonday(ow.firstOff) + 'T12:00:00')) / (7 * 86400000));
  // Any pattern (Oct 9): work so many weeks, then off so many, and repeat.
  // firstOff starts a run of off weeks. 1 and 1 is every other week.
  const work = owWork(ow), off = owOff(ow), cycle = work + off;
  return (((weeks % cycle) + cycle) % cycle) < off;
}

function owFor(techId){
  if(!techId) return null;
  const t = (lsGet('technicians') || []).find(x => x && String(x.id) === String(techId));
  return t && t.offWeeks && t.offWeeks.on ? t.offWeeks : null;
}

// Left off that day's route: their technician's off week, and not one of the
// customers still serviced on off weeks
function offWeekSkips(c, iso){
  if(!c || !c.technicianId) return false;
  const ow = owFor(c.technicianId);
  return !!ow && owIsOffWeek(ow, iso) && (ow.keep || []).indexOf(c.id) === -1;
}

function frequencySkips(c, iso){
  const f = c && c.frequency;
  if(!f || !iso) return false;
  if(f === 'oncall') return true;
  const n = {every2: 2, every3: 3, every4: 4}[f];
  if(n){
    if(!c.freqStart) return false;
    const weeks = Math.round((new Date(owMonday(iso) + 'T12:00:00') - new Date(owMonday(c.freqStart) + 'T12:00:00')) / (7 * 86400000));
    return ((weeks % n) + n) % n !== 0;
  }
  if(f === 'monthly'){
    const d = new Date(iso + 'T12:00:00');
    const date = d.getDate();
    const want = c.freqMonthWeek || 1;
    if(want === 'last') return date + 7 <= new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return Math.ceil(date / 7) !== Number(want);
  }
  return false;
}

// Off the regular service list that day: their own frequency, or their
// technician's weeks off
function skipsThisDay(c, iso){ return offWeekSkips(c, iso) || frequencySkips(c, iso); }

function customerServicedOn(c, day){
  return !!c && !!day && (c.day === day || (Array.isArray(c.extraDays) && c.extraDays.indexOf(day) !== -1));
}

// Sent from the office, as "<the company> via Weir", so it arrives whether or
// not this phone has signal a moment later.
// A customer's emails (Oct 18, set on the website): the main one, then up to
// two more. Every email sent to the customer goes to all of them.
// An address the email service will take: name@example.com, nothing else. One bad address among
// several made the whole send fail with "invalid to field", so the bad one is left out (Nov 30)
function emailAddrOk(v){ return /^[^\s@<>(),;:"'\\]+@[^\s@<>(),;:"'\\]+\.[^\s@<>(),;:"'\\.]+$/.test(String(v || '')); }

function customerEmailTo(c){ return customerEmailList(c).join(', '); }

// Whatever address text was kept with an email waiting to go, made safe again just before it is sent
function cleanEmailTo(text){ return customerEmailTo({email: text}); }

// ---- Work orders in Service reports (Oct 3) ----
// A work order visit submitted from the field, with what the office asked for,
// the technician's notes, the photo and the video
function workOrderVisitsFor(customerId){
  return (lsGet('scheduledWorkOrders') || [])
    .filter(j => j && j.status === 'done' && String(j.customerId) === String(customerId));
}

function workOrderMoney(n){ return '$' + (Number(n) || 0).toFixed(2); }

function saveSettings(){
  lsSet('settings', appSettings);
}

function renderMicSideButtons(){
  const side = appSettings.micSide === 'left' ? 'left' : 'right';
  document.querySelectorAll('#micSideRow [data-micside]').forEach(b=>{
    b.className = b.dataset.micside === side ? 'btn btn-primary' : 'btn btn-ghost';
  });
}

// "Filter 2" is still a filter — a customer may have more than one of a kind
function baseEquipmentType(type){
  return String(type || '').replace(/\s+\d+$/, '').trim();
}

// ---------- Cleaning frequency reminders (Dec 26) ----------
// A salt cell and a sand or DE filter come due again a number of weeks after
// they were last cleaned or backwashed. The number is the customer's own
// (item.cleanEveryWeeks) or else the company's (the 'cleaningDefaults' setup
// record: 12 weeks for salt cells, 4 for backwashing). Nothing is scheduled;
// it only shows as a reminder.
function cleaningKindOf(item){
  if(!item) return null;
  const base = baseEquipmentType(item.type);
  if(base === 'Chlorination' && item.chlorinationChoice === 'Salt Cell') return 'salt';
  if(base === 'Filter' && (item.filterTypeChoice === 'Sand' || item.filterTypeChoice === 'DE')) return 'backwash';
  return null;
}

function cleaningInfo(kind){
  if(kind === 'salt') return {kind: 'salt', buttonWords: 'Cleaning frequency', everyWords: 'Clean every', dueWords: 'Salt cell cleaning',
    lastWords: 'Last cleaned', doneField: 'saltCellCleanedOn', visitField: 'saltCellCleaned', defaultWeeks: 12};
  return {kind: 'backwash', buttonWords: 'Backwash frequency', everyWords: 'Backwash every', dueWords: 'Backwash filter',
    lastWords: 'Last backwashed', doneField: 'lastBackwashed', visitField: 'filterBackwashed', defaultWeeks: 4};
}

function cleaningDefaultWeeks(kind){
  const saved = lsGet('cleaningDefaults');
  const n = saved ? parseInt(saved[kind], 10) : 0;
  return n >= 1 ? n : cleaningInfo(kind).defaultWeeks;
}

// This customer's own number, or 0 when they follow the company's
function cleaningCustomWeeks(item){
  const n = item ? parseInt(item.cleanEveryWeeks, 10) : 0;
  return n >= 1 ? n : 0;
}

function cleaningWeeks(item, kind){
  return cleaningCustomWeeks(item) || cleaningDefaultWeeks(kind);
}

function cleaningTodayIso(){
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// The later of the date set at the office and a visit where a technician ticked it
function cleaningLastIso(item, kind, readings){
  const info = cleaningInfo(kind);
  let best = item && item[info.doneField] ? String(item[info.doneField]).slice(0, 10) : '';
  (readings || []).forEach(r=>{
    if(!r || !r[info.visitField]) return;
    const d = new Date(r.date || r.timestamp || 0);
    if(isNaN(d)) return;
    const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    if(iso > best) best = iso;
  });
  return best;
}

// {last, weeks, dueIso, due}, or null when it was never recorded (nothing to count from)
function cleaningDueInfo(item, kind, readings){
  const last = cleaningLastIso(item, kind, readings);
  if(!last) return null;
  const weeks = cleaningWeeks(item, kind);
  const d = new Date(last + 'T12:00:00');
  d.setDate(d.getDate() + weeks * 7);
  const dueIso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  return {last: last, weeks: weeks, dueIso: dueIso, due: cleaningTodayIso() >= dueIso};
}

function cleaningShortDate(iso){
  return new Date(String(iso).slice(0, 10) + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
}

// "Salt cell cleaning is due. Last cleaned Oct 3, every 12 weeks."
function cleaningDueSentence(kind, due){
  const info = cleaningInfo(kind);
  return info.dueWords + ' is due. ' + info.lastWords + ' ' + cleaningShortDate(due.last) + ', every ' + due.weeks + ' weeks.';
}

// What an estimate was called before: the saved kind is still 'Quote'; it shows as Estimate
function kindLabel(t){ return /^quote$/i.test(String(t == null ? '' : t)) ? 'Estimate' : String(t == null ? '' : t); }

// Customer search: the list appears once something is typed
// Someone not on file, typed by name (Oct 26): kept as a customer with just
// that name, so the job shows it on Today, the calendar and the website like
// anyone else's. No service day and no pool, so they're never on a service
// route or a drain list; the details can be filled in later.
// "+ Use <name>" row for a customer search (Nov 5): someone not on the list,
// by name, for a job. Not shown when that exact name is already a customer.
function jobNameOnlyRow(typed, onAdd, css, useClick){
  const t = String(typed || '').trim();
  if(!t || (customers || []).some(c => c && !c.deleted && !c.oneTime && String(c.name || '').trim().toLowerCase() === t.toLowerCase())) return null;
  // Two choices (Nov 14): add them to the customer list, or use the name for
  // this one job only, which isn't saved to the list
  const wrap = document.createElement('div');
  wrap.style.display = 'contents';
  wrap.dataset.addName = '1';
  const mk = (title, sub, keep)=>{
    const row = document.createElement('div');
    row.className = 'press-row';
    row.dataset.keep = keep ? '1' : '0';
    row.style.cssText = css === undefined ? 'padding:9px 12px;cursor:pointer;border-top:1px solid var(--line);font-size:13px;' : css;
    row.innerHTML = '<div style="font-weight:600;"></div><div style="font-size:11.5px;color:var(--muted);"></div>';
    row.firstChild.textContent = title;
    row.lastChild.textContent = sub;
    const go = e=>{ e.preventDefault(); onAdd(t, keep); };
    if(useClick){ row.addEventListener('click', go); }
    else { row.addEventListener('mousedown', go); row.addEventListener('touchstart', go, {passive: false}); }
    wrap.appendChild(row);
  };
  mk('+ Add “' + t + '” to customers', 'Saved to your customer list', true);
  mk('Use “' + t + '” this one time', 'Not saved — only for this job', false);
  return wrap;
}

// The quote email's body (Nov 1): a few words between the customer and the
// items. {first name} becomes the customer's first name ("there" if none).
function quoteBodyText(body, customer){
  const raw = String(customer && customer.name || '').trim();
  const first = (raw.indexOf(',') !== -1 ? raw.split(',')[1] : raw).trim().split(/\s+/)[0] || 'there';
  return String(body || '').replace(/\{\s*first\s*name\s*\}/gi, first).trim();
}

// A sent quote shown in a window (Oct 20): the Approve, Decline and Download
// buttons as in the email, white words on both answers and Decline red, but
// only a look (nothing in them can be pressed)
// How a quote's lines were answered (Nov 1): counts, and whether it's a mix
function quoteLineTally(w){
  const a = w && Array.isArray(w.lineAnswers) ? w.lineAnswers : [];
  const yes = a.filter(x => x === 'approved').length, no = a.filter(x => x === 'denied').length;
  return {yes: yes, no: no, of: (w && w.lineItems || []).length || a.length, mixed: yes > 0 && no > 0 || (yes > 0 && yes < ((w && w.lineItems || []).length || a.length))};
}

function quoteHtmlForLook(html, answers){
  try{
    const doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
    doc.querySelectorAll('a[href*="quote-response"]').forEach(a=>{
      const href = a.getAttribute('href') || '';
      a.removeAttribute('href');
      a.removeAttribute('target');
      a.style.setProperty('pointer-events', 'none', 'important');
      a.style.setProperty('cursor', 'default', 'important');
      // A line's own Approve / Decline (Nov 1) keeps its colours; once the
      // customer has answered that line, their choice is filled in and the
      // other one faded
      const ln = href.match(/[?&]line=(\d+)/);
      if(ln){
        const ans = Array.isArray(answers) ? answers[Number(ln[1])] : null;
        const mine = /[?&]a=deny/.test(href) ? 'denied' : 'approved';
        if(ans === mine){
          const ink = mine === 'denied' ? '#B8492E' : (a.style.borderColor || '#134E4A');
          a.style.setProperty('background', ink, 'important');
          a.querySelectorAll('span').forEach(sp => sp.style.setProperty('color', '#ffffff', 'important'));
        } else if(ans) a.style.setProperty('opacity', '.35', 'important');
        return;
      }
      if(/[?&]a=deny/.test(href)){
        a.style.setProperty('background', '#B8492E', 'important');
        a.style.setProperty('color', '#ffffff', 'important');
        a.style.setProperty('border', '1.5px solid #B8492E', 'important');
      } else if(/[?&]a=approve/.test(href)){
        a.style.setProperty('color', '#ffffff', 'important');
      }
    });
    return '<!doctype html>' + doc.documentElement.outerHTML;
  }catch(e){ return html; }
}

// Buttons in an email keep their look (Nov 1): the email's rule that stops
// phones turning numbers and addresses into links also took the white words
// and bold off Approve, Decline, Download and Send a message in mail apps
// that read it (Gmail among them). Each link's own colour, weight and size win.
function emailLinksKeepLook(html){
  return String(html).replace(/<a href="[^"]*"[^>]*>/g, tag => tag
    .replace(/(;|")color:([^;"!]+);/, (m, a, c) => a + 'color:' + c + ' !important;')
    .replace(/font-weight:([^;"!]+);/, (m, w) => 'font-weight:' + w + ' !important;')
    .replace(/font-size:([^;"!]+);/, (m, w) => 'font-size:' + w + ' !important;'));
}

// ---------- The month picker, as a window (Nov 1) ----------
// The calendar icon by the month's name: a window with the year and its
// twelve months. The month on screen is dark; this month is light teal when
// you're looking at another one. Back to this month jumps straight there.
function monthPickWindow(viewMonth, onPick, BTN){
  const now = new Date();
  const thisYear = now.getFullYear(), thisMon = now.getMonth() + 1;
  const [vy, vm] = String(viewMonth).split('-').map(Number);
  let year = vy || thisYear;
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:360px;width:100%;text-align:left;';
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  const mk = (text, cls, css)=>{ const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.style.cssText = css; b.textContent = text; return b; };
  function drawWin(){
    box.innerHTML = '';
    const top = document.createElement('div');
    top.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:12px;';
    const h = document.createElement('h3'); h.style.cssText = 'font-size:16px;margin:0;'; h.textContent = 'Go to a month';
    const x = mk('Close', 'btn-ghost', 'width:auto;flex:0 0 auto;padding:5px 12px;font-size:12.5px;');
    x.addEventListener('click', close);
    top.appendChild(h); top.appendChild(x); box.appendChild(top);
    const yr = document.createElement('div');
    yr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:10px;';
    const yP = mk('\u2039', 'btn-ghost', 'width:40px;flex:0 0 40px;padding:5px 0;');
    const yN = mk('\u203a', 'btn-ghost', 'width:40px;flex:0 0 40px;padding:5px 0;');
    const yL = document.createElement('b'); yL.style.cssText = 'font-size:16px;'; yL.textContent = String(year);
    yP.addEventListener('click', ()=>{ year--; drawWin(); });
    yN.addEventListener('click', ()=>{ year++; drawWin(); });
    yr.appendChild(yP); yr.appendChild(yL); yr.appendChild(yN); box.appendChild(yr);
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:7px;';
    for(let i = 0; i < 12; i++){
      const viewing = year === vy && i + 1 === vm;
      const current = year === thisYear && i + 1 === thisMon && !viewing;
      const b = mk(new Date(2000, i, 1).toLocaleDateString(undefined, {month: 'short'}), viewing ? 'btn-primary' : 'btn-ghost',
        'width:100%;padding:9px 0;font-size:' + BTN + 'px;' + (current ? 'background:var(--teal-pale);border-color:#9CC5BF;color:var(--ink);' : ''));
      if(current) b.title = 'This month';
      b.addEventListener('click', ()=>{ close(); onPick(year + '-' + String(i + 1).padStart(2, '0')); });
      grid.appendChild(b);
    }
    box.appendChild(grid);
    // Looking at another month: straight back to this one
    if(!(vy === thisYear && vm === thisMon)){
      const back = mk('Back to this month', 'btn-ghost', 'display:block;width:100%;margin-top:12px;');
      back.addEventListener('click', ()=>{ close(); onPick(thisYear + '-' + String(thisMon).padStart(2, '0')); });
      box.appendChild(back);
    }
  }
  drawWin();
}

// ---------- Where the technician started and finished ----------
// Shown in the report on the website and in the apps, never in the customer's
// email. Two pins on a map: where the phone was when the report was started,
// and when its last page was reached.
function metresBetween(a, b){
  const R = 6371000, rad = x => x * Math.PI / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

function distanceText(m){
  const ft = Math.round(m * 3.28084);
  return ft < 1000 ? ft + ' ft' : (m / 1609.34).toFixed(1) + ' mi';
}

function ensureMapLibrary(){
  if(window.L && window.L.map) return Promise.resolve(true);
  return new Promise(resolve=>{
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css';
    document.head.appendChild(css);
    const js = document.createElement('script');
    js.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.js';
    js.onload = ()=> resolve(!!(window.L && window.L.map));
    js.onerror = ()=> resolve(false);
    document.head.appendChild(js);
  });
}

function visitLocationButton(customer, loc){
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost';
  btn.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;margin-top:8px;';
  btn.textContent = 'Show start and end on a map';
  btn.title = 'Where the technician started and finished \u2014 not in the customer\u2019s email';
  btn.addEventListener('click', e=>{ e.stopPropagation(); openVisitLocationMap(customer, loc); });
  return btn;
}

async function openVisitLocationMap(customer, loc){
  const start = loc && loc.start, end = loc && loc.end;
  const home = customer && typeof customer.lat === 'number' && typeof customer.lng === 'number'
    ? {lat: customer.lat, lng: customer.lng} : null;
  const time = p => p && p.at ? new Date(p.at).toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : '';
  const lines = [];
  if(start) lines.push('Started ' + time(start) + (home ? ' \u00b7 ' + distanceText(metresBetween(start, home)) + ' from the address' : ''));
  else lines.push('No start location (the phone gave none)');
  if(end) lines.push('Finished ' + time(end) + (home ? ' \u00b7 ' + distanceText(metresBetween(end, home)) + ' from the address' : ''));
  else lines.push('No finish location (the phone gave none)');
  if(start && end){
    const mins = Math.round((new Date(end.at) - new Date(start.at)) / 60000);
    if(mins >= 0) lines.push('On site about ' + mins + ' min');
  }
  const worst = Math.max(start ? start.acc || 0 : 0, end ? end.acc || 0 : 0);
  if(worst) lines.push('GPS accurate to about ' + distanceText(worst));

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:560px;width:100%;">'
    + '<h3 style="font-size:16px;margin:0 0 4px;">Start and finish</h3>'
    + '<p style="font-size:12px;color:var(--muted);margin:0 0 10px;">' + (customer ? customer.name : '') + ' \u00b7 internal only, not emailed</p>'
    + '<div data-map style="height:300px;border-radius:10px;border:1px solid var(--line);background:var(--surface);"></div>'
    + '<div data-lines style="font-size:13px;margin:10px 0 12px;line-height:1.6;"></div>'
    + '<button class="btn btn-primary" type="button" data-close style="width:100%;">Close</button></div>';
  document.body.appendChild(overlay);
  overlay.querySelector('[data-lines]').innerHTML = lines.map(t => '<div>' + t + '</div>').join('');
  overlay.querySelector('[data-close]').addEventListener('click', ()=> overlay.remove());
  const box = overlay.querySelector('[data-map]');
  const points = [start, end].filter(Boolean);
  if(!points.length){ box.innerHTML = '<div style="padding:20px;font-size:13px;color:var(--muted);">No locations for this visit.</div>'; return; }
  const ok = await ensureMapLibrary();
  if(!ok){
    box.innerHTML = '<div style="padding:16px;font-size:13px;">The map couldn\u2019t load (no signal?).<br>'
      + points.map((p, i) => (p === start ? 'Start' : 'Finish') + ': ' + p.lat.toFixed(5) + ', ' + p.lng.toFixed(5)).join('<br>') + '</div>';
    return;
  }
  const map = L.map(box, {zoomControl: true});
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; OpenStreetMap'}).addTo(map);
  const pin = (p, colour, label)=> L.circleMarker([p.lat, p.lng], {radius: 9, color: '#fff', weight: 2, fillColor: colour, fillOpacity: 1})
    .addTo(map).bindTooltip(label + (p.at ? ' ' + time(p) : ''), {permanent: true, direction: 'top', offset: [0, -8]});
  const all = [];
  if(home){ L.circleMarker([home.lat, home.lng], {radius: 6, color: '#fff', weight: 2, fillColor: '#5E7371', fillOpacity: 1}).addTo(map).bindTooltip('Address'); all.push([home.lat, home.lng]); }
  if(start){ pin(start, '#3E8F5F', 'Start'); all.push([start.lat, start.lng]); }
  if(end){ pin(end, '#B8492E', 'Finish'); all.push([end.lat, end.lng]); }
  if(all.length === 1) map.setView(all[0], 18); else map.fitBounds(all, {padding: [40, 40], maxZoom: 19});
  setTimeout(()=> map.invalidateSize(), 60);
}

// Customer names and addresses go straight into emailed HTML, so anything that
// would break the markup (an ampersand in "Smith & Sons", a stray angle bracket)
// has to be neutralised first.
function esc(s){
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// Refresh the offline readout whenever the settings page is opened
async function renderOfflineStatus(){
  const el = document.getElementById('offlineStatus');
  if(!el) return;
  el.textContent = await offlineStatusText();
}

function offlineBadge(){
  return document.getElementById('offlineBadge');
}

function showOfflineState(){
  const el = offlineBadge();
  if(!el) return;
  if(!navigator.onLine){
    el.textContent = offlineReady
      ? 'Offline \u2014 working from this device'
      : 'Offline \u2014 some things may not load';
    el.style.background = offlineReady ? '#0F766E' : '#8C3B2A';
    el.style.color = '#fff';
    el.style.display = 'block';
    return;
  }
  el.style.display = 'none';
}

// Says plainly whether this device can open the app without a connection
async function offlineStatusText(){
  if(!('serviceWorker' in navigator)){
    return 'This browser cannot store the app for offline use.';
  }
  try{
    const reg = await navigator.serviceWorker.getRegistration();
    if(!reg || !reg.active){
      return 'Not stored yet. Stay on this page for a moment with a connection, '
           + 'then it will open without one.';
    }
    const names = await caches.keys();
    const mine = names.filter(n => n.indexOf('poollog') === 0);
    if(!mine.length) return 'Registered, but nothing is stored yet. Reload once with a connection.';
    const cache = await caches.open(mine[0]);
    const kept = await cache.keys();
    return 'Ready \u2014 ' + kept.length + ' file' + (kept.length === 1 ? '' : 's')
         + ' stored on this device. The app will open without a connection.';
  }catch(e){
    return 'Could not check offline storage on this device.';
  }
}

// ---------- Show / hide a password ----------
// Every password field gets an eye button. Typing a password blind on a phone,
// in sunlight, with wet hands is how people end up locked out of their own app.
function addPasswordReveal(input){
  if(!input || input.dataset.revealAdded === '1') return;
  input.dataset.revealAdded = '1';

  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:relative;display:block;';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  input.style.paddingRight = '46px';

  const btn = document.createElement('button');
  btn.type = 'button';
  btn.setAttribute('aria-label', 'Show password');
  btn.title = 'Show password';
  btn.style.cssText = 'position:absolute;right:6px;top:50%;transform:translateY(-50%);'
    + 'width:34px;height:34px;padding:0;border:none;background:none;cursor:pointer;'
    + 'display:flex;align-items:center;justify-content:center;color:var(--muted);';

  // Drawn rather than a font glyph, so it looks the same on every device
  const eyeOpen = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" '
    + 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7-11-7-11-7z"></path>'
    + '<circle cx="12" cy="12" r="3"></circle></svg>';
  const eyeShut = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" '
    + 'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">'
    + '<path d="M17.9 17.9A10.7 10.7 0 0 1 12 19c-7 0-11-7-11-7a19.6 19.6 0 0 1 5.1-5.9"></path>'
    + '<path d="M9.9 4.2A10.9 10.9 0 0 1 12 4c7 0 11 7 11 7a19.7 19.7 0 0 1-2.2 3.2"></path>'
    + '<path d="M14.1 14.1a3 3 0 1 1-4.2-4.2"></path>'
    + '<line x1="2" y1="2" x2="22" y2="22"></line></svg>';

  btn.innerHTML = eyeOpen;
  const hide = ()=>{
    if(input.type !== 'text') return;
    input.type = 'password';
    btn.innerHTML = eyeOpen;
    btn.title = 'Show password';
    btn.setAttribute('aria-label', 'Show password');
  };

  btn.addEventListener('click', ()=>{
    const showing = input.type === 'text';
    input.type = showing ? 'password' : 'text';
    btn.innerHTML = showing ? eyeOpen : eyeShut;
    const label = showing ? 'Show password' : 'Hide password';
    btn.title = label;
    btn.setAttribute('aria-label', label);
    input.focus();
  });

  // A revealed password must never stay revealed. Leaving the page, switching
  // away from the app, or locking the phone all put it back — otherwise it sits
  // there in plain text for whoever picks the device up next.
  input.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', ()=>{ if(document.hidden) hide(); });
  window.addEventListener('pagehide', hide);
  window.addEventListener('blur', hide);
  if(typeof switchView === 'function' && !window.__hideOnViewChange){
    window.__hideOnViewChange = [];
    const realSwitch = switchView;
    switchView = function(){
      (window.__hideOnViewChange || []).forEach(fn => { try{ fn(); }catch(e){} });
      return realSwitch.apply(this, arguments);
    };
  }
  if(window.__hideOnViewChange) window.__hideOnViewChange.push(hide);

  wrap.appendChild(btn);
}

// Catches every password field in the page, including any added later
function addPasswordReveals(){
  document.querySelectorAll('input[type="password"]').forEach(addPasswordReveal);
}

// ---------- Phone number formatting ----------
// Typed digits become (623) 555-0142 as they go in. Nobody wants to type
// brackets on a phone keypad, and a list where every number is punctuated
// differently is harder to scan.
function formatPhoneNumber(raw){
  const s = String(raw == null ? '' : raw);

  // A number written for somewhere else — a +country code, an extension — is
  // left exactly as typed rather than mangled into a US shape.
  if(/[+a-zA-Z]/.test(s)) return s;

  const digits = s.replace(/\D/g, '');

  // 11 digits starting with 1 is the same number with a country code
  const d = (digits.length === 11 && digits.charAt(0) === '1')
    ? digits.slice(1) : digits;

  if(d.length === 0) return '';
  if(d.length <= 3) return d.length === 3 && /\)|-/.test(s) ? '(' + d + ') ' : d;
  if(d.length <= 6) return '(' + d.slice(0,3) + ') ' + d.slice(3);
  if(d.length <= 10) return '(' + d.slice(0,3) + ') ' + d.slice(3,6) + '-' + d.slice(6);

  // Longer than a US number — leave it be rather than cutting digits off
  return s;
}

// Formats as the person types, without fighting them: the caret stays where
// they expect and deleting a bracket does not immediately put it back.
function attachPhoneFormatting(input){
  if(!input || input.dataset.phoneFormatted === '1') return;
  input.dataset.phoneFormatted = '1';
  if(!input.getAttribute('inputmode')) input.setAttribute('inputmode', 'tel');

  let lastLength = 0;
  input.addEventListener('input', ()=>{
    const before = input.value;
    // Deleting backwards through punctuation should just delete
    const deleting = before.length < lastLength;
    lastLength = before.length;
    if(deleting) return;

    const formatted = formatPhoneNumber(before);
    if(formatted !== before){
      const atEnd = input.selectionStart === before.length;
      input.value = formatted;
      if(atEnd){
        input.selectionStart = input.selectionEnd = formatted.length;
      }
    }
  });

  // Tidy it up on the way out, so a half-typed number still lands formatted
  input.addEventListener('blur', ()=>{
    const tidy = formatPhoneNumber(input.value);
    if(tidy !== input.value){
      input.value = tidy;
      input.dispatchEvent(new Event('change', {bubbles: true}));
    }
    lastLength = input.value.length;
  });
}

// Every phone field in the page, including any added later
function attachAllPhoneFormatting(){
  document.querySelectorAll('input[type="tel"]').forEach(attachPhoneFormatting);
}

// ---- Your logo in the emails (Nov 5) ----
// The logo and where it sits are kept with the report email style, so both
// the website and the phones read the same. Every emailed header is passed
// through emailApplyLogo; on the way out, the picture becomes an attachment
// the email refers to by id (mail apps block pictures embedded as text).
function emailLogoSettings(){
  const s = lsGet('reportEmailStyle') || {};
  return {logo: typeof s.logo === 'string' && s.logo.indexOf('data:image/') === 0 ? s.logo : '',
          pos: ['beside', 'above', 'badge'].indexOf(s.logoPos) !== -1 ? s.logoPos : 'beside'};
}

function emailApplyLogo(html){
  html = String(html || '');
  const L = emailLogoSettings();
  if(!L.logo || html.indexOf('data-weir-logo') !== -1) return html;
  const re = /<tr><td style="background:(#[0-9A-Fa-f]{3,6});padding:22px 26px;">([\s\S]*?)<\/td><\/tr>/;
  const m = html.match(re);
  if(!m) return html;
  const colour = m[1], inner = m[2];
  const img = (h, extra)=> '<img data-weir-logo="1" src="' + L.logo + '" height="' + h + '" alt="" '
    + 'style="display:block;border:0;height:' + h + 'px;width:auto;max-width:240px;' + extra + '">';
  let out;
  if(L.pos === 'above'){
    out = '<tr><td style="background:#FFFFFF;padding:22px 26px 16px;text-align:center;border-bottom:1px solid #E6E9E8;">'
      + '<img data-weir-logo="1" src="' + L.logo + '" height="96" alt="" style="display:inline-block;border:0;height:96px;width:auto;max-width:240px;"></td></tr>'
      + '<tr><td style="background:' + colour + ';padding:16px 26px;text-align:center;">' + inner + '</td></tr>';
  } else if(L.pos === 'badge'){
    out = '<tr><td style="background:' + colour + ';padding:20px 26px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>'
      + '<td style="vertical-align:middle;">' + inner + '</td>'
      + '<td align="right" style="vertical-align:middle;padding-left:14px;">'
      + '<table role="presentation" align="right" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#FFFFFF;border-radius:12px;padding:5px;">' + img(54, 'border-radius:8px;') + '</td></tr></table></td></tr></table></td></tr>';
  } else {
    out = '<tr><td style="background:' + colour + ';padding:18px 26px;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr>'
      + '<td style="padding-right:14px;vertical-align:middle;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="background:#FFFFFF;border-radius:10px;padding:4px;">' + img(48, 'border-radius:7px;') + '</td></tr></table></td>'
      + '<td style="vertical-align:middle;">' + inner + '</td></tr></table></td></tr>';
  }
  return html.replace(re, function(){ return out; });
}
