// ---------- Jobs on the calendar: the "Create this job?" window (Dec 9) ----------
// One window for every job made from the calendar page. Said into the bar at
// the bottom of the calendar it opens with what was heard; started from + Job
// it opens blank (the day already set). Every line opens a picker when its
// value is tapped and has a microphone of its own. Creating goes through the
// same code the existing forms use (acalAddFilterCleans, acalAddDrains, and the
// same records a task or work order form saves), so syncing and the office
// copy work exactly as before. It only ever ADDS the one job confirmed.
// State lives in vjState (app-09-startup.js).

function vjCustName(c){ return c ? ((typeof displayName === 'function' ? displayName(c.name) : c.name) || 'Customer') : ''; }
function vjTechs(){ return techniciansInOrder().filter(t => t && t.id); }
function vjTechName(id){ return id ? acalTechName(id) : ''; }
function vjIsGroupJob(){ return vjState.st && (vjState.st.Job === 'Pool drain' || vjState.st.Job === 'Filter clean'); }
function vjIso(d){ return owLocalISO(d); }
function vjAddDays(iso, n){ const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return vjIso(d); }
function vjDayLabel(iso){
  if(!/^\d{4}-\d{2}-\d{2}$/.test(iso || '')) return '';
  return new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
}
function vjOrd(n){ return n === 1 ? 'Next day' : n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({1: 'st', 2: 'nd', 3: 'rd'}[n % 10] || 'th')) + ' day'; }
function vjMoney(n){ return '$' + (Number(n) || 0).toFixed(2); }
function vjCols(k){ try{ return jobKindColours(k); }catch(e){ return ['#C3DEF3', '#174C78']; } }

// The keys (lines) each kind of job shows
function vjKeys(){
  const st = vjState.st;
  if(st.Job === 'Filter clean') return ['Job', 'Customers', 'Day', 'Also on', 'Technician'];
  if(st.Job === 'Pool drain'){ const k = ['Job', 'Customers', 'Day', 'Also on', 'Technician']; if(st.Overnight && !st.LeaveEmpty) k.push('Cleaning'); return k; }
  if(st.Job === 'Clean & refill') return ['Job', 'Customer', 'Day', 'Technician', 'Follows drain'];
  const k = ['Job', 'Customer', 'Day', 'Also on', 'Technician'];
  if(st.Job === 'Task' || st.Job === 'Work order'){ k.push('Repeat'); if(st.RepeatKey !== 'none') k.push('Until'); }
  return k;
}

function vjRepeatText(){
  const st = vjState.st;
  if(!st.RepeatKey || st.RepeatKey === 'none') return 'Just once';
  if(st.RepeatKey === 'custom') return 'Every ' + st.Every + ' ' + (st.Every === 1 ? st.Unit.replace(/s$/, '') : st.Unit);
  const f = VJ_REPEATS.find(r => r[0] === st.RepeatKey);
  return f ? f[1] : '';
}

function vjVal(k){
  const st = vjState.st;
  if(k === 'Job') return st.Job;
  if(k === 'Customers'){
    const n = st.Customers.map(id => vjCustName(acalCust(id))).filter(Boolean);
    return n.length > 2 ? n[0] + ', ' + n[1] + ' +' + (n.length - 2) : n.join(', ');
  }
  if(k === 'Customer') return st.Customer === 'none' ? 'No customer' : vjCustName(acalCust(st.Customer));
  if(k === 'Day') return vjDayLabel(st.Day);
  if(k === 'Also on'){
    const d = (st.AlsoOn || []).filter(x => x && x !== st.Day).sort();
    return !d.length ? 'No other days' : d.length > 2 ? vjDayLabel(d[0]) + ', ' + vjDayLabel(d[1]) + ' +' + (d.length - 2) : d.map(vjDayLabel).join(', ');
  }
  if(k === 'Technician') return st.Technician ? vjTechName(st.Technician) : (vjIsGroupJob() ? 'Each customer’s own' : '');
  if(k === 'Repeat') return vjRepeatText();
  if(k === 'Until') return st.Until ? vjDayLabel(st.Until) : 'No end date';
  if(k === 'Cleaning') return vjOrd(st.Days) + (st.Day ? ' · ' + vjDayLabel(vjAddDays(st.Day, st.Days)) : '');
  if(k === 'Follows drain') return st.Follows ? 'Drain · ' + vjDayLabel((vjDrainsFor(st.Customer).find(e => e.id === st.Follows) || {}).date) : 'None';
  return '';
}

// A customer's drains on the calendar that have no Clean & refill yet
function vjDrainsFor(custId){
  if(!custId || custId === 'none') return [];
  return (acalOffice.drainCalendar || []).filter(e => e && String(e.customerId) === String(custId) && e.date)
    .filter(e => !(tasks || []).some(t => t && t.refillOf === e.id && !t.done))
    .sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
}

function vjInit(job, prev){
  prev = prev || {};
  const oneId = prev.Customer && prev.Customer !== 'none' ? prev.Customer : ((prev.Customers || [])[0] || '');
  const manyIds = prev.Customers && prev.Customers.length ? prev.Customers.slice() : (oneId ? [oneId] : []);
  const n = {Job: job, Day: prev.Day || '', RepeatKey: 'none', Every: 6, Unit: 'weeks', Until: '', AlsoOn: (prev.AlsoOn || []).slice()};
  const tech = prev.Technician || '';
  if(job === 'Pool drain' || job === 'Filter clean'){
    n.Customers = manyIds; n.Technician = tech; n.Photo = true; n.Email = true;
    if(job === 'Pool drain'){ n.Overnight = true; n.Days = 1; n.ovTouched = false; n.LeaveEmpty = false; }
  } else {
    n.Customer = oneId || (prev.Customer === 'none' && job === 'Task' ? 'none' : '');
    n.Technician = tech; n.techAuto = !!prev.techAuto;
    if(job === 'Work order') Object.assign(n, {Notes: '', Photo: true, Video: false, Email: true, Prices: true, Lines: []});
    if(job === 'Task') Object.assign(n, {Title: '', Details: '', Photo: false, Video: false, Email: false});
    if(job === 'Clean & refill'){ Object.assign(n, {Follows: '', Details: '', Photo: true, Video: false, Email: true}); delete n.RepeatKey; delete n.Every; delete n.Unit; delete n.Until; delete n.AlsoOn; }
  }
  // Ticks are remembered per kind of job, and start unticked (Dec 10)
  const mem = (lsGet('jobChecks') || {})[job] || {};
  ['Photo', 'Video', 'Email', 'Prices'].forEach(k => { if(k in n) n[k] = !!mem[k]; });
  if(n.Customers) vjOvSyncOn(n);
  return n;
}

// Overnight starts as the customers' own settings, until it is changed here
function vjOvSyncOn(n){
  if(n.Job !== 'Pool drain' || n.ovTouched) return;
  const cs = n.Customers.map(id => acalCust(id)).filter(Boolean);
  n.Overnight = cs.length ? cs.every(c => c.drainOvernight !== false) : true;
  const first = cs.find(c => c.drainOvernight !== false) || cs[0];
  n.Days = first ? Math.max(1, Math.min(30, Math.round(Number(first.drainCleanDays) || 1))) : 1;
}

function vjReady(){
  const st = vjState.st;
  if(!st.Job || !st.Day || st.Day < todayDateStr()) return false;
  if(st.Job === 'Pool drain' || st.Job === 'Filter clean') return st.Customers.length > 0;
  if(!st.Technician) return false;
  if(st.Job === 'Work order') return !!st.Customer && st.Customer !== 'none' && st.Lines.some(l => String(l.description || '').trim());
  if(st.Job === 'Task') return !!String(st.Title || '').trim();
  if(st.Job === 'Clean & refill') return !!st.Customer && st.Customer !== 'none';
  return false;
}

// A customer's own technician fills in when the line is blank, or was only
// filled in that way; a technician chosen by hand is never replaced
function vjAutofill(custId){
  const st = vjState.st;
  vjState.fillMsg = '';
  if(!custId || custId === 'none') return;
  if(st.Technician && !st.techAuto) return;
  const c = acalCust(custId);
  const tid = c && c.technicianId && vjTechs().some(t => String(t.id) === String(c.technicianId)) ? String(c.technicianId) : '';
  st.Technician = tid; st.techAuto = !!tid;
  if(tid){ vjState.spoken = 'Technician'; vjState.fillMsg = vjTechName(tid) + ' is ' + vjCustName(c) + '’s technician, filled in'; }
}

function vjBack(k, v){
  const st = vjState.st;
  vjState.fillMsg = ''; vjState.spoken = null;
  if(k === 'Job'){ if(v !== st.Job){ vjState.st = vjInit(v, st); if(vjState.st.Customer && !vjIsGroupJob()) vjAutofill(vjState.st.Customer); } }
  else {
    st[k] = v;
    if(k === 'Day' && st.AlsoOn) st.AlsoOn = st.AlsoOn.filter(x => x !== v);
    if(vjState.rp && ['Technician', 'Customer', 'Customers', 'Day'].indexOf(k) !== -1) vjState.rp.reset();
    if(k === 'Technician') st.techAuto = false;
    if(k === 'Customer'){ st.Follows = ''; vjAutofill(v); }
    if(k === 'Customers'){ vjOvSyncOn(st); }
  }
  vjSummary(null);
}

// ----- the window -----
function vjBox(html){
  const old = document.getElementById('vcOverlay'); if(old) old.remove();
  const o = document.createElement('div');
  o.className = 'confirm-overlay'; o.id = 'vcOverlay';
  o.innerHTML = '<div class="confirm-box">' + html + '</div>';
  o.addEventListener('click', e=>{ if(e.target === o){ vjStopListening(); o.remove(); } });
  // Scrolling inside the window never moves the calendar behind it (Dec 10)
  o.addEventListener('touchmove', e=>{
    let n = e.target, scrolls = false;
    while(n && n !== o.parentNode){ if(n.scrollHeight > n.clientHeight + 1 && /(auto|scroll)/.test(getComputedStyle(n).overflowY)){ scrolls = true; break; } n = n.parentNode; }
    if(!scrolls && e.cancelable) e.preventDefault();
  }, {passive: false});
  document.body.classList.add('vc-open');
  document.body.appendChild(o);
  return o;
}
function vjHead(t){ return '<h2 style="margin:0 0 12px;font-size:17px;">' + acalEsc(t) + '</h2>'; }
function vjFoot(){ return '<div class="btn-row" style="display:flex;margin-top:14px;"><button class="btn btn-ghost" type="button" id="vcBack">Back</button></div>'; }

function vjChecks(keys){
  const st = vjState.st;
  const label = {Photo: 'Photo required', Video: 'Video required', Email: 'Email customer', Prices: 'Include prices', Overnight: 'Overnight drain', LeaveEmpty: 'Leave empty'};
  return '<div class="vc-checks vc-grid">' + keys.map(k => '<label class="inline-check"><input type="checkbox" data-c="' + k + '" ' + (st[k] ? 'checked' : '') + '> ' + label[k] + '</label>').join('') + '</div>';
}

function vjFlow(){
  const st = vjState.st, a = vjCols('pool drain'), b = vjCols('clean refill');
  if(st.LeaveEmpty) return '<div class="vc-flow vc-flow-same"><span class="vc-same">Drained and left empty \u00b7 no Clean &amp; refill</span></div>';
  if(!st.Overnight) return '<div class="vc-flow vc-flow-same"><span class="vc-same">Drained and finished the same day</span></div>';
  return '<div class="vc-flow"><div class="vc-step"><span class="vc-tag" style="background:' + a[0] + ';color:' + a[1] + '">Drain</span><b>' + acalEsc(vjDayLabel(st.Day) || '—') + '</b></div>'
    + '<span class="vc-arrow" aria-hidden="true"></span><div class="vc-step"><span class="vc-tag" style="background:' + b[0] + ';color:' + b[1] + '">Clean &amp; refill</span><b>' + acalEsc(st.Day ? vjDayLabel(vjAddDays(st.Day, st.Days)) : '—') + '</b></div></div>';
}

function vjFollowStrip(){
  const st = vjState.st, a = vjCols('pool drain'), b = vjCols('clean refill');
  const e = st.Follows ? vjDrainsFor(st.Customer).find(x => x.id === st.Follows) : null;
  if(!e) return '<div class="vc-flow vc-flow-same"><span class="vc-same">On its own, not linked to a drain</span></div>';
  return '<div class="vc-flow"><div class="vc-step"><span class="vc-tag" style="background:' + a[0] + ';color:' + a[1] + '">Drain</span><b>' + acalEsc(vjDayLabel(e.date)) + '</b></div>'
    + '<span class="vc-arrow" aria-hidden="true"></span><div class="vc-step"><span class="vc-tag" style="background:' + b[0] + ';color:' + b[1] + '">Clean &amp; refill</span><b>' + acalEsc(vjDayLabel(st.Day) || '—') + '</b></div></div>';
}

function vjTextField(label, key, opts){
  const st = vjState.st, live = vjState.lf === key;
  const tag = opts.area ? '<textarea id="vc' + key + '" rows="' + opts.rows + '" data-no-mic="1" data-no-note-mic="1" placeholder="' + (live ? 'Listening…' : acalEsc(opts.ph)) + '">' + (live ? '' : acalEsc(st[key] || '')) + '</textarea>'
    : '<input type="text" id="vc' + key + '" data-no-mic="1" value="' + (live ? '' : acalEsc(st[key] || '')) + '" placeholder="' + (live ? 'Listening…' : acalEsc(opts.ph)) + '">';
  return '<div class="vc-field"><label>' + label + '</label><div class="vc-fw' + (live ? ' vc-live' : '') + '">' + tag
    + '<button type="button" class="vc-mic vc-fmic' + (live ? ' vc-live' : '') + '" data-f="' + key + '" title="Say it">' + VJ_MIC + '</button></div></div>';
}

function vjLinesTotal(){ return (vjState.st.Lines || []).reduce((t, l) => t + (parseFloat(l.qty) || 0) * (parseFloat(l.price) || 0), 0); }

function vjWoFields(){
  const st = vjState.st, live = vjState.lf === 'Lines';
  const lines = st.Lines.map((l, i)=>{
    const known = l.price !== '' && l.price != null;
    return '<div class="awc-line" data-i="' + i + '"><button type="button" class="vc-ln-desc" data-i="' + i + '" title="Choose a product or service">' + acalEsc(l.description || 'Choose…') + '</button>'
      + '<input type="number" class="vc-ln-qty" data-i="' + i + '" value="' + acalEsc(l.qty) + '" placeholder="Qty">'
      + '<div class="vc-ln-pw"><span>$</span><input type="number" class="vc-ln-price' + (known ? '' : ' vc-need') + '" data-i="' + i + '" value="' + acalEsc(l.price) + '" placeholder="Price"></div>'
      + '<button type="button" data-x-drawn="bin" class="awc-x" data-i="' + i + '" aria-label="Remove" title="Remove"><svg class="weir-bin" viewBox="0 0 24 24"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg></button></div>'
      + (known || !String(l.description || '').trim() || awcHasProduct(l.description) ? '' : '<button type="button" class="vc-addps" data-i="' + i + '"><span style="font-size:15px;line-height:1;margin-right:5px;">+</span>Add to Products &amp; Services</button>');
  }).join('');
  return '<div class="vc-field"><div class="vc-lh"><label>Line items</label></div>'
    + '<div class="vc-fw' + (live ? ' vc-live' : '') + '" style="display:block;border:0;background:transparent;overflow:visible;"><div class="vc-lines">' + (lines || '<p class="vc-line" style="margin:4px 0 8px;">' + (live ? 'Listening…' : 'No line items yet') + '</p>') + '</div></div>'
    + '<div class="vc-lbtns"><button type="button" class="btn btn-ghost vc-addline">+ Add line item</button>'
    + '<button type="button" class="vc-mic vc-lmic' + (live ? ' vc-live' : '') + '" title="Say line items">' + VJ_MIC + '</button></div></div>'
    + vjTextField('Notes (optional)', 'Notes', {area: true, rows: 3, ph: 'Any additional details for the technician...'})
    + vjChecks(['Photo', 'Email', 'Video', 'Prices'])
    + '<div class="vc-total"><span>Total</span><span id="vcTotal">' + vjMoney(vjLinesTotal()) + '</span></div>';
}

function vjSummary(listening){
  const st = vjState.st;
  const keys = vjKeys();
  const manual = vjState.manual;
  let body = '<h2 style="margin:0 0 4px;font-size:17px;">' + (manual ? 'New ' + (st.Job ? st.Job.toLowerCase() : 'job') : 'Create this job?') + '</h2>'
    + '<p class="vc-line">' + (manual ? 'Tap a line to fill it in, or use its microphone' : 'You said: “' + acalEsc(vjState.said) + '”') + '</p>'
    + '<div class="vc-rows">' + keys.map(k =>
      '<div class="vc-row' + (listening === k ? ' listening' : '') + (vjState.spoken === k ? ' changed' : '') + '" data-k="' + k + '">'
      + '<button type="button" class="vc-val"><span class="vc-k">' + (k === 'Follows drain' ? 'Follows' : k) + '</span><span class="vc-v' + (!vjVal(k) && listening !== k ? ' vc-empty' : '') + '">'
      + (listening === k ? 'Listening…' : acalEsc(vjVal(k) || 'Choose…')) + '</span><span class="vc-chev">›</span></button>'
      + '<button type="button" class="vc-mic" title="Say it" aria-label="Say ' + k + '"' + (k === 'Also on' ? ' style="visibility:hidden;" tabindex="-1"' : '') + '>' + VJ_MIC + '</button></div>').join('') + '</div>'
    + '';
  if(st.Job === 'Filter clean') body += vjChecks(['Photo', 'Email']) + '<p class="vc-line vc-note">For customers on their own, not in a group.</p>';
  if(st.Job === 'Pool drain') body += vjFlow() + vjChecks(['Photo', 'Email', 'Overnight', 'LeaveEmpty'])
    + '<p class="vc-line vc-note">Every body of water each customer has is drained.' + (st.Overnight && !st.LeaveEmpty ? ' Moving or removing the drain moves or removes its Clean &amp; refill too.' : '') + '</p>';
  if(st.Job === 'Clean & refill') body += vjFollowStrip() + vjTextField('Details (optional)', 'Details', {area: true, rows: 3, ph: 'Anything the technician needs to know'}) + vjChecks(['Photo', 'Video', 'Email']);
  if(st.Job === 'Work order') body += vjWoFields();
  if(st.Job === 'Task') body += vjTextField('Task', 'Title', {ph: 'e.g. Check the heater plate'}) + vjTextField('Details (optional)', 'Details', {area: true, rows: 4, ph: 'Anything the technician needs to know'}) + vjChecks(['Photo', 'Video', 'Email']);
  body += vjRouteHost();
  body += '<div class="btn-row" style="display:flex;"><button class="btn btn-ghost" type="button" id="vcCancel">Cancel</button><button class="btn btn-primary' + (vjReady() ? '' : ' vc-off') + '" type="button" id="vcOk">Create job</button></div>';
  const o = vjBox(body);
  vjWire(o);
  vjRouteDraw();
}

function vjWire(o){
  const st = vjState.st;
  const refreshOk = ()=>{ const b = o.querySelector('#vcOk'); if(b) b.classList.toggle('vc-off', !vjReady()); };
  o.querySelector('#vcCancel').onclick = ()=>{ vjStopListening(); o.remove(); };
  o.querySelector('#vcOk').onclick = ()=>{ if(!vjReady()){ vjWhyNot(); return; } vjCreate(o); };
  o.querySelectorAll('.vc-checks input').forEach(c => c.onchange = ()=>{
    st[c.dataset.c] = c.checked;
    if(['Photo', 'Video', 'Email', 'Prices'].indexOf(c.dataset.c) !== -1){ const all = lsGet('jobChecks') || {}; all[st.Job] = Object.assign(all[st.Job] || {}, {[c.dataset.c]: c.checked}); lsSet('jobChecks', all); }
    if(c.dataset.c === 'Overnight'){ st.ovTouched = true; if(st.Overnight) st.LeaveEmpty = false; vjSummary(null); }
    if(c.dataset.c === 'LeaveEmpty'){ st.ovTouched = true; if(st.LeaveEmpty) st.Overnight = false; else vjOvSyncOn(Object.assign(st, {ovTouched: false}), true); st.ovTouched = true; vjSummary(null); }
  });
  const nt = o.querySelector('#vcNotes'); if(nt) nt.oninput = ()=>{ st.Notes = nt.value; };
  const ti = o.querySelector('#vcTitle'); if(ti) ti.oninput = ()=>{ st.Title = ti.value; refreshOk(); };
  const td = o.querySelector('#vcDetails'); if(td) td.oninput = ()=>{ st.Details = td.value; };
  o.querySelectorAll('.vc-ln-qty').forEach(i => i.oninput = ()=>{ st.Lines[+i.dataset.i].qty = i.value; o.querySelector('#vcTotal').textContent = vjMoney(vjLinesTotal()); });
  o.querySelectorAll('.vc-ln-price').forEach(i => i.oninput = ()=>{ st.Lines[+i.dataset.i].price = i.value; o.querySelector('#vcTotal').textContent = vjMoney(vjLinesTotal()); });
  o.querySelectorAll('.awc-x').forEach(b => b.onclick = ()=>{ st.Lines.splice(+b.dataset.i, 1); vjSummary(null); });
  o.querySelectorAll('.vc-ln-desc').forEach(b => b.onclick = ()=> vjProductPicker(+b.dataset.i));
  o.querySelectorAll('.vc-addps').forEach(b => b.onclick = ()=>{
    const l = st.Lines[+b.dataset.i];
    try{ awcProductWindow({name: l.description, price: l.price, onSaved: saved=>{ l.description = saved.name; l.price = saved.price == null ? '' : saved.price; vjSummary(null); }}); }
    catch(e){ showToast('Add it under Products & Services first'); }
  });
  const al = o.querySelector('.vc-addline'); if(al) al.onclick = ()=> vjProductPicker(-1);
  const lm = o.querySelector('.vc-lmic'); if(lm) lm.onclick = ()=> vjRowSpeech('Lines');
  o.querySelectorAll('.vc-fmic').forEach(b => b.onclick = ()=> vjRowSpeech(b.dataset.f));
  o.querySelectorAll('.vc-row').forEach(r=>{
    const k = r.dataset.k;
    r.querySelector('.vc-val').onclick = ()=> vjPicker(k);
    r.querySelector('.vc-mic').onclick = ()=>{ if(k === 'Also on') vjPickDays(); else vjRowSpeech(k); };
  });
}

function vjWhyNot(){
  const st = vjState.st;
  if(!st.Job) return showToast('Choose the job first');
  if(!st.Day) return showToast('Choose a day first');
  if(st.Day < todayDateStr()) return showToast('That day has passed');
  if((st.Job === 'Pool drain' || st.Job === 'Filter clean') && !st.Customers.length) return showToast('Add a customer');
  if(st.Job !== 'Pool drain' && st.Job !== 'Filter clean' && !st.Technician) return showToast('Choose a technician');
  if(st.Job === 'Task') return showToast('Say what needs doing');
  if(st.Job === 'Work order') return showToast(!st.Customer || st.Customer === 'none' ? 'Add a customer' : 'Add a line item');
  if(st.Job === 'Clean & refill') return showToast('Add a customer');
}

// ----- pickers -----
function vjPicker(k){
  const st = vjState.st;
  vjStopListening();
  if(k === 'Customers') return vjPickCustomers();
  if(k === 'Cleaning') return vjPickCleaning();
  if(k === 'Follows drain') return vjPickFollow();
  if(k === 'Also on') return vjPickDays();
  if(k === 'Day' || k === 'Until') return vjPickDay(k);
  const listBtns = (items, cur)=> '<div class="vc-list">' + items.map(x => '<button type="button" class="' + (cur === x[0] ? 'on' : '') + '" data-v="' + acalEsc(x[0]) + '">' + acalEsc(x[1]) + (x[2] ? '<small>' + acalEsc(x[2]) + '</small>' : '') + '</button>').join('') + '</div>';
  let html = '';
  if(k === 'Job') html = vjHead('Choose a job') + listBtns(VJ_JOBS.map(j => [j, j]), st.Job);
  if(k === 'Technician'){
    const items = (vjIsGroupJob() ? [['', 'Each customer’s own']] : []).concat(vjTechs().map(t => [String(t.id), t.name || 'Technician']));
    html = vjHead('Choose a technician') + listBtns(items, st.Technician);
  }
  if(k === 'Repeat') html = vjHead('Repeat') + '<div class="vc-list">' + VJ_REPEATS.map(r => '<button type="button" class="' + (st.RepeatKey === r[0] ? 'on' : '') + '" data-v="' + r[0] + '">' + r[1] + '</button>').join('')
    + '<button type="button" data-custom="1" class="' + (st.RepeatKey === 'custom' ? 'on' : '') + '">Every… (choose)</button></div>';
  if(k === 'Customer') html = vjHead('Choose a customer') + '<input type="text" id="vcSearch" class="vc-search" placeholder="Search customers" autocomplete="off"><div class="vc-list vc-scroll" id="vcCl"></div>';
  const o = vjBox(html + vjFoot());
  o.querySelector('#vcBack').onclick = ()=> vjSummary(null);
  o.querySelectorAll('.vc-list button[data-v]').forEach(b => b.onclick = ()=>{
    if(k === 'Repeat'){ st.RepeatKey = b.dataset.v; vjState.spoken = null; vjSummary(null); return; }
    vjBack(k, b.dataset.v);
  });
  const cu = o.querySelector('[data-custom]'); if(cu) cu.onclick = ()=> vjCustomRepeat();
  if(k === 'Customer'){
    const draw = ()=>{
      const q = o.querySelector('#vcSearch').value.trim().toLowerCase();
      const list = awcCustomers().filter(c => [c.name, c.address].filter(Boolean).join(' ').toLowerCase().includes(q))
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))).slice(0, 60);
      o.querySelector('#vcCl').innerHTML = (st.Job === 'Task' && 'no customer'.includes(q) ? '<button type="button" class="' + (st.Customer === 'none' ? 'on' : '') + '" data-v="none">No customer<small>A task on its own</small></button>' : '')
        + list.map(c => '<button type="button" class="' + (String(st.Customer) === String(c.id) ? 'on' : '') + '" data-v="' + acalEsc(c.id) + '">' + acalEsc(vjCustName(c)) + '<small>' + acalEsc((c.address || 'No address on file') + (c.technicianId ? ' · ' + acalTechName(c.technicianId) : '')) + '</small></button>').join('');
      o.querySelectorAll('#vcCl button').forEach(b => b.onclick = ()=> vjBack('Customer', b.dataset.v));
      vjNewCustomerRows(o.querySelector('#vcCl'), q ? o.querySelector('#vcSearch').value : '', c => vjBack('Customer', c.id));
    };
    o.querySelector('#vcSearch').oninput = draw; draw();
  }
}

// Someone not on the customer list (Dec 16): typed in the customer search, then either added to the customers or used
// for this one job. One added to the customers is flagged so the website's Alerts say their details are still to fill in.
function vjNewCustomerRows(listEl, typed, onAdded){
  try{
    if(!listEl || !String(typed || '').trim() || typeof jobNameOnlyRow !== 'function') return;
    const row = jobNameOnlyRow(typed, (name, keep)=>{
      const c = addNameOnlyCustomer(name, keep);
      const st = vjState.st;
      if(st && (st.Job === 'Pool drain' || st.Job === 'Filter clean')) c.hasPool = true;
      if(keep){ c.needsInfo = true; c.addedFromApp = new Date().toISOString(); }
      try{ saveCustomers(); }catch(e){ weirProblem('vjNewCustomerRows', e); }
      onAdded(c);
    }, 'padding:10px 12px;cursor:pointer;border-top:1px solid var(--line);font-size:13px;', true);
    if(row) listEl.appendChild(row);
  }catch(e){ weirProblem('vjNewCustomerRows', e); }
}

function vjPickCustomers(){
  const st = vjState.st;
  const o = vjBox(vjHead('Choose customers') + '<input type="text" id="vcSearch" class="vc-search" placeholder="Search customers" autocomplete="off"><div class="vc-list vc-scroll" id="vcCl"></div>'
    + '<div class="btn-row" style="display:flex;margin-top:14px;"><button class="btn btn-ghost" type="button" id="vcBack">Back</button><button class="btn btn-primary" type="button" id="vcDone">Done</button></div>');
  const draw = ()=>{
    const q = o.querySelector('#vcSearch').value.trim().toLowerCase();
    const list = awcCustomers().filter(c => [c.name, c.address].filter(Boolean).join(' ').toLowerCase().includes(q))
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''))).slice(0, 80);
    o.querySelector('#vcCl').innerHTML = list.map(c => { const on = st.Customers.indexOf(c.id) !== -1;
      return '<button type="button" class="vc-tick ' + (on ? 'on' : '') + '" data-v="' + acalEsc(c.id) + '"><span class="vc-box">' + (on ? '✓' : '') + '</span><span>' + acalEsc(vjCustName(c)) + '<small>' + acalEsc((c.address || 'No address on file') + (c.technicianId ? ' · ' + acalTechName(c.technicianId) : '')) + '</small></span></button>'; }).join('');
    o.querySelectorAll('#vcCl button').forEach(b => b.onclick = ()=>{
      const id = b.dataset.v;
      st.Customers = st.Customers.indexOf(id) !== -1 ? st.Customers.filter(x => x !== id) : st.Customers.concat(id);
      vjOvSyncOn(st); draw();
    });
    vjNewCustomerRows(o.querySelector('#vcCl'), o.querySelector('#vcSearch').value, c => { st.Customers = st.Customers.concat(c.id); vjOvSyncOn(st); draw(); });
  };
  o.querySelector('#vcSearch').oninput = draw; draw();
  o.querySelector('#vcBack').onclick = ()=> vjSummary(null);
  o.querySelector('#vcDone').onclick = ()=>{ vjState.spoken = null; vjState.fillMsg = ''; vjSummary(null); };
}

function vjPickCleaning(){
  const st = vjState.st;
  const opts = [[0, 'Same day', 'Drained and finished the same day']].concat([1, 2, 3, 4, 5, 6, 7].map(n => [n, vjOrd(n), st.Day ? vjDayLabel(vjAddDays(st.Day, n)) : '']));
  if(st.Overnight && st.Days > 7) opts.push([st.Days, vjOrd(st.Days), st.Day ? vjDayLabel(vjAddDays(st.Day, st.Days)) : '']);
  const o = vjBox(vjHead('Cleaning') + '<div class="vc-list vc-scroll">' + opts.map(x => '<button type="button" data-n="' + x[0] + '" class="' + ((st.Overnight ? st.Days : 0) === x[0] ? 'on' : '') + '">' + x[1] + '<small>' + acalEsc(x[2]) + '</small></button>').join('')
    + '<button type="button" data-pick="1" class="' + (st.Overnight && st.Days > 7 ? 'on' : '') + '">Pick a day\u2026<small>Choose it on the calendar, up to 30 days after</small></button></div>' + vjFoot());
  const pk = o.querySelector('[data-pick]'); if(pk) pk.onclick = ()=> vjPickDay('Cleaning');
  o.querySelector('#vcBack').onclick = ()=> vjSummary(null);
  o.querySelectorAll('.vc-list button[data-n]').forEach(b => b.onclick = ()=>{
    const n = +b.dataset.n; st.ovTouched = true;
    if(n === 0) st.Overnight = false; else { st.Overnight = true; st.Days = n; }
    vjState.spoken = null; vjSummary(null);
  });
}

function vjPickFollow(){
  const st = vjState.st;
  const drains = vjDrainsFor(st.Customer);
  const o = vjBox(vjHead('Follows which drain?')
    + '<p class="vc-line">' + (st.Customer ? acalEsc(vjCustName(acalCust(st.Customer))) + '’s drains on the calendar' : 'Choose a customer first') + '</p><div class="vc-list">'
    + drains.map(e => '<button type="button" data-v="' + acalEsc(e.id) + '" class="' + (st.Follows === e.id ? 'on' : '') + '">Drain · ' + acalEsc(vjDayLabel(e.date)) + '<small>Moves with that drain</small></button>').join('')
    + '<button type="button" data-v="" class="' + (!st.Follows ? 'on' : '') + '">None<small>A Clean &amp; refill on its own</small></button></div>' + vjFoot());
  o.querySelector('#vcBack').onclick = ()=> vjSummary(null);
  o.querySelectorAll('.vc-list button').forEach(b => b.onclick = ()=>{
    st.Follows = b.dataset.v; vjState.spoken = null;
    const e = drains.find(x => x.id === st.Follows);
    if(e && !st.Details) st.Details = 'Second day of the overnight drain on ' + vjDayLabel(e.date) + '.';
    vjSummary(null);
  });
}

function vjPickDay(k){
  const st = vjState.st;
  const start = k === 'Cleaning' ? vjAddDays(st.Day || todayDateStr(), st.Days || 1) : (st[k] || st.Day || todayDateStr());
  let ym = start.slice(0, 7);
  const o = vjBox('');
  const draw = ()=>{
    const [y, m] = ym.split('-').map(Number);
    const first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
    const today = todayDateStr(), min = k === 'Cleaning' ? vjAddDays(st.Day, 1) : (k === 'Until' ? (st.Day || today) : today), max = k === 'Cleaning' ? vjAddDays(st.Day, 30) : '9999-12-31';
    let g = '<div class="vc-cal"><div class="vc-cal-nav"><button type="button" id="vcPrev" aria-label="Earlier month">‹</button><div class="vc-cal-h">'
      + new Date(y, m - 1, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'}) + '</div><button type="button" id="vcNext" aria-label="Later month">›</button></div><div class="vc-cal-g">'
      + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(x => '<b>' + x + '</b>').join('');
    for(let i = 0; i < first; i++) g += '<i></i>';
    for(let d = 1; d <= days; d++){
      const iso = ym + '-' + String(d).padStart(2, '0');
      g += '<button type="button" data-d="' + iso + '" ' + (iso < min || iso > max ? 'disabled style="opacity:.35;"' : '') + ' class="' + (iso === (k === 'Cleaning' ? vjAddDays(st.Day, st.Days) : st[k]) ? 'on' : '') + (iso === today ? ' today' : '') + '">' + d + '</button>';
    }
    g += '</div></div>';
    o.querySelector('.confirm-box').innerHTML = vjHead(k === 'Until' ? 'Repeat until' : (k === 'Cleaning' ? 'Cleaning day' : 'Choose a day'))
      + (k === 'Until' ? '<div class="vc-list" style="margin:0 0 10px;"><button type="button" data-none="1" class="' + (!st.Until ? 'on' : '') + '">No end date<small>Keep going for a year</small></button></div>' : '') + g + vjFoot();
    o.querySelector('#vcBack').onclick = ()=> vjSummary(null);
    o.querySelector('#vcPrev').onclick = ()=>{ ym = vjIso(new Date(y, m - 2, 1)).slice(0, 7); draw(); };
    o.querySelector('#vcNext').onclick = ()=>{ ym = vjIso(new Date(y, m, 1)).slice(0, 7); draw(); };
    o.querySelectorAll('.vc-cal-g button').forEach(b => b.onclick = ()=>{
      if(k === 'Cleaning'){ st.Days = Math.round((new Date(b.dataset.d + 'T12:00:00') - new Date(st.Day + 'T12:00:00')) / 86400000); st.Overnight = true; st.LeaveEmpty = false; st.ovTouched = true; vjState.spoken = null; vjSummary(null); }
      else vjBack(k, b.dataset.d);
    });
    const none = o.querySelector('[data-none]'); if(none) none.onclick = ()=> vjBack('Until', '');
  };
  draw();
}

// Choosing every extra day a job is copied to: tap days to turn them on or off, then Done (Dec 18)
function vjPickDays(){
  const st = vjState.st;
  if(!st.Day){ showToast('Choose the day first'); return; }
  let ym = st.Day.slice(0, 7);
  const o = vjBox('');
  const draw = ()=>{
    const [y, m] = ym.split('-').map(Number);
    const first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
    const today = todayDateStr(), picked = st.AlsoOn || [];
    let g = '<div class="vc-cal"><div class="vc-cal-nav"><button type="button" id="vcPrev" aria-label="Earlier month">‹</button><div class="vc-cal-h">'
      + new Date(y, m - 1, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'}) + '</div><button type="button" id="vcNext" aria-label="Later month">›</button></div><div class="vc-cal-g">'
      + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(x => '<b>' + x + '</b>').join('');
    for(let i = 0; i < first; i++) g += '<i></i>';
    for(let d = 1; d <= days; d++){
      const iso = ym + '-' + String(d).padStart(2, '0');
      const isMain = iso === st.Day;
      g += '<button type="button" data-d="' + iso + '" ' + (iso < today || isMain ? 'disabled' : '') + ' class="' + (picked.indexOf(iso) !== -1 || isMain ? 'on' : '') + (iso === today ? ' today' : '') + '"' + (iso < today ? ' style="opacity:.35;"' : (isMain ? ' style="opacity:.55;"' : '')) + '>' + d + '</button>';
    }
    g += '</div></div>';
    const n = picked.filter(x => x !== st.Day).length;
    o.querySelector('.confirm-box').innerHTML = vjHead('Also on these days')
      + '<p class="vc-line">' + acalEsc(vjDayLabel(st.Day)) + ' is the job’s own day. Tap more days to copy it to.</p>' + g
      + '<div class="btn-row" style="display:flex;margin-top:14px;"><button class="btn btn-ghost" type="button" id="vcBack">Clear</button><button class="btn btn-primary" type="button" id="vcDone">' + (n ? 'Done · ' + n + (n === 1 ? ' day' : ' days') : 'Done') + '</button></div>';
    o.querySelector('#vcBack').onclick = ()=>{ st.AlsoOn = []; draw(); };
    o.querySelector('#vcDone').onclick = ()=>{ vjState.spoken = null; vjSummary(null); };
    o.querySelector('#vcPrev').onclick = ()=>{ ym = vjIso(new Date(y, m - 2, 1)).slice(0, 7); draw(); };
    o.querySelector('#vcNext').onclick = ()=>{ ym = vjIso(new Date(y, m, 1)).slice(0, 7); draw(); };
    o.querySelectorAll('.vc-cal-g button').forEach(b => b.onclick = ()=>{
      const d = b.dataset.d, at = (st.AlsoOn || []).indexOf(d);
      if(!st.AlsoOn) st.AlsoOn = [];
      if(at === -1) st.AlsoOn.push(d); else st.AlsoOn.splice(at, 1);
      draw();
    });
  };
  draw();
}

function vjCustomRepeat(){
  const st = vjState.st;
  let u = st.Unit || 'weeks';
  const o = vjBox(vjHead('Repeat every') + '<div style="display:flex;align-items:center;gap:10px;margin:0 0 4px;"><span style="font-size:13px;color:var(--muted);">Every</span>'
    + '<input type="number" id="vcN" min="1" max="365" value="' + (st.Every || 6) + '" class="vc-n"><div class="vc-units"><button type="button" data-u="weeks" class="' + (u === 'weeks' ? 'on' : '') + '">weeks</button><button type="button" data-u="days" class="' + (u === 'days' ? 'on' : '') + '">days</button></div></div>'
    + '<div class="btn-row" style="display:flex;margin-top:14px;"><button class="btn btn-ghost" type="button" id="vcBack">Back</button><button class="btn btn-primary" type="button" id="vcDone">Done</button></div>');
  o.querySelectorAll('.vc-units button').forEach(b => b.onclick = ()=>{ u = b.dataset.u; o.querySelectorAll('.vc-units button').forEach(x => x.classList.toggle('on', x === b)); });
  o.querySelector('#vcBack').onclick = ()=> vjPicker('Repeat');
  o.querySelector('#vcDone').onclick = ()=>{
    const n = parseInt(o.querySelector('#vcN').value, 10);
    st.Every = n > 0 ? Math.min(n, u === 'days' ? 365 : 52) : 1; st.Unit = u; st.RepeatKey = 'custom'; vjState.spoken = null; vjSummary(null);
  };
}

function vjProductPicker(i){
  const st = vjState.st;
  vjStopListening();
  const TABS = [['repairs', 'Repairs'], ['products', 'Products'], ['services', 'Services'], ['chemicals', 'Chemicals']];
  let tab = vjState.tab || 'repairs';
  const all = (lsGet('productsServices') || []).filter(p => p && p.name);
  const o = vjBox(vjHead('Add a line item') + '<div class="vc-tabs" id="vcTabs"></div><input type="text" id="vcSearch" class="vc-search" placeholder="Search" autocomplete="off"><div class="vc-list vc-scroll" id="vcCl"></div>' + vjFoot());
  o.querySelector('#vcBack').onclick = ()=> vjSummary(null);
  const draw = ()=>{
    const qRaw = o.querySelector('#vcSearch').value.trim(), q = qRaw.toLowerCase();
    o.querySelector('#vcTabs').innerHTML = TABS.map(t => '<button type="button" data-t="' + t[0] + '" class="' + (tab === t[0] ? 'on' : '') + '">' + t[1] + '<small>' + all.filter(p => p.category === t[0]).length + '</small></button>').join('');
    o.querySelectorAll('#vcTabs button').forEach(b => b.onclick = ()=>{ tab = vjState.tab = b.dataset.t; draw(); });
    // Searching looks in every tab; otherwise just the one showing
    const list = all.filter(p => (q ? true : p.category === tab) && String(p.name).toLowerCase().includes(q)).slice(0, 80);
    const listHtml = list.map(p => '<button type="button" data-n="' + all.indexOf(p) + '">' + acalEsc(p.name) + '<small>' + (q && p.category ? (TABS.find(t => t[0] === p.category) || [0, ''])[1] + ' \u00b7 ' : '') + (p.price === '' || p.price == null ? 'No price' : vjMoney(p.price)) + '</small></button>').join('')
      || '<p class="vc-line" style="text-align:center;margin:10px 0;">' + (q ? 'No match' : 'Nothing in ' + TABS.find(t => t[0] === tab)[1] + ' yet') + '</p>';
    // Typed something that is not on the list: it can still go on the line as it was typed (Dec 14)
    const anyway = q && !all.some(p => String(p.name).trim().toLowerCase() === q)
      ? '<button type="button" data-add="1" style="border-style:dashed;">Add \u201c' + acalEsc(qRaw) + '\u201d anyway<small>Not on your list, added as typed</small></button>' : '';
    const cust = q ? vjLooksLikeCustomer(qRaw) : null;
    const warn = cust ? '<p class="vc-line" style="color:var(--rust,#B8492E);margin:6px 0;">\u201c' + acalEsc(qRaw) + '\u201d looks like a customer\u2019s name (' + acalEsc(vjCustName(cust)) + '), not a line item.</p>' : '';
    o.querySelector('#vcCl').innerHTML = warn + anyway + (anyway && !list.length ? '' : listHtml);
    o.querySelectorAll('#vcCl button').forEach(b => b.onclick = ()=>{
      if(b.dataset.add){
        const typed = qRaw.replace(/\s+/g, ' ');
        if(i < 0) st.Lines.push({description: typed, qty: 1, price: ''}); else { st.Lines[i].description = typed; st.Lines[i].price = ''; }
        vjSummary(null);
        return;
      }
      const p = all[+b.dataset.n];
      if(i < 0) st.Lines.push({description: p.name, qty: 1, price: p.price == null ? '' : p.price});
      else { st.Lines[i].description = p.name; st.Lines[i].price = p.price == null ? '' : p.price; }
      vjSummary(null);
    });
  };
  o.querySelector('#vcSearch').oninput = draw; draw();
}

// ----- speech -----
function vjStopListening(){
  const s = vjState;
  s.token = (s.token || 0) + 1;
  if(s.rec){ try{ s.rec.abort(); }catch(e){} s.rec = null; }
  s.lf = null;
  vjBarIdle();
}

function vjBarIdle(){
  const bar = document.getElementById('voiceBar'); if(!bar) return;
  bar.classList.remove('listening');
  const t = document.getElementById('vbTitle'), s = document.getElementById('vbSub');
  if(t) t.textContent = 'Schedule jobs using voice entry';
  if(s) s.textContent = 'Tap the microphone and say the job, customer, day and technician';
}

// Speech recognition on the phone itself, so voice works with no signal (Dec 18). Chrome on Android can do it
// once its English pack is downloaded, which happens here while there is a signal. Used whenever it is ready.
function speechUseDevice(rec){
  if(speechDeviceReady){ try{ rec.processLocally = true; }catch(e){} }
}
async function speechPrepareDevice(){
  try{
    const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if(!Rec || typeof Rec.available !== 'function') return;
    if(navigator.webdriver) return;   // the test browser's speech check crashes the page
    const opt = {langs: ['en-US'], processLocally: true};
    let st = await Rec.available(opt);
    if((st === 'downloadable' || st === 'downloading') && navigator.onLine !== false && typeof Rec.install === 'function'){
      try{ await Rec.install(opt); }catch(e){}
      st = await Rec.available(opt);
    }
    speechDeviceReady = st === 'available';
  }catch(e){}
}

// One spoken phrase, handed to cb(text). Nothing listens until a microphone is tapped.
function vjListenOnce(cb, onStop){
  if(!pttSupported()){ showToast('Voice entry needs Chrome on Android, or Safari on iPhone'); if(onStop) onStop(); return false; }
  if(typeof pttListening !== 'undefined' && pttListening){ showToast('Let go of the readings microphone first'); if(onStop) onStop(); return false; }
  try{ stopNoteMic(); }catch(e){}
  const s = vjState;
  s.token = (s.token || 0) + 1;
  const mine = s.token;
  if(s.rec){ try{ s.rec.abort(); }catch(e){} }
  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  const rec = new Rec();
  speechUseDevice(rec);
  // Only the timer ends listening (Dec 31): 3 seconds for a voice to start, then 2 seconds of silence
  // after the last words heard. Phones end the session by themselves after each phrase, and sometimes
  // refuse to restart at once; that used to hand over half a sentence ("create a task"). Now each end
  // restarts it, retrying a moment later if the phone refuses, until the timer says it is finished.
  rec.continuous = true; rec.interimResults = true; rec.lang = 'en-US';
  let got = '', prev = '', done = false, failed = false, triedDevice = !!rec.processLocally, heard = false, finished = false, restarts = 0;
  let last = Date.now();
  const tick = setInterval(()=>{
    if(s.token !== mine){ clearInterval(tick); return; }
    if(done) return;
    if(Date.now() - last >= (heard ? VJ_SILENCE_MS : VJ_FIRST_VOICE_MS)){ done = true; try{ rec.stop(); }catch(e){ finish(); } setTimeout(finish, 1500); }
  }, 100);
  const finish = ()=>{
    if(finished || s.token !== mine) return;
    finished = true; clearInterval(tick); s.rec = null;
    const text = got.trim();
    if(text) cb(text); else { if(!failed) showToast('Didn’t hear anything'); if(onStop) onStop(); }
  };
  const restart = ()=>{
    if(done || s.token !== mine) return;
    if(++restarts > 200){ done = true; finish(); return; }
    try{ rec.start(); }catch(e){ setTimeout(restart, 150); }
  };
  rec.onresult = e=>{
    let t = '', any = false;
    for(let i = 0; i < e.results.length; i++){
      const w = String(e.results[i][0].transcript || '');
      if(w.trim()) any = true;
      if(e.results[i].isFinal) t += ' ' + w;
    }
    if(any){ heard = true; last = Date.now(); }
    got = prev + t;
  };
  rec.onerror = e=>{
    const err = e && e.error;
    if(err === 'not-allowed' || err === 'service-not-allowed'){ done = true; failed = true; showToast('Allow the microphone for Weir to use voice entry'); }
    // No signal (Dec 18): the phone's own speech recognition is tried once before giving up
    else if(err === 'network'){
      if(!triedDevice){ triedDevice = true; try{ rec.processLocally = true; }catch(x){} }
      else { done = true; failed = true; showToast('Voice entry couldn’t reach the speech service. It needs a signal on this phone, or its offline speech downloaded'); }
    }
    else if(err === 'language-not-supported'){ done = true; failed = true; showToast('Offline voice isn’t downloaded on this phone yet. Open Weir with a signal once and tap the microphone'); try{ speechPrepareDevice(); }catch(x){} }
  };
  rec.onend = ()=>{
    if(s.token !== mine){ clearInterval(tick); return; }
    if(!done){ prev = got; setTimeout(restart, 0); return; }
    finish();
  };
  s.rec = rec;
  try{ speechPrepareDevice(); }catch(e){}
  try{ rec.start(); }catch(e){ s.rec = null; if(onStop) onStop(); return false; }
  return true;
}

// The bar: say the whole job
function vjBarTap(){
  const bar = document.getElementById('voiceBar');
  if(bar.classList.contains('listening')){ vjStopListening(); return; }
  bar.classList.add('listening');
  document.getElementById('vbTitle').textContent = 'Listening…';
  document.getElementById('vbSub').textContent = 'Say the job, customer, day and technician. Tap again to stop';
  const ok = vjListenOnce(text => { vjBarIdle(); vjOpenSaid(text); }, vjBarIdle);
  if(!ok) vjBarIdle();
}

// A line's own microphone: say a replacement for that line only
function vjRowSpeech(k){
  const s = vjState;
  if(s.rec && s.lf === k){ vjStopListening(); vjSummary(null); return; }
  s.lf = k;
  vjSummary(k === 'Lines' || k === 'Title' || k === 'Details' || k === 'Notes' ? null : k);
  vjListenOnce(text => {
    s.lf = null;
    if(!document.getElementById('vcOverlay')) return;
    vjApplySpoken(k, text);
  }, ()=>{ s.lf = null; if(document.getElementById('vcOverlay')) vjSummary(null); });
}

function vjApplySpoken(k, text){
  const st = vjState.st;
  let ok = true;
  vjState.fillMsg = '';
  if(k === 'Job'){ const j = vjParseJob(text); if(j){ vjState.spoken = 'Job'; if(j !== st.Job) vjState.st = vjInit(j, st); } else ok = false; }
  else if(k === 'Customer'){ const m = vjMatchCustomers(text); if(m.length){ st.Customer = m[0]; st.Follows = ''; vjState.spoken = 'Customer'; vjAutofill(m[0]); } else if(st.Job === 'Task' && /no customer|nobody|none/i.test(text)){ st.Customer = 'none'; vjState.spoken = 'Customer'; } else ok = false; }
  else if(k === 'Customers'){ const m = vjMatchCustomers(text); if(m.length){ m.forEach(id => { if(st.Customers.indexOf(id) === -1) st.Customers.push(id); }); vjOvSyncOn(st); vjState.spoken = 'Customers'; } else ok = false; }
  else if(k === 'Day'){ const d = vjParseDay(text); if(d){ st.Day = d; vjState.spoken = 'Day'; } else ok = false; }
  else if(k === 'Until'){ const d = vjParseDay(text); if(d){ st.Until = d; vjState.spoken = 'Until'; } else if(/no end|never|forever|keep going/i.test(text)){ st.Until = ''; vjState.spoken = 'Until'; } else ok = false; }
  else if(k === 'Technician'){
    const t = vjMatchTech(text, true);
    if(t !== null){ st.Technician = t; st.techAuto = false; vjState.spoken = 'Technician'; }
    else if(vjIsGroupJob() && /each|own|their|assigned/i.test(text)){ st.Technician = ''; vjState.spoken = 'Technician'; }
    else ok = false;
  }
  else if(k === 'Repeat'){ const r = vjParseRepeat(text); if(r){ Object.assign(st, r); vjState.spoken = 'Repeat'; } else ok = false; }
  else if(k === 'Cleaning'){ const dd = /\bday\b|\bdays\b/i.test(text) ? null : vjParseDay(text); const n = dd && st.Day && dd > st.Day ? Math.min(30, Math.round((new Date(dd + 'T12:00:00') - new Date(st.Day + 'T12:00:00')) / 86400000)) : vjParseCleaning(text); if(n !== null){ st.ovTouched = true; if(n === 0) st.Overnight = false; else { st.Overnight = true; st.Days = n; } vjState.spoken = 'Cleaning'; } else ok = false; }
  else if(k === 'Follows drain'){
    if(/none|own|no drain|nothing/i.test(text)){ st.Follows = ''; vjState.spoken = 'Follows drain'; }
    else { const d = vjParseDay(text); const e = d && vjDrainsFor(st.Customer).find(x => x.date === d); if(e){ st.Follows = e.id; if(!st.Details) st.Details = 'Second day of the overnight drain on ' + vjDayLabel(e.date) + '.'; vjState.spoken = 'Follows drain'; } else ok = false; }
  }
  else if(k === 'Title' || k === 'Details' || k === 'Notes'){
    const t = noteMicTidy(text);
    if(t){ if(k === 'Title') st[k] = t.replace(/\.$/, ''); else st[k] = t; } else ok = false;
  }
  else if(k === 'Lines'){ const l = vjParseLines(text); if(l.length){ st.Lines = st.Lines.concat(l); } else ok = false; }
  if(!ok) showToast('Couldn’t match that — try again or tap the line');
  vjSummary(null);
}

// ----- understanding what was said -----
function vjNorm(t){ return String(t || '').toLowerCase().replace(/['\u2019]s\b/g, '').replace(/[^a-z0-9&'\s/-]/g, ' ').replace(/\s+/g, ' ').trim(); }

function vjParseJob(text){
  const t = vjNorm(text);
  if(/clean(ing)?\s*(and|&|n)\s*re-?fill/.test(t) || /\bre-?fill\b/.test(t)) return 'Clean & refill';
  if(/\bdrain/.test(t)) return 'Pool drain';
  if(/filter\s*clean/.test(t)) return 'Filter clean';
  if(/work\s*order/.test(t)) return 'Work order';
  if(/\btask\b/.test(t)) return 'Task';
  return '';
}

// The date said, or '' if none. A weekday is the next one coming (not today).
// A date said that has just gone by (within about six weeks) is that date, not the same date next year or next
// month: "the 14th of December" on the 16th is the 14th (Dec 16)
// The year when one is said: "next December" in December is next year's; "next year"; a 4-digit year
function vjSaidYear(t, monthIdx, base){
  const cy = base.getFullYear(), cm = base.getMonth();
  const m3 = VJ_MONTHS[monthIdx].slice(0, 3);
  const ym = /\b(20\d\d)\b/.exec(t); if(ym) return +ym[1];
  if(new RegExp('\\bnext\\s+' + m3).test(t)) return monthIdx <= cm ? cy + 1 : cy;
  if(new RegExp('\\bthis\\s+' + m3).test(t)) return cy;
  if(/\bnext\s+year\b/.test(t)) return cy + 1;
  return 0;
}

function vjRecentPast(iso, today){
  return (new Date(today + 'T12:00:00') - new Date(iso + 'T12:00:00')) / 86400000 <= 45;
}

function vjParseDay(text, from){
  const t = vjNorm(text);
  const today = from || todayDateStr();
  const base = new Date(today + 'T12:00:00');
  if(/\btoday\b/.test(t)) return today;
  if(/\btomorrow\b/.test(t)) return vjAddDays(today, 1);
  // "the 24th of December", "24 december" (Dec 13)
  const df = VJ_MONTHS.findIndex(m => new RegExp('\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:(?:next|this)\\s+)?' + m.slice(0, 3) + '[a-z]*\\b').test(t));
  if(df !== -1){
    const day = +new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:(?:next|this)\\s+)?' + VJ_MONTHS[df].slice(0, 3) + '[a-z]*\\b').exec(t)[1];
    const fy = vjSaidYear(t, df, base);
    let d = new Date(fy || base.getFullYear(), df, day, 12);
    if(!fy && vjIso(d) < today && !vjRecentPast(vjIso(d), today)) d = new Date(base.getFullYear() + 1, df, day, 12);
    if(d.getMonth() === df) return vjIso(d);
  }
  const mi = VJ_MONTHS.findIndex(m => new RegExp('\\b(?:(?:next|this)\\s+)?' + m.slice(0, 3) + '[a-z]*\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b').test(t));
  if(mi !== -1){
    const day = +new RegExp('\\b' + VJ_MONTHS[mi].slice(0, 3) + '[a-z]*\\.?\\s+(\\d{1,2})').exec(t)[1];
    const fy = vjSaidYear(t, mi, base);
    let y = fy || base.getFullYear(); let d = new Date(y, mi, day, 12);
    if(!fy && vjIso(d) < today && !vjRecentPast(vjIso(d), today)) d = new Date(y + 1, mi, day, 12);
    if(d.getMonth() === mi) return vjIso(d);
  }
  const sl = /\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/.exec(t);
  if(sl){
    let y = sl[3] ? +sl[3] : base.getFullYear(); if(y < 100) y += 2000;
    let d = new Date(y, +sl[1] - 1, +sl[2], 12);
    if(!sl[3] && vjIso(d) < today && !vjRecentPast(vjIso(d), today)) d = new Date(y + 1, +sl[1] - 1, +sl[2], 12);
    if(d.getMonth() === +sl[1] - 1) return vjIso(d);
  }
  // A weekday on its own is that day this week (Sunday to Saturday); "next Tuesday" or "Tuesday of next week" is the
  // same day in the following week (Dec 14)
  const wi = VJ_WEEKDAYS.findIndex(w => new RegExp('\\b' + w + '\\b').test(t));
  if(wi !== -1){
    const nextWk = new RegExp('\\bnext\\s+' + VJ_WEEKDAYS[wi] + '\\b').test(t) || /\bnext\s+week\b/.test(t);
    return vjAddDays(vjAddDays(today, -base.getDay()), (nextWk ? 7 : 0) + wi);
  }
  const ord = /\b(?:the\s+)?(\d{1,2})(?:st|nd|rd|th)\b/.exec(t);
  if(ord){
    const day = +ord[1];
    for(let i = 0; i < 3; i++){
      const d = new Date(base.getFullYear(), base.getMonth() + i, day, 12);
      if(d.getDate() === day) return vjIso(d);   // no month said: this month, even if it has gone by (Dec 16)
    }
  }
  return '';
}

// Every day said, in the order said: "move the job on December 21st ... put it on the 24th of December" (Dec 13)
function vjAllDays(text){
  const t = vjNorm(text), mons = VJ_MONTHS.map(m => m.slice(0, 3)).join('|');
  const re = new RegExp('\\b(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:(?:next|this)\\s+)?(?:' + mons + ')[a-z]*(?:\\s+20\\d\\d)?\\b|\\b(?:(?:next|this)\\s+)?(?:' + mons + ')[a-z]*\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?\\b|\\b(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th)\\b|\\b(?:(?:next|this)\\s+)?(?:today|tomorrow|' + VJ_WEEKDAYS.join('|') + ')\\b', 'g');
  const out = []; let m;
  while((m = re.exec(t))){ const d = vjParseDay(m[0]); if(d) out.push(d); }
  return out;
}

// A customer's surname and first name, whether kept as "Chen, Amy" or "Amy Chen"
function vjNameParts(c){
  const raw = String(c && c.name || '').trim();
  if(raw.indexOf(',') !== -1){ const [a, b] = raw.split(',', 2); return {sur: vjNorm(a), given: vjNorm(b).split(' ')[0] || ''}; }
  const w = vjNorm(raw).split(' ').filter(Boolean);
  return {sur: w.length > 1 ? w[w.length - 1] : '', given: w[0] || ''};
}

// The name said, one or two words: what follows "for", "customer", "named" or "called", leaving out job words,
// days and the like (Dec 16)
function vjNameWords(text){
  const stop = ' a an the on at in to by of and or with that this next tomorrow today check clean replace fix repair inspect test install drain service call pick drop bring change look see do make add create schedule new task work order filter pool refill salt chlorine heater pump filter leak cleaning details detail notes note every until till through ';
  const t = String(text || '').toLowerCase().replace(/[^a-z'\-,\s]/g, ' ');
  const m = /\b(?:for|customer|named|called)\s+([a-z][a-z'-]*)(?:\s+([a-z][a-z'-]*))?/.exec(t);
  if(!m) return [];
  const bad = w => !w || stop.indexOf(' ' + w + ' ') !== -1 || VJ_WEEKDAYS.concat(VJ_MONTHS).some(d => d.indexOf(w) === 0 && w.length >= 3);
  const out = [];
  if(!bad(m[1]) && !vjMatchTech(m[1], true)) out.push(m[1]); else return [];
  if(m[2] && !bad(m[2])) out.push(m[2]);
  return out;
}
function vjWordHits(c, w){
  const pr = vjNameParts(c), k = vjSound(w);
  const same = x => !!x && (x === w || (k.length >= 3 && vjSound(x) === k));
  return {g: same(pr.given), s: same(pr.sur)};
}
// Two names said and no customer has both, but some have one: those are what it understood
function vjPartialNames(text){
  const words = vjNameWords(text);
  if(words.length < 2) return [];
  const list = awcCustomers();
  const hit = list.map(c => {
    const a = vjWordHits(c, words[0]), b = vjWordHits(c, words[1]);
    return {c, both: (a.g && b.s) || (a.s && b.g), any: a.g || a.s || b.g || b.s};
  });
  if(hit.some(x => x.both)) return [];
  return hit.filter(x => x.any).map(x => x.c.id);
}

// ids of the customers named. A full name, or first and last; only a last name
// counts when it is the only one that fits.
function vjMatchCustomers(text){
  const t = ' ' + vjNorm(text) + ' ';
  const list = awcCustomers();
  const found = [];
  const scored = list.map(c => {
    const raw = String(c.name || '');
    const nm = vjNorm(raw), dn = vjNorm(vjCustName(c));
    const parts = vjNameParts(c);
    let score = 0;
    if(nm && t.indexOf(' ' + nm + ' ') !== -1) score = 3;
    else if(dn && t.indexOf(' ' + dn + ' ') !== -1) score = 3;
    else if(parts.sur && parts.given && t.indexOf(' ' + parts.given + ' ') !== -1 && t.indexOf(' ' + parts.sur + ' ') !== -1) score = 3;
    else if(parts.sur && t.indexOf(' ' + parts.sur + ' ') !== -1) score = 1;
    return {c, score, len: nm.length};
  }).filter(x => x.score);
  const full = scored.filter(x => x.score === 3).sort((a, b) => b.len - a.len);
  // A longer name swallows a shorter one that sits inside it ("Ann Chan" in "Joann Chan")
  full.forEach(x => { if(!found.some(f => f.len > x.len && vjNorm(f.c.name).indexOf(vjNorm(x.c.name)) !== -1)) found.push(x); });
  if(found.length) return found.map(x => x.c.id);
  // Two names said and only one of them fits: not a match, it is asked about (Dec 16)
  if(vjPartialNames(text).length) return [];
  const last = scored.filter(x => x.score === 1);
  return last.length === 1 ? [last[0].c.id] : [];
}

// Names that could mean more than one customer: two customers with the same name, a last name shared by
// several, or a word that only sounds like a name. Each group is asked about (Dec 15)
function vjSound(w){
  w = String(w || '').toLowerCase().replace(/[^a-z]/g, '');
  if(w.length < 3) return '';
  w = w.replace(/ph/g, 'f').replace(/gh/g, '').replace(/ck/g, 'k').replace(/c(?=[eiy])/g, 's').replace(/[cq]/g, 'k').replace(/z/g, 's').replace(/x/g, 'ks').replace(/[hw]/g, '');
  const k = w.charAt(0) + w.slice(1).replace(/[aeiouy]/g, '');
  return k.replace(/(.)\1+/g, '$1');
}
function vjMatchAmbig(text){
  const t = ' ' + vjNorm(text) + ' ';
  const list = awcCustomers();
  const groups = [], similar = [];
  const full = {}, last = {};
  let anyFull = false;
  list.forEach(c => {
    const nm = vjNorm(c.name), dn = vjNorm(vjCustName(c)), pr = vjNameParts(c);
    const isFull = (nm && t.indexOf(' ' + nm + ' ') !== -1) || (dn && t.indexOf(' ' + dn + ' ') !== -1) || (pr.sur && pr.given && t.indexOf(' ' + pr.given + ' ') !== -1 && t.indexOf(' ' + pr.sur + ' ') !== -1);
    if(isFull){ anyFull = true; (full[nm] = full[nm] || []).push(c.id); }
    else if(pr.sur && t.indexOf(' ' + pr.sur + ' ') !== -1) (last[pr.sur] = last[pr.sur] || []).push(c.id);
  });
  Object.keys(full).forEach(k => { if(full[k].length > 1) groups.push(full[k]); });
  if(!anyFull) Object.keys(last).forEach(k => { if(last[k].length > 1) groups.push(last[k]); });
  const partial = (!anyFull && !groups.length) ? vjPartialNames(text) : [];
  if(!anyFull && !Object.keys(last).length || (partial.length && !anyFull)){
    if(partial.length) return {groups, similar: [], partial};
    const tech = {}; vjTechs().forEach(x => String(x.name || '').split(' ').forEach(w => { tech[vjNorm(w)] = 1; }));
    const skip = ' create make add schedule new work order task filter clean pool drain refill tomorrow today next week this for the and with on to at please customer ';
    const words = vjNorm(text).split(' ').filter(w => w.length >= 3 && skip.indexOf(' ' + w + ' ') === -1 && !tech[w] && !/^\d/.test(w) && !VJ_WEEKDAYS.concat(VJ_MONTHS).some(d => d.indexOf(w) === 0));
    const keys = words.map(vjSound).filter(k => k.length >= 3);
    if(keys.length){
      list.forEach(c => {
        const pr = vjNameParts(c);
        const names = [pr.sur, pr.given].filter(Boolean).map(vjSound);
        if(names.some(k => k.length >= 3 && keys.indexOf(k) !== -1)) similar.push(c.id);
      });
    }
  }
  return {groups, similar, partial: []};
}

// A technician said by name. all=true: also returns null for "none found"
function vjMatchTech(text, strict){
  const t = ' ' + vjNorm(text) + ' ';
  const techs = vjTechs();
  const hit = techs.filter(x => { const n = vjNorm(x.name); const f = n.split(' ')[0]; return n && (t.indexOf(' ' + n + ' ') !== -1 || (f && t.indexOf(' ' + f + ' ') !== -1)); });
  if(hit.length === 1) return String(hit[0].id);
  return strict ? null : '';
}

// A technician's first or last name, or one that sounds like it, anywhere in what was said; a word that belongs to a
// customer named in it doesn't count. '' when none or more than one.
function vjTechAnywhere(text, customerIds){
  const words = vjNorm(String(text || '').replace(/['\u2019]s\b/gi, '')).split(' ').filter(Boolean);
  const own = {};
  (customerIds || []).forEach(id => { const c = acalCust(id); if(c) vjNorm(c.name || '').split(' ').forEach(w => { if(w) own[w] = true; }); });
  const hit = {};
  vjTechs().forEach(tc => {
    const parts = vjNorm(tc.name || '').split(' ').filter(Boolean);
    parts.forEach((pt, i) => {
      if(i > 0 && parts.length > 1 && !words.length) return;
      words.forEach(w => {
        if(own[w] || w.length < 3) return;
        if(w === pt || (w.length >= 4 && pt.length >= 4 && vjSound(w) === vjSound(pt))) hit[String(tc.id)] = true;
      });
    });
  });
  const ids = Object.keys(hit);
  return ids.length === 1 ? ids[0] : '';
}

function vjParseRepeat(text){
  const t = vjNorm(text);
  if(/\b(just once|only once|one time|once|doesn t repeat|no repeat)\b/.test(t)) return {RepeatKey: 'none'};
  const words = {one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12};
  let m = /\bevery\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(week|day)s?\b/.exec(t);
  if(m){
    const n = words[m[1]] || +m[1], u = m[2] + 's';
    if(u === 'weeks' && n >= 1 && n <= 4) return {RepeatKey: String(n)};
    return {RepeatKey: 'custom', Every: Math.max(1, Math.min(n, u === 'days' ? 365 : 52)), Unit: u};
  }
  if(/\bevery other week\b|\bbi-?weekly\b|\bevery two weeks\b/.test(t)) return {RepeatKey: '2'};
  if(/\bevery week\b|\bweekly\b|\beach week\b/.test(t)) return {RepeatKey: '1'};
  if(/\bevery day\b|\bdaily\b/.test(t)) return {RepeatKey: 'custom', Every: 1, Unit: 'days'};
  return null;
}

// Cleaning day: 0 same day, else days after the drain; null if not understood
function vjParseCleaning(text){
  const t = vjNorm(text);
  if(/same day|no overnight|not overnight|right away/.test(t)) return 0;
  const words = {one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, next: 1, second: 2, third: 3, fourth: 4, fifth: 5};
  const m = /\b(\d+|one|two|three|four|five|six|seven|next|second|third|fourth|fifth)\s*(?:st|nd|rd|th)?\s*days?\b/.exec(t) || /\b(next|second|third|fourth|fifth)\s+day\b/.exec(t);
  if(m){ const n = words[m[1]] || +m[1]; if(n >= 1 && n <= 30) return n; }
  return null;
}

// Line items said: "two filter cartridges, one hour of labor and a heater igniter"
// Is this text a customer's name rather than something to put on a line? Whole text only, and never when it
// is exactly a product on the list (Dec 16)
function vjLooksLikeCustomer(text){
  const words = vjNorm(text).split(' ').filter(w => w.length > 1 && w !== 'mr' && w !== 'mrs' && w !== 'ms' && w !== 'dr');
  if(!words.length || words.length > 3) return null;
  const typed = vjNorm(text);
  if((lsGet('productsServices') || []).some(x => x && vjNorm(x.name) === typed)) return null;
  const keys = words.map(vjSound);
  return awcCustomers().find(c => {
    const pr = vjNameParts(c);
    const toks = [pr.given, pr.sur].filter(Boolean).map(vjNorm);
    if(!toks.length) return false;
    if(words.every(w => toks.indexOf(w) !== -1)) return true;
    return words.length === 1 && keys[0].length >= 3 && toks.some(x => vjSound(x) === keys[0]);
  }) || null;
}

function vjParseLines(text){
  const nums = {a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10};
  const prods = (lsGet('productsServices') || []).filter(p => p && p.name);
  const out = [];
  String(text || '').split(/,|\band\b|\bplus\b|;/i).map(s => s.trim()).filter(Boolean).forEach(piece=>{
    let p = vjNorm(piece), qty = 1;
    const m = /^(\d+(?:\.\d+)?|a|an|one|two|three|four|five|six|seven|eight|nine|ten)\s+(.*)$/.exec(p);
    if(m){ qty = nums[m[1]] || parseFloat(m[1]) || 1; p = m[2]; }
    p = p.replace(/^(hours?|hrs?)\s+(of\s+)?/, 'labor ').replace(/\bof\b/g, ' ').replace(/\s+/g, ' ').trim();
    if(!p) return;
    if(vjLooksLikeCustomer(p)) return;   // a customer's name is never a line item
    const stem = w => w.replace(/(es|s)$/, '');
    const pt = p.split(' ').map(stem);
    let best = null, bestScore = 0;
    prods.forEach(x=>{
      const xt = vjNorm(x.name).split(' ').map(stem).filter(w => w.length > 1);
      const common = pt.filter(w => xt.indexOf(w) !== -1).length;
      const score = common / Math.max(xt.length, pt.length);
      if(common && score > bestScore){ best = x; bestScore = score; }
    });
    if(best && bestScore >= 0.5) out.push({description: best.name, qty: qty, price: best.price == null ? '' : best.price});
    // Anything that is not a product or service on the list is left out, not added as text (Dec 14)
  });
  return out;
}

// Everything said at once in the bar. Never guesses: what isn't understood stays blank.
function vjParseSaid(text, forced){
  const raw = String(text || '').trim();
  const out = {job: vjParseJob(raw), customers: forced || vjMatchCustomers(raw), day: vjParseDay(raw), tech: '', repeat: null, until: '', title: '', details: '', notes: '', lines: [], cleaning: null};
  // A technician follows "for", "to", "with" or "technician"
  const afterFor = [];
  const re = /\b(?:for|to|with|technician|assigned to|assign to)\s+([a-z][a-z'-]*(?:\s+[a-z][a-z'-]*)?)/ig; let mm;
  while((mm = re.exec(raw))) afterFor.push(mm[1]);
  for(let i = 0; i < afterFor.length && !out.tech; i++){ const t = vjMatchTech(afterFor[i], true); if(t) out.tech = t; }
  // Said anywhere else ("Mike's route", "have Dana do it", a name that sounds like one): still a technician (Dec 16)
  if(!out.tech) out.tech = vjTechAnywhere(raw, out.customers);
  out.repeat = vjParseRepeat(raw);
  const um = /\b(?:until|through|till|ending)\s+(.*)$/i.exec(raw);
  if(um) out.until = vjParseDay(um[1]);
  if(out.job === 'Pool drain'){ out.cleaning = vjParseCleaning(raw); out.leaveEmpty = /\b(leave|leaving|left)\s+(it\s+|the pool\s+)?empty\b/i.test(raw); }
  if(out.job === 'Task' || out.job === 'Work order' || out.job === 'Clean & refill'){
    // What is left after the job, customer, day and technician: details/notes after their word
    let rest = raw.replace(/\b(?:create|make|add|schedule|set up|new)\b/ig, ' ').replace(/\b(?:a|an|the)\s+(?:new\s+)?(?:task|work order|clean(?:ing)?\s*(?:and|&|n)\s*re-?fill)\b/ig, ' ');
    out.customers.forEach(id => {
      const c = acalCust(id); if(!c) return;
      const esc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pr = vjNameParts(c);
      [vjCustName(c), String(c.name || '').replace(',', ' ')].forEach(n => { if(n.trim()) rest = rest.replace(new RegExp('\\b' + esc(n.trim()).replace(/\s+/g, '\\s+') + '\\b', 'ig'), ' '); });
      if(pr.sur && pr.given) rest = rest.replace(new RegExp('\\b' + esc(pr.given) + '\\s+' + esc(pr.sur) + '\\b|\\b' + esc(pr.sur) + '\\s+' + esc(pr.given) + '\\b', 'ig'), ' ');
      // The surname alone ("for Ortiz", "Ortiz's", "Mr. Ortiz") is how a customer is usually said (Dec 14)
      if(pr.sur) rest = rest.replace(new RegExp('(?:\\b(?:mr|mrs|ms|miss|dr)\\.?\\s+)?\\b' + esc(pr.sur) + "\\b(?:['\u2019]s)?", 'ig'), ' ');
    });
    rest = rest.replace(/\b(?:for|to|with)\s+[a-z]+(?:\s+[a-z]+)?\s*(?=,|$|\bdetails?\b|\bnotes?\b)/ig, ' ');
    rest = vjStripDays(rest);
    rest = rest.replace(/\b(?:every|until|till|through)\b.*?(?=,|\bdetails?\b|\bnotes?\b|$)/ig, ' ');
    const field = out.job === 'Work order' ? 'notes' : 'details';
    const split = /\b(?:details?|notes?)\b[:,]?\s*/i.exec(rest);
    let main = rest, tail = '';
    if(split){ main = rest.slice(0, split.index); tail = rest.slice(split.index + split[0].length); }
    main = main.replace(/^[\s,.:-]+|[\s,.:-]+$/g, '').replace(/^(?:(?:for|to|with|on)\s*[,.]?\s*)+/i, '').replace(/^[\s,.:-]+/, '').replace(/^(?:called|to|that says|saying)\s+/i, '').replace(/\s+/g, ' ');
    // The technician's name left over after "for": drop it
    vjTechs().forEach(t => { const f = String(t.name || '').split(' ')[0]; if(f) main = main.replace(new RegExp('\\b(?:for|to|with)\\s+' + f + '\\b', 'ig'), ' '); });
    main = main.replace(/^[\s,.:-]+|[\s,.:-]+$/g, '').replace(/\s+/g, ' ');
    if(out.job === 'Task') out.title = main ? main.charAt(0).toUpperCase() + main.slice(1) : '';
    if(out.job === 'Work order') out.lines = main ? vjParseLines(main) : [];
    if(field !== 'notes') out[field] = tail.trim() ? noteMicTidy(tail.trim()) : '';
    if(out.job === 'Clean & refill' && main && !tail) out.details = noteMicTidy(main);
  }
  return out;
}

// The day said is the day of the job, not part of what the job says: "on December 18th", "the 18th of December",
// "12/18", "next Tuesday", "tomorrow" come out of the task or line text (Dec 14)
function vjStripDays(text){
  const mons = VJ_MONTHS.map(m => m.slice(0, 3)).join('|');
  const lead = '(?:\\b(?:on|for|by|due|this|next|the)\\s+)*';
  const re = new RegExp(lead + '(?:\\b\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?(?:(?:next|this)\\s+)?(?:' + mons + ')[a-z]*(?:\\s+20\\d\\d)?\\b|\\b(?:(?:next|this)\\s+)?(?:' + mons + ')[a-z]*\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\b\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?\\b|\\b\\d{1,2}(?:st|nd|rd|th)\\b|\\b(?:today|tomorrow|' + VJ_WEEKDAYS.join('|') + ')\\b)', 'ig');
  return String(text || '').replace(/\b(?:of\s+)?(?:next|this)\s+week\b/ig, ' ').replace(re, ' ').replace(/\s+/g, ' ');
}

// Which of several customers did you mean? Asks one group at a time, then carries on (Dec 15)
function vjAskWhich(text, asks, picked){
  const a = asks[picked.length];
  const c1 = a.ids.map(id => acalCust(id)).filter(Boolean);
  const body = vjHead('Which customer?')
    + '<p class="vc-line">' + (a.partial ? 'You said “' + acalEsc(text) + '”. Only part of the name matches these:' : a.similar ? 'Heard “' + acalEsc(text) + '”. These sound close:' : 'You said “' + acalEsc(text) + '”. More than one customer fits:') + '</p>'
    + '<div class="vc-list vc-scroll" id="vcCl">' + c1.map(c => '<button type="button" data-v="' + acalEsc(c.id) + '">' + acalEsc(vjCustName(c)) + '<small>' + acalEsc((c.address || 'No address on file') + (c.technicianId ? ' · ' + acalTechName(c.technicianId) : '')) + '</small></button>').join('')
    + (a.similar ? '<button type="button" data-v="">None of these<small>Carry on without a customer</small></button>' : '') + '</div>'
    + '<div class="btn-row" style="display:flex;margin-top:14px;"><button class="btn btn-ghost" type="button" id="vcCancel">Cancel</button></div>';
  const o = vjBox(body);
  o.querySelector('#vcCancel').onclick = ()=> o.remove();
  o.querySelectorAll('#vcCl button').forEach(b => b.onclick = ()=>{
    const next = picked.concat([b.dataset.v]);
    if(next.length < asks.length) vjAskWhich(text, asks, next); else vjOpenSaid(text, true, next, asks);
  });
}

function vjOpenSaid(text, noChange, picked, asks){
  // "Move Chuck's drain to the 14th" / "delete Chuck's drain": an upcoming job already there (Dec 13)
  if(!noChange){ const ch = vjParseChange(text); if(ch) return vjChangeOpen(text, ch); }
  let forced;
  if(!picked){
    const am = vjMatchAmbig(text);
    const list = am.groups.map(g => ({ids: g})).concat(am.partial && am.partial.length ? [{ids: am.partial, similar: true, partial: true}] : []).concat(am.similar.length ? [{ids: am.similar, similar: true}] : []);
    if(list.length){ vjAskWhich(text, list, []); return; }
  } else {
    const tied = []; asks.forEach(a => { if(!a.similar || a.partial) a.ids.forEach(id => tied.push(id)); });
    forced = vjMatchCustomers(text).filter(id => tied.indexOf(id) === -1);
    picked.forEach(id => { if(id && forced.indexOf(id) === -1) forced.push(id); });
  }
  const p = vjParseSaid(text, forced);
  const prev = {Day: p.day, Technician: p.tech, Customers: p.customers, Customer: p.customers[0] || ''};
  let st = vjInit(p.job || '', prev);
  vjState.rp = null; vjState.st = st; vjState.said = text; vjState.manual = false; vjState.spoken = null; vjState.lf = null; vjState.fillMsg = '';
  if(p.job && p.job !== 'Pool drain' && p.job !== 'Filter clean'){
    if(p.tech) st.techAuto = false;
    else if(st.Customer) vjAutofill(st.Customer);
    vjState.spoken = null;
  }
  if(p.job === 'Pool drain' && p.leaveEmpty){ st.ovTouched = true; st.LeaveEmpty = true; st.Overnight = false; }
  else if(p.job === 'Pool drain' && p.cleaning !== null){ st.ovTouched = true; if(p.cleaning === 0) st.Overnight = false; else { st.Overnight = true; st.Days = p.cleaning; } }
  if(p.repeat && st.RepeatKey !== undefined) Object.assign(st, p.repeat);
  if(p.until && st.Until !== undefined && st.RepeatKey !== 'none') st.Until = p.until;
  if(p.title) st.Title = p.title;
  if(p.details) st.Details = p.details;
  // The voice never fills in Notes: only its own microphone or typing does (Dec 16)
  if(p.lines.length && st.Lines) st.Lines = p.lines;
  if(!p.job) showToast('Didn’t catch the job — choose it below');
  vjSummary(null);
}

// ----- opened from + Job: blank, with the day already set -----
function vjOpenManual(job, iso){
  vjStopListening();
  vjState.st = vjInit(job, {Day: iso});
  vjState.rp = null; vjState.manual = true; vjState.said = ''; vjState.spoken = null; vjState.lf = null; vjState.fillMsg = '';
  vjSummary(null);
}

// ----- making the job -----
async function vjCreate(o){
  const st = vjState.st;
  const btn = o.querySelector('#vcOk');
  if(btn.dataset.busy) return;
  btn.dataset.busy = '1'; btn.textContent = 'Creating…';
  const fail = msg=>{ delete btn.dataset.busy; btn.textContent = 'Create job'; if(msg) showToast(msg); };
  // One job for the day, then a copy on each extra day chosen under "Also on" (Dec 18)
  const main = st.Day, today = todayDateStr();
  const days = [main].concat((st.AlsoOn || []).filter(d => d && d !== main && d >= today).sort());
  let first = '';
  for(let i = 0; i < days.length; i++){
    st.Day = days[i];
    const msg = await vjCreateDay(o, fail);
    if(!msg){
      // Stopped part way: what was made stays, and a second try carries on from this day without doubling any
      if(i > 0){ st.Day = days[i]; st.AlsoOn = days.slice(i + 1); try{ acalDraw(); renderHomeList(); }catch(e){} showToast(i + ' of ' + days.length + ' days made. Try again for the rest'); }
      else st.Day = main;
      return;
    }
    if(!first) first = msg;
  }
  st.Day = main;
  vjDone(o, first + (days.length > 1 ? ' and ' + (days.length - 1) + (days.length === 2 ? ' more day' : ' more days') : ''));
}

// Makes the job for the day now in st.Day. Gives back what to tell the person, or '' if it didn't go through
async function vjCreateDay(o, fail){
  const st = vjState.st;
  try{
    const iso = st.Day;
    try{ const picked = (st.Customers || [st.Customer]).map(id => acalCust(id)).filter(Boolean); if(typeof giveNameOnlyTech === 'function') giveNameOnlyTech(picked, st.Technician); }catch(e){ weirProblem('vjCreate', e); }
    if(st.Job === 'Filter clean' || st.Job === 'Pool drain'){
      const ids = st.Customers.slice();
      const tech = st.Technician;
      const place = vjState.rp ? vjState.rp.value() : undefined;   // only for one customer, and only if chosen
      const noTech = !tech ? ids.filter(id => !((acalCust(id) || {}).technicianId)) : [];
      if(noTech.length) return fail((noTech.length === 1 ? vjCustName(acalCust(noTech[0])) + ' has' : 'Some have') + ' no technician of their own. Choose one.');
      if(tech) giveNameOnlyTech(ids.map(id => acalCust(id)), tech);
      // The office's latest first, so nothing it just changed is lost
      await acalFetchOffice(true);   // no signal is fine: it goes to the office with the next sync (Dec 15)
      const ok = st.Job === 'Filter clean'
        ? await acalAddFilterCleans(iso, ids, tech, !!st.Photo, !!st.Email, place)
        : await acalAddDrains(iso, ids, tech, !!st.Photo, place, !!st.Email, st.ovTouched || st.LeaveEmpty ? {overnight: !!st.Overnight && !st.LeaveEmpty, cleanDays: Number(st.Days) || 1, leaveEmpty: !!st.LeaveEmpty} : null);
      if(!ok) return fail('That didn’t reach the office — try again when you have signal');
      return (ids.length === 1 ? vjCustName(acalCust(ids[0])) + '’s ' : ids.length + ' ') + (st.Job === 'Filter clean' ? (ids.length === 1 ? 'filter clean' : 'filter cleans') : (ids.length === 1 ? 'drain' : 'drains')) + ' added to the route for ' + vjDayLabel(iso);
    }
    if(st.Job === 'Task' || st.Job === 'Clean & refill'){ if(!vjSaveTask(st)) return fail(); }
    else if(st.Job === 'Work order'){ if(!vjSaveWorkOrder(st)) return fail(); }
    return (st.Job === 'Work order' ? 'Work order' : st.Job) + ' added to ' + acalTechName(st.Technician) + '’s route for ' + vjDayLabel(iso);
  }catch(e){
    weirProblem('vjCreate', e);
    fail('Could not create it — nothing was changed');
  }
}

function vjDone(o, msg){
  vjStopListening();
  o.remove();
  vjState.st = null;
  try{ acalDraw(); }catch(e){}
  try{ renderHomeList(); }catch(e){}
  showToast(msg);
}

// Dates a task repeats on, the same way the Task form works them out
function vjTaskDates(date, st){
  let everyDays = 0;
  if(st.RepeatKey === 'custom') everyDays = st.Unit === 'days' ? Math.max(1, Math.min(365, st.Every)) : Math.max(1, Math.min(52, st.Every)) * 7;
  else if(st.RepeatKey && st.RepeatKey !== 'none') everyDays = (parseInt(st.RepeatKey, 10) || 1) * 7;
  const dates = [date];
  if(everyDays > 0){
    const stop = st.Until ? new Date(st.Until + 'T12:00:00').getTime() : null;
    let d = new Date(date + 'T12:00:00');
    const horizon = stop || (d.getTime() + 365 * 86400000);
    for(let i = 0; i < 400; i++){
      d = new Date(d.getTime() + everyDays * 86400000);
      if(d.getTime() > horizon) break;
      dates.push(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10));
    }
  }
  return {dates, everyDays};
}

function vjSaveTask(st){
  const isRefill = st.Job === 'Clean & refill';
  const customerIds = st.Customer && st.Customer !== 'none' ? [String(st.Customer)] : [];
  const techId = st.Technician;
  giveNameOnlyTech(customerIds.map(id => acalCust(id)), techId);
  const place = vjState.rp ? vjState.rp.value() : undefined;
  const {dates, everyDays} = isRefill ? {dates: [st.Day], everyDays: 0} : vjTaskDates(st.Day, st);
  const list = (lsGet('tasks') || []).slice();
  const made = [];
  const series = everyDays > 0 ? 'series_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7) : '';
  dates.forEach(dt=>{
    const t = {
      id: isRefill && st.Follows ? 'task_refill_' + st.Follows : awcNewId('task_'),
      title: isRefill ? 'Clean & refill' : String(st.Title || '').trim(),
      details: String(st.Details || '').trim(),
      technicianId: techId, date: dt, customerIds: customerIds,
      everyWeeks: everyDays && everyDays % 7 === 0 ? everyDays / 7 : 0, everyDays: everyDays,
      seriesId: series, taskGroupId: '',
      photoRequired: !!st.Photo, videoRequired: !!st.Video, emailCustomer: !!st.Email,
      done: false, createdAt: new Date().toISOString()
    };
    if(isRefill && st.Follows) t.refillOf = st.Follows;
    if(place !== undefined) t.placeAfter = place;
    list.push(t); made.push(t.id);
  });
  // Queued first, so sync never sends half a task
  made.forEach(id => queueOfficeWork('task', id, false));
  if(!lsSet('tasks', list)){ showToast('Could not save — the phone is full'); return false; }
  try{ if(typeof tasks !== 'undefined') tasks = list; }catch(e){ weirProblem('vjSaveTask', e); }
  fieldNoteLocalChange();
  return true;
}

function vjSaveWorkOrder(st){
  const customer = acalCust(st.Customer);
  if(!customer) return false;
  const validItems = st.Lines.filter(it => it.description && String(it.description).trim())
    .map(it => ({description: String(it.description).trim(), qty: it.qty, price: it.price}));
  const techId = st.Technician;
  giveNameOnlyTech([customer], techId);
  const dates = appWorkOrderDates(st.Day, st.RepeatKey === 'none' ? 'none' : (st.RepeatKey === 'custom' ? 'custom' : ({'1': 'weekly', '2': 'biweekly', '3': 'triweekly', '4': 'fourweekly'}[st.RepeatKey] || 'none')),
    st.Every, st.Unit).filter((d, i) => i === 0 || !st.Until || d <= st.Until);
  const place = vjState.rp ? vjState.rp.value() : undefined;
  const jobs = (lsGet('scheduledWorkOrders') || []).slice();
  const made = [];
  const woId = 'wo_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  const woNumber = awcNextWorkOrderNumber();
  lsSet('workOrderCounter', woNumber);
  dates.forEach(d=>{
    const job = {
      id: 'woJob_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      workOrderId: woId, workOrderNumber: woNumber, customerId: customer.id, technicianId: techId, date: d,
      title: validItems.map(i => i.description).join(', '), lineItems: validItems,
      notes: String(st.Notes || '').trim(),
      photoRequired: !!st.Photo, videoRequired: !!st.Video, emailCustomer: !!st.Email, emailPrices: !!st.Prices,
      status: 'scheduled', madeOnPhone: true
    };
    if(place !== undefined) job.placeAfter = place;
    jobs.push(job); made.push(job.id);
  });
  if(!lsSet('scheduledWorkOrders', jobs)){ showToast('Could not save — the phone is full'); return false; }
  made.forEach(id => queueOfficeWork('work_order', id, false));
  queueSetupSend('workOrderCounter');
  fieldNoteLocalChange();
  return true;
}

// ----- the bar on the calendar page -----
function vjSyncBar(){
  const bar = document.getElementById('voiceBar'); if(!bar) return;
  const card = document.getElementById('appCalCard');
  const on = !!(card && card.style.display === 'block' && card.offsetParent !== null);
  bar.style.display = on ? 'block' : 'none';
  document.body.classList.toggle('has-voice-bar', on);
  document.body.classList.toggle('vc-open', !!document.getElementById('vcOverlay'));
  if(!on && bar.classList.contains('listening')) vjStopListening();
}

// ----- where in the route (single customer) -----
function vjRouteTech(){
  const st = vjState.st;
  if(st.Technician) return st.Technician;
  const one = st.Customers && st.Customers.length === 1 ? acalCust(st.Customers[0]) : null;
  return one && one.technicianId ? String(one.technicianId) : '';
}
function vjRouteCustIds(){
  const st = vjState.st;
  if(st.Customers) return st.Customers.slice();
  return st.Customer && st.Customer !== 'none' ? [st.Customer] : [];
}
function vjRouteHost(){
  const st = vjState.st;
  if(!st.Job || !st.Day || !vjRouteTech() || vjRouteCustIds().length > 1) return '';
  return '<div id="vcRoutePlace" class="vc-route" style="margin:2px 0 12px;"></div>';
}
function vjRouteDraw(){
  const st = vjState.st;
  const host = document.getElementById('vcRoutePlace');
  if(!host) return;
  const icon = {'Work order': '🛠', 'Task': '📋', 'Clean & refill': '💧', 'Pool drain': '💧', 'Filter clean': '🧽'}[st.Job] || '';
  if(!vjState.rp) vjState.rp = makeRoutePlace({host: 'vcRoutePlace', active: ()=> !!document.getElementById('vcRoutePlace'),
    date: ()=> vjState.st.Day, techIds: ()=> vjRouteTech() ? [vjRouteTech()] : [], customerIds: vjRouteCustIds,
    label: ()=> icon + ' ' + vjState.st.Job + (vjRouteCustIds().length === 1 ? ' · ' + vjCustName(acalCust(vjRouteCustIds()[0])) : ''),
    stopsFor: (t, i) => appRouteStopsFor(t, i, null), techName: id => acalTechName(id), nameOf: c => c.name || ''});
  vjState.rp.refresh();
}

// ----- changing and deleting jobs already on the calendar (Dec 13) -----

// Every job from today on, as the calendar day window builds it: its day, kind, customer, move settings and bin
function vjJobsUpcoming(withPast){
  const keepSel = acalSel, keepTech = acalTech, keepMenu = acalJobMenu;
  const out = [];
  try{
    acalTech = ''; acalJobMenu = false;
    const by = acalOnDays(), today = todayDateStr();
    acalReg = out;
    Object.keys(by).filter(d => withPast || d >= today).sort().forEach(d=>{ acalSel = d; try{ acalDayWindow(by[d]); }catch(e){ weirProblem('vjJobsUpcoming', e); } });
  }catch(e){ weirProblem('vjJobsUpcoming', e); }
  acalReg = null; acalSel = keepSel; acalTech = keepTech; acalJobMenu = keepMenu;
  // Today and ahead first, in date order; days that have gone by after them, latest first (a delete can reach them)
  const t0 = todayDateStr();
  return out.filter(e => e.iso >= t0).sort((a, b) => a.iso < b.iso ? -1 : a.iso > b.iso ? 1 : 0).concat(out.filter(e => e.iso < t0).sort((a, b) => a.iso < b.iso ? 1 : a.iso > b.iso ? -1 : 0));
}

// A day of the month said with no month at all ("to the 10th"): its number, else 0
function vjBareDay(s){
  const x = vjNorm(s);
  if(/\b(?:today|tomorrow|next|this|week|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/.test(x)) return 0;
  if(VJ_MONTHS.some(m => new RegExp('\\b' + m.slice(0, 3)).test(x))) return 0;
  const m = /\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(x);
  return m && Number(m[1]) >= 1 && Number(m[1]) <= 31 ? Number(m[1]) : 0;
}
// That day of next month, for a job taken from a day that has gone by (Dec 16)
function vjNextMonthDay(n){
  const t = todayDateStr(); let y = Number(t.slice(0, 4)), m = Number(t.slice(5, 7)) + 1;
  if(m > 12){ m = 1; y++; }
  const last = new Date(y, m, 0).getDate();
  return y + '-' + String(m).padStart(2, '0') + '-' + String(Math.min(n, last)).padStart(2, '0');
}

function vjParseChange(text){
  const raw = String(text || '').trim(), t = vjNorm(raw);
  if(!t || /^(add|create|new|schedule|make|book|set up)\b/.test(t)) return null;
  const del = VJ_DEL_RE.test(t), mv = VJ_MOVE_RE.test(t), soft = VJ_SOFT_RE.test(t);
  if(!del && !mv && !soft) return null;
  const customers = vjMatchCustomers(raw);
  const kind = vjParseJob(raw);
  // No customer named ("delete the filter clean on the 18th"): a move or delete still looks at that kind of job, on that
  // day when one was said, and fills the customer in when only one is there (Dec 15)
  if(!customers.length && ((!del && !mv) || (!kind && !vjAllDays(raw).length))) return null;
  // Two days: the job's own day, then the day to put it on; one day is the day to put it on (or, for a delete, the job's day)
  const days = vjAllDays(raw);
  let day = days.length ? days[days.length - 1] : '', from = days.length > 1 ? days[0] : '';
  const toIdx = t.lastIndexOf(' to ');
  // "Move everything from Thursday to Friday": every job on a day, to another (Dec 16)
  if(mv && !del && days.length >= 2 && /\b(?:everything|all (?:of )?(?:the |my |our )?(?:jobs?|work|visits|stuff)|all jobs)\b/.test(t)){
    let to = day;
    if(toIdx !== -1){ const b = vjBareDay(t.slice(toIdx + 4)); if(b && from < todayDateStr()) to = vjNextMonthDay(b); }
    return {mode: 'moveall', customers: [], kind: '', day: to, from: from};
  } if(days.length < 2 && toIdx !== -1){ const d2 = vjParseDay(t.slice(toIdx + 4)); if(d2) day = d2; }
  // A job from a day that has gone by, moved to a bare day of the month: that day of next month
  let bareTo = 0;
  if(!del && toIdx !== -1 && days.length < 3){ bareTo = vjBareDay(t.slice(toIdx + 4)); if(bareTo && from && from < todayDateStr()) day = vjNextMonthDay(bareTo); }
  if(!del && !mv){
    const has = vjJobsUpcoming().some(e => customers.indexOf(e.cid) !== -1 && (!kind || e.kind === kind));
    if(!has || !day) return null;
  }
  return {mode: del ? 'delete' : 'move', customers: customers, kind: kind, day: del ? '' : day, from: del ? (days[0] || '') : from, bareTo: bareTo};
}

function vjChangeOpen(text, ch){
  if(ch.mode === 'moveall') return vjMoveAllOpen(text, ch);
  // Taking a job off or moving it works on any day, ones that have gone by too (Dec 16)
  const all = vjJobsUpcoming(true);
  const list = all.filter(e => (!ch.customers.length || ch.customers.indexOf(e.cid) !== -1) && (!ch.kind || e.kind === ch.kind) && (ch.mode === 'delete' ? !!e.bin : !!e.move));
  // The job's own day, when said, narrows the choice to the jobs on that day
  // No day said for a move: the jobs ahead, unless only ones from days gone by are there
  if(ch.mode === 'move' && !ch.from){ const ahead = list.filter(e => e.iso >= todayDateStr()); if(ahead.length){ list.length = 0; ahead.forEach(e => list.push(e)); } }
  const onDay = ch.from ? list.filter(e => e.iso === ch.from) : [];
  const others = onDay.length ? [] : list.slice();
  if(ch.from){ list.length = 0; onDay.forEach(e => list.push(e)); }
  // Only jobs from days gone by to choose from, and a bare day said: it means next month
  if(ch.mode === 'move' && ch.bareTo && list.length && list.every(e => e.iso < todayDateStr())) ch = Object.assign({}, ch, {day: vjNextMonthDay(ch.bareTo)});
  vjState.chg = {others: others, fromDay: ch.from, mode: ch.mode, said: text, customers: ch.customers, kind: ch.kind, list: list, pick: list.length === 1 ? 0 : -1, day: ch.mode === 'move' ? ch.day : '', tech: '', techSet: false, refillEdit: '', lf: null, sayDay: ch.from};
  vjChgDraw();
}

function vjChgJob(){ const c = vjState.chg; return c && c.pick >= 0 ? c.list[c.pick] : null; }
function vjChgTech(){ const c = vjState.chg, e = vjChgJob(); return c.techSet ? c.tech : (e ? String(e.tech || '') : ''); }
function vjChgRefill(){ const c = vjState.chg, e = vjChgJob(); if(!e || c.mode !== 'move' || !e.move.refill || !c.day) return ''; return c.refillEdit || vjAddDays(c.day, e.move.refill.gap); }
function vjChgCustName(id){
  const c = acalCust(id), n = vjCustName(c);
  // Two customers with one name: tell them apart by address
  const dup = awcCustomers().filter(x => vjNorm(x.name) === vjNorm(c && c.name)).length > 1;
  return dup && c && c.address ? n + ' (' + c.address + ')' : n;
}
function vjChgReady(){
  const c = vjState.chg, e = vjChgJob(); if(!e) return false;
  if(c.mode === 'delete') return true;
  if(!c.day || c.day === e.iso || c.day < todayDateStr()) return false;
  const r = vjChgRefill(); if(e.move.refill && (!r || r <= c.day)) return false;
  return true;
}

function vjChgDraw(){
  const c = vjState.chg, e = vjChgJob(), del = c.mode === 'delete';
  const many = c.customers.length !== 1;
  const row = (k, html, opts)=> '<div class="vc-row' + (c.lf === k ? ' listening' : '') + '" data-k="' + k + '"><button type="button" class="vc-val"' + (opts && opts.fixed ? ' disabled style="cursor:default;"' : '') + '><span class="vc-k">' + k + '</span><span class="vc-v' + (opts && opts.empty && c.lf !== k ? ' vc-empty' : '') + '">'
    + (c.lf === k ? 'Listening…' : html) + '</span>' + (opts && opts.fixed ? '' : '<span class="vc-chev">›</span>') + '</button>' + (opts && opts.mic ? '<button type="button" class="vc-mic" title="Say it" aria-label="Say ' + k + '">' + VJ_MIC + '</button>' : '') + '</div>';
  const strike = s => '<s style="color:var(--muted);font-weight:400;margin-left:8px;">' + acalEsc(s) + '</s>';
  let body = '';
  if(!c.list.length){
    body = '<h2 style="margin:0 0 4px;font-size:17px;">No upcoming job found</h2><p class="vc-line">You said: “' + acalEsc(c.said) + '”</p>'
      + '<p class="vc-line" style="font-size:14px;color:var(--ink);">Nothing coming up' + (c.kind ? ' (' + acalEsc(c.kind.toLowerCase()) + ')' : '') + (c.fromDay ? ' on ' + acalEsc(vjDayLabel(c.fromDay)) : '') + (c.customers.length ? ' for ' + acalEsc(c.customers.map(vjChgCustName).join(', ')) : '') + '.</p>'
      + '<div class="btn-row" style="display:flex;"><button class="btn btn-ghost" type="button" id="vcCancel">Close</button>'
      + (c.others && c.others.length ? '<button class="btn btn-primary" type="button" id="vcOtherDays">Show their other days</button>' : '<button class="btn btn-primary" type="button" id="vcMakeNew">Create a job instead</button>') + '</div>';
  } else {
    const cust = e ? vjChgCustName(e.cid) : (c.customers.length ? c.customers.map(vjChgCustName).join(' / ') : 'Choose…');
    body = '<h2 style="margin:0 0 4px;font-size:17px;">' + (del ? 'Delete this job?' : 'Change this job?') + '</h2><p class="vc-line">You said: “' + acalEsc(c.said) + '”</p><div class="vc-rows">'
      + row('Customer', acalEsc(cust), {fixed: true, empty: !e})
      + row('Job', e ? acalEsc(e.kind + ' · ' + vjDayLabel(e.iso)) : 'Choose…', {empty: !e})
      + (del ? (e ? row('Day', acalEsc(vjDayLabel(e.iso)), {fixed: true}) + row('Technician', acalEsc(vjTechName(e.tech) || 'None'), {fixed: true}) : '')
        : row('Day', c.day ? acalEsc(vjDayLabel(c.day)) + (e ? strike(vjDayLabel(e.iso)) : '') : 'Choose…', {empty: !c.day, mic: true})
          + row('Technician', e ? acalEsc(vjTechName(vjChgTech()) || 'None') : '—', {mic: !!e, fixed: !e})
          + (e && e.move.refill ? row('Clean & refill', vjChgRefill() ? acalEsc(vjDayLabel(vjChgRefill())) + strike(vjDayLabel(e.move.refill.iso)) : 'Choose…', {empty: !vjChgRefill()}) : ''))
      + '</div>';
    if(del && e) body += '<p class="vc-line vc-note">It comes off the route too.' + (e.kind === 'Pool drain' ? ' Its Clean &amp; refill comes off with it.' : '') + '</p>';
    if(!del && e && e.move.refill) body += '<p class="vc-line vc-note">Overnight drain: the Clean &amp; refill moves with it and keeps its gap.</p>';
    body += '<div class="btn-row" style="display:flex;"><button class="btn btn-ghost" type="button" id="vcCancel">Cancel</button><button class="btn btn-primary' + (vjChgReady() ? '' : ' vc-off') + '" type="button" id="vcOk"' + (del ? ' style="background:var(--rust);"' : '') + '>'
      + (del ? 'Delete' : (c.day ? 'Move to ' + acalEsc(new Date(c.day + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'})) : 'Move')) + '</button></div>';
  }
  const o = vjBox(body);
  o.querySelector('#vcCancel').onclick = ()=>{ vjStopListening(); o.remove(); };
  const od = o.querySelector('#vcOtherDays'); if(od) od.onclick = ()=>{ c.list = c.others; c.others = []; c.fromDay = ''; c.sayDay = ''; vjChgDraw(); };
  const mk = o.querySelector('#vcMakeNew'); if(mk) mk.onclick = ()=>{ o.remove(); vjOpenSaid(c.said, true); };
  if(!c.list.length) return;
  o.querySelectorAll('.vc-row').forEach(r=>{
    const k = r.dataset.k, v = r.querySelector('.vc-val'), m = r.querySelector('.vc-mic');
    if(!v.disabled) v.onclick = ()=>{ vjStopListening(); if(k === 'Job') vjChgPickJob(); else if(k === 'Day') vjChgPickDay('Day'); else if(k === 'Clean & refill') vjChgPickDay('Refill'); else if(k === 'Technician') vjChgPickTech(); };
    if(m) m.onclick = ()=> vjChgSay(k);
  });
  o.querySelector('#vcOk').onclick = ()=> vjChgGo(o);
}

function vjChgWhy(){
  const c = vjState.chg, e = vjChgJob();
  if(!e) return showToast('Choose the job first');
  if(!c.day) return showToast('Choose the new day');
  if(c.day === e.iso) return showToast('That is the same day');
  if(c.day < todayDateStr()) return showToast('That day has passed');
  showToast('The Clean & refill needs a day after the drain');
}

async function vjChgGo(o){
  const c = vjState.chg, e = vjChgJob();
  if(!vjChgReady()){ vjChgWhy(); return; }
  const ok = o.querySelector('#vcOk'); ok.classList.add('vc-off');
  if(c.mode === 'delete'){
    o.remove();
    if(!e.bin){ showToast('Couldn’t delete that — open the day and use the bin'); return; }
    acalAutoYes = true;
    try{ e.bin.click(); }catch(err){ weirProblem('vjChgGo', err); }
    acalAutoYes = false;
    return;
  }
  const to = c.day, refillTo = vjChgRefill() || undefined;
  let moved = false;
  try{ moved = (await e.move.onMove(to, vjChgTech(), refillTo)) !== false; }catch(err){ console.warn('move failed', err); }
  o.remove();
  if(!moved){ showToast('Couldn’t move that — check the signal and try again'); return; }
  acalDraw();
  showToast('Moved to ' + new Date(to + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'}));
}

function vjChgSay(k){
  const c = vjState.chg;
  if(vjState.rec && c.lf === k){ vjStopListening(); vjChgDraw(); return; }
  vjStopListening(); c.lf = k; vjChgDraw();
  vjListenOnce(text => {
    c.lf = null;
    if(!document.getElementById('vcOverlay')) return;
    if(k === 'Day'){ const d = vjParseDay(text); if(d){ c.day = d; c.refillEdit = ''; } else showToast('Couldn’t match that — try again or tap the line'); }
    else if(k === 'Technician'){ const t = vjMatchTech(text, true); if(t !== null){ c.tech = t; c.techSet = true; } else showToast('Couldn’t match that — try again or tap the line'); }
    vjChgDraw();
  }, ()=>{ c.lf = null; if(document.getElementById('vcOverlay')) vjChgDraw(); });
}

function vjChgPickJob(){
  const c = vjState.chg, many = c.customers.length !== 1;
  const o = vjBox(vjHead('Which job?') + '<div class="vc-list vc-scroll">' + c.list.map((e, i) => '<button type="button" data-i="' + i + '" class="' + (c.pick === i ? 'on' : '') + '">' + acalEsc(e.kind + ' · ' + vjDayLabel(e.iso))
    + '<small>' + acalEsc((many ? vjChgCustName(e.cid) + ' · ' : '') + (vjTechName(e.tech) || 'No technician') + (c.sayDay && e.iso === c.sayDay ? ' · the day you said' : '')) + '</small></button>').join('') + '</div>' + vjFoot());
  o.querySelector('#vcBack').onclick = ()=> vjChgDraw();
  o.querySelectorAll('.vc-list button').forEach(b => b.onclick = ()=>{
    const i = +b.dataset.i; if(c.pick !== i){ c.pick = i; c.techSet = false; c.refillEdit = ''; }
    vjChgDraw();
  });
}

function vjChgPickTech(){
  const c = vjState.chg, cur = vjChgTech();
  const o = vjBox(vjHead('Choose a technician') + '<div class="vc-list">' + vjTechs().map(t => '<button type="button" data-v="' + acalEsc(String(t.id)) + '" class="' + (String(t.id) === cur ? 'on' : '') + '">' + acalEsc(t.name || 'Technician') + '</button>').join('') + '</div>' + vjFoot());
  o.querySelector('#vcBack').onclick = ()=> vjChgDraw();
  o.querySelectorAll('.vc-list button').forEach(b => b.onclick = ()=>{ c.tech = b.dataset.v; c.techSet = true; vjChgDraw(); });
}

function vjChgPickDay(which){
  const c = vjState.chg, today = todayDateStr();
  const min = which === 'Refill' ? vjAddDays(c.day || today, 1) : today;
  const cur = which === 'Refill' ? vjChgRefill() : c.day;
  let ym = (cur || min).slice(0, 7);
  const o = vjBox('');
  const draw = ()=>{
    const [y, m] = ym.split('-').map(Number);
    const first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
    let g = '<div class="vc-cal"><div class="vc-cal-nav"><button type="button" id="vcPrev" aria-label="Earlier month">‹</button><div class="vc-cal-h">' + new Date(y, m - 1, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'})
      + '</div><button type="button" id="vcNext" aria-label="Later month">›</button></div><div class="vc-cal-g">' + ['S', 'M', 'T', 'W', 'T', 'F', 'S'].map(x => '<b>' + x + '</b>').join('');
    for(let i = 0; i < first; i++) g += '<i></i>';
    for(let d = 1; d <= days; d++){
      const iso = ym + '-' + String(d).padStart(2, '0');
      g += '<button type="button" data-d="' + iso + '" ' + (iso < min ? 'disabled style="opacity:.35;"' : '') + ' class="' + (iso === cur ? 'on' : '') + '">' + d + '</button>';
    }
    o.querySelector('.confirm-box').innerHTML = vjHead(which === 'Refill' ? 'Clean & refill day' : 'Choose a day') + g + '</div></div>' + vjFoot();
    o.querySelector('#vcBack').onclick = ()=> vjChgDraw();
    o.querySelector('#vcPrev').onclick = ()=>{ ym = vjIso(new Date(y, m - 2, 1)).slice(0, 7); draw(); };
    o.querySelector('#vcNext').onclick = ()=>{ ym = vjIso(new Date(y, m, 1)).slice(0, 7); draw(); };
    o.querySelectorAll('.vc-cal-g button').forEach(b => b.onclick = ()=>{
      if(which === 'Refill') c.refillEdit = b.dataset.d; else { c.day = b.dataset.d; c.refillEdit = ''; }
      vjChgDraw();
    });
  };
  draw();
}


// ----- move every job on one day to another day (Dec 16) -----
function vjMoveAllOpen(text, ch){
  vjStopListening();
  const old = document.getElementById('vcOverlay'); if(old) old.remove();
  let list = vjJobsUpcoming(true).filter(e => e.iso === ch.from && e.move);
  // A Clean & refill that goes with a drain on the list moves with that drain
  list = list.filter(e => !(e.kind === 'Clean & refill' && list.some(d => d.kind === 'Pool drain' && d.cid === e.cid)));
  const st = {from: ch.from, to: ch.day, off: {}};
  const fmt = iso => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const o = document.createElement('div');
  o.id = 'vcOverlay'; o.className = 'confirm-overlay';
  document.body.appendChild(o);
  o.addEventListener('click', e=>{ if(e.target === o) o.remove(); });
  const draw = ()=>{
    const on = list.filter((e, i) => !st.off[i]);
    const dis = !on.length || !st.to || st.to === st.from;
    o.innerHTML = '<div class="confirm-box" style="text-align:left;max-height:88vh;overflow:auto;">'
      + '<p style="font-size:12px;color:var(--muted);margin:0 0 2px;">You said</p><p style="font-size:13px;margin:0 0 10px;">\u201c' + acalEsc(text) + '\u201d</p>'
      + '<h3 style="margin:0 0 10px;font-size:16px;">Move all jobs?</h3>'
      + '<div style="display:flex;gap:8px;align-items:flex-end;margin-bottom:10px;">'
      + '<div style="flex:1;"><div style="font-size:11px;color:var(--muted);">From</div><div style="font-weight:600;">' + (st.from ? fmt(st.from) : '') + '</div></div>'
      + '<div style="flex:1;"><div style="font-size:11px;color:var(--muted);">To</div><input type="date" id="vcMaTo" value="' + st.to + '" style="width:100%;padding:6px;font-size:14px;border:1px solid var(--line);border-radius:8px;"></div></div>'
      + (list.length ? '<div style="font-size:12px;color:var(--muted);margin:0 0 6px;">' + list.length + (list.length === 1 ? ' job' : ' jobs') + ', tap to leave one out</div>' : '<div style="font-size:13px;color:var(--muted);margin:0 0 10px;">Nothing on ' + (st.from ? fmt(st.from) : 'that day') + ' can be moved.</div>')
      + '<div style="border:1px solid var(--line);border-radius:8px;overflow:hidden;font-size:13px;' + (list.length ? '' : 'display:none;') + '">'
      + list.map((e, i) => '<div data-i="' + i + '" style="display:flex;justify-content:space-between;gap:8px;padding:8px 10px;border-bottom:1px solid var(--line);cursor:pointer;' + (st.off[i] ? 'color:var(--muted);' : '') + '"><span>' + (st.off[i] ? '\u2610 ' : '\u2714 ') + acalEsc(vjChgCustName ? vjChgCustName(e.cid) : e.cid) + ' \u00b7 ' + acalEsc(e.kind) + '</span><span style="color:var(--muted);">' + acalEsc(e.tech ? acalTechName(e.tech) : '') + '</span></div>').join('')
      + '</div>'
      + '<div class="btn-row" style="margin-top:12px;"><button class="btn btn-ghost" id="vcMaNo">Cancel</button><button class="btn btn-primary' + (dis ? ' vc-off' : '') + '" id="vcMaYes">Move ' + on.length + (on.length === 1 ? ' job' : ' jobs') + '</button></div></div>';
    o.querySelectorAll('[data-i]').forEach(r => r.addEventListener('click', ()=>{ st.off[r.dataset.i] = !st.off[r.dataset.i]; draw(); }));
    o.querySelector('#vcMaTo').addEventListener('change', ev=>{ st.to = ev.target.value; draw(); });
    o.querySelector('#vcMaNo').addEventListener('click', ()=>o.remove());
    o.querySelector('#vcMaYes').addEventListener('click', async ()=>{
      if(dis){ showToast(!on.length ? 'No jobs picked' : 'Pick a different day to move them to'); return; }
      o.remove();
      let bad = 0;
      for(const e of on){
        let moved = false;
        try{ moved = (await e.move.onMove(st.to, e.tech || '', undefined)) !== false; }catch(err){ console.warn('move failed', err); }
        if(!moved) bad++;
      }
      acalDraw();
      showToast(bad ? (on.length - bad) + ' moved, ' + bad + ' couldn\u2019t be' : 'Moved to ' + fmt(st.to));
    });
  };
  draw();
}
