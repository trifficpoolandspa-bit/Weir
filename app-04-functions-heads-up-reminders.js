// app-04-functions-heads-up-reminders.js
// Part 4 of 8 of the phone app's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

// After a stop is finished, look ahead on today's route. If a customer that
// many stops away wants warning, bring their message up now rather than when
// the technician is already parked outside.
function routeOrderToday(){
  const today = todayDateStr();
  const reschedules = loadReschedules();
  const iso = today;
  const movedHere = new Set(reschedules.filter(r => r.toDate === iso).map(r => r.customerId));
  const movedAway = new Set(reschedules.filter(r => r.fromDate === iso).map(r => r.customerId));

  // The same stops Today shows (Oct 2). It used to take only customers
  // assigned to whoever is signed in, so an admin on All customers, or on a
  // route that isn't their own technician profile, got no route at all and
  // the automatic On my way never went. A technician's phone only holds their
  // own customers, so for them nothing changes.
  const viewing = (typeof adminViewTechId !== 'undefined' && adminViewTechId) ? adminViewTechId : '';
  const base = customers
    .filter(c => customerServicedOn(c, selectedHomeDay) && c.active !== false)
    .filter(c => !viewing || c.technicianId === viewing)
    .filter(c => !skipsThisDay(c, iso))
    .filter(c => !movedAway.has(c.id));

  const movedWho = movedOntoDate(reschedules, iso);
  const extra = customers.filter(c => movedHere.has(c.id) && c.active !== false
    && !base.some(b => b.id === c.id)
    && (!viewing || movedHereFor(movedWho, c, viewing)));

  return orderCustomersForDay(selectedHomeDay, base.concat(extra));
}

// A customer's own choice always wins. Only where they have never been set
// either way does the app-wide setting decide.
function autoNotifyOn(cust){
  if(!cust) return false;
  if(cust.autoNotify === true) return true;
  if(cust.autoNotify === false) return false;
  return appSettings.autoNotifyAll === true;
}

function autoNotifyLeadFor(cust){
  if(cust && cust.autoNotifyLead) return cust.autoNotifyLead;
  return appSettings.autoNotifyAllLead || 2;
}

async function checkHeadsUpAfter(finishedCustomerId){
  let route;
  try{ route = routeOrderToday(); }catch(e){ return; }
  if(!route || !route.length) return;

  // The stops still to do, in route order. A customer is "N stops away" by
  // where they sit in that list, so stops done out of order don't throw the
  // count off, and anyone now within their number of stops is told (once a day)
  const today = todayDateStr();
  // Only stops further along than the one just finished (any passed earlier
  // aren't 'ahead'), less any already done today
  const at = route.findIndex(c => c && c.id === finishedCustomerId);
  const left = route.slice(at + 1).filter(c => c && c.lastServicedDate !== today);
  const sent = lsGet('headsUpSent') || {};
  const sentToday = Array.isArray(sent[today]) ? sent[today] : [];
  // First whoever is exactly their number of stops away; failing that, catch
  // up anyone now closer than that who was missed
  const due = (exact)=>{
    for(let i = 0; i < left.length; i++){
      const cand = left[i];
      if(!autoNotifyOn(cand) || sentToday.indexOf(cand.id) !== -1) continue;
      const lead = autoNotifyLeadFor(cand);
      if(exact ? i + 1 === lead : i + 1 < lead) return {cand: cand, away: i + 1};
    }
    return null;
  };
  const hit = due(true) || due(false);
  if(hit){
    lsSet('headsUpSent', {[today]: sentToday.concat(hit.cand.id)});
    dispatchHeadsUp(hit.cand, {automatic: true, away: hit.away});   // one at a time
  }
}

// How a heads-up actually reaches the customer. Today it opens a text, because
// a browser cannot send one without the technician pressing send. When emails
// send from a backend this is the only function that has to change: swap the
// sendOnMyWay call for the email send and everything else stays as it is.
// How each customer wants their heads-up. A customer with 'email' chosen, or
// with an address and no phone, gets one sent by the office; everyone else
// gets the text the technician sends from their own phone, which costs nothing
// and is what most people prefer anyway.
function headsUpRouteFor(customer){
  const wants = (customer.notifyBy || '').trim();
  if(wants === 'email' || wants === 'text') return wants;
  // An email address wins: the office sends it, so it goes whether or not this
  // phone has signal, and nobody has to press send. A text is the fallback for
  // a customer with no address on file.
  const email = ((customer.notifyEmail || '').trim() || customer.email || '').trim();
  if(email && email.indexOf('@') !== -1) return 'email';
  return 'text';
}

// What the visit is for, said in the heads-up (Nov 8): a stop is the weekly
// service; a job is named by its kind, with its title for a task or work order.
function headsUpWhat(job){
  if(!job) return 'your weekly service';
  const kind = shownJobKind(job);
  const title = String(job.title || '').trim();
  if(kind === 'filter clean') return 'your filter clean';
  if(kind === 'clean refill') return 'your clean and refill';
  if(kind === 'pool drain') return 'your pool drain';
  if(kind === 'work order') return title ? 'your work order: ' + title : 'your work order';
  if(kind === 'task') return title ? 'your task: ' + title : 'your task';
  return title ? 'your ' + (kind || 'visit') + ': ' + title : 'your visit';
}

async function dispatchHeadsUp(customer, opts){
  opts = opts || {};
  const email = ((customer.notifyEmail || '').trim() || customer.email || '').trim();
  const phone = ((customer.notifyPhone || '').trim() || customer.phone || '').trim();
  const hasEmail = email.indexOf('@') !== -1;

  // Both on file and nothing chosen for this customer: ask, rather than decide
  // for the technician standing at the gate.
  let how = headsUpRouteFor(customer);
  if(hasEmail && phone && !(customer.notifyBy || '').trim()){
    how = await askHeadsUpWay(customer);
    if(!how) return;                       // they changed their mind
  }

  if(how === 'email'){
    const sent = await sendHeadsUpEmail(customer, opts.what);
    if(sent){ if(opts.automatic) showToast('Automatic On my way emailed to ' + customer.name); return; }
    // The office could not send it: the technician still has a way to tell them
  }
  // Automatic: the phone only opens Messages straight after a tap, and the
  // tap on Submit is long gone by now, so one button opens it
  if(opts.automatic){ promptHeadsUpText(customer, opts.away); return; }
  sendOnMyWay(customer, opts.what);
}

function promptHeadsUpText(customer, away){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:340px;">'
    + '<h2 style="font-size:18px;margin:0 0 6px;">Automatic On my way</h2>'
    + '<p style="font-size:13.5px;margin:0 0 4px;"><strong>' + escapeHtmlForEmail(customer.name) + '</strong> is '
    + (away === 1 ? 'your next stop' : away + ' stops away') + '.</p>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">Their heads-up text is ready to send.</p>'
    + '<button class="btn btn-primary" data-go style="width:100%;">Open text message</button>'
    + '<button class="btn btn-ghost" data-later style="width:100%;margin-top:8px;">Not now</button>'
    + '</div>';
  overlay.dataset.stayOpen = '1';     // a tap outside doesn't close it (Oct 3)
  document.body.appendChild(overlay);
  const close = ()=>{ try{ document.body.removeChild(overlay); }catch(e){} };
  overlay.querySelector('[data-go]').addEventListener('click', ()=>{ close(); sendOnMyWay(customer); });
  overlay.querySelector('[data-later]').addEventListener('click', close);
}

// Text or email, asked once at the moment of sending
function askHeadsUpWay(customer){
  return new Promise(resolve=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = '<div class="confirm-box" style="max-width:340px;">'
      + '<h2 style="font-size:18px;margin:0 0 10px;">On my way</h2>'
      + '<h3 style="font-size:15px;margin:0 0 4px;">Tell ' + escapeHtmlForEmail(customer.name) + ' how?</h3>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">'
      + 'An email goes from the office. A text opens on this phone for you to send.</p>'
      + '<button class="btn btn-primary" id="huEmail" style="width:100%;">Email</button>'
      + '<button class="btn btn-primary" id="huText" style="width:100%;margin-top:8px;">Text message</button>'
      + '<button class="btn btn-ghost" id="huCancel" style="width:100%;margin-top:8px;">Cancel</button>'
      + '</div>';
    overlay.dataset.stayOpen = '1';   // only Email, Text message or Cancel close it (Oct 3)
    document.body.appendChild(overlay);
    const done = answer => { try{ document.body.removeChild(overlay); }catch(e){ weirProblem('askHeadsUpWay', e); } resolve(answer); };
    overlay.querySelector('#huEmail').addEventListener('click', ()=> done('email'));
    overlay.querySelector('#huText').addEventListener('click', ()=> done('text'));
    overlay.querySelector('#huCancel').addEventListener('click', ()=> done(null));
  });
}

async function sendHeadsUpEmail(customer, what){
  what = what || headsUpWhat(null);
  const toName = (customer.notifyName || '').trim() || customer.name;
  const toEmail = (customerEmailTo({email: customer.notifyEmail}) || customerEmailTo(customer) || '').trim();
  if(!toEmail || toEmail.indexOf('@') === -1) return false;

  const session = deviceGet('session');
  if(!session || !session.access_token){
    noteLastHeadsUp('the old way', 'this phone needs signing in again');
    return false;
  }

  const text = 'Hi ' + toName + ', just a heads up that I am on my way for '
    + what + ' today. See you shortly.';
  const html = '<!DOCTYPE html><html><body style="margin:0;background:#F4F7F6;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
    + 'style="background:#F4F7F6;padding:24px 0;"><tr><td align="center">'
    + '<table role="presentation" width="520" cellpadding="0" cellspacing="0" border="0" '
    + 'style="width:520px;max-width:100%;background:#fff;border-radius:14px;overflow:hidden;'
    + 'font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;">'
    + '<tr><td style="padding:26px 26px 6px;">'
    + '<div style="font-size:19px;font-weight:700;color:#16302E;">On my way</div></td></tr>'
    + '<tr><td style="padding:10px 26px 26px;font-size:15px;line-height:1.6;color:#334444;">'
    + escapeHtmlForEmail(text) + '</td></tr>'
    + '</table></td></tr></table></body></html>';

  try{
    const res = await fetch(FIELD_SUPABASE_URL + '/functions/v1/send-report', {
      method: 'POST',
      headers: {'apikey': FIELD_SUPABASE_KEY,
                'Authorization': 'Bearer ' + session.access_token,
                'Content-Type': 'application/json'},
      body: JSON.stringify({to: toEmail, subject: 'On my way', html: html, customerId: customer.id, kind: 'onmyway'})
    });
    if(res.status === 401){
      const again = await fieldRefresh();
      if(again === true) return sendHeadsUpEmail(customer, what);
      noteLastHeadsUp('the old way', 'this phone needs signing in again');
      return false;
    }
    if(!res.ok){
      const body = await res.json().catch(()=> ({}));
      noteLastHeadsUp('the old way', body.error || ('the office said ' + res.status));
      return false;
    }
    noteLastHeadsUp('office', '');
    showToast('Heads-up sent to ' + toName);
    return true;
  }catch(e){
    noteLastHeadsUp('the old way', 'no connection when it was sent');
    return false;
  }
}

function escapeHtmlForEmail(t){
  return String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function noteLastHeadsUp(by, why){
  try{
    deviceSet('lastHeadsUp', {at: new Date().toISOString(), by: by, why: why || ''});
    setTimeout(fieldRenderSyncCard, 0);
  }catch(e){}
}

function sendOnMyWay(customer, what){
  what = what || headsUpWhat(null);
  // Some customers want the heads-up going to someone else — a property
  // manager, a spouse, whoever is actually there to open the gate.
  const toName = (customer.notifyName || '').trim() || customer.name;
  const toPhone = (customer.notifyPhone || '').trim() || customer.phone;

  const smsText = `Hi ${toName}, this is your pool tech — just a heads up that I'll be at the house soon for ${what}. See you shortly!`;

  if(toPhone){
    const digits = toPhone.replace(/[^\d+]/g, '');
    const encodedText = encodeURIComponent(smsText);
    const link = document.createElement('a');
    link.href = `sms:${digits}?body=${encodedText}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('Text message opening — review and hit send');
    return;
  }

  const toEmail = (customer.notifyEmail || '').trim() || customer.email;
  if(toEmail){
    const subject = encodeURIComponent('On my way!');
    const bodyText = `Hi ${toName},\n\nJust letting you know I'm on my way for ${what} today.\n\nSee you soon!`;
    const encodedBody = encodeURIComponent(bodyText);
    const link = document.createElement('a');
    link.href = `mailto:${toEmail}?subject=${subject}&body=${encodedBody}`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    showToast('No phone on file — opening email instead');
    return;
  }

  showToast('No phone or email on file for ' + customer.name);
}

function adminMatchesSearch(c, term){
  if(c && c.oneTime) return false;   // used for one job only (Nov 14)
  if(!term) return true;
  const haystack = [c.name, c.address, c.phone, c.email].filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(term);
}

async function renderCustomerList(){
  const container = document.getElementById('customerList');
  const term = adminCustomerSearchTerm.trim().toLowerCase();

  // Results only appear once you search — no long list sitting on the tab
  if(!term){
    container.innerHTML = '';
    return;
  }
  if(customers.length === 0){
    container.innerHTML = '<div class="empty">No customers yet. Add one from the Log reading tab.</div>';
    return;
  }
  const visible = customers.filter(c => adminMatchesSearch(c, term));
  if(visible.length === 0){
    container.innerHTML = '<div class="empty">No customers match "' + adminCustomerSearchTerm.trim() + '".</div>';
    return;
  }
  container.innerHTML = '';
  visible.forEach(c=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    const dayLabel = c.day ? c.day : 'No day set';
    row.innerHTML = `<div style="min-width:0;flex:1 1 auto;">${custNameLineHtml(c, false)}<div class="cust-meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${c.address || 'No address on file'}</div></div>`;
    const rightWrap = document.createElement('div');
    rightWrap.style.display = 'flex';
    rightWrap.style.alignItems = 'center';
    rightWrap.style.gap = '10px';
    const editBtn = document.createElement('button');
    editBtn.className = 'btn btn-ghost';
    editBtn.style.width = 'auto';
    editBtn.style.padding = '6px 10px';
    editBtn.style.fontSize = '12px';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', (e)=>{
      e.stopPropagation();
      openCustomerEditor(c);
    });
    rightWrap.appendChild(editBtn);
    const chev = document.createElement('div');
    chev.className = 'chev';
    chev.textContent = '›';
    rightWrap.appendChild(chev);
    row.appendChild(rightWrap);
    row.addEventListener('click', ()=>openCustomerEditor(c));
    container.appendChild(row);
  });
}

// Tick what to send, then the phone's own share list (Messages, Gmail,
// WhatsApp...) or Copy. Gate codes go only when ticked.
function shareCustomerAddress(c){
  const line2 = [c.city, [c.state, c.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [c.address, line2].filter(Boolean).join(', ');
}

function shareCustomerText(c, pick){
  const lines = [String(c.name || '')];
  const addr = shareCustomerAddress(c);
  if(pick.address && addr){
    lines.push(addr);
    lines.push('https://maps.google.com/?q=' + encodeURIComponent(addr));
  }
  if(pick.phone && c.phone) lines.push('Phone: ' + c.phone);
  if(pick.email && c.email) lines.push('Email: ' + c.email);
  if(pick.gates){
    if(c.neighborhoodGateCode) lines.push('Neighborhood gate: ' + c.neighborhoodGateCode);
    if(c.gateCode) lines.push('Yard gate: ' + c.gateCode);
  }
  return lines.join('\n');
}

function shareCustomerVcard(c, pick){
  const esc = v => String(v || '').replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/[,;]/g, m => '\\' + m);
  const out = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + esc(c.name)];
  if(pick.phone && c.phone) out.push('TEL;TYPE=CELL:' + esc(c.phone));
  if(pick.email && c.email) out.push('EMAIL:' + esc(c.email));
  if(pick.address && c.address) out.push('ADR;TYPE=HOME:;;' + esc(c.address) + ';' + esc(c.city) + ';' + esc(c.state) + ';' + esc(c.zip) + ';');
  out.push('END:VCARD');
  return out.join('\r\n');
}

function openShareCustomer(c){
  if(!c || !isAdminUser()) return;
  const name = String(c.name || '');
  const addr = shareCustomerAddress(c);
  const gates = [c.neighborhoodGateCode ? 'Neighborhood gate ' + c.neighborhoodGateCode : '', c.gateCode ? 'Yard gate ' + c.gateCode : ''].filter(Boolean).join(' \u00b7 ');
  const items = [
    ['address', 'Address', addr ? addr + ' \u00b7 with a map link' : '', !!addr],
    ['phone', 'Phone', c.phone || '', !!c.phone],
    ['email', 'Email', c.email || '', false],
    ['gates', 'Gate codes', gates ? gates + ' \u00b7 off unless ticked' : '', false],
    ['card', 'Save as a contact', 'Adds a contact card they can tap to save', false]
  ].filter(it => it[0] === 'card' || it[2]);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.alignItems = 'flex-end';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:520px;width:100%;border-radius:18px 18px 0 0;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 4px;"></h3><p style="font-size:12.5px;color:var(--muted);margin:0 0 10px;">Tick what to send, then pick how to send it.</p>';
  box.querySelector('h3').textContent = 'Share ' + name;
  const boxes = {};
  items.forEach(([key, label, detail, on])=>{
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:flex-start;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);font-size:14.5px;font-weight:600;cursor:pointer;';
    const cb = document.createElement('input');
    cb.type = 'checkbox'; cb.checked = on; cb.style.cssText = 'width:auto;margin:3px 0 0;';
    boxes[key] = cb;
    row.appendChild(cb);
    const txt = document.createElement('span');
    txt.textContent = label;
    const sm = document.createElement('small');
    sm.style.cssText = 'display:block;font-weight:400;font-size:12.5px;color:var(--muted);';
    sm.textContent = detail;
    txt.appendChild(sm);
    row.appendChild(txt);
    box.appendChild(row);
  });
  if(!addr && !c.phone && !c.email){
    box.insertAdjacentHTML('beforeend', '<p style="font-size:13px;color:var(--rust);margin:10px 0 0;">There\u2019s no address, phone or email on file to share yet.</p>');
  }
  const btns = document.createElement('div');
  btns.className = 'btn-row';
  btns.style.cssText = 'margin-top:14px;gap:8px;';
  const mk = (t, cls) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + cls; b.textContent = t; btns.appendChild(b); return b; };
  const share = mk('Share\u2026', 'btn-primary'), copy = mk('Copy', 'btn-ghost'), cancel = mk('Cancel', 'btn-ghost');
  share.style.flex = '1'; copy.style.width = 'auto'; cancel.style.width = 'auto';
  box.appendChild(btns);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  const picked = ()=>{
    const p = {}; Object.keys(boxes).forEach(k => p[k] = boxes[k].checked);
    return p;
  };
  const nothing = p => !(p.address || p.phone || p.email || p.gates || p.card);
  cancel.addEventListener('click', close);
  copy.addEventListener('click', async ()=>{
    const p = picked();
    if(nothing(p)){ showToast('Tick something to send first'); return; }
    const text = shareCustomerText(c, p);
    try{ await navigator.clipboard.writeText(text); showToast('Copied'); close(); }
    catch(e){ showToast('Couldn\u2019t copy on this phone'); }
  });
  share.addEventListener('click', async ()=>{
    const p = picked();
    if(nothing(p)){ showToast('Tick something to send first'); return; }
    const text = shareCustomerText(c, p);
    const data = {title: name, text: text};
    if(p.card){
      try{
        const file = new File([shareCustomerVcard(c, p)], (String(c.name || 'contact').replace(/[^\w ]+/g, '').trim() || 'contact') + '.vcf', {type: 'text/vcard'});
        if(navigator.canShare && navigator.canShare({files: [file]})) data.files = [file];
      }catch(e){}
    }
    if(navigator.share){
      try{ await navigator.share(data); close(); }
      catch(e){ if(e && e.name === 'AbortError') return; showToast('Couldn\u2019t open sharing \u2014 try Copy'); }
      return;
    }
    // No share list (a computer): copy instead
    try{ await navigator.clipboard.writeText(text); showToast('Sharing isn\u2019t available here \u2014 copied instead'); close(); }
    catch(e){ showToast('Sharing isn\u2019t available here'); }
  });
}

function openCustomerEditor(customer){
  editingCustomerId = customer.id;
  document.getElementById('ncName').value = customer.name || '';
  document.getElementById('ncAddress').value = customer.address || '';
  document.getElementById('ncCity').value = customer.city || '';
  document.getElementById('ncState').value = customer.state || '';
  document.getElementById('ncZip').value = customer.zip || '';
  document.getElementById('ncEmail').value = customer.email || '';
  document.getElementById('ncPhone').value = customer.phone || '';
  document.getElementById('ncDay').value = customer.day || '';
  ncExtraDays = (Array.isArray(customer.extraDays) ? customer.extraDays : []).filter(Boolean);
  renderNcDayButtons();
  document.getElementById('ncHasPool').checked = customer.hasPool !== false;
  document.getElementById('ncHasSpa').checked = !!customer.hasSpa;
  document.getElementById('ncPoolGallons').value = customer.poolGallons || '';
  document.getElementById('ncGateCode').value = customer.gateCode || '';
  const nG = document.getElementById('ncNeighborhoodGateCode');
  if(nG) nG.value = customer.neighborhoodGateCode || '';
  document.getElementById('ncAccessNotes').value = customer.accessNotes || '';
  populateNcTechnicianSelect();
  document.getElementById('ncTechnician').value = customer.technicianId || '';
  ncFountains = (customer.fountains || []).map(f =>
    typeof f === 'string'
      ? {id:'fountain_'+Date.now()+'_'+Math.random().toString(36).slice(2,7), name:f}
      : {id:f.id, name:f.name}
  );
  renderNcFountainFields();
  ncDogs = (customer.dogs || []).map(d => ({...d}));
  renderNcDogFields();
  document.getElementById('newCustomerHeading').textContent = 'Edit customer';
  renderNcLastDone(customer);
  { const sb = document.getElementById('ncShareBtn'); if(sb) sb.style.display = isAdminUser() ? '' : 'none'; }
  document.getElementById('btnSaveCustomer').textContent = 'Save changes';
  switchView('customers');
  showCustomerForm();
}

async function getCustomerServiceDates(customerId){
  const customer = customers.find(c => c.id === customerId);
  if(!customer) return [];
  // Keyed by date AND whether it was a redo, so an original and a redo on the
  // same day are two separate reports rather than one hiding the other.
  const dateMap = new Map();
  // A corrected report's original stays under a key of its own ("|g0"), so the
  // edit is the report shown for that day and the original is still there (Nov 8)
  const keyFor = r => r.date.slice(0,10) + (r.isRedo ? '|redo' : '') + (r.superseded ? '|g' + (r.gen || 0) : '');
  const keyMeta = new Map();
  const noteMeta = r => { if(!r) return; const k = keyFor(r);
    if(r.superseded) keyMeta.set(k, {sup: true, gen: r.gen || 0, at: r.date});
    else if(r.editedAt) keyMeta.set(k, {edited: true, at: r.editedAt}); };
  // Keys with any body actually serviced; the rest were skipped (Oct 3)
  const servicedKeys = new Set();
  const note = r => { if(r && !r.skipped) servicedKeys.add(keyFor(r)); };

  const poolList = await loadReadings(customerId, 'pool');
  poolList.forEach(r=>{
    const k = keyFor(r);
    if(!dateMap.has(k)) dateMap.set(k, r.date);
    note(r); noteMeta(r);
  });

  const spaList = await loadReadings(customerId, 'spa');
  spaList.forEach(r=>{
    const k = keyFor(r);
    if(!dateMap.has(k)) dateMap.set(k, r.date);
    note(r); noteMeta(r);
  });

  for(const f of getValidFountains(customer)){
    const fList = await loadFountainReadings(customerId, f.id);
    fList.forEach(r=>{
      const k = keyFor(r);
      if(!dateMap.has(k)) dateMap.set(k, r.date);
      note(r);
    });
  }

  const skipList = await loadSkippedVisits(customerId);
  skipList.forEach(r=>{
    if(!dateMap.has(r.date)) dateMap.set(r.date, r.timestamp || r.date);
  });

  const out = Array.from(dateMap.entries())
    .map(([key, ts]) => ({dateStr: key, ts, isRedo: key.indexOf('|redo') !== -1, day: key.slice(0, 10),
                          skipped: !servicedKeys.has(key), meta: keyMeta.get(key) || null}));
  // Work orders submitted for this customer, each a report of its own (Oct 3)
  workOrderVisitsFor(customerId).forEach(j=>{
    out.push({dateStr: 'wo:' + j.id, ts: j.doneAt || (j.date + 'T12:00:00'), isRedo: false,
              day: j.doneAt ? localDateOfStamp(j.doneAt) : j.date, wo: j});
  });
  filterCleanVisitsFor(customerId).forEach(f=>{
    out.push({dateStr: 'fc:' + f.id, ts: f.doneAt || (f.date + 'T12:00:00'), isRedo: false,
              day: f.doneAt ? localDateOfStamp(f.doneAt) : f.date, fc: f});
  });
  // Pool drains (Oct 10)
  poolDrainVisitsFor(customerId).forEach(f=>{
    out.push({dateStr: 'pd:' + f.id, ts: f.doneAt || (f.date + 'T12:00:00'), isRedo: false,
              day: f.doneAt ? localDateOfStamp(f.doneAt) : f.date, pd: f});
  });
  // Finished tasks for this customer (Oct 3)
  finishedTasksFor(customerId).forEach(t=>{
    out.push({dateStr: 'tk:' + t.id, ts: t.doneAt || ((t.date || '') + 'T12:00:00'), isRedo: false,
              day: t.doneAt ? localDateOfStamp(t.doneAt) : t.date, task: t});
  });
  return out.sort((a,b) => String(b.ts).localeCompare(String(a.ts)));
}

// Tasks finished for a customer (Oct 3)
function finishedTasksFor(customerId){
  return (lsGet('tasks') || []).filter(t => t && t.done
    && ((t.customerIds || []).map(String).indexOf(String(customerId)) !== -1 || String(t.customerId) === String(customerId)));
}

// A finished job's report gets the same buttons as a service report (Dec 2): Share report +
// photo and Resend. They work from what
// the customer's email says, so what is copied, downloaded and resent is the same report.
// `refs` are the job's photos. The Delete in the report itself stays the job's own.
async function showJobReportActions(doc, customer, job, refs){
  if(!isAdminUser() || !doc || !customer) return;
  const srcs = [];
  for(const r of (refs || []).filter(Boolean)){
    try{ const src = await resolvePhoto(r); if(src) srcs.push(src); }catch(e){ weirProblem('showJobReportActions', e); }
  }
  // Another report may have been opened while the photos were loading
  if(!doc.isConnected) return;
  const techName = job.doneBy && job.doneBy !== 'office' ? techNameFor(job.doneBy) : '';
  currentReportText = jobReportText(customer, job, techName);
  currentReportHtml = buildJobEmailHtml(customer, job, techName);
  currentReportPhotos = srcs.map((src, i)=> ({name: 'photo-' + (i + 1) + '.jpg', source: src, caption: ''}));
  currentReportMeta = {subject: jobEmailSubject(customer, job), kind: jobEmailKind(job)};
  const acts = document.getElementById('reportActions');
  acts.style.display = 'flex';
  acts.dataset.email = customerEmailTo(customer) || customer.email || '';
  acts.dataset.customerName = customer.name;
  acts.dataset.customerId = customer.id;
  acts.dataset.readingId = '';
  acts.dataset.poolReadingId = '';
  acts.dataset.spaReadingId = '';
  acts.dataset.fountainReadings = '[]';
  acts.dataset.type = 'job';
  acts.dataset.canDelete = currentJobDelete ? '1' : '';
  acts.dataset.photo = srcs[0] || '';
  const share = document.getElementById('btnSharePhoto');
  share.style.display = srcs[0] ? 'inline-flex' : 'none';
}

// A finished task's report: what it was, the details, and the technician's notes
async function renderTaskReport(customerId, taskId){
  currentJobDelete = null;
  const out = document.getElementById('reportOutput');
  document.getElementById('reportActions').style.display = 'none';
  document.getElementById('btnSharePhoto').style.display = 'none';
  const customer = customers.find(c => c.id === customerId);
  const t = finishedTasksFor(customerId).find(x => String(x.id) === String(taskId));
  if(!customer || !t){ out.innerHTML = '<div class="empty">This task is no longer here.</div>'; return; }
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const sec = l => '<div style="font-family:\'JetBrains Mono\',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);'
    + 'text-transform:uppercase;letter-spacing:0.07em;margin:16px 0 6px;">' + l + '</div>';
  const by = t.doneBy === 'office' ? 'the office' : techNameFor(t.doneBy || t.technicianId);
  out.innerHTML = '<div class="report-doc">'
    + '<div class="report-head"><div>'
    + '<h2>Task</h2>'
    + '<div class="rdate">' + esc(customer.name) + (customer.address ? ' \u2014 ' + esc(customer.address) : '') + '</div>'
    + (t.date ? '<div class="rdate">Scheduled for ' + esc(fmtDate(t.date + 'T12:00:00'))
        + (t.doneAt ? ' \u00b7 Completed ' + esc(fmtDateTime(t.doneAt)) : '') + '</div>' : '')
    + (t.doneBy ? '<div class="rdate">Completed by ' + esc(by) + '</div>' : '')
    + (t.doneDurationMs ? '<div class="rdate">Time on the job ' + esc(formatDuration(t.doneDurationMs)) + '</div>' : '')
    + '</div><div class="report-badge">Completed</div></div>'
    + sec(isRefillJob(t) ? 'Clean & refill' : 'Task') + '<div class="report-notes" style="white-space:pre-wrap;">' + esc(t.title || 'Task') + '</div>'
    + (t.details ? sec('Details') + '<div class="report-notes" style="white-space:pre-wrap;">' + esc(t.details) + '</div>' : '')
    + (t.doneNotes ? sec('Technician\u2019s notes') + '<div class="report-notes" style="white-space:pre-wrap;">' + esc(t.doneNotes) + '</div>' : '')
    + '</div>';
  // The same buttons as a service report, with this customer's own photos (Dec 2)
  const sub = jobSubmissions().find(x => x && x.key === 'task:' + t.id + ':' + customerId) || {};
  showJobReportActions(out.querySelector('.report-doc'), customer, {
    kind: 'task', id: t.id + ':' + customerId, title: isRefillJob(t) ? jobKindLabel('clean refill') : (t.title || 'Task'),
    date: t.date, doneAt: t.doneAt, doneBy: t.doneBy || '',
    doneExtraWork: Array.isArray(t.extraWork) ? t.extraWork.map(li => String((li && li.description) || '').trim()).filter(Boolean) : [],
    donePhoto: sub.photo || null, donePhotoMore: sub.photoMore || []
  }, [sub.photo].concat(sub.photoMore || []));
}

// Filter cleans submitted on the job screen (Oct 3), shown the same way
function filterCleanVisitsFor(customerId){
  return (lsGet('scheduledFilterCleans') || [])
    .filter(s => s && s.status === 'done' && String(s.customerId) === String(customerId));
}

// Pool drains submitted on the job screen (Oct 10), shown the same way
function poolDrainVisitsFor(customerId){
  return (lsGet('scheduledPoolDrains') || [])
    .filter(s => s && s.status === 'done' && String(s.customerId) === String(customerId));
}

function workOrderNumberText(n){ return n ? '#' + String(n).padStart(4, '0') : ''; }

// The video: from this phone if it was taken here, otherwise from the office
async function workOrderVideoSource(ref){
  if(!isPhotoRef(ref)) return null;
  const id = ref.slice(PHOTO_REF.length);
  const here = await loadPhotoData(id);
  if(here) return {data: here};
  if(!deviceGet('session')) return {gone: true};
  try{
    const s = deviceGet('session');
    const r = await fetch(FIELD_SUPABASE_URL + '/rest/v1/photos?select=id,path&kind=eq.video&deleted=eq.false&id=eq.'
      + encodeURIComponent(id) + '&limit=1', {
      headers: {'apikey': FIELD_SUPABASE_KEY, 'Authorization': 'Bearer ' + (s && s.access_token)}
    });
    if(r.ok){
      const rows = await r.json();
      if(Array.isArray(rows) && rows[0] && rows[0].path) return {path: rows[0].path};
    }
  }catch(e){}
  return {gone: true};
}

async function renderWorkOrderReport(customerId, jobId, isClean){
  currentJobDelete = null;
  // isClean: true for a filter clean, 'drain' for a pool drain (Oct 10)
  const isDrain = isClean === 'drain';
  const jobWord = isDrain ? 'pool drain' : isClean ? 'filter clean' : 'work order';
  const out = document.getElementById('reportOutput');
  document.getElementById('reportActions').style.display = 'none';
  document.getElementById('btnSharePhoto').style.display = 'none';
  const customer = customers.find(c => c.id === customerId);
  const j = (isDrain ? poolDrainVisitsFor(customerId) : isClean ? filterCleanVisitsFor(customerId) : workOrderVisitsFor(customerId)).find(x => String(x.id) === String(jobId));
  if(!customer || !j){
    out.innerHTML = '<div class="empty">This ' + jobWord + ' is no longer here.</div>';
    return;
  }
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const sec = t => '<div style="font-family:\'JetBrains Mono\',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);'
    + 'text-transform:uppercase;letter-spacing:0.07em;margin:16px 0 6px;">' + t + '</div>';
  const num = workOrderNumberText(j.workOrderNumber);
  const by = j.doneBy === 'office' ? 'the office' : techNameFor(j.doneBy || j.technicianId);
  const items = (j.lineItems || []).filter(li => li && String(li.description || '').trim());
  let total = 0;
  let rows = '';
  items.forEach(li=>{
    const qty = Number(li.qty) || 1, price = Number(li.price) || 0;
    total += qty * price;
    rows += '<tr><td>' + esc(li.description) + (li.detail ? '<div style="font-size:12px;color:var(--muted);font-weight:400;margin-top:2px;">' + esc(li.detail) + '</div>' : '') + '</td>'
      + '<td style="text-align:right;color:var(--muted);font-family:\'Inter\',sans-serif;font-weight:500;white-space:nowrap;">' + qty + ' \u00d7 ' + workOrderMoney(price) + '</td>'
      + '<td style="width:90px;">' + workOrderMoney(qty * price) + '</td></tr>';
  });
  if(items.length){
    rows += '<tr><td style="color:var(--ink);font-weight:600;border-bottom:none;">Total</td><td style="border-bottom:none;"></td>'
      + '<td style="color:var(--gold);border-bottom:none;">' + workOrderMoney(total) + '</td></tr>';
  }
  out.innerHTML = '<div class="report-doc">'
    + '<div class="report-head"><div>'
    + '<h2>' + (isDrain ? drainTitle(j) : isClean ? esc(fcTitle(j)) : 'Work order ' + esc(num)) + '</h2>'
    + '<div class="rdate">' + esc(customer.name) + (customer.address ? ' \u2014 ' + esc(customer.address) : '') + '</div>'
    + '<div class="rdate">Scheduled for ' + esc(fmtDate(j.date + 'T12:00:00'))
    + (j.doneAt ? ' \u00b7 Submitted ' + esc(fmtDateTime(j.doneAt)) : '') + '</div>'
    + '<div class="rdate">Submitted by ' + esc(by) + '</div>'
    + (j.doneDurationMs ? '<div class="rdate">Time on the job ' + esc(formatDuration(j.doneDurationMs)) + '</div>' : '')
    + '</div><div class="report-badge">Completed</div></div>'
    + (items.length ? sec('Line items') + '<table class="report-table">' + rows + '</table>' : '')
    + (j.notes ? sec('Work order notes') + '<div class="report-notes" style="white-space:pre-wrap;">' + esc(j.notes) + '</div>' : '')
    + (j.doneNotes ? sec('Technician\u2019s notes') + '<div class="report-notes" style="white-space:pre-wrap;">' + esc(j.doneNotes) + '</div>' : '')
    + (j.donePhoto ? sec((j.donePhotoMore || []).length ? 'Photos' : 'Photo') + '<div data-wo-photo style="display:flex;gap:10px;flex-wrap:wrap;font-size:12.5px;color:var(--muted);">Loading the photo\u2026</div>' : '')
    + '</div>';
  const doc = out.querySelector('.report-doc');

  // The photo, full size when pressed
  if(j.donePhoto){
    const holder = doc.querySelector('[data-wo-photo]');
    Promise.all([j.donePhoto].concat(j.donePhotoMore || []).map(r => resolvePhoto(r))).then(list=>{
      if(!holder.isConnected) return;
      const srcs = list.filter(Boolean);
      if(!srcs.length){ holder.textContent = 'The photos couldn\u2019t be loaded (no signal, or they haven\u2019t reached the office yet).'; return; }
      holder.textContent = '';
      srcs.forEach((src, i)=>{
        const img = document.createElement('img');
        img.src = src;
        img.alt = 'Photo ' + (i + 1);
        img.style.cssText = 'width:130px;border-radius:9px;border:1px solid var(--line);display:block;cursor:zoom-in;';
        img.addEventListener('click', ()=> openPhotoFullSize(src));
        holder.appendChild(img);
      });
    });
  }

  // The video, for owners and admins (office only, kept 7 days)
  if(j.doneVideo && isAdminUser()){
    const headText = doc.querySelector('.report-head > div');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost';
    btn.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;margin:8px 0 0 0;';
    const vcount = 1 + (j.doneVideoMore || []).length;
    btn.textContent = '\u25b6 Watch video' + (vcount > 1 ? 's (' + vcount + ')' : '');
    btn.title = 'The technician\u2019s video \u2014 office only';
    btn.addEventListener('click', async e=>{
      e.stopPropagation();
      const srcs = [];
      for(const r of [j.doneVideo].concat(j.doneVideoMore || [])){
        const src = await workOrderVideoSource(r);
        if(src && !src.gone) srcs.push(src);
      }
      if(!srcs.length){ showToast('This video couldn\u2019t be loaded (no signal, or past its 7 days)'); return; }
      openVisitVideos(srcs);
    });
    headText.appendChild(btn);
  }

  // Deleted everywhere, by the office only (a technician's phone can't)
  if(isAdminUser()){
    // Pressed from the bin in the report buttons, beside the others (Dec 2)
    currentJobDelete = async ()=>{
      const ok = await confirmDialog('Delete ' + (isClean ? 'this ' + jobWord : 'work order ' + num) + ' from ' + fmtDate(j.date + 'T12:00:00') + '?\n\n'
        + 'It is removed for good from Service reports' + (isClean ? '' : ' and WorkCenter History') + ', on every device, and cannot be brought back.',
        'Delete for good');
      if(!ok) return;
      const listKey = isDrain ? 'scheduledPoolDrains' : isClean ? 'scheduledFilterCleans' : 'scheduledWorkOrders';
      const jobs = lsGet(listKey) || [];
      if(jobs.some(x => x && String(x.id) === String(j.id))) queueOfficeWork(isDrain ? 'pool_drain' : isClean ? 'filter_clean' : 'work_order', j.id, true);
      lsSet(listKey, jobs.filter(x => !(x && String(x.id) === String(j.id))));
      lsSet('jobSubmissions', (lsGet('jobSubmissions') || []).filter(x => !(x && x.kind === jobWord
        && String(x.sourceId) === String(j.id))));
      fieldNoteLocalChange();
      try{ if(typeof awcRenderHistory === 'function' && document.getElementById('awcHistList')) awcRenderHistory(); }catch(e){ weirProblem('renderWorkOrderReport', e); }
      await refreshDateSelector(customerId);
      showToast(isDrain ? 'Pool drain deleted' : isClean ? 'Filter clean deleted' : 'Work order deleted');
    };
  }
  // The same buttons as a service report (Dec 2)
  showJobReportActions(doc, customer, Object.assign({kind: jobWord}, j), [j.donePhoto].concat(j.donePhotoMore || []));
}

async function renderDateReport(customerId, dateStr){
  if(!customerId || !dateStr) return;
  try{ placeReportUnderRow(dateStr); }catch(e){ weirProblem('renderDateReport', e); }

  // The key may carry a "|redo" suffix, marking which of the day's two
  // reports is wanted
  // A work order (Oct 3)
  if(dateStr.indexOf('wo:') === 0){ await renderWorkOrderReport(customerId, dateStr.slice(3)); return; }
  if(dateStr.indexOf('fc:') === 0){ await renderWorkOrderReport(customerId, dateStr.slice(3), true); return; }
  if(dateStr.indexOf('pd:') === 0){ await renderWorkOrderReport(customerId, dateStr.slice(3), 'drain'); return; }
  if(dateStr.indexOf('tk:') === 0){ await renderTaskReport(customerId, dateStr.slice(3)); return; }
  const wantRedo = dateStr.indexOf('|redo') !== -1;
  const genHit = /\|g(\d+)/.exec(dateStr);
  const plainDate = dateStr.replace('|redo', '').replace(/\|g\d+/, '');
  const matches = r => r.date.slice(0,10) === plainDate && !!r.isRedo === wantRedo
    && (genHit ? (!!r.superseded && (r.gen || 0) === Number(genHit[1])) : !r.superseded);

  const skipList = await loadSkippedVisits(customerId);
  const skipRecord = skipList.find(r => r.date === plainDate);
  if(skipRecord && !wantRedo){
    await renderReport(customerId, skipRecord.id);
    return;
  }

  const customer = customers.find(c => c.id === customerId);
  if(!customer) return;

  const poolList = await loadReadings(customerId, 'pool');
  const poolReading = poolList.find(matches);
  const spaList = await loadReadings(customerId, 'spa');
  const spaReading = spaList.find(matches);
  const fountainRefs = [];
  for(const f of getValidFountains(customer)){
    const fList = await loadFountainReadings(customerId, f.id);
    const match = fList.find(matches);
    if(match) fountainRefs.push({fountainId: f.id, readingId: match.id});
  }

  if(!poolReading && !spaReading && fountainRefs.length === 0){
    document.getElementById('reportOutput').innerHTML = '<div class="empty">No report found for this date.</div>';
    document.getElementById('reportActions').style.display = 'none';
      document.getElementById('btnSharePhoto').style.display = 'none';
    return;
  }

  await renderFullCombinedReport(customerId, poolReading ? poolReading.id : null, spaReading ? spaReading.id : null, fountainRefs);
}

async function refreshDateSelector(customerId){
  const dates = await getCustomerServiceDates(customerId);
  const sel = document.getElementById('reportReadingSelect');
  sel.innerHTML = '';
  if(dates.length === 0){
    const opt = document.createElement('option');
    opt.textContent = 'No reports yet';
    opt.value = '';
    sel.appendChild(opt);
    availableReportDates = [];
    reportDateDays = [];
    reportRowsCustomer = customerId; reportRowsList = []; reportOpenKey = null;
    putReportBackHome(); drawReportRows();
    document.getElementById('reportOutput').innerHTML = '';
    document.getElementById('reportActions').style.display = 'none';
      document.getElementById('btnSharePhoto').style.display = 'none';
    return;
  }
  availableReportDates = dates.map(d => d.dateStr);
  reportDateDays = dates.map(d => ({key: d.dateStr, day: d.day || String(d.dateStr).slice(0, 10)}));
  // Nothing picked until a date is chosen here or a row is pressed (Oct 3)
  const none = document.createElement('option');
  none.value = '';
  // mm/dd/yyyy, like every other date box (Nov 2)
  none.textContent = 'mm/dd/yyyy';
  sel.appendChild(none);
  const mdy = ts => { const t = new Date(ts); return isNaN(t) ? '' : String(t.getMonth() + 1).padStart(2, '0') + '/' + String(t.getDate()).padStart(2, '0') + '/' + t.getFullYear(); };
  dates.forEach(d=>{
    const opt = document.createElement('option');
    opt.value = d.dateStr;
    opt.textContent = d.wo
      ? mdy(d.ts) + '  \u2014 Work order ' + workOrderNumberText(d.wo.workOrderNumber)
      : d.fc ? mdy(d.ts) + '  \u2014 Filter clean'
      : d.pd ? mdy(d.ts) + '  \u2014 ' + drainTitle(d.pd)
      : d.task ? mdy(d.ts) + '  \u2014 Task'
      : mdy(d.ts) + (d.isRedo ? '  \u2014 redone' : '') + correctionLabel(d.meta, false);
    sel.appendChild(opt);
  });
  document.getElementById('reportDateHint').style.display = 'none';
  // Rows, newest at the top, none opened until pressed (Oct 3)
  if(reportRowsCustomer !== customerId){ const k = document.getElementById('reportKindFilter'); if(k) k.value = ''; }
  reportRowsCustomer = customerId;
  reportRowsList = dates;
  reportRowsShown = REPORT_ROWS_PAGE;
  reportOpenKey = null;
  sel.value = '';
  putReportBackHome();
  drawReportRows();
}

function reportAgo(ts){
  const t = new Date(ts).getTime();
  if(!t || isNaN(t)) return '';
  const days = Math.floor((Date.now() - t) / 86400000);
  if(days <= 0) return 'Today';
  if(days === 1) return 'Yesterday';
  if(days < 7) return days + ' days ago';
  if(days < 60) return Math.floor(days / 7) + (Math.floor(days / 7) === 1 ? ' week ago' : ' weeks ago');
  if(days < 730) return Math.floor(days / 30) + ' months ago';
  return Math.floor(days / 365) + ' years ago';
}

function putReportBackHome(){
  const home = document.getElementById('reportOutputHome');
  const out = document.getElementById('reportOutput');
  const acts = document.getElementById('reportActions');
  if(!home || !out) return;
  out.innerHTML = '';
  if(acts) acts.style.display = 'none';
  { const b = document.getElementById('btnSharePhoto'); if(b) b.style.display = 'none'; }
  home.after(out);
  if(acts) out.after(acts);
}

function drawReportRows(){
  const box = document.getElementById('reportRows');
  if(!box) return;
  // The open report sits among the rows: lift it out (content and all) before
  // the rows are redrawn, or redrawing wipes it out with them (Oct 3)
  const home = document.getElementById('reportOutputHome');
  const outEl = document.getElementById('reportOutput');
  const actsEl = document.getElementById('reportActions');
  if(home && outEl && box.contains(outEl)){ home.after(outEl); if(actsEl) outEl.after(actsEl); }
  box.innerHTML = '';
  // No customer in the box, no rows (Oct 3)
  const custSel = document.getElementById('reportCustomerSelect');
  if(!custSel || !custSel.value || String(custSel.value) !== String(reportRowsCustomer)){
    reportRowsList = []; reportOpenKey = null;
    return;
  }
  if(!reportRowsList.length){
    box.innerHTML = '<div class="empty" style="margin-top:8px;">No reports yet.</div>';
    return;
  }
  // Only the kind chosen beside the date bar (Oct 3)
  const kindSel = document.getElementById('reportKindFilter');
  const kind = kindSel ? kindSel.value : '';
  const kindOf = d => d.wo ? 'wo' : d.fc ? 'fc' : d.pd ? 'pd' : d.task ? 'task' : 'report';
  const shownList = kind ? reportRowsList.filter(d => kindOf(d) === kind) : reportRowsList;
  if(!shownList.length){
    const name = {report: 'reports', wo: 'work orders', fc: 'filter cleans', pd: 'pool drains', task: 'tasks'}[kind] || 'reports';
    box.innerHTML = '<div class="empty" style="margin-top:8px;">No ' + name + ' yet.</div>';
    return;
  }
  shownList.slice(0, reportRowsShown).forEach(d=>{
    const isOpen = reportOpenKey === d.dateStr;
    const bar = document.createElement('div');
    bar.dataset.reportKey = d.dateStr;
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;'
      + 'padding:11px 12px;border:1px solid var(--line);border-radius:10px;margin-top:8px;'
      + 'cursor:pointer;user-select:none;-webkit-user-select:none;background:' + (isOpen ? 'var(--teal-pale)' : 'var(--card)') + ';';
    const when = document.createElement('div');
    when.style.cssText = 'font-size:14px;font-weight:600;color:var(--ink);min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    // The date in a column of one width, so the tags line up down the list (Oct 3)
    const dateCell = document.createElement('span');
    dateCell.style.cssText = 'display:inline-block;width:112px;vertical-align:middle;font-size:13.5px;';
    dateCell.textContent = fmtDate(d.ts);
    when.appendChild(dateCell);
    const tag = document.createElement('span');
    const tc = d.wo ? jobKindColours('work order') : d.fc ? jobKindColours('filter clean') : d.pd ? jobKindColours('pool drain') : d.task ? jobKindColours(isRefillJob(d.task) ? 'clean refill' : 'task')
      : ['var(--teal-pale)', 'var(--teal-deep)'];
    tag.style.cssText = "margin-left:0;vertical-align:middle;font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:600;"
      + 'letter-spacing:0.07em;text-transform:uppercase;padding:3px 6px;border-radius:6px;'
      + 'color:' + tc[1] + ';background:' + (isOpen && !d.wo && !d.fc && !d.pd && !d.task ? 'var(--card)' : tc[0]) + ';';
    tag.textContent = d.wo ? 'Work order ' + workOrderNumberText(d.wo.workOrderNumber) : d.fc ? 'Filter clean' : d.pd ? drainTitle(d.pd) : d.task ? (isRefillJob(d.task) ? 'Clean & refill' : 'Task') : 'Service report';
    when.appendChild(tag);
    const extra = d.wo ? (d.wo.title || '') : d.task ? (d.task.title || '') : [d.isRedo ? 'Redone' : '', correctionLabel(d.meta, true)].filter(Boolean).join(' \u00b7 ');
    if(extra){
      const what = document.createElement('span');
      what.style.cssText = 'font-weight:500;color:var(--muted);margin-left:6px;font-size:12.5px;';
      what.textContent = extra;
      when.appendChild(what);
    }
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
    const ago = document.createElement('div');
    ago.style.cssText = 'font-size:12px;color:var(--muted);flex-shrink:0;white-space:nowrap;';
    ago.textContent = reportAgo(d.ts) + (isOpen ? '  \u25b4' : '  \u25be');
    right.appendChild(ago);
    bar.appendChild(when);
    bar.appendChild(right);
    bar.addEventListener('click', async ()=>{
      // A second tap straight after opening is the same tap counted twice:
      // leave it open (Oct 3)
      if(reportOpenKey === d.dateStr && Date.now() - reportOpenedAt < 300) return;
      if(reportOpenKey === d.dateStr){
        reportOpenKey = null;
        reportOpenSeq++;
        const s0 = document.getElementById('reportReadingSelect');
        if(s0) s0.value = '';
        putReportBackHome();
        drawReportRows();
        return;
      }
      const seq = ++reportOpenSeq;
      reportOpenedAt = Date.now();
      const sel = document.getElementById('reportReadingSelect');
      if(sel) sel.value = d.dateStr;
      await renderDateReport(reportRowsCustomer, d.dateStr);
      // Closed, or another opened, while this one was still loading: it
      // mustn't turn up on its own, or over the other one
      if(seq !== reportOpenSeq || reportOpenKey !== d.dateStr){
        if(reportOpenKey && reportRowsCustomer) await renderDateReport(reportRowsCustomer, reportOpenKey);
        else putReportBackHome();
      }
    });
    box.appendChild(bar);
  });
  if(shownList.length > reportRowsShown){
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'btn btn-ghost';
    more.style.cssText = 'width:100%;margin-top:10px;';
    more.textContent = 'Show more (' + (shownList.length - reportRowsShown) + ' more)';
    more.addEventListener('click', ()=>{ reportRowsShown += REPORT_ROWS_PAGE; drawReportRows(); });
    box.appendChild(more);
  }
  // An open report sits under its row
  if(reportOpenKey){
    const bar = box.querySelector('[data-report-key="' + CSS.escape(reportOpenKey) + '"]');
    const out = document.getElementById('reportOutput');
    const acts = document.getElementById('reportActions');
    if(bar && out){ bar.after(out); if(acts) out.after(acts); }
  }
}

// Called as any report opens, from a row or from elsewhere (a finished stop)
function placeReportUnderRow(key){
  if(!reportRowsList.some(d => d.dateStr === key)) return;
  const at = reportRowsList.findIndex(d => d.dateStr === key);
  if(at >= reportRowsShown) reportRowsShown = Math.ceil((at + 1) / REPORT_ROWS_PAGE) * REPORT_ROWS_PAGE;
  reportOpenKey = key;
  const sel = document.getElementById('reportReadingSelect');
  if(sel && sel.value !== key) sel.value = key;
  drawReportRows();
}

function refreshReportSelectors(...args){
  return isAdminUser() ? adminVersion_refreshReportSelectors.apply(this, args) : techVersion_refreshReportSelectors.apply(this, args);
}

async function adminVersion_refreshReportSelectors(){
  const sel = document.getElementById('reportCustomerSelect');
  const previous = sel.value;
  populateCustomerSelect(sel, 'Add a customer first');
  sel.value = customers.some(c => c.id === previous) ? previous : '';
  syncReportCustomerSearchField();
  if(sel.value) await refreshDateSelector(sel.value);
}

async function techVersion_refreshReportSelectors(){
  populateCustomerSelect(document.getElementById('reportCustomerSelect'), 'Add a customer first');
  const custId = document.getElementById('reportCustomerSelect').value;
  if(custId) await refreshDateSelector(custId);
}

function setReportMode(mode){
  rememberPlace();
  reportMode = mode;
  const onReports = mode === 'reports';
  document.getElementById('reportModeReports').style.display = onReports ? 'block' : 'none';
  document.getElementById('reportModeServiced').style.display = onReports ? 'none' : 'block';

  const rBtn = document.getElementById('btnReportModeReports');
  const sBtn = document.getElementById('btnReportModeServiced');
  rBtn.className = onReports ? 'btn btn-primary' : 'btn btn-ghost';
  sBtn.className = onReports ? 'btn btn-ghost' : 'btn btn-primary';

  if(!onReports){
    servicedDayOffset = 0;             // always arrives on today
    renderServicedList();
  }
}

function hideReportCustomerSuggestions(){
  const box = document.getElementById('reportCustomerSuggestions');
  box.style.display = 'none';
  box.innerHTML = '';
}

function renderReportCustomerSuggestions(term){
  const box = document.getElementById('reportCustomerSuggestions');
  const t = (term || '').trim().toLowerCase();

  // Nothing typed means no list. Dropping every customer over the page the
  // moment the field is tapped hides what's underneath for no reason.
  if(!t){
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  const matches = customers
    .filter(c => c.active !== false)
    .filter(c => [c.name, c.address, c.phone, c.email]
      .filter(Boolean).join(' ').toLowerCase().includes(t))
    .slice()
    .sort((a,b)=> (a.name||'').localeCompare(b.name||''))
    .slice(0, 10);

  box.innerHTML = '';
  if(matches.length === 0){
    box.innerHTML = '<div style="padding:10px 12px;font-size:13px;color:var(--muted);">No customers match that search.</div>';
    box.style.display = 'block';
    return;
  }
  matches.forEach(c=>{
    const item = document.createElement('div');
    item.style.padding = '10px 12px';
    item.style.fontSize = '13.5px';
    item.style.cursor = 'pointer';
    item.style.borderBottom = '1px solid var(--line)';
    item.innerHTML = `<div style="font-weight:600;">${c.name}</div><div style="font-size:11.5px;color:var(--muted);">${c.address || 'No address on file'}</div>`;
    item.addEventListener('mouseenter', ()=>{ item.style.background = 'var(--teal-pale)'; });
    item.addEventListener('mouseleave', ()=>{ item.style.background = '#fff'; });
    item.addEventListener('mousedown', (e)=>{
      e.preventDefault();
      selectReportCustomer(c);
    });
    box.appendChild(item);
  });
  box.style.display = 'block';
}

function selectReportCustomer(c){
  const sel = document.getElementById('reportCustomerSelect');
  sel.value = c.id;
  document.getElementById('reportCustomerSearch').value = c.name;
  document.getElementById('btnClearReportCustomer').style.display = 'flex';
  hideReportCustomerSuggestions();
  refreshDateSelector(c.id);
}

function syncReportCustomerSearchField(){
  const sel = document.getElementById('reportCustomerSelect');
  const c = customers.find(x => x.id === sel.value);
  const input = document.getElementById('reportCustomerSearch');
  input.value = c ? c.name : '';
  document.getElementById('btnClearReportCustomer').style.display = input.value ? 'block' : 'none';
}

function formatDuration(ms){
  const totalSec = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  if(h > 0) return h + 'h ' + m + 'm';
  if(m > 0) return m + 'm ' + s + 's';
  return s + 's';
}

function startVisitTimer(){
  visitTimerStart = Date.now();
  visitTimerRunning = true;
}

function stopVisitTimer(){
  const elapsed = visitTimerStart ? Date.now() - visitTimerStart : null;
  visitTimerStart = null;
  visitTimerRunning = false;
  return elapsed;
}

function updateVoiceModeIndicator(){
  const enabled = appSettings.voiceModeEnabled;
  const dot = document.getElementById('voiceModeDot');
  const text = document.getElementById('voiceModeText');
  if(dot) dot.style.background = enabled ? 'var(--green)' : 'var(--rust)';
  if(text) text.textContent = enabled ? 'Voice entry on' : 'Voice entry off';
}

function applyVoiceModeSetting(){
  const enabled = appSettings.voiceModeEnabled;
  updateVoiceModeIndicator();
  if(!enabled){
    visitVoiceController.stopListening();
    releaseVisitWakeLock();
  }
}

function normalizeFountain(f, index){
  if(f && typeof f === 'object' && f.id){
    const name = (f.name && String(f.name).trim()) || ('Fountain ' + (index + 1));
    return { id: f.id, name };
  }
  if(typeof f === 'string' && f.trim()){
    return { id: f.trim(), name: f.trim() };
  }
  return null;
}

function getValidFountains(customer){
  return (customer.fountains || []).map((f, i) => normalizeFountain(f, i)).filter(Boolean);
}

// A visit is a filter clean if this customer has one scheduled for the day being viewed
function detectFilterCleanVisit(customerId){
  const selDate = dateForWeekday(selectedHomeDay);
  const iso = selDate
    ? new Date(selDate.getTime() - selDate.getTimezoneOffset() * 60000).toISOString().slice(0,10)
    : '';
  // A filter clean is a job on its own (Oct 3), never a service visit
  void iso;
  return false;
}

function computeNeededSections(customer){
  // Filter cleans are a single simple pass — no chemistry
  if(isFilterCleanVisit) return ['pool'];

  const sections = [];
  if(customer.hasPool !== false) sections.push('pool');
  if(customer.hasSpa) sections.push('spa');
  getValidFountains(customer).forEach(f => sections.push(f.id));

  // This customer may have their own order, set on the Custom tab. Anything
  // not listed keeps its usual place at the end, so a body of water added
  // later still shows up.
  const store = lsGet('customBodyOrder') || {};
  const saved = store[customer.id];
  if(Array.isArray(saved) && saved.length){
    const ordered = [];
    saved.forEach(k => { if(sections.indexOf(k) !== -1) ordered.push(k); });
    sections.forEach(s => { if(ordered.indexOf(s) === -1) ordered.push(s); });
    return ordered;
  }

  return sections;
}

function sectionLabel(customer, sectionId){
  if(isFilterCleanVisit && sectionId === 'pool') return 'Filter clean';
  if(sectionId === 'pool') return 'Pool';
  if(sectionId === 'spa') return 'Spa';
  const fountain = getValidFountains(customer).find(f => f.id === sectionId);
  return fountain ? fountain.name : 'Fountain';
}

// Equipment-specific service toggles on the pool's After photos step.
// The yellow reminder lines under a customer's details on Today's list (Dec 26):
// salt cell cleaning and filter backwashing, once their frequency has come round.
// Filled in after the readings load; stays hidden when nothing is due.
function cleaningReminderBox(c){
  const box = document.createElement('div');
  box.className = 'cleaning-reminders';
  box.style.cssText = 'display:none;margin-top:10px;';
  (async ()=>{
    let history = [];
    try{ history = (await loadReadings(c.id, 'pool')).filter(r => !(r && r.superseded)); }catch(e){ history = []; }
    const eq = Array.isArray(c.equipment) ? c.equipment : [];
    ['Chlorination', 'Filter'].forEach(base=>{
      const item = eq.find(i => baseEquipmentType(i.type) === base);
      const kind = cleaningKindOf(item);
      if(!kind) return;
      const due = cleaningDueInfo(item, kind, history);
      if(!due || !due.due) return;
      const line = document.createElement('div');
      line.style.cssText = 'background:#FFF3CD;color:#6B4A00;border-radius:8px;padding:8px 10px;font-size:13px;margin-bottom:6px;';
      line.textContent = cleaningDueSentence(kind, due);
      box.appendChild(line);
      box.style.display = 'block';
    });
  })();
  return box;
}

// Backwash only shows for sand filters; salt cell cleaning only for salt cells.
async function renderPoolServiceChecks(customer){
  const box = document.getElementById('poolServiceChecks');
  if(!box) return;
  box.innerHTML = '';
  poolSaltCellEl = null;

  const equipment = (customer && customer.equipment) || [];
  const filterItem = equipment.find(i => baseEquipmentType(i.type) === 'Filter');
  const chlorItem = equipment.find(i => baseEquipmentType(i.type) === 'Chlorination');

  const checks = [];
  const dueNotes = [];   // the buttons that are due (Dec 26)
  if(filterItem && (filterItem.filterTypeChoice === 'Sand' || filterItem.filterTypeChoice === 'DE')){
    checks.push({id:'chkBackwashed', label:'Filter backwashed', field:'filterBackwashed'});
  }
  if(chlorItem && chlorItem.chlorinationChoice === 'Salt Cell'){
    checks.push({id:'chkSaltCell', label:'Salt cell cleaned', field:'saltCellCleaned'});
  }

  if(checks.length === 0){
    box.style.display = 'none';
    try{ drawServiceTasks(); }catch(e){}
    return;
  }

  // Find when each was last done, from past pool readings
  let history = [];
  try { history = (await loadReadings(customer.id, 'pool')).filter(r => !(r && r.superseded)); } catch(e){ history = []; }

  function lastDoneText(field){
    const hit = history.find(r => r[field]);
    // Set at the office on the equipment: a backwash or a cell clean on a day
    const item = field === 'filterBackwashed' ? filterItem : (field === 'saltCellCleaned' ? chlorItem : null);
    const officeIso = item && (field === 'filterBackwashed' ? item.lastBackwashed : item.saltCellCleanedOn);
    const office = officeIso ? new Date(String(officeIso).slice(0, 10) + 'T12:00:00') : null;
    const fromVisit = hit ? new Date(hit.date) : null;
    if(!fromVisit && !office) return 'Not logged yet';
    const d = (office && (!fromVisit || office > fromVisit)) ? office : fromVisit;
    const days = Math.floor((Date.now() - d.getTime()) / 86400000);
    const when = d.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'});
    if(days <= 0) return 'Last done today';
    if(days === 1) return 'Last done yesterday';
    return 'Last done ' + when + ' · ' + days + ' days ago';
  }


  // Both sit on one line, each button above its own "last done" note, so two
  // of them cost about the height of one.
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;gap:10px;margin-bottom:4px;flex-wrap:wrap;';

  let saltCell = null; const tailCells = [];
  let refreshDueNote = ()=>{};
  checks.forEach(ch=>{
    const cell = document.createElement('div');
    // Longhand rather than the flex shorthand — equally valid, and it survives
    // every parser, so the layout can actually be verified in tests
    cell.style.cssText = 'flex-grow:1;flex-shrink:1;flex-basis:0;min-width:140px;'
      + 'display:flex;flex-direction:column;gap:3px;';

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.id = ch.id;
    const wasOn = !!customer && poolServicePressed.customerId === customer.id
      && poolServicePressed.on[ch.id] === true;
    btn.dataset.on = wasOn ? 'true' : 'false';
    btn.textContent = ch.label;
    const lastLine = document.createElement('span');
    lastLine.style.cssText = 'display:block;font-size:10.5px;font-weight:500;opacity:0.8;margin-top:2px;'
      + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    lastLine.textContent = lastDoneText(ch.field);
    btn.appendChild(lastLine);
    // A small Due tag on the button when its cleaning frequency has come round (Dec 26);
    // pressing the button restarts the timer, so the tag goes while it is pressed
    let dueTag = null;
    {
      const kind = ch.id === 'chkSaltCell' ? 'salt' : 'backwash';
      const item = kind === 'salt' ? chlorItem : filterItem;
      const dueInfo = cleaningDueInfo(item, kind, history);
      if(dueInfo && dueInfo.due){
        dueTag = document.createElement('span');
        dueTag.className = 'due-tag';
        dueTag.textContent = 'Due';
        dueTag.style.cssText = 'float:right;font-size:11px;font-weight:600;border-radius:999px;padding:1px 8px;background:#FFF3CD;color:#6B4A00;';
        btn.insertBefore(dueTag, btn.firstChild);
        dueNotes.push({tag: dueTag, btn: btn});
        if(wasOn) dueTag.style.display = 'none';
      }
    }
    const off = 'background:#fff;color:var(--teal-deep);border:1.5px solid var(--teal-mid);';
    const on  = 'background:var(--teal-deep);color:#fff;border:1.5px solid var(--teal-deep);';
    const base = 'width:100%;padding:8px 12px;border-radius:10px;font-size:13.5px;font-weight:600;line-height:1.25;'
      + "font-family:'Inter',sans-serif;cursor:pointer;"
      + 'transition:background-color .15s ease,color .15s ease;';
    btn.style.cssText = base + (wasOn ? on : off);
    // The cell's photo, when one is required (Oct 22): the button turns on
    // only once it's taken, and off again takes the photo away
    const needsShot = ch.id === 'chkSaltCell' && saltCellPhotoRequired();
    const shots = ()=> customPhotosTakenFor('pool');
    if(needsShot && wasOn && shots().saltcell) lastLine.textContent = '\ud83d\udcf7 Photo taken';
    btn.addEventListener('click', async ()=>{
      let nowOn = btn.dataset.on !== 'true';
      if(needsShot && nowOn){
        let data = null;
        try{ data = await captureFromCamera(900, 0.5); }
        catch(err){ showToast('Could not open the camera'); return; }
        if(!data){ showToast('A photo of the salt cell is needed'); return; }
        shots().saltcell = data;
        lastLine.textContent = '\ud83d\udcf7 Photo taken';
      } else if(ch.id === 'chkSaltCell' && nowOn){
        // Not required (Nov 10): a photo and a note are still offered, neither needed.
        // A note goes onto the visit's service notes.
        const extra = await askSkipProof('salt cell', false, {title: 'Salt cell cleaned',
          intro: 'Add a photo of the cell, and a note, if you like \u2014 neither is needed.',
          noteLabel: 'Note (optional)', saveText: 'Done'});
        if(!extra) return;                  // backed out: the button stays off
        if(extra.photo){ shots().saltcell = extra.photo; lastLine.textContent = '\ud83d\udcf7 Photo taken'; }
        if(extra.note){
          const nb = document.getElementById('inNotes');
          if(nb) nb.value = (nb.value ? nb.value.replace(/\s+$/, '') + '\n' : '') + 'Salt cell cleaned: ' + extra.note;
        }
      } else if(ch.id === 'chkSaltCell' && !nowOn){
        delete shots().saltcell;
        lastLine.textContent = lastDoneText(ch.field);
      }
      btn.dataset.on = nowOn ? 'true' : 'false';
      btn.style.cssText = base + (nowOn ? on : off);
      if(dueTag){ dueTag.style.display = nowOn ? 'none' : ''; try{ refreshDueNote(); }catch(e){} }
      if(poolServicePressed.customerId !== customer.id){
        poolServicePressed = {customerId: customer.id, on: {}};
      }
      poolServicePressed.on[ch.id] = nowOn;
    });
    cell.appendChild(btn);

    // Salt cell cleaned goes last on the after-photo page, under the service buttons (Dec 16)
    // Filter backwashed joins it at the bottom, above the salt cell (Dec 17)
    if(ch.id === 'chkSaltCell') saltCell = cell; else if(ch.id === 'chkBackwashed') tailCells.push(cell); else row.appendChild(cell);
  });

  if(row.children.length){ box.appendChild(row); box.style.display = 'block'; }
  else box.style.display = 'none';
  if(saltCell) tailCells.push(saltCell);
  if(tailCells.length){
    const tail = document.createElement('div');
    tail.style.cssText = 'display:flex;flex-direction:column;gap:8px;width:100%;margin-top:8px;';
    tailCells.forEach(c=>{ c.style.cssText = 'display:flex;flex-direction:column;gap:3px;width:100%;'; tail.appendChild(c); });
    // One reminder line under the buttons while any is due and not yet pressed (Dec 26)
    if(dueNotes.length){
      const note = document.createElement('div');
      note.className = 'due-note';
      note.style.cssText = 'background:#FFF3CD;color:#6B4A00;border-radius:8px;padding:8px 10px;font-size:13px;';
      note.textContent = 'Cleaning is due for this customer. Pressing a button above restarts its timer.';
      tail.appendChild(note);
      refreshDueNote = ()=>{ note.style.display = dueNotes.some(d => d.tag.style.display !== 'none') ? '' : 'none'; };
    }
    poolSaltCellEl = tail;
  }
  try{ drawServiceTasks(); }catch(e){ weirProblem('renderPoolServiceChecks', e); }
}

// Slides the selected body of water to the left edge of the strip, so the one
// being worked on is the first thing read and whatever follows it is visible.
// With four or five bodies the selected tab could otherwise sit off screen.
function scrollSelectedSectionIntoView(){
  const container = document.getElementById('visitSectionButtons');
  if(!container) return;
  const btn = container.querySelector('[data-selected-tab="1"]');
  if(!btn) return;
  // Nothing to scroll — leave it alone rather than nudging a strip that fits
  if(container.scrollWidth <= container.clientWidth + 1) return;
  const left = Math.max(0, btn.offsetLeft - container.offsetLeft - 4);
  try{
    container.scrollTo({left: left, behavior: 'smooth'});
  }catch(e){
    container.scrollLeft = left;   // older browsers
  }
}

function renderVisitSectionButtons(...args){
  return isAdminUser() ? adminVersion_renderVisitSectionButtons.apply(this, args) : techVersion_renderVisitSectionButtons.apply(this, args);
}

function adminVersion_renderVisitSectionButtons(){
  const customer = customers.find(c => c.id === currentVisitCustomerId);
  if(!customer) return;
  const container = document.getElementById('visitSectionButtons');
  container.innerHTML = '';
  pendingVisit.neededSections.forEach(sectionId=>{
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost';
    btn.style.width = 'auto';
    btn.style.fontWeight = '700';
    const done = pendingVisit.doneSections[sectionId] !== undefined;
    btn.textContent = pendingVisit.doneSections[sectionId] === 'skipped'
      ? sectionLabel(customer, sectionId) + ' \u00b7 skipped'
      : (done ? '✓ ' : '') + sectionLabel(customer, sectionId);

    // Section colour coding: pool = ocean blue, spa = fire red, fountain = green
    const SECTION_COLOURS = {
      pool:     {text:'#0B6FA4', border:'#A9D4EA', bg:'#EAF4FA'},
      spa:      {text:'#C0341B', border:'#EFC0B4', bg:'#FCEEEA'},
      fountain: {text:'#2E7D4F', border:'#B9DFC4', bg:'#EAF6EE'}
    };
    const kind = sectionId === 'pool' ? 'pool' : (sectionId === 'spa' ? 'spa' : 'fountain');
    const colour = SECTION_COLOURS[kind];
    const isSelected = currentVisibleSection === kind
      && (kind !== 'fountain' || currentVisitFountainId === sectionId);

    if(isSelected){
      // Selected: solid fill in its own colour, white text
      btn.style.background = colour.text;
      btn.style.color = '#fff';
      btn.style.borderColor = colour.text;
      btn.style.boxShadow = 'var(--shadow-sm)';
      btn.dataset.selectedTab = '1';
    } else {
      btn.style.background = done ? colour.bg : 'transparent';
      btn.style.color = colour.text;
      btn.style.borderColor = colour.border;
      btn.style.boxShadow = 'none';
    }

    btn.addEventListener('click', ()=> showVisitSection(sectionId));

    // A narrow grip so the order can be changed here as well as on the
    // website. Both write the same per-customer setting, so it stays in step.
    if(pendingVisit.neededSections.length > 1){
      const chip = document.createElement('span');
      chip.dataset.reorderKey = sectionId;
      chip.style.cssText = 'display:inline-flex;align-items:stretch;flex-shrink:0;';

      const grip = document.createElement('span');
      grip.title = 'Drag to reorder';
      grip.textContent = '\u22EE';                 // vertical ellipsis, narrow
      grip.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;'
        + 'width:14px;font-size:14px;line-height:1;color:' + colour.border + ';'
        + 'cursor:grab;user-select:none;';
      // Held for half a second before it moves, so a swipe along the tabs
      // doesn't grab one (Oct 3)
      attachTouchReorder(grip, chip, container, '[data-reorder-key]', (keys)=>{
        const store = lsGet('customBodyOrder') || {};
        store[customer.id] = keys;
        lsSet('customBodyOrder', store);
        pendingVisit.neededSections = computeNeededSections(customer);
        renderVisitSectionButtons();
        // Which body of water is last may have changed: the videos box follows
        // (Oct 3: this called the old "Send a clip" card, which then showed on
        // every page of the report)
        try{ syncVideoBlock(); }catch(e){ weirProblem('adminVersion_renderVisitSectionButtons', e); }
        showToast('Order saved for ' + customer.name);
      }, {holdMs: 500});

      chip.appendChild(grip);
      chip.appendChild(btn);
      container.appendChild(chip);
    } else {
      container.appendChild(btn);
    }
  });

  // Equipment tab, pushed to the far right of the row
  const equipBtn = document.createElement('button');
  equipBtn.className = 'btn btn-ghost';
  equipBtn.style.width = 'auto';
  equipBtn.style.fontWeight = '700';
  equipBtn.style.marginLeft = '6px';
  equipBtn.textContent = 'Equipment';
  if(currentVisibleSection === 'equipment'){
    equipBtn.style.background = 'var(--teal-deep)';
    equipBtn.style.color = '#fff';
    equipBtn.style.borderColor = 'var(--teal-deep)';
    equipBtn.style.boxShadow = 'var(--shadow-sm)';
  } else {
    equipBtn.style.background = 'transparent';
    equipBtn.style.color = 'var(--teal-deep)';
    equipBtn.style.borderColor = 'var(--line)';
  }
  equipBtn.addEventListener('click', ()=> showVisitSection('equipment'));
  container.appendChild(equipBtn);

  if(pendingVisit.neededSections.length === 0){
    container.innerHTML = '<p style="font-size:12.5px;color:var(--muted);">This customer has no pool, spa, or fountains on file yet — add those from the Customer tab.</p>';
  }

  // After a moment, so the strip has been laid out and its widths are real
  setTimeout(scrollSelectedSectionIntoView, 0);
}

function techVersion_renderVisitSectionButtons(){
  const customer = customers.find(c => c.id === currentVisitCustomerId);
  if(!customer) return;
  const container = document.getElementById('visitSectionButtons');
  container.innerHTML = '';
  pendingVisit.neededSections.forEach(sectionId=>{
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost';
    btn.style.width = 'auto';
    btn.style.fontWeight = '700';
    const done = pendingVisit.doneSections[sectionId] !== undefined;
    btn.textContent = pendingVisit.doneSections[sectionId] === 'skipped'
      ? sectionLabel(customer, sectionId) + ' \u00b7 skipped'
      : (done ? '✓ ' : '') + sectionLabel(customer, sectionId);

    // Section colour coding: pool = ocean blue, spa = fire red, fountain = green
    const SECTION_COLOURS = {
      pool:     {text:'#0B6FA4', border:'#A9D4EA', bg:'#EAF4FA'},
      spa:      {text:'#C0341B', border:'#EFC0B4', bg:'#FCEEEA'},
      fountain: {text:'#2E7D4F', border:'#B9DFC4', bg:'#EAF6EE'}
    };
    const kind = sectionId === 'pool' ? 'pool' : (sectionId === 'spa' ? 'spa' : 'fountain');
    const colour = SECTION_COLOURS[kind];
    const isSelected = currentVisibleSection === kind
      && (kind !== 'fountain' || currentVisitFountainId === sectionId);

    if(isSelected){
      // Selected: solid fill in its own colour, white text
      btn.style.background = colour.text;
      btn.style.color = '#fff';
      btn.style.borderColor = colour.text;
      btn.style.boxShadow = 'var(--shadow-sm)';
      btn.dataset.selectedTab = '1';
    } else {
      btn.style.background = done ? colour.bg : 'transparent';
      btn.style.color = colour.text;
      btn.style.borderColor = colour.border;
      btn.style.boxShadow = 'none';
    }

    btn.addEventListener('click', ()=> showVisitSection(sectionId));

    // A narrow grip so the order can be changed here as well as on the
    // website. Both write the same per-customer setting, so it stays in step.
    if(pendingVisit.neededSections.length > 1){
      const chip = document.createElement('span');
      chip.dataset.reorderKey = sectionId;
      chip.style.cssText = 'display:inline-flex;align-items:stretch;flex-shrink:0;';

      const grip = document.createElement('span');
      grip.title = 'Drag to reorder';
      grip.textContent = '\u22EE';                 // vertical ellipsis, narrow
      grip.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;'
        + 'width:14px;font-size:14px;line-height:1;color:' + colour.border + ';'
        + 'cursor:grab;user-select:none;';
      // Held for half a second before it moves, so a swipe along the tabs
      // doesn't grab one (Oct 3)
      attachTouchReorder(grip, chip, container, '[data-reorder-key]', (keys)=>{
        const store = lsGet('customBodyOrder') || {};
        store[customer.id] = keys;
        lsSet('customBodyOrder', store);
        pendingVisit.neededSections = computeNeededSections(customer);
        renderVisitSectionButtons();
        // Which body of water is last may have changed: the videos box follows
        // (Oct 3: this called the old "Send a clip" card, which then showed on
        // every page of the report)
        try{ syncVideoBlock(); }catch(e){ weirProblem('techVersion_renderVisitSectionButtons', e); }
        showToast('Order saved for ' + customer.name);
      }, {holdMs: 500});

      chip.appendChild(grip);
      chip.appendChild(btn);
      container.appendChild(chip);
    } else {
      container.appendChild(btn);
    }
  });

  // Equipment tab appears only for technicians granted photo access
  if(currentUser && currentUser.canPhotoEquipment){
    const equipBtn = document.createElement('button');
    equipBtn.className = 'btn btn-ghost';
    equipBtn.style.width = 'auto';
    equipBtn.style.fontWeight = '700';
    equipBtn.style.marginLeft = '6px';
    equipBtn.textContent = 'Equipment';
    if(currentVisibleSection === 'equipment'){
      equipBtn.style.background = 'var(--teal-deep)';
      equipBtn.style.color = '#fff';
      equipBtn.style.borderColor = 'var(--teal-deep)';
      equipBtn.style.boxShadow = 'var(--shadow-sm)';
    } else {
      equipBtn.style.background = 'transparent';
      equipBtn.style.color = 'var(--teal-deep)';
      equipBtn.style.borderColor = 'var(--line)';
    }
    equipBtn.addEventListener('click', ()=> showVisitSection('equipment'));
    container.appendChild(equipBtn);
  }
  if(pendingVisit.neededSections.length === 0){
    container.innerHTML = '<p style="font-size:12.5px;color:var(--muted);">This customer has no pool, spa, or fountains on file yet — add those from the Customer tab.</p>';
  }

  // After a moment, so the strip has been laid out and its widths are real
  setTimeout(scrollSelectedSectionIntoView, 0);
}

function hideAllVisitSections(){
  ['visitEquipmentSection','visitHistorySection',
   'visitPoolBeforePhotoSection','visitPoolSection','visitPoolProductsSection','visitPoolPhotoSection','visitPoolSaveSection',
   'visitSpaBeforePhotoSection','visitSpaSection','visitSpaProductsSection','visitSpaPhotoSection','visitSpaSaveSection',
   'visitFountainBeforePhotoSection','visitFountainSection','visitFountainProductsSection','visitFountainPhotoSection','visitFountainSaveSection'
  ].forEach(id => { const el = document.getElementById(id); if(el) el.style.display = 'none'; });
  const skipped = document.getElementById('visitSkippedSection');
  if(skipped) skipped.style.display = 'none';
  skippedScreenFor = null;
}

function visitFieldIdsFor(type){
  const ids = [];
  chemConfig[type].chemicals.forEach(item => ids.push(fieldId(type, 'chem', item.key)));
  chemConfig[type].dosages.forEach(item => ids.push(fieldId(type, 'dose', item.key)));
  ids.push(type === 'pool' ? 'inNotes' : type === 'spa' ? 'inSpaNotes' : 'inFountainNotes');
  return ids;
}

function hasUnsavedSectionData(){
  if(!currentVisibleSection) return false;
  let fieldIds, photoController;
  if(currentVisibleSection === 'pool'){
    fieldIds = visitFieldIdsFor('pool');
    photoController = poolPhotoController;
  } else if(currentVisibleSection === 'spa'){
    fieldIds = visitFieldIdsFor('spa');
    photoController = spaPhotoController;
  } else {
    fieldIds = visitFieldIdsFor('fountain');
    photoController = fountainPhotoController;
  }
  const hasFieldValue = fieldIds.some(id=>{
    const el = document.getElementById(id);
    return el && el.value !== '' && el.value !== undefined;
  });
  if(hasFieldValue) return true;
  if(photoController && photoController.getData()) return true;

  // A before photo or a gate photo counts as work too — losing either without
  // warning would be as bad as losing a reading
  const before = typeof beforeControllerFor === 'function'
    ? beforeControllerFor(currentVisibleSection) : null;
  if(before && before.getData()) return true;
  if(typeof gatePhotoController !== 'undefined' && gatePhotoController.getData()) return true;

  // And a section already saved during this visit
  if(pendingVisit && pendingVisit.doneSections
     && Object.keys(pendingVisit.doneSections).length) return true;

  return false;
}

// Returns a message if this section requires a photo that hasn't been taken.
// The global before/after switches remove the step entirely, so they win.
// Blink a red border on whatever is still needed, scroll to the first, and keep it red until
// the person touches it or fixes it (Nov 16)
function flashRequired(targets){
  const list = (Array.isArray(targets) ? targets : [targets]).filter(el => el && el.classList);
  if(!list.length) return;
  list.forEach(el=>{
    el.classList.remove('req-blink', 'req-on');
    void el.offsetWidth;
    el.classList.add('req-blink');
    const settle = setTimeout(()=> el.classList.add('req-on'), 3100);
    const clear = ()=>{
      clearTimeout(settle);
      el.classList.remove('req-blink', 'req-on');
      ['input', 'change', 'click'].forEach(ev => el.removeEventListener(ev, clear, true));
    };
    ['input', 'change', 'click'].forEach(ev => el.addEventListener(ev, clear, true));
  });
  try{ list[0].scrollIntoView({behavior: 'smooth', block: 'center'}); }catch(e){}
}

// The Take photo buttons on screen right now (the step being filled in)
function visibleTakePhotoButtons(root){
  return Array.from((root || document).querySelectorAll('button')).filter(b =>
    b.offsetParent && /take.*photo|record.*video/i.test(b.textContent) && !b.closest('.confirm-overlay'));
}

function missingRequiredPhoto(){
  if(!currentVisibleSection) return '';
  if(typeof isFilterCleanVisit !== 'undefined' && isFilterCleanVisit) return '';

  const type = currentVisibleSection;
  const cap = type.charAt(0).toUpperCase() + type.slice(1);
  const cid = currentVisitCustomerId;
  const lists = cid ? listsForBody(cid, type === 'fountain' ? currentVisitFountainId : type, type)
                    : chemConfig[type];
  if(!lists) return '';

  const steps = visitStepCardsFor(type);
  const stepId = s => Array.isArray(s) ? s[0] : s;
  const idx = currentVisitStep - 1;
  const here = steps[idx] ? stepId(steps[idx]) : '';

  // Required either everywhere (Settings) or just for this section
  // Track WHY a photo is required, so a technician blocked by a setting they
  // thought was off can see where it comes from.
  // This body of water's own setting wins outright, either way
  let beforeWhy = '', afterWhy = '';
  if(!showsBeforePhotoStep(type)) beforeWhy = '';
  if(!showsAfterPhotoStep(type)) afterWhy = '';
  if(typeof lists.requireBeforePhoto === 'boolean'){
    beforeWhy = lists.requireBeforePhoto ? 'this list\u2019s own setting' : '';
  }

  if(typeof lists.requireAfterPhoto === 'boolean'){
    afterWhy = lists.requireAfterPhoto ? 'this list\u2019s own setting' : '';
  }

  // Asked of this technician by name on the website. It is the stricter rule,
  // so it wins, and the message says where it came from.
  if(showsBeforePhotoStep(type) && techWantsPhoto('before', type)) beforeWhy = 'asked of you by the office';
  if(showsAfterPhotoStep(type) && techWantsPhoto('after', type)) afterWhy = 'asked of you by the office';

  const beforeNeeded = !!beforeWhy;
  const afterNeeded = !!afterWhy;

  if(here === 'visit' + cap + 'BeforePhotoSection' && beforeNeeded){
    const ctrl = beforeControllerFor(type);
    if(ctrl && !ctrl.getData()) return 'A before photo is required here (' + beforeWhy + ')';
  }

  if(here === 'visit' + cap + 'BeforePhotoSection'){
    const owing = missingCustomPhoto(type, 'before');
    if(owing) return owing + ' photo is required here';
  }

  if(here.indexOf(cap + 'PhotoSection') !== -1
     && here.indexOf('Before') === -1
     && afterNeeded){
    const ctrl = type === 'pool' ? poolPhotoController
      : (type === 'spa' ? spaPhotoController : fountainPhotoController);
    if(ctrl && !ctrl.getData()) return 'An after photo is required here (' + afterWhy + ')';
  }

  if(here.indexOf(cap + 'PhotoSection') !== -1 && here.indexOf('Before') === -1){
    const owing = missingCustomPhoto(type, 'after');
    if(owing) return owing + ' photo is required here';
  }

  return '';
}

function missingReadingFields(){
  if(!currentVisibleSection) return [];
  if(typeof isFilterCleanVisit !== 'undefined' && isFilterCleanVisit) return [];

  const type = currentVisibleSection;
  const cap = type.charAt(0).toUpperCase() + type.slice(1);
  const steps = visitStepCardsFor(type);
  const stepId = s => Array.isArray(s) ? s[0] : s;

  const readingsIndex = steps.findIndex(s => stepId(s) === 'visit' + cap + 'Section');
  const productsIndex = steps.findIndex(s => stepId(s) === 'visit' + cap + 'ProductsSection');

  const onReadings = readingsIndex !== -1 && currentVisitStep === readingsIndex + 1;
  const onProducts = productsIndex !== -1 && currentVisitStep === productsIndex + 1;
  if(!onReadings && !onProducts) return [];

  const cid = currentVisitCustomerId;
  const lists = cid ? listsForBody(cid, type === 'fountain' ? currentVisitFountainId : type, type)
                    : chemConfig[type];

  const items = onReadings ? (lists.chemicals || []) : (lists.dosages || []);
  const kind = onReadings ? 'chem' : 'dose';

  const out = [];
  items.forEach(item=>{
    // Required is set per reading now — the blanket "require everything"
    // setting is gone, so a reading is compulsory only where it says so.
    const needed = item.required === true;
    if(!needed) return;
    const el = document.getElementById(fieldId(type, kind, item.key));
    if(el && String(el.value).trim() === ''){
      out.push({label: item.label || item.key, el});
    }
  });
  return out;
}

function flagMissingReadings(missing){
  flashRequired(missing.map(m => m.el));
}

// Does this body of water show an after-photo step? Normally the app-wide
// setting decides, but a section that explicitly requires one must have
// somewhere to take it — otherwise the requirement could never be met.
// Only the "After photos" setting decides whether the step and its Take photo
// button appear. The require settings never affect this — they only decide
// whether a photo must be taken before submitting.
function showsAfterPhotoStep(type){
  if(photoStepShows('after', type)) return true;
  const lists = photoListsFor(type);
  if(lists && lists.requireAfterPhoto === true) return true;
  return customPhotosShownOf(type, 'after').length > 0;
}

// The photo steps always exist. Who has to take which is set on the website,
// on the Photo requirements tab, and nowhere else.
// The setup that applies to a body of water during this visit: the customer's
// own if they have one, otherwise the company's.
function photoListsFor(type){
  type = photoBodyType(type);
  const key = (type === 'fountain' && currentVisitFountainId) ? currentVisitFountainId : type;
  try{
    return currentVisitCustomerId
      ? listsForBody(currentVisitCustomerId, key, type)
      : chemConfig[type];
  }catch(e){ return chemConfig[type]; }
}

// A photo step appears only when somebody has to take one here: this
// technician for this body of water, or the customer's own setup asking for
// it. A step nobody is asked for is a page to tap past, and a technician who
// taps past half the screens stops reading any of them.
function showsBeforePhotoStep(type){
  if(photoStepShows('before', type)) return true;
  // This customer's own setup, falling back to the company's
  const lists = photoListsFor(type);
  if(lists && lists.requireBeforePhoto === true) return true;
  // One of the company's own photos that belongs before the readings
  return customPhotosShownOf(type, 'before').length > 0;
}

function visitStepCardsFor(type){
  const cap = type.charAt(0).toUpperCase() + type.slice(1);
  const steps = [];

  // Filter clean: before photo, then after photo with notes. No readings or dosages.
  if(isFilterCleanVisit){
    steps.push('visit' + cap + 'BeforePhotoSection');
    steps.push(['visit' + cap + 'PhotoSection', 'visit' + cap + 'SaveSection']);
    return steps;
  }

  if(showsBeforePhotoStep(type)){
    steps.push('visit' + cap + 'BeforePhotoSection');
  }
  steps.push('visit' + cap + 'Section');
  steps.push('visit' + cap + 'ProductsSection');
  // The save card always rides along with the final step, whether or not
  // the After photos card is part of it.
  steps.push(showsAfterPhotoStep(type)
    ? ['visit' + cap + 'PhotoSection', 'visit' + cap + 'SaveSection']
    : ['visit' + cap + 'SaveSection']);
  return steps;
}

// keepScroll: the settings toggles rebuild the visit steps, and jumping to the
// top every time you flip a switch makes Settings almost unusable. Moving
// between steps still scrolls, because there the top is where you want to be.
function applyVisitStep(opts){
  if(!currentVisibleSection) return;
  const steps = visitStepCardsFor(currentVisibleSection);
  if(!steps) return;
  document.querySelectorAll('[data-final-step-label]').forEach(btn=>{
    btn.textContent = 'After Photos \u2192';
  });
  steps.forEach((entry, i)=>{
    const ids = Array.isArray(entry) ? entry : [entry];
    const visible = (i + 1) === currentVisitStep;
    ids.forEach(id=>{
      const el = document.getElementById(id);
      if(el) el.style.display = visible ? 'block' : 'none';
    });
  });
  syncGatePhotoBlock();
  refreshSaveButtons();
  syncStepChrome();
  armBackButton();
  if(!(opts && opts.keepScroll)) window.scrollTo({top: 0, behavior: 'smooth'});
}

// Is this the last body of water still to do on this visit? The final button
// should say what it actually does — carrying on to the spa is not submitting
// a service report, and calling it that made technicians think each body was
// being sent separately.
// Which section id the technician is actually on. Fountains are identified by
// their own id, not the generic 'fountain' — comparing against the generic
// name left a fountain looking like it still had itself to do.
function currentSectionId(){
  if(currentVisibleSection === 'fountain') return currentVisitFountainId;
  return currentVisibleSection;
}

// Body of water names read as proper nouns in a button — "Continue to Spa",
// not "Continue to spa". A fountain's own name is left as the company typed it
// beyond the first letter.
function capitaliseFirst(s){
  const t = String(s || '');
  return t ? t.charAt(0).toUpperCase() + t.slice(1) : t;
}

function isLastBodyOfWater(){
  if(!pendingVisit) return true;
  const here = currentSectionId();
  const needed = pendingVisit.neededSections || [];
  const done = pendingVisit.doneSections || {};
  const outstanding = needed.filter(id => done[id] === undefined && id !== here);
  return outstanding.length === 0;
}

// What the name of the next body of water is, so the button can say it
function nextBodyLabel(){
  if(!pendingVisit) return 'next';
  const needed = pendingVisit.neededSections || [];
  const done = pendingVisit.doneSections || {};
  const here = currentSectionId();
  const next = needed.find(id => done[id] === undefined && id !== here);
  if(!next) return 'next';
  if(next === 'pool') return 'pool';
  if(next === 'spa') return 'spa';
  const customer = customers.find(c => c.id === currentVisitCustomerId);
  const f = ((customer || {}).fountains || []).find(x =>
    (typeof x === 'string' ? x : x.id) === next);
  return (f && f.name) ? f.name : 'next';
}

// The wording for the button that finishes a body of water
function finishBodyLabel(){
  return isLastBodyOfWater()
    ? (correctionJob ? 'Submit corrected report' : 'Submit service report')
    : 'Continue to ' + capitaliseFirst(nextBodyLabel()) + ' \u2192';
}

function stepNextLabel(){
  if(!currentVisibleSection) return '';
  const steps = visitStepCardsFor(currentVisibleSection);
  const cap = currentVisibleSection.charAt(0).toUpperCase() + currentVisibleSection.slice(1);
  const nextEntry = steps[currentVisitStep];       // the step after this one
  if(!nextEntry){
    // Final step — the bar becomes the save action
    return finishBodyLabel();
  }
  const id = Array.isArray(nextEntry) ? nextEntry[0] : nextEntry;
  if(id.indexOf('BeforePhotoSection') !== -1) return 'Before Photos \u2192';
  if(id === 'visit' + cap + 'Section') return 'Chemical Readings \u2192';
  if(id.indexOf('ProductsSection') !== -1) return 'Chemicals Added \u2192';
  if(id.indexOf('PhotoSection') !== -1) return 'After Photos \u2192';
  return 'Next \u2192';
}

// Keeps the bottom bar and the in-heading back button in step
function syncStepChrome(){
  // Keep the section save buttons saying the same thing as the step bar
  ['btnSaveReading','btnSaveSpaReading','btnSaveFountainReading'].forEach(id=>{
    const b = document.getElementById(id);
    if(b) b.textContent = finishBodyLabel();
  });
  const bar = document.getElementById('stepBar');
  const nextBtn = document.getElementById('stepBarNext');
  if(!bar || !nextBtn) return;

  // Mic shows whenever a reading or dosage could be spoken
  const mic = document.getElementById('btnPushToTalk');
  if(mic){
    const canSpeak = !!currentVisibleSection
      && currentVisibleSection !== 'equipment'
      && appSettings.pushToTalkEnabled !== false;
    mic.style.display = canSpeak ? 'flex' : 'none';
    // Show it dimmed rather than hiding it, so an unsupported browser can say so
    if(canSpeak && !pttSupported()){
      mic.style.opacity = '0.4';
      mic.title = 'This browser does not support voice entry';
    } else {
      mic.style.opacity = '';
      mic.title = 'Hold and speak the readings';
    }
    // Sit on whichever side of the step button was chosen
    const row = mic.parentElement;
    const nextBtn = document.getElementById('stepBarNext');
    if(row && nextBtn){
      const onLeft = appSettings.micSide === 'left';
      if(onLeft && row.firstElementChild !== mic) row.insertBefore(mic, nextBtn);
      if(!onLeft && row.lastElementChild !== mic) row.appendChild(mic);
    }
  }

  const label = stepNextLabel();
  // Not on Equipment (Oct 28): the Pool tab at the top goes back to the readings
  if(currentVisibleSection && currentVisibleSection !== 'equipment' && label){
    nextBtn.textContent = label;
    bar.style.display = 'block';
    document.body.classList.add('has-step-bar');

    // On the save step, follow whether the after photo requirement is met
    const total = visitStepCardsFor(currentVisibleSection).length;
    if(currentVisitStep >= total){
      const saveId = currentVisibleSection === 'pool' ? 'btnSaveReading'
        : (currentVisibleSection === 'spa' ? 'btnSaveSpaReading' : 'btnSaveFountainReading');
      const src = document.getElementById(saveId);
      const ready = src ? !src.disabled : true;
      // Still pressable when something's missing: pressing it blinks what's needed (Nov 16)
      nextBtn.disabled = false;
      nextBtn.style.opacity = ready ? '' : '0.4';
      nextBtn.title = ready ? '' : 'Take an after photo first';
    } else {
      nextBtn.disabled = false;
      nextBtn.style.opacity = '';
      nextBtn.title = '';
    }
  } else {
    bar.style.display = 'none';
    document.body.classList.remove('has-step-bar');
  }

  // Park the back button beside the heading of whichever card is showing
  document.querySelectorAll('.step-back').forEach(b => b.remove());
  const steps = currentVisibleSection ? visitStepCardsFor(currentVisibleSection) : [];
  const entry = steps[currentVisitStep - 1];
  if(!entry) return;
  const cardId = Array.isArray(entry) ? entry[0] : entry;
  const card = document.getElementById(cardId);
  if(!card) return;
  // Reaching the last page of the visit: where the phone is as it finishes.
  // Taken now so pressing Submit never waits on the GPS.
  if(pendingVisit && pendingVisit.customerId === currentVisitCustomerId && currentVisitStep === steps.length
     && visitLocation.customerId === currentVisitCustomerId){
    const here = pendingVisit.neededSections.indexOf(currentVisibleSection) !== -1 ? currentVisibleSection : currentVisitFountainId;
    const left = pendingVisit.neededSections.filter(id => pendingVisit.doneSections[id] === undefined);
    if(left.length === 1 && left[0] === here
       && (!visitLocation.end || Date.now() - new Date(visitLocation.end.at).getTime() > 120000)) grabVisitLocation('end');
  }
  const h = card.querySelector('h2');

  const back = document.createElement('button');
  back.type = 'button';
  back.className = 'step-back';
  // The body of water before this one, in the visit's order (none on the first)
  const hereKey = currentVisibleSection === 'fountain' ? currentVisitFountainId : currentVisibleSection;
  const visitOrder = (pendingVisit && pendingVisit.customerId === currentVisitCustomerId
    && Array.isArray(pendingVisit.neededSections)) ? pendingVisit.neededSections : [];
  const hereAt = visitOrder.indexOf(hereKey);
  const prevKey = hereAt > 0 ? visitOrder[hereAt - 1] : null;
  let prevName = '';
  if(prevKey){
    const cust = customers.find(c => c.id === currentVisitCustomerId);
    const lbl = cust ? sectionLabel(cust, prevKey) : '';
    prevName = (lbl === 'Pool' || lbl === 'Spa') ? lbl.toLowerCase() : (lbl || 'the last one');
  }
  // Anywhere in a correction, Back is Cancel correction (Nov 16)
  const cancelsCorrection = !!(correctionJob && correctionJob.customerId === currentVisitCustomerId);
  back.textContent = cancelsCorrection ? 'Cancel correction'
    : currentVisitStep !== 1 ? '\u2190 Back'
    : (prevKey ? '\u2190 Return to ' + prevName : '\u2190 Return to route');
  if(cancelsCorrection){
    back.style.cssText = 'background:#FFF8E8;border:1px solid #E8CF9A;color:#7A5A12;';
  }
  back.addEventListener('click', async ()=>{
    if(cancelsCorrection){ correctionAskCancel(); return; }
    if(currentVisitStep !== 1){
      goToVisitStep(currentVisitStep - 1);
      return;
    }
    // Not the first body of water: back to the one before it, where it was left
    if(prevKey){
      showVisitSection(prevKey);
      return;
    }
    // Leaving by this button is a deliberate exit, so the whole report goes,
    // on any body of water — including a body already skipped or saved during
    // this visit. It asks first if anything at all was entered or skipped.
    const view = document.getElementById('view-visit');
    const typedSomething = !!view && Array.from(view.querySelectorAll('input, textarea')).some(el =>
      el.type !== 'file' && (el.type === 'checkbox' ? el.checked : String(el.value || '').trim() !== ''));
    const skippedOrDone = !!(pendingVisit && pendingVisit.customerId === currentVisitCustomerId
      && Object.keys(pendingVisit.doneSections || {}).length);
    if(visitHasAnything() || typedSomething || skippedOrDone){
      const ok = await confirmDialog(
        "This will remove all readings taken. Are you sure you'd like to cancel the report?",
        'Cancel report');
      if(!ok) return;
    }
    await discardVisitInProgress();
    visitDraft = {customerId: null, values: {}, section: null, step: 1}; forgetVisitInProgress();
  visitLeftOpenFor = null;
    switchView('home');
  });

  // A page with no heading (the notes page, when no after photo is asked for)
  // still gets its Back: on a line of its own at the top, where Back sits
  if(!h){
    let solo = card.querySelector(':scope > [data-step-head-solo]');
    if(!solo){
      solo = document.createElement('div');
      solo.dataset.stepHeadSolo = 'true';
      solo.style.cssText = 'display:flex;justify-content:flex-end;margin-bottom:14px;';
      card.insertBefore(solo, card.firstChild);
    }
    solo.appendChild(back);
    return;
  }

  // Sit the heading and the button on one line
  let head;
  if(h.parentElement && h.parentElement.dataset.stepHead === 'true'){
    head = h.parentElement;
    head.appendChild(back);
  } else {
    head = document.createElement('div');
    head.dataset.stepHead = 'true';
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;'
      + 'gap:12px;margin-bottom:18px;';
    h.parentNode.insertBefore(head, h);
    head.appendChild(h);
    head.appendChild(back);
  }

  // Skipping this body of water belongs on the same line, between the heading
  // and Back, rather than taking a whole row to itself
  const skipRow = card.querySelector('[id$="SkipRow"]');
  if(skipRow){
    const skipBtn = skipRow.querySelector('button') || head.querySelector('[id$="Skip"]');
    if(skipBtn && skipBtn.parentElement !== head){
      skipBtn.style.width = 'auto';
      skipBtn.style.flexShrink = '0';
      skipBtn.style.padding = '6px 12px';
      skipBtn.style.fontSize = '12.5px';
      head.insertBefore(skipBtn, back);
      skipRow.style.display = 'none';
    }
    // The heading takes the room; Skip sits right beside Return to route / Back
    // (mirrored with them in left-handed mode)
    head.style.display = 'grid';
    head.style.columnGap = '8px';
    head.style.gridTemplateColumns = 'minmax(0,1fr)' + ' auto'.repeat(Math.max(1, head.children.length - 1));
    h.style.minWidth = '0';
    h.style.justifySelf = 'start';
    if(skipBtn) skipBtn.style.justifySelf = 'end';
    back.style.justifySelf = 'end';
  }

  // Save report: on the last page of the visit only — the final page (after
  // photos, when asked for) of the last body of water still to do — between the
  // heading and Back.
  // Finishes the visit exactly as Submit does, without sending the report.
  const headEl = h.parentElement;
  if(headEl) headEl.querySelectorAll('.save-report-btn').forEach(b => b.remove());
  // The last page of a body of water is its after-photos page when photos are
  // asked for, otherwise its save page: whichever is the final step
  const SUBMIT_FOR = {pool: 'btnSaveReading', spa: 'btnSaveSpaReading', fountain: 'btnSaveFountainReading'};
  const kind = currentVisibleSection === 'pool' || currentVisibleSection === 'spa' ? currentVisibleSection : 'fountain';
  const submitId = currentVisitStep === steps.length ? SUBMIT_FOR[kind] : null;
  if(isAdminUser() && !correctionJob && submitId && headEl && pendingVisit && pendingVisit.customerId === currentVisitCustomerId){
    const here = pendingVisit.neededSections.indexOf(currentVisibleSection) !== -1
      ? currentVisibleSection : currentVisitFountainId;
    const left = pendingVisit.neededSections.filter(id => pendingVisit.doneSections[id] === undefined);
    if(left.length === 1 && left[0] === here){
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn btn-ghost save-report-btn';
      save.style.cssText = 'width:auto;flex-shrink:0;padding:6px 12px;font-size:12.5px;justify-self:center;';
      save.textContent = 'Save report';
      // Only once the photo requirements are met: the same checks as Submit
      // (after photo, closed gate photo) and any required extra photo here
      const submitBtn = document.getElementById(submitId);
      const owing = missingRequiredPhoto();
      const photosReady = !owing && !(submitBtn && submitBtn.disabled);
      if(!photosReady){
        save.disabled = true;
        save.style.opacity = '0.4';
        save.style.cursor = 'not-allowed';
        save.title = owing || (submitBtn && submitBtn.title) || 'Take the required photos first';
      }
      save.addEventListener('click', async ()=>{
        if(save.disabled) return;
        const ok = await confirmDialog('This will not send it to the customer. Are you sure you would like to save it?',
          'Save report');
        if(!ok) return;
        visitSaveOnly = true;
        const submit = document.getElementById(submitId);
        if(submit) submit.click();
        // If the page couldn't finish (a required photo missing, say), the next
        // normal Submit still sends as usual
        setTimeout(()=>{ visitSaveOnly = false; }, 4000);
      });
      headEl.insertBefore(save, back);
      // Right beside Back: the heading takes the room on the left and every
      // button after it (Skip if there is one, Save report, Back) sits to the right
      save.style.justifySelf = 'end';
      headEl.style.display = 'grid';
      headEl.style.columnGap = '8px';
      headEl.style.gridTemplateColumns = 'minmax(0,1fr)' + ' auto'.repeat(Math.max(1, headEl.children.length - 1));
      h.style.minWidth = '0';
      h.style.justifySelf = 'start';
      back.style.justifySelf = 'end';
    }
  }
}

function pttSupported(){
  return !!(window.SpeechRecognition || window.webkitSpeechRecognition);
}

// Every phrase that should match one configured item.
// Aliases attach on an EXACT key match only. Matching loosely against the
// label made "Chlorine tabs" claim the word "chlorine" and "Cyanuric acid"
// claim "muriatic acid", so the wrong field kept winning.
function spokenPhrasesFor(item){
  const out = [];
  if(item.label) out.push(item.label.toLowerCase().replace(/[^a-z0-9 ]/g, '').trim());

  const key = (item.key || '').toLowerCase();
  if(SPOKEN_ALIASES[key]) SPOKEN_ALIASES[key].forEach(p => out.push(p));

  // Longest first so "total alkalinity" beats "alkalinity"
  return Array.from(new Set(out.filter(Boolean))).sort((a,b)=> b.length - a.length);
}

function parseSpokenReadings(transcript){
  const said = (transcript || '').toLowerCase();
  const type = currentVisibleSection;
  if(!type || type === 'equipment') return [];

  const cid = currentVisitCustomerId;
  const lists = cid
    ? listsForBody(cid, type === 'fountain' ? currentVisitFountainId : type, type)
    : chemConfig[type];
  if(!lists) return [];

  const words = {zero:0, one:1, two:2, three:3, four:4, five:5, six:6, seven:7,
                 eight:8, nine:9, ten:10, eleven:11, twelve:12, thirteen:13,
                 fourteen:14, fifteen:15, sixteen:16, seventeen:17, eighteen:18,
                 nineteen:19, twenty:20, thirty:30, forty:40, fifty:50, sixty:60,
                 seventy:70, eighty:80, ninety:90, hundred:100, thousand:1000,
                 oh:0, o:0, a:1, none:0, zip:0};

  // Pulls a number out of the words right after a chemical name. Handles
  // "3", "7.5", "seven point five", "twenty eight hundred", "a half".
  function readNumber(text){
    const t = text.trim();
    if(!t) return null;

    // A decimal said without a leading zero: "point one", "point two five",
    // ".5" — nobody says "zero point one" out loud.
    const bare = t.match(/^[^0-9a-z]*(?:point|decimal)[^0-9a-z]*(.+)$/);
    if(bare){
      const digits = [];
      const words0to9 = {zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,
                         oh:0,o:0};
      const after = bare[1].split(/[^a-z0-9]+/).filter(Boolean);
      for(const w of after){
        if(/^\d+$/.test(w)){ digits.push(w); }
        else if(words0to9[w] !== undefined){ digits.push(words0to9[w]); }
        else break;
        if(digits.join('').length >= 2) break;
      }
      if(digits.length) return '0.' + digits.join('');
    }
    // ".5" with no whole part
    const dotFirst = t.match(/^[^0-9a-z]*\.(\d+)/);
    if(dotFirst) return '0.' + dotFirst[1];

    // Digits first, including decimals written as digits
    let m = t.match(/^[^0-9a-z]*(\d+(?:\.\d+)?)/);
    if(m){
      let val = m[1];
      // "7 point 5" written half in digits
      const pt = t.match(/^[^0-9a-z]*\d+[^0-9a-z]*(?:point|decimal)[^0-9a-z]*(\d+)/);
      if(pt) val = m[1] + '.' + pt[1];
      return val;
    }

    const parts = t.split(/[^a-z0-9.]+/).filter(Boolean);
    if(!parts.length) return null;

    // Fractions said on their own: "half", "a half", "a quarter"
    const lead = parts[0] === 'a' || parts[0] === 'an' ? 1 : 0;
    if(parts[lead] === 'half') return '0.5';
    if(parts[lead] === 'quarter') return '0.25';
    if(parts[lead] === 'third') return '0.33';

    // Whole part, allowing "twenty eight" and "eight hundred"
    let whole = null, i = 0;
    while(i < parts.length){
      const w = parts[i];
      if(words[w] === undefined) break;
      const n = words[w];
      if(whole === null) whole = n;
      else if(n === 100 || n === 1000) whole = whole * n;
      // "twenty eight" -> 28
      else if(whole % 10 === 0 && whole < 100 && n < 10) whole = whole + n;
      // "two fifty" -> 250, "three twenty" -> 320. Techs say hardness and
      // salt this way; the hundreds are implied.
      else if(whole < 10 && n >= 20 && n < 100 && n % 10 === 0) whole = whole * 100 + n;
      // "eleven hundred" style already handled above; "two thousand eight hundred"
      else break;
      i++;
      if(i > 4) break;
    }
    if(whole === null) return null;

    // Optional decimal: "point five", "and a half"
    if(parts[i] === 'point' || parts[i] === 'decimal'){
      const digits = [];
      let j = i + 1;
      while(j < parts.length && words[parts[j]] !== undefined && words[parts[j]] < 10){
        digits.push(words[parts[j]]); j++;
        if(digits.length >= 2) break;
      }
      if(digits.length) return whole + '.' + digits.join('');
    }
    if(parts[i] === 'and' && parts[i+1] === 'a' && parts[i+2] === 'half') return whole + '.5';
    if(parts[i] === 'half') return whole + '.5';

    return String(whole);
  }

  const targets = [];
  (lists.chemicals || []).forEach(i=>{
    if(i.label) targets.push({label:i.label, key:i.key, id:fieldId(type,'chem',i.key), phrases:spokenPhrasesFor(i)});
  });
  (lists.dosages || []).forEach(i=>{
    if(i.label) targets.push({label:i.label, key:i.key, id:fieldId(type,'dose',i.key), phrases:spokenPhrasesFor(i)});
  });

  // Every phrase from every field, longest first. Sorting across all fields
  // rather than within each one is what stops "acid" claiming the word inside
  // "cyanuric acid" before "cyanuric acid" itself gets a chance.
  const candidates = [];
  targets.forEach(t=>{
    t.phrases.forEach(p => candidates.push({phrase: p, target: t}));
  });
  candidates.sort((a,b)=> b.phrase.length - a.phrase.length);

  const applied = [];
  const used = [];
  const filled = {};

  function overlaps(start, end){
    return used.some(u => start < u.end && end > u.start);
  }

  candidates.forEach(({phrase: p, target: t})=>{
    if(filled[t.id]) return;         // that field already has a value
    {
      // Whole words only — otherwise "ph" matches inside "phosphate"
      const rx = new RegExp('(^|[^a-z0-9])' + p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z0-9]|$)', 'g');
      let m;
      while((m = rx.exec(said)) !== null){
        const start = m.index + m[1].length;
        const end = start + p.length;
        if(overlaps(start, end)){ rx.lastIndex = end; continue; }

        let value = readNumber(said.slice(end, end + 40));
        if(value === null){ rx.lastIndex = end; continue; }

        // pH is always one decimal place, so "seven four" means 7.4 —
        // nobody reads a pH of 7 and then says a stray 4.
        if(t.key === 'ph' && value.indexOf('.') === -1){
          const after = said.slice(end, end + 40);
          const two = after.match(/^[^0-9a-z]*(?:\d|zero|one|two|three|four|five|six|seven|eight|nine)\s+(\d|zero|one|two|three|four|five|six|seven|eight|nine)\b/);
          if(two){
            const digits = {zero:0,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9};
            const second = digits[two[1]] !== undefined ? digits[two[1]] : two[1];
            if(Number(value) <= 14) value = value + '.' + second;
          }
        }

        const el = document.getElementById(t.id);
        if(!el) return;
        el.value = value;
        el.dispatchEvent(new Event('input', {bubbles:true}));
        used.push({start, end});
        filled[t.id] = true;
        applied.push(t.label + ' ' + value);
        return;   // one value per field
      }
    }
  });

  return applied;
}

function setPttState(on){
  const btn = document.getElementById('btnPushToTalk');
  if(!btn) return;
  pttListening = on;
  btn.style.background = on ? '#0B6FA4' : '#E7F0F6';
  btn.style.borderColor = on ? '#0B6FA4' : '#A8CBE0';
  const svg = btn.querySelector('svg');
  if(svg) svg.setAttribute('stroke', on ? '#fff' : '#0B6FA4');
}

function stopNoteMic(){
  const m = noteMic;
  if(!m) return;
  noteMic = null;
  clearInterval(m.timer);
  m.btn.classList.remove('on');
  m.btn.setAttribute('aria-pressed', 'false');
  try{ m.rec.onend = null; m.rec.stop(); }catch(e){}
}

function noteMicTidy(words){
  let t = ' ' + String(words || '') + ' ';
  NOTE_MIC_MARKS.forEach(([re, mark]) => { t = t.replace(re, mark); });
  t = t.replace(/\bi('m|'ll|'ve|'d)?\b/g, (m0, end) => 'I' + (end || ''));
  t = t.replace(/ +\n/g, '\n').replace(/\n +/g, '\n').replace(/ {2,}/g, ' ');
  // A line that ends mid-sentence gets its full stop
  t = t.replace(/([A-Za-z0-9])\n/g, '$1.\n');
  // A capital after each . ? ! or new line inside the words
  t = t.replace(/([.?!]\s+|\n)([a-z])/g, (m0, gap, ch) => gap + ch.toUpperCase());
  return t.trim();
}

function noteMicAdd(ta, words, continues){
  words = noteMicTidy(words);
  if(!words) return;
  let before = ta.value;
  // The same sentence carrying on after a short pause: the full stop added
  // at the pause comes off again
  if(continues && ta.dataset.micDot === '1' && /\.$/.test(before)) before = before.slice(0, -1);
  // Something typed with no full stop, then speaking after it: that's a new
  // sentence, so the typed part gets its full stop
  if(!continues && before.trim() && !/[.?!,:;]\s*$/.test(before) && !/\n\s*$/.test(before)){
    before = before.replace(/\s+$/, '') + '.';
  }
  // A new sentence starts with a capital (a comma or colon before it: carry on)
  const startsSentence = !before.trim() || /[.?!]\s*$/.test(before) || /\n\s*$/.test(before);
  if(startsSentence) words = words.charAt(0).toUpperCase() + words.slice(1);
  // Ends with a mark; a full stop if none was said
  let dotted = false;
  if(!/[.?!,:]$/.test(words) && !/\n$/.test(words)){ words += '.'; dotted = true; }
  ta.value = before + (before && !/\s$/.test(before) && !/^[.,?!:]/.test(words) ? ' ' : '') + words;
  ta.dataset.micDot = dotted ? '1' : '';
  // So every note box saves it exactly as if it had been typed
  ta.dispatchEvent(new Event('input', {bubbles: true}));
  ta.dispatchEvent(new Event('change', {bubbles: true}));
}

function startNoteMic(ta, btn){
  if(!pttSupported()){ showToast('Voice entry needs Chrome on Android, or Safari on iPhone'); return; }
  if(typeof pttListening !== 'undefined' && pttListening){ showToast('Let go of the readings microphone first'); return; }
  stopNoteMic();
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new Rec();
  speechUseDevice(rec);
  rec.continuous = false;        // one phrase per listen; restarted between phrases
  rec.interimResults = true;     // any sound of speech counts as still talking
  rec.lang = 'en-US';
  const m = {ta, btn, rec, lastHeard: Date.now(), timer: null, said: ''};
  rec.onstart = ()=>{ m.said = ''; };     // a fresh phrase
  rec.onresult = (e)=>{
    m.lastHeard = Date.now();
    for(let i = e.resultIndex; i < e.results.length; i++){
      if(!e.results[i].isFinal) continue;
      const t = String(e.results[i][0].transcript || '').trim();
      if(!t) continue;
      const was = m.said;
      // The same words again, or the last phrase grown longer: only what's new
      if(was && t.toLowerCase() === was.toLowerCase()) continue;
      const add = was && t.toLowerCase().indexOf(was.toLowerCase()) === 0 ? t.slice(was.length).trim() : t;
      const continues = !!(was && t.toLowerCase().indexOf(was.toLowerCase()) === 0);
      m.said = t;
      if(add) noteMicAdd(ta, add, continues);
    }
  };
  rec.onspeechstart = ()=>{ m.lastHeard = Date.now(); };
  rec.onerror = (e)=>{
    const err = e && e.error;
    if(err === 'not-allowed' || err === 'service-not-allowed'){
      stopNoteMic();
      showToast('Allow the microphone for Weir to use voice notes');
    }
    // "no-speech" / "aborted": just quiet; onend decides whether to carry on
  };
  // The phone's own listening ends after a pause; carry on while speech was
  // heard recently, otherwise that's the end
  rec.onend = ()=>{
    if(noteMic !== m) return;
    if(Date.now() - m.lastHeard < NOTE_MIC_QUIET_MS){
      try{ rec.start(); return; }catch(err){
        setTimeout(()=>{ if(noteMic === m){ try{ rec.start(); }catch(e2){ stopNoteMic(); } } }, 150);
        return;
      }
    }
    stopNoteMic();
  };
  m.timer = setInterval(()=>{
    if(noteMic !== m) return;
    // Quiet for too long, or the note box has gone (page changed): stop
    if(Date.now() - m.lastHeard >= NOTE_MIC_QUIET_MS || !ta.isConnected) stopNoteMic();
  }, 1000);
  noteMic = m;
  btn.classList.add('on');
  btn.setAttribute('aria-pressed', 'true');
  try{ rec.start(); showToast('Listening \u2014 just talk'); }
  catch(e){ stopNoteMic(); }
}

function attachNoteMic(ta){
  if(!ta || ta.dataset.noteMic || !ta.isConnected) return;
  if(ta.readOnly || ta.disabled) return;
  if(ta.hasAttribute('data-no-mic')) return;      // no microphone on this box (customer profile notes, Oct 2)
  const cs = getComputedStyle(ta);
  if(cs.position === 'fixed' || cs.opacity === '0') return;      // a hidden helper box, not a note
  ta.dataset.noteMic = '1';
  const wrap = document.createElement('div');
  wrap.className = 'note-mic-wrap';
  // Keep the note's own spacing outside the wrapper
  wrap.style.marginBottom = cs.marginBottom;
  ta.style.marginBottom = '0';
  ta.parentNode.insertBefore(wrap, ta);
  wrap.appendChild(ta);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'note-mic';
  btn.title = 'Speak your note';
  btn.setAttribute('aria-label', 'Speak your note');
  btn.setAttribute('aria-pressed', 'false');
  btn.innerHTML = NOTE_MIC_SVG;
  // Don't take focus away from the note (keeps the phone's keyboard as it was)
  btn.addEventListener('mousedown', (e)=> e.preventDefault());
  btn.addEventListener('click', (e)=>{
    e.preventDefault(); e.stopPropagation();
    if(noteMic && noteMic.ta === ta){ stopNoteMic(); return; }
    startNoteMic(ta, btn);
  });
  wrap.appendChild(btn);
}

function attachNoteMics(root){
  (root || document).querySelectorAll('textarea').forEach(attachNoteMic);
}

// The website's work order dates, so a repeat lands on the same days from either
function appWorkOrderDates(startISO, repeat, customEvery, customUnit){
  if(!startISO) return [];
  const out = [startISO];
  if(repeat === 'none' || !repeat) return out;

  // Custom: every N days / weeks / months
  if(repeat === 'custom'){
    const n = Math.max(1, parseInt(customEvery, 10) || 1);
    const start = new Date(startISO + 'T12:00:00');
    const limit = new Date(start.getTime());
    limit.setFullYear(limit.getFullYear() + 1);
    if(customUnit === 'months'){
      let i = 1;
      while(true){
        const d = new Date(start.getTime());
        d.setMonth(d.getMonth() + n * i);
        if(d > limit) break;
        out.push(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10));
        i++;
      }
    } else {
      const days = customUnit === 'weeks' ? n * 7 : n;
      let d = new Date(start.getTime());
      while(true){
        d = new Date(d.getTime() + days * 86400000);
        if(d > limit) break;
        out.push(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10));
      }
    }
    return out;
  }

  const stepDays = {weekly:7, biweekly:14, triweekly:21, fourweekly:28};
  const stepMonths = {monthly:1, bimonthly:2, quarterly:3, biannual:6, yearly:12};
  const start = new Date(startISO + 'T12:00:00');
  const limit = new Date(start.getTime());
  limit.setFullYear(limit.getFullYear() + 1);

  if(stepDays[repeat]){
    let d = new Date(start.getTime());
    while(true){
      d = new Date(d.getTime() + stepDays[repeat] * 86400000);
      if(d > limit) break;
      out.push(d.toISOString().slice(0,10));
    }
  } else if(stepMonths[repeat]){
    let i = 1;
    while(true){
      const d = new Date(start.getTime());
      d.setMonth(d.getMonth() + stepMonths[repeat] * i);
      if(d > limit) break;
      out.push(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10));
      i++;
    }
  }
  return out;
}

function awcEndEdit(){
  awcEdit = null;
  try{ awcRenderEditDates(); }catch(e){}
  const a = document.getElementById('awcAddTask'); if(a) a.textContent = 'Add to route';
  const f = document.getElementById('awcFinalize'); if(f) f.textContent = 'Finalize';
}

function awcEsc(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

function awcCustomers(){
  return (customers || []).filter(c => c && !c.deleted && !c.oneTime && c.active !== false);
}

function awcCustName(id){
  const c = (customers || []).find(x => x && String(x.id) === String(id));
  return c ? (c.name || 'Customer') : '';
}

function awcTechName(id){
  const t = (lsGet('technicians') || []).find(x => x && String(x.id) === String(id));
  return t ? (t.name || 'Technician') : '';
}

function awcTechNames(ids){
  const names = ids.map(id => awcTechName(id) || 'technician');
  if(names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

function awcShortDate(iso){
  return iso ? new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}) : 'No date';
}

function awcNewId(prefix){ return prefix + Date.now() + '_' + Math.random().toString(36).slice(2, 9); }

// The next work order number: carries on from the website's, from any device
function awcNextWorkOrderNumber(){
  const used = (lsGet('scheduledWorkOrders') || []).reduce((m, j) => Math.max(m, Number(j && j.workOrderNumber) || 0), 0);
  return Math.max(used, Number(lsGet('workOrderCounter')) || 0) + 1;
}

// The work order number drawn with a light # (Oct 2): whatever sets "#0012" on it
function awcBigNumber(){
  const el = document.getElementById('awcWoNumber');
  if(!el || el.dataset.bigNum) return;
  el.dataset.bigNum = '1';
  const draw = ()=>{
    if(el.querySelector('.num-hash')) return;
    const m = (el.textContent || '').trim().match(/^#(.+)$/);
    if(m) el.innerHTML = '<span class="num-hash">#</span>' + m[1].replace(/[<>&]/g, '');
  };
  new MutationObserver(draw).observe(el, {childList: true, characterData: true, subtree: true});
  draw();
}

function renderAppWorkCenter(){
  const pane = document.getElementById('custPaneWork');
  if(!pane) return;
  if(!pane.dataset.built){ awcBuild(pane); pane.dataset.built = '1'; awcBigNumber(); try{ wireDatePlaceholders(); }catch(e){} }
  awcApply();
}

function awcBuild(pane){
  pane.innerHTML = `
  <div class="card" id="awc">
    <div class="btn-row" id="awcKindRow" style="gap:6px;margin-bottom:16px;padding-bottom:14px;border-bottom:1px solid var(--line);flex-wrap:nowrap;">
      <!-- Quote (Oct 15), as on the website: to the left of Work Order -->
      <button type="button" class="btn" data-kind="Quote" style="flex:1;padding:10px 6px;">Estimate</button>
      <button type="button" class="btn" data-kind="Work Order" style="flex:1;padding:10px 6px;">Work Order</button>
      <button type="button" class="btn" data-kind="Task" style="flex:1;padding:10px 6px;">Task</button>
    </div>
    <!-- The same two buttons as every other sub-tab row (Oct 8): the chosen one solid -->
    <div class="btn-row" id="awcViewRow" style="gap:6px;margin-bottom:16px;flex-wrap:nowrap;">
      <button type="button" class="btn btn-primary" data-view="main" id="awcMainTab" style="flex:1;padding:10px 6px;">Work Order</button>
      <button type="button" class="btn btn-ghost" data-view="current" style="flex:1;padding:10px 6px;">Current</button>
      <!-- History is hidden for now (Oct 3); its code stays, to bring back -->
      <button type="button" class="btn btn-ghost" data-view="history" style="display:none;flex:1;padding:10px 6px;">History</button>
    </div>

    <!-- A quote (Oct 15): the website's quote, laid out like the work order
         form. Emailed with Approve / Decline / Download, and kept on the server
         so the website's Estimates, Alerts and the customer's Estimates & Orders have it -->
    <div id="awcQuoteForm" style="display:none;">
      <h2>New estimate</h2>
      <p style="font-size:12.5px;color:var(--muted);margin:-6px 0 14px;">Emailed to the customer to approve or decline.</p>
      <div class="field">
        <!-- Expires in ... days on the Date line, between Date and the number
             (Oct 19): beside the date box it ran off the phone. On a very narrow
             phone the number drops to a second line rather than off the edge.
             The number is pushed to the right edge by the page's own .awc-num
             rule, as on the work order form (Dec 9): no margin of its own here. -->
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:5px;flex-wrap:wrap;">
          <label class="inline-check" style="font-size:12.5px;gap:4px;">Expires in
            <input type="number" id="awcQuoteExpires" min="1" max="365" step="1" value="30" inputmode="numeric" style="width:42px;text-align:center;padding:5px 2px;font-size:14px;">
            days</label>
          <span class="awc-num" id="awcQuoteNumber"></span>
        </div>
        <!-- No date on a quote (Oct 27): it's dated the day it's sent -->
        <input type="date" id="awcQuoteDate" style="display:none;">
      </div>
      <div class="field">
        <label>Estimate name</label>
        <input id="awcQuoteName" placeholder="e.g. Heater replacement" autocomplete="off">
      </div>
      <div class="field" style="position:relative;">
        <label>Customer</label>
        <div id="awcQuoteChips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;"></div>
        <input id="awcQuoteSearch" placeholder="Start typing a name&hellip;" autocomplete="off">
        <div class="awc-suggest" id="awcQuoteSuggest"></div>
      </div>
      <div class="field">
        <label>Line items</label>
        <div id="awcQuoteLines"></div>
        <div class="btn-row" style="gap:8px;margin-top:4px;">
          <button type="button" class="btn btn-ghost" id="awcQuoteAddLine" style="width:auto;">+ Add line item</button>
          <button type="button" class="btn btn-ghost" data-new-ps style="width:auto;">+ New product or service</button>
        </div>
      </div>
      <div class="field">
        <label>Notes (optional)</label>
        <textarea id="awcQuoteNotes" placeholder="Any additional details for the customer..."></textarea>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin:4px 0 14px;">
        <span style="font-size:13px;font-weight:600;color:var(--muted);">Total</span>
        <span id="awcQuoteTotal" style="font-family:'JetBrains Mono',monospace;font-size:18px;font-weight:700;color:var(--ink);">$0.00</span>
      </div>
      <button type="button" class="btn btn-primary" id="awcQuoteSend" style="margin-bottom:8px;">Send to customer</button>
      <div class="btn-row" style="flex-wrap:nowrap;">
        <button type="button" class="btn btn-ghost" id="awcQuoteCustomize" style="flex:1 1 0;min-width:0;">Customize email</button>
        <button type="button" class="btn btn-ghost" id="awcQuoteClear" style="flex:1 1 0;min-width:0;">Clear</button>
      </div>
    </div>

    <div id="awcWoForm">
      <h2>New work order</h2>
      <p style="font-size:12.5px;color:var(--muted);margin:-6px 0 14px;">Goes onto the technician&rsquo;s route on the scheduled date.</p>
      <div class="field">
        <!-- The number on the Scheduled date line (Oct 2) -->
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:5px;">
          <label style="margin:0;">Scheduled date</label>
          <span class="awc-num" id="awcWoNumber"></span>
        </div>
        <input type="date" id="awcWoDate" data-nopast style="width:auto;min-width:160px;max-width:160px;">
        <!-- The four ticks in two even columns under the date (Oct 19): Photo and
             Video required, then Email customer and Include prices, as on the
             website. A label too long for its half wraps rather than running
             off the phone. -->
        <div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px 16px;margin-top:12px;">
          <label class="inline-check" style="white-space:normal;min-width:0;"><input type="checkbox" id="awcWoPhoto" checked> Photo required</label>
          <label class="inline-check" style="white-space:normal;min-width:0;"><input type="checkbox" id="awcWoEmail" checked> Email customer</label>
          <label class="inline-check" style="white-space:normal;min-width:0;"><input type="checkbox" id="awcWoVideo"> Video required</label>
          <label class="inline-check" style="white-space:normal;min-width:0;"><input type="checkbox" id="awcWoPrices" checked> Include prices</label>
        </div>
      </div>
      <div class="field" style="position:relative;">
        <label>Customer</label>
        <div id="awcWoChips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;"></div>
        <input id="awcWoSearch" placeholder="Start typing a name&hellip;" autocomplete="off">
        <div class="awc-suggest" id="awcWoSuggest"></div>
      </div>
      <div class="field">
        <label>Line items</label>
        <div id="awcLines"></div>
        <datalist id="awcProducts"></datalist>
        <div class="btn-row" style="gap:8px;margin-top:4px;">
          <button type="button" class="btn btn-ghost" id="awcAddLine" style="width:auto;">+ Add line item</button>
          <button type="button" class="btn btn-ghost" id="awcAddFilterClean" style="width:auto;">+ Filter clean</button>
        </div>
      </div>
      <div class="field">
        <label>Notes (optional)</label>
        <textarea id="awcWoNotes" placeholder="Any additional details for the technician..."></textarea>
      </div>
      <div class="field">
        <label>Saved technician</label>
        <button type="button" class="btn btn-ghost" id="awcWoTech" style="width:100%;justify-content:space-between;gap:10px;"></button>
      </div>
      <div class="field" id="awcWoRoutePlace" style="display:none;"></div>
      <div class="field">
        <label>Repeat</label>
        <!-- The same choices as a task's Repeat (Oct 2) -->
        <select id="awcWoRepeat">
          <option value="none">Just once</option>
          <option value="weekly">Every week</option>
          <option value="biweekly">Every 2 weeks</option>
          <option value="triweekly">Every 3 weeks</option>
          <option value="fourweekly">Every 4 weeks</option>
          <option value="custom">Every&hellip; (choose)</option>
        </select>
        <div id="awcWoCustom" style="display:none;margin-top:10px;align-items:center;gap:10px;">
          <span style="font-size:13px;color:var(--muted);">Every</span>
          <input type="number" id="awcWoEvery" min="1" max="52" value="6" style="width:80px;">
          <select id="awcWoUnit" style="width:auto;">
            <option value="weeks" selected>weeks</option>
            <option value="days">days</option>
          </select>
        </div>
        <!-- An end date for a repeating work order (Oct 2), as tasks have -->
        <div id="awcWoUntilWrap" style="display:none;margin-top:12px;">
          <div style="font-size:12.5px;font-weight:600;color:var(--muted);margin-bottom:5px;">Until <span style="font-weight:400;">(optional &mdash; leave blank to keep going)</span></div>
          <input type="date" id="awcWoUntil">
        </div>
      </div>
      <div style="display:flex;justify-content:space-between;align-items:center;margin:4px 0 14px;">
        <span style="font-size:13px;font-weight:600;color:var(--muted);">Total</span>
        <span id="awcTotal" style="font-family:'JetBrains Mono',monospace;font-size:18px;font-weight:700;color:var(--ink);">$0.00</span>
      </div>
      <button type="button" class="btn btn-primary" id="awcFinalize" style="margin-bottom:8px;">Finalize</button>
      <div class="btn-row"><button type="button" class="btn btn-ghost" id="awcWoClear" style="flex:1;">Clear</button></div>
    </div>

    <div id="awcTaskForm" style="display:none;">
      <h2>New task</h2>
      <p style="font-size:12.5px;color:var(--muted);margin:-6px 0 14px;">A job for a technician &mdash; for a customer, or on its own.</p>
      <!-- Saved tasks, narrower, beside the date box; Photo and Video required
           side by side under it, each label whole on its line (Oct 19) -->
      <div class="field">
        <!-- Saved tasks on the Scheduled date line, where the work order number sits (Dec 23) -->
        <div style="display:flex;align-items:center;gap:10px;margin-bottom:5px;">
          <label style="margin:0;">Scheduled date</label>
          <button type="button" class="btn btn-primary" id="awcSavedTasks" style="width:auto;margin-left:auto;padding:6px 14px;font-size:14px;white-space:nowrap;flex-shrink:0;">Saved tasks</button>
        </div>
        <input type="date" id="awcTaskDate" data-nopast style="width:auto;min-width:160px;max-width:160px;">
        <div style="display:flex;flex-wrap:wrap;gap:8px 22px;margin-top:12px;">
          <label class="inline-check"><input type="checkbox" id="awcTaskPhoto"> Photo required</label>
          <label class="inline-check"><input type="checkbox" id="awcTaskVideo"> Video required</label>
          <label class="inline-check"><input type="checkbox" id="awcTaskEmail"> Email customer</label>
        </div>
      </div>
      <div class="field" style="position:relative;">
        <label>Customer (optional)</label>
        <div id="awcTaskChips" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px;"></div>
        <input id="awcTaskSearch" placeholder="Start typing a name&hellip;" autocomplete="off">
        <div class="awc-suggest" id="awcTaskSuggest"></div>
      </div>
      <div class="field">
        <label>Task</label>
        <input id="awcTaskTitle" placeholder="e.g. Take a photo of the heater model plate">
      </div>
      <div class="field">
        <label>Details (optional)</label>
        <textarea id="awcTaskDetails" rows="3" placeholder="Anything the technician needs to know"></textarea>
      </div>
      <div class="field">
        <label>Saved technician</label>
        <button type="button" class="btn btn-ghost" id="awcTaskTech" style="width:100%;justify-content:space-between;gap:10px;"></button>
      </div>
      <div class="field" id="awcTaskRoutePlace" style="display:none;"></div>
      <div class="field">
        <label>Repeat</label>
        <select id="awcTaskRepeat">
          <option value="none">Just once</option>
          <option value="1">Every week</option>
          <option value="2">Every 2 weeks</option>
          <option value="3">Every 3 weeks</option>
          <option value="4">Every 4 weeks</option>
          <option value="custom">Every&hellip; (choose)</option>
        </select>
        <div id="awcTaskCustom" style="display:none;margin-top:10px;align-items:center;gap:10px;">
          <span style="font-size:13px;color:var(--muted);">Every</span>
          <input type="number" id="awcTaskWeeks" min="1" max="52" value="6" style="width:80px;">
          <!-- Weeks or days (Oct 2) -->
          <select id="awcTaskUnit" style="width:auto;flex:1;">
            <option value="weeks" selected>weeks</option>
            <option value="days">days</option>
          </select>
        </div>
        <div id="awcTaskUntilWrap" style="display:none;margin-top:12px;">
          <div style="font-size:12.5px;font-weight:600;color:var(--muted);margin-bottom:5px;">Until <span style="font-weight:400;">(optional &mdash; leave blank to keep going)</span></div>
          <input type="date" id="awcTaskUntil">
        </div>
      </div>
      <button type="button" class="btn btn-primary" id="awcAddTask" style="margin-bottom:8px;">Add to route</button>
      <div class="btn-row" style="flex-wrap:nowrap;">
        <button type="button" class="btn btn-ghost" id="awcTaskClear" style="flex:1 1 0;min-width:0;">Clear</button>
        <button type="button" class="btn btn-ghost" id="awcSaveTemplate" style="flex:1 1 0;min-width:0;">Save for reuse</button>
      </div>
    </div>

    <div id="awcCurrent" style="display:none;">
      <h2>Current</h2>
      <p id="awcCurSub" style="font-size:12.5px;color:var(--muted);margin:-6px 0 14px;">Work orders and tasks still to be done.</p>
      <select id="awcCurTech" style="margin-bottom:8px;"></select>
      <div id="awcCurList"></div>
    </div>
    <div id="awcHistory" style="display:none;">
      <select id="awcHistTech" style="margin-bottom:8px;"></select>
      <div id="awcHistList"></div>
    </div>
  </div>`;

  pane.querySelectorAll('#awcKindRow [data-kind]').forEach(b => b.addEventListener('click', ()=>{
    if(awcEdit) awcEndEdit();
    rememberPlace();
    awcKind = b.dataset.kind; awcView = 'main'; awcShown = 20; awcApply();
  }));
  pane.querySelectorAll('#awcViewRow [data-view]').forEach(b => b.addEventListener('click', ()=>{
    rememberPlace();
    if(awcEdit) awcEndEdit();
    awcView = b.dataset.view; awcShown = 20; awcApply();
  }));

  // Work order
  // New ones start with no date: it has to be set (Oct 21)
  document.getElementById('awcWoDate').value = '';
  document.getElementById('awcTaskDate').value = '';
  awcWireSearch('awcWoSearch', 'awcWoSuggest', ()=> awcWoCustomers, id=>{ awcWoCustomers.push(id); awcRenderChips(); }, true);
  ['awcWoDate', 'awcTaskDate'].forEach(id=>{ const d = document.getElementById(id);
    if(d){ d.addEventListener('change', awcRoutePlaceRefresh); d.addEventListener('input', awcRoutePlaceRefresh); } });
  awcWireSearch('awcTaskSearch', 'awcTaskSuggest', ()=> awcTaskCustomers, id=>{ awcTaskCustomers.push(id); awcRenderChips(); }, true);
  // + Filter clean (Oct 3), as on the website: with more than one filter clean
  // in Products and Services, a window to choose how many of each
  const fcBtn = document.getElementById('awcAddFilterClean');
  const addFcLines = picks=>{
    picks.forEach(({product, count})=>{
      for(let i = 0; i < count; i++){
        const item = {description: product ? product.name : 'Filter clean', qty: '1',
          price: product && product.price != null && product.price !== '' ? String(product.price) : '', filterClean: true};
        const blank = awcLineItems.findIndex(li => !String(li.description || '').trim() && !String(li.price || '').trim());
        if(blank !== -1) awcLineItems[blank] = item; else awcLineItems.push(item);
      }
    });
    awcRenderLines();
  };
  // The same window for the quote's + Filter clean (Oct 15)
  awcPickFilterCleans = addLines=>{
    const list = (lsGet('productsServices') || []).filter(x => x && /filter\s*clean/i.test(String(x.name || '')));
    if(list.length <= 1){ addLines([{product: list[0] || null, count: 1}]); return; }
    const counts = list.map(()=> 0);
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;">'
      + '<h3 style="font-size:17px;margin:0 0 4px;">Filter cleans</h3>'
      + '<p style="font-size:13px;color:var(--muted);margin:0 0 10px;">How many of each? Each one is its own line.</p>'
      + '<div data-list></div>'
      + '<div class="btn-row" style="margin-top:14px;gap:8px;">'
      + '<button type="button" class="btn btn-ghost" data-cancel style="flex:1;">Cancel</button>'
      + '<button type="button" class="btn btn-primary" data-add style="flex:1;">Add</button></div></div>';
    const box = overlay.querySelector('[data-list]');
    const addBtn = overlay.querySelector('[data-add]');
    const total = ()=> counts.reduce((x, y) => x + y, 0);
    const sayTotal = ()=>{ const n = total(); addBtn.textContent = n ? 'Add ' + n : 'Add'; addBtn.disabled = !n; addBtn.style.opacity = n ? '' : '0.5'; };
    list.forEach((pr, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;'
        + (i < list.length - 1 ? 'border-bottom:1px solid var(--line);' : '');
      const name = document.createElement('div');
      name.style.cssText = 'font-size:15px;font-weight:600;min-width:0;';
      name.textContent = pr.name;
      if(pr.price != null && pr.price !== ''){
        const price = document.createElement('div');
        price.style.cssText = "font-size:13px;font-weight:500;color:var(--muted);font-family:'JetBrains Mono',monospace;";
        price.textContent = '$' + (Number(pr.price) || 0).toFixed(2);
        name.appendChild(price);
      }
      const step = document.createElement('div');
      step.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
      const mk = t=>{ const x = document.createElement('button'); x.type = 'button'; x.className = 'btn btn-ghost';
        x.style.cssText = 'width:40px;height:40px;padding:0;font-size:20px;line-height:1;flex:0 0 40px;'; x.textContent = t; return x; };
      const minus = mk('\u2212'), plus = mk('+');
      const num = document.createElement('span');
      num.style.cssText = "min-width:26px;text-align:center;font-family:'JetBrains Mono',monospace;font-size:16px;font-weight:600;";
      const draw = ()=>{ num.textContent = String(counts[i]); minus.disabled = !counts[i]; minus.style.opacity = counts[i] ? '' : '0.4'; sayTotal(); };
      minus.addEventListener('click', ()=>{ if(counts[i]){ counts[i]--; draw(); } });
      plus.addEventListener('click', ()=>{ counts[i]++; draw(); });
      step.appendChild(minus); step.appendChild(num); step.appendChild(plus);
      row.appendChild(name); row.appendChild(step);
      box.appendChild(row);
      draw();
    });
    const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
    overlay.querySelector('[data-cancel]').addEventListener('click', close);
    addBtn.addEventListener('click', ()=>{
      if(!total()) return;
      addLines(list.map((product, i) => ({product, count: counts[i]})).filter(x => x.count));
      close();
    });
    document.body.appendChild(overlay);
  };
  if(fcBtn) fcBtn.addEventListener('click', ()=> awcPickFilterCleans(addFcLines));
  awcWireQuote();
  // + New product or service (Nov 1): a blank Add line item window
  pane.querySelectorAll('[data-new-ps]').forEach(b => b.addEventListener('click', ()=> awcProductWindow()));
  document.getElementById('awcAddLine').addEventListener('click', ()=>{
    awcLineItems.push({description: '', qty: '', price: ''});
    awcRenderLines();
  });
  document.getElementById('awcWoTech').addEventListener('click', ()=> awcPickTechs(awcWoTechs, ids=>{ awcWoTechs = ids; awcLabelTechs(); }));
  document.getElementById('awcTaskTech').addEventListener('click', ()=> awcPickTechs(awcTaskTechs, ids=>{ awcTaskTechs = ids; awcLabelTechs(); }));
  document.getElementById('awcWoRepeat').addEventListener('change', awcApplyRepeats);
  document.getElementById('awcTaskRepeat').addEventListener('change', awcApplyRepeats);
  document.getElementById('awcWoUnit').addEventListener('change', e=>{
    document.getElementById('awcWoEvery').max = e.target.value === 'days' ? '365' : '52';
  });
  document.getElementById('awcTaskUnit').addEventListener('change', e=>{
    document.getElementById('awcTaskWeeks').max = e.target.value === 'days' ? '365' : '52';
  });
  document.getElementById('awcFinalize').addEventListener('click', awcFinalize);
  document.getElementById('awcWoClear').addEventListener('click', awcClearWo);
  document.getElementById('awcAddTask').addEventListener('click', awcAddTask);
  document.getElementById('awcTaskClear').addEventListener('click', awcClearTask);
  // The ticks as last chosen here or on the website, and kept when changed (Oct 20)
  awcWireTicks();
  if(!awcEdit) awcApplyTicks();
  document.getElementById('awcSaveTemplate').addEventListener('click', awcSaveTemplate);
  document.getElementById('awcSavedTasks').addEventListener('click', awcOpenTemplates);
  document.getElementById('awcCurTech').addEventListener('change', ()=>{ awcShown = 20; awcRenderCurrent(); });
  document.getElementById('awcHistTech').addEventListener('change', ()=>{ awcShown = 20; awcRenderHistory(); });
  awcRenderLines();
  awcRenderChips();
  awcLabelTechs();
  awcApplyRepeats();
}

function awcApply(){
  setTimeout(awcRoutePlaceRefresh, 0);   // the route picker shows only on its own form (Oct 23)
  const isTask = awcKind === 'Task';
  document.querySelectorAll('#awcKindRow [data-kind]').forEach(b=>{
    b.className = 'btn ' + (b.dataset.kind === awcKind ? 'btn-primary' : 'btn-ghost');
  });
  document.getElementById('awcMainTab').textContent = kindLabel(awcKind);
  document.querySelectorAll('#awcViewRow [data-view]').forEach(b => { b.className = 'btn ' + (b.dataset.view === awcView ? 'btn-primary' : 'btn-ghost'); });
  const isQuote = awcKind === 'Quote';
  document.getElementById('awcQuoteForm').style.display = (awcView === 'main' && isQuote) ? '' : 'none';
  document.getElementById('awcWoForm').style.display = (awcView === 'main' && !isTask && !isQuote) ? '' : 'none';
  const curSub = document.getElementById('awcCurSub');
  if(curSub) curSub.textContent = isQuote ? 'Estimates sent and waiting on an answer, and ones answered in the last 30 days.' : 'Work orders and tasks still to be done.';
  const curTech = document.getElementById('awcCurTech');
  if(curTech) curTech.style.display = isQuote ? 'none' : '';
  document.getElementById('awcTaskForm').style.display = (awcView === 'main' && isTask) ? '' : 'none';
  document.getElementById('awcCurrent').style.display = awcView === 'current' ? '' : 'none';
  document.getElementById('awcHistory').style.display = awcView === 'history' ? '' : 'none';
  if(awcView === 'main'){
    document.getElementById('awcWoNumber').textContent = '#' + String(awcNextWorkOrderNumber()).padStart(4, '0');
    awcShowQuoteNumber();
    const dl = document.getElementById('awcProducts');
    dl.innerHTML = (lsGet('productsServices') || []).filter(p => p && p.name)
      .map(p => '<option value="' + awcEsc(p.name) + '"></option>').join('');
    // Anyone no longer a technician drops off what's ticked
    const known = (lsGet('technicians') || []).map(t => String(t.id));
    awcWoTechs = awcWoTechs.filter(id => known.indexOf(id) !== -1);
    awcTaskTechs = awcTaskTechs.filter(id => known.indexOf(id) !== -1);
    awcLabelTechs();
    awcRenderChips();
  }
  if(awcView === 'current') awcRenderCurrent();
  if(awcView === 'history') awcRenderHistory();
}

function awcApplyRepeats(){
  document.getElementById('awcWoCustom').style.display = document.getElementById('awcWoRepeat').value === 'custom' ? 'flex' : 'none';
  document.getElementById('awcWoUntilWrap').style.display = document.getElementById('awcWoRepeat').value === 'none' ? 'none' : 'block';
  const t = document.getElementById('awcTaskRepeat').value;
  document.getElementById('awcTaskCustom').style.display = t === 'custom' ? 'flex' : 'none';
  document.getElementById('awcTaskUntilWrap').style.display = t === 'none' ? 'none' : 'block';
}

function addNameOnlyCustomer(name, keep){
  // keep === false: used for one job only. The record has to exist so the job
  // can show the name, but it's kept out of the customer list and the searches.
  const c = {id: 'cust_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), name: String(name || '').trim(),
             active: true, hasPool: false, hasSpa: false, technicianId: '', nameOnly: true, createdAt: new Date().toISOString()};
  if(keep === false) c.oneTime = true;
  customers.push(c);
  try{ saveCustomers(); }catch(e){ weirProblem('addNameOnlyCustomer', e); }
  return c;
}

// A name-only customer goes to the job's technician, so their phone has them
function giveNameOnlyTech(list, techId){
  let changed = false;
  (list || []).forEach(c=>{ if(c && c.nameOnly && !c.technicianId && techId){ c.technicianId = String(techId); changed = true; } });
  if(changed){ try{ saveCustomers(); }catch(e){ weirProblem('giveNameOnlyTech', e); } }
}

function awcWireSearch(inputId, boxId, picked, onPick, allowNew){
  const input = document.getElementById(inputId);
  const box = document.getElementById(boxId);
  const draw = ()=>{
    const typed = input.value.trim();
    const t = typed.toLowerCase();
    if(!t){ box.style.display = 'none'; box.innerHTML = ''; return; }
    const have = picked().map(String);
    const matches = awcCustomers()
      .filter(c => have.indexOf(String(c.id)) === -1)
      .filter(c => [c.name, c.address, c.phone, c.email].filter(Boolean).join(' ').toLowerCase().includes(t))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
      .slice(0, 10);
    box.innerHTML = '';
    // Not on file: use the name as typed (Oct 26)
    const exact = awcCustomers().some(c => String(c.name || '').trim().toLowerCase() === t);
    const addRow = ()=>{
      if(!allowNew) return;
      const r = jobNameOnlyRow(typed, (name, keep)=>{
        const c = addNameOnlyCustomer(name, keep);
        onPick(c.id);
        input.value = '';
        box.style.display = 'none';
        box.innerHTML = '';
        input.blur();   // the box lets go once someone is picked (Nov 17)
      }, '', true);
      if(r) box.appendChild(r);
    };
    if(!matches.length){
      box.innerHTML = '<div style="color:var(--muted);cursor:default;">No customers match that search.</div>';
      addRow();
      box.style.display = 'block';
      return;
    }
    matches.forEach(c=>{
      const row = document.createElement('div');
      row.innerHTML = '<div style="font-weight:600;">' + awcEsc(c.name) + '</div>'
        + '<div style="font-size:11.5px;color:var(--muted);">' + awcEsc(c.address || 'No address on file') + '</div>';
      row.addEventListener('click', ()=>{
        onPick(c.id);
        input.value = '';
        box.style.display = 'none';
        input.blur();   // the box lets go once someone is picked (Nov 17)
        box.innerHTML = '';
      });
      box.appendChild(row);
    });
    addRow();
    box.style.display = 'block';
  };
  input.addEventListener('input', draw);
  input.addEventListener('blur', ()=> setTimeout(()=>{ box.style.display = 'none'; }, 250));
}

function awcRenderChips(){
  setTimeout(awcRoutePlaceRefresh, 0);
  [['awcQuoteChips', ()=> awcQuoteCustomers, ids => { awcQuoteCustomers = ids; }],
   ['awcWoChips', ()=> awcWoCustomers, ids => { awcWoCustomers = ids; }],
   ['awcTaskChips', ()=> awcTaskCustomers, ids => { awcTaskCustomers = ids; }]].forEach(([boxId, get, set])=>{
    const box = document.getElementById(boxId);
    if(!box) return;
    // Anyone no longer on file drops off
    set(get().filter(id => awcCustName(id)));
    box.innerHTML = '';
    get().forEach(id=>{
      const chip = document.createElement('span');
      chip.className = 'awc-chip';
      chip.appendChild(document.createTextNode(awcCustName(id)));
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = '\u00d7';
      x.setAttribute('aria-label', 'Remove');
      x.addEventListener('click', ()=>{ set(get().filter(v => String(v) !== String(id))); awcRenderChips(); });
      chip.appendChild(x);
      box.appendChild(chip);
    });
    box.style.marginBottom = get().length ? '8px' : '0';
  });
}

function awcTotal(){
  const total = awcLineItems.reduce((sum, it) => sum + (parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), 0);
  const el = document.getElementById('awcTotal');
  if(el) el.textContent = '$' + total.toFixed(2);
  return total;
}
