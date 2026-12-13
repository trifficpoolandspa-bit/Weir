// web-02-functions-pool-drains-oct-8.js
// Part 2 of 9 of the website's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

// A Drain every menu: the usual choices, any other number already chosen, and
// Custom… to type one (Oct 10). first: an extra first option [value, words].
function pdFillEveryMenu(sel, current, first){
  sel.innerHTML = '';
  const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
  if(first) add(first[0], first[1]);
  const have = DRAIN_EVERY_CHOICES.slice();
  if(Number(current) && have.indexOf(Number(current)) === -1) have.push(Number(current));
  have.sort((a, b) => a - b).forEach(m => add(String(m), pdEveryText(m)));
  add('custom', 'Custom\u2026');
  sel.value = Number(current) ? String(Number(current)) : (first ? first[0] : String(DRAIN_EVERY_CHOICES[0]));
}

async function pdAskCustomEvery(){
  const v = await promptDialog('Drain every how many months?', 'e.g. 30');
  const m = Math.round(Number(String(v || '').replace(/[^0-9.]/g, '')));
  if(!m) return 0;
  if(m < 1 || m > 240){ showToast('Choose between 1 and 240 months'); return 0; }
  return m;
}

function saveDrainGroups(){
  lsSet('drainGroups', drainGroups);
  // A scheduled group's route follows every change to it (Oct 10)
  try{ drainGroups.forEach(g => { if(g.finalized) pdSyncGroupRecords(g); }); }catch(e){ weirProblem('saveDrainGroups', e); }
}

// On the drain calendar, not drained yet, from today on
function pdIsScheduled(c){
  try{
    const today = pdToday();
    return pdCal().some(e => e && e.customerId === c.id && e.date >= today && !((pdCalRecord(e) || {}).status === 'done'))
      || (typeof pdOpenGroupFor === 'function' && !!pdOpenGroupFor(c.id));
  }catch(e){ return false; }
}

function pdSortList(list, how){
  const byName = (a, b) => sortKeyName(a.name).localeCompare(sortKeyName(b.name));
  const gallons = c=>{ try{ const sz = waterBodySize(c, 'pool'); const n = parseFloat(String((sz && sz.amount) || '').replace(/[^0-9.]/g, '')); return isNaN(n) ? -1 : n; }catch(e){ return -1; } };
  const cmp = {
    sched: (a, b) => (pdIsScheduled(b) - pdIsScheduled(a)) || byName(a, b),
    unsched: (a, b) => (pdIsScheduled(a) - pdIsScheduled(b)) || byName(a, b),
    // No date goes last for due, first for last drained (never drained is longest ago)
    due: (a, b) => { const x = pdDue(a) || '9999', y = pdDue(b) || '9999'; return x.localeCompare(y) || byName(a, b); },
    last: (a, b) => { const x = pdLast(a) || '', y = pdLast(b) || ''; return x.localeCompare(y) || byName(a, b); },
    tech: (a, b) => { const x = technicianNameById(a.technicianId) || '\uffff', y = technicianNameById(b.technicianId) || '\uffff'; return x.localeCompare(y, undefined, {sensitivity: 'base'}) || byName(a, b); },
    area: (a, b) => { const x = String(a.city || a.zip || '\uffff'), y = String(b.city || b.zip || '\uffff'); return x.localeCompare(y, undefined, {sensitivity: 'base'}) || byName(a, b); },
    size: (a, b) => (gallons(b) - gallons(a)) || byName(a, b)
  }[how] || byName;
  return list.slice().sort(cmp);
}

// The Sort button beside Select all, with its short menu
function pdSortButton(key){
  const wrap = document.createElement('span');
  wrap.style.cssText = 'position:relative;display:inline-flex;';
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn-ghost';
  b.style.cssText = 'width:auto;padding:4px 10px;font-size:12px;';
  const now = drainBucketSort[key] || 'name';
  b.textContent = '\u21c5 Sort: ' + (DRAIN_SORTS.find(x => x[0] === now) || DRAIN_SORTS[2])[1] + ' \u25be';
  wrap.appendChild(b);
  b.addEventListener('click', e=>{
    e.preventDefault(); e.stopPropagation();
    const open = wrap.querySelector('[data-sort-menu]');
    if(open){ open.remove(); return; }
    const menu = document.createElement('div');
    menu.dataset.sortMenu = '1';
    menu.style.cssText = 'position:absolute;top:calc(100% + 4px);left:0;z-index:30;width:260px;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 8px 24px rgba(14,74,77,.18);padding:6px;';
    DRAIN_SORTS.forEach(([k, label])=>{
      const it = document.createElement('div');
      it.className = 'press-row';
      it.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:8px;font-size:13px;font-weight:600;color:var(--ink);cursor:pointer;text-transform:none;letter-spacing:0;' + (k === now ? 'background:var(--teal-pale);' : '');
      it.innerHTML = '<span style="width:14px;color:var(--ink);font-weight:800;">' + (k === now ? '\u2713' : '') + '</span>';
      it.appendChild(document.createTextNode(label));
      it.addEventListener('click', ev=>{ ev.preventDefault(); ev.stopPropagation(); drainBucketSort[key] = k; delete drainBucketPage[key]; renderPoolDrains(); });
      menu.appendChild(it);
    });
    wrap.appendChild(menu);
    // A click anywhere else closes it
    setTimeout(()=> document.addEventListener('click', function off(){ menu.remove(); document.removeEventListener('click', off, true); }, true), 0);
  });
  return wrap;
}

// Leaving the Drains tab (Oct 13): nobody ticked, every list closed and on
// its first page. What's on the drain calendar stays exactly as it is.
// Leaving Drains, Filter cleans or the Calendar: All technicians, and no day
// chosen on the calendar, next time
function wcCalResetOnLeave(which){
  try{
    if(which === 'drains'){
      const t = document.getElementById('drainTech'); if(t) t.value = '';
    }
    if(which === 'filters'){
      const t = document.getElementById('filterGroupTech'); if(t) t.value = '';
    }
    // The Calendar (Oct 18): drawn fresh on the way back, on this month
    if(which === 'calendar'){
      const h = document.getElementById('wcCalendarCard'); if(h){ h._refresh = null; h._month = null; }
    }
  }catch(e){}
}

function pdResetOnLeave(){
  try{ wcCalResetOnLeave('drains'); }catch(e){}
  try{
    drainPicked.clear();
    openDrainBuckets.clear();
    Object.keys(drainBucketPage).forEach(k => delete drainBucketPage[k]);
    renderPoolDrains();
  }catch(e){}
}

function pdToday(){
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function pdEveryText(m){
  m = Number(m) || 36;
  if(m % 12 === 0) return (m / 12) + (m === 12 ? ' year' : ' years');
  return m + ' months';
}

function pdCompanyEvery(){ return Number(appSettings.drainEveryMonths) || 36; }

// Each body of water keeps its own drains and how often (Oct 10). A drain with
// no body on it (from before, or done in the app) is the first body's.
function pdBodies(c){
  try{ return orderedBodiesFor(c, bodiesForCustomer(c)); }catch(e){ return [{key: 'pool', label: 'Pool'}]; }
}

function pdFirstBody(c){ const b = pdBodies(c); return b.length ? b[0].key : 'pool'; }

function pdBodyOf(c, d){ return (d && d.body) || pdFirstBody(c); }

function pdEvery(c, body){
  if(body === undefined) body = pdFirstBody(c);
  const own = c && c.drainEveryByBody && Number(c.drainEveryByBody[body]);
  if(own) return own;
  return (body === pdFirstBody(c) && Number(c && c.drainEveryMonths)) || pdCompanyEvery();
}

// A body's own choice (or the customer's for their first body), if any
function pdOwnEvery(c, body){
  const own = c && c.drainEveryByBody && Number(c.drainEveryByBody[body]);
  if(own) return own;
  return body === pdFirstBody(c) ? (Number(c && c.drainEveryMonths) || 0) : 0;
}

function pdDrains(c, body){
  return (Array.isArray(c && c.drains) ? c.drains : [])
    .filter(d => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date || '') && (body === undefined || pdBodyOf(c, d) === body))
    .slice().sort((a, b) => b.date.localeCompare(a.date));
}

// The body due soonest decides where the customer is listed
function pdSoonestBody(c){
  if(c && c.__rowBody) return c.__rowBody;   // a list row for one body of water (Dec 10)
  const withDrains = pdBodies(c).filter(b => pdDrains(c, b.key).length);
  if(!withDrains.length) return pdFirstBody(c);
  return withDrains.map(b => ({k: b.key, due: pdAddMonths(pdDrains(c, b.key)[0].date, pdEvery(c, b.key))}))
    .sort((a, b) => a.due.localeCompare(b.due))[0].k;
}

// The day the water went back in (Dec 9): a finished Clean & refill that follows
// the latest drain is the date the pool counts as drained; with only a drain,
// the drain's own day
function pdRefillDoneDate(c, drainDate){
  let best = '';
  (typeof tasks !== 'undefined' ? tasks : []).forEach(t=>{
    if(!t || !t.refillOf || !t.done || (t.customerIds || []).map(String).indexOf(String(c.id)) === -1) return;
    let d = t.date || '';
    if(t.doneAt && !isNaN(new Date(t.doneAt))){ try{ d = owLocalISO(new Date(t.doneAt)); }catch(e){} }
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < drainDate || d > pdAddMonths(drainDate, 1)) return;
    if(d > best) best = d;
  });
  return best;
}

function pdLast(c, body){
  if(body === undefined) body = pdSoonestBody(c);
  const l = pdDrains(c, body);
  if(!l.length) return '';
  return pdRefillDoneDate(c, l[0].date) || l[0].date;
}

// A date some months on, as YYYY-MM-DD; the 31st of a short month lands on its last day
function pdAddMonths(iso, months){
  const [y, m, d] = iso.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12), nm = ((total % 12) + 12) % 12;
  const last = new Date(ny, nm + 1, 0).getDate();
  return ny + '-' + String(nm + 1).padStart(2, '0') + '-' + String(Math.min(d, last)).padStart(2, '0');
}

function pdDue(c, body){
  if(body === undefined) body = pdSoonestBody(c);
  const l = pdLast(c, body); return l ? pdAddMonths(l, pdEvery(c, body)) : '';
}

function pdBucket(c){
  // The customer drains it themselves (Oct 10): their own list, no reminders
  if(c && c.drainsSelf) return 'self';
  const due = pdDue(c);
  if(!due) return 'never';
  const today = pdToday();
  if(due < today) return 'overdue';
  if(due <= pdAddMonths(today, DRAIN_SOON_MONTHS)) return 'soon';
  return 'later';
}

function pdDate(iso, withDay){
  if(!iso) return '';
  return new Date(iso + 'T12:00:00').toLocaleDateString(undefined,
    withDay ? {weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'} : {month: 'short', day: 'numeric', year: 'numeric'});
}

// "8 months ago", "in 2 years 3 months"
function pdSpan(iso){
  const today = pdToday();
  const [a, b] = iso < today ? [iso, today] : [today, iso];
  const [y1, m1, d1] = a.split('-').map(Number), [y2, m2, d2] = b.split('-').map(Number);
  let months = (y2 - y1) * 12 + (m2 - m1) - (d2 < d1 ? 1 : 0);
  let text;
  if(months < 1){
    const days = Math.round((new Date(b + 'T12:00:00') - new Date(a + 'T12:00:00')) / 86400000);
    if(days === 0) return 'today';
    text = days + (days === 1 ? ' day' : ' days');
  } else {
    const y = Math.floor(months / 12), m = months % 12;
    text = [y ? y + (y === 1 ? ' year' : ' years') : '', m ? m + (m === 1 ? ' month' : ' months') : ''].filter(Boolean).join(' ');
  }
  return iso < today ? text + ' ago' : 'in ' + text;
}

// Only customers with a pool, still active, for the technician chosen
function pdShownCustomers(){
  const tech = (document.getElementById('drainTech') || {}).value || '';
  const term = String((document.getElementById('drainSearch') || {}).value || '').trim().toLowerCase();
  // Every active customer, whatever bodies of water they have (Oct 10: spa,
  // fountain or pond only were left out)
  return customers.filter(c => c && c.active !== false && !c.deleted && !c.oneTime
    && (!tech || (tech === 'none' ? !c.technicianId : String(c.technicianId || '') === tech))
    && (!term || matchesSearch(c, term) || displayName(c.name).toLowerCase().includes(term)));
}

function pdSearching(){ return !!String((document.getElementById('drainSearch') || {}).value || '').trim(); }

// A group still to be drained that this customer is in, if any
// The real customer behind a list row (Dec 10): a customer with several bodies of
// water is listed once per body, each row a thin view whose own body decides its
// last drained, next due and list; changes always go to the real record
function pdReal(c){ return (c && c.__real) || c; }

// One row per body of water when the customer has more than one
function pdListRows(c){
  const bodies = pdBodies(c);
  if(bodies.length < 2) return [c];
  return bodies.map(b => { const v = Object.create(c); v.__rowBody = b.key; v.__real = c; return v; });
}

// The badge beside the name (Dec 10): Hot tub for a spa, the feature's own name
// for a fountain or other water feature; the pool is named only when it shares
// the customer with other bodies of water
function pdBodyBadge(c, key){
  const bodies = pdBodies(c);
  const cat = pdBodyCategory(c, key);
  if(cat === 'pool') return bodies.length > 1 ? {text: 'Pool', bg: '#E3EEF8', fg: '#1D4B73'} : null;
  if(cat === 'spa') return {text: 'Hot tub', bg: '#FBE7DF', fg: '#7A3418'};
  return {text: pdBodyLabel(c, key) || 'Water feature', bg: '#DDF1EA', fg: '#0B5240'};
}

function pdOpenGroupFor(cid){
  return drainGroups.find(g => (g.customerIds || []).indexOf(cid) !== -1 && !pdGroupDrained(g, cid));
}

function pdGroupDrained(g, cid){
  const c = customers.find(x => x.id === cid);
  return !!c && pdDrains(c).some(d => d.groupId === g.id);
}

function pdRecord(cids, date, groupId, body){
  let n = 0;
  cids.forEach(cid=>{
    const c = customers.find(x => x.id === cid);
    if(!c) return;
    const list = Array.isArray(c.drains) ? c.drains.slice() : [];
    const forBody = body || pdFirstBody(c);
    const same = d => d && d.date === date && pdBodyOf(c, d) === forBody;
    // The same day twice is one drain (for the same body of water)
    if(list.some(same)){
      if(groupId) list.forEach(d => { if(same(d) && !d.groupId) d.groupId = groupId; });
    } else {
      const d = {date};
      if(groupId) d.groupId = groupId;
      if(body && body !== pdFirstBody(c)) d.body = body;
      list.push(d);
    }
    c.drains = list;
    n++;
  });
  if(n) saveCustomers();
  // Drained here: off the technician's route too (Oct 10)
  if(n){ try{ drainGroups.forEach(g => { if(g.finalized) pdSyncGroupRecords(g); }); }catch(e){ weirProblem('pdRecord', e); } }
  return n;
}

function pdFillMenus(){
  const techMenu = document.getElementById('drainTech');
  if(techMenu){
    const keep = techMenu.value;
    techMenu.innerHTML = '';
    [['', 'All technicians']].concat(technicians.slice()
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
        .map(t => [String(t.id), t.name || 'Technician']), [['none', 'No technician']])
      .forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; techMenu.appendChild(o); });
    techMenu.value = Array.from(techMenu.options).some(o => o.value === keep) ? keep : '';
  }
  const every = document.getElementById('drainEvery');
  if(every){
    every.innerHTML = '';
    pdFillEveryMenu(every, pdCompanyEvery());
  }
}

function renderPoolDrains(){
  try{ pdHeadTip(null); }catch(e){}
  // Any other redraw lets the list take its own height again
  if(!pdKeepHeight){ const l = document.getElementById('drainStatusList'); if(l) l.style.minHeight = ''; }
  try{ pdReconcileDone(); }catch(e){}
  // The calendar follows (Oct 18)
  wcalRefresh();
  pdFillMenus();
  const shown = pdShownCustomers();
  const byBucket = {overdue: [], soon: [], never: [], later: [], self: []};
  shown.forEach(c => pdListRows(c).forEach(r => byBucket[pdBucket(r)].push(r)));   // a row for each body of water (Dec 10)
  // Most overdue first; due soonest first; never and up-to-date by name / due
  // Every list A–Z, the same as the Customers tab (Oct 13; they were by due date)
  Object.keys(byBucket).forEach(k => byBucket[k].sort((a, b) => sortKeyName(a.name).localeCompare(sortKeyName(b.name))));
  // Or as each list was sorted with its Sort button (Oct 25)
  Object.keys(byBucket).forEach(k => { if(drainBucketSort[k] && drainBucketSort[k] !== 'name') byBucket[k] = pdSortList(byBucket[k], drainBucketSort[k]); });
  // Ticks only on customers still on screen
  const shownIds = new Set(shown.map(c => c.id));
  Array.from(drainPicked).forEach(id => { if(!shownIds.has(id)) drainPicked.delete(id); });

  const countEl = document.getElementById('drainCount');
  if(countEl){
    countEl.textContent = shown.length + (shown.length === 1 ? ' customer' : ' customers')
      + ' · ' + byBucket.overdue.length + ' overdue'
      + ' · ' + byBucket.soon.length + ' due soon'
      + ' · ' + byBucket.never.length + ' not on record';
  }

  const container = document.getElementById('drainStatusList');
  if(!container) return;
  container.innerHTML = '';
  if(!shown.length){
    container.innerHTML = emptyState(pdSearching() ? 'No customer matches.' : customers.some(c => c.active !== false) ? 'No customers for this technician.' : 'No customers yet.');
    pdRenderSelBar();
    renderDrainGroups();
    return;
  }

  DRAIN_BUCKETS.forEach(b=>{
    const list = byBucket[b.key];
    const isOpen = (openDrainBuckets.has(b.key) || pdSearching()) && list.length > 0;
    const card = document.createElement('div');
    card.style.cssText = 'border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:12px;background:#fff;';

    const head = document.createElement('div');
    head.className = 'fg-head';
    head.style.cssText = 'display:flex;align-items:center;gap:10px;' + (list.length ? 'cursor:pointer;' : '') + (isOpen ? 'margin-bottom:10px;' : '');
    if(list.length) head.title = isOpen ? 'Tap to collapse' : 'Tap to open';
    const chev = document.createElement('span');
    chev.style.cssText = 'color:var(--muted);font-size:15px;flex-shrink:0;' + (list.length ? '' : 'visibility:hidden;');
    chev.textContent = isOpen ? '‹' : '›';
    head.appendChild(chev);
    const dot = document.createElement('span');
    dot.style.cssText = 'width:9px;height:9px;border-radius:50%;flex-shrink:0;background:' + b.tone + ';';
    head.appendChild(dot);
    const title = document.createElement('div');
    title.style.cssText = "font-family:'Space Grotesk',sans-serif;font-size:16px;font-weight:700;";
    title.textContent = b.label;
    head.appendChild(title);
    // The ticked count and its buttons sit on the open list's heading (Nov 1),
    // which is always tall enough for them, so ticking moves nothing
    if(isOpen){
      const slot = document.createElement('span');
      slot.className = 'pd-sel-slot';
      slot.style.cssText = 'display:none;';
      slot.addEventListener('click', e => e.stopPropagation());   // not the heading's open / close
      head.appendChild(slot);
      head.style.minHeight = '51px';    // the buttons (39) and the heading's own padding
    }
    const n = document.createElement('span');
    n.style.cssText = "margin-left:auto;font-family:'JetBrains Mono',monospace;font-size:12.5px;font-weight:600;color:" + (list.length ? b.tone : 'var(--muted)') + ';';
    const nCust = new Set(list.map(r => r.id)).size;
    n.textContent = nCust + (nCust === 1 ? ' customer' : ' customers');
    head.appendChild(n);
    if(list.length){
      head.addEventListener('click', e=>{
        if(e.target.closest('button, input, select, label')) return;
        // Closing a list puts it back on its first page for next time (Oct 11)
        // One list open at a time (Nov 1): opening one closes the others
        if(openDrainBuckets.has(b.key)){ openDrainBuckets.delete(b.key); delete drainBucketPage[b.key]; }
        else {
          openDrainBuckets.forEach(k => { delete drainBucketPage[k]; });
          openDrainBuckets.clear();
          openDrainBuckets.add(b.key);
        }
        renderPoolDrains();
      });
    }
    card.appendChild(head);

    if(isOpen){
      // Tick the whole list at once
      // Only the box and its words tick it (Nov 1); the rest of the line,
      // with Sort and the column headings, is a plain row
      const all = document.createElement('div');
      all.style.cssText = 'display:flex;align-items:center;gap:10px;padding:2px 6px 8px;font-size:12px;font-weight:600;color:var(--muted);';
      const allTick = document.createElement('label');
      allTick.style.cssText = 'display:inline-flex;align-items:center;gap:10px;flex:0 0 auto;cursor:pointer;margin:0;';
      const allBox = document.createElement('input');
      allBox.type = 'checkbox';
      allBox.dataset.selTick = '1';     // not part of a Shift-click range
      allBox.style.cssText = 'margin:0;';   // the filter cleans' size (Oct 25)
      allBox.checked = list.every(c => drainPicked.has(c.id));
      allBox.addEventListener('change', ()=>{
        list.forEach(c => { if(allBox.checked) drainPicked.add(c.id); else drainPicked.delete(c.id); });
        renderPoolDrains();
      });
      allTick.appendChild(allBox);
      allTick.appendChild(document.createTextNode(allBox.checked ? 'Unselect all' : 'Select all'));   // Oct 20
      all.appendChild(allTick);
      all.appendChild(pdSortButton(b.key));
      // The two tick columns' headings, over them (Oct 19)
      const heads = document.createElement('span');
      heads.style.cssText = 'margin-left:auto;display:flex;gap:12px;align-items:flex-end;';   // Email level with Drain and Cleaning (Nov 2)
      // Photo required (Nov 2): one tick for the drain, one for the cleaning visit
      const colHead = (col, word) => '<span data-col="' + col + '" style="flex:0 0 64px;width:64px;text-align:center;font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">' + word + '</span>';
      heads.innerHTML = '<span style="display:flex;flex-direction:column;align-items:center;gap:2px;">'
        + '<span style="font-size:9.5px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);white-space:nowrap;">Photo required</span>'
        + '<span style="display:flex;gap:12px;">' + colHead('photo', 'Drain') + colHead('cleanphoto', 'Cleaning') + '</span></span>'
        + '<span data-col="email" style="flex:0 0 64px;width:64px;text-align:center;font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">Email</span>'
        + '<span style="flex:0 0 150px;"></span><span style="flex:0 0 150px;"></span>';
      // All · None under Photo and Email (Oct 25): everyone in this list at once
      heads.querySelectorAll('[data-col]').forEach(h=>{
        const col = h.dataset.col;
        h.style.display = 'flex'; h.style.flexDirection = 'column'; h.style.alignItems = 'center'; h.style.gap = '3px';
        // What each column does, in a card on hover (Nov 2)
        h.style.cursor = 'help';
        h.addEventListener('mouseenter', ()=> pdHeadTip(h, col));
        h.addEventListener('mouseleave', ()=> pdHeadTip(null));
        const pick = document.createElement('span');
        pick.style.cssText = 'text-transform:none;letter-spacing:0;font-weight:600;white-space:nowrap;color:var(--muted);';
        const link = (word, on)=>{
          const a = document.createElement('span');
          a.textContent = word;
          a.style.cssText = 'color:var(--ink);text-decoration:underline;cursor:pointer;';
          a.title = (on ? 'Tick ' : 'Untick ') + PD_COL_WORDS[col] + ' for everyone in this list';
          a.addEventListener('click', e=>{
            e.preventDefault(); e.stopPropagation();   // not the Select all box this sits in
            list.map(pdReal).filter((c, i, a) => a.indexOf(c) === i).forEach(c=>{
              pdColSet(c, col, on);
              pdApplyCustSettings(c);
            });
            saveCustomers();
            pdKeepHeight = true;
            try{ renderPoolDrains(); } finally { pdKeepHeight = false; }
            showToast(PD_COL_WORDS[col] + (on ? ' on' : ' off') + ' for ' + nCust + (nCust === 1 ? ' customer' : ' customers'));
          });
          return a;
        };
        pick.appendChild(link('All', true));
        pick.appendChild(document.createTextNode(' \u00b7 '));
        pick.appendChild(link('None', false));
        h.appendChild(pick);
      });
      all.appendChild(heads);
      card.appendChild(all);

      // Ten to a page inside the list (Oct 11), each list keeping its own page
      const pages = Math.max(1, Math.ceil(list.length / 10));
      let pg = pdSearching() ? 1 : (drainBucketPage[b.key] || 1);
      if(pg > pages) pg = pages;
      drainBucketPage[b.key] = pg;
      const rows = document.createElement('div');
      rows.dataset.pdRows = b.key;
      list.slice((pg - 1) * 10, pg * 10).forEach(c => rows.appendChild(pdRow(c, b)));
      card.appendChild(rows);
      setTimeout(()=> rows.querySelectorAll('.pd-scroll-name').forEach(webMarqueeIfCut), 0);
      if(list.length > 10){
        card.appendChild(buildListPager(pg, pages, list.length, n=>{
          // The page stays exactly where it is (Oct 11): no scrolling to the
          // list, and a shorter last page doesn't pull everything up
          const keep = [document.scrollingElement || document.documentElement].concat(Array.from(document.querySelectorAll('.main-col, main')));
          const at = keep.map(el => el.scrollTop);
          const list0 = document.getElementById('drainStatusList');
          if(list0) list0.style.minHeight = list0.offsetHeight + 'px';
          drainBucketPage[b.key] = n;
          pdKeepHeight = true;
          renderPoolDrains();
          pdKeepHeight = false;
          keep.forEach((el, i) => { el.scrollTop = at[i]; });
        }, 'margin-top:12px;padding-top:12px;border-top:1px solid var(--line);'));
      }
    }
    container.appendChild(card);
  });
  pdRenderSelBar();
  renderDrainGroups();
}

// A customer's drain settings (Oct 19): Photo required and Email customer,
// ticked to start. Their drains go to the app with them, and any of their
// drains already there and not done follow a change.
function pdCustPhoto(c){ return !(c && c.drainPhotoRequired === false); }

function pdCustEmail(c){ return !(c && c.drainEmailCustomer === false); }

// A photo for the Clean & refill visit (Nov 2): on to start, overnight drains only
function pdCustCleanPhoto(c){ return !(c && c.drainCleanPhotoRequired === false); }

// The column's card under its heading, in the style of the other hover cards
function pdHeadTip(anchor, col){
  let tip = document.getElementById('pdHeadTip');
  if(!anchor || !PD_COL_HELP[col]){ if(tip) tip.remove(); return; }
  if(!tip){ tip = document.createElement('div'); tip.id = 'pdHeadTip'; document.body.appendChild(tip); }
  const W = 240;
  tip.style.cssText = 'position:fixed;z-index:100000;width:' + W + 'px;background:#fff;border:1px solid var(--line);border-radius:12px;'
    + 'box-shadow:0 12px 30px rgba(14,74,77,.2);padding:10px 12px;font-size:13px;pointer-events:none;';
  tip.innerHTML = '';
  const head = document.createElement('div');
  head.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);margin-bottom:6px;';
  head.textContent = PD_COL_HELP[col][0];
  const body = document.createElement('div');
  body.style.cssText = 'padding-top:6px;border-top:1px solid #EEF3F2;line-height:1.5;color:var(--ink);';
  body.textContent = PD_COL_HELP[col][1];
  tip.appendChild(head); tip.appendChild(body);
  const r = anchor.getBoundingClientRect(), h = tip.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - W / 2), window.innerWidth - W - 8);
  let top = r.bottom + 8;
  if(top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
  tip.style.left = left + 'px'; tip.style.top = top + 'px';
}

function pdColGet(c, col){ return col === 'photo' ? pdCustPhoto(c) : col === 'cleanphoto' ? pdCustCleanPhoto(c) : pdCustEmail(c); }

function pdColSet(c, col, on){
  if(col === 'photo') c.drainPhotoRequired = on;
  else if(col === 'cleanphoto') c.drainCleanPhotoRequired = on;
  else c.drainEmailCustomer = on;
}

function pdApplyCustSettings(c){
  const recs = pdScheduled();
  let changed = false;
  recs.forEach(r=>{
    if(!r || String(r.customerId) !== String(c.id) || r.status === 'done') return;
    if(r.photoRequired !== pdCustPhoto(c)){ r.photoRequired = pdCustPhoto(c); changed = true; }
    if(r.emailCustomer !== pdCustEmail(c)){ r.emailCustomer = pdCustEmail(c); changed = true; }
  });
  if(changed) lsSet('scheduledPoolDrains', recs);
  // Their Clean & refill visits not done yet follow the Cleaning tick (Nov 2)
  let tChanged = false;
  (typeof tasks !== 'undefined' ? tasks : []).forEach(t=>{
    if(!t || !t.refillOf || t.done || (t.customerIds || []).indexOf(c.id) === -1) return;
    const want = pdCustCleanPhoto(c);
    if(!!t.photoRequired !== want){ t.photoRequired = want; tChanged = true; }
  });
  if(tChanged){ saveTasks(); try{ renderTaskList(); }catch(e){ weirProblem('pdApplyCustSettings', e); } }
}

function pdTickRange(col, cid, on, listEl){
  const shift = pdTickShift;
  pdTickShift = false;
  const anchor = pdTickAnchor;
  // The list by its name: it's drawn afresh after every tick (Oct 19)
  pdTickAnchor = {col, cid, list: listEl.dataset.pdRows};
  if(!shift || !anchor || anchor.col !== col || anchor.list !== listEl.dataset.pdRows || anchor.cid === cid) return false;
  const ids = Array.from(listEl.querySelectorAll('[data-pd-customer]')).map(r => r.dataset.pdCustomer);
  const a = ids.indexOf(String(anchor.cid)), b = ids.indexOf(String(cid));
  if(a === -1 || b === -1) return false;
  ids.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(id=>{
    const c = customers.find(x => x && String(x.id) === id);
    if(!c) return;
    pdColSet(c, col, on);
    pdApplyCustSettings(c);
  });
  return true;
}

// One tick column on a row: the whole column presses the box, not the row
function pdTickCol(c, col){
  // No cleaning visit without an overnight drain: a dash, same width (Nov 2)
  if(col === 'cleanphoto' && !pdIsOvernight(c)){
    const dash = document.createElement('span');
    dash.style.cssText = 'flex:0 0 76px;width:76px;box-sizing:border-box;margin:0 -6px;display:flex;align-items:center;justify-content:center;color:#B7C4C1;font-weight:700;';
    dash.title = 'Not an overnight drain, so no cleaning visit';
    dash.textContent = '\u2014';
    return dash;
  }
  const lab = document.createElement('label');
  // Its whole column, full height and 6px into the gap each side (Nov 1)
  lab.style.cssText = 'flex:0 0 76px;width:76px;box-sizing:border-box;align-self:stretch;margin:-9px -6px;padding:9px 6px;display:flex;align-items:center;justify-content:center;cursor:pointer;';
  lab.title = col === 'photo' ? 'Photo required to finish the drain in the app' : col === 'cleanphoto' ? 'Photo required to finish the clean & refill in the app' : 'Email the customer when the drain is done';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.style.cssText = 'margin:0;';   // the filter cleans' size (Oct 25)
  box.checked = pdColGet(c, col);
  box.dataset.ownShift = '1';      // its own Shift-click ranges (pdTickRange)
  lab.addEventListener('pointerdown', e=>{ pdTickShift = e.shiftKey; });
  lab.addEventListener('click', e => e.stopPropagation());
  box.addEventListener('change', ()=>{
    const listEl = lab.closest('[data-pd-rows]');
    if(!(listEl && pdTickRange(col, c.id, box.checked, listEl))){
      pdColSet(c, col, box.checked);
      pdApplyCustSettings(c);
    }
    saveCustomers();
    pdKeepHeight = true;
    try{ renderPoolDrains(); } finally { pdKeepHeight = false; }
  });
  lab.appendChild(box);
  return lab;
}

function pdRow(c, b){
  const view = c; c = pdReal(c);
  const rowOwnBody = view.__rowBody || '';
  const row = document.createElement('div');
  row.className = 'press-row';
  row.style.cssText = 'display:flex;align-items:center;gap:12px;padding:9px 6px;border-top:1px solid var(--line);cursor:pointer;border-radius:6px;';
  row.title = 'Open ' + displayName(c.name) + '’s drains';
  row.dataset.pdCustomer = c.id;
  if(rowOwnBody) row.dataset.pdBody = rowOwnBody;
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.style.cssText = 'margin:0;flex-shrink:0;';   // the filter cleans' size (Oct 25)
  box.checked = drainPicked.has(c.id);
  box.addEventListener('click', e => e.stopPropagation());
  // The tick's press area (Nov 1): from the row's left edge to where the name
  // starts, top to bottom, so a near miss ticks instead of opening the window
  const boxCell = document.createElement('label');
  boxCell.style.cssText = 'flex:0 0 auto;align-self:stretch;display:flex;align-items:center;margin:-9px -12px -9px -6px;padding:9px 12px 9px 6px;cursor:pointer;';
  boxCell.title = 'Tick ' + displayName(c.name);
  boxCell.addEventListener('click', e => e.stopPropagation());
  box.addEventListener('change', ()=>{
    if(box.checked) drainPicked.add(c.id); else drainPicked.delete(c.id);
    // The customer's other rows follow (Dec 10)
    document.querySelectorAll('[data-pd-customer]').forEach(r => { if(r !== row && r.dataset.pdCustomer === String(c.id)){ const x = r.querySelector('input[type=checkbox]'); if(x) x.checked = box.checked; } });
    pdRenderSelBar();
    // The list's "Select all" follows
    const card = row.closest('div[style*="border-radius:12px"]');
    const allBox = card && card.querySelector('input[data-sel-tick]');
    if(allBox) allBox.checked = Array.from(card.querySelectorAll('.press-row input[type=checkbox]')).every(x => x.checked);
  });
  boxCell.appendChild(box);
  row.appendChild(boxCell);

  const who = document.createElement('div');
  who.style.cssText = 'flex:1 1 auto;min-width:0;font-size:13.5px;font-weight:600;';
  // Name and address each on one line, sliding across when too long (Oct 19)
  const nm = document.createElement('div');
  nm.className = 'pd-scroll-name';
  nm.style.cssText = 'overflow:hidden;white-space:nowrap;';
  nm.textContent = displayName(c.name || '');
  const ad = document.createElement('div');
  ad.className = 'pd-scroll-name';
  ad.style.cssText = 'overflow:hidden;white-space:nowrap;font-size:11.5px;font-weight:400;color:var(--muted);margin-top:1px;';
  ad.textContent = fullAddressFor(c) || 'No address on file';
  // Beside the name: Hot tub, or the water feature's own name (Dec 10)
  const badge = pdBodyBadge(c, rowOwnBody || pdSoonestBody(c));
  if(badge){
    const nmWrap = document.createElement('div');
    nmWrap.style.cssText = 'display:flex;align-items:center;gap:6px;min-width:0;';
    nm.style.cssText += 'flex:0 1 auto;min-width:0;';
    const bd = document.createElement('span');
    bd.className = 'pd-body-badge';
    bd.style.cssText = 'flex:0 0 auto;font-size:10.5px;font-weight:700;padding:2px 7px;border-radius:6px;white-space:nowrap;background:' + badge.bg + ';color:' + badge.fg + ';';
    bd.textContent = badge.text;
    nmWrap.appendChild(nm); nmWrap.appendChild(bd);
    who.appendChild(nmWrap); who.appendChild(ad);
  } else { who.appendChild(nm); who.appendChild(ad); }
  row.appendChild(who);

  // In a group that hasn't drained yet: its name and date
  const g = pdOpenGroupFor(c.id);
  if(g){
    const tag = document.createElement('span');
    tag.style.cssText = 'flex-shrink:0;background:var(--teal-pale);color:var(--ink);font-size:11px;font-weight:700;padding:3px 8px;border-radius:7px;white-space:nowrap;';
    tag.textContent = (g.name || 'Group') + (g.date ? ' · ' + new Date(g.date + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) : '');
    tag.title = 'In the drain group "' + (g.name || '') + '"';
    row.appendChild(tag);
  }

  // On the drain calendar and not drained yet: the day(s) they're down for (Oct 13)
  try{
    const today = pdToday();
    // Also any drain on the route for them that isn't done (Nov 1), so one
    // scheduled from the app shows even before its calendar entry arrives
    const onRoute = pdScheduled().filter(r => r && String(r.customerId) === String(c.id) && !r.reopened && r.status !== 'done' && r.date && r.date >= today).map(r => r.date);
    const days = pdCal().filter(e => e && e.customerId === c.id && e.date >= today && !((pdCalRecord(e) || {}).status === 'done'))
      .map(e => e.date).concat(onRoute).filter((d, i, a) => a.indexOf(d) === i).sort();
    if(days.length){
      const tag = document.createElement('span');
      tag.style.cssText = 'flex-shrink:0;background:#FBF1DD;color:#8A5E0B;font-size:11px;font-weight:700;padding:3px 8px;border-radius:7px;white-space:nowrap;display:inline-flex;align-items:center;gap:5px;';
      tag.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
      // The words in their own part, so they can slide across when the badge
      // is squeezed on a narrow screen (Nov 2) instead of pushing the columns
      const tagWords = document.createElement('span');
      tagWords.className = 'cal-chip-name';
      tagWords.style.cssText = 'overflow:hidden;white-space:nowrap;min-width:0;';
      tagWords.textContent = 'Scheduled ' + days.map(d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})).join(', ');
      tag.appendChild(tagWords);
      tag.style.maxWidth = '100%';
      // Tight for room: just the date ("Nov 5"), so the name still shows
      setTimeout(()=>{
        try{
          const nb = tag.closest('[data-pd-customer]') && tag.closest('[data-pd-customer]').querySelector('.pd-name-box');
          if(nb && nb.offsetWidth < 90){
            // Under the name instead, with just the date
            const box = nb.parentElement;
            box.style.flexDirection = 'column'; box.style.alignItems = 'flex-start'; box.style.justifyContent = 'center'; box.style.gap = '3px';
            nb.style.width = '100%';
            tagCell.style.margin = '0'; tagCell.style.padding = '0'; tagCell.style.alignSelf = 'flex-start'; tagCell.style.maxWidth = '100%';
            // The full words when they fit under the name, else just the date
            if(box.offsetWidth < 190) tagWords.textContent = days.map(d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'})).join(', ');
          }
          webMarqueeIfCut(tagWords);
        }catch(e){}
      }, 0);
      tag.title = 'On the calendar';
      tag.style.cursor = 'pointer';
      // Just the day's window, over this page (Nov 1); the list catches up
      // with anything added there once it's closed
      const openDay = ev=>{
        ev.stopPropagation();
        openWorkCalendar(days[0], true);
        const host = document.getElementById('wcCalendarCard');
        const watch = setInterval(()=>{
          if(host && host._dayWin && host._dayWin.isConnected) return;
          clearInterval(watch);
          if(workCenterMode === 'drains'){ pdKeepHeight = true; try{ renderPoolDrains(); } finally { pdKeepHeight = false; } }
        }, 300);
      };
      // Its press area (Nov 1): the badge with room round it, the row's full height
      const tagCell = document.createElement('div');
      tagCell.style.cssText = 'flex:0 0 auto;align-self:stretch;display:flex;align-items:center;margin:-9px 0;padding:9px 6px;cursor:pointer;';
      tagCell.title = tag.title;
      tagCell.addEventListener('click', openDay);
      tagCell.appendChild(tag);
      // Beside the name, inside its space (Nov 2): the columns to its right
      // line up on every row whether or not a customer is scheduled
      const nameBox = document.createElement('div');
      nameBox.className = 'pd-name-box';
      nameBox.style.cssText = 'flex:1 1 auto;min-width:0;';
      while(who.firstChild) nameBox.appendChild(who.firstChild);
      who.style.display = 'flex'; who.style.alignItems = 'center'; who.style.gap = '10px'; who.style.alignSelf = 'stretch';
      who.appendChild(nameBox);
      who.appendChild(tagCell);
    }
  }catch(e){}

  // Schedule (Oct 18): a calendar to put this customer on a day
  const sched = document.createElement('button');
  sched.type = 'button';
  sched.className = 'btn btn-ghost';
  sched.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;flex-shrink:0;';
  sched.textContent = 'Schedule';
  sched.title = 'Put ' + displayName(c.name) + ' on a day on the drain calendar';
  sched.addEventListener('click', e=>{ e.stopPropagation(); pdScheduleOne(c, rowOwnBody); });
  // Its press area (Nov 1): the button with room round it, full height
  const schedCell = document.createElement('div');
  schedCell.style.cssText = 'flex:0 0 auto;align-self:stretch;display:flex;align-items:center;margin:-9px -6px -9px -10px;padding:9px 6px 9px 10px;cursor:pointer;';
  schedCell.title = sched.title;
  schedCell.addEventListener('click', e=>{ e.stopPropagation(); if(e.target !== sched) pdScheduleOne(c, rowOwnBody); });
  schedCell.appendChild(sched);
  row.appendChild(schedCell);
  // Photo required and Email customer, after Schedule (Oct 19)
  row.appendChild(pdTickCol(c, 'photo'));
  row.appendChild(pdTickCol(c, 'cleanphoto'));
  row.appendChild(pdTickCol(c, 'email'));

  const rowBody = rowOwnBody || pdSoonestBody(c);
  const last = pdLast(c, rowBody), due = pdDue(c, rowBody);
  const lastCol = document.createElement('div');
  lastCol.style.cssText = 'flex:0 0 150px;width:150px;font-size:12px;color:var(--muted);line-height:1.35;';
  lastCol.innerHTML = '<span style="display:block;font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">Last drained</span>'
    + (last ? '<span style="color:var(--ink);font-weight:600;">' + esc(pdDate(last)) + '</span><span style="display:block;font-size:11px;">' + esc(pdSpan(last)) + '</span>'
            : '<span>Not on record</span>');
  row.appendChild(lastCol);

  const dueCol = document.createElement('div');
  dueCol.style.cssText = 'flex:0 0 150px;width:150px;font-size:12px;color:var(--muted);line-height:1.35;';
  const custom = pdOwnEvery(c, rowBody);
  const bodyName = pdBodies(c).length > 1 ? ((pdBodies(c).find(x => x.key === rowBody) || {}).label || '') : '';
  dueCol.innerHTML = '<span style="display:block;font-size:10.5px;font-weight:700;letter-spacing:.04em;text-transform:uppercase;">Next due</span>'
    + (due ? '<span style="color:' + (b.key === 'overdue' ? 'var(--rust)' : 'var(--ink)') + ';font-weight:600;">' + esc(pdDate(due)) + '</span>'
             + '<span style="display:block;font-size:11px;' + (b.key === 'overdue' ? 'color:var(--rust);' : '') + '">'
             + esc(b.key === 'overdue' ? pdSpan(due).replace(/ ago$/, ' overdue') : pdSpan(due)) + '</span>'
           : '<span>Once a drain is added</span>')
    + (custom || bodyName ? '<span style="display:block;font-size:11px;color:var(--ink);font-weight:600;">'
        + esc([bodyName, custom ? 'every ' + pdEveryText(custom) : ''].filter(Boolean).join(' \u00b7 ').replace(/^every/, 'Every')) + '</span>' : '');
  row.appendChild(dueCol);

  row.addEventListener('click', e=>{
    if(e.target.closest('button, input, select, label')) return;
    openDrainHistory(c);
  });
  return row;
}

// Edit with more than one ticked: their settings in one window. A tick that's
// mixed among them starts as a dash and is only changed if pressed; Drain
// every and Drain price start as "Keep as is".
function pdEditMany(cids){
  const list = cids.map(id => customers.find(c => c && c.id === id)).filter(Boolean);
  if(!list.length) return;
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:420px;width:100%;text-align:left;';
  box.innerHTML = '<h3 style="font-size:15px;margin:0 0 2px;"></h3><div data-names style="margin:2px 0 10px;"></div>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">Anything you change here goes to all of them. Leave a box as \u201cKeep as is\u201d to leave each customer\u2019s own setting alone.</p>'
    + '<div style="padding:0 0 8px;"><label class="pick-row" style="display:inline-flex;padding:0;border:none;font-weight:600;font-size:13px;"><input type="checkbox" data-self style="width:auto;margin:0;"> Customer performs drain</label></div>'
    + '<div style="padding:0 0 12px;"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;"><label class="pick-row" style="display:inline-flex;padding:0;border:none;font-weight:600;font-size:13px;"><input type="checkbox" data-ov style="width:auto;margin:0;"> Overnight drain</label><label data-cleanwrap style="display:inline-flex;align-items:center;gap:8px;margin:0 0 0 auto;font-size:13px;font-weight:600;text-transform:none;letter-spacing:0;color:var(--ink);">Cleaning <select data-clean style="width:auto;padding:6px 30px 6px 10px;font-size:13px;margin:0;"></select></label></div>'
    + '<div data-ovnote style="font-size:11.5px;color:var(--muted);margin:4px 0 0 24px;">Drained one day; cleaned and refilled the next. Scheduling puts both on the calendar.</div></div>'
    + '<label style="font-size:12.5px;font-weight:600;">Drain every</label><select data-every style="margin:4px 0 14px;"></select>'
    + '<label style="font-size:12.5px;font-weight:600;">Drain price</label>'
    + '<div style="position:relative;margin:4px 0 14px;"><span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--muted);font-size:15px;pointer-events:none;">$</span><input data-price inputmode="decimal" placeholder="Keep as is" autocomplete="off" style="padding-left:24px;"></div>'
    + '<label style="font-size:12.5px;font-weight:600;">Add a drain done on</label>'
    + '<div style="display:flex;gap:8px;align-items:center;margin:4px 0 14px;"><input type="date" data-date style="flex:1;"><button type="button" class="btn btn-primary" data-add style="width:auto;"></button></div>'
    + '<div class="btn-row"><button type="button" class="btn btn-ghost" data-cancel style="flex:1;">Cancel</button><button type="button" class="btn btn-primary" data-save style="flex:1;"></button></div>';
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const n = list.length;
  box.querySelector('h3').textContent = 'Drains \u2014 ' + n + ' customers';
  const names = box.querySelector('[data-names]');
  list.map(c => displayName(c.name)).sort((a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'})).slice(0, 12).forEach(nm=>{
    const t = document.createElement('span');
    t.style.cssText = 'display:inline-block;background:#F2F6F5;border:1px solid var(--line);border-radius:7px;padding:2px 8px;font-size:12px;font-weight:600;margin:4px 6px 0 0;';
    t.textContent = nm; names.appendChild(t);
  });
  if(n > 12){ const t = document.createElement('span'); t.style.cssText = 'font-size:12px;font-weight:600;'; t.textContent = '+ ' + (n - 12) + ' more'; names.appendChild(t); }
  const tri = (sel, has)=>{
    const el = box.querySelector(sel);
    const on = list.filter(has).length;
    el.checked = on === n; el.indeterminate = on > 0 && on < n;
    el.dataset.touched = '';
    el.addEventListener('change', ()=>{ el.dataset.touched = '1'; });
    return el;
  };
  const selfBox = tri('[data-self]', c => !!c.drainsSelf);
  const ovBox = tri('[data-ov]', c => pdIsOvernight(c));
  // Cleaning day for the overnight drain (Nov 1): starts on Keep as is
  const clean = box.querySelector('[data-clean]');
  const cleanWrap = box.querySelector('[data-cleanwrap]');
  const ovNote = box.querySelector('[data-ovnote]');
  pdFillCleanMenu(clean, 0, true);
  const showClean = ()=>{ cleanWrap.style.display = (ovBox.checked || ovBox.indeterminate) ? '' : 'none'; ovNote.style.display = cleanWrap.style.display; };
  ovBox.addEventListener('change', showClean); showClean();
  clean.addEventListener('change', async ()=>{
    if(clean.value === 'custom'){
      const k = await pdAskCleanDays(Number(clean.dataset.days) || 5);
      if(k){ clean.dataset.days = String(k); pdFillCleanMenu(clean, k, true); }
      else pdFillCleanMenu(clean, Number(clean.dataset.days) || 0, true);
      if(!k && !clean.dataset.days) clean.value = 'keep';
    } else if(clean.value !== 'keep') clean.dataset.days = clean.value;
    ovNote.textContent = clean.value === 'keep' ? 'Drained one day; cleaned and refilled on each customer\u2019s own cleaning day. Scheduling puts both on the calendar.' : pdOvernightNote(Number(clean.value));
  });
  const every = box.querySelector('[data-every]');
  pdFillEveryMenu(every, '', ['', 'Company setting (' + pdEveryText(pdCompanyEvery()) + ')']);
  const cust = every.querySelector('option[value="custom"]'); if(cust) cust.remove();   // set a custom one on the customer
  const keep = document.createElement('option'); keep.value = 'keep'; keep.textContent = 'Keep as is';
  every.insertBefore(keep, every.firstChild); every.value = 'keep';
  const price = box.querySelector('[data-price]');
  const dateIn = box.querySelector('[data-date]');
  const add = box.querySelector('[data-add]');
  add.textContent = 'Add to all ' + n;
  box.querySelector('[data-save]').textContent = 'Save for ' + n + ' customers';
  const close = ()=> overlay.remove();
  box.querySelector('[data-cancel]').addEventListener('click', close);
  add.addEventListener('click', ()=>{
    if(!dateIn.value){ showToast('Choose the date it was drained'); dateIn.focus(); return; }
    const k = pdRecord(list.map(c => c.id), dateIn.value);
    dateIn.value = '';
    renderPoolDrains();
    showToast('Drain recorded for ' + k + (k === 1 ? ' customer' : ' customers'));
  });
  box.querySelector('[data-save]').addEventListener('click', ()=>{
    const raw = String(price.value || '').replace(/[$,\s]/g, '');
    if(raw && !(Number(raw) >= 0)){ showToast('The price needs to be a number'); price.focus(); return; }
    const oldGaps = {};
    list.forEach(c=>{
      if(selfBox.dataset.touched){ if(selfBox.checked) c.drainsSelf = true; else delete c.drainsSelf; }
      if(ovBox.dataset.touched) c.drainOvernight = !!ovBox.checked;
      if(clean.value !== 'keep' && Number(clean.value)){ oldGaps[c.id] = pdCleanDays(c); c.drainCleanDays = Number(clean.value); }
      // Every body of water gets the new settings
      if(every.value !== 'keep'){
        const m = Number(every.value) || 0;
        if(m) c.drainEveryMonths = m; else delete c.drainEveryMonths;
        delete c.drainEveryByBody;
      }
      if(raw){
        const own = {};
        pdBodies(c).forEach(b => { own[b.key] = Number(raw); });
        c.drainPriceByBody = own;
      }
    });
    saveCustomers();
    close();
    drainPicked.clear();
    const did = pdApplyDrainSettings(list.map(c => c.id), oldGaps);
    renderPoolDrains();
    showToast('Saved for ' + n + ' customers' + (did ? ' \u2014 ' + did : ''));
  });
}

// A customer marked Overnight drain (on unless unticked) is drained one day and
// cleaned and refilled on a later one: their Cleaning setting, next day to start
// (drainCleanDays). Scheduling puts a "Clean & refill" job (a task) on that day
// for the same customer and technician, with no question asked. The job knows
// its drain (refillOf), so taking the drain off the schedule takes the job off
// too, and moving the drain moves it.
function pdIsOvernight(c){ return !!c && c.drainOvernight !== false; }

function pdCleanDays(c){ const n = Math.round(Number(c && c.drainCleanDays) || 1); return Math.max(1, Math.min(30, n)); }

// One drain on the calendar can have its own Overnight drain tick and cleaning day
// (Nov 9), chosen in the window it's put on a day with. Without its own, the
// customer's setting decides, as before.
function pdEntryOvernight(e, c){ return (e && typeof e.overnight === 'boolean') ? e.overnight : pdIsOvernight(c); }

function pdEntryCleanDays(e, c){
  const n = Math.round(Number(e && e.cleanDays) || 0);
  return n >= 1 ? Math.min(30, n) : pdCleanDays(c);
}

function pdDayWord(n){
  if(n === 1) return 'Next day';
  const t = n % 100, o = n % 10;
  return n + ((t >= 11 && t <= 13) ? 'th' : o === 1 ? 'st' : o === 2 ? 'nd' : o === 3 ? 'rd' : 'th') + ' day';
}

function pdOvernightNote(n){
  return 'Drained one day; cleaned and refilled ' + (n === 1 ? 'the next' : n + ' days later') + '. Scheduling puts both on the calendar.';
}

// Fill the Cleaning menu: Next day, 2nd-4th day, a custom number if set, Custom…
function pdFillCleanMenu(sel, n, keep){
  sel.innerHTML = '';
  const add = (v, w)=>{ const o = document.createElement('option'); o.value = v; o.textContent = w; sel.appendChild(o); };
  if(keep) add('keep', 'Keep as is');
  [1, 2, 3, 4].forEach(k => add(String(k), pdDayWord(k)));
  if(n > 4) add(String(n), pdDayWord(n));
  add('custom', 'Custom\u2026');
  sel.value = n ? String(n) : (keep ? 'keep' : '1');
}

async function pdAskCleanDays(cur){
  const v = await promptDialog('How many days after the drain should the cleaning be?', 'Days, 1\u201330', String(cur || ''), 'Set');
  if(v == null) return 0;
  const k = Math.round(Number(String(v).replace(/[^0-9.]/g, '')));
  if(!(k >= 1 && k <= 30)){ showToast('Pick a number from 1 to 30'); return 0; }
  return k;
}

function pdNeedsOvernight(cids){ return cids.filter(id => pdIsOvernight(customers.find(x => x && x.id === id))); }

function pdRefillTasks(entryIds){
  const set = new Set(entryIds);
  return (typeof tasks !== 'undefined' ? tasks : []).filter(t => t && t.refillOf && set.has(t.refillOf) && !t.done);
}

function pdDropRefill(entryIds){
  const gone = new Set(pdRefillTasks(entryIds).map(t => t.id));
  if(!gone.size) return 0;
  tasks = tasks.filter(t => !gone.has(t.id));
  saveTasks();
  try{ renderTaskList(); }catch(e){ weirProblem('pdDropRefill', e); }
  return gone.size;
}

function pdShiftRefill(entryId, fromIso, toIso, onlyFollowing){
  let list = pdRefillTasks([entryId]);
  // Done by the program on its own (Nov 19), not by a person pressing Move: a Clean & refill
  // moves only if it is still exactly where the old drain day put it. One already placed by
  // hand, or already moved, is left alone. (Moving it twice is how a refill placed on Dec 1
  // ended up on Dec 11.)
  if(onlyFollowing){
    const ent = pdCal().find(x => x && x.id === entryId);
    const c = ent ? customers.find(x => x && x.id === ent.customerId) : null;
    const was = pdAddDays(fromIso, pdEntryCleanDays(ent, c));
    list = list.filter(t => t.date === was);
  }
  if(!list.length) return;
  const days = Math.round((new Date(toIso + 'T12:00:00') - new Date(fromIso + 'T12:00:00')) / 86400000);
  list.forEach(t => { t.date = pdAddDays(t.date, days); });
  saveTasks();
  try{ renderTaskList(); }catch(e){ weirProblem('pdShiftRefill', e); }
}

// The Clean & refill goes on the day the person picked when they moved its drain (Dec 2)
function pdSetRefillDate(entryId, iso){
  const list = pdRefillTasks([entryId]);
  if(!list.length || !iso) return;
  list.forEach(t => { t.date = iso; delete t.placeAfter; });
  saveTasks();
  try{ renderTaskList(); }catch(e){ weirProblem('pdSetRefillDate', e); }
}

// After drains are put on a day: for the overnight customers among them, put a
// Clean & refill job on each customer's cleaning day. entries: the new calendar entries.
function pdAfterScheduled(entries){
  const nice = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const made = [];
  (entries || []).forEach(e=>{
    const c = customers.find(x => x && x.id === e.customerId);
    if(!e || !e.date || !pdEntryOvernight(e, c)) return;
    if(pdRefillTasks([e.id]).length || tasks.some(t => t && t.refillOf === e.id)) return;   // already has one
    const day2 = pdAddDays(e.date, pdEntryCleanDays(e, c));
    tasks.push({
      // The same id on every computer, so two can't make two of them
      id: 'task_refill_' + e.id,
      title: 'Clean & refill', details: 'Second day of the overnight drain on ' + nice(e.date) + '.',
      technicianId: e.technicianId || (c && c.technicianId) || '',
      date: day2, customerIds: [e.customerId], everyWeeks: 0, everyDays: 0, seriesId: '', taskGroupId: '',
      photoRequired: pdCustCleanPhoto(c), videoRequired: false, done: false, createdAt: new Date().toISOString(),
      refillOf: e.id
    });
    made.push(day2);
    pdMarkRefillMade(e.id);
  });
  if(!made.length) return;
  saveTasks();
  try{ renderTaskList(); }catch(err){ weirProblem('pdAfterScheduled', err); }
  try{ wcalRefresh(); }catch(err){ weirProblem('pdAfterScheduled', err); }
  const days = Array.from(new Set(made)).sort();
  showToast('Clean & refill on ' + (days.length === 1 ? nice(days[0]) : days.length + ' days'));
}

// A customer's drain settings changed (Nov 3): Customer performs drain, Overnight
// drain, or the Cleaning day. Their upcoming drains (not done) follow right away:
//  - Customer performs drain on: off the schedule, route and app, with their Clean & refill
//  - Overnight drain on: each upcoming drain gets its Clean & refill (a second assignment)
//  - Overnight drain off: their Clean & refill days come off
//  - Cleaning day changed: each Clean & refill moves to its drain's day plus the new gap
// Returns a short sentence for the toast, or '' when nothing upcoming changed.
function pdApplyDrainSettings(cids, oldGaps){
  const today = pdToday();
  const nice = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  let removed = 0, dropped = 0, made = 0, moved = 0;
  const gone = new Set();
  (cids || []).forEach(cid=>{
    const c = customers.find(x => x && x.id === cid);
    if(!c) return;
    const ents = pdCal().filter(e => e && e.customerId === cid && e.date >= today && !((pdCalRecord(e) || {}).status === 'done'));
    if(!ents.length) return;
    if(c.drainsSelf){
      ents.forEach(e=>{ try{ pdCalUnpush(e); }catch(err){ weirProblem('pdApplyDrainSettings', err); } gone.add(e.id); });
      dropped += pdDropRefill(ents.map(e => e.id));
      removed += ents.length;
      return;
    }
    // A drain's own Overnight tick, where it has one, over the customer's (Nov 9)
    const offEnts = ents.filter(e => !pdEntryOvernight(e, c));
    if(offEnts.length){
      dropped += pdDropRefill(offEnts.map(e => e.id));
      // Taken off because Overnight went off, not by hand: turning it on again may bring them back
      const calOff = pdCal(); let clr = false;
      offEnts.forEach(o => { const x = calOff.find(y => y && y.id === o.id); if(x && x.refillMade){ x.refillMade = false; clr = true; } });
      if(clr) lsSet('drainCalendar', calOff);
    }
    const onEnts = ents.filter(e => pdEntryOvernight(e, c));
    if(!onEnts.length) return;
    const fresh = [];
    onEnts.forEach(e=>{
      const want = pdAddDays(e.date, pdEntryCleanDays(e, c));
      const t = pdRefillTasks([e.id])[0];
      if(t){
        // An existing Clean & refill moves only when the Cleaning day was just changed (oldGaps has this
        // customer), and only if it is still on the spot the old Cleaning day gave it (Nov 19). Any
        // other setting saved (price, how often, Overnight) leaves its day alone.
        if(oldGaps && oldGaps[cid] !== undefined && !(Number(e.cleanDays) >= 1) && t.date !== want && t.date === pdAddDays(e.date, oldGaps[cid])){ t.date = want; moved++; }
        t.photoRequired = pdCustCleanPhoto(c);
      } else if(want >= today && !e.refillMade && !tasks.some(x => x && x.id === 'task_refill_' + e.id)){
        // Not one taken off by hand (Nov 14): that drain's mark says it was made once, and it stays off
        fresh.push(e);
      }
    });
    if(moved) saveTasks();
    if(fresh.length){
      const cal = pdCal();
      const before = tasks.length;
      pdAfterScheduled(fresh.map(f => cal.find(y => y && y.id === f.id) || f));
      made += tasks.length - before;
    }
  });
  if(gone.size) pdCalSave(pdCal().filter(e => !gone.has(e.id)));
  try{ renderTaskList(); }catch(err){}
  try{ wcalRefresh(); }catch(err){}
  try{ renderPoolDrains(); }catch(err){}
  const bits = [];
  if(removed) bits.push(removed + (removed === 1 ? ' upcoming drain' : ' upcoming drains') + ' taken off');
  if(made) bits.push(made + ' Clean & refill added');
  if(moved) bits.push(moved + ' Clean & refill moved');
  if(dropped) bits.push(dropped + ' Clean & refill taken off');
  return bits.join(', ');
}

// The drain knows its clean & refill was made (Nov 2), so taking that job off
// by hand doesn't bring it back
function pdMarkRefillMade(entryId){
  const cal = pdCal();
  const e = cal.find(x => x && x.id === entryId);
  if(!e || e.refillMade) return;
  e.refillMade = true;
  lsSet('drainCalendar', cal);
}

// Was this Clean & refill taken off, here or on another computer (Nov 14)? The
// server keeps a "deleted" mark for it. A job with that mark is never made
// again on its own: only the person scheduling the drain brings it back.
function pdRefillRemoved(entryId){
  try{
    if(!(siteUser && siteUser.companyId)) return false;
    const st = loadSyncState(siteUser.companyId);
    const k = st.records && st.records.known && st.records.known['task\u0002task_refill_' + entryId];
    return !!(k && k.d);
  }catch(e){ return false; }
}

function pdEnsureRefills(){
  if(pdRefillSweeping) return 0;
  // While the server's changes are still coming in, a drain's Clean & refill may
  // be on its way: wait, rather than make a second one (Nov 14)
  if(typeof syncRunning !== 'undefined' && syncRunning) return 0;
  pdRefillSweeping = true;
  try{
    if(typeof tasks === 'undefined' || !Array.isArray(customers)) return 0;
    const today = pdToday();
    // Drains that already have their Clean & refill (made before this kept
    // track): noted, so one taken off by hand later stays off
    const cal0 = pdCal();
    let noted = false;
    cal0.forEach(e=>{ if(e && e.id && !e.refillMade && tasks.some(t => t && (t.refillOf === e.id || t.id === 'task_refill_' + e.id))){ e.refillMade = true; noted = true; } });
    if(noted) lsSet('drainCalendar', cal0);
    const want = pdCal().filter(e=>{
      if(!e || !e.id || !e.date || e.refillMade) return false;
      const c = customers.find(x => x && x.id === e.customerId);
      if(!c || c.active === false || !pdEntryOvernight(e, c)) return false;
      if(pdAddDays(e.date, pdEntryCleanDays(e, c)) < today) return false;
      if(pdRefillRemoved(e.id)) return false;   // taken off: stays off (Nov 14)
      return !tasks.some(t => t && (t.refillOf === e.id || t.id === 'task_refill_' + e.id));
    });
    if(!want.length) return 0;
    const before = tasks.length;
    pdAfterScheduled(want);
    return tasks.length - before;
  }catch(err){ return 0; }
  finally{ pdRefillSweeping = false; }
}

function calFollowRoute(){
  if(calFollowing) return 0;
  calFollowing = true;
  let changes = 0;
  try{
    const today = pdToday();
    // Filter cleans
    const fcRecs = lsGet('scheduledFilterCleans') || [];
    let fcChanged = false, groupsChanged = false;
    fcRecs.forEach(r=>{
      if(!r || r.reopened || r.status === 'done' || !r.date || r.date < today || !r.customerId) return;
      const g = r.groupId ? filterGroups.find(x => x && x.id === r.groupId) : null;
      if(g && g.date === r.date) return;
      if(g && (!g.finalized || !g.date)) return;   // not sent, or taken off its day: the group decides
      const solo = fgSoloFor(r.date);
      if(g && g !== solo){
        g.customerIds = (g.customerIds || []).filter(id => id !== r.customerId);
        if(g.custTech) delete g.custTech[r.customerId];
      }
      if((solo.customerIds || []).indexOf(r.customerId) === -1) solo.customerIds.push(r.customerId);
      const own = String((customers.find(c => c && c.id === r.customerId) || {}).technicianId || '');
      if(r.technicianId && String(r.technicianId) !== own){ solo.custTech = solo.custTech || {}; solo.custTech[r.customerId] = r.technicianId; }
      solo.finalized = true;
      if(solo.custHold) delete solo.custHold[r.customerId];
      r.groupId = solo.id;
      fcChanged = true; groupsChanged = true; changes++;
    });
    if(fcChanged) lsSet('scheduledFilterCleans', fcRecs);
    if(groupsChanged){ saveFilterGroups(); try{ renderFilterGroups(); }catch(e){ weirProblem('calFollowRoute', e); } }
    // Drains
    const recs = pdScheduled();
    const cal = pdCal();
    let calChanged = false, recsChanged = false;
    const live = r => r && !r.reopened && r.status !== 'done' && r.date;
    cal.forEach(e=>{
      if(!e || !e.id || !e.date) return;
      const mine = recs.filter(r => live(r) && (r.calendarId === e.id || Object.keys(e.pushed || {}).some(k => e.pushed[k] === r.id)));
      if(!mine.length) return;
      const to = mine[0].date;
      if(to === e.date || !mine.every(r => r.date === to) || to < today) return;
      const from = e.date;
      e.date = to;
      const own = String((customers.find(c => c && c.id === e.customerId) || {}).technicianId || '');
      if(mine[0].technicianId && String(mine[0].technicianId) !== own) e.technicianId = mine[0].technicianId;
      try{ pdShiftRefill(e.id, from, to, true); }catch(err){}
      calChanged = true; changes++;
    });
    // A drain on the route with no calendar day of its own (made again from Serviced)
    recs.forEach(r=>{
      if(!live(r) || r.date < today || !r.customerId) return;
      // Only a drain that never had a calendar day (Nov 14). One that points at a
      // day that is gone was taken off the calendar, or that day is still on its
      // way from the server: either way, no second copy.
      if(r.calendarId) return;
      if(typeof syncRunning !== 'undefined' && syncRunning) return;
      if(cal.some(e => e && (e.id === r.calendarId || Object.keys(e.pushed || {}).some(k => e.pushed[k] === r.id)))) return;
      const e = {id: 'pdcal_' + r.id, customerId: r.customerId, date: r.date, pushed: {}};
      e.pushed[r.bodyKey || 'pool'] = r.id;
      cal.push(e);
      r.calendarId = e.id;
      calChanged = true; recsChanged = true; changes++;
    });
    if(recsChanged) lsSet('scheduledPoolDrains', recs);
    if(calChanged) lsSet('drainCalendar', cal);
    if(changes){ try{ wcalRefresh(); }catch(e){ weirProblem('calFollowRoute', e); } try{ if(workCenterMode === 'drains') renderPoolDrains(); }catch(e){ weirProblem('calFollowRoute', e); } }
  }catch(err){ weirProblem('calFollowRoute', err); }
  finally{ calFollowing = false; }
  return changes;
}

// Finds extras on the drain calendar from today on, and takes off the ones
// ticked: a customer's drain listed twice on one day, a Clean & refill with
// no drain, two Clean & refills for one drain, one not on its right day. Also
// takes every drain off a range of days. Nothing is changed until Take off /
// Fix is pressed, and drains already done are never touched.
function pdCheckFindings(){
  const today = pdToday();
  const nice = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const calAll = pdCal().filter(e => e && e.id);
  const open = e => e.date && e.date >= today && !((pdCalRecord(e) || {}).status === 'done');
  const nameOf = cid => { const c = customers.find(x => x && x.id === cid); return c ? displayName(c.name) : 'A customer'; };
  const out = [];
  const taken = new Set();
  // A drain listed twice on one day for the same customer: keep the one on the route, else the first
  const groups = {};
  calAll.filter(open).forEach(e => { (groups[e.customerId + '\u0002' + e.date] = groups[e.customerId + '\u0002' + e.date] || []).push(e); });
  Object.keys(groups).forEach(k=>{
    const g = groups[k]; if(g.length < 2) return;
    const inApp = g.filter(e => pdCalRecord(e));
    const keep = inApp[0] || g[0];
    g.filter(e => e !== keep).forEach(e=>{
      taken.add(e.id);
      out.push({kind: 'copy', entryId: e.id, text: nameOf(e.customerId) + ' — drain on ' + nice(e.date) + ' is listed twice', sub: 'Takes off the extra one and its Clean & refill.', checked: true});
    });
  });
  // Clean & refills
  const refills = (typeof tasks !== 'undefined' ? tasks : []).filter(t => t && t.refillOf && !t.done && t.date && t.date >= today);
  const byDrain = {};
  refills.forEach(t => { (byDrain[t.refillOf] = byDrain[t.refillOf] || []).push(t); });
  Object.keys(byDrain).forEach(did=>{
    const list = byDrain[did].slice().sort((a, b) => (a.id === 'task_refill_' + did ? 0 : 1) - (b.id === 'task_refill_' + did ? 0 : 1));
    const e = calAll.find(x => x.id === did);
    const cid = (list[0].customerIds || [])[0];
    if(!e){
      list.forEach(t => out.push({kind: 'orphan', taskId: t.id, text: nameOf(cid) + ' — Clean & refill on ' + nice(t.date) + ' has no drain', sub: 'Its drain is gone from the calendar.', checked: true}));
      return;
    }
    if(taken.has(did)) return;   // goes with the drain
    list.slice(1).forEach(t => out.push({kind: 'twice', taskId: t.id, text: nameOf(cid) + ' — two Clean & refills for the drain on ' + nice(e.date), sub: 'Takes off the second one.', checked: true}));
    const c = customers.find(x => x && x.id === e.customerId);
    const want = pdAddDays(e.date, pdEntryCleanDays(e, c));
    if(list[0].date !== want) out.push({kind: 'day', taskId: list[0].id, to: want, text: nameOf(cid) + ' — drain ' + nice(e.date) + ', Clean & refill ' + nice(list[0].date), sub: 'Move the Clean & refill to ' + nice(want) + '.', checked: false});
  });
  return out;
}

function pdCheckApply(rows){
  const cal = pdCal();
  const dropE = new Set(), dropT = new Set(), moves = [];
  rows.forEach(r=>{
    if(r.kind === 'copy') dropE.add(r.entryId);
    else if(r.kind === 'orphan' || r.kind === 'twice') dropT.add(r.taskId);
    else if(r.kind === 'day') moves.push(r);
  });
  // The route jobs of the days that stay are never touched, nor any done
  const keepRec = new Set();
  cal.filter(e => !dropE.has(e.id)).forEach(e => { try{ pdEntryRecords(e).forEach(x => { if(x.rec) keepRec.add(x.rec.id); }); }catch(err){} });
  const goneRec = new Set();
  cal.filter(e => dropE.has(e.id)).forEach(e => { try{ pdEntryRecords(e).forEach(x => { if(x.rec && x.rec.status !== 'done' && !keepRec.has(x.rec.id)) goneRec.add(x.rec.id); }); }catch(err){} });
  if(goneRec.size) lsSet('scheduledPoolDrains', pdScheduled().filter(x => !goneRec.has(x.id)));
  if(dropE.size) pdDropRefill(Array.from(dropE));
  if(dropT.size){ tasks = tasks.filter(t => !dropT.has(t.id)); saveTasks(); }
  moves.forEach(m => { const t = tasks.find(x => x && x.id === m.taskId); if(t) t.date = m.to; });
  if(moves.length) saveTasks();
  if(dropE.size) pdCalSave(pdCal().filter(e => !dropE.has(e.id)));
  try{ renderTaskList(); }catch(err){ weirProblem('pdCheckApply', err); }
  try{ wcalRefresh(); }catch(err){ weirProblem('pdCheckApply', err); }
  try{ renderPoolDrains(); }catch(err){}
  return dropE.size + dropT.size + moves.length;
}

function pdOpenCalendarCheck(){
  const nice = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:520px;width:100%;text-align:left;max-height:88vh;overflow:auto;';
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=>{ document.removeEventListener('keydown', keys, true); if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  const keys = ev=>{
    if(ev.key === 'Escape'){ ev.preventDefault(); close(); }
    else if(ev.key === 'Enter' && !/^(INPUT|SELECT|TEXTAREA)$/.test((ev.target || {}).tagName || '')){ ev.preventDefault(); const go = box.querySelector('[data-fix]'); if(go) go.click(); }
  };
  document.addEventListener('keydown', keys, true);
  overlay.addEventListener('mousedown', ev=>{ if(ev.target === overlay) close(); });
  const today = pdToday();
  const draw = ()=>{
    const found = pdCheckFindings();
    box.innerHTML = '<h3 style="font-size:16px;margin:0 0 4px;">Calendar check</h3>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">Looks at every drain and Clean &amp; refill from today on. Nothing changes until you press the button.</p>'
      + '<div data-found></div>'
      + '<div style="border-top:1px solid var(--line);margin:16px 0 12px;"></div>'
      + '<div style="font-size:13px;font-weight:700;margin:0 0 6px;">Take every drain off a range of days</div>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 8px;">Drains already done stay. Their Clean &amp; refills come off too.</p>'
      + '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:10px;"><input type="date" data-from style="width:auto;margin:0;"><span style="color:var(--muted);">to</span><input type="date" data-to style="width:auto;margin:0;"><button type="button" class="btn btn-ghost" data-range style="width:auto;color:var(--rust);">Take off</button></div>'
      + '<div class="btn-row" style="margin-top:6px;gap:8px;"><button type="button" class="btn btn-ghost" data-close style="flex:1;">Close</button></div>';
    const fEl = box.querySelector('[data-found]');
    if(!found.length){
      fEl.innerHTML = '<p style="font-size:13.5px;margin:0;color:var(--ink);">Nothing extra found.</p>';
    } else {
      const list = document.createElement('div');
      found.forEach(f=>{
        const row = document.createElement('label');
        row.style.cssText = 'display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-bottom:1px solid var(--line);cursor:pointer;text-transform:none;letter-spacing:0;color:var(--ink);font-size:13.5px;font-weight:600;';
        row.innerHTML = '<input type="checkbox" style="margin-top:3px;flex:none;"' + (f.checked ? ' checked' : '') + '><span><span data-t></span><span data-s style="display:block;font-weight:400;font-size:12px;color:var(--muted);"></span></span>';
        row.querySelector('[data-t]').textContent = f.text;
        row.querySelector('[data-s]').textContent = f.sub;
        f.box = row.querySelector('input');
        list.appendChild(row);
      });
      fEl.appendChild(list);
      const go = document.createElement('button');
      go.type = 'button'; go.className = 'btn btn-primary'; go.setAttribute('data-fix', ''); go.style.cssText = 'width:100%;margin-top:12px;';
      go.textContent = 'Fix ticked';
      go.addEventListener('click', ()=>{
        const picked = found.filter(f => f.box && f.box.checked);
        if(!picked.length){ showToast('Nothing ticked'); return; }
        const n = pdCheckApply(picked);
        showToast(n + (n === 1 ? ' change made' : ' changes made'));
        draw();
      });
      fEl.appendChild(go);
    }
    const from = box.querySelector('[data-from]'), to = box.querySelector('[data-to]');
    from.value = pdAddDays(today, 1); to.value = pdAddDays(today, 1);
    box.querySelector('[data-close]').addEventListener('click', close);
    box.querySelector('[data-range]').addEventListener('click', async ()=>{
      const a = from.value, b = to.value;
      if(!a || !b || b < a){ showToast('Pick the first day, then the last'); return; }
      if(a < today){ showToast('Only today and later'); return; }
      const ents = pdCal().filter(e => e && e.id && e.date >= a && e.date <= b && !((pdCalRecord(e) || {}).status === 'done'));
      const refs = (typeof tasks !== 'undefined' ? tasks : []).filter(t => t && t.refillOf && !t.done && t.date >= a && t.date <= b && !ents.some(e => e.id === t.refillOf));
      if(!ents.length && !refs.length){ showToast('Nothing on those days'); return; }
      const ok = await confirmDialog('Take ' + ents.length + (ents.length === 1 ? ' drain' : ' drains') + (refs.length ? ' and ' + refs.length + ' Clean & refill' + (refs.length === 1 ? '' : 's') : '') + ' off ' + nice(a) + (a === b ? '' : ' to ' + nice(b)) + '? Their Clean & refills and any sent to the app come off too. This can’t be undone.', 'Take off');
      if(!ok) return;
      const rows = ents.map(e => ({kind: 'copy', entryId: e.id})).concat(refs.map(t => ({kind: 'orphan', taskId: t.id})));
      pdCheckApply(rows);
      showToast('Taken off');
      draw();
    });
  };
  draw();
}

// Take customers off every upcoming day on the drain calendar (Nov 1)
async function pdUnschedule(cids){
  const today = pdToday();
  const set = new Set(cids);
  const ents = pdCal().filter(e => e && set.has(e.customerId) && e.date >= today && !((pdCalRecord(e) || {}).status === 'done'));
  if(!ents.length){ showToast(cids.length === 1 ? 'They aren\u2019t scheduled for an upcoming day' : 'None of them are scheduled for an upcoming day'); return; }
  const people = new Set(ents.map(e => e.customerId)).size;
  const days = Array.from(new Set(ents.map(e => e.date))).sort().map(d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}));
  const ok = await confirmDialog('Take ' + people + (people === 1 ? ' customer' : ' customers') + ' off ' + (days.length === 1 ? days[0] : days.length + ' days (' + days.join(', ') + ')')
    + '? Any drains already sent to the app come off the route too, except ones done.', 'Remove from schedule');
  if(!ok) return;
  const gone = new Set(ents.map(e => e.id));
  ents.forEach(e => { try{ pdCalUnpush(e); }catch(err){ weirProblem('pdUnschedule', err); } });
  pdDropRefill(ents.map(e => e.id));   // their clean & refill days too
  pdCalSave(pdCal().filter(e => !gone.has(e.id)));
  drainPicked.clear();
  renderPoolDrains();
  showToast(people + (people === 1 ? ' customer' : ' customers') + ' taken off the schedule');
}

function pdRenderSelBar(){
  const outer = document.getElementById('drainSelBar');
  const slot = document.querySelector('#drainStatusList .pd-sel-slot');
  if(!outer) return;
  const n = drainPicked.size;
  outer.style.display = 'none'; outer.innerHTML = '';
  if(slot){ slot.style.display = 'none'; slot.innerHTML = ''; }
  if(!n) return;
  // On the open list's heading (Nov 1); above the lists only while none is open
  const inHead = !!slot;
  const bar = inHead ? slot : outer;
  bar.style.cssText = inHead
    ? 'display:flex;align-items:center;gap:8px;margin-left:18px;padding:3px 5px 3px 12px;border-radius:10px;background:var(--teal-pale);cursor:default;'
    : 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:0 0 12px;padding:9px 12px;border-radius:10px;background:var(--teal-pale);';
  bar.innerHTML = '';
  const small = el=>{
    if(!inHead) return el;
    el.style.padding = '4px 10px'; el.style.fontSize = '12px'; el.style.lineHeight = '1.3';
    return el;
  };
  const t = document.createElement('span');
  t.style.cssText = inHead ? 'font-size:12.5px;font-weight:700;color:var(--ink);margin-right:4px;white-space:nowrap;'
    : 'font-size:13px;font-weight:700;color:var(--ink);margin-right:auto;';
  t.textContent = n + (n === 1 ? ' customer' : ' customers') + ' ticked';
  bar.appendChild(t);
  const rec = document.createElement('button');
  rec.type = 'button'; rec.className = 'btn btn-primary';
  rec.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;';
  rec.textContent = 'Edit';   // was Record drain (Nov 1)
  rec.addEventListener('click', ()=>{
    const ids = Array.from(drainPicked);
    if(ids.length === 1){ const c = customers.find(x => x.id === ids[0]); if(c) openDrainHistory(c); }
    else pdEditMany(ids);
  });
  bar.appendChild(small(rec));
  const grp = document.createElement('button');
  grp.type = 'button'; grp.className = 'btn btn-ghost';
  grp.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;background:#fff;';
  grp.textContent = 'Add to schedule';   // was Add to a day (Nov 1)
  grp.addEventListener('click', ()=> pdAddToDay(Array.from(drainPicked)));
  bar.appendChild(small(grp));
  // Remove from schedule (Nov 1): the ticked customers off every upcoming day
  // they're on, and off the route where sent, except drains already done
  const unsched = document.createElement('button');
  unsched.type = 'button'; unsched.className = 'btn btn-ghost';
  unsched.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;background:#fff;color:var(--rust);border-color:#EFC9BC;';
  unsched.textContent = 'Remove from schedule';
  unsched.addEventListener('click', ()=> pdUnschedule(Array.from(drainPicked)));
  bar.appendChild(small(unsched));
  // Delete the ticked customers' drains (Oct 10): the bin, then what to delete
  const bin = document.createElement('button');
  bin.type = 'button';
  bin.innerHTML = WEIR_BIN_SVG;
  bin.title = 'Delete drains for the ticked customers';
  bin.setAttribute('aria-label', bin.title);
  bin.style.cssText = 'flex:0 0 32px;width:32px;height:32px;padding:0;border:1px solid #EFC9BC;'
    + 'border-radius:8px;background:#fff;color:var(--rust);cursor:pointer;display:inline-flex;align-items:center;justify-content:center;';
  bin.addEventListener('click', ()=> pdAskDelete(Array.from(drainPicked)));
  if(inHead){ bin.style.width = '26px'; bin.style.height = '26px'; bin.style.flex = '0 0 26px'; }
  bar.appendChild(bin);
  const clr = document.createElement('button');
  clr.type = 'button'; clr.className = 'btn btn-ghost';
  clr.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;background:#fff;';
  clr.textContent = 'Clear';
  clr.addEventListener('click', ()=>{ drainPicked.clear(); renderPoolDrains(); });
  bar.appendChild(small(clr));
}

// Deleting drains for several customers at once (Oct 10)
function pdAskDelete(cids){
  const people = cids.map(id => customers.find(c => c.id === id)).filter(Boolean);
  const withDrains = people.filter(c => pdDrains(c).length);
  if(!withDrains.length){ showToast('None of them have a drain on record'); return; }
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:400px;">'
    + '<h3 style="font-size:15px;margin:0 0 4px;">Delete drains</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">For ' + withDrains.length + (withDrains.length === 1 ? ' customer' : ' customers') + ' with drains on record.</p>'
    + '<label class="pick-row" style="border-bottom:1px solid var(--line);"><input type="radio" name="pdDelWhich" value="last" checked style="width:auto;margin:0;"> Their most recent drain <span style="color:var(--muted);font-size:12px;">(each body of water)</span></label>'
    + '<label class="pick-row"><input type="radio" name="pdDelWhich" value="all" style="width:auto;margin:0;"> Every drain on record</label>'
    + '<div class="btn-row" style="margin-top:14px;"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button>'
    + '<button type="button" class="btn btn-primary" data-go style="background:var(--rust);border-color:var(--rust);">Delete</button></div></div>';
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.querySelector('[data-go]').addEventListener('click', ()=>{
    const which = overlay.querySelector('input[name="pdDelWhich"]:checked').value;
    let n = 0;
    withDrains.forEach(c=>{
      const all = Array.isArray(c.drains) ? c.drains : [];
      let goes;
      if(which === 'all') goes = all.slice();
      else goes = pdBodies(c).map(b => pdDrains(c, b.key)[0]).filter(Boolean);
      if(!goes.length) return;
      // Ones done in the app aren't logged again by the next sync
      const jobs = goes.map(d => d.jobId).filter(Boolean);
      if(jobs.length){
        const gone = Array.isArray(c.drainJobsRemoved) ? c.drainJobsRemoved.slice() : [];
        jobs.forEach(j => { if(gone.indexOf(j) === -1) gone.push(j); });
        c.drainJobsRemoved = gone;
      }
      c.drains = all.filter(d => goes.indexOf(d) === -1);
      n += goes.length;
    });
    saveCustomers();
    close();
    drainPicked.clear();
    renderPoolDrains();
    showToast('Deleted ' + n + (n === 1 ? ' drain' : ' drains'));
  });
}

// When was it drained? Today unless changed.
function pdAskDate(cids){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box">
      <h3 style="font-size:15px;margin:0 0 4px;">Record a drain</h3>
      <p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">For ${cids.length} ${cids.length === 1 ? 'customer' : 'customers'}. Their next drain is worked out from this date.</p>
      <label for="pdDateIn" style="font-size:12.5px;font-weight:600;">Drained on</label>
      <input type="date" id="pdDateIn" style="margin:4px 0 14px;">
      <div class="btn-row">
        <button class="btn btn-ghost" id="pdDateCancel">Cancel</button>
        <button class="btn btn-primary" id="pdDateOk">Record</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const inp = overlay.querySelector('#pdDateIn');
  inp.value = pdToday();
  const close = ()=> overlay.remove();
  overlay.querySelector('#pdDateCancel').addEventListener('click', close);
  overlay.querySelector('#pdDateOk').addEventListener('click', ()=>{
    if(!inp.value){ showToast('Choose a date'); return; }
    const n = pdRecord(cids, inp.value);
    close();
    drainPicked.clear();
    renderPoolDrains();
    showToast('Drain recorded for ' + n + (n === 1 ? ' customer' : ' customers'));
  });
}

// Which group? An existing one or a new one.
function pdPickGroup(cids){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const open = drainGroups.filter(g => !(g.customerIds || []).length || !(g.customerIds || []).every(cid => pdGroupDrained(g, cid)));
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:380px;">
      <h3 style="font-size:15px;margin:0 0 4px;">Add to a drain group</h3>
      <p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">${cids.length} ${cids.length === 1 ? 'customer' : 'customers'}.</p>
      <div id="pdGroupList" style="border:1px solid var(--line);border-radius:10px;padding:4px 6px;margin-bottom:14px;max-height:50vh;overflow-y:auto;"></div>
      <div class="btn-row">
        <button class="btn btn-ghost" id="pdGroupCancel">Cancel</button>
        <button class="btn btn-primary" id="pdGroupNew">New group</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const listEl = overlay.querySelector('#pdGroupList');
  const close = ()=> overlay.remove();
  const addTo = g=>{
    if(!Array.isArray(g.customerIds)) g.customerIds = [];
    cids.forEach(cid => { if(g.customerIds.indexOf(cid) === -1) g.customerIds.push(cid); });
    saveDrainGroups();
    openDrainGroupIds.add(g.id);
    drainPicked.clear();
    close();
    renderPoolDrains();
    showToast('Added to ' + (g.name || 'the group'));
  };
  if(!open.length){
    listEl.innerHTML = '<div style="padding:12px 4px;font-size:12.5px;color:var(--muted);">No groups yet.</div>';
  }
  open.forEach(g=>{
    const r = document.createElement('div');
    r.className = 'press-row';
    r.style.cssText = 'padding:9px 6px;border-bottom:1px solid var(--line);cursor:pointer;border-radius:6px;font-size:13.5px;font-weight:600;';
    const sub = (g.customerIds || []).length + ' customers' + (g.date ? ' · ' + pdDate(g.date) : '');
    r.innerHTML = esc(g.name || 'Group') + '<span style="display:block;font-size:11.5px;font-weight:400;color:var(--muted);">' + esc(sub) + '</span>';
    r.addEventListener('click', ()=> addTo(g));
    listEl.appendChild(r);
  });
  overlay.querySelector('#pdGroupCancel').addEventListener('click', close);
  overlay.querySelector('#pdGroupNew').addEventListener('click', async ()=>{
    close();
    const g = await pdNewGroup();
    if(g){ cids.forEach(cid => g.customerIds.push(cid)); saveDrainGroups(); drainPicked.clear(); renderPoolDrains(); }
  });
}

async function pdNewGroup(){
  const name = await promptDialog('Name this group', 'e.g. Spring drains');
  if(!name) return null;
  const shownTech = (document.getElementById('drainTech') || {}).value || '';
  const g = {
    id: 'dg_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    name, customerIds: [], date: '',
    technicianId: shownTech && shownTech !== 'none' ? shownTech : ''
  };
  drainGroups.push(g);
  openDrainGroupIds.add(g.id);
  saveDrainGroups();
  return g;
}

// One customer's drains: every one recorded, add one done before, and how
// often this pool in particular is drained
function openDrainHistory(c){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:400px;">
      <h3 style="font-size:15px;margin:0 0 2px;">Drains &mdash; ${esc(displayName(c.name))}</h3>
      <p id="pdhAddr" style="font-size:11.5px;color:var(--muted);margin:0 0 14px;"></p>
      <div id="pdhBodyWrap" style="display:none;">
        <label for="pdhBody" style="font-size:12.5px;font-weight:600;">Body of water</label>
        <select id="pdhBody" style="margin:4px 0 14px;"></select>
      </div>
      <div style="padding:4px 0 12px;"><label class="pick-row" style="display:inline-flex;padding:0;border:none;font-weight:600;font-size:13px;"><input type="checkbox" id="pdhSelf" style="width:auto;margin:0;"> Customer performs drain</label></div>
      <!-- Overnight drain (Nov 1) -->
      <div style="padding:0 0 12px;"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;"><label class="pick-row" style="display:inline-flex;padding:0;border:none;font-weight:600;font-size:13px;"><input type="checkbox" id="pdhOvernight" style="width:auto;margin:0;"> Overnight drain</label><label id="pdhCleanWrap" style="display:inline-flex;align-items:center;gap:8px;margin:0 0 0 auto;font-size:13px;font-weight:600;text-transform:none;letter-spacing:0;color:var(--ink);">Cleaning <select id="pdhClean" style="width:auto;padding:6px 30px 6px 10px;font-size:13px;margin:0;"></select></label></div>
        <div id="pdhOvNote" style="font-size:11.5px;color:var(--muted);margin:4px 0 0 24px;">Drained one day; cleaned and refilled the next. Scheduling puts both on the calendar.</div></div>
      <label for="pdhEvery" style="font-size:12.5px;font-weight:600;">Drain every</label>
      <select id="pdhEvery" style="margin:4px 0 14px;"></select>
      <!-- A price for this customer's drain, for each body of water (Oct 20) -->
      <label for="pdhPrice" id="pdhPriceLabel" style="font-size:12.5px;font-weight:600;">Drain price</label>
      <div style="position:relative;margin:4px 0 4px;">
        <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--muted);font-size:15px;pointer-events:none;">$</span>
        <input id="pdhPrice" inputmode="decimal" placeholder="0.00" autocomplete="off" style="padding-left:24px;">
      </div>
      <p id="pdhPriceHint" style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">Just for this customer.</p>
      <label for="pdhNotes" style="font-size:12.5px;font-weight:600;">Customer notes</label>
      <textarea id="pdhNotes" rows="3" placeholder="Important things to know for the drain and the clean and refill..." style="min-height:74px;margin:4px 0 4px;"></textarea>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">Shown on the pool drain and the clean and refill in the app.</p>
      <div style="font-size:12.5px;font-weight:600;margin-bottom:4px;">Drains</div>
      <div id="pdhList" style="border:1px solid var(--line);border-radius:10px;padding:2px 10px;margin-bottom:12px;max-height:36vh;overflow-y:auto;"></div>
      <div style="display:flex;gap:8px;align-items:center;margin-bottom:14px;">
        <input type="date" id="pdhDate" aria-label="Date drained" style="flex:1;">
        <button class="btn btn-primary" id="pdhAdd" style="width:auto;">Add drain</button>
      </div>
      <div id="pdhNext" style="font-size:12.5px;color:var(--muted);margin-bottom:14px;"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="pdhDone" style="flex:1;">Done</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector('#pdhAddr').textContent = fullAddressFor(c) || 'No address on file';
  // Several bodies of water: pick which one (Oct 10); the first to start
  const bodies = pdBodies(c);
  let body = bodies.length ? bodies[0].key : 'pool';
  const bodySel = overlay.querySelector('#pdhBody');
  if(bodies.length > 1){
    overlay.querySelector('#pdhBodyWrap').style.display = 'block';
    bodies.forEach(b => { const o = document.createElement('option'); o.value = b.key; o.textContent = b.label; bodySel.appendChild(o); });
    bodySel.value = body;
    bodySel.addEventListener('change', ()=>{ savePrice(); body = bodySel.value; fillEvery(); fillPrice(); draw(); });
  }
  // Drains it themselves (Oct 10): kept in their own list, with no reminders
  const selfBox = overlay.querySelector('#pdhSelf');
  selfBox.checked = !!c.drainsSelf;
  selfBox.addEventListener('change', ()=>{
    if(selfBox.checked) c.drainsSelf = true; else delete c.drainsSelf;
    saveCustomers();
    const did = pdApplyDrainSettings([c.id]);
    showToast((selfBox.checked ? displayName(c.name) + ' performs their own drains' : displayName(c.name) + ' is back on your drain lists') + (did ? ' \u2014 ' + did : ''));
  });
  // Overnight drain (Nov 1): drained one day, cleaned and refilled the next
  const ovBox = overlay.querySelector('#pdhOvernight');
  const cleanSel = overlay.querySelector('#pdhClean');
  const cleanWrap = overlay.querySelector('#pdhCleanWrap');
  const ovNote = overlay.querySelector('#pdhOvNote');
  const drawClean = ()=>{
    const on = pdIsOvernight(c);
    cleanWrap.style.display = on ? '' : 'none'; ovNote.style.display = on ? '' : 'none';
    pdFillCleanMenu(cleanSel, pdCleanDays(c), false);
    ovNote.textContent = pdOvernightNote(pdCleanDays(c));
  };
  ovBox.checked = pdIsOvernight(c);
  drawClean();
  ovBox.addEventListener('change', ()=>{
    c.drainOvernight = !!ovBox.checked;
    saveCustomers();
    drawClean();
    const did = pdApplyDrainSettings([c.id]);
    showToast(displayName(c.name) + (ovBox.checked ? ': overnight drain' : ': drained in one day') + (did ? ' \u2014 ' + did : ''));
  });
  // Cleaning day (Nov 1): next day, 2nd, 3rd, 4th or a custom number of days after the drain
  cleanSel.addEventListener('change', async ()=>{
    let k = Number(cleanSel.value);
    if(cleanSel.value === 'custom') k = await pdAskCleanDays(pdCleanDays(c));
    if(k){ const oldGap = pdCleanDays(c); c.drainCleanDays = k; saveCustomers(); const did = pdApplyDrainSettings([c.id], {[c.id]: oldGap}); showToast(displayName(c.name) + ': cleaning ' + pdDayWord(k).toLowerCase() + (did ? ' \u2014 ' + did : '')); }
    drawClean();
  });
  const every = overlay.querySelector('#pdhEvery');
  const fillEvery = ()=> pdFillEveryMenu(every, pdOwnEvery(c, body), ['', 'Company setting (' + pdEveryText(pdCompanyEvery()) + ')']);
  fillEvery();
  const setEvery = m=>{
    if(body === pdFirstBody(c)){
      if(m) c.drainEveryMonths = m; else delete c.drainEveryMonths;
      if(c.drainEveryByBody) delete c.drainEveryByBody[body];
    } else {
      const own = Object.assign({}, c.drainEveryByBody || {});
      if(m) own[body] = m; else delete own[body];
      c.drainEveryByBody = own;
    }
    saveCustomers();
  };
  every.addEventListener('change', async ()=>{
    let m = Number(every.value) || 0;
    if(every.value === 'custom'){
      m = await pdAskCustomEvery();
      if(!m){ fillEvery(); return; }
    }
    setEvery(m);
    fillEvery();
    draw();
  });
  // The drain price for the body shown: kept per body of water in
  // c.drainPriceByBody, saved when the box is left (and by Done)
  const priceIn = overlay.querySelector('#pdhPrice');
  const bodyLabel = ()=>{ const b = bodies.find(x => x.key === body); return b ? b.label : 'Pool'; };
  function fillPrice(){
    const many = bodies.length > 1;
    overlay.querySelector('#pdhPriceLabel').textContent = many ? bodyLabel() + ' drain price' : 'Drain price';
    overlay.querySelector('#pdhPriceHint').textContent = many ? 'Just for this customer\u2019s ' + bodyLabel().toLowerCase() + '.' : 'Just for this customer.';
    const v = (c.drainPriceByBody || {})[body];
    priceIn.value = v === undefined || v === null || v === '' ? '' : Number(v).toFixed(2);
  }
  function savePrice(){
    const raw = String(priceIn.value || '').replace(/[$,\s]/g, '');
    const own = Object.assign({}, c.drainPriceByBody || {});
    const had = own[body];
    if(raw === ''){ delete own[body]; }
    else {
      const n = Number(raw);
      if(!isFinite(n) || n < 0){ showToast('Enter a price, like 350.00'); fillPrice(); return; }
      own[body] = n.toFixed(2);
    }
    if(String(had === undefined ? '' : had) === String(own[body] === undefined ? '' : own[body])) return;
    if(Object.keys(own).length) c.drainPriceByBody = own; else delete c.drainPriceByBody;
    saveCustomers();
    priceIn.value = own[body] === undefined ? '' : own[body];
  }
  fillPrice();
  priceIn.addEventListener('change', savePrice);
  // Customer notes: saved as they are typed, shown on the drain and the clean & refill in the app
  const notesIn = overlay.querySelector('#pdhNotes');
  notesIn.value = c.drainNotes || '';
  let notesTimer = null;
  const saveNotes = ()=>{
    clearTimeout(notesTimer);
    const v = notesIn.value.trim();
    if((c.drainNotes || '') === v) return;
    if(v) c.drainNotes = v; else delete c.drainNotes;
    saveCustomers();
  };
  notesIn.addEventListener('input', ()=>{ clearTimeout(notesTimer); notesTimer = setTimeout(saveNotes, 500); });
  notesIn.addEventListener('blur', saveNotes);
  const listEl = overlay.querySelector('#pdhList');
  const nextEl = overlay.querySelector('#pdhNext');
  const dateIn = overlay.querySelector('#pdhDate');
  // Empty to start (Oct 10): a date typed in is saved by Add drain or by Done
  dateIn.value = '';
  function draw(){
    listEl.innerHTML = '';
    const list = pdDrains(c, body);
    if(!list.length) listEl.innerHTML = '<div style="padding:10px 0;font-size:12.5px;color:var(--muted);">None recorded yet.</div>';
    list.forEach(d=>{
      const r = document.createElement('div');
      r.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid var(--line);font-size:13px;';
      const g = d.groupId ? drainGroups.find(x => x.id === d.groupId) : null;
      r.innerHTML = '<span style="flex:1;font-weight:600;">' + esc(pdDate(d.date, true))
        + '<span style="display:block;font-size:11px;font-weight:400;color:var(--muted);">' + esc(pdSpan(d.date) + (g ? ' · ' + g.name : '') + (d.jobId ? ' · in the app' + pdJobTime(d.jobId) : '')) + '</span></span>';
      const x = document.createElement('button');
      x.type = 'button';
      // A bin, not the word (Oct 20)
      x.innerHTML = WEIR_BIN_SVG; x.dataset.xDrawn = 'bin'; x.dataset.binSize = 's';
      x.title = 'Remove this drain'; x.setAttribute('aria-label', x.title);
      x.addEventListener('click', ()=>{
        c.drains = (c.drains || []).filter(o => !(o && o.date === d.date && pdBodyOf(c, o) === body));
        // One done in the app isn't logged again by the next sync (Oct 10)
        if(d.jobId){
          const gone = Array.isArray(c.drainJobsRemoved) ? c.drainJobsRemoved.slice() : [];
          if(gone.indexOf(d.jobId) === -1) gone.push(d.jobId);
          c.drainJobsRemoved = gone;
        }
        saveCustomers();
        draw();
      });
      r.appendChild(x);
      listEl.appendChild(r);
    });
    const due = pdDue(c, body);
    nextEl.innerHTML = due ? 'Next drain due <b style="color:' + (due < pdToday() ? 'var(--rust)' : 'var(--ink)') + ';">' + esc(pdDate(due)) + '</b> (' + esc(due < pdToday() ? pdSpan(due).replace(/ ago$/, ' overdue') : pdSpan(due)) + ')'
      : 'Add the last drain to see when the next is due.';
  }
  draw();
  overlay.querySelector('#pdhAdd').addEventListener('click', ()=>{
    if(!dateIn.value){ showToast('Choose a date'); return; }
    pdRecord([c.id], dateIn.value, undefined, body);
    dateIn.value = '';
    draw();
  });
  overlay.querySelector('#pdhDone').addEventListener('click', ()=>{
    savePrice();
    saveNotes();
    // A date left in the box is a drain too (Oct 10)
    if(dateIn.value){
      pdRecord([c.id], dateIn.value, undefined, body);
      showToast('Drain saved for ' + pdDate(dateIn.value));
    }
    overlay.remove();
    renderPoolDrains();
  });
}

// ---- Drain groups: like filter clean groups ----
function renderDrainGroups(){
  const container = document.getElementById('drainGroupList');
  if(!container) return;
  const countEl = document.getElementById('drainGroupCount');
  const tech = (document.getElementById('drainTech') || {}).value || '';
  const shownGroup = g => !tech || (tech === 'none' ? !g.technicianId : String(g.technicianId || '') === tech);
  const groups = drainGroups.filter(shownGroup);
  if(countEl){
    const people = new Set();
    groups.forEach(g => (g.customerIds || []).forEach(id => { if(customers.some(c => c.id === id)) people.add(id); }));
    countEl.textContent = drainGroups.length ? people.size + (people.size === 1 ? ' customer' : ' customers') + ' in ' + groups.length + (groups.length === 1 ? ' group' : ' groups') : '';
  }
  container.innerHTML = '';
  if(!drainGroups.length){
    container.innerHTML = emptyState('No groups yet — create one to batch pool drains together.');
    return;
  }
  if(!groups.length){
    const menu = document.getElementById('drainTech');
    container.innerHTML = emptyState(tech === 'none' ? 'Every group has a technician.' : 'No groups for ' + (menu ? menu.options[menu.selectedIndex].textContent : 'this technician') + '.');
  }
  groups.forEach(g=>{
    const isOpen = openDrainGroupIds.has(g.id);
    const ids = (g.customerIds || []).filter(cid => customers.some(c => c.id === cid));
    const doneCount = ids.filter(cid => pdGroupDrained(g, cid)).length;
    const allDone = ids.length > 0 && doneCount === ids.length;

    const card = document.createElement('div');
    card.dataset.reorderKey = g.id;
    card.style.cssText = 'border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:12px;background:#fff;';
    const head = document.createElement('div');
    head.className = 'fg-head';
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;cursor:pointer;' + (isOpen ? 'margin-bottom:10px;' : '');
    head.title = isOpen ? 'Tap to collapse' : 'Tap to open';
    head.addEventListener('click', e=>{
      if(e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) return;
      if(isOpen) openDrainGroupIds.delete(g.id); else openDrainGroupIds.add(g.id);
      renderDrainGroups();
    });

    const leftWrap = document.createElement('div');
    leftWrap.style.cssText = 'display:flex;align-items:center;gap:10px;min-width:0;';
    const grip = document.createElement('span');
    grip.textContent = '≡';
    grip.title = 'Drag to reorder';
    grip.style.cssText = 'color:var(--muted);font-size:18px;flex-shrink:0;padding:0 2px;';
    grip.addEventListener('click', e => e.stopPropagation());
    leftWrap.appendChild(grip);
    attachTouchReorder(grip, card, container, ':scope > [data-reorder-key]', keys=>{
      const byId = {};
      drainGroups.forEach(x => { byId[x.id] = x; });
      const moved = keys.filter((k, i) => byId[k] && keys.indexOf(k) === i);
      const onScreen = new Set(moved);
      let at = 0;
      drainGroups = drainGroups.map(x => onScreen.has(x.id) ? byId[moved[at++]] : x);
      saveDrainGroups();
      renderDrainGroups();
    });
    const chev = document.createElement('span');
    chev.style.cssText = 'color:var(--muted);font-size:15px;flex-shrink:0;';
    chev.textContent = isOpen ? '‹' : '›';
    leftWrap.appendChild(chev);
    const title = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.style.cssText = "font-family:'Space Grotesk',sans-serif;font-size:16px;font-weight:700;";
    nameEl.textContent = g.name;
    const sub = document.createElement('div');
    sub.style.cssText = 'font-size:11.5px;color:var(--muted);margin-top:2px;';
    sub.textContent = ({spa: 'Spa drain', fountain: 'Fountain drain', extra: 'Extra body drain'}[g.bodyKind] || 'Pool drain') + ' · '
      + ids.length + (ids.length === 1 ? ' customer' : ' customers') + ' · ' + (technicianNameById(g.technicianId) || 'No technician')
      + (ids.length && doneCount && !allDone ? ' · ' + doneCount + ' drained' : '');
    title.appendChild(nameEl);
    title.appendChild(sub);
    leftWrap.appendChild(title);
    head.appendChild(leftWrap);

    const headRight = document.createElement('div');
    headRight.style.cssText = 'display:flex;align-items:center;gap:8px;margin-left:auto;flex-shrink:0;';
    if(allDone){
      const badge = document.createElement('span');
      badge.style.cssText = 'background:var(--green);color:#fff;font-size:10.5px;font-weight:700;padding:4px 9px;border-radius:7px;flex-shrink:0;';
      badge.textContent = 'DRAINED';
      headRight.appendChild(badge);
    } else if(g.finalized){
      // On the technician's route (Oct 10)
      const badge = document.createElement('span');
      badge.style.cssText = 'background:var(--green);color:#fff;font-size:10.5px;font-weight:700;padding:4px 9px;border-radius:7px;flex-shrink:0;';
      badge.textContent = 'SCHEDULED';
      headRight.appendChild(badge);
    }
    const dateCol = document.createElement('div');
    dateCol.style.cssText = 'flex:0 0 112px;width:112px;font-size:13px;font-weight:600;color:var(--ink);white-space:nowrap;';
    dateCol.textContent = g.date ? new Date(g.date + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}) : 'No date';
    headRight.appendChild(dateCol);
    // Photo required, per group, on unless unticked, as filter cleans (Oct 10)
    const photoReq = document.createElement('label');
    photoReq.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--ink);cursor:pointer;flex-shrink:0;';
    photoReq.title = 'The technician must take a photo before submitting each pool drain';
    const photoBox = document.createElement('input');
    photoBox.type = 'checkbox';
    photoBox.checked = g.photoRequired !== false;
    photoBox.style.cssText = 'margin:0;';
    photoReq.appendChild(photoBox);
    photoReq.appendChild(document.createTextNode('Photo required'));
    photoReq.addEventListener('click', e => e.stopPropagation());
    photoBox.addEventListener('change', ()=>{ g.photoRequired = photoBox.checked; saveDrainGroups(); });
    headRight.appendChild(photoReq);
    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'btn btn-ghost';
    renameBtn.style.cssText = 'width:auto;padding:5px 10px;font-size:11.5px;flex-shrink:0;';
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', async e=>{
      e.stopPropagation();
      const nm = await promptDialog('Rename this group', g.name, g.name, 'Save');
      if(!nm) return;
      g.name = nm;
      saveDrainGroups();
      renderPoolDrains();
    });
    headRight.appendChild(renameBtn);
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost';
    delBtn.style.cssText = 'width:auto;padding:5px 10px;font-size:11.5px;color:var(--rust);border-color:#EFC9BC;flex-shrink:0;';
    delBtn.textContent = 'Delete group';
    delBtn.addEventListener('click', async e=>{
      e.stopPropagation();
      const ok = await confirmDialog('Delete "' + esc(g.name) + '"? Drains already recorded stay on each customer'
        + (g.finalized ? '; pool drains sent to a route and not done yet are taken off it.' : '.'));
      if(!ok) return;
      pdUnscheduleGroup(g);
      drainGroups = drainGroups.filter(x => x.id !== g.id);
      saveDrainGroups();
      renderPoolDrains();
      showToast('Group deleted');
    });
    headRight.appendChild(delBtn);
    head.appendChild(headRight);
    card.appendChild(head);

    if(!isOpen){ container.appendChild(card); return; }

    const controls = document.createElement('div');
    controls.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;';
    const dateInput = document.createElement('input');
    dateInput.type = 'date'; dateInput.setAttribute('data-nopast', '1');
    dateInput.value = g.date || '';
    dateInput.style.cssText = 'flex:1;min-width:150px;';
    dateInput.addEventListener('change', ()=>{
      g.date = dateInput.value;
      saveDrainGroups();
      dateCol.textContent = g.date ? new Date(g.date + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}) : 'No date';
    });
    controls.appendChild(dateInput);
    const techSel = document.createElement('select');
    techSel.style.cssText = 'flex:1;min-width:150px;';
    techSel.innerHTML = '<option value="">Assign technician</option>';
    technicians.forEach(t=>{
      const o = document.createElement('option');
      o.value = t.id; o.textContent = t.name;
      if(g.technicianId === t.id) o.selected = true;
      techSel.appendChild(o);
    });
    techSel.addEventListener('change', ()=>{ g.technicianId = techSel.value; saveDrainGroups(); renderDrainGroups(); });
    controls.appendChild(techSel);
    // Which body of water this group drains (Oct 10): its name on the route,
    // and where each drain is logged
    const bodySel = document.createElement('select');
    bodySel.style.cssText = 'flex:0 0 auto;width:auto;min-width:150px;';
    bodySel.title = 'Which body of water this group drains';
    [['pool', 'Pool drain'], ['spa', 'Spa drain'], ['fountain', 'Fountain drain'], ['extra', 'Extra body drain']].forEach(([v, t])=>{
      const o = document.createElement('option'); o.value = v; o.textContent = t; bodySel.appendChild(o);
    });
    bodySel.value = g.bodyKind || 'pool';
    bodySel.addEventListener('change', ()=>{ g.bodyKind = bodySel.value; saveDrainGroups(); renderDrainGroups(); });
    controls.appendChild(bodySel);
    card.appendChild(controls);

    if(ids.length){
      const members = document.createElement('div');
      members.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;';
      ids.forEach(cid=>{
        const cust = customers.find(x => x.id === cid);
        const chip = document.createElement('span');
        chip.dataset.reorderKey = cid;
        chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;background:var(--teal-pale);color:var(--ink);font-size:12px;font-weight:600;padding:4px 8px;border-radius:8px;';
        const cgrip = document.createElement('span');
        cgrip.textContent = '≡';
        cgrip.title = 'Drag to reorder';
        cgrip.style.cssText = 'color:var(--muted);font-size:14px;line-height:1;';
        chip.appendChild(cgrip);
        if(pdGroupDrained(g, cid)){
          chip.style.background = '#E3F1E8';
          chip.style.color = 'var(--green)';
          chip.title = 'Drained';
          const tick = document.createElement('span');
          tick.textContent = '✓';
          tick.style.cssText = 'font-weight:800;font-size:13px;line-height:1;';
          chip.appendChild(tick);
        } else if(g.finalized && pdScheduledFor(g, cid)){
          // On the route, not done yet (Oct 10): a clock and a dark outline
          chip.style.boxShadow = 'inset 0 0 0 1.5px var(--teal-deep)';
          chip.title = 'Scheduled \u2014 not drained yet';
          const clock = document.createElement('span');
          clock.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
          clock.style.cssText = 'display:inline-flex;line-height:1;';
          chip.appendChild(clock);
        }
        chip.appendChild(document.createTextNode(displayName(cust.name)));
        attachTouchReorder(cgrip, chip, members, ':scope > [data-reorder-key]', keys=>{
          const known = new Set(g.customerIds);
          const next = keys.filter(k => known.has(k));
          g.customerIds.forEach(k => { if(next.indexOf(k) === -1) next.push(k); });
          g.customerIds = next;
          saveDrainGroups();
          renderDrainGroups();
        });
        const x = document.createElement('button');
        x.type = 'button';
        x.textContent = '×';
        x.title = 'Take out of this group';
        x.style.cssText = 'border:none;background:none;color:var(--rust);cursor:pointer;font-size:14px;line-height:1;padding:0;';
        x.addEventListener('click', ()=>{
          g.customerIds = g.customerIds.filter(id => id !== cid);
          saveDrainGroups();
          renderPoolDrains();
        });
        chip.appendChild(x);
        members.appendChild(chip);
      });
      card.appendChild(members);
    }

    const actions = document.createElement('div');
    actions.className = 'btn-row';
    const addBtn = document.createElement('button');
    addBtn.className = 'btn btn-ghost';
    addBtn.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;';
    addBtn.textContent = '+ Add customers';
    addBtn.addEventListener('click', ()=> openGroupCustomerPicker(g, {
      save: saveDrainGroups, done: renderPoolDrains, hint: 'Tick everyone to drain in this group.'}));
    actions.appendChild(addBtn);
    const left = ids.filter(cid => !pdGroupDrained(g, cid));
    if(left.length){
      const mark = document.createElement('button');
      mark.className = 'btn btn-primary';
      mark.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;margin-left:auto;';
      mark.textContent = 'Mark drained';
      mark.addEventListener('click', async ()=>{
        if(!g.date){ showToast('Give this group a date first'); return; }
        if(g.date > pdToday()){ showToast('That date hasn’t come yet'); return; }
        const ok = await confirmDialog('Record a drain on ' + esc(pdDate(g.date, true)) + ' for '
          + left.length + (left.length === 1 ? ' customer' : ' customers') + ' in "' + esc(g.name) + '"?', 'Mark drained');
        if(!ok) return;
        left.forEach(cid=>{
          const c = customers.find(x => x.id === cid);
          if(c) pdRecord([cid], g.date, g.id, pdImportBody(c, g.bodyKind || 'pool'));
        });
        renderPoolDrains();
        showToast('Drain recorded for ' + left.length + (left.length === 1 ? ' customer' : ' customers'));
      });
      actions.appendChild(mark);
    }
    card.appendChild(actions);
    container.appendChild(card);
  });
}

// ---- Pool drains on the technicians' routes (Oct 10) ----
// A scheduled drain group puts one pool drain per customer on its
// technician's phone for the group's date (scheduledPoolDrains, synced as
// pool_drain). Done in the app, it's logged on the customer from the day it
// was done, so the customer moves to the right list here.
function pdScheduled(){ return lsGet('scheduledPoolDrains') || []; }

// A drain done in the app: how long it took, for its line in the history (Oct 10)
function pdJobTime(jobId){
  const r = pdScheduled().find(x => x && x.id === jobId);
  return r && r.doneDurationMs ? ' · ' + jobDurationText(r.doneDurationMs) : '';
}

function poolDrainIconSvg(w, h){
  const id = 'pdIco' + (++poolDrainIconN);
  return '<svg viewBox="0 0 32 28" width="' + (w || 24) + '" height="' + (h || 22) + '" aria-hidden="true" style="vertical-align:-4px;">'
    + '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A9D8F2"/><stop offset="1" stop-color="#2F7FB3"/></linearGradient></defs>'
    + '<path d="M3 6v15a4 4 0 0 0 4 4h18a4 4 0 0 0 4-4V6" fill="#fff" stroke="#1F5E86" stroke-width="1.8" stroke-linecap="round"/>'
    + '<path d="M4 17.5c2.5 0 2.5-1.2 5-1.2s2.5 1.2 5 1.2 2.5-1.2 5-1.2 2.5 1.2 5 1.2 2.5-1.2 4-1.2V21a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="url(#' + id + ')"/>'
    + '<path d="M16 8v7m-2.6-2.6L16 15l2.6-2.6" fill="none" stroke="#1F5E86" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

function pdScheduledFor(g, cid){
  return pdScheduled().some(r => r && r.groupId === g.id && r.customerId === cid && r.status !== 'done');
}

// Still to drain in a group: not drained in it, and none done for it in the app
function pdGroupLeft(g){
  const doneHere = new Set(pdScheduled().filter(r => r && r.groupId === g.id && r.status === 'done').map(r => r.customerId));
  return (g.customerIds || []).filter(cid => customers.some(c => c.id === cid) && !pdGroupDrained(g, cid) && !doneHere.has(cid));
}

function pdGroupBlockers(g){
  const out = [];
  const left = pdGroupLeft(g);
  if(!(g.customerIds || []).length) out.push('no customers');
  else if(!left.length) out.push('a customer not drained yet');
  if(!g.date) out.push('no date');
  if(!g.technicianId) out.push('no technician');
  return out;
}

// The group's route, matched to the group: one drain for each customer not
// yet drained in it, on its date, with its technician and order. Ones done
// in the app are left alone.
function pdSyncGroupRecords(g){
  const all = pdScheduled();
  if(pdGroupBlockers(g).length){
    // Nothing left to send, or no date or technician: off the route
    const keep = all.filter(r => !(r && r.groupId === g.id && r.status !== 'done'));
    if(keep.length !== all.length) lsSet('scheduledPoolDrains', keep);
    if(g.finalized){ g.finalized = false; lsSet('drainGroups', drainGroups); }
    return;
  }
  const want = pdGroupLeft(g);
  let changed = false;
  const out = all.filter(r=>{
    if(!r || r.groupId !== g.id || r.status === 'done') return true;
    if(want.indexOf(r.customerId) === -1){ changed = true; return false; }
    return true;
  });
  want.forEach((cid, i)=>{
    let r = out.find(x => x && x.groupId === g.id && x.customerId === cid && x.status !== 'done');
    if(!r){
      r = {id: 'pd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), groupId: g.id, customerId: cid, status: 'scheduled'};
      out.push(r);
      changed = true;
    }
    const fields = {groupName: g.name || '', technicianId: g.technicianId, date: g.date, order: i, photoRequired: g.photoRequired !== false,
      bodyKind: g.bodyKind || 'pool'};
    Object.keys(fields).forEach(k => { if(r[k] !== fields[k]){ r[k] = fields[k]; changed = true; } });
  });
  if(changed) lsSet('scheduledPoolDrains', out);
}

function pdScheduleGroup(g){ g.finalized = true; pdSyncGroupRecords(g); }

function pdUnscheduleGroup(g){
  const all = pdScheduled();
  const keep = all.filter(r => !(r && r.groupId === g.id && r.status !== 'done'));
  if(keep.length !== all.length) lsSet('scheduledPoolDrains', keep);
  g.finalized = false;
}

// Drains done in the app, logged on their customers. True if any were new.
function pdReconcileDone(){
  let n = 0;
  pdScheduled().forEach(r=>{
    if(!r || r.status !== 'done' || !r.id) return;
    const c = customers.find(x => x && String(x.id) === String(r.customerId));
    if(!c) return;
    const list = Array.isArray(c.drains) ? c.drains.slice() : [];
    if(list.some(d => d && d.jobId === r.id)) return;
    if((c.drainJobsRemoved || []).indexOf(r.id) !== -1) return;
    const date = r.doneAt && !isNaN(new Date(r.doneAt)) ? owLocalISO(new Date(r.doneAt)) : r.date;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) return;
    // On the body of water the drain was for (Oct 10)
    const body = (r.bodyKey && pdBodies(c).some(b => b.key === r.bodyKey)) ? r.bodyKey : pdImportBody(c, r.bodyKind || 'pool');
    // The same day already on record (marked here too): one drain
    const same = list.find(d => d && d.date === date && pdBodyOf(c, d) === body);
    if(same){
      same.jobId = r.id;
      if(!same.groupId && r.groupId) same.groupId = r.groupId;
    } else {
      const d = {date, jobId: r.id};
      if(r.groupId) d.groupId = r.groupId;
      if(body !== pdFirstBody(c)) d.body = body;
      list.push(d);
    }
    c.drains = list;
    n++;
  });
  if(n) saveCustomers();
  // A scheduled group with everyone drained goes back to plain (as filter cleans)
  let gChanged = false;
  drainGroups.forEach(g=>{
    if(!g.finalized) return;
    if((g.customerIds || []).length && !pdGroupLeft(g).length){ g.finalized = false; gChanged = true; }
  });
  if(gChanged) lsSet('drainGroups', drainGroups);
  return n > 0;
}

// Schedule: tick the groups to put on their technician's route; unticking one
// already scheduled takes it back off
function openDrainGroupScheduler(){
  if(!drainGroups.length){ showToast('Create a group first'); return; }
  const picked = new Set(drainGroups.filter(g => g.finalized).map(g => g.id));
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const card = document.createElement('div');
  card.className = 'confirm-box';
  card.style.cssText = 'max-width:520px;width:100%;max-height:82vh;overflow-y:auto;';
  card.innerHTML = '<h3 style="font-size:15px;margin:0 0 4px;">Schedule pool drains</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">Ticked groups go onto their technician’s route. '
    + 'Unticking one that is already scheduled pulls it back off — the group itself stays here either way.</p>';
  drainGroups.forEach(g=>{
    const blockers = pdGroupBlockers(g);
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line);font-size:13.5px;'
      + (blockers.length && !g.finalized ? 'opacity:0.55;' : 'cursor:pointer;');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.style.cssText = 'width:auto;margin:0;';
    cb.checked = picked.has(g.id);
    cb.disabled = blockers.length > 0 && !g.finalized;
    cb.addEventListener('change', ()=>{ if(cb.checked) picked.add(g.id); else picked.delete(g.id); });
    row.appendChild(cb);
    const left = pdGroupLeft(g).length;
    const label = document.createElement('span');
    label.style.flex = '1';
    label.innerHTML = '<strong>' + esc(g.name || 'Untitled group') + '</strong>'
      + (g.finalized ? ' <span style="font-size:10.5px;color:var(--green);font-weight:700;">ON ROUTE</span>' : '')
      + '<br><span style="font-size:11.5px;color:var(--muted);">'
      + esc(blockers.length ? 'Needs ' + blockers.join(', ')
        : left + (left === 1 ? ' customer' : ' customers') + '  ·  ' + pdDate(g.date, true) + '  ·  ' + (technicianNameById(g.technicianId) || ''))
      + '</span>';
    row.appendChild(label);
    card.appendChild(row);
  });
  const btnRow = document.createElement('div');
  btnRow.className = 'btn-row';
  btnRow.style.marginTop = '16px';
  btnRow.innerHTML = '<button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-go>Apply</button>';
  card.appendChild(btnRow);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  btnRow.querySelector('[data-cancel]').addEventListener('click', close);
  btnRow.querySelector('[data-go]').addEventListener('click', async ()=>{
    const toAdd = drainGroups.filter(g => picked.has(g.id) && !g.finalized && !pdGroupBlockers(g).length);
    const toRemove = drainGroups.filter(g => !picked.has(g.id) && g.finalized);
    if(!toAdd.length && !toRemove.length){ showToast('Nothing changed'); close(); return; }
    if(toRemove.length){
      const ok = await confirmDialog('Take ' + toRemove.map(g => '"' + esc(g.name) + '"').join(', ')
        + ' off the route? The group stays here so you can schedule it again.', 'Take off route');
      if(!ok) return;
    }
    toAdd.forEach(pdScheduleGroup);
    toRemove.forEach(pdUnscheduleGroup);
    saveDrainGroups();
    close();
    renderPoolDrains();
    const bits = [];
    if(toAdd.length) bits.push(toAdd.length + ' scheduled');
    if(toRemove.length) bits.push(toRemove.length + ' taken off');
    showToast(bits.join('  ·  '));
  });
}

// The kinds of drain a customer can have: their pool, spa, fountain or other
// extra body of water, as set on their profile (Oct 13)
// Oct 13 (later): each of the customer's bodies of water, by its own key, so
// an extra body shows the name saved on the customer ("Koi pond")
function pdKindsFor(c){
  const out = pdBodies(c || {}).map(b => b.key);
  return out.length ? out : ['pool'];
}

// A stored value as one of the customer's bodies: older entries saved the
// kind (pool, spa, fountain, extra) rather than the body itself
function pdBodyKeyOf(c, v){
  const bodies = pdBodies(c || {});
  if(bodies.some(b => b.key === v)) return v;
  if(v === 'pool' || v === 'spa' || v === 'fountain' || v === 'extra') return pdImportBody(c || {}, v);
  return v;
}

function pdBodyLabel(c, key){
  const b = pdBodies(c || {}).find(x => x.key === key);
  if(b && b.label) return b.label;
  return ({pool: 'Pool', spa: 'Spa', fountain: 'Fountain', extra: 'Extra'})[key] || 'Pool';
}

// The kind the phone app knows a body by
function pdBodyCategory(c, key){
  if(key === 'pool' || key === 'spa') return key;
  return /fountain/i.test(pdBodyLabel(c, key)) ? 'fountain' : 'extra';
}

function pdCal(){ return lsGet('drainCalendar') || []; }

function pdCalSave(list){ lsSet('drainCalendar', list); try{ renderPoolDrains(); }catch(e){ weirProblem('pdCalSave', e); } }

   // rows show the scheduled day (Oct 13)
// The bodies of water a day's entry drains (Oct 13: one or several). Older
// entries hold a single bodyKind.
function pdEntryKinds(e){
  if(e && Array.isArray(e.bodyKinds) && e.bodyKinds.length) return e.bodyKinds.slice();
  return [(e && e.bodyKind) || 'pool'];
}

// The entry's bodies of water, as the customer's own body keys
function pdEntryBodies(e){
  const c = e ? customers.find(x => x && x.id === e.customerId) : null;
  const out = [];
  pdEntryKinds(e).forEach(v => { const k = pdBodyKeyOf(c, v); if(out.indexOf(k) === -1) out.push(k); });
  return out;
}

// Older entries brought to the new shape: body keys, and each sent job filed
// under its body
function pdEntryNormalize(it){
  const recs = pdEntryRecords(it);
  const pushed = {};
  recs.forEach(x => { if(x.rec) pushed[x.kind] = x.rec.id; });
  it.bodyKinds = recs.map(x => x.kind);
  it.bodyKind = it.bodyKinds[0];
  it.pushed = pushed;
  delete it.pushedId;
}

// The app's drain job for each of the entry's bodies, where one was sent
function pdEntryRecords(e){
  if(!e) return [];
  const recs = pdScheduled();
  const c = customers.find(x => x && x.id === e.customerId);
  const seen = [];
  const out = [];
  pdEntryKinds(e).forEach((v, i)=>{
    const k = pdBodyKeyOf(c, v);
    if(seen.indexOf(k) !== -1) return;
    seen.push(k);
    let id = e.pushed && (e.pushed[k] || e.pushed[v]);
    if(!id && i === 0 && e.pushedId && !e.pushed) id = e.pushedId;   // sent before Oct 13
    out.push({kind: k, rec: id ? recs.find(r => r && r.id === id) || null : null});
  });
  return out;
}

// Where the entry is up to: done once every body's job is done, in the app
// once any has been sent, otherwise nothing yet
function pdCalRecord(e){
  const list = pdEntryRecords(e).filter(x => x.rec);
  if(!list.length) return null;
  const all = pdEntryRecords(e);
  return {status: all.every(x => x.rec && x.rec.status === 'done') ? 'done' : 'scheduled'};
}

// Taking someone off a day takes their drains off the route too, unless done
function pdCalUnpush(e){
  const gone = new Set(pdEntryRecords(e).filter(x => x.rec && x.rec.status !== 'done').map(x => x.rec.id));
  if(gone.size) lsSet('scheduledPoolDrains', pdScheduled().filter(x => !gone.has(x.id)));
}

// What an entry drains, in a few words: "Pool + Spa"
function pdEntryKindsText(e){
  const c = e ? customers.find(x => x && x.id === e.customerId) : null;
  return pdEntryBodies(e).map(k => pdBodyLabel(c, k)).join(' + ');
}

// Items the office adds to a customer's drain on the calendar: acid wash, a
// light gasket... They go to the app on the drain job, each with a box to
// tick, like a work order's items. With several bodies of water drained, they
// ride on the first job still to do, so the technician sees them once.
function pdExtraOf(e){
  return (e && Array.isArray(e.extraWork) ? e.extraWork : []).filter(li => li && String(li.description || '').trim());
}

// Puts the entry's extra work on its app jobs. Recs is the scheduledPoolDrains
// list being changed; done jobs keep what they had.
function pdApplyExtra(e, recs){
  const items = pdExtraOf(e).map(li => ({description: String(li.description).trim(), qty: Number(li.qty) || 1, price: li.price === undefined ? '' : li.price}));
  const ids = [];
  pdEntryKinds(e).forEach(v => { const id = e.pushed && e.pushed[v]; if(id && ids.indexOf(id) === -1) ids.push(id); });
  let placed = false;
  ids.forEach(id=>{
    const r = recs.find(x => x && x.id === id);
    if(!r || r.status === 'done') return;
    if(!placed && items.length){ r.lineItems = items.map(li => Object.assign({}, li)); placed = true; }
    else if(Array.isArray(r.lineItems) && r.lineItems.length) r.lineItems = [];
  });
}

// The Extra work window: pick from Products & Services or type your own
// One extra work bubble (Oct 13): a fixed 75px, words too long for it scroll
// across, and a plain red × over its right end on hover takes it off
function pdExtraTag(li, onRemove){
  const tag = document.createElement('span');
  tag.className = 'pd-xtag';
  tag.style.cssText = 'position:relative;background:#E9EEF0;color:#3E5560;font-size:11.5px;font-weight:600;padding:3px 9px;border-radius:7px;width:75px;flex:0 0 75px;overflow:hidden;white-space:nowrap;box-sizing:border-box;';
  const txt = document.createElement('span');
  txt.className = 'pd-scroll-name';
  txt.style.cssText = 'display:block;overflow:hidden;white-space:nowrap;';
  txt.textContent = li.description + ((Number(li.qty) || 1) > 1 ? ' \u00d7 ' + Number(li.qty) : '');
  tag.title = txt.textContent;
  tag.appendChild(txt);
  if(onRemove){
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'pd-xtag-x';
    // A bin, since this takes the item away (Dec 7)
    x.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true" style="width:13px;height:13px;display:block;">'
      + '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
    x.title = 'Take this off';
    x.setAttribute('aria-label', 'Take ' + txt.textContent + ' off');
    x.addEventListener('click', ev=>{ ev.stopPropagation(); onRemove(); });
    tag.appendChild(x);
  }
  return tag;
}

// Extra work tags that run past the end fade out before the button (Oct 13);
// ones that fit don't fade
function pdFadeExtraTags(root){
  (root || document).querySelectorAll('.pd-extra-tags').forEach(w=>{
    const cut = w.scrollWidth > w.clientWidth + 1;
    const m = cut ? 'linear-gradient(90deg,#000 calc(100% - 24px),transparent)' : '';
    w.style.webkitMaskImage = m; w.style.maskImage = m;
  });
}

function pdOpenExtraWork(e, name, onDone){
  let items = pdExtraOf(e).map(li => Object.assign({}, li));
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:440px;text-align:left;';
  box.innerHTML = '<h3 style="font-size:16px;margin:0 0 4px;"></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px;">Each item shows on the job in the app with a box to tick, like a work order\u2019s items.</p>'
    + '<div data-list></div>'
    + '<div style="display:flex;gap:8px;margin-top:12px;position:relative;"><div data-newwrap style="position:relative;flex:1;min-width:0;display:flex;">'
    + '<input type="text" data-new placeholder="Search Products & Services or type a new item\u2026" style="flex:1;min-width:0;" autocomplete="off">'
    + '<div data-sug style="display:none;position:absolute;left:0;right:0;top:100%;z-index:45;background:#fff;'
    + 'border:1px solid var(--line);border-radius:10px;margin-top:4px;box-shadow:0 6px 18px rgba(15,46,46,0.18);max-height:232px;overflow-y:auto;"></div></div>'
    + '<button type="button" class="btn btn-ghost" data-add style="width:auto;flex:0 0 auto;padding:6px 12px;font-size:12.5px;">Add</button></div>'
    + '<div class="btn-row" style="margin-top:14px;"><button type="button" class="btn btn-primary" data-done>Done</button><button type="button" class="btn btn-ghost" data-cancel>Cancel</button></div>';
  box.querySelector('h3').textContent = 'Extra work for ' + name;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const listEl = box.querySelector('[data-list]');
  const input = box.querySelector('[data-new]');
  // A list of our own under the box (Dec 7). The browser's own datalist showed
  // nothing at all on a phone, and no prices anywhere.
  const sug = box.querySelector('[data-sug]');
  const pool = ()=> (productsServices || []).filter(p => p && String(p.name || '').trim() && (p.category || '') !== 'chemicals')
    .slice().sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, {sensitivity: 'base'}));
  let sugAt = -1;
  const hideSug = ()=>{ sug.style.display = 'none'; sug.innerHTML = ''; sugAt = -1; };
  const markSug = ()=>{ [...sug.children].forEach((el, i)=>{ el.style.background = i === sugAt ? 'var(--teal-pale)' : ''; }); };
  const takeSug = p =>{ input.value = p.name; hideSug(); input.focus(); };
  const showSug = ()=>{
    const t = input.value.trim().toLowerCase();
    const already = new Set(items.map(li => String(li.description || '').toLowerCase()));
    let list = pool().filter(p => !already.has(String(p.name).toLowerCase()));
    if(t){
      list = list.filter(p => String(p.name).toLowerCase().indexOf(t) !== -1);
      list.sort((a, b)=>{
        const as = String(a.name).toLowerCase().startsWith(t) ? 0 : 1, bs = String(b.name).toLowerCase().startsWith(t) ? 0 : 1;
        return as - bs || String(a.name).localeCompare(String(b.name));
      });
    }
    list = list.slice(0, 8);
    sug.innerHTML = '';
    sugAt = -1;
    if(!list.length){ hideSug(); return; }
    list.forEach(p=>{
      const opt = document.createElement('div');
      opt.dataset.sugItem = p.name;
      opt.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;font-size:13.5px;cursor:pointer;border-bottom:1px solid var(--line);';
      const nm = document.createElement('span');
      nm.style.cssText = 'flex:1;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      nm.textContent = p.name;
      opt.appendChild(nm);
      const has = p.price !== undefined && p.price !== null && String(p.price).trim() !== '';
      const pr = document.createElement('span');
      pr.style.cssText = "flex-shrink:0;font-size:12.5px;color:var(--muted);font-family:'JetBrains Mono',monospace;";
      pr.textContent = has ? money(p.price) : 'No price';
      opt.appendChild(pr);
      opt.addEventListener('mouseenter', ()=>{ sugAt = [...sug.children].indexOf(opt); markSug(); });
      opt.addEventListener('mousedown', e=>{ e.preventDefault(); takeSug(p); });
      sug.appendChild(opt);
    });
    sug.style.display = 'block';
  };
  input.addEventListener('focus', showSug);
  input.addEventListener('input', showSug);
  input.addEventListener('blur', ()=> setTimeout(hideSug, 120));
  input.addEventListener('keydown', ev=>{
    if(sug.style.display === 'none') return;
    const n = sug.children.length;
    if(ev.key === 'ArrowDown'){ ev.preventDefault(); sugAt = (sugAt + 1) % n; markSug(); sug.children[sugAt].scrollIntoView({block: 'nearest'}); }
    else if(ev.key === 'ArrowUp'){ ev.preventDefault(); sugAt = (sugAt - 1 + n) % n; markSug(); sug.children[sugAt].scrollIntoView({block: 'nearest'}); }
    else if(ev.key === 'Enter' && sugAt >= 0){ ev.preventDefault(); input.value = sug.children[sugAt].dataset.sugItem; hideSug(); }
    else if(ev.key === 'Escape'){ hideSug(); }
  });
  const money = v => { const n = parseFloat(v); return isFinite(n) && String(v).trim() !== '' ? '$' + (Math.round(n * 100) / 100).toLocaleString(undefined, {minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2}) : ''; };
  const draw = ()=>{
    listEl.innerHTML = '';
    if(!items.length){ listEl.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:6px 0;">Nothing added yet.</div>'; return; }
    items.forEach((li, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);font-size:13.5px;';
      const t = document.createElement('span'); t.style.cssText = 'flex:1;min-width:0;'; t.textContent = li.description;
      // How many (Oct 13): − and + by one, never below 1, or type your own.
      // The price is the line's total: each price × how many.
      const pr = document.createElement('span'); pr.style.cssText = 'font-size:12px;color:var(--muted);white-space:nowrap;min-width:62px;text-align:right;';
      const showPrice = ()=>{ const each = parseFloat(li.price); pr.textContent = isFinite(each) && String(li.price).trim() !== '' ? money(each * (Number(li.qty) || 1)) : ''; };
      const step = document.createElement('span');
      step.style.cssText = 'display:inline-flex;align-items:center;border:1px solid var(--teal-deep);border-radius:8px;overflow:hidden;flex-shrink:0;';
      const stepBtn = txt => { const b = document.createElement('button'); b.type = 'button'; b.textContent = txt;
        b.style.cssText = 'width:26px;height:28px;border:0;border-radius:0;background:var(--teal-deep);color:#fff;font-size:15px;font-weight:700;cursor:pointer;padding:0;margin:0;flex:0 0 auto;'; return b; };
      const minus = stepBtn('\u2212'), plus = stepBtn('+');
      minus.title = 'One fewer'; plus.title = 'One more';
      const qty = document.createElement('input');
      qty.type = 'number'; qty.min = '1'; qty.step = '1';
      qty.value = String(Number(li.qty) || 1);
      qty.setAttribute('aria-label', 'How many');
      qty.className = 'pd-qty';
      qty.style.cssText = 'width:42px;height:28px;border:0;border-radius:0;text-align:center;font-size:13px;font-weight:600;padding:0;margin:0;-moz-appearance:textfield;';
      const setQty = n => { li.qty = Math.max(1, Math.round(Number(n)) || 1); qty.value = String(li.qty); showPrice(); };
      minus.addEventListener('click', ()=> setQty((Number(li.qty) || 1) - 1));
      plus.addEventListener('click', ()=> setQty((Number(li.qty) || 1) + 1));
      qty.addEventListener('focus', ()=>{ try{ qty.select(); }catch(err){} });
      qty.addEventListener('input', ()=>{ const n = parseInt(qty.value, 10); if(n >= 1){ li.qty = n; showPrice(); } });
      qty.addEventListener('change', ()=> setQty(parseInt(qty.value, 10)));
      qty.addEventListener('keydown', ev => { if(ev.key === 'Enter'){ ev.preventDefault(); qty.blur(); } });
      step.appendChild(minus); step.appendChild(qty); step.appendChild(plus);
      showPrice();
      const bin = document.createElement('button');
      bin.type = 'button'; bin.innerHTML = WEIR_BIN_SVG; bin.dataset.xDrawn = 'bin'; bin.dataset.binSize = 's';
      bin.title = 'Take this off'; bin.setAttribute('aria-label', bin.title); bin.style.cssText = 'cursor:pointer;';
      bin.addEventListener('click', ()=>{ items.splice(i, 1); draw(); });
      row.appendChild(t); row.appendChild(step); row.appendChild(pr); row.appendChild(bin);
      listEl.appendChild(row);
    });
  };
  const add = ()=>{
    const v = input.value.trim();
    if(!v) return;
    const m = (productsServices || []).find(p => p && String(p.name || '').trim().toLowerCase() === v.toLowerCase());
    items.push(m ? {description: m.name, qty: 1, price: m.price === undefined || m.price === null ? '' : m.price, key: m.key} : {description: v, qty: 1, price: ''});
    input.value = '';
    draw();
    input.focus();
  };
  box.querySelector('[data-add]').addEventListener('click', add);
  input.addEventListener('keydown', ev => { if(ev.key === 'Enter'){ ev.preventDefault(); add(); } });
  // Picking a suggestion adds it straight away
  input.addEventListener('change', ()=>{ if((productsServices || []).some(p => p && p.name === input.value)) add(); });
  box.querySelector('[data-cancel]').addEventListener('click', ()=> overlay.remove());
  box.querySelector('[data-done]').addEventListener('click', ()=>{
    if(input.value.trim()) add();
    overlay.remove();
    onDone(items);
  });
  draw();
  setTimeout(()=> input.focus(), 0);
}

// One customer onto a day (Oct 18): a month to click a day on, each day with
// how many drains it already has, the customer's own days marked in gold
// Schedule a drain (Oct 18), for one customer (a row's Schedule) or several
// (Add to schedule, Nov 1): a calendar, click a day to put them on it. Each
// day shows the jobs already on it as coloured tags, and hovering a day lists
// them: drains, filter cleans, work orders and tasks, who and which technician.
function pdScheduleOne(c, body){ pdScheduleCustomers([c.id], body); }

function pdAddToDay(cids){ pdScheduleCustomers(cids); }

function pdDayJobs(iso){
  const name = id => { const c = customers.find(x => x && String(x.id) === String(id)); return c ? displayName(c.name) : 'Customer'; };
  const tech = id => technicianNameById(id) || '';
  const out = {PD: [], CR: [], FC: [], WO: [], TK: []};
  pdCal().forEach(e=>{
    if(!e || e.date !== iso) return;
    const c = customers.find(x => x && x.id === e.customerId);
    out.PD.push({who: name(e.customerId), what: '', tech: tech(e.technicianId || (c && c.technicianId))});
  });
  (typeof filterGroups !== 'undefined' ? filterGroups : []).forEach(g=>{
    if(!g || g.date !== iso) return;
    fgLiveIds(g).forEach(cid => out.FC.push({who: name(cid), what: g.solo ? '' : (g.name || ''), tech: tech((g.custTech && g.custTech[cid]) || g.technicianId)}));
  });
  (lsGet('scheduledWorkOrders') || []).forEach(j=>{
    if(!j || j.reopened || j.date !== iso) return;
    out.WO.push({who: name(j.customerId), what: j.title || '', tech: tech(j.technicianId)});
  });
  (typeof tasks !== 'undefined' ? tasks : []).forEach(t=>{
    if(!t || t.reopened || t.date !== iso) return;
    const ids = (t.customerIds || []).length ? t.customerIds : [''];
    ids.forEach(cid => (calIsRefill(t) ? out.CR : out.TK).push({who: cid ? name(cid) : (t.title || 'Task'), what: cid ? (t.title || '') : '', tech: tech(t.technicianId)}));
  });
  return out;
}

// The card under a hovered day; null hides it
function pdDayTip(anchor, iso, jobs){
  let tip = document.getElementById('dayJobsTip');
  if(!anchor){ if(tip) tip.remove(); return; }
  if(!tip){ tip = document.createElement('div'); tip.id = 'dayJobsTip'; document.body.appendChild(tip); }
  const total = PD_DAY_KINDS.reduce((n, [k]) => n + jobs[k].length, 0);
  // A column for each technician (Nov 10), up to 8 of their jobs in each, then "+ N more"
  const byTech = {};
  PD_DAY_KINDS.forEach(([k])=> jobs[k].forEach(j=>{ const t = j.tech || 'No technician'; (byTech[t] = byTech[t] || []).push(Object.assign({k: k}, j)); }));
  const techs = Object.keys(byTech).sort((x, y) => x === 'No technician' ? 1 : y === 'No technician' ? -1 : x.localeCompare(y, undefined, {sensitivity: 'base'}));
  const colW = 190, gap = 14;
  const cols = Math.max(1, Math.min(techs.length, Math.floor((window.innerWidth - 16 - 28 + gap) / (colW + gap)), 5));
  // Never taller than the screen (Nov 10): how many technicians and how many of each
  // one's jobs fit. Each row of columns needs its heading, its "+ N more" line and
  // at least 2 jobs; the jobs are 25px each.
  const avail = window.innerHeight - 16 - 24 - 34;           // less the card's padding and its title line
  const rowMin = 26 + 2 * 25 + 20 + 10;
  const maxRows = Math.max(1, Math.floor(avail / rowMin));
  const shownTechs = techs.slice(0, maxRows * cols);
  const hiddenTechs = techs.slice(maxRows * cols);
  const rowsOfCols = Math.max(1, Math.ceil(shownTechs.length / cols));
  const perCol = Math.max(2, Math.min(8, Math.floor((avail - rowsOfCols * (26 + 20 + 10)) / (rowsOfCols * 25))));
  const w = cols * colW + (cols - 1) * gap + 28;
  tip.style.cssText = 'position:fixed;z-index:100001;width:' + w + 'px;max-height:' + (window.innerHeight - 16) + 'px;overflow:hidden;background:#fff;border:1px solid var(--line);border-radius:14px;'
    + 'box-shadow:0 16px 40px rgba(14,74,77,.22);padding:12px 14px;pointer-events:none;';
  tip.innerHTML = '';
  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:baseline;justify-content:space-between;margin-bottom:8px;';
  head.innerHTML = '<b style="font-size:14px;color:var(--ink);"></b><span style="font-size:11.5px;color:var(--muted);"></span>';
  head.children[0].textContent = new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  head.children[1].textContent = total + (total === 1 ? ' job' : ' jobs');
  tip.appendChild(head);
  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(' + cols + ',' + colW + 'px);gap:10px ' + gap + 'px;align-items:start;';
  shownTechs.forEach(t=>{
    const list = byTech[t];
    const col = document.createElement('div');
    col.style.cssText = 'min-width:0;';
    const hd = document.createElement('div');
    hd.style.cssText = 'display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding-bottom:3px;border-bottom:2px solid var(--teal-deep);';
    hd.innerHTML = '<b style="font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--teal-deep);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"></b><span style="font-size:11px;color:var(--muted);white-space:nowrap;"></span>';
    hd.children[0].textContent = t; hd.children[1].textContent = list.length + (list.length === 1 ? ' job' : ' jobs');
    col.appendChild(hd);
    const room = perCol;
    list.slice(0, room).forEach(j=>{
      const c = CAL_JOB_COLOURS[j.k];
      const r = document.createElement('div');
      r.style.cssText = 'display:flex;align-items:center;gap:6px;padding:3px 0;border-top:1px solid #EEF3F2;font-size:12.5px;';
      r.innerHTML = '<b style="flex:0 0 auto;font-family:\'JetBrains Mono\',monospace;font-size:9.5px;font-weight:700;padding:2px 5px;border-radius:4px;color:' + c[1] + ';background:' + c[0] + ';"></b>'
        + '<span style="flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;"><b style="font-weight:600;color:var(--ink);"></b><span style="font-size:11px;color:var(--muted);margin-left:6px;"></span></span>';
      r.children[0].textContent = j.k;
      r.querySelector('span b').textContent = j.who;
      const s = r.querySelector('span span'); if(j.what) s.textContent = j.what; else s.remove();
      col.appendChild(r);
    });
    if(list.length > room){
      const more = document.createElement('div');
      more.style.cssText = 'font-size:12px;color:var(--muted);font-weight:600;padding:3px 0 0 2px;';
      more.textContent = '+ ' + (list.length - room) + ' more';
      col.appendChild(more);
    }
    grid.appendChild(col);
  });
  tip.appendChild(grid);
  if(hiddenTechs.length){
    const hn = hiddenTechs.reduce((n, t) => n + byTech[t].length, 0);
    const hm = document.createElement('div');
    hm.style.cssText = 'font-size:12px;color:var(--muted);font-weight:600;padding:8px 0 0 2px;';
    hm.textContent = '+ ' + hiddenTechs.length + (hiddenTechs.length === 1 ? ' more technician' : ' more technicians') + ' (' + hn + (hn === 1 ? ' job)' : ' jobs)');
    tip.appendChild(hm);
  }
  // Under the day, or above it when there's no room; kept on screen
  const r = anchor.getBoundingClientRect();
  const h = tip.offsetHeight;
  const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
  let top = r.bottom + 8;
  if(top + h > window.innerHeight - 8) top = r.top - h - 8;
  top = Math.max(8, Math.min(top, window.innerHeight - 8 - h));   // always fully on screen
  tip.style.left = left + 'px'; tip.style.top = top + 'px';
}

function pdScheduleCustomers(cids, onlyBody){   // onlyBody: just that body of water (Dec 10)
  cids = (cids || []).filter(id => customers.some(c => c && c.id === id));
  if(!cids.length) return;
  const many = cids.length > 1;
  const one = many ? null : customers.find(c => c.id === cids[0]);
  let month = pdToday().slice(0, 7);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:460px;width:100%;">'
    + '<h3 style="font-size:15px;margin:0 0 2px;"></h3>'
    + '<div style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></div>'
    + '<div data-cal></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-cancel style="flex:1;">Cancel</button></div></div>';
  document.body.appendChild(overlay);
  overlay.querySelector('h3').textContent = many ? 'Schedule ' + cids.length + ' drains' : 'Schedule a drain';
  const sub = overlay.querySelector('[data-sub]');
  if(many){
    // Who's going on, as small name tags
    const names = cids.map(id => displayName((customers.find(c => c.id === id) || {}).name || '')).sort((a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'}));
    names.slice(0, 12).forEach(n=>{
      const t = document.createElement('span');
      t.style.cssText = 'display:inline-block;background:#F2F6F5;border:1px solid var(--line);border-radius:7px;padding:2px 8px;font-size:12px;font-weight:600;margin:4px 6px 0 0;color:var(--ink);';
      t.textContent = n; sub.appendChild(t);
    });
    if(names.length > 12){ const t = document.createElement('span'); t.style.cssText = 'font-size:12px;font-weight:600;margin-right:6px;'; t.textContent = '+ ' + (names.length - 12) + ' more'; sub.appendChild(t); }
    const w = document.createElement('span'); w.textContent = 'click a day to put them on it'; sub.appendChild(w);
  } else sub.textContent = displayName(one.name) + (onlyBody ? ' (' + pdBodyLabel(one, onlyBody) + ')' : '') + ' · click a day to put them on it';
  const close = ()=>{ pdDayTip(null); overlay.remove(); };
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  const host = overlay.querySelector('[data-cal]');
  const draw = ()=>{
    pdDayTip(null);
    const cal = pdCal();
    const [yy, mm] = month.split('-').map(Number);
    host.innerHTML = '';
    const nav = document.createElement('div');
    nav.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;margin-bottom:10px;';
    const arrow = (text, delta, title)=>{
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-ghost';
      // Small square arrows (Nov 1): they'd stretched to 134px each
      b.style.cssText = 'flex:0 0 34px;width:34px;min-width:0;max-width:34px;height:34px;padding:0;display:inline-flex;align-items:center;justify-content:center;font-size:18px;line-height:1;';
      b.textContent = text; b.title = title;
      b.addEventListener('click', e=>{ e.stopPropagation(); const d = new Date(yy, mm - 1 + delta, 1); month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); draw(); });
      return b;
    };
    const label = document.createElement('b');
    label.style.cssText = 'font-size:14px;min-width:140px;text-align:center;';
    label.textContent = new Date(yy, mm - 1, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
    nav.appendChild(arrow('‹', -1, 'Previous month')); nav.appendChild(label); nav.appendChild(arrow('›', 1, 'Next month'));
    host.appendChild(nav);
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;grid-template-rows:auto;grid-auto-rows:minmax(58px,auto);';
    ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(d => grid.insertAdjacentHTML('beforeend', '<div style="font-size:11px;font-weight:700;color:var(--muted);text-align:center;padding:4px 0;">' + d + '</div>'));
    const first = new Date(yy, mm - 1, 1).getDay(), daysIn = new Date(yy, mm, 0).getDate();
    for(let i = 0; i < first; i++) grid.appendChild(document.createElement('div'));
    const today = pdToday();
    for(let d = 1; d <= daysIn; d++){
      const iso = month + '-' + String(d).padStart(2, '0');
      const onDay = cal.filter(e => e && e.date === iso);
      const already = cids.filter(id => onDay.some(e => e.customerId === id));
      const allOn = already.length === cids.length;
      const past = iso < today;
      const jobs = pdDayJobs(iso);
      const any = PD_DAY_KINDS.some(([k]) => jobs[k].length);
      const cell = document.createElement('div');
      cell.className = past ? '' : 'press-row';
      cell.style.cssText = 'border:1px solid var(--line);border-radius:8px;padding:4px 5px;background:#fff;min-width:0;display:flex;flex-direction:column;gap:4px;'
        + (past ? 'opacity:.45;cursor:default;' : 'cursor:pointer;')
        + (allOn ? 'background:#FBF1DD;border-color:#8A5E0B;box-shadow:inset 0 0 0 1.5px #8A5E0B;' : '');
      const num = document.createElement('div');
      num.style.cssText = 'font-size:11.5px;font-weight:700;' + (iso === today ? 'color:#fff;background:var(--teal-deep);border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;' : 'color:var(--ink);');
      num.textContent = d;
      cell.appendChild(num);
      // What's already on the day, in the calendar's colours, with counts
      if(any){
        const tags = document.createElement('div');
        tags.style.cssText = 'display:flex;flex-wrap:wrap;gap:2px;';
        PD_DAY_KINDS.forEach(([k])=>{
          const n = jobs[k].length; if(!n) return;
          const col = CAL_JOB_COLOURS[k];
          const t = document.createElement('b');
          t.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;letter-spacing:.03em;padding:2px 4px;border-radius:4px;line-height:1.1;color:" + col[1] + ';background:' + col[0] + ';box-shadow:inset 0 0 0 1px ' + col[1] + '55;';
          t.textContent = k + (n > 1 ? ' ' + n : '');
          tags.appendChild(t);
        });
        cell.appendChild(tags);
      }
      const who = many ? cids.length + ' customers' : displayName(one.name);
      cell.title = '';
      if(past) cell.title = 'In the past';
      // Hover: the day's jobs in a card; the day outlined in teal
      if(any){
        cell.addEventListener('mouseenter', ()=>{ if(!allOn){ cell.style.boxShadow = '0 0 0 2px var(--teal-mid, #1F8A8C)'; } pdDayTip(cell, iso, jobs); });
        cell.addEventListener('mouseleave', ()=>{ if(!allOn) cell.style.boxShadow = ''; pdDayTip(null); });
      } else if(!past) cell.title = 'Put ' + who + ' on ' + pdDate(iso);
      if(!past) cell.addEventListener('click', e=>{
        e.stopPropagation();
        if(allOn){ showToast((many ? 'They are' : displayName(one.name) + ' is') + ' already on ' + pdDate(iso)); return; }
        const list = pdCal();
        const added = [];
        cids.forEach(cid=>{
          if(list.some(x => x.date === iso && x.customerId === cid)) return;
          const kinds = (onlyBody && pdKindsFor(customers.find(x => x.id === cid)).indexOf(onlyBody) !== -1) ? [onlyBody] : pdKindsFor(customers.find(x => x.id === cid));
          const ent = {id: 'dc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), date: iso, customerId: cid, bodyKind: kinds[0], bodyKinds: kinds.slice()};   // every body of water (Oct 18)
          list.push(ent); added.push(ent);
        });
        pdCalSave(list);
        close();
        pdAfterScheduled(added);   // overnight drains: the clean & refill day (Nov 1)
        if(many){ drainPicked.clear(); try{ renderPoolDrains(); }catch(err){} }
        const nice = new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
        showToast((many ? (cids.length - already.length) + ' customers' : displayName(one.name)) + ' scheduled for ' + nice);
      });
      grid.appendChild(cell);
    }
    host.appendChild(grid);
  };
  draw();
}

// Add customers to a day on the drain calendar (Oct 11): sorted into the same
// lists as the Drains page, each with when it's due. Overdue and due soon
// start open; a search looks through every list.
function pdOpenDayPicker(iso, currentIds, onSave){
  const picked = new Set(currentIds || []);
  const active = customers.filter(c => c && c.active !== false && !c.deleted && !c.oneTime);
  if(!active.length){ showToast('No customers yet'); return; }
  const byBucket = {overdue: [], soon: [], never: [], later: [], self: []};
  active.forEach(c => { try{ byBucket[pdBucket(c)].push(c); }catch(e){ byBucket.never.push(c); } });
  const byDue = (a, b) => pdDue(a).localeCompare(pdDue(b));
  const byName = (a, b) => sortKeyName(a.name).localeCompare(sortKeyName(b.name));
  // A–Z, as on the Drains page (Oct 13)
  Object.keys(byBucket).forEach(k => byBucket[k].sort(byName));
  const open = new Set();   // every list starts closed (Oct 11)

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:520px;max-height:84vh;display:flex;flex-direction:column;">
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 4px;">
        <h3 style="font-size:15px;margin:0;"></h3>
        <span class="pdp-count" style="flex:0 0 auto;font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:600;color:var(--ink);white-space:nowrap;"></span>
      </div>
      <p class="pdp-hint" style="font-size:11.5px;color:var(--muted);margin:0 0 12px;"></p>
      <input class="pdp-search" placeholder="Search by name, address, phone, or email" autocomplete="off" style="margin-bottom:10px;">
      <div class="pdp-list" style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:2px 8px;margin-bottom:14px;"></div>
      <div class="field" id="pdpRpHost" style="display:none;margin:-4px 0 14px;"></div>
      <div class="pdp-opts" style="display:none;margin:0 0 12px;gap:18px;flex-wrap:wrap;">
        <label class="pick-row" style="display:inline-flex;padding:0;border:none;font-weight:600;font-size:13px;"><input type="checkbox" data-pdphoto checked style="width:auto;margin:0;"> Photo required</label>
        <label class="pick-row" style="display:inline-flex;padding:0;border:none;font-weight:600;font-size:13px;"><input type="checkbox" data-pdemail checked style="width:auto;margin:0;"> Email customer</label>
      </div>
      <div class="pdp-ov" style="display:none;margin:0 0 14px;">
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
          <label class="pick-row" style="display:inline-flex;padding:0;border:none;font-weight:600;font-size:13px;"><input type="checkbox" data-pdov style="width:auto;margin:0;"> Overnight drain</label>
          <label data-pdcleanwrap style="display:inline-flex;align-items:center;gap:8px;margin:0 0 0 auto;font-size:13px;font-weight:600;text-transform:none;letter-spacing:0;color:var(--ink);">Cleaning <select data-pdclean style="width:auto;padding:6px 30px 6px 10px;font-size:13px;margin:0;"></select></label>
        </div>
        <div data-pdovnote style="font-size:11.5px;color:var(--muted);margin:4px 0 0 24px;"></div>
      </div>
      <div class="btn-row">
        <button class="btn btn-primary pdp-done" style="flex:1;">Done</button>
        <button class="btn btn-ghost pdp-cancel" style="width:auto;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector('h3').textContent = 'Add customers to ' + pdDate(iso, true);
  overlay.querySelector('.pdp-hint').textContent = 'Tick everyone to drain on ' + pdDate(iso, true) + '.';
  const listEl = overlay.querySelector('.pdp-list');
  const search = overlay.querySelector('.pdp-search');
  const countEl = overlay.querySelector('.pdp-count');
  // Where in the route (Nov 2): for one customer newly ticked; with more than
  // one, each goes under its own customer
  const newOnes = ()=> Array.from(picked).filter(id => (currentIds || []).indexOf(id) === -1);
  const rp = makeRoutePlace({host: 'pdpRpHost', active: ()=> true, date: ()=> iso,
    techIds: ()=> Array.from(new Set(newOnes().map(id => String((customers.find(x => x && x.id === id) || {}).technicianId || '')).filter(Boolean))),
    customerIds: newOnes,
    label: ()=> 'Drain' + (newOnes().length === 1 ? ' \u00b7 ' + displayName((customers.find(x => x && x.id === newOnes()[0]) || {}).name || '') : ''),
    stopsFor: (t, d)=> twRouteFor(t, d).list, techName: id => twTechName(id), nameOf: c => displayName(c.name || '')});
  // Overnight drain (Nov 9): for the drains being put on this day. Starts as the
  // customer's own setting (next day unless they've set another), and once
  // changed here stays as chosen for everyone newly ticked.
  const ovWrap = overlay.querySelector('.pdp-ov');
  const ovBox = ovWrap.querySelector('[data-pdov]');
  const ovClean = ovWrap.querySelector('[data-pdclean]');
  const ovCleanWrap = ovWrap.querySelector('[data-pdcleanwrap]');
  const ovNote = ovWrap.querySelector('[data-pdovnote]');
  let ovTouched = false;
  // Photo required and Email customer (Nov 9), for the drains being put on this day
  const optsWrap = overlay.querySelector('.pdp-opts');
  const optPhoto = optsWrap.querySelector('[data-pdphoto]'), optEmail = optsWrap.querySelector('[data-pdemail]');
  const ovShow = ()=>{
    ovCleanWrap.style.display = ovBox.checked ? '' : 'none';
    ovNote.textContent = ovBox.checked
      ? pdOvernightNote(Number(ovClean.value) || 1)
      : 'Drained and finished the same day. No Clean & refill is added.';
  };
  const ovSync = ()=>{
    const ids = newOnes();
    ovWrap.style.display = ids.length ? '' : 'none';
    optsWrap.style.display = ids.length ? 'flex' : 'none';
    if(!ids.length || ovTouched) return;
    const cs = ids.map(id => customers.find(x => x && x.id === id)).filter(Boolean);
    ovBox.checked = cs.length > 0 && cs.every(c => pdIsOvernight(c));
    const first = cs.find(c => pdIsOvernight(c)) || cs[0];
    pdFillCleanMenu(ovClean, first ? pdCleanDays(first) : 1, false);
    ovShow();
  };
  ovBox.addEventListener('change', ()=>{ ovTouched = true; ovShow(); });
  ovClean.addEventListener('change', async ()=>{
    ovTouched = true;
    if(ovClean.value === 'custom'){
      const k = await pdAskCleanDays(Number(ovClean.dataset.days) || 5);
      pdFillCleanMenu(ovClean, k || Number(ovClean.dataset.days) || 1, false);
      if(k) ovClean.dataset.days = String(k);
    } else ovClean.dataset.days = ovClean.value;
    ovShow();
  });
  pdFillCleanMenu(ovClean, 1, false);
  const drawCount = ()=>{ const n = picked.size; countEl.textContent = n + (n === 1 ? ' customer' : ' customers'); ovSync(); };
  const hay = c => [c.name, c.address, c.phone, c.email].filter(Boolean).join(' ').toLowerCase();
  const bodyName = (c, key) => ((pdBodies(c).find(b => b.key === key) || {}).label) || 'Pool';
  const monthYear = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', year: 'numeric'});

  function draw(){
    const t = search.value.trim().toLowerCase();
    const keepScroll = listEl.scrollTop;
    listEl.innerHTML = '';
    let any = 0;
    DRAIN_BUCKETS.forEach(b=>{
      const list = byBucket[b.key].filter(c => !t || hay(c).includes(t) || displayName(c.name).toLowerCase().includes(t));
      if(t && !list.length) return;
      any += list.length;
      const isOpen = list.length > 0 && (t ? true : open.has(b.key));
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;gap:8px;padding:10px 4px;font-size:13px;font-weight:700;border-bottom:1px solid var(--line);' + (list.length ? 'cursor:pointer;' : '');
      head.innerHTML = '<span style="width:9px;height:9px;border-radius:50%;flex-shrink:0;background:' + b.tone + ';"></span><span></span>'
        + '<span style="font-size:12px;font-weight:600;color:var(--muted);">' + list.length + '</span>'
        + '<span style="margin-left:auto;color:var(--muted);font-size:13px;' + (list.length ? '' : 'visibility:hidden;') + '">' + (isOpen ? '‹' : '›') + '</span>';
      head.children[1].textContent = b.label;
      if(list.length && !t){
        head.addEventListener('click', ()=>{ if(open.has(b.key)) open.delete(b.key); else open.add(b.key); draw(); });
      }
      listEl.appendChild(head);
      if(!isOpen) return;
      list.forEach(c=>{
        const lbl = document.createElement('label');
        lbl.className = 'press-row';
        lbl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 6px 8px 18px;border-bottom:1px solid var(--line);cursor:pointer;font-size:13px;border-radius:6px;';
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.style.width = 'auto';
        cb.checked = picked.has(c.id);
        cb.addEventListener('change', ()=>{ if(cb.checked) picked.add(c.id); else picked.delete(c.id); drawCount(); rp.refresh(); });
        lbl.appendChild(cb);
        const txt = document.createElement('span');
        txt.style.cssText = 'min-width:0;flex:1;';
        nameWithAddress(txt, c);
        lbl.appendChild(txt);
        const due = document.createElement('span');
        due.style.cssText = 'margin-left:auto;text-align:right;font-size:11.5px;white-space:nowrap;flex-shrink:0;color:' + b.tone + ';';
        if(b.key === 'self'){
          due.textContent = 'Drained by customer';
        } else if(b.key === 'never'){
          due.textContent = 'No drain on record';
        } else {
          const body = pdSoonestBody(c), d = pdDue(c, body);
          due.innerHTML = '<b style="display:block;font-size:12px;"></b><span></span>';
          due.children[0].textContent = 'Due ' + monthYear(d);
          due.children[1].textContent = pdSpan(d) + ' · ' + bodyName(c, body);
        }
        lbl.appendChild(due);
        listEl.appendChild(lbl);
      });
    });
    if(t && !any) listEl.innerHTML = '<div style="padding:12px 4px;font-size:12.5px;color:var(--muted);">No customers match that search.</div>';
    const addR = jobNameOnlyRow(search.value, (name, keep)=>{
      const c = addNameOnlyCustomer(name, keep);
      active.push(c); byBucket.never.push(c); byBucket.never.sort(byName);
      picked.add(c.id); search.value = ''; draw(); drawCount(); rp.refresh();
    }, 'padding:10px 6px;cursor:pointer;border-bottom:1px solid var(--line);font-size:13px;');
    if(addR) listEl.insertBefore(addR, listEl.firstChild);
    listEl.scrollTop = keepScroll;
  }
  search.addEventListener('input', draw);
  // Clicking back into the search empties it (the rule for every search box)
  const emptyForFresh = ()=>{ if(document.activeElement === search || !search.value) return; search.value = ''; draw(); };
  search.addEventListener('mousedown', emptyForFresh);
  search.addEventListener('touchstart', emptyForFresh, {passive: true});
  setTimeout(()=>{ try{ search.focus(); }catch(e){} }, 60);
  draw(); drawCount();
  overlay.querySelector('.pdp-done').addEventListener('click', ()=>{
    const place = rp.value();
    // Only what was chosen here goes to the drains; untouched, each customer's own setting stands
    const ov = (ovTouched && newOnes().length) ? {overnight: !!ovBox.checked, cleanDays: Number(ovClean.value) || 1} : null;
    const opts = newOnes().length ? {photo: !!optPhoto.checked, email: !!optEmail.checked} : null;
    overlay.remove(); onSave(Array.from(picked), place, ov, opts);
  });
  overlay.querySelector('.pdp-cancel').addEventListener('click', ()=> overlay.remove());
}

// The clock on a name that's in the app but not done yet, as on the filter
// clean groups (Oct 13)
// Text cut off in its box slides across to show the rest, pauses and starts
// over, as in the app (Oct 13)
function webMarqueeIfCut(el){
  if(!el) return;
  let inner = el.querySelector(':scope > .marquee-inner');
  if(!inner){
    inner = document.createElement('span');
    inner.className = 'marquee-inner';
    while(el.firstChild) inner.appendChild(el.firstChild);
    el.appendChild(inner);
  }
  requestAnimationFrame(()=>{
    const over = inner.scrollWidth - el.clientWidth + 24;
    if(el.clientWidth && inner.scrollWidth > el.clientWidth + 1 && over > 0){
      el.style.setProperty('--marquee-shift', (-over) + 'px');
      el.style.setProperty('--marquee-time', Math.max(4, over / 40 / 0.64).toFixed(1) + 's');
      el.classList.add('marquee-on');
    } else el.classList.remove('marquee-on');
  });
}

function calClockSvg(size){
  size = size || 11;
  return '<svg viewBox="0 0 24 24" width="' + size + '" height="' + size + '" aria-hidden="true" style="flex-shrink:0;"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
}

// Clean & refill: the second day of an overnight drain, bright sky blue (Nov 1)
function calIsRefill(t){ return weirIsRefill(t); }

function calStateDot(state){
  const dot = document.createElement('i');
  dot.style.cssText = 'flex-shrink:0;width:7px;height:7px;border-radius:50%;margin-left:auto;background:' + (CAL_STATE_COLOURS[state || ''] || CAL_STATE_COLOURS['']) + ';'
    + (CB_ON ? 'box-shadow:0 0 0 1.5px #fff;' : '');
  return dot;
}

function calNameChip(text, state, title, ty){
  const chip = document.createElement('div');
  // Always in its job's color with a dot at the right for where it's up to
  // (Nov 1). A work order with a filter clean or drain in it is tagged "WO FC"
  // or "WO PD": it's coloured as a work order. (That combined tag used to miss
  // the colours and fall back to a solid green chip with a tick; that's gone.)
  const key = String(ty || 'WO').split(/\s+/)[0];
  const job = CAL_JOB_COLOURS[key] || CAL_JOB_COLOURS.WO;
  chip.style.cssText = 'margin-top:3px;font-size:10.5px;font-weight:600;padding:2px 5px;border-radius:5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:4px;'
    + 'color:' + job[1] + ';background:' + job[0] + ';box-shadow:inset 0 0 0 1px ' + job[1] + '55;';
  if(ty){
    const tg = document.createElement('span');
    tg.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;letter-spacing:.04em;flex-shrink:0;";
    tg.textContent = ty;
    chip.appendChild(tg);
  }
  // The name alone slides across when it's too long; the tag stays put (Oct 19)
  const t = document.createElement('span');
  t.className = 'cal-chip-name';
  t.style.cssText = 'overflow:hidden;white-space:nowrap;min-width:0;flex:1 1 auto;';
  t.textContent = text;
  chip.appendChild(t);
  chip.appendChild(calStateDot(state));
  if(title) chip.title = title;
  return chip;
}

// Whose calendar to show: All technicians, then everyone A–Z (Oct 13)
// The calendars' top lines in the same sizes as the Groups and Records tabs
// (Oct 13): the same heading, full-size buttons and the same technician menu
function calHeadToPageStyle(head){
  head.style.marginBottom = '14px';
  const h2 = head.querySelector('h2'); if(h2) h2.style.cssText = 'margin:0;';
  // The month keeps its own bigger size (Oct 25)
  head.querySelectorAll('b').forEach(x => { if(!x.dataset.calMonth) x.style.fontSize = '15px'; });
  head.querySelectorAll('button').forEach(b=>{
    const t = (b.textContent || '').trim();
    const icon = t === '\u2039' || t === '\u203a' || !t;
    if(icon){ b.style.width = '40px'; b.style.height = '40px'; b.style.padding = '0'; b.style.fontSize = '16px'; }
    else { b.style.padding = '11px 16px'; b.style.fontSize = '14px'; }
  });
  head.querySelectorAll('select').forEach(sel=>{ sel.style.padding = ''; sel.style.fontSize = ''; sel.style.fontWeight = ''; sel.style.minWidth = '160px'; });
  head.querySelectorAll('span').forEach(sp=>{ if(/Tap the days/.test(sp.textContent || '')) sp.style.fontSize = '13px'; });
  // The month, its arrows and the calendar icon in the middle; the technician
  // menu (and Replacements) at the far right (Oct 13)
  const h2b = head.querySelector('h2'), nav = h2b && h2b.nextElementSibling;
  if(nav && nav.tagName === 'DIV'){
    const tools = document.createElement('div');
    tools.style.cssText = 'display:flex;align-items:center;gap:8px;justify-self:end;';
    Array.from(nav.children).forEach(el=>{ if(el.tagName === 'SELECT' || /^Replacements/.test((el.textContent || '').trim())) tools.appendChild(el); });
    tools.querySelectorAll('select').forEach(sel => { sel.style.marginLeft = '0'; });
    nav.style.marginLeft = '0';
    nav.style.justifySelf = 'center';
    nav.after(tools);
    head.style.display = 'grid';
    head.style.gridTemplateColumns = '1fr auto 1fr';
    head.style.columnGap = '12px';
    const row2 = tools.nextElementSibling;
    if(row2) row2.style.gridColumn = '1 / -1';
  }
}

// A day window's status badge (Oct 13), in the style of the customer's Quotes &
// orders badges: done green, in the app gold, not sent yet blue, as on the
// calendar. With onPick it's a menu: pick another status for just that one.
function calStatusBadge(state, onPick){
  const LOOK = {'': ['NOT IN APP', '#8A9795'], app: ['IN THE APP', '#C68A17'], done: ['COMPLETE', '#2E8B57']};
  if(CB_ON){ LOOK.app[1] = CB_STATE.app; LOOK.done[1] = CB_STATE.done; }   // COMPLETE, was DONE (Nov 1); the Jobs badges: Expired, Pending, Approved (Oct 18)
  const look = LOOK[state || ''] || LOOK[''];
  const css = 'display:inline-flex;align-items:center;justify-content:center;width:92px;padding:4px 0;border-radius:7px;border:0;margin:0;'
    + 'font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#fff;white-space:nowrap;background:' + look[1] + ';';
  if(!onPick){
    const b = document.createElement('span');
    b.style.cssText = css;
    b.textContent = look[0];
    return b;
  }
  const sel = document.createElement('select');
  sel.className = 'cal-status-pick';
  sel.style.cssText = css + 'text-align:center;text-align-last:center;cursor:pointer;-webkit-appearance:none;-moz-appearance:none;appearance:none;font-family:inherit;';
  sel.title = 'Change the status';
  [['', 'NOT IN APP'], ['app', 'IN THE APP'], ['done', 'COMPLETE']].forEach(([v, t])=>{
    const o = document.createElement('option'); o.value = v; o.textContent = t;
    o.style.cssText = 'color:var(--ink);background:#fff;';
    sel.appendChild(o);
  });
  sel.value = state || '';
  sel.addEventListener('change', ()=> onPick(sel.value));
  return sel;
}

function calTechMenu(value, onChange){
  const sel = document.createElement('select');
  sel.style.cssText = 'width:auto;padding:6px 8px;font-size:12.5px;font-weight:600;min-width:150px;';
  sel.title = 'Show one technician';
  sel.innerHTML = '<option value="">All technicians</option>';
  technicians.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
    .forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name || 'Technician'; sel.appendChild(o); });
  sel.value = value || '';
  sel.addEventListener('change', ()=> onChange(sel.value));
  return sel;
}
