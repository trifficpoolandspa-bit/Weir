// app-03-functions-rescheduling.js
// Part 3 of 8 of the phone app's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

// Permanent changes move customer.day. One-offs are stored here as
// {customerId, fromDate, toDate} and applied when building a day's route.
// Changing someone's regular day makes every one-off move of theirs pointless:
// a move onto the new day would land them there twice, once for the move and
// once because it is now their day.
function clearMovesFor(customerId){
  const list = (lsGet('rescheduledVisits') || []).filter(r => r && r.customerId !== customerId);
  lsSet('rescheduledVisits', list);
}

function loadReschedules(){
  return lsGet('rescheduledVisits') || [];
}

// Who does a customer moved onto a date: the technician the move names, or
// their own when it names nobody (a move of date only)
function movedOntoDate(reschedules, iso){
  const who = new Map();
  (reschedules || []).forEach(r=>{
    if(r && r.toDate === iso) who.set(r.customerId, r.technicianId || null);
  });
  return who;
}

// Put back on Today by Reservice, not just moved (Nov 17): its row says so
function reservicedOn(customer, iso){
  return loadReschedules().some(r => r && r.customerId === customer.id && r.toDate === iso && r.reservice);
}

// A job sent out again by Reservice carries reservice:true; found from its key
function jobIsReservice(job){
  try{
    const k = String((job && job.key) || ''); const i = k.indexOf(':'); if(i < 0) return false;
    const kind = k.slice(0, i), id = k.slice(i + 1).split(':')[0];
    const src = {'work order': 'scheduledWorkOrders', 'filter clean': 'scheduledFilterCleans', 'pool drain': 'scheduledPoolDrains', 'task': 'tasks'}[kind];
    return !!src && (lsGet(src) || []).some(x => x && String(x.id) === id && x.reservice);
  }catch(e){ return false; }
}

function reserviceTagEl(){
  const t = document.createElement('span');
  t.style.cssText = 'background:#B8492E;color:#fff;font-size:9px;font-weight:700;padding:2px 6px;border-radius:5px;vertical-align:middle;margin-left:6px;';
  t.textContent = 'RESERVICE';
  return t;
}

// Moved to another technician just for that date (not only to another day)
function movedJustTodayTo(customer, iso){
  // Moved onto this date just once: from another day, or to another technician
  return loadReschedules().some(r => r && r.customerId === customer.id && r.toDate === iso
    && (r.reservice || r.fromDate !== iso || (r.technicianId && String(r.technicianId) !== String(customer.technicianId || ''))));
}

// Saves a "just this once" move of a customer off one date and onto another
// (and, if given, to another technician). If they're only on that date
// because of an earlier move, the new move starts from their usual day and
// replaces the earlier one; otherwise a copy came back on the usual day.
// Moving them back to their usual day with their own technician just
// removes the move. Returns true when that happened.
function saveMoveJustOnce(customerId, fromISO, toISO, techId){
  const all = loadReschedules();
  const prior = all.find(r => r && r.customerId === customerId && r.toDate === fromISO && r.fromDate);
  const origin = prior ? prior.fromDate : fromISO;
  const list = all.filter(r => !(r && r.customerId === customerId
    && (r.fromDate === fromISO || r.toDate === fromISO || r.fromDate === origin)));
  const home = toISO === origin && !techId;
  if(!home){
    const move = {id: 'resched_' + Date.now() + '_' + String(customerId).slice(-6), customerId: customerId, fromDate: origin, toDate: toISO,
      createdAt: new Date().toISOString()};
    if(techId) move.technicianId = techId;
    list.push(move);
  }
  lsSet('rescheduledVisits', list);
  return home;
}

function movedHereFor(who, customer, techId){
  if(!who.has(customer.id)) return false;
  return String(who.get(customer.id) || customer.technicianId || '') === String(techId || '');
}

function isoForDay(dayName){
  const d = dateForWeekday(dayName);
  if(!d) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10);
}

function openRescheduleModal(customer){
  // An admin gets the Technicians tab's Move window: another date, another
  // technician, or both
  if(isAdminUser()){
    openTechRescheduleModal(customer, {fromISO: isoForDay(selectedHomeDay), after: renderHomeList,
      title: 'Reschedule'});
    return;
  }
  // Always the customer as they are in the list right now. A sync replaces the
  // whole list with fresh objects, so the one captured when this opened can be
  // an orphan: changing its day changed nothing that gets saved, and the old
  // day kept showing them.
  const liveCustomer = () => customers.find(c => c && c.id === customer.id) || customer;
  const fromISO = isoForDay(selectedHomeDay);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:420px;">
      <h3 style="font-size:15px;margin:0 0 4px;">Reschedule ${customer.name}</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">Currently on ${customer.day || 'no day'}. Pick the new date, then choose whether this is a one-off or their new regular day.</p>
      <div class="field"><label>New date</label><input type="date" id="rsDate"></div>
      <div class="btn-row" style="flex-direction:column;gap:8px;">
        <button class="btn btn-primary" id="rsOnce" style="width:100%;">Just this once</button>
        <button class="btn btn-ghost" id="rsAlways" style="width:100%;">Change their regular day</button>
        <button class="btn btn-ghost" id="rsCancel" style="width:100%;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const dateEl = overlay.querySelector('#rsDate');
  // Starts empty, waiting for a date to be picked
  dateEl.value = '';
  // The calendar is the first thing up, still inside the press on Reschedule
  // (a browser only opens it for a press). Where it can't, the box is ready.
  try{
    if(typeof dateEl.showPicker === 'function') dateEl.showPicker();
    else dateEl.focus();
  }catch(e){ try{ dateEl.focus(); }catch(e2){} }
  const cleanup = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#rsCancel').addEventListener('click', cleanup);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) cleanup(); });

  overlay.querySelector('#rsOnce').addEventListener('click', ()=>{
    const toISO = dateEl.value;
    if(!toISO){ showToast('Pick a date first'); return; }
    // Replaces any earlier move, starting from their usual day (see saveMoveJustOnce)
    const home = saveMoveJustOnce(customer.id, fromISO, toISO, null);
    cleanup();
    renderHomeList();
    if(home){ showToast(customer.name + ' back on their usual day'); return; }
    const d = new Date(toISO + 'T12:00:00');
    showToast(customer.name + ' moved to ' + d.toLocaleDateString(undefined,{weekday:'long', month:'short', day:'numeric'}));
  });

  overlay.querySelector('#rsAlways').addEventListener('click', async ()=>{
    const toISO = dateEl.value;
    if(!toISO){ showToast('Pick a date first'); return; }
    const newDay = DAYS_OF_WEEK[new Date(toISO + 'T12:00:00').getDay()];
    const ok = await confirmDialog('Move ' + customer.name + ' to ' + newDay +
      ' every week from now on?', 'Change day');
    if(!ok) return;
    const target = liveCustomer();
    target.day = newDay;
    clearMovesFor(target.id);
    await saveCustomers();
    cleanup();
    renderHomeList();
    showToast(customer.name + ' now serviced on ' + newDay + 's');
  });
}

// Order can be set for one date only, or for that weekday from now on.
// Adding a technician id keeps each tech's route separate when an admin edits one.
function orderKey(day, dateISO){
  const tech = (typeof adminViewTechId !== 'undefined' && adminViewTechId) ? '|' + adminViewTechId : '';
  return (dateISO ? 'date:' + dateISO : 'day:' + day) + tech;
}

function orderCustomersForDay(...args){
  return isAdminUser() ? adminVersion_orderCustomersForDay.apply(this, args) : techVersion_orderCustomersForDay.apply(this, args);
}

function adminVersion_orderCustomersForDay(day, list){
  const ids = list.map(c => c.id);
  const order = adminRouteOrderIds(day, isoForDay(day), ids, adminViewTechId);
  return order.map(id => list.find(c => c.id === id)).filter(Boolean);
}

// The admin app's order for one technician's day (Oct 22): Today and the
// Technicians tab both use this, so the two lists always match.
// A "Just today" order for this exact date wins for that date only.
// Otherwise the admin app follows the company's route order, the same one
// the website's route scheduling shows, so a change made on either side
// shows on the other after a sync.
function adminRouteOrderIds(day, iso, ids, techId){
  const key = 'date:' + iso + (techId ? '|' + techId : '');
  let order = (fieldRouteOrder[key] || []).filter(id => ids.includes(id));
  // The office's Just today for the technician being looked at
  if(order.length === 0 && techId){
    const once = ((lsGet('routeOrdersOnce') || {})[iso] || {})[techId];
    order = (Array.isArray(once) ? once : []).filter(id => ids.includes(id));
  }
  if(order.length === 0){
    order = websiteOrderForDay(day).filter(id => ids.includes(id));
  }
  timeOffTail(iso, ids, order);
  ids.forEach(id => { if(!order.includes(id)) order.push(id); });
  return order;
}

function techVersion_orderCustomersForDay(day, list){
  const ids = list.map(c => c.id);
  const iso = isoForDay(day);

  // One-off order for this exact date wins, then the office's Just today for
  // this technician, then the weekly order, then the website
  let order = (fieldRouteOrder[orderKey(day, iso)] || []).filter(id => ids.includes(id));
  if(order.length === 0 && currentUser){
    const once = ((lsGet('routeOrdersOnce') || {})[iso] || {})[String(currentUser.id)];
    order = (Array.isArray(once) ? once : []).filter(id => ids.includes(id));
  }
  if(order.length === 0){
    order = (fieldRouteOrder[orderKey(day)] || []).filter(id => ids.includes(id));
  }
  if(order.length === 0){
    order = (fieldRouteOrder[day] || []).filter(id => ids.includes(id));  // older saves
  }
  if(order.length === 0){
    order = websiteOrderForDay(day).filter(id => ids.includes(id));
  }
  timeOffTail(iso, ids, order);
  ids.forEach(id => { if(!order.includes(id)) order.push(id); });
  return order.map(id => list.find(c => c.id === id)).filter(Boolean);
}

function adminStartOnOwnRoute(){
  if(adminRouteStarted) return;
  const me = (typeof currentUser === 'object' && currentUser) ? currentUser.id : null;
  if(!me) return;
  adminRouteStarted = true;
  adminViewTechId = me;
  const sel = document.getElementById('adminViewTech');
  if(sel) sel.value = me;
}

function showOrderBanner(ids){
  pendingOrderIds = ids;
  const banner = document.getElementById('orderBanner');
  const text = document.getElementById('orderBannerText');
  if(!banner) return;
  const d = dateForWeekday(selectedHomeDay);
  const dayName = d ? d.toLocaleDateString(undefined, {weekday:'long'}) : selectedHomeDay;
  if(text) text.textContent = 'Order changed — keep it for ' + dayName + ' only, or every week?';
  banner.style.display = 'block';
}

function hideOrderBanner(){
  const banner = document.getElementById('orderBanner');
  if(banner) banner.style.display = 'none';
  pendingOrderIds = null;
}

// "Every week" is the company's order for that day, not just this phone's: it's
// written into the same route order the website keeps (by day, then by route),
// which syncs to the website and every phone. The customers on screen swap
// among the places they already held on their route; everyone else keeps
// their exact place. Jobs aren't part of a route, so they're left out.
function saveCompanyRouteOrder(day, ids){
  const ro = lsGet('routeOrders') || {};
  // A day still saved under named routes (or the older single list) is turned
  // into technicians' routes first, so the two never sit side by side
  const techKeys = technicianRouteKeys();
  if(!ro[day] || Array.isArray(ro[day]) || Object.keys(ro[day]).some(k => !techKeys.has(k))){
    const flat = websiteOrderForDay(day);
    const kept = {};
    Object.keys(ro[day] && !Array.isArray(ro[day]) ? ro[day] : {}).forEach(k=>{ if(techKeys.has(k)) kept[k] = ro[day][k]; });
    const old = Array.isArray(ro[day]) ? ro[day]
      : Object.keys(ro[day] || {}).filter(k => !techKeys.has(k)).reduce((a, k) => a.concat(ro[day][k] || []), []);
    old.forEach(id=>{
      const c = customers.find(x => String(x.id) === String(id));
      if(!c) return;
      const key = c.technicianId ? String(c.technicianId) : 'unassigned';
      kept[key] = kept[key] || [];
      if(kept[key].indexOf(c.id) === -1) kept[key].push(c.id);
    });
    ro[day] = kept;
  }
  const byRoute = {};
  ids.forEach(id=>{
    if(String(id).indexOf('job:') === 0) return;
    const c = customers.find(x => String(x.id) === String(id));
    if(!c) return;
    const key = c.technicianId ? String(c.technicianId) : 'unassigned';   // a route is a technician's customers
    (byRoute[key] = byRoute[key] || []).push(c.id);
  });
  // A customer is on one route only: their technician's. Any older copy of
  // them under another route that day goes, or it would be read first and
  // put them back where they were
  const movedIds = new Set([].concat(...Object.values(byRoute)).map(String));
  Object.keys(ro[day]).forEach(key=>{
    if(byRoute[key] || !Array.isArray(ro[day][key])) return;
    ro[day][key] = ro[day][key].filter(id => !movedIds.has(String(id)));
  });
  Object.keys(byRoute).forEach(key=>{
    const moved = byRoute[key];
    const before = Array.isArray(ro[day][key]) ? ro[day][key] : [];
    // Only these customers swap places; everyone else on the route keeps theirs
    ro[day][key] = mergeVisibleOrder(before, moved);
  });
  lsSet('routeOrders', ro);
  // Sent to the office now, or with the next sync if there's no signal
  lsSet('routeOrdersToSend', Date.now());
  pushCompanyRouteOrder();
}

// Sends the company's route order up. Only an owner or admin may change it
// (snippet 07); it's the same record the website edits on its Routes page.
async function pushCompanyRouteOrder(){
  const at = lsGet('routeOrdersToSend');
  if(!at) return true;
  try{
    const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
      method: 'POST',
      body: JSON.stringify({p_kind: 'setup', p_id: 'routeOrders',
        p_changes: {value: {t: new Date(at).toISOString(), v: lsGet('routeOrders') || {}}}, p_base: null})
    });
    if(res && res.ok && res.body && res.body.result){
      // Unless it was changed again while this was on its way
      if(lsGet('routeOrdersToSend') === at) lsSet('routeOrdersToSend', null);
      return true;
    }
  }catch(e){ weirProblem('pushCompanyRouteOrder', e); }
  return false;
}

// The office changed this person's weekly order for a day (from the website,
// or an admin's Technicians tab): that newer order takes over from the
// every-week order kept on this phone for that day. A Just today order stays.
// Nothing is dropped the first time the office's orders arrive on a phone.
function officeRouteOrderArrived(before, after){
  let me = null;
  try{ me = currentUser && currentUser.id; }catch(e){}
  if(!me || !before || typeof before !== 'object' || !after || typeof after !== 'object') return;
  const mine = (ro, day) => {
    const d = ro[day];
    return (d && typeof d === 'object' && !Array.isArray(d) && Array.isArray(d[String(me)])) ? d[String(me)] : null;
  };
  let changed = false;
  ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].forEach(day=>{
    const now = mine(after, day);
    if(!now || JSON.stringify(now) === JSON.stringify(mine(before, day))) return;
    ['day:' + day, 'day:' + day + '|' + me, day].forEach(k=>{
      if(fieldRouteOrder[k] !== undefined){ delete fieldRouteOrder[k]; changed = true; }
    });
  });
  if(changed){
    saveFieldRouteOrder();
    try{ if(typeof currentViewName === 'string' && currentViewName === 'home') renderHomeList(); }catch(e){ weirProblem('officeRouteOrderArrived', e); }
  }
}

function showTechOrderBanner(){
  const banner = document.getElementById('orderBanner');
  const text = document.getElementById('orderBannerText');
  if(!banner || !techOrderPending) return;
  const d = techRouteDate();
  const dayName = d ? d.toLocaleDateString(undefined, {weekday:'long'}) : techOrderPending.day;
  if(text) text.textContent = 'Order changed \u2014 keep it for ' + dayName + ' only, or every week?';
  banner.style.display = 'block';
}

function endTechOrder(){
  techOrderPending = null;
  const banner = document.getElementById('orderBanner');
  if(banner) banner.style.display = 'none';
}

async function techRouteOrderEveryWeek(){
  const p = techOrderPending;
  const ok = await confirmDialog('Use this order every ' + p.day + ' from now on?', 'Yes, every week');
  if(!ok) return;
  // The office's weekly order for this technician's day: what the website shows
  // and their phone follows. It goes up now, or with the next sync.
  const store = lsGet('routeOrders') || {};
  ['day:', 'tech:day:'].forEach(k => { delete store[k + p.day + '|' + p.techId]; });
  lsSet('routeOrders', store);
  delete fieldRouteOrder['day:' + p.day + '|' + p.techId];
  // and this phone's own Just today for that date, which Today reads first (Oct 22)
  delete fieldRouteOrder['date:' + p.iso + '|' + p.techId];
  saveFieldRouteOrder();
  // A Just today for that date would still win over it
  const once = lsGet('routeOrdersOnce') || {};
  if(once[p.iso] && once[p.iso][p.techId]){ delete once[p.iso][p.techId]; lsSet('routeOrdersOnce', once); lsSet('routeOrdersOnceToSend', Date.now()); }
  saveCompanyRouteOrder(p.day, p.ids);
  endTechOrder();
  renderTechRoute();
  showToast('Order saved for every ' + p.day);
  pushOnceRouteOrders();
}

async function techRouteOrderToday(){
  const p = techOrderPending;
  const d = techRouteDate();
  const when = d ? d.toLocaleDateString(undefined, {weekday:'long', month:'short', day:'numeric'}) : p.day;
  const ok = await confirmDialog('Keep this order for ' + when + ' only?', 'Yes, just today');
  if(!ok) return;
  const once = lsGet('routeOrdersOnce') || {};
  // Days gone by are dropped as they go
  const today = todayDateStr();
  Object.keys(once).forEach(k => { if(k < today) delete once[k]; });
  once[p.iso] = once[p.iso] || {};
  once[p.iso][p.techId] = p.ids.slice();
  lsSet('routeOrdersOnce', once);
  // This phone's own Just today from Today would win over it (Oct 22)
  if(fieldRouteOrder['date:' + p.iso + '|' + p.techId]){ delete fieldRouteOrder['date:' + p.iso + '|' + p.techId]; saveFieldRouteOrder(); }
  lsSet('routeOrdersOnceToSend', Date.now());
  endTechOrder();
  renderTechRoute();
  showToast('Order kept for ' + when + ' only');
  pushOnceRouteOrders();
}

async function techRouteOrderPutBack(){
  const ok = await confirmDialog('Put the route back the way it was?', 'Remove changes');
  if(!ok) return;
  endTechOrder();
  renderTechRoute();
}

// Sends the office's Just today orders up (owners and admins only, like the
// weekly order)
async function pushOnceRouteOrders(){
  const at = lsGet('routeOrdersOnceToSend');
  if(!at) return true;
  try{
    const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
      method: 'POST',
      body: JSON.stringify({p_kind: 'setup', p_id: 'routeOrdersOnce',
        p_changes: {value: {t: new Date(at).toISOString(), v: lsGet('routeOrdersOnce') || {}}}, p_base: null})
    });
    if(res && res.ok && res.body && res.body.result){
      if(lsGet('routeOrdersOnceToSend') === at) lsSet('routeOrdersOnceToSend', null);
      return true;
    }
  }catch(e){ weirProblem('pushOnceRouteOrders', e); }
  return false;
}

// On a technician's phone: the office's newer Just today for one of their
// dates takes over from one they set themselves for that date
function officeOnceOrderArrived(before, after){
  let me = null;
  try{ me = currentUser && currentUser.id; }catch(e){}
  if(!me || !after || typeof after !== 'object') return;
  let changed = false;
  Object.keys(after).forEach(iso=>{
    const now = after[iso] && after[iso][String(me)];
    const was = before && before[iso] && before[iso][String(me)];
    if(!Array.isArray(now) || JSON.stringify(now) === JSON.stringify(was)) return;
    Object.keys(fieldRouteOrder).forEach(k=>{
      if(k === 'date:' + iso || k === 'date:' + iso + '|' + me){ delete fieldRouteOrder[k]; changed = true; }
    });
  });
  if(changed){
    saveFieldRouteOrder();
    try{ if(typeof currentViewName === 'string' && currentViewName === 'home') renderHomeList(); }catch(e){ weirProblem('officeOnceOrderArrived', e); }
  }
}

// Rearranging part of a route: the customers that were on screen swap among
// the places they already held in the whole route, and everyone else keeps
// their exact place. Putting the on-screen ones first instead moved the last
// few stops of a nearly finished day to the top of next week's route.
function mergeVisibleOrder(base, visible){
  const seen = new Set();
  const full = (base || []).filter(id => { if(seen.has(id)) return false; seen.add(id); return true; });
  const onScreen = new Set(visible);
  const slots = [];
  full.forEach((id, i) => { if(onScreen.has(id)) slots.push(i); });
  const out = full.slice();
  const queue = visible.slice();
  slots.forEach(i => { out[i] = queue.shift(); });
  // anything new to this route goes at the end, in the order it was left
  return out.concat(queue.filter(id => !full.includes(id)));
}

// The whole weekly order for a day as this phone knows it: its own weekly
// order, then the office's, so nobody is missing when part of it is moved
function fullWeeklyOrder(day){
  const seen = new Set(); const out = [];
  [].concat(fieldRouteOrder[orderKey(day)] || [], fieldRouteOrder[day] || [], websiteOrderForDay(day))
    .forEach(id => { if(!seen.has(id)){ seen.add(id); out.push(id); } });
  return out;
}

// ONE-TIME REPAIR (Dec 12): sends the route order this phone shows, for every
// weekday and every technician, to the office as the company's weekly order.
// For when the website's order got scrambled and this phone still has the right
// one. To be removed once it has been used.
function sendPhoneRouteOrderToOffice(){
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const techKeys = Array.from(technicianRouteKeys());
  let sent = 0;
  days.forEach(day=>{
    const iso = isoForDay(day);
    const ids = [];
    techKeys.forEach(tech=>{
      const mine = customers.filter(c => c && c.active !== false && customerServicedOn(c, day)
        && (c.technicianId ? String(c.technicianId) : 'unassigned') === tech).map(c => c.id);
      if(!mine.length) return;
      // What this phone shows: its own order for the date, then for the weekday, then the office's
      const known = [].concat(fieldRouteOrder['date:' + iso + '|' + tech] || [], fieldRouteOrder['day:' + day + '|' + tech] || [],
        fieldRouteOrder['day:' + day] || [], fieldRouteOrder[day] || [], websiteOrderForDay(day));
      const out = [];
      known.forEach(id => { if(mine.includes(id) && !out.includes(id)) out.push(id); });
      mine.forEach(id => { if(!out.includes(id)) out.push(id); });
      out.forEach(id => ids.push(id)); sent += out.length;
    });
    if(ids.length) saveCompanyRouteOrder(day, ids);
  });
  return sent;
}

async function askSendPhoneRouteOrder(){
  if(!isAdminUser()){ showToast('Only an owner or admin can do this'); return; }
  const ok = await confirmDialog('Send the route order this phone shows to the office? It replaces the weekly route order on the website and on every phone.', 'Yes, send it');
  if(!ok) return;
  const n = sendPhoneRouteOrderToOffice();
  showToast('Route order sent for ' + n + ' stops');
}

async function adminVersion_orderPerm(){
  if(!pendingOrderIds) return hideOrderBanner();
  const ok = await confirmDialog('Use this order every ' + selectedHomeDay +
    ' from now on?', 'Yes, every week');
  if(!ok) return;
  // Only the customers on screen change places; the rest of the week's route stays
  fieldRouteOrder[orderKey(selectedHomeDay)] = mergeVisibleOrder(fullWeeklyOrder(selectedHomeDay), pendingOrderIds);
  // Drop any one-off order for today so the weekly one takes effect
  delete fieldRouteOrder[orderKey(selectedHomeDay, isoForDay(selectedHomeDay))];
  saveFieldRouteOrder();
  // and for the company: the website and every phone follow it
  saveCompanyRouteOrder(selectedHomeDay, pendingOrderIds);
  hideOrderBanner();
  showToast('Order saved for every ' + selectedHomeDay);
  renderHomeList();
}

async function techVersion_orderPerm(){
  if(!pendingOrderIds) return hideOrderBanner();
  const ok = await confirmDialog('Use this order every ' + selectedHomeDay +
    ' from now on?', 'Yes, every week');
  if(!ok) return;
  // Only the customers on screen change places; the rest of the week's route stays
  fieldRouteOrder[orderKey(selectedHomeDay)] = mergeVisibleOrder(fullWeeklyOrder(selectedHomeDay), pendingOrderIds);
  // Drop any one-off order for today so the weekly one takes effect
  delete fieldRouteOrder[orderKey(selectedHomeDay, isoForDay(selectedHomeDay))];
  saveFieldRouteOrder();
  hideOrderBanner();
  showToast('Order saved for every ' + selectedHomeDay);
  renderHomeList();
}

async function adminVersion_orderClose(){
  const ok = await confirmDialog('Put the route back the way it was?', 'Remove changes');
  if(!ok) return;

  // Restore the exact order that was on screen before the drag. Simply
  // deleting the override would fall back to an older saved order, which is
  // why a stop from further down could appear to jump up the list.
  const key = orderKey(selectedHomeDay, isoForDay(selectedHomeDay));
  // If what was showing was simply the company's order, go back to following
  // it, so the website's changes keep coming through; otherwise restore the
  // one-day order exactly
  const company = websiteOrderForDay(selectedHomeDay);
  const before = (orderBeforeDrag || []).filter(id => String(id).indexOf('job:') !== 0);
  const wasCompany = before.length && company.filter(id => before.includes(id)).join() === before.join();
  if(orderBeforeDrag && orderBeforeDrag.length && !wasCompany){
    fieldRouteOrder[key] = orderBeforeDrag.slice();
  } else {
    delete fieldRouteOrder[key];
  }
  saveFieldRouteOrder();
  pendingOrderIds = null;
  hideOrderBanner();
  renderHomeList();
  showToast('Route put back');
}

async function techVersion_orderClose(){
  const ok = await confirmDialog('Put the route back the way it was?', 'Remove changes');
  if(!ok) return;

  // Restore the exact order that was on screen before the drag. Simply
  // deleting the override would fall back to an older saved order, which is
  // why a stop from further down could appear to jump up the list.
  const key = orderKey(selectedHomeDay, isoForDay(selectedHomeDay));
  if(orderBeforeDrag && orderBeforeDrag.length){
    fieldRouteOrder[key] = orderBeforeDrag.slice();
  } else {
    delete fieldRouteOrder[key];
  }
  saveFieldRouteOrder();
  pendingOrderIds = null;
  hideOrderBanner();
  renderHomeList();
  showToast('Route put back');
}

// Move a stop one position — works by tapping, unlike dragging
function nudgeRouteStop(day, customerId, delta, visibleList){
  const ordered = orderCustomersForDay(day, visibleList).map(c => c.id);
  const i = ordered.indexOf(customerId);
  if(i === -1) return;
  const j = i + delta;
  if(j < 0 || j >= ordered.length) return;
  ordered.splice(i, 1);
  ordered.splice(j, 0, customerId);
  fieldRouteOrder[day] = ordered;
  saveFieldRouteOrder();
  renderHomeList();
}

function moveRouteCustomer(day, draggedId, targetId, visibleList){
  const ordered = orderCustomersForDay(day, visibleList).map(c => c.id);
  const from = ordered.indexOf(draggedId);
  const to = ordered.indexOf(targetId);
  if(from === -1 || to === -1 || from === to) return;
  ordered.splice(from, 1);
  ordered.splice(to, 0, draggedId);
  fieldRouteOrder[day] = ordered;
  saveFieldRouteOrder();
  renderHomeList();
}

// Things the office needs doing that aren't a normal service. Shown at the top
// of the day, or against the stop they belong to.
function tasksForToday(){
  const all = lsGet('tasks') || [];
  const selDate = dateForWeekday(selectedHomeDay);
  if(!selDate) return [];
  const day = new Date(selDate.getTime() - selDate.getTimezoneOffset() * 60000)
    .toISOString().slice(0, 10);
  return all.filter(t => !t.done && !t.held   // not one held off the app (Oct 19)
    && t.date === day
    && (currentUser ? t.technicianId === currentUser.id : false));
}

function renderRouteTasks(){
  const box = document.getElementById('routeTaskCard');
  const list = document.getElementById('routeTaskList');
  if(!box || !list) return;

  // A task with no customer is now its own row on the day, like the other
  // jobs, opened and submitted the same way; this old list isn't shown
  box.style.display = 'none';
  return;
  const loose = tasksForToday().filter(t => !(t.customerIds || []).length && !t.customerId);
  if(!loose.length){ box.style.display = 'none'; return; }

  box.style.display = 'block';
  list.innerHTML = '';

  loose.forEach(t=>{
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:flex-start;gap:10px;padding:10px 0;'
      + 'border-bottom:1px solid var(--line);';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = '\u2713';
    btn.title = 'Mark done';
    btn.style.cssText = 'flex-shrink:0;width:30px;height:30px;padding:0;border-radius:8px;'
      + 'border:1.5px solid var(--teal-mid);background:#fff;color:var(--teal-deep);'
      + 'font-size:15px;cursor:pointer;';
    btn.addEventListener('click', async ()=>{
      const ok = await confirmDialog('Mark "' + t.title + '" as done?', 'Done');
      if(!ok) return;
      const all = lsGet('tasks') || [];
      const hit = all.find(x => x.id === t.id);
      if(hit){
        hit.done = true;
        hit.doneAt = new Date().toISOString();
        lsSet('tasks', all);
      }
      renderRouteTasks();
      showToast(isRefillJob(t) ? 'Clean & refill done' : 'Task done');
    });
    row.appendChild(btn);

    const text = document.createElement('div');
    text.style.flex = '1';
    text.innerHTML = '<div style="font-weight:600;font-size:13.5px;">' + t.title + '</div>'
      + (t.details ? '<div style="font-size:12px;color:var(--muted);margin-top:3px;'
          + 'white-space:pre-line;">' + t.details + '</div>' : '');
    row.appendChild(text);

    list.appendChild(row);
  });
}

// Each task or work order for a customer on the day shown gets its own row
// straight under that customer: "Customer – what needs doing", in the same
// gold as the jobs count at the top. `techId` narrows to one technician;
// empty means everyone's. A job submitted on this phone leaves the route.
function jobSubmissions(){ return lsGet('jobSubmissions') || []; }

function jobSubmitted(key){ return jobSubmissions().some(s => s.key === key); }

// Whether a job's report goes to the customer when it's submitted (Nov 30). Starts from what was chosen
// when the job was made; the admin's tick on the report page then replaces it.
function jobEmailStart(kind, rec, customerId){
  rec = rec || {};
  const c = customerId ? (customers || []).find(x => x && String(x.id) === String(customerId)) : null;
  if(kind === 'work order' || kind === 'filter clean') return rec.emailCustomer !== false;
  if(kind === 'pool drain') return rec.emailCustomer !== undefined ? rec.emailCustomer !== false : !(c && c.drainEmailCustomer === false);
  if(rec.emailCustomer !== undefined) return rec.emailCustomer === true;
  return isRefillJob(rec) ? !(c && c.drainEmailCustomer === false) : false;
}

function routeJobsFor(customerId, dayISO, techId){
  const mine = x => !techId || String(x.technicianId) === String(techId);
  const tasks = (lsGet('tasks') || [])
    .filter(t => !t.done && !t.held && t.date === dayISO && mine(t))   // not one held off the app (Oct 19)
    .filter(t => (t.customerIds || []).indexOf(customerId) !== -1 || t.customerId === customerId)
    .map(t => ({key: 'task:' + t.id + ':' + customerId, kind: 'task', id: t.id, placeAfter: t.placeAfter,
                title: t.title || 'Task', details: t.details || '', extraWork: t.extraWork || [], photoRequired: !!t.photoRequired, videoRequired: !!t.videoRequired, emailCustomer: jobEmailStart('task', t, customerId)}));
  const orders = (lsGet('scheduledWorkOrders') || [])
    .filter(j => j.status === 'scheduled' && !j.held && j.date === dayISO && j.customerId === customerId && mine(j))
    .map(j => ({key: 'work order:' + j.id, kind: 'work order', id: j.id, lineItems: j.lineItems || [], placeAfter: j.placeAfter,
                title: j.title || 'Work order', details: j.notes || '', extraWork: j.extraWork || [], photoRequired: !!j.photoRequired, videoRequired: !!j.videoRequired, emailCustomer: jobEmailStart('work order', j, customerId)}));
  // Filter cleans are jobs too, done on the job screen (Oct 3)
  const cleans = (lsGet('scheduledFilterCleans') || [])
    .filter(s => s && s.status === 'scheduled' && s.date === dayISO && s.customerId === customerId && mine(s) && !fcPausedHere(s))
    .map(s => ({key: 'filter clean:' + s.id, kind: 'filter clean', id: s.id, placeAfter: s.placeAfter,
                // Only when the group's Photo required was ticked (Oct 3)
                title: fcTitle(s), filterLabel: s.filterLabel, details: '', photoRequired: s.photoRequired === true, videoRequired: false, emailCustomer: jobEmailStart('filter clean', s, customerId),
                // Extra work the office added on the calendar's day window (Oct 13)
                lineItems: Array.isArray(s.lineItems) ? s.lineItems : []}));
  // Pool drains, sent from the website's Pool drains page (Oct 10)
  const drains = (lsGet('scheduledPoolDrains') || [])
    .filter(s => s && s.status === 'scheduled' && s.date === dayISO && s.customerId === customerId && mine(s))
    .map(s => ({key: 'pool drain:' + s.id, kind: 'pool drain', id: s.id, placeAfter: s.placeAfter,
                title: drainTitle(s), details: s.notes || '', photoRequired: s.photoRequired === true, videoRequired: false, emailCustomer: jobEmailStart('pool drain', s, customerId),
                // Extra work the office added on the drain calendar, ticked off like a work order's items (Oct 13)
                lineItems: Array.isArray(s.lineItems) ? s.lineItems : []}));
  return orders.concat(cleans).concat(drains).concat(tasks).filter(j => !jobSubmitted(j.key));
}

function openReplacementsPicker(current, onDone){
  const picked = new Set(current || []);
  const extra = (current || []).filter(x => REPLACEMENT_ITEMS.indexOf(x) === -1);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;max-height:86vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:17px;margin:0 0 4px;">Replacements</h3>'
    + '<p style="font-size:13px;color:var(--muted);margin:0 0 10px;">Tick everything this filter needs replaced.</p>'
    + '<div data-list style="flex:1;overflow-y:auto;"></div>'
    + '<div style="display:flex;gap:8px;margin-top:10px;">'
    + '<input data-own placeholder="Something else" style="flex:1;min-width:0;">'
    + '<button type="button" class="btn btn-ghost" data-add style="width:auto;flex-shrink:0;">Add</button></div>'
    + '<div data-warn style="display:none;font-size:12.5px;font-weight:600;color:var(--rust);margin:6px 0 0;"></div>'
    + '<button type="button" class="btn btn-primary" data-done style="width:100%;margin-top:12px;">Done</button></div>';
  const list = overlay.querySelector('[data-list]');
  const row = name=>{
    const l = document.createElement('label');
    l.style.cssText = 'display:flex;align-items:center;gap:12px;padding:12px 2px;border-bottom:1px solid var(--line);font-size:15px;cursor:pointer;';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = picked.has(name);
    cb.style.cssText = 'width:22px;height:22px;margin:0;flex-shrink:0;';
    cb.addEventListener('change', ()=>{ if(cb.checked) picked.add(name); else picked.delete(name); });
    l.appendChild(cb);
    l.appendChild(document.createTextNode(name));
    list.appendChild(l);
  };
  REPLACEMENT_ITEMS.concat(extra).forEach(row);
  const own = overlay.querySelector('[data-own]');
  const add = ()=>{
    const name = own.value.trim();
    if(!name) return;
    const known = Array.from(list.querySelectorAll('label')).map(l => l.textContent.trim().toLowerCase());
    if(known.indexOf(name.toLowerCase()) === -1) row(name);
    // Ticked as it's added
    const hit = Array.from(list.querySelectorAll('label')).find(l => l.textContent.trim().toLowerCase() === name.toLowerCase());
    if(hit){ const cb = hit.querySelector('input'); cb.checked = true; picked.add(hit.textContent.trim()); }
    own.value = '';
  };
  // Something typed but not added: said in red, and the window stays (Oct 3)
  const warn = overlay.querySelector('[data-warn]');
  const hideWarn = ()=>{ warn.style.display = 'none'; };
  own.addEventListener('input', hideWarn);
  overlay.querySelector('[data-add]').addEventListener('click', ()=>{ add(); hideWarn(); });
  own.addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); add(); hideWarn(); } });
  overlay.querySelector('[data-done]').addEventListener('click', ()=>{
    // Something typed but not added is added now (Nov 10), as if Add was pressed
    if(own.value.trim()){ add(); hideWarn(); }
    // In the list's order, so it reads the same each time
    const order = Array.from(list.querySelectorAll('label')).map(l => l.textContent.trim());
    onDone(order.filter(n => picked.has(n)));
    if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
  });
  document.body.appendChild(overlay);
}

// Each kind's color, as the website's Quotes & Orders tags (Oct 3):
// work order slate, filter clean gold, task sage. [pale background, text]
// A work order with a filter clean on it shows as a filter clean job (Nov 1):
// gold, the filter clean icon, FC on the calendar
function woIsFilterClean(lineItems){
  return (lineItems || []).some(li => li && (li.filterClean === true || /filter\s*clean/i.test(String(li.description || ''))));
}

// A Clean & refill task (an overnight drain's second day) shows bright sky blue (Nov 1)
// The style set on a customer's filter(s) (Nov 9): [{style, type}] for each filter that has one.
// Shown on a filter clean on Today's list and at the top of its report.
function filterStylesOf(customer){
  return ((customer && customer.equipment) || [])
    .filter(i => i && baseEquipmentType(i.type) === 'Filter' && String(i.filterSize || '').trim())
    .map(i => ({style: String(i.filterSize).trim(),
                type: i.filterTypeChoice === 'Other' ? String(i.filterTypeCustom || '').trim() : String(i.filterTypeChoice || '').trim()}));
}

// A filter clean's name, with the filter when the customer has more than one (Nov 16)
function fcTitle(f){ return 'Filter clean' + (f && f.filterLabel ? ' \u2013 ' + f.filterLabel : ''); }

function isRefillJob(t){ return weirIsRefill(t); }

function shownJobKind(job){
  if(job && job.kind === 'task' && isRefillJob(job)) return 'clean refill';
  return job && job.kind === 'work order' && woIsFilterClean(job.lineItems) ? 'filter clean' : (job && job.kind);
}

function jobKindColours(kind){
  if(CB_ON) return CB_JOB[cbKindKey(kind)];
  return kind === 'task' ? ['#C9EBC3', '#24601F']
    : kind === 'clean refill' ? ['#8EC5F5', '#0D3A66']
    : kind === 'filter clean' ? ['#FBF1DD', '#8A5E0B']
    : kind === 'pool drain' ? ['#C3DEF3', '#174C78']      // sky blue (Oct 15), apart from the work order grey
    : ['#E9EEF0', '#3E5560'];
}

// Each kind's icon (Oct 3): work order 🛠, filter clean 🚿, task 📋
function jobKindIcon(kind){
  return (kind === 'task' || kind === 'clean refill') ? '\ud83d\udccb' : kind === 'filter clean' ? '\ud83d\udebf' : kind === 'pool drain' ? '' : '\ud83d\udee0';
}

function jobKindLabel(kind){
  return kind === 'clean refill' ? 'Clean & refill' : kind === 'task' ? 'Task' : kind === 'filter clean' ? 'Filter clean' : kind === 'pool drain' ? 'Pool drain' : 'Work order';
}

// Which body of water a drain is for (Oct 10): its name on the route and report
function drainTitle(rec){
  // The body's own name when the office sent it ("Koi pond drain", Oct 13)
  if(rec && rec.bodyName) return rec.bodyName + ' drain';
  const k = rec && rec.bodyKind;
  return k === 'spa' ? 'Spa drain' : k === 'fountain' ? 'Fountain drain' : k === 'extra' ? 'Extra body drain' : 'Pool drain';
}

function poolDrainIconSvg(w, h){
  const id = 'pdIco' + (++poolDrainIconN);
  return '<svg viewBox="0 0 32 28" width="' + (w || 24) + '" height="' + (h || 22) + '" aria-hidden="true" style="vertical-align:-5px;flex-shrink:0;">'
    + '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#A9D8F2"/><stop offset="1" stop-color="#2F7FB3"/></linearGradient></defs>'
    + '<path d="M3 6v15a4 4 0 0 0 4 4h18a4 4 0 0 0 4-4V6" fill="#fff" stroke="#1F5E86" stroke-width="1.8" stroke-linecap="round"/>'
    + '<path d="M4 17.5c2.5 0 2.5-1.2 5-1.2s2.5 1.2 5 1.2 2.5-1.2 5-1.2 2.5 1.2 5 1.2 2.5-1.2 4-1.2V21a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3z" fill="url(#' + id + ')"/>'
    + '<path d="M16 8v7m-2.6-2.6L16 15l2.6-2.6" fill="none" stroke="#1F5E86" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
}

// A job's name line: its icon, then the words (the pool drain's icon is a drawing)
function setJobNameLine(el, kind, text){
  el.textContent = '';
  if(kind === 'pool drain'){
    const ico = document.createElement('span');
    ico.innerHTML = poolDrainIconSvg();
    ico.style.cssText = 'display:inline-block;margin-right:5px;';
    el.appendChild(ico);
    el.appendChild(document.createTextNode(text));
  } else {
    el.textContent = jobKindIcon(kind) + ' ' + text;
  }
}

// Tasks with no customer that day, as jobs of their own
function routeLooseTasks(dayISO, techId){
  const mine = x => !techId || String(x.technicianId) === String(techId);
  return (lsGet('tasks') || [])
    .filter(t => t && !t.done && !t.held && t.date === dayISO && mine(t) && !(t.customerIds || []).length && !t.customerId)
    .map(t => ({key: 'task:' + t.id + ':none', kind: 'task', id: t.id, title: t.title || 'Task', placeAfter: t.placeAfter,
                details: t.details || '', extraWork: t.extraWork || [], photoRequired: !!t.photoRequired, videoRequired: !!t.videoRequired, emailCustomer: jobEmailStart('task', t, null)}))
    .filter(j => !jobSubmitted(j.key));
}

// A filter clean whose customer was paused in its group (Nov 6) is off the
// route, even if the phone still holds its record until the next sync
function fcPausedHere(f){
  if(!f || !f.groupId) return false;
  const groups = (typeof acalOffice !== 'undefined' && acalOffice && Array.isArray(acalOffice.filterGroups)) ? acalOffice.filterGroups : (lsGet('filterGroups') || []);
  const g = Array.isArray(groups) ? groups.find(x => x && x.id === f.groupId) : null;
  return !!(g && Array.isArray(g.pausedIds) && g.pausedIds.indexOf(f.customerId) !== -1 && f.status !== 'done');
}

// Customers with a task or work order still to do that day, so it has somewhere to sit
function routeJobCustomerIds(dayISO, techId){
  const ids = new Set();
  const mine = x => !techId || String(x.technicianId) === String(techId);
  (lsGet('tasks') || []).filter(t => !t.done && !t.held && t.date === dayISO && mine(t))
    .forEach(t => {
      (t.customerIds || []).concat(t.customerId ? [t.customerId] : [])
        .forEach(id => { if(!jobSubmitted('task:' + t.id + ':' + id)) ids.add(id); });
    });
  (lsGet('scheduledWorkOrders') || []).filter(j => j.status === 'scheduled' && !j.held && j.date === dayISO && mine(j))
    .forEach(j => { if(!jobSubmitted('work order:' + j.id)) ids.add(j.customerId); });
  // Filter cleans in the order their group was put in (Oct 3: since they
  // became jobs they'd lost it and came in the order they were stored)
  (lsGet('scheduledFilterCleans') || []).filter(s => s && s.status === 'scheduled' && s.date === dayISO && mine(s) && !fcPausedHere(s))
    .sort((a, b) => (typeof a.order === 'number' ? a.order : 9999) - (typeof b.order === 'number' ? b.order : 9999))
    .forEach(s => { if(!jobSubmitted('filter clean:' + s.id)) ids.add(s.customerId); });
  (lsGet('scheduledPoolDrains') || []).filter(s => s && s.status === 'scheduled' && s.date === dayISO && mine(s))
    .sort((a, b) => (typeof a.order === 'number' ? a.order : 9999) - (typeof b.order === 'number' ? b.order : 9999))
    .forEach(s => { if(!jobSubmitted('pool drain:' + s.id)) ids.add(s.customerId); });
  return ids;
}

// How many jobs a day holds: every work order and every task counts as one,
// however many a customer has. Still to do is what's on the route; done is
// what was submitted for that day.
// A job whose customer was deleted or made inactive is not on the list, so it
// must not be in the count either. A job with no customer (a loose task) stays.
function jobCustomerLive(customerId){
  if(customerId === '' || customerId == null) return true;
  const c = (customers || []).find(x => x && String(x.id) === String(customerId));
  return !!(c && !c.deleted && c.active !== false);
}

function routeJobCounts(dayISO, techId){
  // Every open job that day, including ones whose customer has already been
  // serviced: a job is its own piece of work, finished only when submitted
  const open = Array.from(routeJobCustomerIds(dayISO, techId)).filter(jobCustomerLive)
    .reduce((n, id)=> n + routeJobsFor(id, dayISO, techId).length, 0)
    + routeLooseTasks(dayISO, techId).length;
  const localDay = iso => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const done = jobSubmissions().filter(s =>
    (s.date ? s.date === dayISO : (s.submittedAt && localDay(s.submittedAt) === dayISO))
    && (!techId || String(s.technicianId) === String(techId))).length;
  return {open: open, done: done};
}

// Where the office put a job in the route (Oct 23): placeAfter on the work
// order or task is the stop it comes straight after ('' = first). Not set, or
// that stop isn't on the route that day: under its own customer as before.
// A drag on this phone still wins (placeMovedJobs runs after).
function markJobPlace(row, job, customerId){
  row.dataset.jobCust = customerId ? String(customerId) : '';
  if(job && typeof job.placeAfter === 'string') row.dataset.placeAfter = job.placeAfter;
}

// The stop a job was placed after, chasing through jobs: "after job X" means after wherever X was placed,
// even once X has been finished and has left the list (Dec 2)
function placedAfterStop(key, depth){
  if(String(key).indexOf('job:') !== 0) return String(key);
  if((depth || 0) > 6) return null;
  const parts = String(key).slice(4).split(':');           // kind:id[:customer]
  const listFor = {'task': 'tasks', 'work order': 'scheduledWorkOrders', 'filter clean': 'scheduledFilterCleans', 'pool drain': 'scheduledPoolDrains'};
  const list = listFor[parts[0]];
  const rec = list ? (lsGet(list) || []).find(x => x && String(x.id) === String(parts[1])) : null;
  if(!rec || typeof rec.placeAfter !== 'string' || rec.placeAfter === '') return null;
  return placedAfterStop(rec.placeAfter, (depth || 0) + 1);
}

function placeChosenJobs(container, dayOrder){
  if(!container) return;
  // A stop is known by its reorder key, or by its customer when this person can't move rows (Dec 2): a job
  // starts where it was placed whether or not the person looking can reorder the list
  const stopKey = el => (el && el.classList.contains('cust-row'))
    ? ((el.dataset.reorderKey && String(el.dataset.reorderKey).indexOf('job:') !== 0) ? String(el.dataset.reorderKey) : (el.dataset.customerRow ? String(el.dataset.customerRow) : ''))
    : '';
  const isStop = el => stopKey(el) !== '';
  // Twice, so a job placed after another placed job lands after it moves (Nov 17)
  [1, 2].forEach(() => Array.from(container.querySelectorAll('[data-place-after]')).forEach(row=>{
    const after = row.dataset.placeAfter;
    if(after === ''){
      const first = Array.from(container.children).find(el => el !== row && (isStop(el) || el.dataset.reorderKey));
      if(first) container.insertBefore(row, first);
      return;
    }
    const afterJob = String(after).indexOf('job:') === 0;
    const target = Array.from(container.children).find(el => afterJob
      ? (el !== row && String(el.dataset.reorderKey) === String(after))
      : (isStop(el) && stopKey(el) === String(after)));
    if(!target){
      // The stop it was placed after is finished and has left the list (Dec 2). The job keeps its place in the
      // route instead of dropping to the bottom: just after the nearest earlier stop still on the list, past the
      // jobs that were sitting with the finished stops, or first when every earlier stop is done too.
      const stop = Array.isArray(dayOrder) ? placedAfterStop(after) : null;
      const k = stop === null ? -1 : dayOrder.map(String).indexOf(String(stop));
      if(k < 0) return;
      const mineBefore = new Set(dayOrder.slice(0, k + 1).map(String));
      let anchor = null;
      for(let i = k - 1; i >= 0 && !anchor; i--){
        anchor = Array.from(container.children).find(el => isStop(el) && stopKey(el) === String(dayOrder[i]));
      }
      // What sits before it: open drop-downs, jobs that stayed with the finished stops, and jobs placed after an
      // earlier stop (or after this same one, when they are already ahead of it)
      const belongs = el => {
        if(el === row) return false;
        if(/route-brief|route-job-brief/.test(el.className)) return true;
        if(!(el.dataset.reorderKey && String(el.dataset.reorderKey).indexOf('job:') === 0)) return false;
        if(mineBefore.has(String(el.dataset.jobCust))) return true;
        if(typeof el.dataset.placeAfter !== 'string' || el.dataset.placeAfter === '') return false;
        const theirStop = placedAfterStop(el.dataset.placeAfter);
        const j = theirStop === null ? -1 : dayOrder.map(String).indexOf(String(theirStop));
        if(j < 0) return false;
        return j < k || (j === k && !!(row.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_PRECEDING));
      };
      let n = anchor ? anchor.nextElementSibling : container.firstElementChild;
      while(n && belongs(n)){ anchor = n; n = n.nextElementSibling; }
      if(anchor){ if(anchor !== row) anchor.after(row); }
      else if(n && n !== row) container.insertBefore(row, n);
      return;
    }
    // Past its drop-down and every job that customer already has there, whether
    // that job sits under them by default or was placed there on purpose, so a
    // new job never jumps above one that was already there
    let anchor = target;
    const next = () => anchor.nextElementSibling;
    while(next() && next() !== row && (/route-brief|route-job-brief/.test(next().className)
      || next().dataset.jobCust === String(after))) anchor = next();
    if(anchor !== row) anchor.after(row);
  }));
}

// A job that was dragged sits where it was left; one that wasn't stays under
// its customer. The saved route order holds customers and jobs together.
function placeMovedJobs(container, day){
  const saved = (fieldRouteOrder[orderKey(day, isoForDay(day))] || fieldRouteOrder[orderKey(day)] || []);
  if(!saved.some(k => String(k).indexOf('job:') === 0)) return;
  const rowFor = key => container.querySelector('[data-reorder-key="' + String(key).replace(/"/g, '\\"') + '"]');
  saved.forEach((key, i)=>{
    if(String(key).indexOf('job:') !== 0) return;
    const row = rowFor(key);
    if(!row) return;
    // Straight after whatever it followed, if that's still on the list
    let before = null;
    for(let j = i - 1; j >= 0 && !before; j--) before = rowFor(saved[j]);
    if(before){
      // Past an open drop-down, which belongs to the row above it
      let anchor = before;
      while(anchor.nextElementSibling && /route-brief|route-job-brief/.test(anchor.nextElementSibling.className)) anchor = anchor.nextElementSibling;
      anchor.after(row);
    } else {
      container.insertBefore(row, container.firstChild);
    }
  });
}

function appendRouteJobRows(...args){
  return isAdminUser() ? adminVersion_appendRouteJobRows.apply(this, args) : techVersion_appendRouteJobRows.apply(this, args);
}

function adminVersion_appendRouteJobRows(container, customer, jobs, dayISO, canReorder){
  jobs.forEach(job=>{
    const row = document.createElement('div');
    row.className = 'route-job';
    // A job has its own place in the route, saved with the customers' order
    row.dataset.reorderKey = 'job:' + job.key;
    row.dataset.jobKey = job.key;
    (window.__mselJobs = window.__mselJobs || {})[job.key] = job;     // for picking jobs on Today (Nov 6)
    markJobPlace(row, job, customer ? customer.id : '');
    // No gap between the parts, the same as a customer row, so the names start
    // at the same place whether or not there's a grip
    // The row in its kind's pale badge colour (Oct 3)
    // The same padding as a stop's row, so they're the same height (Oct 3)
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:0;'
      + 'padding:15px 4px 15px 12px;border-bottom:1px solid var(--line);cursor:pointer;'
      + 'background:' + jobKindColours(shownJobKind(job))[0] + ';';
    cbMarkRow(row, shownJobKind(job));
    // The same grip as a customer, so names line up down the list
    if(canReorder){
      const handle = document.createElement('div');
      handle.className = 'route-grip';
      handle.textContent = '\u2261';
      handle.style.cssText = 'flex-shrink:0;width:40px;align-self:stretch;display:flex;'
        + 'align-items:center;justify-content:center;color:var(--muted);font-size:20px;'
        + 'cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;'
        + '-webkit-touch-callout:none;';
      attachTouchDrag(handle, row, container);
      row.appendChild(handle);
    }
    const text = document.createElement('div');
    // Two lines like a stop's (Oct 3): the name line in the customer's size,
    // the kind and address under it
    text.style.cssText = 'min-width:0;flex:1 1 auto;';
    const nameLine = document.createElement('div');
    nameLine.className = 'cust-name';
    nameLine.style.cssText = 'color:' + jobKindColours(shownJobKind(job))[1] + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    setJobNameLine(nameLine, shownJobKind(job), customer ? customer.name + ' \u2013 ' + job.title : job.title);
    if(jobIsReservice(job)) nameLine.appendChild(reserviceTagEl());
    const metaLine = document.createElement('div');
    metaLine.className = 'cust-meta';
    metaLine.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    metaLine.textContent = customer ? (customer.address || 'No address on file') : '';
    text.appendChild(nameLine);
    text.appendChild(metaLine);
    row.appendChild(text);
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:10px;flex-shrink:0;';
    const onWay = document.createElement('button');
    onWay.className = 'btn btn-secondary';
    onWay.style.cssText = 'flex:0 0 72px !important;width:72px !important;'
      + 'min-width:72px !important;max-width:72px !important;'
      + 'height:46px !important;min-height:46px;padding:0;'
      + 'margin-left:10px;font-size:11.5px;line-height:1.25;text-align:center;'
      + 'display:flex;align-items:center;justify-content:center;';
    onWay.textContent = 'On my way';
    onWay.addEventListener('click', e => { e.stopPropagation(); dispatchHeadsUp(customer, {what: headsUpWhat(job)}); });
    // No customer, nobody to tell; the space is kept so the arrows line up
    if(!customer) onWay.style.visibility = 'hidden';
    right.appendChild(onWay);
    const chev = document.createElement('div');
    chev.className = 'chev';
    // The same arrow as a service row, only gold, so On my way and the arrow
    // stand in the same column down the list
    chev.style.color = jobKindColours(shownJobKind(job))[1];
    chev.textContent = '\u203A';
    right.appendChild(chev);
    row.appendChild(right);

    // Opens like a customer on the route: their details, Directions, and the
    // job itself with Start job
    row.addEventListener('click', ()=>{
      const open = row.nextElementSibling && row.nextElementSibling.classList.contains('route-job-brief');
      if(open){ row.nextElementSibling.remove(); chev.textContent = '\u203A'; return; }
      // Only one open at a time (Oct 20): another job or customer closes
      const list = row.parentElement || container;
      list.querySelectorAll('.route-brief, .route-job-brief').forEach(p => p.remove());
      list.querySelectorAll('.chev').forEach(x => x.textContent = '\u203A');
      const panel = document.createElement('div');
      panel.className = 'route-job-brief';
      panel.style.cssText = 'background:var(--surface-alt);border-radius:10px;padding:18px 20px;margin:0 0 14px;font-size:16px;line-height:1.85;animation:briefIn .16s ease;';
      const line = (label, value, link)=>{
        const el = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = label + ': ';
        el.appendChild(strong);
        if(link){
          const a = document.createElement('a');
          a.href = link; a.textContent = value;
          a.style.cssText = 'color:var(--teal-deep);font-weight:700;text-decoration:underline;';
          a.addEventListener('click', ev => ev.stopPropagation());
          el.appendChild(a);
        } else el.appendChild(document.createTextNode(value));
        panel.appendChild(el);
      };
      // The address is on the row itself (Oct 3)
      if(customer && customer.phone) line('\ud83d\udcde Phone', customer.phone, 'tel:' + customer.phone.replace(/[^0-9+]/g, ''));
      if(customer && customer.neighborhoodGateCode) line('\ud83d\udd11 Neighborhood gate', customer.neighborhoodGateCode);
      if(customer && customer.gateCode) line('\ud83d\udd11 Yard gate', customer.gateCode);
      const dogNames = ((customer && customer.dogs) || []).map(d => d.name).filter(Boolean);
      if(dogNames.length) line(dogNames.length === 1 ? '\ud83d\udc15 Dog' : '\ud83d\udc15 Dogs', dogNames.join(', '));
      // A Clean & refill is its own kind, never called a task (Nov 17); its title would only repeat the name
      if(isRefillJob(job)){
        if(job.title && !/^clean\s*&\s*refill$/i.test(String(job.title).trim())) line(jobKindIcon(job.kind) + ' Clean & refill', job.title);
      } else line((jobKindIcon(job.kind) ? jobKindIcon(job.kind) + ' ' : '') + jobKindLabel(job.kind), job.title);
      if(job.details) line('Details', job.details);
      // The filter's style, set on the customer's equipment (Nov 9)
      if(job.kind === 'filter clean'){
        filterStylesOf(customer).forEach(f => line('\ud83d\udd27 Filter style', f.style + (f.type ? ' \u00b7 ' + f.type : '')));
      }
      // Extra work added to a filter clean or drain (Oct 30): a heading, then a
      // line each; one too long for the window slides across to show the rest
      const extra = (job.kind === 'filter clean' || job.kind === 'pool drain')
        ? (job.lineItems || []).map(li => String((li && (li.description || li)) || '').trim()).filter(Boolean) : [];
      if(extra.length){
        const head = document.createElement('div');
        head.innerHTML = '<strong>\ud83e\uddf0 Extra work:</strong>';
        panel.appendChild(head);
        extra.forEach(t=>{
          const d = document.createElement('div');
          d.style.cssText = 'display:flex;gap:8px;align-items:center;padding-left:6px;';
          d.innerHTML = '<span style="flex-shrink:0;">\u2022</span>';
          const s = document.createElement('span');
          s.className = 'cust-name-text job-extra-item';
          s.style.cssText = 'overflow:hidden;white-space:nowrap;min-width:0;flex:1;';
          s.textContent = t;
          d.appendChild(s);
          panel.appendChild(d);
        });
        setTimeout(()=> panel.querySelectorAll('.job-extra-item').forEach(el=>{ try{ marqueeIfCut(el); }catch(e){} }), 0);
      }
      // Photo and video requirements are shown on the job screen itself (Oct 3)

      // Laid out like a customer's (Oct 25): Reschedule, Directions and Share
      // on top, Skip job bottom left and Start job bottom right
      const btnRow = document.createElement('div');
      btnRow.className = 'btn-row';
      btnRow.style.marginTop = '16px';
      btnRow.style.flexWrap = 'wrap';
      // Reschedule (Oct 21, admin app only): the job itself moves to the
      // date and technician chosen
      const resched = document.createElement('button');
      resched.className = 'btn btn-ghost';
      resched.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
      resched.textContent = 'Reschedule';
      resched.addEventListener('click', e => { e.stopPropagation(); rescheduleDoneJob(job, true); });
      btnRow.appendChild(resched);
      const directions = document.createElement('button');
      directions.className = 'btn btn-ghost';
      directions.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
      directions.textContent = 'Directions';
      directions.addEventListener('click', e => { e.stopPropagation(); openDirections(customer); });
      if(customer) btnRow.appendChild(directions);
      btnRow.appendChild(jobShareButton(customer, job));
      panel.appendChild(btnRow);
      const btnRow2 = document.createElement('div');
      btnRow2.className = 'btn-row';
      btnRow2.style.marginTop = '10px';
      btnRow2.appendChild(jobSkipButton(customer, job, dayISO));
      const start = document.createElement('button');
      start.className = 'btn btn-primary';
      start.style.cssText = 'flex:1;padding:10px 14px;font-size:14px;';
      // The admin app can do a job on any day, not only today's; it's filed
      // under the job's own date
      start.textContent = jobInProgress(job) ? 'Continue job \u2192' : 'Start job \u2192';
      start.addEventListener('click', e => { e.stopPropagation(); openJobPage(customer, Object.assign({}, job, {dayISO: dayISO})); });
      btnRow2.appendChild(start);
      panel.appendChild(btnRow2);
      panel.addEventListener('click', e => e.stopPropagation());

      row.after(panel);
      chev.textContent = '\u2039';
    });
    container.appendChild(row);
  });
}

function techVersion_appendRouteJobRows(container, customer, jobs, dayISO, canReorder){
  jobs.forEach(job=>{
    const row = document.createElement('div');
    row.className = 'route-job';
    // A job has its own place in the route, saved with the customers' order
    row.dataset.reorderKey = 'job:' + job.key;
    row.dataset.jobKey = job.key;
    (window.__mselJobs = window.__mselJobs || {})[job.key] = job;     // for picking jobs on Today (Nov 6)
    markJobPlace(row, job, customer ? customer.id : '');
    // No gap between the parts, the same as a customer row, so the names start
    // at the same place whether or not there's a grip
    // The row in its kind's pale badge colour (Oct 3)
    // The same padding as a stop's row, so they're the same height (Oct 3)
    row.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:0;'
      + 'padding:15px 4px 15px 12px;border-bottom:1px solid var(--line);cursor:pointer;'
      + 'background:' + jobKindColours(shownJobKind(job))[0] + ';';
    cbMarkRow(row, shownJobKind(job));
    // The same grip as a customer, so names line up down the list
    if(canReorder){
      const handle = document.createElement('div');
      handle.className = 'route-grip';
      handle.textContent = '\u2261';
      handle.style.cssText = 'flex-shrink:0;width:40px;align-self:stretch;display:flex;'
        + 'align-items:center;justify-content:center;color:var(--muted);font-size:20px;'
        + 'cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;'
        + '-webkit-touch-callout:none;';
      attachTouchDrag(handle, row, container);
      row.appendChild(handle);
    }
    const text = document.createElement('div');
    // Two lines like a stop's (Oct 3): the name line in the customer's size,
    // the kind and address under it
    text.style.cssText = 'min-width:0;flex:1 1 auto;';
    const nameLine = document.createElement('div');
    nameLine.className = 'cust-name';
    nameLine.style.cssText = 'color:' + jobKindColours(shownJobKind(job))[1] + ';white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    setJobNameLine(nameLine, shownJobKind(job), customer ? customer.name + ' \u2013 ' + job.title : job.title);
    if(jobIsReservice(job)) nameLine.appendChild(reserviceTagEl());
    const metaLine = document.createElement('div');
    metaLine.className = 'cust-meta';
    metaLine.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    metaLine.textContent = customer ? (customer.address || 'No address on file') : '';
    text.appendChild(nameLine);
    text.appendChild(metaLine);
    row.appendChild(text);
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:10px;flex-shrink:0;';
    const onWay = document.createElement('button');
    onWay.className = 'btn btn-secondary';
    onWay.style.cssText = 'flex:0 0 72px !important;width:72px !important;'
      + 'min-width:72px !important;max-width:72px !important;'
      + 'height:46px !important;min-height:46px;padding:0;'
      + 'margin-left:10px;font-size:11.5px;line-height:1.25;text-align:center;'
      + 'display:flex;align-items:center;justify-content:center;';
    onWay.textContent = 'On my way';
    onWay.addEventListener('click', e => { e.stopPropagation(); dispatchHeadsUp(customer, {what: headsUpWhat(job)}); });
    // No customer, nobody to tell; the space is kept so the arrows line up
    if(!customer) onWay.style.visibility = 'hidden';
    right.appendChild(onWay);
    const chev = document.createElement('div');
    chev.className = 'chev';
    // The same arrow as a service row, only gold, so On my way and the arrow
    // stand in the same column down the list
    chev.style.color = jobKindColours(shownJobKind(job))[1];
    chev.textContent = '\u203A';
    right.appendChild(chev);
    row.appendChild(right);

    // Opens like a customer on the route: their details, Directions, and the
    // job itself with Start job
    row.addEventListener('click', ()=>{
      const open = row.nextElementSibling && row.nextElementSibling.classList.contains('route-job-brief');
      if(open){ row.nextElementSibling.remove(); chev.textContent = '\u203A'; return; }
      // Only one open at a time (Oct 20): another job or customer closes
      const list = row.parentElement || container;
      list.querySelectorAll('.route-brief, .route-job-brief').forEach(p => p.remove());
      list.querySelectorAll('.chev').forEach(x => x.textContent = '\u203A');
      const panel = document.createElement('div');
      panel.className = 'route-job-brief';
      panel.style.cssText = 'background:var(--surface-alt);border-radius:10px;padding:18px 20px;margin:0 0 14px;font-size:16px;line-height:1.85;animation:briefIn .16s ease;';
      const line = (label, value, link)=>{
        const el = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = label + ': ';
        el.appendChild(strong);
        if(link){
          const a = document.createElement('a');
          a.href = link; a.textContent = value;
          a.style.cssText = 'color:var(--teal-deep);font-weight:700;text-decoration:underline;';
          a.addEventListener('click', ev => ev.stopPropagation());
          el.appendChild(a);
        } else el.appendChild(document.createTextNode(value));
        panel.appendChild(el);
      };
      // The address is on the row itself (Oct 3)
      if(customer && customer.phone) line('\ud83d\udcde Phone', customer.phone, 'tel:' + customer.phone.replace(/[^0-9+]/g, ''));
      if(customer && customer.neighborhoodGateCode) line('\ud83d\udd11 Neighborhood gate', customer.neighborhoodGateCode);
      if(customer && customer.gateCode) line('\ud83d\udd11 Yard gate', customer.gateCode);
      const dogNames = ((customer && customer.dogs) || []).map(d => d.name).filter(Boolean);
      if(dogNames.length) line(dogNames.length === 1 ? '\ud83d\udc15 Dog' : '\ud83d\udc15 Dogs', dogNames.join(', '));
      // A Clean & refill is its own kind, never called a task (Nov 17); its title would only repeat the name
      if(isRefillJob(job)){
        if(job.title && !/^clean\s*&\s*refill$/i.test(String(job.title).trim())) line(jobKindIcon(job.kind) + ' Clean & refill', job.title);
      } else line((jobKindIcon(job.kind) ? jobKindIcon(job.kind) + ' ' : '') + jobKindLabel(job.kind), job.title);
      if(job.details) line('Details', job.details);
      // The filter's style, set on the customer's equipment (Nov 9)
      if(job.kind === 'filter clean'){
        filterStylesOf(customer).forEach(f => line('\ud83d\udd27 Filter style', f.style + (f.type ? ' \u00b7 ' + f.type : '')));
      }
      // Extra work added to a filter clean or drain (Oct 30): a heading, then a
      // line each; one too long for the window slides across to show the rest
      const extra = (job.kind === 'filter clean' || job.kind === 'pool drain')
        ? (job.lineItems || []).map(li => String((li && (li.description || li)) || '').trim()).filter(Boolean) : [];
      if(extra.length){
        const head = document.createElement('div');
        head.innerHTML = '<strong>\ud83e\uddf0 Extra work:</strong>';
        panel.appendChild(head);
        extra.forEach(t=>{
          const d = document.createElement('div');
          d.style.cssText = 'display:flex;gap:8px;align-items:center;padding-left:6px;';
          d.innerHTML = '<span style="flex-shrink:0;">\u2022</span>';
          const s = document.createElement('span');
          s.className = 'cust-name-text job-extra-item';
          s.style.cssText = 'overflow:hidden;white-space:nowrap;min-width:0;flex:1;';
          s.textContent = t;
          d.appendChild(s);
          panel.appendChild(d);
        });
        setTimeout(()=> panel.querySelectorAll('.job-extra-item').forEach(el=>{ try{ marqueeIfCut(el); }catch(e){} }), 0);
      }
      // Photo and video requirements are shown on the job screen itself (Oct 3)

      // Laid out like a customer's (Oct 25): Directions and Share on top,
      // Skip job bottom left and Start job bottom right
      const btnRow = document.createElement('div');
      btnRow.className = 'btn-row';
      btnRow.style.marginTop = '16px';
      btnRow.style.flexWrap = 'wrap';
      const directions = document.createElement('button');
      directions.className = 'btn btn-ghost';
      directions.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
      directions.textContent = 'Directions';
      directions.addEventListener('click', e => { e.stopPropagation(); openDirections(customer); });
      if(customer) btnRow.appendChild(directions);
      btnRow.appendChild(jobShareButton(customer, job));
      panel.appendChild(btnRow);
      const btnRow2 = document.createElement('div');
      btnRow2.className = 'btn-row';
      btnRow2.style.marginTop = '10px';
      btnRow2.appendChild(jobSkipButton(customer, job, dayISO));
      const start = document.createElement('button');
      start.className = 'btn btn-primary';
      start.style.cssText = 'flex:1;padding:10px 14px;font-size:14px;';
      // Like a service, a job is done on its own day
      const isToday = dayISO === todayDateStr();
      start.textContent = isToday ? (jobInProgress(job) ? 'Continue job \u2192' : 'Start job \u2192') : 'Not today\u2019s job';
      if(!isToday){ start.disabled = true; start.style.opacity = '0.45'; start.style.cursor = 'not-allowed'; }
      start.addEventListener('click', e => { e.stopPropagation(); if(isToday) openJobPage(customer, Object.assign({}, job, {dayISO: dayISO})); });
      btnRow2.appendChild(start);
      panel.appendChild(btnRow2);
      panel.addEventListener('click', e => e.stopPropagation());

      row.after(panel);
      chev.textContent = '\u2039';
    });
    container.appendChild(row);
  });
}

// Share on a job (Oct 25): what the job is and where, like Share on a customer
function jobShareText(customer, job){
  const lines = [jobKindLabel(shownJobKind(job)) + ': ' + (job.title || '')];
  if(job.details) lines.push(job.details);
  if(customer){
    lines.push('');
    lines.push(String(customer.name || ''));
    const addr = shareCustomerAddress(customer);
    if(addr){
      lines.push(addr);
      lines.push('https://maps.google.com/?q=' + encodeURIComponent(addr));
    }
  }
  return lines.join('\n');
}

async function shareRouteJob(customer, job){
  const text = jobShareText(customer, job);
  if(navigator.share){
    try{ await navigator.share({title: jobKindLabel(shownJobKind(job)) + ' – ' + (job.title || ''), text: text}); }catch(e){ weirProblem('shareRouteJob', e); }
    return;
  }
  // No share list (a computer): copy instead
  try{ await navigator.clipboard.writeText(text); showToast('Sharing isn’t available here — copied instead'); }
  catch(e){ showToast('Sharing isn’t available here'); }
}

function jobShareButton(customer, job){
  const b = document.createElement('button');
  b.className = 'btn btn-ghost';
  b.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
  b.textContent = 'Share';
  b.addEventListener('click', e => { e.stopPropagation(); shareRouteJob(customer, job); });
  return b;
}

function jobSkipButton(customer, job, dayISO){
  const b = document.createElement('button');
  b.className = 'btn btn-ghost';
  b.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;background:var(--rust);color:#fff;border:1px solid var(--rust);';
  b.textContent = 'Skip job';
  b.addEventListener('click', e => { e.stopPropagation(); skipRouteJob(customer, job, dayISO); });
  return b;
}

// Why a job is skipped (Oct 25): a reason is needed, like Skip Service
function askJobSkipReason(customer, job){
  const needPhoto = techRequires('requireSkipJobProof') || photoEveryoneOn('skipjob', 'skipjob');
  // Not required (Nov 10): the reason and photo are still offered, both optional
  const optional = !needPhoto;
  return new Promise(resolve=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    const box = document.createElement('div');
    box.className = 'confirm-box';
    box.style.maxWidth = '440px';
    box.innerHTML = '<h3 style="font-size:15px;margin:0 0 4px;"></h3>'
      + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">This goes to the office with the job so they know what happened.</p>'
      + '<div class="field"><label>Reason' + (optional ? ' (optional)' : '') + '</label><textarea rows="4" placeholder="Gate was locked, part not in yet, customer asked to move it..." style="min-height:96px;"></textarea></div>'
      + (true ? '<div class="field"><label>Photo' + (needPhoto ? ' (required)' : ' (optional)') + '</label><button type="button" class="btn btn-secondary" data-k="photo" style="width:auto;padding:16px 40px;font-size:17px;background:#B8492E;color:#fff;border:1.5px solid #B8492E;display:block;margin:0 auto;">Take photo</button>'
        + '<input type="file" accept="image/*" capture="environment" data-k="file" style="display:none;">'
        + '<div data-k="wrap" style="display:none;margin-top:10px;"><img data-k="img" style="max-width:50%;border-radius:10px;border:1px solid var(--line);display:block;" alt="Skip photo"></div></div>' : '')
      + '<div class="btn-row"><button class="btn btn-primary" data-k="ok" style="flex:1;">Skip job</button><button class="btn btn-ghost" data-k="no" style="width:auto;">Cancel</button></div>';
    box.querySelector('h3').textContent = 'Why is ' + (customer ? customer.name + ' – ' : '') + (job.title || jobKindLabel(job.kind)) + ' being skipped?';
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    const text = box.querySelector('textarea');
    setTimeout(()=> text.focus(), 60);
    const done = r => { overlay.remove(); resolve(r); };
    let photoData = null;
    {
      const fileEl = box.querySelector('[data-k="file"]');
      box.querySelector('[data-k="photo"]').addEventListener('click', ()=> openCameraFor(fileEl));
      fileEl.addEventListener('change', async ev=>{
        const f = ev.target.files[0];
        if(!f) return;
        try{
          photoData = await resizeImageFile(f, 900, 0.5);
          box.querySelector('[data-k="img"]').src = photoData;
          box.querySelector('[data-k="wrap"]').style.display = 'block';
          box.querySelector('[data-k="photo"]').textContent = 'Retake photo';
        }catch(err){ showToast('Could not read that photo'); }
      });
    }
    box.querySelector('[data-k="no"]').addEventListener('click', ()=> done(null));
    overlay.addEventListener('click', ev => { if(ev.target === overlay) done(null); });
    box.querySelector('[data-k="ok"]').addEventListener('click', ()=>{
      const reason = text.value.trim();
      if(!reason && !optional){ showToast('Add a reason first'); flashRequired(text); text.focus(); return; }
      if(needPhoto && !photoData){ showToast('A photo is required to skip a job'); flashRequired(visibleTakePhotoButtons(overlay)); return; }
      done({reason, photo: photoData});
    });
  });
}

// Skip job (Oct 25): it leaves Today and goes to the office as finished,
// marked skipped with the reason in its notes. No customer email goes out.
// The office can put it back on a day with Reschedule on Serviced today.
async function skipRouteJob(customer, job, dayISO){
  const skipAns = await askJobSkipReason(customer, job);
  if(!skipAns) return;
  const reason = skipAns.reason;
  const stamp = new Date().toISOString();
  const noteText = reason ? 'Skipped — ' + reason : 'Skipped';
  const me = currentUser ? currentUser.id : '';
  try{ const st = lsGet('jobStartedAt') || {}; delete st[job.key]; lsSet('jobStartedAt', st); }catch(e){ weirProblem('skipRouteJob', e); }
  const list = jobSubmissions();
  list.push({
    durationMs: 0, skipped: true,
    key: job.key, kind: job.kind, sourceId: job.id,
    customerId: customer ? customer.id : null, customerName: customer ? customer.name : '', title: job.title,
    notes: noteText, photo: skipAns.photo || null, photoMore: [], video: null, videoMore: [], date: dayISO || job.dayISO || todayDateStr(),
    technicianId: me, submittedAt: stamp
  });
  lsSet('jobSubmissions', list);
  if(job.kind === 'task'){
    const all = lsGet('tasks') || [];
    const t = all.find(x => x.id === job.id);
    if(t){
      const who = (t.customerIds || []).length ? t.customerIds.map(id => 'task:' + t.id + ':' + id) : ['task:' + t.id + ':none'];
      const subs = jobSubmissions();
      if(who.every(k => subs.some(x => x.key === k))){
        t.done = true; t.doneAt = stamp; t.doneBy = me;
        t.doneNotes = who.map(k=>{
          const x = subs.find(y => y.key === k);
          if(!x || !x.notes) return '';
          return (x.customerName && who.length > 1 ? x.customerName + ': ' : '') + x.notes;
        }).filter(Boolean).join('\n');
        if(who.every(k => { const x = subs.find(y => y.key === k); return x && x.skipped; })) t.doneSkipped = true;
        const total = who.reduce((n, k)=>{ const x = subs.find(y => y.key === k); return n + ((x && x.durationMs) || 0); }, 0);
        if(total) t.doneDurationMs = total;
        lsSet('tasks', all);
      }
    }
  } else {
    const listKey = job.kind === 'filter clean' ? 'scheduledFilterCleans' : job.kind === 'pool drain' ? 'scheduledPoolDrains' : 'scheduledWorkOrders';
    const jobs = lsGet(listKey) || [];
    const j = jobs.find(x => x.id === job.id);
    if(j){
      j.status = 'done'; j.doneAt = stamp; j.doneBy = me; j.doneNotes = noteText; j.doneSkipped = true;
      lsSet(listKey, jobs);
    }
  }
  try{ fieldNoteLocalChange(); }catch(e){ weirProblem('skipRouteJob', e); }
  renderHomeList();
  try{ renderServicedList(); }catch(e){}
  showToast((customer ? customer.name + ' – ' : '') + (job.title || jobKindLabel(job.kind)) + ' skipped');
}

// A job finished with Skip job: flagged on the phone that skipped it, and
// told by its notes everywhere else
function jobWasSkipped(j){
  return !!(j && (j.doneSkipped || /^Skipped — /.test(String(j.doneNotes || ''))));
}

function jobTickTile(line, cb){
  line.style.cssText = 'display:flex;align-items:center;gap:12px;padding:13px 14px;margin:0 0 8px;cursor:pointer;'
    + 'border:1.5px solid #BFDCD8;border-radius:12px;background:#fff;font-size:15.5px;font-weight:700;color:var(--ink);'
    + 'text-transform:none;letter-spacing:0;font-family:\'Inter\',sans-serif;';
  cb.style.cssText = 'width:22px;height:22px;margin:0;flex-shrink:0;';
  const paint = ()=>{
    line.style.background = cb.checked ? 'var(--teal-pale)' : '#fff';
    line.style.borderColor = cb.checked ? 'var(--teal-mid)' : '#BFDCD8';
  };
  cb.addEventListener('change', paint);
  paint();
}

// Is a job under way on this phone: its page is kept, or a draft was saved (Nov 9)
function jobInProgress(job){
  try{
    const k = openJobPage.kept && openJobPage.kept[job.key];
    if(k && k.isConnected) return true;
    return !!(deviceGet('jobDrafts') || {})[job.key];
  }catch(e){ return false; }
}

function openJobPage(customer, job){
  // Leaving a job for the route (or another job) only puts it away. Everything
  // entered stays, so a tap on the same job brings it back as it was (Nov 9)
  openJobPage.kept = openJobPage.kept || {};
  if(openJobPage.open && openJobPage.open.isConnected) openJobPage.open.style.display = 'none';
  openJobPage.open = null;
  const keptPage = openJobPage.kept[job.key];
  if(keptPage && keptPage.isConnected){
    keptPage.style.display = '';
    openJobPage.open = keptPage;
    return;
  }
  const savedDraft = job.correcting ? null : ((deviceGet('jobDrafts') || {})[job.key] || null);

  const page = document.createElement('div');
  page.id = 'jobPage';
  page.style.cssText = 'position:fixed;inset:0;z-index:150;background:var(--surface);overflow-y:auto;padding:18px 16px 40px;';
  const card = document.createElement('div');
  card.className = 'card';
  card.style.cssText = 'max-width:560px;margin:0 auto;';

  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:14px;';
  const h = document.createElement('h2');
  h.style.cssText = 'margin:0;min-width:0;';
  h.textContent = job.kind === 'pool drain' ? (job.title || 'Pool drain') : job.kind === 'filter clean' ? fcTitle(job) : jobKindLabel(shownJobKind(job));
  if(job.correcting) h.textContent = 'Corrections \u2013 ' + (job.title || h.textContent);
  const back = document.createElement('button');
  back.className = 'btn btn-ghost';
  back.style.cssText = 'width:auto;flex-shrink:0;padding:6px 12px;font-size:12.5px;';
  back.textContent = job.correcting ? 'Cancel correction' : '\u2190 Return to route';
  if(job.correcting) back.style.cssText = 'width:auto;flex-shrink:0;padding:6px 12px;font-size:12.5px;background:#FFF8E8;border:1px solid #E8CF9A;color:#7A5A12;';
  head.appendChild(h); head.appendChild(back);
  card.appendChild(head);
  // The phone's own Back button in a correction presses this (Nov 16)
  if(job.correcting){ page.dataset.correcting = '1'; page._cancelBtn = back; }

  // The time on this job, from when it was first opened, as a visit's (Oct 10).
  // Kept on this phone until it's submitted, so leaving and coming back carries on.
  const startedAll = lsGet('jobStartedAt') || {};
  if(!job.correcting && !startedAll[job.key]){ startedAll[job.key] = new Date().toISOString(); lsSet('jobStartedAt', startedAll); }
  const jobStartedAt = startedAll[job.key];
  const timer = document.createElement('div');
  timer.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:600;color:var(--teal-deep);margin:-6px 0 10px;";
  const tick = ()=>{ if(!timer.isConnected && page.isConnected) return; timer.textContent = '\u23f1 ' + formatDuration(Date.now() - new Date(jobStartedAt).getTime()); };
  tick();
  const timerIv = setInterval(()=>{ if(!page.isConnected){ clearInterval(timerIv); return; } tick(); }, 1000);
  if(job.correcting) timer.style.display = 'none';
  card.appendChild(timer);

  const who = document.createElement('div');
  who.style.cssText = 'font-family:\'Space Grotesk\',sans-serif;font-weight:700;font-size:17px;color:var(--gold);';
  who.textContent = customer ? customer.name + ' \u2013 ' + job.title : job.title;
  card.appendChild(who);
  const where = document.createElement('div');
  where.style.cssText = 'font-size:13px;color:var(--muted);margin:2px 0 12px;';
  where.textContent = customer ? (customer.address || 'No address on file') : '';
  if(!customer) where.style.display = 'none';
  card.appendChild(where);
  // A filter clean starts straight at its photos: no customer name or address
  // under "Filter clean" (Oct 3)
  if(job.kind === 'filter clean' || job.kind === 'pool drain'){ who.style.display = 'none'; where.style.display = 'none'; }
  // Customer notes written in the office's Drains window, on the pool drain and the clean & refill
  if(customer && customer.drainNotes && (job.kind === 'pool drain' || (job.kind === 'task' && isRefillJob(job)))){
    const nb = document.createElement('div');
    nb.style.cssText = 'background:#FFF6DC;border:1.5px solid #E8C766;border-radius:12px;padding:10px 12px;margin:0 0 14px;';
    const nh = document.createElement('div');
    nh.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#8A6A00;margin-bottom:4px;';
    nh.textContent = 'Customer notes';
    const nt = document.createElement('div');
    nt.style.cssText = 'font-size:13.5px;line-height:1.45;white-space:pre-wrap;color:var(--ink);';
    nt.textContent = customer.drainNotes;
    nb.appendChild(nh); nb.appendChild(nt);
    card.appendChild(nb);
  }
  // A filter clean shows the filter's style at the top, above the photos (Nov 9)
  if(job.kind === 'filter clean'){
    const fs = filterStylesOf(customer);
    if(fs.length){
      const fb = document.createElement('div');
      fb.style.cssText = 'background:var(--teal-pale);border:1.5px solid #9CC5BF;border-radius:12px;padding:10px 12px;margin:0 0 14px;';
      const fh = document.createElement('div');
      fh.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:var(--teal-deep);margin-bottom:4px;';
      fh.textContent = 'Filter style';
      fb.appendChild(fh);
      fs.forEach(f=>{
        const ft = document.createElement('div');
        ft.style.cssText = 'font-size:15px;font-weight:700;color:var(--ink);';
        ft.textContent = f.style;
        fb.appendChild(ft);
        if(f.type){
          const fy = document.createElement('div');
          fy.style.cssText = 'font-size:12px;font-weight:500;color:var(--muted);margin-top:1px;';
          fy.textContent = f.type;
          fb.appendChild(fy);
        }
      });
      card.appendChild(fb);
    }
  }
  // A work order shows its line items and a task its name, in black, with no
  // customer name or address (Oct 3)
  const lineChecks = [];       // a work order's line items, all ticked before Submit
  const drainChecks = [];      // a pool drain's Before draining ticks (Nov 1)
  const filterChecks = [];     // a filter clean's air valve and drain plug tick (Nov 16)
  if(job.kind === 'work order' || job.kind === 'task'){
    where.style.display = 'none';
    who.style.color = 'var(--ink)';
    who.style.margin = '2px 0 14px';
    const items = job.kind === 'work order'
      ? (job.lineItems || []).map(li => String((li && li.description) || '').trim()).filter(Boolean) : [];
    if(items.length){
      // Each line item with a tick box, lines between them (Oct 3)
      who.textContent = '';
      who.style.margin = '6px 0 14px';
      items.forEach((t, i)=>{
        const line = document.createElement('label');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        jobTickTile(line, cb);
        lineChecks.push(cb);
        const span = document.createElement('span');
        span.textContent = t;
        line.appendChild(cb); line.appendChild(span);
        who.appendChild(line);
      });
    } else {
      who.textContent = job.title || jobKindLabel(shownJobKind(job));
    }
  }
  // Before draining (Nov 1): the autofill valve and the pump off, both ticked
  // before Submit, first on the screen
  if(job.kind === 'pool drain'){
    const wrap = document.createElement('div');
    wrap.style.cssText = 'margin:2px 0 14px;';
    const hd = document.createElement('div');
    hd.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);text-transform:uppercase;letter-spacing:0.07em;margin:4px 0 6px;";
    hd.textContent = 'Before draining';
    wrap.appendChild(hd);
    DRAIN_CHECKS.forEach(t=>{
      const line = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.drainCheck = t;
      jobTickTile(line, cb);
      drainChecks.push(cb);
      const span = document.createElement('span');
      span.textContent = t;
      line.appendChild(cb); line.appendChild(span);
      wrap.appendChild(line);
    });
    card.appendChild(wrap);
  }
  // Filter clean (Nov 16): the air valve closed, and the drain plug reinstalled, each ticked
  // before Submit, first on the screen
  if(job.kind === 'filter clean'){
    const wrap = document.createElement('div');
    wrap.style.cssText = 'margin:2px 0 14px;';
    const hd = document.createElement('div');
    hd.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);text-transform:uppercase;letter-spacing:0.07em;margin:4px 0 6px;";
    hd.textContent = 'Before you finish';
    wrap.appendChild(hd);
    FILTER_CHECKS.forEach(t=>{
      const line = document.createElement('label');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.filterCheck = t;
      jobTickTile(line, cb);
      filterChecks.push(cb);
      const span = document.createElement('span');
      span.textContent = t;
      line.appendChild(cb); line.appendChild(span);
      wrap.appendChild(line);
    });
    card.appendChild(wrap);
  }
  // A task's or work order's extra work from the office (Nov 3): each item with a
  // box to tick before Submit, like a drain's
  if(job.kind === 'task' || job.kind === 'work order'){
    const extra = (job.extraWork || []).filter(li => li && String(li.description || '').trim())
      .map(li => String(li.description).trim() + ((Number(li.qty) || 1) > 1 ? ' \u00d7 ' + Number(li.qty) : ''));
    if(extra.length){
      const wrap = document.createElement('div');
      wrap.style.cssText = 'margin:2px 0 14px;';
      const hd = document.createElement('div');
      hd.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);text-transform:uppercase;letter-spacing:0.07em;margin:4px 0 6px;";
      hd.textContent = 'Extra work';
      wrap.appendChild(hd);
      extra.forEach(t=>{
        const line = document.createElement('label');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        jobTickTile(line, cb);
        lineChecks.push(cb);
        const span = document.createElement('span');
        span.textContent = t;
        line.appendChild(cb); line.appendChild(span);
        wrap.appendChild(line);
      });
      card.appendChild(wrap);
    }
  }
  // A Clean & refill: Turn on autofill, ticked before Submit (Nov 3)
  const refillChecks = [];
  if(job.kind === 'task' && (isRefillJob(job) || isRefillJob((lsGet('tasks') || []).find(x => x && x.id === job.id)))){
    const line = document.createElement('label');
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    jobTickTile(line, cb);
    line.style.margin = '0 0 14px';
    refillChecks.push(cb);
    const span = document.createElement('span');
    span.textContent = 'Turn on autofill';
    line.appendChild(cb); line.appendChild(span);
    card.appendChild(line);
  }
  // A pool drain's extra work from the office (Oct 13): each item with a box to
  // tick, all ticked before Submit, like a work order's items
  if(job.kind === 'pool drain' || job.kind === 'filter clean'){   // filter cleans too (Oct 13)
    // With how many after the name when it's more than one (Oct 13)
    const extra = (job.lineItems || []).filter(li => li && String(li.description || '').trim())
      .map(li => String(li.description).trim() + ((Number(li.qty) || 1) > 1 ? ' \u00d7 ' + Number(li.qty) : ''));
    if(extra.length){
      const wrap = document.createElement('div');
      wrap.style.cssText = 'margin:2px 0 14px;';
      const hd = document.createElement('div');
      hd.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);text-transform:uppercase;letter-spacing:0.07em;margin:4px 0 2px;";
      hd.textContent = 'Extra work';
      wrap.appendChild(hd);
      extra.forEach((t, i)=>{
        const line = document.createElement('label');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        jobTickTile(line, cb);
        lineChecks.push(cb);
        const span = document.createElement('span');
        span.textContent = t;
        line.appendChild(cb); line.appendChild(span);
        wrap.appendChild(line);
      });
      card.appendChild(wrap);
    }
  }
  if(job.details){
    const said = document.createElement('div');
    said.style.cssText = 'background:var(--teal-pale);border-radius:10px;padding:12px 14px;font-size:14px;margin-bottom:16px;';
    said.textContent = job.details;
    card.appendChild(said);
  }

  // Photos and videos: the same as a service report's (Oct 3) — up to three
  // photos, numbered, tap one for full size and Delete; up to three videos in
  // the blue box, tap one to watch or delete. Taken the same way, sideways too.
  const jobSeq = (openJobPage.seq = (openJobPage.seq || 0) + 1);
  const pid = n => 'job' + jobSeq + n;
  const photoBlock = document.createElement('div');
  photoBlock.innerHTML = '<h2 style="margin:4px 0 6px;"></h2>'
    + '<p class="voice-hint" style="margin:0 0 14px;">Tap a photo to access the delete button.</p>'
    + '<div id="' + pid('Wrap') + '" style="display:none;margin-bottom:12px;">'
    + '<img id="' + pid('Img') + '" style="max-width:100%;border-radius:10px;border:1px solid var(--line);display:block;" alt="Job photo preview"></div>'
    + '<div class="btn-row" style="justify-content:center;margin:24px 0 24px;">'
    + '<button class="btn btn-secondary" id="' + pid('Take') + '" style="width:auto;padding:16px 40px;font-size:17px;background:#B8492E;color:#fff;border:1.5px solid #B8492E;">Take photo</button>'
    + '<button class="btn btn-ghost" id="' + pid('Remove') + '" style="width:auto;display:none;color:var(--rust);border-color:#EFC9BC;">Remove photo</button>'
    + '</div>'
    + '<input type="file" accept="image/*" capture="environment" id="' + pid('File') + '" style="display:none;">';
  photoBlock.querySelector('h2').textContent = job.photoRequired ? 'Photos \u00b7 Required' : 'Photos';
  // More room above Photos on every job screen (Oct 3: filter cleans first,
  // then work orders and tasks too)
  photoBlock.style.marginTop = '34px';
  card.appendChild(photoBlock);

  let videoRefs = [];
  const showVideo = !!job.videoRequired || (typeof visitVideoAllowed === 'function' && visitVideoAllowed());
  const videoBlock = document.createElement('div');
  videoBlock.style.cssText = 'margin:6px 0 18px;padding:14px;border:1.5px solid #A8CBE0;border-radius:11px;background:#EEF6FB;text-align:center;'
    + (showVideo ? '' : 'display:none;');
  videoBlock.innerHTML = '<div style="font-size:14px;font-weight:700;color:#0B6FA4;margin-bottom:4px;"></div>'
    + '<p style="font-size:12px;color:#3E5B6E;margin:0 0 12px;">Up to 3 videos of 15 seconds each, for the office only &mdash; they aren&rsquo;t sent to the customer. Videos delete themselves after 7 days to save storage. Tap a video to watch it full screen.</p>'
    + '<button type="button" class="btn" data-rec style="width:auto;padding:12px 24px;font-size:15px;background:#0B6FA4;color:#fff;border:1.5px solid #0B6FA4;margin:0 auto;">Record video</button>'
    + '<div data-vids style="display:none;margin-top:12px;"></div>';
  videoBlock.firstChild.textContent = job.videoRequired ? 'Videos \u00b7 Required' : 'Videos (optional)';
  card.appendChild(videoBlock);
  const recVideo = videoBlock.querySelector('[data-rec]');
  const vidWrap = videoBlock.querySelector('[data-vids]');
  const drawJobVideos = async ()=>{
    vidWrap.innerHTML = '';
    vidWrap.style.cssText = 'display:none;margin-top:12px;margin-bottom:10px;justify-content:center;align-items:flex-start;flex-wrap:wrap;gap:10px;';
    for(let i = 0; i < videoRefs.length; i++){
      const ref = videoRefs[i];
      const data = await loadPhotoData(ref.slice(PHOTO_REF.length));
      if(!data) continue;
      const cell = document.createElement('div');
      cell.style.cssText = 'position:relative;width:27%;min-width:96px;cursor:pointer;';
      const v = document.createElement('video');
      v.muted = true; v.playsInline = true; v.preload = 'metadata'; v.src = data;
      v.style.cssText = 'display:block;width:100%;aspect-ratio:3/4;object-fit:cover;border-radius:10px;'
        + 'border:1px solid var(--line);background:#0E1A19;pointer-events:none;';
      cell.appendChild(v);
      const play = document.createElement('span');
      play.textContent = '\u25b6';
      play.style.cssText = 'position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);width:34px;height:34px;'
        + 'border-radius:50%;background:rgba(9,32,34,0.6);color:#fff;font-size:14px;display:flex;align-items:center;justify-content:center;pointer-events:none;';
      cell.appendChild(play);
      if(videoRefs.length > 1){
        const num = document.createElement('span');
        num.textContent = String(i + 1);
        num.style.cssText = 'position:absolute;left:6px;top:6px;min-width:22px;height:22px;border-radius:11px;'
          + 'background:rgba(9,32,34,0.75);color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 6px;pointer-events:none;';
        cell.appendChild(num);
      }
      cell.addEventListener('click', ()=> openVideoFullScreen(data, async ()=>{
        const at = videoRefs.indexOf(ref);
        if(at !== -1) videoRefs.splice(at, 1);
        try{ await deletePhotoData(ref.slice(PHOTO_REF.length)); }catch(e){ weirProblem('openJobPage', e); }
        drawJobVideos();
      }));
      vidWrap.appendChild(cell);
    }
    vidWrap.style.display = videoRefs.length ? 'flex' : 'none';
    recVideo.style.display = videoRefs.length >= VISIT_VIDEOS_MAX ? 'none' : '';
    recVideo.textContent = (videoRefs.length ? 'Record another' : 'Record video') + ' (Max ' + VISIT_VIDEOS_MAX + ')';
  };
  drawJobVideos();
  recVideo.addEventListener('click', async ()=>{
    if(videoRefs.length >= VISIT_VIDEOS_MAX) return;
    try{
      const file = await recordClip({small: true});
      if(!file) return;
      if(file.size > VISIT_VIDEO_MAX_BYTES){ showToast('That video is too big to keep \u2014 try a shorter one'); return; }
      const dataUrl = await new Promise(resolve=>{
        const reader = new FileReader();
        reader.onload = ()=> resolve(reader.result);
        reader.onerror = ()=> resolve(null);
        reader.readAsDataURL(file);
      });
      if(!dataUrl){ showToast('Could not keep that video'); return; }
      const id = 'vid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
      try{ await savePhotoData(id, dataUrl); }catch(e){ showToast('Not enough room on this phone for the video'); return; }
      videoRefs.push(PHOTO_REF + id);
      drawJobVideos();
      showToast('Video ' + videoRefs.length + ' added');
    }catch(err){ showToast('Could not record a video'); }
  });
  let photos = null;          // the photo controller, made once the page is on screen

  // Replacements, on a filter clean (Oct 3): what the filter needs, ticked
  // from a list or typed in, sent to the office with the filter clean
  let replacements = [];
  let repRow = null;
  const woHasFilterClean = job.kind === 'work order' && (job.lineItems || []).some(li =>
    li && (li.filterClean === true || /^\s*filter clean\s*$/i.test(String(li.description || ''))));
  if(job.kind === 'filter clean' || woHasFilterClean){
    // Under the notes, above Submit with more room before it (Oct 3)
    repRow = document.createElement('div');
    repRow.style.cssText = 'margin:0 0 30px;';
    const repBtn = document.createElement('button');
    repBtn.type = 'button';
    repBtn.className = 'btn btn-primary';
    // Filter clean gold (Tyrus, Oct 3)
    repBtn.style.cssText = 'width:100%;padding:12px 16px;font-size:15px;background:#8A5E0B;border:1.5px solid #8A5E0B;color:#fff;';
    repBtn.textContent = 'Replacements';
    const repSaid = document.createElement('div');
    repSaid.style.cssText = 'display:none;font-size:13.5px;color:var(--ink);margin-top:8px;';
    const showReps = ()=>{
      repSaid.style.display = replacements.length ? 'block' : 'none';
      repSaid.innerHTML = '';
      const b = document.createElement('strong');
      b.textContent = 'Needs replacing: ';
      repSaid.appendChild(b);
      repSaid.appendChild(document.createTextNode(replacements.join(', ')));
      repBtn.textContent = replacements.length ? 'Replacements (' + replacements.length + ')' : 'Replacements';
    };
    repBtn.addEventListener('click', ()=> openReplacementsPicker(replacements, chosen=>{ replacements = chosen; showReps(); }));
    repRow.appendChild(repBtn); repRow.appendChild(repSaid);
    repRow.__show = showReps;
  }

  // Notes
  const notesLabel = document.createElement('label');
  notesLabel.style.cssText = 'display:block;font-size:13.5px;font-weight:700;color:var(--teal-deep);margin-bottom:6px;';
  notesLabel.textContent = 'Notes';
  card.appendChild(notesLabel);
  const notes = document.createElement('textarea');
  notes.rows = 4;
  notes.placeholder = 'What was done, anything the office should know';
  notes.style.cssText = 'width:100%;margin-bottom:16px;';
  card.appendChild(notes);
  if(repRow) card.appendChild(repRow);

  // Send the report to the customer (Nov 30): the admin app only, on every kind of job. It starts as
  // chosen when the job was made, and what is ticked here is what happens.
  let sendBox = null;
  if(customer && !job.correcting && isAdminUser()){
    const sendRow = document.createElement('label');
    sendRow.style.cssText = 'display:flex;align-items:center;gap:9px;margin:0 0 14px;font-size:13.5px;font-weight:600;color:var(--ink);cursor:pointer;text-transform:none;letter-spacing:0;';
    sendBox = document.createElement('input');
    sendBox.type = 'checkbox';
    sendBox.checked = job.emailCustomer === true;
    sendBox.style.cssText = 'width:20px;height:20px;margin:0;flex-shrink:0;';
    sendRow.appendChild(sendBox);
    sendRow.appendChild(document.createTextNode('Send report to customer'));
    card.appendChild(sendRow);
  }

  const submit = document.createElement('button');
  submit.className = 'btn btn-primary';
  submit.style.cssText = 'width:100%;';
  // Drains of any body just say Submit (Oct 20)
  submit.textContent = job.correcting ? 'Save corrections' : job.kind === 'pool drain' ? 'Submit' : 'Submit ' + jobKindLabel(shownJobKind(job)).toLowerCase();
  card.appendChild(submit);

  // What is entered is kept on this phone while the job is open, so leaving the
  // page (to the route, the calendar, another app) never loses it (Nov 9)
  const allChecks = Array.from(card.querySelectorAll('input[type=checkbox]'));
  const photoRefCache = new Map();
  let draftSaving = false;
  const saveDraft = async ()=>{
    if(draftSaving || !page.isConnected || job.correcting) return;
    draftSaving = true;
    try{
      const refs = [];
      for(const shot of (photos ? photos.getAll() : [])){
        let r = isPhotoRef(shot) ? shot : photoRefCache.get(shot);
        if(!r){ r = await storePhoto(shot, 'job'); if(r) photoRefCache.set(shot, r); }
        if(r) refs.push(r);
      }
      const all = deviceGet('jobDrafts') || {};
      const empty = !refs.length && !videoRefs.length && !notes.value.trim() && !replacements.length && !allChecks.some(c => c.checked);
      if(empty) delete all[job.key];
      else all[job.key] = {notes: notes.value, checks: allChecks.map(c => c.checked), replacements: replacements.slice(),
                           videos: videoRefs.slice(), photos: refs, at: Date.now()};
      deviceSet('jobDrafts', all);
    }catch(e){ weirProblem('openJobPage', e); }
    draftSaving = false;
  };
  const draftIv = setInterval(()=>{
    if(!page.isConnected){ clearInterval(draftIv); return; }
    if(page.style.display !== 'none') saveDraft();
  }, 4000);
  document.addEventListener('visibilitychange', ()=>{ if(document.hidden) saveDraft(); });
  const close = ()=>{
    page.remove();
    delete openJobPage.kept[job.key];
    if(openJobPage.open === page) openJobPage.open = null;
    clearInterval(draftIv);
    try{
      const all = deviceGet('jobDrafts') || {};
      const d = all[job.key];
      if(d){ delete all[job.key]; deviceSet('jobDrafts', all);
             (d.photos || []).forEach(r => { if(isPhotoRef(r) && !stored_isUsed(r)) try{ deletePhotoData(r.slice(PHOTO_REF.length)); }catch(e){ weirProblem('openJobPage', e); } }); }
    }catch(e){ weirProblem('openJobPage', e); }
  };
  const stored_isUsed = r => false;
  back.addEventListener('click', async ()=>{
    // In a correction, Back is Cancel correction (Nov 16): asks, then throws the changes away
    if(job.correcting){
      const pick = await correctionDialog(
        '<h3 style="font-size:16px;margin:0 0 6px;">Cancel this correction?</h3>'
        + '<p style="font-size:13px;color:var(--muted);margin:0 0 14px;">Your changes are thrown away. '
        + 'The saved job stays exactly as it was.</p>',
        [{label: 'Cancel correction', value: 'cancel', cls: 'btn-primary', style: 'background:var(--rust);'},
         {label: 'Keep correcting', value: 'keep', cls: 'btn-ghost'}]);
      if(pick === 'cancel') close();
      return;
    }
    await saveDraft();
    page.style.display = 'none';
    if(openJobPage.open === page) openJobPage.open = null;
  });
  // Corrections (Nov 16): the finished job's own page, with what was written and the photos
  // it has. Saving changes those on the job; it stays done, nothing is sent again.
  const saveCorrections = async ()=>{
    const LISTS = {'work order': ['scheduledWorkOrders', 'work_order'], 'filter clean': ['scheduledFilterCleans', 'filter_clean'],
      'pool drain': ['scheduledPoolDrains', 'pool_drain'], 'task': ['tasks', 'task']};
    const where = LISTS[job.kind];
    if(!where) return;
    submit.disabled = true;
    try{
      const all = lsGet(where[0]) || [];
      const r = all.find(x => x && String(x.id) === String(job.id));
      if(!r){ showToast('That job is no longer here'); submit.disabled = false; return; }
      const refs = [];
      for(const shot of (photos ? photos.getAll() : [])){
        let ref = isPhotoRef(shot) ? shot : photoRefCache.get(shot);
        if(!ref) ref = await storePhoto(shot, 'job');
        if(ref) refs.push(ref);
      }
      const vids = videoRefs.slice();
      const text = notes.value.trim();
      const put = (k, v)=>{ if(v === undefined || v === null || (Array.isArray(v) && !v.length)) delete r[k]; else r[k] = v; };
      r.doneNotes = text;
      put('donePhoto', refs[0] || null);
      put('donePhotoMore', refs.slice(1));
      put('doneVideo', vids[0] || null);
      put('doneVideoMore', vids.slice(1));
      if(job.kind !== 'task') put('doneReplacements', replacements.slice());
      r.editedAt = new Date().toISOString();
      // What this phone kept when it was submitted, so the same photos show in its report
      try{
        const subs = jobSubmissions();
        const s = subs.find(x => x && x.key === job.sourceKey);
        if(s){ s.notes = text; s.photo = refs[0] || null; s.photoMore = refs.slice(1); s.video = vids[0] || null; s.videoMore = vids.slice(1); lsSet('jobSubmissions', subs); }
        if(job.kind === 'task' && (r.customerIds || []).length > 1){
          r.doneNotes = (r.customerIds || []).map(id => {
            const x = subs.find(y => y.key === 'task:' + r.id + ':' + id);
            return x && x.notes ? (x.customerName ? x.customerName + ': ' : '') + x.notes : '';
          }).filter(Boolean).join('\n');
        }
      }catch(e){}
      if(!lsSet(where[0], all)){ showToast('Could not save \u2014 the phone is full'); submit.disabled = false; return; }
      queueOfficeWork(where[1], r.id, false);
      try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('openJobPage', e); }
    }catch(e){ showToast('Could not save the corrections'); submit.disabled = false; return; }
    close();
    try{ renderServicedList(); }catch(e){ weirProblem('openJobPage', e); }
    showToast('Corrections saved');
  };
  submit.addEventListener('click', async ()=>{
    if(job.correcting){ saveCorrections(); return; }
    // A task marked "Photo required" can't go without one
    const shots = photos ? photos.getAll() : [];
    // Autofill valve and pump off first (Nov 1)
    const notOff = drainChecks.filter(cb => !cb.checked).map(cb => cb.dataset.drainCheck);
    if(notOff.length){
      showToast('Tick ' + notOff.map(t => '\u201c' + t + '\u201d').join(' and ') + ' first');
      flashRequired(drainChecks.filter(cb => !cb.checked).map(cb => cb.closest('label') || cb));
      return;
    }
    // A filter clean can't go until the air valve and drain plug are ticked (Nov 16)
    const notDone = filterChecks.filter(cb => !cb.checked).map(cb => cb.dataset.filterCheck);
    if(notDone.length){
      showToast('Tick \u201c' + notDone[0] + '\u201d first');
      flashRequired(filterChecks.filter(cb => !cb.checked).map(cb => cb.closest('label') || cb));
      return;
    }
    // A Clean & refill can't go until autofill is turned on (Nov 3)
    if(refillChecks.some(cb => !cb.checked)){
      showToast('Tick \u201cTurn on autofill\u201d first');
      flashRequired(refillChecks.filter(cb => !cb.checked).map(cb => cb.closest('label') || cb));
      return;
    }
    // Every line item ticked first (Oct 3)
    const unticked = lineChecks.filter(cb => !cb.checked).length;
    if(unticked){
      showToast('Tick every item first \u2014 ' + unticked + (unticked === 1 ? ' isn\u2019t' : ' aren\u2019t') + ' ticked yet');
      flashRequired(lineChecks.filter(cb => !cb.checked).map(cb => cb.closest('label') || cb));
      return;
    }
    if(job.photoRequired && !shots.length){
      showToast('Take the photo first \u2014 this ' + job.kind + ' needs one');
      flashRequired(document.getElementById(pid('Take')));
      return;
    }
    if(job.videoRequired && !videoRefs.length){
      showToast('Record the video first \u2014 this ' + job.kind + ' needs one');
      flashRequired(recVideo);
      return;
    }
    submit.disabled = true;
    const storedAll = [];
    for(const shot of shots){ const r = await storePhoto(shot, 'job'); if(r) storedAll.push(r); }
    const stored = storedAll[0] || null;
    const storedMore = storedAll.slice(1).filter(isPhotoRef);
    const videoRef = videoRefs[0] || null;
    const videoMore = videoRefs.slice(1);
    const durationMs = Math.max(0, Date.now() - new Date(jobStartedAt).getTime());
    try{ const st = lsGet('jobStartedAt') || {}; delete st[job.key]; lsSet('jobStartedAt', st); }catch(e){ weirProblem('openJobPage', e); }
    const list = jobSubmissions();
    list.push({
      durationMs: durationMs,
      key: job.key, kind: job.kind, sourceId: job.id,
      customerId: customer ? customer.id : null, customerName: customer ? customer.name : '', title: job.title,
      notes: notes.value.trim(), photo: stored, photoMore: storedMore, video: videoRef, videoMore: videoMore, date: job.dayISO || todayDateStr(),
      technicianId: currentUser ? currentUser.id : '',
      sendToCustomer: sendBox ? sendBox.checked : undefined,
      submittedAt: new Date().toISOString()
    });
    lsSet('jobSubmissions', list);

    // Done, and sent to the office with the notes, so it leaves Current and
    // shows in History on the website. A task for several customers is done
    // once every one of them has been submitted.
    const stamp = new Date().toISOString();
    const noteText = notes.value.trim();
    const sendChoice = sendBox ? sendBox.checked : undefined;   // the report page's tick replaces the one from when the job was made
    if(job.kind === 'task'){
      const all = lsGet('tasks') || [];
      const t = all.find(x => x.id === job.id);
      if(t){
        const who = (t.customerIds || []).length ? t.customerIds.map(id => 'task:' + t.id + ':' + id) : ['task:' + t.id + ':none'];
        const subs = jobSubmissions();
        // This customer's report, when it is to be sent (Nov 30)
        if(customer && (sendChoice !== undefined ? sendChoice : jobEmailStart('task', t, customer.id))){
          const refill = isRefillJob(t);
          queueJobEmail(customer, {kind: 'task', id: t.id + ':' + customer.id, title: refill ? jobKindLabel('clean refill') : (t.title || 'Task'),
            date: job.dayISO || todayDateStr(), doneAt: stamp, doneBy: currentUser ? currentUser.id : '',
            doneExtraWork: Array.isArray(t.extraWork) ? t.extraWork.map(li => String((li && li.description) || '').trim()).filter(Boolean) : [],
            donePhoto: stored, donePhotoMore: storedMore});
        }
        if(who.every(k => subs.some(x => x.key === k))){
          if(sendChoice !== undefined && who.length === 1) t.emailCustomer = sendChoice;
          t.done = true;
          t.doneAt = stamp;
          t.doneBy = currentUser ? currentUser.id : '';
          t.doneNotes = who.map(k=>{
            const x = subs.find(y => y.key === k);
            if(!x || !x.notes) return '';
            return (x.customerName && who.length > 1 ? x.customerName + ': ' : '') + x.notes;
          }).filter(Boolean).join('\n');
          // Its videos go to the office too, for Alerts (Oct 3)
          const vids = [];
          who.forEach(k=>{
            const x = subs.find(y => y.key === k);
            if(x) [x.video].concat(x.videoMore || []).forEach(v => { if(isPhotoRef(v)) vids.push(v); });
          });
          if(vids.length){ t.doneVideo = vids[0]; if(vids.length > 1) t.doneVideoMore = vids.slice(1); }
          // Its photos too (Nov 30): every customer's, so the office's report shows them
          const pics = [];
          who.forEach(k=>{
            const x = subs.find(y => y.key === k);
            if(x) [x.photo].concat(x.photoMore || []).forEach(r => { if(isPhotoRef(r) && pics.indexOf(r) === -1) pics.push(r); });
          });
          if(pics.length){ t.donePhoto = pics[0]; if(pics.length > 1) t.donePhotoMore = pics.slice(1); }
          // Its time: every customer's part added up (Oct 10)
          const total = who.reduce((n, k)=>{ const x = subs.find(y => y.key === k); return n + ((x && x.durationMs) || 0); }, 0);
          if(total) t.doneDurationMs = total;
          // The extra work ticked off to get here (Nov 3)
          if(Array.isArray(t.extraWork) && t.extraWork.length) t.doneExtraWork = t.extraWork.map(li => String((li && li.description) || '').trim()).filter(Boolean);
          lsSet('tasks', all);
        }
      }
    } else if(job.kind === 'filter clean'){
      // Done, with the photo and video, back to the office (Oct 3)
      const cleans = lsGet('scheduledFilterCleans') || [];
      const fc = cleans.find(x => x.id === job.id);
      if(fc){
        fc.status = 'done';
        fc.doneAt = stamp;
        fc.doneBy = currentUser ? currentUser.id : '';
        fc.doneNotes = noteText;
        fc.doneDurationMs = durationMs;
        if(isPhotoRef(stored)) fc.donePhoto = stored;
        if(storedMore.length) fc.donePhotoMore = storedMore;
        if(isPhotoRef(videoRef)) fc.doneVideo = videoRef;
        if(videoMore.length) fc.doneVideoMore = videoMore;
        if(replacements.length) fc.doneReplacements = replacements.slice();
        // Every extra work item was ticked to get here (Oct 13)
        // With the air valve and drain plug tick first (Nov 16)
        fc.doneExtraWork = FILTER_CHECKS.concat(Array.isArray(fc.lineItems) ? fc.lineItems.map(li => String((li && li.description) || '').trim()).filter(Boolean) : []);
        if(sendChoice !== undefined) fc.emailCustomer = sendChoice;
        lsSet('scheduledFilterCleans', cleans);
        try{ refreshNcLastDone(); }catch(e){ weirProblem('openJobPage', e); }
        // Unless the office unticked Email customer on its group (Oct 11)
        if(customer && fc.emailCustomer !== false) queueJobEmail(customer, Object.assign({kind: 'filter clean'}, fc));
      }
    } else if(job.kind === 'pool drain'){
      // Done, with the photos and notes, back to the office (Oct 10). The
      // website logs the drain on the customer from doneAt.
      const drains = lsGet('scheduledPoolDrains') || [];
      const pd = drains.find(x => x.id === job.id);
      if(pd){
        pd.status = 'done';
        pd.doneAt = stamp;
        pd.doneBy = currentUser ? currentUser.id : '';
        pd.doneNotes = noteText;
        pd.doneDurationMs = durationMs;
        // Every extra work item was ticked to get here (Oct 13)
        const extraDone = Array.isArray(pd.lineItems) ? pd.lineItems.map(li => String((li && li.description) || '').trim()).filter(Boolean) : [];
        // With the Before draining ticks first (Nov 1)
        pd.doneExtraWork = DRAIN_CHECKS.concat(extraDone);
        if(isPhotoRef(stored)) pd.donePhoto = stored;
        if(storedMore.length) pd.donePhotoMore = storedMore;
        if(isPhotoRef(videoRef)) pd.doneVideo = videoRef;
        if(videoMore.length) pd.doneVideoMore = videoMore;
        if(sendChoice !== undefined) pd.emailCustomer = sendChoice;
        lsSet('scheduledPoolDrains', drains);
        try{ refreshNcLastDone(); }catch(e){ weirProblem('openJobPage', e); }
        // The customer's Email customer on the website's Drains page (Oct 19)
        const wantEmail = pd.emailCustomer !== undefined ? pd.emailCustomer !== false : !(customer && customer.drainEmailCustomer === false);
        if(customer && wantEmail) queueJobEmail(customer, Object.assign({kind: 'pool drain'}, pd));
      }
    } else {
      const jobs = lsGet('scheduledWorkOrders') || [];
      const j = jobs.find(x => x.id === job.id);
      if(j){
        j.status = 'done';
        j.doneAt = stamp;
        j.doneBy = currentUser ? currentUser.id : '';
        j.doneNotes = noteText;
        j.doneDurationMs = durationMs;
        // The extra work ticked off to get here (Nov 3)
        if(Array.isArray(j.extraWork) && j.extraWork.length) j.doneExtraWork = j.extraWork.map(li => String((li && li.description) || '').trim()).filter(Boolean);
        // The photo and video go to the office with it (Oct 3)
        if(isPhotoRef(stored)) j.donePhoto = stored;
        if(storedMore.length) j.donePhotoMore = storedMore;
        if(isPhotoRef(videoRef)) j.doneVideo = videoRef;
        if(videoMore.length) j.doneVideoMore = videoMore;
        if(replacements.length) j.doneReplacements = replacements.slice();
        if(sendChoice !== undefined) j.emailCustomer = sendChoice;
        lsSet('scheduledWorkOrders', jobs);
        // Unless the office unticked Email customer on it (Oct 3)
        if(customer && j.emailCustomer !== false) queueJobEmail(customer, Object.assign({kind: 'work order'}, j));
      }
    }
    close();
    renderHomeList();
    showToast((customer ? customer.name + ' \u2013 ' : '') + job.title + ' submitted');
  });

  page.appendChild(card);
  document.body.appendChild(page);
  openJobPage.open = page;
  // The visit's own photo controller, now its buttons are on the page
  // A work order with 2 or more line items takes 2 photos per item; otherwise 3
  const woItems = job.kind === 'work order'
    ? (job.lineItems || []).filter(li => li && String(li.description || '').trim()).length : 0;
  const maxPhotos = woItems >= 2 ? woItems * 2 : 3;
  photos = makePhotoController({takeBtn: pid('Take'), fileInput: pid('File'),
    previewWrap: pid('Wrap'), previewImg: pid('Img'), removeBtn: pid('Remove'), max: maxPhotos});
  page.scrollTop = 0;
  openJobPage.kept[job.key] = page;
  // A correction opens with what the job already has
  if(job.correcting){
    (async ()=>{
      try{
        const LISTS = {'work order': 'scheduledWorkOrders', 'filter clean': 'scheduledFilterCleans', 'pool drain': 'scheduledPoolDrains', 'task': 'tasks'};
        const r = (lsGet(LISTS[job.kind]) || []).find(x => x && String(x.id) === String(job.id));
        if(!r) return;
        notes.value = r.doneNotes || '';
        allChecks.forEach(c => { c.checked = true; c.dispatchEvent(new Event('change')); });
        if(Array.isArray(r.doneReplacements) && r.doneReplacements.length){
          replacements = r.doneReplacements.slice();
          if(repRow && repRow.__show) repRow.__show();
        }
        videoRefs = [r.doneVideo].concat(r.doneVideoMore || []).filter(isPhotoRef);
        drawJobVideos();
        const back2 = [];
        for(const ref of [r.donePhoto].concat(r.donePhotoMore || []).filter(isPhotoRef)){
          const data = await resolvePhoto(ref);
          if(data){ back2.push(data); photoRefCache.set(data, ref); }
        }
        if(back2.length && photos) photos.setAll(back2);
      }catch(e){ weirProblem('openJobPage', e); }
    })();
  }
  // Back as it was left, if this phone was closed on it
  if(savedDraft){
    (async ()=>{
      try{
        notes.value = savedDraft.notes || '';
        (savedDraft.checks || []).forEach((on, i)=>{ if(on && allChecks[i]){ allChecks[i].checked = true; allChecks[i].dispatchEvent(new Event('change')); } });
        if(Array.isArray(savedDraft.replacements) && savedDraft.replacements.length){
          replacements = savedDraft.replacements.slice();
          if(repRow && repRow.__show) repRow.__show();
        }
        videoRefs = (savedDraft.videos || []).slice();
        drawJobVideos();
        const back2 = [];
        for(const r of (savedDraft.photos || [])){
          const data = await resolvePhoto(r);
          if(data){ back2.push(data); photoRefCache.set(data, r); }
        }
        if(back2.length && photos) photos.setAll(back2);
      }catch(e){ weirProblem('openJobPage', e); }
    })();
  }
}

// Tasks attached to one customer, shown on that stop
function tasksForCustomer(customerId){
  return tasksForToday().filter(t =>
    (t.customerIds || []).indexOf(customerId) !== -1 || t.customerId === customerId);
}

// The local calendar date of a stored visit time. Visit times are stored in
// UTC, so slicing the text would put an evening visit in Arizona on the next day.
function localDateOfStamp(stamp){
  const d = new Date(stamp);
  if(isNaN(d)) return String(stamp || '').slice(0, 10);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Was this customer's visit finished (reported or skipped) on this date? A
// customer only keeps their latest service date, so an older day is checked
// against their report and skip history. Reservice clears the latest date,
// which brings the customer back for that day as it always has.
function servicedOnDate(c, iso){
  if(!c || !iso) return false;
  // Once services note which day they were for, only that day's own visit counts
  if(Array.isArray(c.servicedFor) && c.servicedFor.length){
    return servicedForCovers(c, iso);
  }
  // Serviced on that day, or since. A Friday customer caught up on Monday is
  // done: Friday's route should not keep asking for them. Work is dated when
  // it was done, so the date on the visit is later than the day it was for.
  if(c.lastServicedDate && c.lastServicedDate >= iso) return true;
  if(!c.lastServicedDate) return false;
  const onDay = r => r && r.date && localDateOfStamp(r.date) === iso;
  if((lsGet(readingsStorageKey(c.id, 'pool')) || []).some(onDay)) return true;
  if((lsGet(readingsStorageKey(c.id, 'spa')) || []).some(onDay)) return true;
  for(const f of getValidFountains(c)){
    if((lsGet(fountainReadingsStorageKey(c.id, f.id)) || []).some(onDay)) return true;
  }
  return (lsGet(skippedVisitsStorageKey(c.id)) || []).some(s => s && s.date === iso);
}

function noteServicedFor(customer){
  const on = todayDateStr();
  const day = visitRouteDay || on;
  // One note per day: servicing a day again replaces its note rather than
  // adding a second (two notes needed two presses of Reservice)
  const list = (Array.isArray(customer.servicedFor) ? customer.servicedFor : []).filter(x => x && x.day !== day);
  // Who did it, so Serviced can show each technician their own
  let by = null;
  try{ by = currentUser && currentUser.id ? String(currentUser.id) : null; }catch(e){}
  list.push(by ? {day: day, on: on, by: by} : {day: day, on: on});
  customer.servicedFor = list.slice(-20);
}

// A later service for a day that isn't one of their own days is a catch-up,
// and clears an earlier missed visit; a service for another of their own days
// (an extra day) doesn't
function servicedForCovers(c, dayISO){
  const NAMES = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  return c.servicedFor.some(x => x && (x.day === dayISO
    || (x.day > dayISO && !customerServicedOn(c, NAMES[new Date(x.day + 'T12:00:00').getDay()]))));
}

// Where a customer's jobs go on the route (Oct 14): just below their stop;
// once that's done, just after the stop that came before them on the day (or
// first if they were first); not on the route that day, at the bottom
function routeJobAnchor(container, cid, dayAllIds, added){
  const service = container.querySelector('[data-customer-row="' + cid + '"]');
  if(service) return service;
  const at = dayAllIds.indexOf(cid);
  if(at === -1) return null;
  let prev = null;
  for(let i = at - 1; i >= 0 && !prev; i--) prev = container.querySelector('[data-customer-row="' + dayAllIds[i] + '"]');
  if(prev){
    let a = prev;
    while(a.nextElementSibling && added.indexOf(a.nextElementSibling) === -1
      && (a.nextElementSibling.classList.contains('route-job') || a.nextElementSibling.classList.contains('route-brief') || a.nextElementSibling.classList.contains('route-job-brief'))) a = a.nextElementSibling;
    return a;
  }
  const first = container.firstElementChild;
  if(first && added.indexOf(first) === -1) added.forEach(r => container.insertBefore(r, first));
  return null;
}

function renderHomeList(...args){
  const box = document.getElementById('homeCustomerList');
  const open = box && box.querySelector('.route-brief');
  const openFor = open ? open.dataset.for : null;
  const result = isAdminUser() ? adminVersion_renderHomeList.apply(this, args) : techVersion_renderHomeList.apply(this, args);
  // Open again the one that was open, if it's still on the list
  if(openFor && box && !box.querySelector('.route-brief')){
    const row = box.querySelector('[data-customer-row="' + openFor + '"]');
    if(row){
      try{
        row.click();
        const panel = box.querySelector('.route-brief');
        if(panel) panel.style.animation = 'none';     // no slide-in: it never went away
      }catch(e){}
    }
  }
  return result;
}

function adminVersion_renderHomeList(){
  renderDayTabs();
  renderWeekLabel();
  renderRouteTasks();
  const container = document.getElementById('homeCustomerList');
  const today = todayDateStr();
  const selDate = dateForWeekday(selectedHomeDay);
  const selectedDayISO = selDate
    ? new Date(selDate.getTime() - selDate.getTimezoneOffset() * 60000).toISOString().slice(0,10)
    : '';

  // One-off reschedules: pull people off this date, add anyone moved onto it
  const reschedules = loadReschedules();
  const movedAway = new Set(reschedules
    .filter(r => r.fromDate === selectedDayISO).map(r => r.customerId));
  const movedHere = new Set(reschedules
    .filter(r => r.toDate === selectedDayISO).map(r => r.customerId));

  // Keep the technician list current
  const techSel = document.getElementById('adminViewTech');
  if(techSel){
    const prev = adminViewTechId;
    techSel.innerHTML = '<option value="">All customers</option>';
    techniciansInOrder().forEach(t=>{
      const o = document.createElement('option');
      o.value = t.id; o.textContent = t.name;
      techSel.appendChild(o);
    });
    if(!adminRouteStarted) adminStartOnOwnRoute();
    // Whoever is signed in is always an option, even before the technician list
    // has arrived from the office — otherwise their own route would silently
    // fall back to everybody's on the first draw
    const me = (typeof currentUser === 'object' && currentUser) ? currentUser : null;
    const wanted = adminRouteStarted && prev === '' && adminViewTechId ? adminViewTechId : prev;
    // Anyone being looked at stays in the list even before the technician list
    // has arrived from the office; otherwise the choice would silently fall back
    // to everybody's route
    [me && me.id ? {id: me.id, name: me.name} : null,
     wanted ? {id: wanted, name: (lsGet('technicians') || []).reduce((n, t)=> t && t.id === wanted ? (t.name || n) : n, 'Technician')} : null]
      .forEach(who=>{
        if(!who || !who.id) return;
        if(Array.from(techSel.options).some(o => o.value === who.id)) return;
        const o = document.createElement('option');
        o.value = who.id;
        o.textContent = who.name || 'Technician';
        techSel.appendChild(o);
      });
    techSel.value = Array.from(techSel.options).some(o => o.value === wanted) ? wanted : '';
    adminViewTechId = techSel.value;
  }

  // Anyone finished on the day being viewed drops off — today, or any day before
  const baseCustomers = customers
    .filter(c => customerServicedOn(c, selectedHomeDay) && c.active !== false)
    // Their technician's off week (Oct 9)
    .filter(c => !skipsThisDay(c, selectedDayISO))
    .filter(c => !servicedOnDate(c, selectedDayISO))
    .filter(c => !movedAway.has(c.id))
    .filter(c => !adminViewTechId || c.technicianId === adminViewTechId);

  // Only a reschedule brings a customer onto a day here; a work order or task
  // is its own item and never adds their service
  const movedWho = movedOntoDate(reschedules, selectedDayISO);
  const movedInCustomers = customers.filter(c =>
    movedHere.has(c.id) && c.active !== false &&
    // Only for the technician doing them that day (everyone under All customers)
    (!adminViewTechId || movedHereFor(movedWho, c, adminViewTechId)) &&
    // Once serviced they drop off, exactly as a customer whose regular day it is
    !servicedOnDate(c, selectedDayISO) &&
    !baseCustomers.some(b => b.id === c.id));

  const todaysCustomers = orderCustomersForDay(selectedHomeDay,
    baseCustomers.concat(movedInCustomers));

  // Snapshot of the order as shown, so "Remove changes" can put back exactly
  // what was on screen rather than falling back to an older saved order.
  if(!pendingOrderIds) orderBeforeDrag = todaysCustomers.map(c => c.id);

  // Remaining out of total, counting down as visits are completed.
  // The route list hides finished customers, so count those separately.
  // Only the route being looked at (everyone's under All customers)
  const doneToday = customers.filter(cust =>
    cust.active !== false &&
    customerServicedOn(cust, selectedHomeDay) &&
    servicedOnDate(cust, selectedDayISO) &&
    (!adminViewTechId || String(cust.technicianId || '') === String(adminViewTechId))
  ).length;
  const remaining = todaysCustomers.length;
  const totalStops = remaining + doneToday;

  const stopEl = document.getElementById('homeStopCount');
  const stopLabelEl = document.getElementById('homeStopLabel');
  if(stopEl){
    // Always shown, even with no stops at all (0 of 0)
    stopEl.textContent = remaining + '/' + totalStops;
    stopEl.title = remaining + ' of ' + totalStops + ' stops left today';
  }
  if(stopLabelEl){
    stopLabelEl.textContent = 'stops';
  }

  // Jobs: every work order and task on this day counts as one, however many a
  // customer has, and each filter clean counts as one
  const cleanIds = new Set();
  (lsGet('scheduledFilterCleans') || [])
    .filter(s => s.status === 'scheduled' && s.date === selectedDayISO)
    .forEach(s => cleanIds.add(s.customerId));
  const jobTally = routeJobCounts(selectedDayISO, adminViewTechId);
  // Filter cleans are jobs now (Oct 3), counted in routeJobCounts
  const cleansLeft = 0;
  const cleansDone = 0;
  const jobCount = jobTally.open + cleansLeft;
  const jobsDone = jobTally.done + cleansDone;
  const jobsTotal = jobCount + jobsDone;

  const jobEl = document.getElementById('homeJobCount');
  const jobLabelEl = document.getElementById('homeJobLabel');
  if(jobEl){
    jobEl.textContent = jobCount + '/' + jobsTotal;
    jobEl.title = jobsTotal
      ? jobCount + ' of ' + jobsTotal + ' work orders, tasks and filter cleans left'
      : 'No work orders, tasks or filter cleans on this day';
  }
  if(jobLabelEl) jobLabelEl.textContent = 'jobs';

  const dateInfo = document.getElementById('homeDateInfo');
  const stopText = todaysCustomers.length === 1 ? '1 route stop' : todaysCustomers.length + ' route stops';
  const d = dateForWeekday(selectedHomeDay);
  const dateStr = d ? d.toLocaleDateString(undefined, {month:'long', day:'numeric', year:'numeric'}) : selectedHomeDay;
  dateInfo.textContent = dateStr + ' · ' + stopText;

  // Work orders and tasks are items of their own on the day they're scheduled,
  // not tied to anyone's service: listed after the service stops (or wherever
  // they were dragged), and gone only when the job itself is submitted
  const jobsOnTheirOwn = Array.from(routeJobCustomerIds(selectedDayISO, adminViewTechId))
    .map(id => customers.find(c => c.id === id))
    .filter(c => c && !c.deleted && c.active !== false);

  const looseTasks = routeLooseTasks(selectedDayISO, adminViewTechId);
  if(todaysCustomers.length === 0 && !jobsOnTheirOwn.length && !looseTasks.length){
    container.innerHTML = `<div class="empty">No remaining customers for today.</div>`;
    return;
  }
  container.innerHTML = '';
  // Rearranging is granted to a technician by name on the website, not set for
  // everyone at once. Admin access carries it.
  const canReorder = !!(currentUser && (currentUser.canReorderRoute === true || currentUser.isAdmin === true));
  todaysCustomers.forEach((c, idx)=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    // Whose service this is, so their jobs that day can sit just below it
    row.dataset.customerRow = c.id;
    row.style.flexWrap = 'nowrap';
    row.innerHTML = `<div style="display:flex;align-items:center;min-width:0;flex:1 1 auto;">
        <div style="min-width:0;flex:1 1 auto;">${custNameLineHtml(c, movedJustTodayTo(c, selectedDayISO), reservicedOn(c, selectedDayISO))}<div class="cust-meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.address || 'No address on file'}</div></div>
      </div>`;

    if(canReorder){
      row.dataset.custId = c.id;
      row.dataset.reorderKey = c.id;

      // Grab handle — touch-action:none stops the browser hijacking the gesture
      const handle = document.createElement('div');
      handle.className = 'route-grip';
      handle.textContent = '\u2261';
      handle.style.cssText = 'flex-shrink:0;width:40px;align-self:stretch;display:flex;'
        + 'align-items:center;justify-content:center;color:var(--muted);font-size:20px;'
        + 'cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;'
        + '-webkit-touch-callout:none;';
      attachTouchDrag(handle, row, container);
      row.insertBefore(handle, row.firstChild);

    }
    const rightWrap = document.createElement('div');
    rightWrap.style.display = 'flex';
    rightWrap.style.alignItems = 'center';
    rightWrap.style.gap = '10px';
    rightWrap.style.flexShrink = '0';
    // Directions and Skip Service live inside the drop-down panel
    const onWayBtn = document.createElement('button');
    onWayBtn.className = 'btn btn-secondary';
    // Fixed size on two lines so every row matches, whatever the address length
    // Locked size — never resizes for long names or addresses
    onWayBtn.style.cssText = 'flex:0 0 72px !important;width:72px !important;'
      + 'min-width:72px !important;max-width:72px !important;'
      + 'height:46px !important;min-height:46px;padding:0;'
      + 'margin-left:10px;font-size:11.5px;line-height:1.25;text-align:center;'
      + 'display:flex;align-items:center;justify-content:center;';
    onWayBtn.textContent = 'On my way';
    onWayBtn.addEventListener('click', (e)=>{
      e.stopPropagation();
      // Through the chooser, so a customer set to email gets one from the
      // office rather than a text being opened on this phone
      dispatchHeadsUp(c);
    });
    rightWrap.appendChild(onWayBtn);
    const chev = document.createElement('div');
    chev.className = 'chev';
    chev.textContent = '›';
    rightWrap.appendChild(chev);
    row.appendChild(rightWrap);
    row.addEventListener('click', ()=>{
      // Slide open a briefing panel first, rather than jumping straight in
      const existing = container.querySelector('.route-brief[data-for="' + c.id + '"]');
      // An open job closes too: only one open at a time (Oct 20)
      container.querySelectorAll('.route-brief, .route-job-brief').forEach(p => p.remove());
      container.querySelectorAll('.chev').forEach(x => x.textContent = '\u203A');
      if(existing){ return; }
      chev.textContent = '\u2039';

      const panel = document.createElement('div');
      panel.className = 'route-brief';
      panel.dataset.for = c.id;
      panel.style.cssText = 'background:var(--surface-alt);border-radius:10px;padding:18px 20px;margin:0 0 14px;font-size:16px;line-height:1.85;animation:briefIn .16s ease;';

      // Phone first — a tech usually wants this before anything else
      if(c.phone){
        const line = document.createElement('div');
        line.style.marginBottom = '2px';
        const strong = document.createElement('strong');
        strong.textContent = '\ud83d\udcde Phone: ';
        line.appendChild(strong);
        const tel = document.createElement('a');
        // tel: opens the dialer with the number ready, without placing the call
        tel.href = 'tel:' + c.phone.replace(/[^0-9+]/g, '');
        tel.textContent = c.phone;
        tel.style.cssText = 'color:var(--teal-deep);font-weight:700;text-decoration:underline;';
        tel.addEventListener('click', (ev)=> ev.stopPropagation());
        line.appendChild(tel);
        panel.appendChild(line);
      }

      // Their email under the phone (Oct 21, admin app only): pressing it
      // opens a new email in the phone's own mail app. Each of their emails
      // on its own line; a long one scrolls rather than wrapping.
      const emails = typeof customerEmailList === 'function' ? customerEmailList(c) : (c.email ? [c.email] : []);
      emails.forEach((addr, i)=>{
        const line = document.createElement('div');
        line.style.cssText = 'margin-bottom:2px;display:flex;align-items:baseline;gap:4px;min-width:0;' + (i ? 'padding-left:28px;' : '');
        if(!i){
          const strong = document.createElement('strong');
          strong.textContent = '\u2709\ufe0f Email: ';
          strong.style.flex = '0 0 auto';
          line.appendChild(strong);
        }
        const mail = document.createElement('a');
        mail.href = 'mailto:' + encodeURIComponent(addr).replace(/%40/g, '@');
        mail.textContent = addr;
        mail.style.cssText = 'color:var(--teal-deep);font-weight:700;text-decoration:underline;';
        mail.addEventListener('click', (ev)=> ev.stopPropagation());
        const box = document.createElement('span');
        box.style.cssText = 'flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;';
        box.appendChild(mail);
        line.appendChild(box);
        panel.appendChild(line);
        try{ requestAnimationFrame(()=> marqueeIfCut(box)); }catch(e){}
      });

      const bits = [];
      if(c.neighborhoodGateCode) bits.push(['\ud83d\udd11 Neighborhood gate', c.neighborhoodGateCode]);
      if(c.gateCode) bits.push(['\ud83d\udd11 Yard gate', c.gateCode]);
      const dogNames = (c.dogs || []).map(d => d.name).filter(Boolean);
      if(dogNames.length) bits.push([dogNames.length === 1 ? '\ud83d\udc15 Dog' : '\ud83d\udc15 Dogs', dogNames.join(', ')]);

      bits.forEach(([lbl, val])=>{
        const line = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = lbl + ': ';
        line.appendChild(strong);
        line.appendChild(document.createTextNode(val));
        panel.appendChild(line);
      });

      const btnRow = document.createElement('div');
      btnRow.className = 'btn-row';
      btnRow.style.marginTop = '16px';
      btnRow.style.flexWrap = 'wrap';

      if(true){
        const reschedBtn = document.createElement('button');
        reschedBtn.className = 'btn btn-ghost';
        reschedBtn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
        reschedBtn.textContent = 'Reschedule';
        reschedBtn.addEventListener('click', (e)=>{
          e.stopPropagation();
          openRescheduleModal(c);
        });
        btnRow.appendChild(reschedBtn);
      }

      const directionsBtn = document.createElement('button');
      directionsBtn.className = 'btn btn-ghost';
      directionsBtn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
      directionsBtn.textContent = 'Directions';
      directionsBtn.addEventListener('click', (e)=>{
        e.stopPropagation();
        openDirections(c);
      });
      btnRow.appendChild(directionsBtn);
      // Share their address or contact (Oct 12): admins only
      if(isAdminUser()){
        const shareBtn = document.createElement('button');
        shareBtn.className = 'btn btn-ghost';
        shareBtn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
        shareBtn.textContent = 'Share';
        shareBtn.addEventListener('click', (e)=>{ e.stopPropagation(); openShareCustomer(c); });
        btnRow.appendChild(shareBtn);
      }

      const skipBtn2 = document.createElement('button');
      skipBtn2.className = 'btn btn-ghost';
      skipBtn2.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;background:var(--rust);color:#fff;border:1px solid var(--rust);';   // red, white words (Oct 21)
      skipBtn2.textContent = 'Skip Service';
      skipBtn2.addEventListener('click', (e)=>{
        e.stopPropagation();
        skipService(c);
      });
      btnRow.appendChild(skipBtn2);

      if(c.accessNotes){
        const notesBtn = document.createElement('button');
        notesBtn.className = 'btn btn-ghost';
        notesBtn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
        notesBtn.textContent = 'Access notes';
        notesBtn.addEventListener('click', (e)=>{
          e.stopPropagation();
          const overlay = document.createElement('div');
          overlay.className = 'confirm-overlay';
          overlay.innerHTML = `
            <div class="confirm-box" style="max-width:420px;">
              <h3 style="font-size:15px;margin:0 0 10px;">${c.name} — access notes</h3>
              <div style="font-size:14px;line-height:1.6;white-space:pre-wrap;margin-bottom:14px;">${c.accessNotes}</div>
              <div class="btn-row"><button class="btn btn-primary" id="anClose" style="flex:1;">Close</button></div>
            </div>`;
          document.body.appendChild(overlay);
          const done = ()=> document.body.removeChild(overlay);
          overlay.querySelector('#anClose').addEventListener('click', done);
          overlay.addEventListener('click', (ev)=>{ if(ev.target === overlay) done(); });
        });
        btnRow.appendChild(notesBtn);
      }

      const startBtn = document.createElement('button');
      startBtn.className = 'btn btn-primary';
      startBtn.style.cssText = 'flex:1;padding:10px 14px;font-size:14px;';
      // Only today's route can be worked, so say so rather than letting them
      // press it and be turned away
      const isToday = viewingToday();
      startBtn.textContent = isToday ? 'Start visit \u2192' : 'Service this day \u2192';
      if(!isToday){
        startBtn.style.background = 'var(--gold)';
        startBtn.style.borderColor = 'var(--gold)';
        startBtn.title = 'Not today\u2019s route — the report will be dated for the day shown';
      }
      startBtn.addEventListener('click', (e)=>{
        e.stopPropagation();
        openVisit(c.id);
      });
      btnRow.appendChild(startBtn);
      panel.appendChild(btnRow);

      row.after(panel);
    });
    container.appendChild(row);
  });
  // By default a job sits just below its customer's service when they're on
  // the route that day, and at the bottom otherwise. Separate items either way:
  // submitting one never submits the other, and a dragged job keeps its place.
  // Oct 14: once the customer's service is done their job stays where they
  // were on the route, not dropped to the bottom
  const dayAllIds = (()=>{
    try{
      const all = customers.filter(x => x && x.active !== false && customerServicedOn(x, selectedHomeDay)
        && !skipsThisDay(x, selectedDayISO) && !movedAway.has(x.id) && (!adminViewTechId || x.technicianId === adminViewTechId));
      const moved = customers.filter(x => x && movedHere.has(x.id) && x.active !== false
        && (!adminViewTechId || movedHereFor(movedWho, x, adminViewTechId)) && !all.some(b => b.id === x.id));
      return orderCustomersForDay(selectedHomeDay, all.concat(moved)).map(x => x.id);
    }catch(e){ return []; }
  })();
  jobsOnTheirOwn.forEach(c=>{
    const before = container.children.length;
    appendRouteJobRows(container, c, routeJobsFor(c.id, selectedDayISO, adminViewTechId), selectedDayISO, canReorder);
    const added = Array.from(container.children).slice(before);
    let anchor = routeJobAnchor(container, c.id, dayAllIds, added);
    if(!anchor) return;
    added.forEach(r => { anchor.after(r); anchor = r; });
  });
  if(looseTasks.length) appendRouteJobRows(container, null, looseTasks, selectedDayISO, canReorder);
  placeChosenJobs(container, dayAllIds);
  placeMovedJobs(container, selectedHomeDay);
}

function techVersion_renderHomeList(){
  renderDayTabs();
  renderWeekLabel();
  renderRouteTasks();
  const container = document.getElementById('homeCustomerList');
  const today = todayDateStr();
  const selDate = dateForWeekday(selectedHomeDay);
  const selectedDayISO = selDate
    ? new Date(selDate.getTime() - selDate.getTimezoneOffset() * 60000).toISOString().slice(0,10)
    : '';
  // Regular route: customers whose service day matches
  const routeCustomers = customers
    .filter(c => customerServicedOn(c, selectedHomeDay) && c.active !== false)
    // Only customers assigned to the signed-in technician appear on their route
    .filter(c => currentUser ? c.technicianId === currentUser.id : false)
    // An off week: only the customers still serviced then (Oct 9)
    .filter(c => !skipsThisDay(c, selectedDayISO))
    // Done on that day, or since: a Friday customer caught up on Monday drops
    // off Friday's route rather than sitting there for good
    .filter(c => !servicedForDay(c, selectedDayISO));

  // One-off reschedules: pull people off this date, add anyone moved onto it
  const reschedules = loadReschedules();
  const movedAway = new Set(reschedules
    .filter(r => r.fromDate === selectedDayISO)
    .map(r => r.customerId));
  const movedHere = new Set(reschedules
    .filter(r => r.toDate === selectedDayISO)
    .map(r => r.customerId));

  // Scheduled filter cleans land on their specific date, for the assigned tech
  // Filter cleans are jobs now (Oct 3): they no longer add the customer's service
  const filterCleanIds = new Set();


  const extraFilterCustomers = customers.filter(c =>
    // Only a filter clean or a reschedule brings a customer onto a day. A work
    // order or task is its own item and never adds their service.
    // A customer moved onto this date only for their own technician; a
    // reschedule is shared with every phone
    (filterCleanIds.has(c.id) || (currentUser && movedHereFor(movedOntoDate(reschedules, selectedDayISO), c, currentUser.id))) &&
    c.active !== false &&
    // Once serviced they drop off, exactly as a customer whose regular day it
    // is. Without this a customer moved in for the day stayed on the list
    // after their report was submitted.
    !servicedForDay(c, selectedDayISO) &&
    !routeCustomers.some(r => r.id === c.id));

  // Filter cleans in the order their group was put in on the website (then
  // anyone moved onto the day)
  const cleanOrder = {};
  (lsGet('scheduledFilterCleans') || [])
    .filter(sc => sc.status === 'scheduled' && sc.date === selectedDayISO && currentUser && sc.technicianId === currentUser.id)
    .forEach(sc => { cleanOrder[sc.customerId] = typeof sc.order === 'number' ? sc.order : 9999; });
  const orderOf = c => (c.id in cleanOrder) ? cleanOrder[c.id] : 99999;
  extraFilterCustomers.sort((a, b) => orderOf(a) - orderOf(b));

  const todaysCustomers = orderCustomersForDay(selectedHomeDay,
    routeCustomers
      .filter(c => !movedAway.has(c.id))
      .concat(extraFilterCustomers));

  // Snapshot of the order as shown, so "Remove changes" can put back exactly
  // what was on screen rather than falling back to an older saved order.
  if(!pendingOrderIds) orderBeforeDrag = todaysCustomers.map(c => c.id);

  // Remaining out of total, counting down as visits are completed.
  // The route list hides finished customers, so count those separately.
  // Only this technician's own customers count as their finished stops
  const doneToday = customers.filter(cust =>
    cust.active !== false &&
    cust.lastServicedDate === today &&
    customerServicedOn(cust, selectedHomeDay) &&
    !!currentUser && String(cust.technicianId || '') === String(currentUser.id)
  ).length;
  const remaining = todaysCustomers.length;
  const totalStops = remaining + (weekOffset === 0 ? doneToday : 0);

  const stopEl = document.getElementById('homeStopCount');
  const stopLabelEl = document.getElementById('homeStopLabel');
  if(stopEl){
    // Always shown, even with no stops at all (0 of 0)
    stopEl.textContent = remaining + '/' + totalStops;
    stopEl.title = remaining + ' of ' + totalStops + ' stops left today';
  }
  if(stopLabelEl){
    stopLabelEl.textContent = 'stops';
  }

  // Jobs: every work order and task on this day counts as one, however many a
  // customer has, and each filter clean counts as one
  const jobTech = currentUser ? currentUser.id : '__none__';
  const jobTally = routeJobCounts(selectedDayISO, jobTech);
  const cleansLeft = todaysCustomers.filter(cust => filterCleanIds.has(cust.id)).length;
  // Filter cleans finished today still count toward the total
  const cleansDone = customers.filter(cust =>
    cust.active !== false && cust.lastServicedDate === today && filterCleanIds.has(cust.id)).length;
  const jobCount = jobTally.open + cleansLeft;
  const jobsDone = jobTally.done + (weekOffset === 0 ? cleansDone : 0);
  const jobsTotal = jobCount + jobsDone;

  const jobEl = document.getElementById('homeJobCount');
  const jobLabelEl = document.getElementById('homeJobLabel');
  if(jobEl){
    jobEl.textContent = jobCount + '/' + jobsTotal;
    jobEl.title = jobsTotal
      ? jobCount + ' of ' + jobsTotal + ' work orders, tasks and filter cleans left'
      : 'No work orders, tasks or filter cleans on this day';
  }
  if(jobLabelEl) jobLabelEl.textContent = 'jobs';

  const dateInfo = document.getElementById('homeDateInfo');
  const stopText = todaysCustomers.length === 1 ? '1 route stop' : todaysCustomers.length + ' route stops';
  const d = dateForWeekday(selectedHomeDay);
  const dateStr = d ? d.toLocaleDateString(undefined, {month:'long', day:'numeric', year:'numeric'}) : selectedHomeDay;
  dateInfo.textContent = dateStr + ' · ' + stopText;

  // Work orders and tasks are items of their own on the day they're scheduled,
  // not tied to anyone's service: listed after the service stops (or wherever
  // they were dragged), and gone only when the job itself is submitted
  const jobsOnTheirOwn = Array.from(routeJobCustomerIds(selectedDayISO, currentUser ? currentUser.id : '__none__'))
    .map(id => customers.find(c => c.id === id))
    .filter(c => c && !c.deleted && c.active !== false);

  const looseTasks = routeLooseTasks(selectedDayISO, currentUser ? currentUser.id : '__none__');
  if(todaysCustomers.length === 0 && !jobsOnTheirOwn.length && !looseTasks.length){
    container.innerHTML = `<div class="empty">No remaining customers for today.</div>`;
    return;
  }
  container.innerHTML = '';
  // Rearranging is granted to a technician by name on the website, not set for
  // everyone at once. Admin access carries it.
  const canReorder = !!(currentUser && (currentUser.canReorderRoute === true || currentUser.isAdmin === true));
  todaysCustomers.forEach((c, idx)=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    // Whose service this is, so their jobs that day can sit just below it
    row.dataset.customerRow = c.id;
    row.style.flexWrap = 'nowrap';
    row.innerHTML = `<div style="display:flex;align-items:center;min-width:0;flex:1 1 auto;">
        <div style="min-width:0;flex:1 1 auto;">${custNameLineHtml(c, movedJustTodayTo(c, selectedDayISO), reservicedOn(c, selectedDayISO))}<div class="cust-meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.address || 'No address on file'}</div></div>
      </div>`;

    if(canReorder){
      row.dataset.custId = c.id;
      row.dataset.reorderKey = c.id;

      // Grab handle — touch-action:none stops the browser hijacking the gesture
      const handle = document.createElement('div');
      handle.className = 'route-grip';
      handle.textContent = '\u2261';
      handle.style.cssText = 'flex-shrink:0;width:40px;align-self:stretch;display:flex;'
        + 'align-items:center;justify-content:center;color:var(--muted);font-size:20px;'
        + 'cursor:grab;touch-action:none;-webkit-user-select:none;user-select:none;'
        + '-webkit-touch-callout:none;';
      attachTouchDrag(handle, row, container);
      row.insertBefore(handle, row.firstChild);

    }
    const rightWrap = document.createElement('div');
    rightWrap.style.display = 'flex';
    rightWrap.style.alignItems = 'center';
    rightWrap.style.gap = '10px';
    rightWrap.style.flexShrink = '0';
    // Directions and Skip Service live inside the drop-down panel
    const onWayBtn = document.createElement('button');
    onWayBtn.className = 'btn btn-secondary';
    // Fixed size on two lines so every row matches, whatever the address length
    // Locked size — never resizes for long names or addresses
    onWayBtn.style.cssText = 'flex:0 0 72px !important;width:72px !important;'
      + 'min-width:72px !important;max-width:72px !important;'
      + 'height:46px !important;min-height:46px;padding:0;'
      + 'margin-left:10px;font-size:11.5px;line-height:1.25;text-align:center;'
      + 'display:flex;align-items:center;justify-content:center;';
    onWayBtn.textContent = 'On my way';
    onWayBtn.addEventListener('click', (e)=>{
      e.stopPropagation();
      // Through the chooser, so a customer set to email gets one from the
      // office rather than a text being opened on this phone
      dispatchHeadsUp(c);
    });
    rightWrap.appendChild(onWayBtn);
    const chev = document.createElement('div');
    chev.className = 'chev';
    chev.textContent = '›';
    rightWrap.appendChild(chev);
    row.appendChild(rightWrap);
    row.addEventListener('click', ()=>{
      // Slide open a briefing panel first, rather than jumping straight in
      const existing = container.querySelector('.route-brief[data-for="' + c.id + '"]');
      // An open job closes too: only one open at a time (Oct 20)
      container.querySelectorAll('.route-brief, .route-job-brief').forEach(p => p.remove());
      container.querySelectorAll('.chev').forEach(x => x.textContent = '\u203A');
      if(existing){ return; }
      chev.textContent = '\u2039';

      const panel = document.createElement('div');
      panel.className = 'route-brief';
      panel.dataset.for = c.id;
      panel.style.cssText = 'background:var(--surface-alt);border-radius:10px;padding:18px 20px;margin:0 0 14px;font-size:16px;line-height:1.85;animation:briefIn .16s ease;';

      // Phone first — a tech usually wants this before anything else
      if(c.phone){
        const line = document.createElement('div');
        line.style.marginBottom = '2px';
        const strong = document.createElement('strong');
        strong.textContent = '\ud83d\udcde Phone: ';
        line.appendChild(strong);
        const tel = document.createElement('a');
        // tel: opens the dialer with the number ready, without placing the call
        tel.href = 'tel:' + c.phone.replace(/[^0-9+]/g, '');
        tel.textContent = c.phone;
        tel.style.cssText = 'color:var(--teal-deep);font-weight:700;text-decoration:underline;';
        tel.addEventListener('click', (ev)=> ev.stopPropagation());
        line.appendChild(tel);
        panel.appendChild(line);
      }

      const bits = [];
      if(c.neighborhoodGateCode) bits.push(['\ud83d\udd11 Neighborhood gate', c.neighborhoodGateCode]);
      if(c.gateCode) bits.push(['\ud83d\udd11 Yard gate', c.gateCode]);
      const dogNames = (c.dogs || []).map(d => d.name).filter(Boolean);
      if(dogNames.length) bits.push([dogNames.length === 1 ? '\ud83d\udc15 Dog' : '\ud83d\udc15 Dogs', dogNames.join(', ')]);

      bits.forEach(([lbl, val])=>{
        const line = document.createElement('div');
        const strong = document.createElement('strong');
        strong.textContent = lbl + ': ';
        line.appendChild(strong);
        line.appendChild(document.createTextNode(val));
        panel.appendChild(line);
      });

      const btnRow = document.createElement('div');
      btnRow.className = 'btn-row';
      btnRow.style.marginTop = '16px';
      btnRow.style.flexWrap = 'wrap';

      if(currentUser && currentUser.isAdmin){
        const reschedBtn = document.createElement('button');
        reschedBtn.className = 'btn btn-ghost';
        reschedBtn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
        reschedBtn.textContent = 'Reschedule';
        reschedBtn.addEventListener('click', (e)=>{
          e.stopPropagation();
          openRescheduleModal(c);
        });
        btnRow.appendChild(reschedBtn);
      }

      const directionsBtn = document.createElement('button');
      directionsBtn.className = 'btn btn-ghost';
      directionsBtn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
      directionsBtn.textContent = 'Directions';
      directionsBtn.addEventListener('click', (e)=>{
        e.stopPropagation();
        openDirections(c);
      });
      btnRow.appendChild(directionsBtn);

      const skipBtn2 = document.createElement('button');
      skipBtn2.className = 'btn btn-ghost';
      skipBtn2.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;background:var(--rust);color:#fff;border:1px solid var(--rust);';   // red, white words (Oct 21)
      skipBtn2.textContent = 'Skip Service';
      skipBtn2.addEventListener('click', (e)=>{
        e.stopPropagation();
        skipService(c);
      });
      btnRow.appendChild(skipBtn2);

      if(c.accessNotes){
        const notesBtn = document.createElement('button');
        notesBtn.className = 'btn btn-ghost';
        notesBtn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;color:#000;';
        notesBtn.textContent = 'Access notes';
        notesBtn.addEventListener('click', (e)=>{
          e.stopPropagation();
          const overlay = document.createElement('div');
          overlay.className = 'confirm-overlay';
          overlay.innerHTML = `
            <div class="confirm-box" style="max-width:420px;">
              <h3 style="font-size:15px;margin:0 0 10px;">${c.name} — access notes</h3>
              <div style="font-size:14px;line-height:1.6;white-space:pre-wrap;margin-bottom:14px;">${c.accessNotes}</div>
              <div class="btn-row"><button class="btn btn-primary" id="anClose" style="flex:1;">Close</button></div>
            </div>`;
          document.body.appendChild(overlay);
          const done = ()=> document.body.removeChild(overlay);
          overlay.querySelector('#anClose').addEventListener('click', done);
          overlay.addEventListener('click', (ev)=>{ if(ev.target === overlay) done(); });
        });
        btnRow.appendChild(notesBtn);
      }

      const startBtn = document.createElement('button');
      startBtn.className = 'btn btn-primary';
      startBtn.style.cssText = 'flex:1;padding:10px 14px;font-size:14px;';
      // Only today's route can be worked, so say so rather than letting them
      // press it and be turned away
      const isToday = viewingToday();
      // A report already begun for this customer should say so. "Start visit"
      // on a half-finished report reads like it would throw the work away.
      const inProgress = visitDraft && visitDraft.customerId === c.id
        && typeof visitHasAnything === 'function';
      const resuming = isToday && (
        (pendingVisit && pendingVisit.customerId === c.id
          && Object.keys(pendingVisit.doneSections || {}).length > 0)
        || (visitDraft && visitDraft.customerId === c.id && visitDraft.values
            && Object.keys(visitDraft.values).some(k => visitDraft.values[k] !== ''))
      );
      startBtn.textContent = !isToday ? 'Not today\u2019s route'
        : (resuming ? 'Carry on with this report \u2192' : 'Start visit \u2192');
      if(!isToday){
        startBtn.style.opacity = '0.45';
        startBtn.style.cursor = 'not-allowed';
        startBtn.title = 'Service reports can only be logged on the day the work is done';
      }
      startBtn.addEventListener('click', (e)=>{
        e.stopPropagation();
        openVisit(c.id);
      });
      btnRow.appendChild(startBtn);
      panel.appendChild(btnRow);

      row.after(panel);
    });
    container.appendChild(row);
  });
  // By default a job sits just below its customer's service when they're on
  // the route that day, and at the bottom otherwise. Separate items either way:
  // submitting one never submits the other, and a dragged job keeps its place.
  // Oct 14: once the customer's service is done their job stays where they
  // were on the route, not dropped to the bottom: just after the stop that came
  // before them (or first, if they were first)
  const dayAllIds = (()=>{
    try{
      const mine = customers.filter(x => x && x.active !== false && customerServicedOn(x, selectedHomeDay)
        && currentUser && x.technicianId === currentUser.id && !skipsThisDay(x, selectedDayISO) && !movedAway.has(x.id));
      const movedIn = customers.filter(x => x && x.active !== false && currentUser
        && movedHereFor(movedOntoDate(reschedules, selectedDayISO), x, currentUser.id) && !mine.some(m => m.id === x.id));
      return orderCustomersForDay(selectedHomeDay, mine.concat(movedIn)).map(x => x.id);
    }catch(e){ return []; }
  })();
  jobsOnTheirOwn.forEach(c=>{
    const before = container.children.length;
    appendRouteJobRows(container, c, routeJobsFor(c.id, selectedDayISO, currentUser ? currentUser.id : '__none__'), selectedDayISO, canReorder);
    const added = Array.from(container.children).slice(before);
    let anchor = routeJobAnchor(container, c.id, dayAllIds, added);
    if(!anchor) return;
    added.forEach(r => { anchor.after(r); anchor = r; });
  });
  if(looseTasks.length) appendRouteJobRows(container, null, looseTasks, selectedDayISO, canReorder);
  placeChosenJobs(container, dayAllIds);
  placeMovedJobs(container, selectedHomeDay);
}

function servicedDateStr(){
  const d = new Date();
  d.setDate(d.getDate() + servicedDayOffset);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function renderServicedDayLabel(){
  const el = document.getElementById('servicedDayLabel');
  if(!el) return;
  const d = new Date();
  d.setDate(d.getDate() + servicedDayOffset);
  el.textContent = servicedDayOffset === 0 ? 'Today'
    : servicedDayOffset === -1 ? 'Yesterday'
    : d.toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'});
  const next = document.getElementById('servicedNextDay');
  if(next) next.disabled = servicedDayOffset >= 0;      // nothing has been serviced tomorrow
}

function stepServicedDay(by){
  servicedDayOffset = Math.min(0, servicedDayOffset + by);
  renderServicedList();
}

// A Serviced row as a dropdown (Nov 16). `row` is the row as before; `actions` is
// [label, handler] pairs shown inside once the row is tapped.
function servicedDropdown(row, actions){
  const wrap = document.createElement('div');
  wrap.className = 'serviced-item';
  wrap.dataset.doneAt = row.dataset.doneAt || '';
  const chev = document.createElement('span');
  chev.className = 'sv-chev';
  chev.textContent = '\u25BE';
  row.appendChild(chev);
  const panel = document.createElement('div');
  panel.className = 'sv-panel';
  actions.filter(Boolean).forEach(([label, fn])=>{
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'btn btn-secondary';
    b.textContent = label;
    b.addEventListener('click', e=>{ e.stopPropagation(); fn(); });
    panel.appendChild(b);
  });
  row.style.cursor = 'pointer';
  row.addEventListener('click', ()=>{
    if(viewJustChanged()) return;
    // One open at a time (Nov 16): opening this one closes whichever was open
    if(!wrap.classList.contains('open') && wrap.parentElement)
      wrap.parentElement.querySelectorAll('.serviced-item.open').forEach(o => o.classList.remove('open'));
    wrap.classList.toggle('open');
  });
  wrap.appendChild(row);
  wrap.appendChild(panel);
  return wrap;
}

// Open a saved report on the Reports side (customer, and the date or job it was for)
async function openServicedReport(customer, which, opts){
  opts = opts || {};
  if(!opts.from && viewJustChanged()) return;
  reportOpenedFrom = opts.from || null;
  if(!opts.from && currentViewName !== 'serviced' && currentViewName !== 'report') return;
  const sel = document.getElementById('reportCustomerSelect');
  if(sel){ populateCustomerSelect(sel, 'Add a customer first'); sel.value = customer.id; }
  if(typeof syncReportCustomerSearchField === 'function') syncReportCustomerSearchField();
  await refreshDateSelector(customer.id);
  const dateSel = document.getElementById('reportReadingSelect');
  if(dateSel){
    const today = todayDateStr();
    const match = which
      ? Array.from(dateSel.options).find(o => o.value === which)
      : Array.from(dateSel.options).find(o => o.value === today || o.value === today + '|redo');
    if(match){ dateSel.value = match.value; await renderDateReport(customer.id, match.value); }
  }
  const btnReports = document.getElementById('btnReportModeReports');
  if(btnReports && isAdminUser()) btnReports.click();
  if(currentViewName !== 'report') switchView('report', {skipRefresh: true});
  window.scrollTo({top: 0, behavior: 'smooth'});
}

// A day pressed in a visit's service history table opens that day's report on the Reports
// tab (Dec 3). The visit is kept as it is, so Back or the Today tab returns to it.
async function openHistoryDayReport(customerId, key){
  if(!isAdminUser() || currentViewName !== 'visit' || viewJustChanged()) return;
  const customer = customers.find(c => c.id === customerId);
  if(!customer || !key) return;
  try{ captureVisitDraft(); if(currentVisitFountainId && typeof stashFountainDraft === 'function') stashFountainDraft(); }catch(e){ weirProblem('openHistoryDayReport', e); }
  await openServicedReport(customer, key, {from: {view: 'visit', customerId: customerId}});
}

function renderServicedList(){
  const container = document.getElementById('servicedList');
  if(!container) return;
  renderServicedDayLabel();
  const heading = document.getElementById('servicedHeading');
  if(heading) heading.textContent = servicedDayOffset === 0 ? 'Serviced today' : 'Serviced that day';
  const today = servicedDateStr();
  // One row per service done that day: a customer serviced for two of their
  // days (Wednesday and Thursday) shows twice, each with the day it was for,
  // and each Reservice brings back only its own day
  const servicedRows = [];
  // A technician sees only the pools assigned to them, plus any moved to them
  // just for that day; an admin sees everyone's
  let me = null;
  try{
    me = isAdminUser() ? (renderServicedTechPicker() || null)
       : (currentUser ? String(currentUser.id) : null);
  }catch(e){}
  const moves = me ? loadReschedules() : [];
  // Who a service belongs to: whoever did it; for one noted before that was
  // kept, their technician (or whoever it was moved to that day)
  const isMine = (c, dayISO, by) => !me || (by ? String(by) === me : (String(c.technicianId || '') === me
    || moves.some(r => r && r.customerId === c.id && r.technicianId && String(r.technicianId) === me
         && (r.toDate === today || (dayISO && r.toDate === dayISO)))));
  customers.filter(c => c.active !== false).forEach(c=>{
    const done = (Array.isArray(c.servicedFor) ? c.servicedFor : []).filter(x => x && x.on === today && isMine(c, x.day, x.by));
    if(!isMine(c, null) && done.length === 0) return;
    const days = Array.from(new Set(done.map(x => x.day)));
    if(days.length) days.forEach(d => servicedRows.push({c, day: d}));
    // Only a record from before each service was noted (no entry at all for
    // today) falls back to "serviced today"; one done today by someone else
    // stays theirs alone
    else if(c.lastServicedDate === today
            && !(Array.isArray(c.servicedFor) ? c.servicedFor : []).some(x => x && x.on === today)) servicedRows.push({c, day: null});
  });
  const servicedCustomers = servicedRows
    // Most recently serviced at the top, the longest ago at the bottom. Anything
    // logged before visit times were tracked has none, so it sits at the very
    // bottom rather than disappearing.
    .sort((a,b)=> (b.c.lastServicedAt || '').localeCompare(a.c.lastServicedAt || '') || String(b.day || '').localeCompare(String(a.day || '')));
  // Work orders, filter cleans, pool drains and tasks finished that day, for an
  // admin (Oct 10): they leave Today once done and are found here instead
  const finishedJobs = isAdminUser() ? servicedJobsOn(today, me) : [];
  if(servicedCustomers.length === 0 && finishedJobs.length === 0){
    container.innerHTML = '<div class="empty">'
      + (servicedDayOffset === 0 ? 'No one\'s been serviced yet today.' : 'Nobody was serviced that day.')
      + '</div>';
    return;
  }
  container.innerHTML = '';
  finishedJobs.forEach(job => container.appendChild(servicedJobRow(job)));
  const showsDay = servicedCustomers.some(x => x.day);
  servicedCustomers.forEach(entry=>{
    const c = entry.c;
    const forDay = entry.day
      ? 'For ' + new Date(entry.day + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}) + ' \u00b7 '
      : '';
    const row = document.createElement('div');
    row.className = 'cust-row';
    const durationBadge = c.lastServiceDurationMs
      ? `<span class="mono" style="background:var(--teal-pale);color:var(--teal-deep);font-weight:700;font-size:11px;padding:3px 8px;border-radius:20px;margin-left:8px;white-space:nowrap;display:inline-block;">${formatDuration(c.lastServiceDurationMs)}</span>`
      : '';
    row.innerHTML = `<div style="min-width:0;flex:1 1 auto;"><div class="cust-name" style="display:flex;align-items:center;min-width:0;"><span class="cust-name-text" style="flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;">${c.name}</span><span style="flex:0 0 auto;">${durationBadge}</span></div><div class="cust-meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${showsDay ? forDay : ''}${c.address || 'No address on file'}</div></div>`;
    row.dataset.doneAt = c.lastServicedAt || '';
    container.appendChild(servicedDropdown(row, [
      ['View report', ()=> openServicedReport(c, null)],
      isAdminUser() ? ['Corrections', ()=> startCorrection(c)] : null,
      ['Reschedule', ()=> reserviceCustomer(c, entry.day)]
    ]));
  });
  // Jobs and services together, the most recent at the top
  if(finishedJobs.length){
    Array.from(container.children)
      .sort((a, b) => String(b.dataset.doneAt || '').localeCompare(String(a.dataset.doneAt || '')))
      .forEach(el => container.appendChild(el));
  }
}

// Finished jobs on a day (by when they were done), for one technician or everyone
function servicedJobsOn(iso, techId){
  const localDay = t => { const d = new Date(t); return isNaN(d) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); };
  const whose = x => !techId || String(x.doneBy || x.technicianId || '') === String(techId)
    || (!x.doneBy && Array.isArray(x.technicianIds) && x.technicianIds.map(String).indexOf(String(techId)) !== -1);
  const out = [];
  [['scheduledWorkOrders', 'work order', 'wo:'], ['scheduledFilterCleans', 'filter clean', 'fc:'], ['scheduledPoolDrains', 'pool drain', 'pd:']]
    .forEach(([key, kind, pre])=>{
      (lsGet(key) || []).forEach(j=>{
        if(!j || j.status !== 'done' || !j.doneAt || localDay(j.doneAt) !== iso || !whose(j)) return;
        out.push({kind, id: j.id, report: pre + j.id, customerId: j.customerId, doneAt: j.doneAt, durationMs: j.doneDurationMs, skipped: jobWasSkipped(j),
          title: kind === 'work order' ? (j.title || 'Work order') : kind === 'pool drain' ? drainTitle(j) : kind === 'filter clean' ? fcTitle(j) : jobKindLabel(kind)});
      });
    });
  (lsGet('tasks') || []).forEach(t=>{
    if(!t || !t.done || !t.doneAt || localDay(t.doneAt) !== iso || !whose(t)) return;
    const ids = (t.customerIds || []).length ? t.customerIds : (t.customerId ? [t.customerId] : ['']);
    ids.forEach(cid => out.push({kind: 'task', id: t.id, report: cid ? 'tk:' + t.id : '', customerId: cid, doneAt: t.doneAt, durationMs: t.doneDurationMs, skipped: jobWasSkipped(t), title: t.title || 'Task'}));
  });
  // One row per job (Nov 14): a job rescheduled from Serviced and done again the same day
  // shows only its latest one; the earlier one stays in the records
  const copyOf = deviceGet('jobCopyOf') || {};
  if(Object.keys(copyOf).length){
    const older = new Set();
    out.forEach(x=>{ let p = copyOf[String(x.id)], n = 0; while(p && n++ < 50){ older.add(String(p)); p = copyOf[p]; } });
    return out.filter(x => !older.has(String(x.id)));
  }
  return out;
}

// Corrections on a finished job (Nov 15): change what was written on it. It stays
// done, nothing is sent again, and the change goes to the office like any other.
function correctDoneJob(job){
  const LISTS = {'work order': 'scheduledWorkOrders', 'filter clean': 'scheduledFilterCleans', 'pool drain': 'scheduledPoolDrains', 'task': 'tasks'};
  const list = LISTS[job.kind];
  if(!list) return;
  const rec = (lsGet(list) || []).find(x => x && String(x.id) === String(job.id));
  if(!rec){ showToast('That job is no longer here'); return; }
  const customer = job.customerId ? customers.find(c => String(c.id) === String(job.customerId)) : null;
  const srcKey = job.kind === 'task' ? 'task:' + rec.id + ':' + (job.customerId || 'none') : job.kind + ':' + rec.id;
  // The same page the technician filled in, opened on the finished job (Nov 16)
  openJobPage(customer, {
    kind: job.kind, id: rec.id, key: srcKey + ':fix', sourceKey: srcKey, correcting: true,
    customerId: job.customerId || null,
    title: job.kind === 'filter clean' ? fcTitle(rec) : job.title,
    filterLabel: rec.filterLabel,
    lineItems: Array.isArray(rec.lineItems) ? rec.lineItems : [],
    extraWork: Array.isArray(rec.extraWork) ? rec.extraWork : [],
    photoRequired: false, videoRequired: false, emailCustomer: false
  });
}

// A finished job's row on Serviced: its colour and icon, when it was done;
// pressing it opens its report
function servicedJobRow(job){
  const customer = job.customerId ? customers.find(c => String(c.id) === String(job.customerId)) : null;
  const row = document.createElement('div');
  row.className = 'cust-row';
  row.dataset.doneAt = job.doneAt || '';
  row.style.background = jobKindColours(shownJobKind(job))[0];
  cbMarkRow(row, shownJobKind(job));
  const left = document.createElement('div');
  left.style.cssText = 'min-width:0;flex:1 1 auto;';
  const name = document.createElement('div');
  name.className = 'cust-name';
  name.style.cssText = 'color:' + jobKindColours(shownJobKind(job))[1] + ';display:flex;align-items:center;min-width:0;';
  // The time badge, as on a service report row (Nov 16): at the end of the name line
  const nameText = document.createElement('span');
  nameText.style.cssText = 'flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;';
  setJobNameLine(nameText, shownJobKind(job), (customer ? customer.name + ' \u2013 ' : '') + job.title);
  name.appendChild(nameText);
  if(job.durationMs){
    const badge = document.createElement('span');
    badge.style.cssText = 'flex:0 0 auto;';
    badge.innerHTML = '<span class="mono" style="background:var(--teal-pale);color:var(--teal-deep);font-weight:700;font-size:11px;padding:3px 8px;border-radius:20px;margin-left:8px;white-space:nowrap;display:inline-block;">' + formatDuration(job.durationMs) + '</span>';
    name.appendChild(badge);
  }
  const meta = document.createElement('div');
  meta.className = 'cust-meta';
  meta.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  let when = '';
  try{ when = new Date(job.doneAt).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}); }catch(e){}
  meta.textContent = (job.skipped ? 'Skipped ' : 'Done ') + when + (job.durationMs ? ' \u00b7 ' + formatDuration(job.durationMs) : '') + (customer && customer.address ? ' \u00b7 ' + customer.address : '');
  // Skipped (Oct 25): said in rust so the office sees it wasn't done
  if(job.skipped){
    const tag = document.createElement('span');
    tag.textContent = 'Skipped';
    tag.style.cssText = 'background:var(--rust);color:#fff;font-weight:700;font-size:11px;padding:2px 8px;border-radius:20px;margin-right:6px;';
    meta.textContent = meta.textContent.replace(/^Skipped /, '');
    meta.insertBefore(tag, meta.firstChild);
  }
  left.appendChild(name); left.appendChild(meta);
  row.appendChild(left);
  return servicedDropdown(row, [
    ['View report', ()=>{
      if(customer && job.report) openServicedReport(customer, job.report);
      else showToast('No report was saved for this one');
    }],
    ['Corrections', ()=> correctDoneJob(job)],
    ['Reschedule', ()=> rescheduleDoneJob(job)]
  ]);
}

// The window for it: a date (it has to be set) and whose route it goes on
// move (Oct 21): a job still on Today's list is moved rather than copied
function rescheduleDoneJob(job, move){
  const LISTS = {'work order': ['scheduledWorkOrders', 'work_order'], 'filter clean': ['scheduledFilterCleans', 'filter_clean'],
    'pool drain': ['scheduledPoolDrains', 'pool_drain'], 'task': ['tasks', 'task']};
  const where = LISTS[job.kind];
  if(!where) return;
  const list = lsGet(where[0]) || [];
  const rec = list.find(x => x && String(x.id) === String(job.id));
  if(!rec){ showToast('That job is no longer here'); return; }
  const techs = techniciansInOrder().filter(t => t && t.id);
  let who = null; try{ who = currentUser; }catch(e){}
  if(who && who.id && !techs.some(t => String(t.id) === String(who.id))) techs.unshift({id: who.id, name: who.name || 'Me'});
  const wasTech = String(rec.technicianId || (Array.isArray(rec.technicianIds) && rec.technicianIds[0]) || rec.doneBy || '');
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" id="rdjBox" style="max-width:420px;max-height:92vh;overflow-y:auto;">'
    + '<h3 style="font-size:16px;margin:0 0 4px;">Reservice</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;"></p>'
    + '<div class="field"><label>Date</label><input type="date" id="rdjDate" data-nopast></div>'
    + '<div class="field"><label>Technician</label><select id="rdjTech"></select></div>'
    + (move ? '' : '<div class="field" id="rdjRpHost" style="display:none;"></div>')
    + '<div class="btn-row" style="flex-wrap:nowrap;"><button type="button" class="btn btn-primary" id="rdjGo" style="flex:1 1 0;">Reservice</button>'
    + '<button type="button" class="btn btn-ghost" id="rdjCancel" style="flex:1 1 0;">Cancel</button></div></div>';
  overlay.querySelector('p').textContent = (job.title || jobKindLabel(job.kind))
    + (move ? ' moves to the route for the day and technician you pick.'
            : ' goes back on the route for the day you pick. The one done today stays in the records.');
  const sel = overlay.querySelector('#rdjTech');
  techs.forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name || 'Technician'; sel.appendChild(o); });
  if(Array.from(sel.options).some(o => o.value === wasTech)) sel.value = wasTech;
  document.body.appendChild(overlay);
  try{ overlay.querySelector('#rdjDate').value = todayDateStr(); }catch(e){}
  // Where in that technician's route it goes (Nov 17), as when scheduling one
  let rdjRp = null;
  if(!move){
    const rdjDateEl = overlay.querySelector('#rdjDate');
    rdjRp = makeRoutePlace({host: 'rdjRpHost', active: ()=> true, date: ()=> rdjDateEl.value,
      techIds: ()=> sel.value ? [sel.value] : [],
      customerIds: ()=> job.customerId ? [job.customerId] : [],
      label: ()=> (jobKindIcon(shownJobKind(job)) ? jobKindIcon(shownJobKind(job)) + ' ' : '') + (job.title || jobKindLabel(shownJobKind(job))),
      stopsFor: appRouteStopsFor, techName: id => ((techs.find(t => String(t.id) === String(id))) || {}).name || 'Technician',
      nameOf: c => c.name || ''});
    const refreshRp = ()=>{ rdjRp.reset(); };
    sel.addEventListener('change', refreshRp);
    rdjDateEl.addEventListener('change', refreshRp);
    rdjDateEl.addEventListener('input', refreshRp);
    setTimeout(()=> rdjRp.refresh(), 0);
  }
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.querySelector('#rdjCancel').addEventListener('click', close);
  overlay.addEventListener('click', e=>{ if(e.target === overlay) close(); });
  overlay.querySelector('#rdjGo').addEventListener('click', ()=>{
    const dateEl = overlay.querySelector('#rdjDate');
    if(!awcHasAll('rdjBox', [[!dateEl.value, dateEl, 'Set a date first.'], [!sel.value, sel, 'Choose a technician.']])) return;
    const now = lsGet(where[0]) || [];
    const done = now.find(x => x && String(x.id) === String(job.id));
    if(!done){ close(); showToast('That job is no longer here'); return; }
    if(move){
      done.date = dateEl.value;
      done.technicianId = sel.value;
      if(Array.isArray(done.technicianIds)) done.technicianIds = [sel.value];
      if(!lsSet(where[0], now)){ showToast('Could not save \u2014 the phone is full'); return; }
      queueOfficeWork(where[1], done.id, false);
      try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('rescheduleDoneJob', e); }
      close();
      try{ renderHomeList(); }catch(e){ weirProblem('rescheduleDoneJob', e); }
      const t = techs.find(x => String(x.id) === sel.value);
      showToast((job.title || jobKindLabel(job.kind)) + ' moved to '
        + new Date(done.date + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})
        + (t ? ' with ' + t.name : ''));
      return;
    }
    const copy = JSON.parse(JSON.stringify(done));
    // Nothing of the finished visit comes along, and nothing ties it to a
    // group, which would take it back off
    Object.keys(copy).forEach(k=>{ if(/^done/.test(k) || ['replacedItems', 'groupId', 'groupName', 'order', 'reopened', 'held', 'startedAt'].indexOf(k) !== -1) delete copy[k]; });
    const pre = {work_order: 'job_', filter_clean: 'fc_', pool_drain: 'pd_', task: 'task_'}[where[1]];
    copy.id = pre + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    copy.date = dateEl.value;
    copy.technicianId = sel.value;
    if(Array.isArray(copy.technicianIds)) copy.technicianIds = [sel.value];
    if(where[1] === 'task'){ copy.done = false; delete copy.seriesId; } else copy.status = 'scheduled';
    copy.createdAt = new Date().toISOString();
    copy.reservice = true;
    delete copy.placeAfter;
    { const place = rdjRp ? rdjRp.value() : undefined; if(typeof place === 'string') copy.placeAfter = place; }
    now.push(copy);
    if(!lsSet(where[0], now)){ showToast('Could not save \u2014 the phone is full'); return; }
    // Remembered on this phone only, so Serviced shows one row however many times it is rescheduled and done
    try{
      const co = deviceGet('jobCopyOf') || {};
      co[copy.id] = String(done.id);
      const ks = Object.keys(co); if(ks.length > 300) ks.slice(0, ks.length - 300).forEach(k => { delete co[k]; });
      deviceSet('jobCopyOf', co);
    }catch(e){}
    queueOfficeWork(where[1], copy.id, false);
    try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('rescheduleDoneJob', e); }
    close();
    try{ renderServicedList(); }catch(e){ weirProblem('rescheduleDoneJob', e); }
    try{ renderHomeList(); }catch(e){ weirProblem('rescheduleDoneJob', e); }
    const t = techs.find(x => String(x.id) === sel.value);
    showToast((job.title || jobKindLabel(job.kind)) + ' reserviced for '
      + new Date(copy.date + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})
      + (t ? ' with ' + t.name : ''));
  });
}

function renderServicedTechPicker(){
  const sel = document.getElementById('servicedTechSel');
  if(!sel) return '';
  if(servicedTechChoice === null){
    let mine = ''; try{ mine = currentUser && currentUser.id ? String(currentUser.id) : ''; }catch(e){}
    servicedTechChoice = mine;
  }
  sel.innerHTML = '';
  const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
  add('', 'Everyone');
  const techs = (typeof techniciansInOrder === 'function') ? techniciansInOrder() : (lsGet('technicians') || []);
  techs.forEach(t => { if(t && t.id) add(String(t.id), t.name || 'Technician'); });
  let who = null; try{ who = currentUser; }catch(e){}
  if(who && who.id && !Array.from(sel.options).some(o => o.value === String(who.id))) add(String(who.id), who.name || 'Me');
  if(!Array.from(sel.options).some(o => o.value === servicedTechChoice)) servicedTechChoice = '';
  sel.value = servicedTechChoice;
  return servicedTechChoice;
}

// Admins choose whose Today list a reserviced customer goes on (Oct 13).
// Resolves with that technician's id, or null if the window is cancelled.
function pickReserviceTech(customer){
  // Resolves {tech, date, after}: whose Today it goes on (an admin picks; a technician's own),
  // which day (today to start with), and where in that route (Nov 17); null when cancelled
  return new Promise(resolve=>{
    let who = null; try{ who = currentUser; }catch(e){}
    const admin = isAdminUser();
    const techs = techniciansInOrder().filter(t => t && t.id);
    if(who && who.id && !techs.some(t => String(t.id) === String(who.id))) techs.unshift({id: who.id, name: who.name || 'Me'});
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    const box = document.createElement('div');
    box.className = 'confirm-box';
    box.style.cssText = 'max-width:420px;max-height:92vh;overflow-y:auto;';
    box.innerHTML = '<h3 style="font-size:16px;margin:0 0 4px;"></h3>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">Their report stays as it is. Pick the day'
      + (admin ? ', who does it,' : '') + ' and where it goes in the route.</p>'
      + '<div class="field"><label>Date</label><input type="date" data-date data-nopast></div>'
      + (admin ? '<div class="field"><label>Technician</label><select></select></div>' : '')
      + '<div class="field" id="rsvRpHost" style="display:none;"></div>'
      + '<div class="btn-row" style="margin-top:6px;"><button type="button" class="btn btn-ghost" data-no>Cancel</button><button type="button" class="btn btn-primary" data-go>Reservice</button></div>';
    box.querySelector('h3').textContent = 'Reservice ' + (customer.name || '');
    const dateEl = box.querySelector('[data-date]');
    dateEl.value = todayDateStr();
    const sel = box.querySelector('select');
    const techId = ()=> sel ? sel.value : String((who && who.id) || customer.technicianId || '');
    if(sel){
      techs.forEach(t=>{
        const o = document.createElement('option');
        o.value = String(t.id);
        // Just "(assigned)" on their own technician; no "(me)" (Tyrus, Oct 14)
        o.textContent = (t.name || 'Technician')
          + (String(t.id) === String(customer.technicianId || '') ? ' (assigned)' : '');
        sel.appendChild(o);
      });
      // Starts on whoever pressed it, as Reservice always did
      if(who && who.id) sel.value = String(who.id);
    }
    overlay.appendChild(box);
    document.body.appendChild(overlay);
    const rp = makeRoutePlace({host: 'rsvRpHost', active: ()=> true, date: ()=> dateEl.value,
      techIds: ()=> techId() ? [techId()] : [],
      customerIds: ()=> [customer.id],
      label: ()=> customer.name || 'Customer',
      stopsFor: appRouteStopsFor, techName: id => ((techs.find(t => String(t.id) === String(id))) || {}).name || 'Technician',
      nameOf: c => c.name || ''});
    const refresh = ()=> rp.reset();
    if(sel) sel.addEventListener('change', refresh);
    dateEl.addEventListener('change', refresh);
    dateEl.addEventListener('input', refresh);
    setTimeout(()=> rp.refresh(), 0);
    let done = false;
    const finish = v => { if(done) return; done = true; overlay.remove(); resolve(v); };
    box.querySelector('[data-no]').addEventListener('click', ()=> finish(null));
    box.querySelector('[data-go]').addEventListener('click', ()=>{
      if(!dateEl.value){ showToast('Set a date first'); return; }
      const place = rp.value();
      finish({tech: techId() || null, date: dateEl.value, after: typeof place === 'string' ? place : undefined});
    });
    // Closed some other way (a tap outside): nothing happens
    new MutationObserver((m, obs)=>{ if(!overlay.isConnected){ obs.disconnect(); finish(null); } })
      .observe(document.body, {childList: true});
  });
}

function correctionTimeText(stamp){
  const d = new Date(stamp);
  return isNaN(d) ? '' : d.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
}

// How an edited or replaced report is named in the history
function correctionLabel(meta, forRow){
  if(!meta) return '';
  if(meta.edited) return (forRow ? '' : '  — ') + 'EDITED ' + correctionTimeText(meta.at);
  if(meta.sup) return (forRow ? '' : '  — ') + (meta.gen ? 'earlier edit, ' : 'original, ') + correctionTimeText(meta.at);
  return '';
}

function correctionDialog(html, buttons){
  return new Promise(resolve=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = '<div class="confirm-box">' + html + '<div class="btn-row" style="flex-direction:column;gap:8px;"></div></div>';
    const row = overlay.querySelector('.btn-row');
    const done = v => { overlay.remove(); resolve(v); };
    buttons.forEach(b=>{
      const el = document.createElement('button');
      el.className = 'btn ' + (b.cls || 'btn-ghost');
      el.style.width = '100%';
      if(b.style) el.style.cssText += ';' + b.style;
      el.textContent = b.label;
      el.addEventListener('click', ()=> done(b.value));
      row.appendChild(el);
    });
    document.body.appendChild(overlay);
  });
}

function correctionBannerText(){
  if(!correctionJob) return '';
  const day = correctionJob.day === todayDateStr() ? 'today’s'
    : new Date(correctionJob.day + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'long'}) + '’s';
  return 'Correcting ' + day + ' report · ' + correctionJob.name;
}

function syncCorrectionBanner(){
  const el = document.getElementById('correctionBanner');
  if(!el) return;
  el.textContent = correctionBannerText();
  el.style.display = correctionJob ? 'block' : 'none';
}

async function startCorrection(customerIn){
  const customer = customers.find(x => x && x.id === customerIn.id) || customerIn;
  const cid = customer.id;
  if(correctionJob){
    if(correctionJob.customerId === cid){ switchView('visit'); return; }
    showToast('Finish or cancel the correction for ' + correctionJob.name + ' first');
    return;
  }
  if(pendingVisit || otherOpenPackage('') || (currentVisitCustomerId && hasUnsavedSectionData())){
    await alertDialog('A service report is still open. Send or cancel it before making a correction.', 'Report in progress');
    return;
  }
  const day = servicedDateStr();
  const live = r => r && !r.skipped && !r.superseded;
  const onDay = r => live(r) && localDateOfStamp(r.date) === day;
  const poolAll = await loadReadings(cid, 'pool');
  const spaAll = await loadReadings(cid, 'spa');
  const head = poolAll.concat(spaAll).filter(onDay).sort((a, b) => String(b.date).localeCompare(String(a.date)))[0];
  if(!head){
    showToast('Corrections cover pool and spa reports — nothing to correct here');
    return;
  }
  const same = r => live(r) && r.date.slice(0, 10) === head.date.slice(0, 10) && !!r.isRedo === !!head.isRedo;
  const originals = {};
  const pool = poolAll.find(same); if(pool) originals.pool = pool;
  const spa = spaAll.find(same); if(spa) originals.spa = spa;
  const needed = ['pool', 'spa'].filter(k => originals[k]);

  // The saved values, with photos turned back into the images themselves
  const sections = {};
  for(const k of needed){
    const o = JSON.parse(JSON.stringify(originals[k]));
    for(const f of ['photo', 'beforePhoto', 'gatePhoto']) if(o[f]) o[f] = await resolvePhoto(o[f]);
    for(const f of ['photoMore', 'beforePhotoMore', 'gatePhotoMore'])
      if(Array.isArray(o[f])) o[f] = (await Promise.all(o[f].map(x => resolvePhoto(x)))).filter(Boolean);
    if(o.customPhotos){
      for(const id of Object.keys(o.customPhotos)) o.customPhotos[id] = await resolvePhoto(o.customPhotos[id]);
    }
    if(Array.isArray(o.repairs)){
      for(const it of o.repairs) if(it && it.photo) it.photo = await resolvePhoto(it.photo);
    }
    sections[k] = o;
  }

  correctionJob = {customerId: cid, name: customer.name, day, originals, prefilled: {}, sendEmail: null,
                   confirmed: false, returnView: currentViewName};

  visitDraft = {customerId: null, values: {}, section: null, step: 1};
  currentVisitCustomerId = cid;
  currentVisitFountainId = null;
  chemConfig = loadChemConfig();
  renderAllConfigFields();
  refreshDynamicFieldLabels();
  pendingVisit = {customerId: cid, neededSections: needed, doneSections: {}};
  saveVisitPackage(cid, {customerId: cid, day: todayDateStr(), startedAt: new Date().toISOString(), correction: true, sections});
  visitLocation = {customerId: null, start: null, end: null};
  visitStepBySection = {};
  fountainDraftValues = {};
  currentVisibleSection = null;
  currentVisitStep = 1;
  visitSavedReadings = [];
  document.getElementById('visitCustomerName').textContent = customer.name;
  isFilterCleanVisit = !!(originals.pool && originals.pool.isFilterClean);
  gatePhotoController.clear();
  clearVisitVideo();
  resetDoseRuleTracking();
  clearCustomPhotoData();
  needed.forEach(k => { if(sections[k].customPhotos) customPhotoData[k] = Object.assign({}, sections[k].customPhotos); if(Array.isArray(sections[k].repairs) && sections[k].repairs.length) visitRepairData[k] = sections[k].repairs.map(x => ({name: x.name, photo: x.photo || null, share: x.share === true})); });
  syncGatePhotoBlock();
  if(isFilterCleanVisit){
    const box = document.getElementById('poolServiceChecks');
    if(box){ box.style.display = 'none'; box.innerHTML = ''; }
  } else {
    renderPoolServiceChecks(customer);
  }
  renderVisitSectionButtons();
  hideAllVisitSections();
  syncCorrectionBanner();
  switchView('visit');
  showVisitSection(needed[0]);
  restoreFinishedSection(needed[0]);
  renderStripPreview();
  refreshSaveButtons();
  syncCorrectionBanner();
}

// Fields a correction carries over from what was saved, and what marks it as an edit
function correctionDecorate(sectionId, reading){
  const o = correctionJob && correctionJob.originals[sectionId];
  if(!o) return;
  const skip = {id: 1, superseded: 1, supersededBy: 1, editedAt: 1, editedFrom: 1, editedChanges: 1, gen: 1};
  Object.keys(o).forEach(k => { if(!skip[k] && !(k in reading)) reading[k] = o[k]; });
  reading.date = o.date;
  reading.isRedo = !!o.isRedo;
  reading.editedAt = new Date().toISOString();
  reading.editedFrom = o.id;
  reading.gen = (o.gen || 0) + 1;
  reading.editedChanges = correctionChanges(sectionId, o, reading);
}

function correctionChanges(sectionId, before, after){
  const out = [];
  try{
    const lists = listsForBody(correctionJob.customerId, sectionId, sectionId);
    const same = (a, b) => String(a === undefined || a === null ? '' : a) === String(b === undefined || b === null ? '' : b);
    (lists.chemicals || []).concat(lists.dosages || []).forEach(it=>{
      if(!same(before[it.key], after[it.key])){
        const nm = it.full || it.label || it.key;
        out.push(nm + ' ' + (before[it.key] === '' || before[it.key] === undefined ? 'blank' : before[it.key])
          + ' → ' + (after[it.key] === '' || after[it.key] === undefined ? 'blank' : after[it.key]));
      }
    });
    if(!same(before.notes, after.notes)) out.push('Notes changed');
    const cnt = r => [r.photo].concat(r.photoMore || []).filter(Boolean).length;
    if(cnt(before) !== cnt(after)) out.push('After photos ' + cnt(before) + ' → ' + cnt(after));
  }catch(e){ weirProblem('correctionChanges', e); }
  return out;
}

// Cancel correction: asks, then leaves everything exactly as it was
async function correctionAskCancel(){
  if(!correctionJob) return;
  const pick = await correctionDialog(
    '<h3 style="font-size:16px;margin:0 0 6px;">Cancel this correction?</h3>'
    + '<p style="font-size:13px;color:var(--muted);margin:0 0 14px;">Your changes are thrown away. '
    + esc(correctionJob.name) + '’s saved report stays exactly as it was.</p>',
    [{label: 'Cancel correction', value: 'cancel', cls: 'btn-primary', style: 'background:var(--rust);'},
     {label: 'Keep correcting', value: 'keep', cls: 'btn-ghost'}]);
  if(pick === 'cancel') await endCorrection(false);
}

// Puts the visit screen and its state back the way it was before a correction
async function endCorrection(saved){
  const job = correctionJob;
  if(!job) return;
  correctionJob = null;
  clearVisitPackage(job.customerId);
  poolServicePressed = {customerId: null, on: {}};
  visitTasksDone = []; try{ drawServiceTasks(); }catch(e){}
  const view = document.getElementById('view-visit');
  if(view) view.querySelectorAll('input, textarea').forEach(el=>{
    if(el.type === 'file') return;
    if(el.type === 'checkbox') el.checked = false; else el.value = '';
  });
  [poolPhotoController, spaPhotoController, fountainPhotoController, gatePhotoController].forEach(c => { try{ c && c.clear(); }catch(e){ weirProblem('endCorrection', e); } });
  ['pool', 'spa', 'fountain'].forEach(t => { const b = beforeControllerFor(t); if(b) b.clear(); });
  clearCustomPhotoData();
  clearVisitVideo();
  pendingVisit = null;
  visitSavedReadings = [];
  visitDraft = {customerId: null, values: {}, section: null, step: 1}; forgetVisitInProgress();
  visitLeftOpenFor = null;
  currentVisitCustomerId = null;
  currentVisitFountainId = null;
  currentVisibleSection = null;
  currentVisitStep = 1;
  visitStepBySection = {};
  fountainDraftValues = {};
  syncCorrectionBanner();
  try{ hideStepBar(); }catch(e){ weirProblem('endCorrection', e); }
  switchView(job.returnView && job.returnView !== 'visit' ? job.returnView : 'home');
  renderServicedList();
  renderHomeList();
}

// Called by the Submit buttons: on the last page, ask about emailing first, while
// everything typed is still on the page. Returns true when it took over the press.
function correctionGate(btnId){
  if(!correctionJob || correctionJob.confirmed) return false;
  if(!isLastBodyOfWater()) return false;
  (async ()=>{
    const c = customers.find(x => x && x.id === correctionJob.customerId) || {};
    const first = String(correctionJob.name || '').trim().split(/\s+/)[0] || 'them';
    const to = customerEmailTo(c) || c.email || '';
    const buttons = [];
    if(to) buttons.push({label: 'Email it to ' + first, value: 'send', cls: 'btn-primary'});
    buttons.push({label: 'Don’t email, just save', value: 'save', cls: 'btn-secondary'});
    buttons.push({label: 'Back to the report', value: 'back', cls: 'btn-ghost'});
    const pick = await correctionDialog(
      '<h3 style="font-size:16px;margin:0 0 4px;">Email the updated report?</h3>'
      + '<p style="font-size:13px;color:var(--muted);margin:0 0 14px;">' + esc(correctionJob.name)
      + (to ? ' · ' + esc(to) : ' · no email on file') + '</p>', buttons);
    if(!pick || pick === 'back' || !correctionJob) return;
    correctionJob.sendEmail = pick === 'send';
    correctionJob.confirmed = true;
    const b = document.getElementById(btnId);
    if(b) b.click();
  })();
  return true;
}

async function finalizeCorrection(){
  const job = correctionJob;
  const { customerId } = pendingVisit;
  const pkg = loadVisitPackage(customerId);
  const ids = {};
  if(pkg){
    for(const k of ['pool', 'spa']){
      const reading = pkg.sections[k];
      const orig = job.originals[k];
      if(!reading || !orig) continue;
      const list = await loadReadings(customerId, k);
      const old = list.find(r => r.id === orig.id);
      if(old){ old.superseded = true; old.supersededBy = reading.id; old.gen = old.gen || 0; }
      list.unshift(reading);
      await saveReadings(customerId, list, k);
      ids[k] = reading.id;
    }
  }
  const sendEmail = job.sendEmail === true;
  const name = job.name;
  const poolId = ids.pool || null, spaId = ids.spa || null;
  await endCorrection(true);
  populateCustomerSelect(document.getElementById('reportCustomerSelect'), 'Add a customer first');
  document.getElementById('reportCustomerSelect').value = customerId;
  syncReportCustomerSearchField();
  await renderFullCombinedReport(customerId, poolId, spaId, []);
  if(!sendEmail){ showToast(name + '’s corrected report saved — not emailed'); return; }
  showToast(name + '’s corrected report saved — sending');
  Promise.resolve()
    .then(()=> attemptAutoSend(customerId, 'combined'))
    .catch(()=> showToast('Couldn’t send ' + name + '’s report — it’s saved, try again from the report tab'));
}

async function correctionMarkerFor(customerId, poolId, spaId){
  const found = [];
  for(const [k, id] of [['pool', poolId], ['spa', spaId]]){
    if(!id) continue;
    const r = (await loadReadings(customerId, k)).find(x => x && x.id === id);
    if(r) found.push(r);
  }
  const edited = found.find(r => r.editedAt);
  const replaced = found.find(r => r.superseded);
  return {edited, replaced, changes: found.reduce((a, r) => a.concat(r.editedChanges || []), [])};
}

async function renderFullCombinedReportWithMarker(args, run){
  let m = {};
  try{ m = await correctionMarkerFor(args[0], args[1], args[2]); }catch(e){ weirProblem('renderFullCombinedReportWithMarker', e); }
  emailUpdateNote = m.edited ? 'Updated report · corrected ' + correctionTimeText(m.edited.editedAt) : '';
  const r = await run();
  try{
    const doc = document.querySelector('#reportOutput .report-doc');
    const head = doc && doc.querySelector('.report-head');
    if(doc && head && (m.edited || m.replaced)){
      const line = document.createElement('div');
      line.style.cssText = 'margin:12px 0 0;padding:8px 12px;border-radius:8px;background:#FFF8E8;border:1px solid #E8CF9A;color:#7A5A12;font-size:12.5px;font-weight:600;';
      line.textContent = m.edited
        ? 'Updated ' + correctionTimeText(m.edited.editedAt) + (m.changes.length ? ' · ' + m.changes.join(' · ') : '')
        : 'Original report — replaced by a correction';
      head.after(line);
      const badge = head.querySelector('.report-badge');
      if(badge && m.edited) badge.textContent = 'Edited';
    }
  }catch(e){}
  emailUpdateNote = '';
  return r;
}

async function reserviceCustomer(customer, forDay){
  // The customer as they are in the list right now, not the copy the row was
  // drawn with (a sync in between replaces every customer with a fresh copy)
  customer = customers.find(x => x && x.id === customer.id) || customer;
  // An admin picks whose Today it goes on first; cancelling changes nothing
  let toTech = null, toDate = todayDateStr(), toAfter;
  {
    const pick = await pickReserviceTech(customer);
    if(!pick) return;
    toTech = pick.tech;
    toDate = pick.date || toDate;
    toAfter = pick.after;
    customer = customers.find(x => x && x.id === customer.id) || customer;
  }
  // The original report stays exactly as it was. This flag marks the NEXT
  // report as a redo so the two can be told apart.
  customer.pendingRedo = true;
  // Only that service's day comes back (the latest, if no day is given); a
  // customer still serviced today for another of their days stays under
  // Serviced today
  const doneToday = todayDateStr();
  if(Array.isArray(customer.servicedFor) && customer.servicedFor.length){
    // Every note for that day goes in one press (the latest service's day, if
    // none is given)
    let day = forDay;
    if(!day){ const last = customer.servicedFor[customer.servicedFor.length - 1]; day = last && last.day; }
    customer.servicedFor = customer.servicedFor.filter(x => x && x.day !== day);
  }
  const stillToday = (customer.servicedFor || []).some(x => x && x.on === doneToday);
  customer.lastServicedDate = stillToday ? doneToday : null;
  // Their other serviced day keeps its time and duration
  if(!stillToday){
    delete customer.lastServiceDurationMs;
    delete customer.lastServicedAt;
  }
  await saveCustomers();

  const today = todayDateStr();
  const skipList = await loadSkippedVisits(customer.id);
  const filtered = skipList.filter(s => s.date !== today);
  if(filtered.length !== skipList.length){
    await saveSkippedVisits(customer.id, filtered);
  }

  // Reserviced by an admin: on the chosen technician's list (the admin's own to
  // start with), for the day picked (today to start with), rather than back
  // with the technician who sent the report
  let who = null; try{ who = currentUser; }catch(e){}
  const target = String(toTech || (who && who.id) || '');
  const dayText = toDate === today ? '' : ' for ' + new Date(toDate + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  // Always a one-off move for an admin, whoever's customer it is (their own
  // included), replacing any move touching today, and marked as a reservice so
  // it says RESERVICE; a technician's own only needs one when it is another day
  if(target && (isAdminUser() || toDate !== today)){
    saveMoveJustOnce(customer.id, today, toDate, target);
    const moves = loadReschedules();
    moves.forEach(r => { if(r && r.customerId === customer.id && r.toDate === toDate
      && String(r.technicianId || '') === target) r.reservice = true; });
    lsSet('rescheduledVisits', moves);
  }
  // Where in the route (Nov 17): that day's order for that technician, with them put there
  if(target && typeof toAfter === 'string'){
    try{
      const full = appRouteStopsFor(target, toDate);
      const ids = full.filter(x => !x.isJob).map(x => String(x.id)).filter(id => id !== String(customer.id));
      let at = ids.length;
      if(toAfter === '') at = 0;
      else if(toAfter.indexOf('job:') === 0){
        // After a job: straight after that job's own customer's stop
        const k = full.findIndex(x => String(x.id) === toAfter);
        let own = null; for(let n = k - 1; n >= 0 && !own; n--) if(!full[n].isJob) own = String(full[n].id);
        const p = own ? ids.indexOf(own) : -1;
        at = p === -1 ? ids.length : p + 1;
      } else { const p = ids.indexOf(String(toAfter)); at = p === -1 ? ids.length : p + 1; }
      ids.splice(at, 0, String(customer.id));
      const once = lsGet('routeOrdersOnce') || {};
      Object.keys(once).forEach(k => { if(k < today) delete once[k]; });
      once[toDate] = once[toDate] || {};
      once[toDate][target] = ids;
      lsSet('routeOrdersOnce', once);
      if(fieldRouteOrder['date:' + toDate + '|' + target]){ delete fieldRouteOrder['date:' + toDate + '|' + target]; saveFieldRouteOrder(); }
      lsSet('routeOrdersOnceToSend', Date.now());
      pushOnceRouteOrders();
    }catch(e){ console.warn('reservice place', e); }
  }
  if(target && (isAdminUser() || toDate !== today)){
    const t = techniciansInOrder().find(x => x && String(x.id) === target);
    showToast(customer.name + (who && String(who.id) === target ? ' moved to your Today list' + dayText
      : ' moved to ' + ((t && t.name) || 'their') + '\u2019s ' + (dayText ? 'list' + dayText : 'Today list')));
  } else {
    showToast(customer.name + ' moved back to Today\'s list');
  }
  renderServicedList();
  renderHomeList();
}

// Asks why a service was skipped, with an optional photo
function openSkipReasonModal(customer, forcePhoto, optional){
  const photoNeeded = forcePhoto === true || appSettings.requireSkipPhoto === true;
  // Nothing requires a reason or photo (Nov 10): the window is still there, both optional
  return new Promise((resolve)=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box" style="max-width:440px;">
        <h3 style="font-size:15px;margin:0 0 4px;">Why was ${customer.name} skipped?</h3>
        <p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">This is saved with the visit so the office knows what happened.</p>
        <div class="field">
          <label>Reason${optional ? ' (optional)' : ''}</label>
          <textarea id="skipReasonText" rows="4" placeholder="Gate was locked, dog in the yard, customer asked to reschedule..." style="min-height:96px;"></textarea>
        </div>
        <div class="field">
          <label>Photo${photoNeeded ? ' (required)' : ' (optional)'}</label>
          <button type="button" class="btn btn-secondary" id="skipPhotoBtn" style="width:auto;padding:16px 40px;font-size:17px;background:#B8492E;color:#fff;border:1.5px solid #B8492E;display:block;margin:14px auto 20px;">${photoNeeded ? 'Take photo (required)' : 'Take photo'}</button>
          <input type="file" accept="image/*" capture="environment" id="skipPhotoInput" style="display:none;">
          <div id="skipPhotoWrap" style="display:none;margin-top:10px;">
            <img id="skipPhotoPreview" style="max-width:100%;border-radius:10px;border:1px solid var(--line);display:block;" alt="Skip photo">
            <button type="button" class="btn btn-ghost" id="skipPhotoRemove" style="width:auto;margin-top:8px;color:var(--rust);border-color:#EFC9BC;">Remove photo</button>
          </div>
        </div>
        <div class="btn-row">
          <button class="btn btn-primary" id="skipReasonSave" style="flex:1;">Skip service</button>
          <button class="btn btn-ghost" id="skipReasonCancel" style="width:auto;">Cancel</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    let photoData = null;
    const textEl = overlay.querySelector('#skipReasonText');
    const input = overlay.querySelector('#skipPhotoInput');
    const wrap = overlay.querySelector('#skipPhotoWrap');
    const preview = overlay.querySelector('#skipPhotoPreview');

    // Not focused on opening (Nov 17): the keyboard stays down until the note is tapped

    overlay.querySelector('#skipPhotoBtn').addEventListener('click', ()=> openCameraFor(input));
    input.addEventListener('change', async (e)=>{
      const file = e.target.files[0];
      if(!file) return;
      try{
        photoData = await resizeImageFile(file, 900, 0.5);
        preview.src = photoData;
        wrap.style.display = 'block';
      }catch(err){ showToast('Could not read that photo'); }
    });
    overlay.querySelector('#skipPhotoRemove').addEventListener('click', ()=>{
      photoData = null;
      wrap.style.display = 'none';
      input.value = '';
    });

    const done = (result)=>{ document.body.removeChild(overlay); resolve(result); };
    overlay.querySelector('#skipReasonCancel').addEventListener('click', ()=> done(null));
    overlay.addEventListener('click', (e)=>{ if(e.target === overlay) done(null); });
    overlay.querySelector('#skipReasonSave').addEventListener('click', ()=>{
      const reason = textEl.value.trim();
      if(!reason && !optional){ showToast('Add a reason first'); flashRequired(textEl); textEl.focus(); return; }
      if(photoNeeded && !photoData){
        showToast('A photo is required to skip a service');
        flashRequired(Array.from(overlay.querySelectorAll('button')).filter(b => /photo/i.test(b.textContent) && b.id !== 'skipReasonSave'));
        return;
      }
      done({reason, photo: photoData});
    });
  });
}

function skipService(...args){
  // The list's copy of the customer can be an old one: each sync puts fresh
  // copies in customers without redrawing the list, so a skip marked on the old
  // copy never got saved and the customer stayed on Today (Oct 20). Skip the
  // live one.
  if(args[0] && args[0].id){
    const live = customers.find(x => x && String(x.id) === String(args[0].id));
    if(live) args[0] = live;
  }
  return isAdminUser() ? adminVersion_skipService.apply(this, args) : techVersion_skipService.apply(this, args);
}

async function adminVersion_skipService(customer){
  let skipInfo = null;
  const mustProve = techRequires('requireSkipJobProof') || photoEveryoneOn('skipjob', 'skipjob');
  {
    const optional = !(mustProve || appSettings.requireSkipReason === true || appSettings.requireSkipPhoto === true);
    skipInfo = await openSkipReasonModal(customer, mustProve, optional);
    if(!skipInfo) return;
  }
  if(pendingVisit && pendingVisit.customerId === customer.id){
    pendingVisit = null;
    stopVisitTimer();
  }
  // A skip belongs to the day being skipped, not to today: skipping a Friday
  // customer on Wednesday means they were missed on Friday. Work that was
  // actually done is dated today, which is what visitDateStr gives.
  const today = routeDateStr();
  // Like a submitted report: done for the day being skipped (so it leaves that
  // day's list) and stamped today (so it shows under Serviced today, where
  // Reservice can undo it). The skip itself is still recorded for the skipped day.
  visitRouteDay = today;
  customer.lastServicedDate = visitDateStr();
  noteServicedFor(customer);
  // The report is finished and meant to stay, so a later cancel on a different
  // visit must not reach back and delete it
  visitSavedReadings = [];
  customer.lastServicedAt = new Date().toISOString();
  await saveCustomers();

  const skipList = await loadSkippedVisits(customer.id);
  const filtered = skipList.filter(s => s.date !== today);
  filtered.unshift({
    id: 'skip_' + Date.now(),
    date: today,
    timestamp: new Date().toISOString(),
    reason: skipInfo ? skipInfo.reason : '',
    photo: skipInfo ? skipInfo.photo : null
  });
  await saveSkippedVisits(customer.id, filtered);

  showToast(customer.name + ' skipped for today');
  renderHomeList();
  renderServicedList();
  // Stay on the route rather than jumping to the report
  switchView('home');
}

async function techVersion_skipService(customer){
  let skipInfo = null;
  const mustProve = techRequires('requireSkipJobProof') || photoEveryoneOn('skipjob', 'skipjob');
  {
    const optional = !(mustProve || appSettings.requireSkipReason === true || appSettings.requireSkipPhoto === true);
    skipInfo = await openSkipReasonModal(customer, mustProve, optional);
    if(!skipInfo) return;
  }
  if(pendingVisit && pendingVisit.customerId === customer.id){
    pendingVisit = null;
    stopVisitTimer();
  }
  const today = todayDateStr();
  // Done for the day it was skipped from, exactly like a submitted report (it's
  // pressed on the day's list, so no visit was started to say which day)
  visitRouteDay = (typeof isoForDay === 'function' && selectedHomeDay) ? isoForDay(selectedHomeDay) : today;
  customer.lastServicedDate = today;
  noteServicedFor(customer);
  customer.lastServicedAt = new Date().toISOString();
  await saveCustomers();

  const skipList = await loadSkippedVisits(customer.id);
  const filtered = skipList.filter(s => s.date !== today);
  filtered.unshift({
    id: 'skip_' + Date.now(),
    date: today,
    timestamp: new Date().toISOString(),
    reason: skipInfo ? skipInfo.reason : '',
    photo: skipInfo ? skipInfo.photo : null
  });
  await saveSkippedVisits(customer.id, filtered);

  showToast(customer.name + ' skipped for today');
  renderHomeList();
  renderServicedList();
  // Stay on the route rather than jumping to the report
  switchView('home');
}

function openDirections(customer){
  if(!customer.address || !customer.address.trim()){
    showToast('No address on file for ' + customer.name);
    return;
  }
  const destination = encodeURIComponent(customer.address.trim());
  const url = 'https://www.google.com/maps/dir/?api=1&destination=' + destination + '&travelmode=driving';
  window.open(url, '_blank');
}
