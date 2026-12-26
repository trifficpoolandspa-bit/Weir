// web-07-functions-today-s-route-technician-page.js
// Part 7 of 9 of the website's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function twTechName(id){
  const t = technicians.find(x => x && String(x.id) === String(id));
  return (t && t.name) || (id ? 'another technician' : 'no technician');
}

function twServicedOn(c, iso){
  const list = Array.isArray(c.servicedFor) ? c.servicedFor : [];
  if(list.length) return list.some(x => x && x.day === iso);
  return c.lastServicedDate === iso;
}

// The stop a job comes straight after (Oct 23): the office's choice when that
// stop is on the route ('' = first), otherwise its own customer; null when
// neither is on the route (it goes at the end)
function jobPlacedUnder(j, onRoute){
  if(typeof j.placeAfter === 'string' && (j.placeAfter === '' || onRoute.has(String(j.placeAfter)))) return String(j.placeAfter);
  return onRoute.has(String(j.customerId)) ? String(j.customerId) : null;
}

function twRouteFor(techId, iso){
  const day = twDayName(iso);
  const moves = lsGet('rescheduledVisits') || [];
  const movedAway = new Set(moves.filter(r => r && r.fromDate === iso).map(r => r.customerId));
  const movedTo = new Map();
  moves.forEach(r => { if(r && r.toDate === iso) movedTo.set(r.customerId, r.technicianId || null); });
  const base = customers.filter(c => c && c.active !== false && String(c.technicianId || '') === String(techId)
    && customerServicedOn(c, day) && !movedAway.has(c.id)
    // Off weeks and every-other-week customers, as the app leaves them off (Oct 11)
    && !skipsThisDay(c, iso));
  const movedIn = customers.filter(c => c && c.active !== false && movedTo.has(c.id)
    && String(movedTo.get(c.id) || c.technicianId || '') === String(techId) && !base.some(b => b.id === c.id));
  const all = base.concat(movedIn);
  const ids = all.map(c => c.id);
  const listAt = v => (Array.isArray(v) ? v : []).filter(id => ids.includes(id));
  const ro = lsGet('routeOrders') || {};
  const dayOrder = ro[day];
  const once = ((lsGet('routeOrdersOnce') || {})[iso] || {})[techId];
  let order = (twPending && twPending.techId === techId && twPending.iso === iso) ? listAt(twPending.ids) : [];
  if(!order.length) order = listAt(once);
  if(!order.length) order = listAt(Array.isArray(dayOrder) ? dayOrder
    : (dayOrder && typeof dayOrder === 'object' ? dayOrder[techId] : null));
  timeOffTail(iso, ids, order);
  ids.forEach(id => { if(!order.includes(id)) order.push(id); });
  const reserviced = new Set(moves.filter(r => r && r.toDate === iso && r.reservice).map(r => r.customerId));
  return {list: order.map(id => all.find(c => c.id === id)).filter(Boolean), movedIn: new Set(movedIn.map(c => c.id)), reserviced: reserviced};
}

// Moved to another technician just for that date (not only to another day)
function twJustToday(c, iso){
  return (lsGet('rescheduledVisits') || []).some(r => r && r.customerId === c.id && r.toDate === iso
    && r.technicianId && String(r.technicianId) !== String(c.technicianId || ''));
}

// The technician's work orders, filter cleans and tasks for a day, as their
// phone lists them (Oct 3): done ones too, so the day reads complete
function twJobsFor(techId, iso){
  const mine = x => String(x.technicianId || '') === String(techId)
    || (Array.isArray(x.technicianIds) && x.technicianIds.map(String).indexOf(String(techId)) !== -1);
  const out = [];
  (lsGet('scheduledWorkOrders') || []).filter(j => j && j.date === iso && mine(j) && !jobCustomerGone(j)).forEach(j=>{
    out.push({key: 'wo:' + j.id, label: '\ud83d\udee0 Work order', kind: 'work order', title: j.title || '', customerId: j.customerId,
      done: j.status === 'done', doneAt: j.doneAt, placeAfter: j.placeAfter, reservice: !!j.reservice});
  });
  (lsGet('scheduledFilterCleans') || []).filter(f => f && f.date === iso && mine(f) && !jobCustomerGone(f)).forEach(f=>{
    out.push({key: 'fc:' + f.id, label: '\ud83d\udebf Filter clean', kind: 'filter clean', title: '', customerId: f.customerId,
      done: f.status === 'done', doneAt: f.doneAt, placeAfter: f.placeAfter, reservice: !!f.reservice});
  });
  (lsGet('scheduledPoolDrains') || []).filter(f => f && f.date === iso && mine(f) && !jobCustomerGone(f)).forEach(f=>{
    out.push({key: 'pd:' + f.id, label: f.bodyName ? f.bodyName + ' drain' : ({spa: 'Spa drain', fountain: 'Fountain drain', extra: 'Extra body drain'}[f.bodyKind] || 'Pool drain'), drainIcon: true, kind: 'pool drain', title: '', customerId: f.customerId,
      done: f.status === 'done', doneAt: f.doneAt, placeAfter: f.placeAfter, reservice: !!f.reservice});
  });
  (tasks || []).filter(t => t && t.date === iso && mine(t) && !jobCustomerGone(t)).forEach(t=>{
    const ids = (t.customerIds || []).length ? t.customerIds.filter(id => customers.some(c => c && String(c.id) === String(id))) : [''];
    ids.forEach(cid=>{
      out.push({key: 'tk:' + t.id, label: calIsRefill(t) ? '\ud83d\udccb Clean & refill' : '\ud83d\udccb Task', shown: calIsRefill(t) ? 'clean refill' : '', kind: 'task', title: t.title || '', customerId: cid,
        done: !!t.done, doneAt: t.doneAt, placeAfter: t.placeAfter, reservice: !!t.reservice});
    });
  });
  return out;
}

// Each kind's colours, as the app shows them (Oct 11). [pale background, text]
function twJobColours(kind){
  if(CB_ON) return CB_JOB[cbKindKey(kind)];
  return kind === 'task' ? ['#C9EBC3', '#24601F']
    : kind === 'filter clean' ? ['#FBF1DD', '#8A5E0B']
    : kind === 'pool drain' ? ['#C3DEF3', '#174C78']
    : kind === 'clean refill' ? ['#8EC5F5', '#0D3A66']
    : ['#E9EEF0', '#3E5560'];
}

// Reschedule a job on Today's Route (Nov 10): the same Move window the calendar uses,
// with the same changes made to the record for each kind of job
function twJobReschedule(job, c){
  const id = String(job.key || '').split(':').slice(1).join(':');
  const who = c ? displayName(c.name) : 'No customer';
  const done = ()=>{ try{ renderTechRouteWeb(); }catch(e){} };
  let cur = null;
  if(job.kind === 'work order') cur = (lsGet('scheduledWorkOrders') || []).find(x => x && String(x.id) === id);
  else if(job.kind === 'filter clean') cur = (lsGet('scheduledFilterCleans') || []).find(x => x && String(x.id) === id);
  else if(job.kind === 'pool drain') cur = (lsGet('scheduledPoolDrains') || []).find(x => x && String(x.id) === id);
  else cur = (tasks || []).find(x => x && String(x.id) === id);
  if(!cur){ showToast('This job is no longer here'); return; }
  const what = job.shown === 'clean refill' ? 'Clean & refill'
    : job.kind === 'task' ? 'Task' + (job.title ? ': ' + job.title : '')
    : job.kind === 'work order' ? 'Work order' + (job.title ? ': ' + job.title : '')
    : String(job.label || job.kind).replace(/^[^A-Za-z]+/, '');
  const opts = {name: who, what: what, fromIso: cur.date || twDateISO, techId: cur.technicianId || '', after: done};
  if(job.kind === 'work order'){
    opts.onMove = (iso, tech)=>{
      const list = lsGet('scheduledWorkOrders') || []; const it = list.find(x => x && String(x.id) === id); if(!it) return;
      it.date = iso; if(tech) it.technicianId = tech; delete it.placeAfter;
      lsSet('scheduledWorkOrders', list);
      try{ renderWorkOrderHistory(); }catch(e){ weirProblem('twJobReschedule', e); }
      return true;
    };
  } else if(job.kind === 'task'){
    opts.onMove = (iso, tech)=>{
      const it = tasks.find(x => x && String(x.id) === id); if(!it) return;
      it.date = iso; if(tech) it.technicianId = tech; delete it.placeAfter;
      saveTasks();
      try{ renderTaskList(); }catch(e){ weirProblem('twJobReschedule', e); }
      return true;
    };
  } else if(job.kind === 'pool drain'){
    // Its Clean & refill, when it has one not done yet: the window asks which day (Dec 2)
    {
      const all0 = pdCal(), rr0 = pdScheduled().find(x => x && String(x.id) === id);
      const ent0 = all0.find(y => pdEntryRecords(y).some(x => x.rec && String(x.rec.id) === id))
        || (rr0 && all0.find(y => y.customerId === rr0.customerId && y.date === rr0.date));
      if(ent0){ const rf = weirOpenRefillOf(tasks, ent0.id, pdEntryCleanDays(ent0, customers.find(x => x && x.id === ent0.customerId))); if(rf) opts.refill = rf; }
    }
    opts.onMove = (iso, tech, refillTo)=>{
      const all = pdCal();
      const recs = pdScheduled();
      const rr0 = recs.find(x => x && String(x.id) === id);
      const it = all.find(y => pdEntryRecords(y).some(x => x.rec && String(x.rec.id) === id))
        || (rr0 && all.find(y => y.customerId === rr0.customerId && y.date === rr0.date));
      if(it){
        if(refillTo) pdSetRefillDate(it.id, refillTo); else pdShiftRefill(it.id, it.date, iso);
        const own = (customers.find(x => x && x.id === it.customerId) || {}).technicianId;
        it.date = iso;
        if(tech && String(tech) !== String(own || '')) it.technicianId = tech; else delete it.technicianId;
        const ids = new Set(pdEntryRecords(it).filter(x => x.rec && x.rec.status !== 'done').map(x => x.rec.id));
        recs.forEach(rr => { if(ids.has(rr.id)){ rr.date = iso; if(tech) rr.technicianId = tech; } });
        pdCalSave(all);
      } else {
        const rr = recs.find(x => x && String(x.id) === id); if(!rr) return;
        rr.date = iso; if(tech) rr.technicianId = tech;
      }
      lsSet('scheduledPoolDrains', recs);
      return true;
    };
  } else {
    // Filter clean: the customer comes out of their group onto their own filter
    // clean that day, as in the calendar
    opts.note = 'They come out of their group onto their own filter clean that day.';
    opts.onMove = (iso, tech)=>{
      const list = lsGet('scheduledFilterCleans') || []; const rec = list.find(x => x && String(x.id) === id); if(!rec) return;
      const cid = rec.customerId;
      const g = filterGroups.find(x => x && x.id === rec.groupId);
      const to = fgSoloFor(iso);
      if(g && g !== to){
        const extra = typeof fgCustExtra === 'function' ? fgCustExtra(g, cid) : [];
        g.customerIds = (g.customerIds || []).filter(x => x !== cid);
        if(g.custExtra) delete g.custExtra[cid];
        if(g.custTech) delete g.custTech[cid];
        if((to.customerIds || []).indexOf(cid) === -1) to.customerIds.push(cid);
        to.custTech = to.custTech || {};
        if(tech) to.custTech[cid] = tech;
        if(extra && extra.length){ to.custExtra = to.custExtra || {}; to.custExtra[cid] = extra; }
        saveFilterGroups(); renderFilterGroups();
      }
      rec.date = iso; rec.groupId = to.id; rec.groupName = to.name;
      if(tech) rec.technicianId = tech;
      lsSet('scheduledFilterCleans', list);
      return true;
    };
  }
  calMoveDialog(opts);
}

function twJobRow(job, withCustomer){
  const c = job.customerId ? customers.find(x => String(x.id) === String(job.customerId)) : null;
  const row = document.createElement('div');
  row.className = 'tw-row' + (c ? ' tw-stop' : '');
  row.appendChild(document.createElement('span'));
  row.appendChild(document.createElement('span'));
  const name = document.createElement('span');
  name.className = 'tw-name';
  // The customer's name first, then what the job is in a small tag, in the
  // app's colour for that kind of job (Oct 11)
  const [pale, ink] = twJobColours(job.shown || job.kind);
  row.classList.add('tw-job');
  row.dataset.jobKey = twJobAppKey(job);
  row.style.setProperty('--tw-job-bg', 'color-mix(in srgb, ' + pale + ' 45%, #fff)');
  name.textContent = c ? displayName(c.name) : 'No customer';
  const tag = document.createElement('span');
  tag.style.cssText = 'display:inline-block;font-size:11px;font-weight:700;padding:2px 7px;border-radius:6px;margin-left:8px;vertical-align:1px;background:' + pale + ';color:' + ink + ';';
  tag.textContent = job.label;
  if(job.drainIcon){
    const ico = document.createElement('span');
    ico.innerHTML = poolDrainIconSvg(14, 12);
    ico.style.cssText = 'display:inline-block;margin-right:4px;vertical-align:-2px;';
    tag.insertBefore(ico, tag.firstChild);
  }
  name.appendChild(tag);
  if(job.reservice){
    const rs = document.createElement('span');
    rs.style.cssText = 'display:inline-block;font-size:11px;font-weight:700;padding:2px 7px;border-radius:6px;margin-left:6px;vertical-align:1px;background:#B8492E;color:#fff;';
    rs.textContent = 'Reservice';
    name.appendChild(rs);
  }
  row.appendChild(name);
  const addr = document.createElement('span');
  addr.className = 'tw-addr';
  addr.textContent = [job.title, c && c.address].filter(Boolean).join(' \u00b7 ');
  row.appendChild(addr);
  const status = document.createElement('span');
  let when = '';
  if(job.done && job.doneAt){
    try{ when = ' ' + new Date(job.doneAt).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}); }catch(e){}
  }
  status.innerHTML = job.done ? '<span class="tw-pill done">Done' + esc(when) + '</span>' : '<span class="tw-pill todo">To do</span>';
  row.appendChild(status);
  // Reschedule (Nov 10), as in the app: another day, another technician, or both.
  // A job already done stays where it was done.
  const rcell = document.createElement('span');
  rcell.style.cssText = 'justify-self:end;';
  {
    // A job already done is reserviced, as a stop is; the rest rescheduled
    const rb = document.createElement('button');
    rb.className = 'btn btn-ghost'; rb.type = 'button';
    rb.style.cssText = 'width:auto;padding:4px 10px;font-size:12px;';
    rb.textContent = job.done ? 'Reservice' : 'Reschedule';
    rb.addEventListener('click', ev=>{ ev.stopPropagation(); if(job.done) twOpenJobReservice(job, c); else twJobReschedule(job, c); });
    rcell.appendChild(rb);
  }
  row.appendChild(rcell);
  // Opens in the customer's Quotes & Orders
  if(c && job.drainIcon){
    row.title = 'Open ' + displayName(c.name) + '\u2019s pool drains';
    row.addEventListener('click', ()=> openDrainHistory(c));
  } else if(c){
    row.title = 'Open it in ' + displayName(c.name) + '\u2019s Jobs';
    row.addEventListener('click', ()=> openJobReport(c.id, job.key));
  }
  return row;
}

function twFillTechMenu(){
  const sel = document.getElementById('twTechSel');
  if(!sel) return;
  const list = technicians.filter(t => t && t.id);
  if(!twTechId){ try{ twTechId = localStorage.getItem('weir:twTechId'); }catch(e){ weirProblem('twFillTechMenu', e); } }
  if(!list.some(t => String(t.id) === String(twTechId))) twTechId = list.length ? String(list[0].id) : null;
  sel.innerHTML = '';
  if(!list.length){
    const o = document.createElement('option'); o.value = ''; o.textContent = 'No technicians yet'; sel.appendChild(o);
  }
  list.forEach(t=>{
    const o = document.createElement('option');
    o.value = String(t.id);
    o.textContent = t.name || 'Technician';
    sel.appendChild(o);
  });
  sel.value = twTechId || '';
}

function renderTechRouteWeb(){
  toTopUp();   // time off: anything added since goes to the cover too (Oct 20)
  const techId = twTechId;
  const box = document.getElementById('twList');
  if(!box) return;
  if(!techId){
    box.innerHTML = emptyState('Add a technician to see their route.');
    document.getElementById('twCounts').textContent = '';
    return;
  }
  if(!twDateISO) twDateISO = twLocalISO(new Date());
  if(twPending && (twPending.techId !== techId || twPending.iso !== twDateISO)) twEndOrder();
  const d = new Date(twDateISO + 'T12:00:00');
  const todayISO = twLocalISO(new Date());
  const rel = twDateISO === todayISO ? 'Today' : '';
  document.getElementById('twDayLabel').textContent = (rel ? rel + ', ' : '')
    + d.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'});
  document.getElementById('twDateInput').value = twDateISO;
  const {list, movedIn, reserviced} = twRouteFor(techId, twDateISO);
  twShown = list.map(c => c.id);
  const done = list.filter(c => twServicedOn(c, twDateISO)).length;
  document.getElementById('twCounts').textContent = list.length
    ? done + ' of ' + list.length + ' done \u00b7 ' + (list.length - done) + ' left'
    : 'No stops';
  const jobs = twJobsFor(techId, twDateISO);
  const onRoute = new Set(list.map(c => String(c.id)));
  const head = document.querySelector('#techRouteWebCard .tw-head');
  if(head) head.style.display = (list.length || jobs.length) ? '' : 'none';
  box.innerHTML = '';
  if(!list.length && !jobs.length){ box.innerHTML = emptyState('No customers on this day.'); return; }
  // Where each job sits (Oct 23): after the stop the office chose, or under
  // its own customer
  // A job put after another job (Nov 17) sits straight after it; the phone saves it as job:<its key>
  const byKey = new Map(jobs.map(j => [twJobAppKey(j), j]));
  const jobAfter = j => (typeof j.placeAfter === 'string' && j.placeAfter.indexOf('job:') === 0
    && byKey.has(j.placeAfter.slice(4)) && byKey.get(j.placeAfter.slice(4)) !== j) ? j.placeAfter.slice(4) : null;
  const under = j => jobAfter(j) ? 'after-job' : jobPlacedUnder(j, onRoute);
  jobs.filter(j => under(j) === '').forEach(j => box.appendChild(twJobRow(j, !onRoute.has(String(j.customerId)))));
  list.forEach((c, i)=>{
    const served = twServicedOn(c, twDateISO);
    const row = document.createElement('div');
    row.className = 'tw-row tw-stop';
    row.dataset.reorderKey = c.id;
    row.title = 'Open ' + displayName(c.name) + '\u2019s report';
    const grip = document.createElement('span');
    grip.className = 'tw-grip';
    grip.textContent = '\u2261';
    grip.title = 'Drag to reorder';
    row.appendChild(grip);
    const num = document.createElement('span');
    num.className = 'tw-num';
    num.textContent = String(i + 1);
    row.appendChild(num);
    const name = document.createElement('span');
    name.className = 'tw-name';
    name.textContent = displayName(c.name);
    row.appendChild(name);
    const addr = document.createElement('span');
    addr.className = 'tw-addr';
    addr.textContent = c.address || 'No address on file';
    row.appendChild(addr);
    const status = document.createElement('span');
    let when = '';
    if(served && c.lastServicedAt && String(c.lastServicedAt).slice(0, 10) <= twDateISO){
      try{ when = ' ' + new Date(c.lastServicedAt).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}); }catch(e){}
    }
    status.innerHTML = (served ? '<span class="tw-pill done">Done' + esc(when) + '</span>' : '<span class="tw-pill todo">To do</span>')
      + (reserviced.has(c.id) ? '<span class="tw-pill moved" title="Reserviced: taken off Done and put back on today. Click to remove" style="cursor:pointer;background:#B8492E;color:#fff;">Reservice</span>'
        : movedIn.has(c.id) ? '<span class="tw-pill moved" title="Put them back on their usual day" style="cursor:pointer;">Just today</span>' : '');
    row.appendChild(status);
    // The Just today badge: put them back on their usual day and technician
    const justToday = status.querySelector('.tw-pill.moved');
    if(justToday) justToday.addEventListener('click', (e)=>{ e.stopPropagation(); twUndoMove(c); });
    const move = document.createElement('button');
    move.className = 'btn btn-ghost';
    move.type = 'button';
    move.style.cssText = 'width:auto;padding:4px 10px;font-size:12px;justify-self:end;';
    // A stop already done is reserviced; the rest rescheduled
    move.textContent = served ? 'Reservice' : 'Reschedule';
    move.addEventListener('click', (e)=>{ e.stopPropagation(); if(served) twOpenReservice(c); else twOpenMove(c); });
    row.appendChild(move);
    // The rest of the row opens their report
    row.addEventListener('click', (e)=>{
      if(e.target.closest('button, .tw-grip')) return;
      twOpenReport(c, served);
    });
    attachTouchReorder(grip, row, box, '[data-reorder-key]', (keys)=>{
      twPending = {techId: techId, iso: twDateISO, ids: keys.slice()};
      renderTechRouteWeb();
      const bar = document.getElementById('twOrderBar');
      document.getElementById('twOrderText').textContent = 'Order changed \u2014 keep it for '
        + twDayName(twDateISO) + ' only, or every week?';
      bar.style.display = 'flex';
    });
    box.appendChild(row);
    // Their work orders, filter cleans and tasks that day, just under them
    jobs.filter(j => under(j) === String(c.id) && String(j.customerId) === String(c.id)).forEach(j => box.appendChild(twJobRow(j, false)));
    jobs.filter(j => under(j) === String(c.id) && String(j.customerId) !== String(c.id)).forEach(j => box.appendChild(twJobRow(j, !onRoute.has(String(j.customerId)))));
  });
  // Jobs at customers who aren't on the route that day, and tasks with no customer
  // A finished one goes where its submission time puts it among the other
  // finished stops, not at the bottom (Nov 17); the rest stay at the bottom
  const tail = jobs.filter(j => under(j) === null);
  const stamp = ms => { const n = Date.parse(ms); return isNaN(n) ? null : n; };
  const rowTime = r => {
    if(r.dataset.doneAt) return stamp(r.dataset.doneAt);
    if(r.dataset.reorderKey){
      const c = customers.find(x => x && String(x.id) === String(r.dataset.reorderKey));
      if(c && twServicedOn(c, twDateISO) && c.lastServicedAt) return stamp(c.lastServicedAt);
    }
    return null;
  };
  tail.filter(j => j.done && stamp(j.doneAt) !== null).sort((a, b) => stamp(a.doneAt) - stamp(b.doneAt)).forEach(j=>{
    const row = twJobRow(j, true);
    row.dataset.doneAt = j.doneAt;
    const t = stamp(j.doneAt);
    const rows = Array.from(box.children);
    // Straight after the last finished row that was submitted before it, past
    // that stop's own jobs; before the first later one when there is none
    let after = null, firstLater = null;
    rows.forEach(r=>{
      const rt = rowTime(r);
      if(rt === null) return;
      if(rt <= t) after = r; else if(!firstLater) firstLater = r;
    });
    if(after){
      let anchor = after;
      while(anchor.nextElementSibling && !anchor.nextElementSibling.dataset.reorderKey && rowTime(anchor.nextElementSibling) === null) anchor = anchor.nextElementSibling;
      anchor.after(row);
    } else if(firstLater) box.insertBefore(row, firstLater);
    else box.appendChild(row);
  });
  tail.filter(j => !(j.done && stamp(j.doneAt) !== null)).forEach(j => box.appendChild(twJobRow(j, true)));
  // Jobs placed after another job, once that one is on the list (a chain works too)
  let waiting = jobs.filter(j => jobAfter(j));
  for(let pass = 0; pass < 4 && waiting.length; pass++){
    waiting = waiting.filter(j=>{
      const key = jobAfter(j);
      const target = Array.from(box.children).find(r => r.dataset.jobKey === key);
      if(!target) return true;
      const row = twJobRow(j, !onRoute.has(String(j.customerId)));
      row.dataset.afterKey = key;
      let anchor = target;
      while(anchor.nextElementSibling && anchor.nextElementSibling.dataset.afterKey === key) anchor = anchor.nextElementSibling;
      anchor.after(row);
      return false;
    });
  }
  waiting.forEach(j => box.appendChild(twJobRow(j, true)));
}

// Takes away a one-off move onto this day, so they're back on their usual
// day with their usual technician
async function twUndoMove(c){
  const iso = twDateISO;
  const ok = await confirmDialog('Put ' + esc(displayName(c.name)) + ' back on their usual day'
    + (c.day ? ' (' + esc(c.day) + ')' : '') + ' with ' + esc(twTechName(c.technicianId)) + '? '
    + 'This removes the \u201cjust today\u201d move.', 'Put back');
  if(!ok) return;
  const list = (lsGet('rescheduledVisits') || []).filter(r => !(r && r.customerId === c.id && r.toDate === iso));
  lsSet('rescheduledVisits', list);
  if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange();
  renderTechRouteWeb();
  showToast(displayName(c.name) + ' back on their usual day');
}

function makeRoutePlaceNow(o){
  const st = {assigned: undefined, pending: undefined};
  const el = () => document.getElementById(o.host);
  const esc2 = t => String(t == null ? '' : t).replace(/[&<>"]/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[ch]));
  const ctx = ()=>{
    if(o.active && !o.active()) return {off: true};
    const techs = o.techIds(), iso = o.date(), cids = o.customerIds();
    if(!iso || !techs.length) return {off: true};
    if(techs.length > 1) return {note: 'With more than one technician, the job goes under its customer on each route.'};
    if(cids.length > 1) return {note: 'With more than one customer, each goes under its own customer.'};
    return {techId: techs[0], iso: iso, own: cids[0] || '', stops: o.stopsFor(techs[0], iso) || []};
  };
  function draw(){
    const host = el();
    if(!host) return;
    const c = ctx();
    if(c.off){ host.style.display = 'none'; host.innerHTML = ''; return; }
    host.style.display = '';
    // Redrawn in place (Nov 2): the list keeps its own scroll and the page
    // stays exactly where it is
    const oldBox = host.querySelector('.rp-box');
    const keepBoxTop = oldBox ? oldBox.scrollTop : 0;
    const keepY = window.scrollY;
    const keepH = host.offsetHeight;
    if(keepH) host.style.minHeight = keepH + 'px';
    const settle = ()=>{
      const nb = host.querySelector('.rp-box');
      // A new technician, day or customer (or the first look): the list opens
      // on where the job is in the route already (Nov 2); otherwise it stays put
      const key = [c.techId, c.iso, c.own].join('|');
      const fresh = !oldBox || st.lastKey !== key;
      st.lastKey = key;
      if(nb){
        const job = nb.querySelector('.rp-job');
        if(fresh && job) nb.scrollTop = Math.max(0, job.offsetTop - nb.offsetTop - nb.clientHeight / 2 + job.offsetHeight / 2);
        else nb.scrollTop = keepBoxTop;
      }
      host.style.minHeight = '';
      if(Math.abs(window.scrollY - keepY) > 1) window.scrollTo(0, keepY);
    };
    if(c.note){
      st.pending = undefined;
      host.innerHTML = '<label>Where in the route</label><div class="rp-note">' + esc2(c.note) + '</div>';
      settle();
      return;
    }
    const ids = c.stops.map(s => String(s.id));
    const ok = v => typeof v === 'string' && (v === '' || ids.indexOf(v) !== -1);
    if(st.pending !== undefined && !ok(st.pending)) st.pending = undefined;
    // Where it shows: tapped, else assigned, else under its own customer
    const ownAt = c.own && ids.indexOf(String(c.own)) !== -1 ? String(c.own) : null;
    const shown = st.pending !== undefined ? st.pending : (ok(st.assigned) ? st.assigned : ownAt);
    const dayText = new Date(c.iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
    host.innerHTML = '<div style="display:flex;justify-content:space-between;align-items:baseline;gap:10px;margin-bottom:6px;">'
      + '<label style="margin:0;">Where in ' + esc2(o.techName(c.techId)) + '’s route</label>'
      + '<span style="font-size:12px;color:var(--muted);white-space:nowrap;">' + esc2(dayText) + ' · ' + c.stops.filter(x => !x.isJob).length + (c.stops.filter(x => !x.isJob).length === 1 ? ' stop' : ' stops') + '</span></div>'
      + '<div class="rp-box"></div><div class="rp-foot"></div>';
    const box = host.querySelector('.rp-box');
    const jobRow = ()=>{
      const j = document.createElement('div');
      j.className = 'rp-job' + (st.pending !== undefined ? ' pending' : '');
      j.innerHTML = '<span>' + esc2(o.label()) + '</span><span>' + (st.pending !== undefined ? 'not assigned yet' : 'here') + '</span>';
      return j;
    };
    const gap = after=>{
      const g = document.createElement('div');
      g.className = 'rp-gap';
      g.title = 'Put it here';
      g.addEventListener('click', e=>{
        e.stopPropagation(); e.preventDefault();
        // A tap puts it there (Nov 2): no Assign to press. Back under its
        // own customer counts as no place chosen.
        st.pending = undefined;
        st.assigned = after === ownAt ? undefined : after;
        draw();
      });
      return g;
    };
    if(shown === '') box.appendChild(jobRow()); else box.appendChild(gap(''));
    let stopNo = 0;
    c.stops.forEach((s, i)=>{
      const r = document.createElement('div');
      r.className = 'rp-stop';
      if(s.isJob){
        // Another job that day: a line of its own to put this one after
        r.innerHTML = '<span class="rp-num" style="visibility:hidden;">0</span><div style="min-width:0;font-size:13px;color:var(--gold);font-weight:700;">' + esc2(s.name) + '</div>';
      } else {
        stopNo++;
        r.innerHTML = '<span class="rp-num">' + stopNo + '</span><div style="min-width:0;"><div>' + esc2(o.nameOf(s)) + '</div><div class="rp-addr">'
          + esc2(s.address || 'No address on file') + '</div></div>'
          + (String(s.id) === String(c.own) ? '<span class="rp-own">its customer</span>' : '');
      }
      box.appendChild(r);
      if(shown === String(s.id)) box.appendChild(jobRow()); else box.appendChild(gap(String(s.id)));
    });
    if(shown === null) box.appendChild(jobRow());
    const foot = host.querySelector('.rp-foot');
    const after = v => v === '' ? 'at the start of the route' : 'after ' + o.nameOf(c.stops.find(s => String(s.id) === v) || {});
    if(ok(st.assigned)){
      foot.innerHTML = '<div class="rp-done">✓ Goes ' + esc2(after(st.assigned)) + '</div>'
        + (ownAt ? '<button type="button" class="btn btn-ghost" data-rp-own style="width:auto;margin-top:6px;padding:5px 10px;font-size:12px;">Put it under its customer</button>' : '');
      const own = foot.querySelector('[data-rp-own]');
      if(own) own.addEventListener('click', e=>{ e.stopPropagation(); st.assigned = undefined; draw(); });
    } else {
      foot.innerHTML = '<div class="rp-note">' + (ownAt ? 'It goes under its customer. ' : (c.own ? 'Its customer isn’t on this route that day, so it goes at the end. ' : 'It goes at the end. '))
        + 'Tap a gap to put it somewhere else.</div>';
    }
    settle();
  }
  return {
    refresh: draw,
    // The place to save: only an assigned one, and only for one technician and one customer
    value: ()=>{ const c = ctx(); return (!c.off && !c.note && typeof st.assigned === 'string') ? st.assigned : undefined; },
    unassigned: ()=> st.pending !== undefined && !!el() && !!el().querySelector('[data-rp-assign]'),
    assignBtn: ()=> el() && el().querySelector('[data-rp-assign]'),
    set: v=>{ st.assigned = typeof v === 'string' ? v : undefined; st.pending = undefined; st.lastKey = undefined; draw(); },
    reset: ()=>{ st.assigned = undefined; st.pending = undefined; draw(); }
  };
}

// The key the phone gives a job (placements are saved in its words), so a job put
// after another job on either one lands in the same place (Nov 17)
function twJobAppKey(j){
  const id = String(j.key || '').split(':').slice(1).join(':');
  return j.kind + ':' + id + (j.kind === 'task' ? ':' + (j.customerId || 'none') : '');
}

// The route as the picker lists it: each stop, with the day's other jobs under their customers
function twStopsWithJobs(techId, iso, skipKey){
  const stops = twRouteFor(techId, iso).list;
  const jobs = twJobsFor(techId, iso).filter(j => !j.done && twJobAppKey(j) !== skipKey);
  const kindIcon = j => j.shown === 'clean refill' || j.kind === 'task' ? '📋' : j.kind === 'filter clean' ? '🚿' : j.kind === 'pool drain' ? '' : '🛠';
  const entry = j => {
    const c = j.customerId ? customers.find(x => x && String(x.id) === String(j.customerId)) : null;
    return {id: 'job:' + twJobAppKey(j), isJob: true,
      name: (kindIcon(j) ? kindIcon(j) + ' ' : '') + (c ? displayName(c.name) + ' – ' : '') + (j.title || String(j.label || j.kind).replace(/^[^A-Za-z]+/, '')), address: ''};
  };
  const out = [], used = new Set();
  stops.forEach(c => { out.push(c); jobs.filter(j => String(j.customerId) === String(c.id)).forEach(j => { used.add(j); out.push(entry(j)); }); });
  jobs.filter(j => !used.has(j)).forEach(j => out.push(entry(j)));
  return out;
}

function twRsvSetup(customerId, label, techFor, skipKey){
  const dateEl = document.getElementById('twReserviceDate');
  dateEl.value = twLocalISO(new Date());
  const sel = document.getElementById('twReserviceTech');
  twRsvRp = makeRoutePlaceNow({host: 'twReserviceRp', active: ()=> true, date: ()=> dateEl.value,
    techIds: ()=> sel.value ? [sel.value] : [],
    customerIds: ()=> customerId ? [customerId] : [],
    label: ()=> label,
    stopsFor: (t, iso)=> twStopsWithJobs(t, iso, skipKey), techName: id => twTechName(id), nameOf: c => displayName(c.name || '')});
  const again = ()=> { if(twRsvRp) twRsvRp.reset(); };
  sel.onchange = again; dateEl.onchange = again; dateEl.oninput = again;
  setTimeout(()=> twRsvRp && twRsvRp.refresh(), 0);
}

// A one-off order for that technician and day with the stop put where it was picked
function twRsvPlaceStop(customerId, tech, iso, after){
  const full = twStopsWithJobs(tech, iso, '');
  const ids = full.filter(x => !x.isJob).map(x => String(x.id)).filter(id => id !== String(customerId));
  let at = ids.length;
  if(after === '') at = 0;
  else if(String(after).indexOf('job:') === 0){
    const k = full.findIndex(x => String(x.id) === after);
    let own = null; for(let n = k - 1; n >= 0 && !own; n--) if(!full[n].isJob) own = String(full[n].id);
    const p = own ? ids.indexOf(own) : -1;
    at = p === -1 ? ids.length : p + 1;
  } else { const p = ids.indexOf(String(after)); at = p === -1 ? ids.length : p + 1; }
  ids.splice(at, 0, String(customerId));
  const once = lsGet('routeOrdersOnce') || {};
  const today = twLocalISO(new Date());
  Object.keys(once).forEach(k => { if(k < today) delete once[k]; });
  once[iso] = once[iso] || {};
  once[iso][tech] = ids;
  lsSet('routeOrdersOnce', once);
}

function twOpenReservice(c){
  twReservicing = c;
  document.getElementById('twReserviceHeading').textContent = 'Reservice ' + displayName(c.name);
  document.getElementById('twReserviceIntro').textContent = 'Their report for '
    + new Date(twDateISO + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'})
    + ' stays as it is. Pick the day, who does it, and where it goes in their route.';
  const sel = document.getElementById('twReserviceTech');
  sel.innerHTML = '';
  const routeTech = String(twTechId || c.technicianId || '');
  technicians.forEach(t=>{
    if(!t || !t.id) return;
    const o = document.createElement('option');
    o.value = String(t.id);
    o.textContent = (t.name || 'Technician') + (String(t.id) === String(c.technicianId || '') ? ' (assigned)' : '');
    sel.appendChild(o);
  });
  if(Array.from(sel.options).some(o => o.value === routeTech)) sel.value = routeTech;
  twRsvSetup(c.id, displayName(c.name), null, '');
  document.getElementById('twReserviceOverlay').style.display = 'flex';
}

function twCloseReservice(){ document.getElementById('twReserviceOverlay').style.display = 'none'; twReservicing = null; twReservicingJob = null; }

function twOpenJobReservice(job, c){
  twReservicingJob = {job: job, c: c};
  const what = job.shown === 'clean refill' ? 'Clean & refill'
    : job.kind === 'task' ? 'Task' + (job.title ? ': ' + job.title : '')
    : job.kind === 'work order' ? 'Work order' + (job.title ? ': ' + job.title : '')
    : String(job.label || job.kind).replace(/^[^A-Za-z]+/, '');
  document.getElementById('twReserviceHeading').textContent = 'Reservice ' + what;
  document.getElementById('twReserviceIntro').textContent = (c ? displayName(c.name) + '\u2019s ' : 'The ') + 'finished job stays as it is. Pick the day, who does it, and where it goes in their route.';
  const sel = document.getElementById('twReserviceTech');
  sel.innerHTML = '';
  const id = String(job.key || '').split(':').slice(1).join(':');
  const src = job.kind === 'work order' ? lsGet('scheduledWorkOrders') : job.kind === 'filter clean' ? lsGet('scheduledFilterCleans')
    : job.kind === 'pool drain' ? lsGet('scheduledPoolDrains') : tasks;
  const rec = (src || []).find(x => x && String(x.id) === id);
  const own = String((rec && rec.technicianId) || (c && c.technicianId) || '');
  technicians.forEach(t=>{
    if(!t || !t.id) return;
    const o = document.createElement('option');
    o.value = String(t.id);
    o.textContent = (t.name || 'Technician') + (String(t.id) === own ? ' (assigned)' : '');
    sel.appendChild(o);
  });
  const routeTech = String(twTechId || own);
  if(Array.from(sel.options).some(o => o.value === routeTech)) sel.value = routeTech;
  twRsvSetup(job.customerId || '', (job.title || String(job.shown === 'clean refill' ? 'Clean & refill' : job.label || job.kind).replace(/^[^A-Za-z]+/, '')), null, twJobAppKey(job));
  document.getElementById('twReserviceOverlay').style.display = 'flex';
}

function twDoJobReservice(tech, date, after){
  const job = twReservicingJob.job;
  const id = String(job.key || '').split(':').slice(1).join(':');
  const where = {'work order': ['scheduledWorkOrders', 'job_'], 'filter clean': ['scheduledFilterCleans', 'fc_'], 'pool drain': ['scheduledPoolDrains', 'pd_'], 'task': [null, 'task_']}[job.kind];
  if(!where) return false;
  const list = where[0] ? (lsGet(where[0]) || []) : tasks;
  const done = list.find(x => x && String(x.id) === id);
  if(!done){ showToast('That job is no longer here'); return false; }
  const copy = JSON.parse(JSON.stringify(done));
  // Nothing of the finished visit comes along, and nothing ties it to a group
  Object.keys(copy).forEach(k=>{ if(/^done/.test(k) || ['replacedItems', 'groupId', 'groupName', 'order', 'reopened', 'held', 'startedAt', 'placeAfter', 'seriesId'].indexOf(k) !== -1) delete copy[k]; });
  copy.id = where[1] + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  copy.date = date || twLocalISO(new Date());
  copy.technicianId = tech;
  if(typeof after === 'string') copy.placeAfter = after;
  if(Array.isArray(copy.technicianIds)) copy.technicianIds = [tech];
  if(job.kind === 'task') copy.done = false; else copy.status = 'scheduled';
  copy.reservice = true;
  copy.createdAt = new Date().toISOString();
  if(where[0]){ list.push(copy); lsSet(where[0], list); } else { tasks.push(copy); saveTasks(); }
  try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('twDoJobReservice', e); }
  return true;
}

// A stop pressed: their Service reports, on that day's report when there is one
function twOpenReport(c, served){
  switchView('customers');
  viewCustomer(c);
  const tab = document.querySelector('#profileTabControl .history-type-btn[data-tab="history"]');
  if(tab) tab.click();
  // Every report listed, with that day's report opened (on whichever page it's on)
  historyDateFilter = '';
  const box = document.getElementById('historyDateFilter');
  if(box) box.value = '';
  const dayOf = d => {
    const t = String(d || '');
    if(/^\d{4}-\d{2}-\d{2}$/.test(t)) return t;
    const x = new Date(t);
    return isNaN(x) ? t.slice(0, 10) : twLocalISO(x);
  };
  let match = null, at = 0;
  try{
    const visits = reportVisitsFor(c);
    at = visits.findIndex(v => v.parts.some(p => dayOf(p.r && p.r.date) === twDateISO));
    match = at >= 0 ? visits[at] : null;
  }catch(e){}
  historyOpenId = match ? match.id : null;
  historyOpenBody = null;
  historyPageKey = c.id + '|visits|';
  historyPage = match ? Math.floor(at / HISTORY_PER_PAGE) + 1 : 1;
  try{ showHistory(c.id, c.name); }catch(e){}
  if(!match) showToast(displayName(c.name) + ' has no report for that day \u2014 showing all their reports');
}

function twEndOrder(){
  twPending = null;
  const bar = document.getElementById('twOrderBar');
  if(bar) bar.style.display = 'none';
}

function twOpenMove(c){
  twMoving = c;
  document.getElementById('twMoveHeading').textContent = 'Reschedule ' + displayName(c.name);
  document.getElementById('twMoveIntro').textContent = 'Currently on ' + (c.day || 'no day') + ' with ' + twTechName(c.technicianId)
    + '. Pick a new date, another technician, or both, then choose whether this is a one-off or for good.';
  const date = document.getElementById('twMoveDate');
  date.value = '';                    // empty: moving only to another technician keeps the day
  const sel = document.getElementById('twMoveTech');
  sel.innerHTML = '';
  const own = String(c.technicianId || '');
  const add = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); };
  add(own, own ? twTechName(own) + ' (assigned)' : 'Unassigned');
  technicians.forEach(t => { if(t && t.id && String(t.id) !== own) add(String(t.id), t.name || 'Technician'); });
  const err = document.getElementById('twMoveError'); err.style.display = 'none'; err.textContent = '';
  document.getElementById('twMoveOverlay').style.display = 'flex';
}

function twCloseMove(){ document.getElementById('twMoveOverlay').style.display = 'none'; twMoving = null; }

function twMoveSay(m){ const err = document.getElementById('twMoveError'); err.textContent = m; err.style.display = 'block'; }

function twNewTech(){
  const v = document.getElementById('twMoveTech').value;
  return (twMoving && v !== String(twMoving.technicianId || '')) ? v : null;
}

// Keys on an open profile. Left and right step to the previous and next
// technician; Escape goes back to the list, on a technician's or a customer's
// profile. Never while typing (the keys belong to the field then) or while a
// window is open (windows close only from their own buttons).
function profileKeysAllowed(e){
  if(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  if(document.querySelector('.confirm-overlay')) return false;
  const open = Array.from(document.querySelectorAll('[id$="Overlay"]'))
    .some(o => o.style.display && o.style.display !== 'none');
  if(open) return false;
  const el = document.activeElement;
  if(el){
    const tag = (el.tagName || '').toLowerCase();
    if(tag === 'input' || tag === 'textarea' || tag === 'select') return false;
    if(el.isContentEditable) return false;
  }
  return true;
}

function chemListFor(type){
  const cfg = (chemConfig && chemConfig[type] && chemConfig[type].chemicals) || [];
  return cfg.map(ch=>{
    const ideal = (CHEM_IDEALS[type] && CHEM_IDEALS[type][ch.key]) || {};
    return {
      key: ch.key,
      label: ch.label || ch.key,
      short: CHEM_SHORT_LABELS[ch.key] || ch.label || ch.key,
      unit: ch.unit || '',
      idealLow: ideal.idealLow,
      idealHigh: ideal.idealHigh
    };
  });
}

// Displays a stored name as "Last, First". The stored value is never changed.
function displayName(name){
  const n = (name || '').trim();
  if(!n) return '';
  const parts = n.split(/\s+/);
  if(parts.length < 2) return n;
  const last = parts.pop();
  return last + ', ' + parts.join(' ');
}

function sortKeyName(name){
  return displayName(name).toLowerCase();
}

function initialOf(name){
  return (name || '?').trim().charAt(0).toUpperCase() || '?';
}

// Clear date shows only while a date is in the box (Oct 11)
function syncHistoryDateClear(){
  const b = document.getElementById('historyDateClear'), i = document.getElementById('historyDateFilter');
  if(b && i) b.style.display = i.value ? '' : 'none';
}

// Every date this customer has a reading on, across all bodies of water
function allHistoryDates(customer){
  const set = new Map();
  historySections(customer).forEach(section=>{
    const list = lsGet(historyStorageKey(customer.id, section.type)) || [];
    list.forEach(r=>{
      const d = (r.date || '').slice(0,10);
      if(d && !set.has(d)) set.set(d, r.date);
    });
  });
  return Array.from(set.entries())
    .map(([dateStr, ts]) => ({dateStr, ts}))
    .sort((a,b)=> b.dateStr.localeCompare(a.dateStr));
}

function dosageListFor(type){
  const cfg = (chemConfig && chemConfig[type] && chemConfig[type].dosages) || [];
  return cfg.map(d => ({key: d.key, label: d.label || d.key, unit: d.unit || ''}));
}

function pad(label, width){
  return (label + ' ').padEnd(width, '.');
}

function buildDayReportText(customer, dateStr, onlyType){
  let text = '';
  const sections = onlyType
    ? historySections(customer).filter(s => s.type === onlyType)
    : historySections(customer);
  sections.forEach(section=>{
    const list = lsGet(historyStorageKey(customer.id, section.type)) || [];
    const reading = list.find(r => (r.date || '').slice(0,10) === dateStr);
    if(!reading) return;

    const cfgType = section.type === 'spa' ? 'spa'
      : (section.type === 'pool' ? 'pool' : 'fountain');
    const chemList = chemListFor(cfgType);
    const doseList = dosageListFor(cfgType);

    text += '\n' + section.label.toUpperCase() + '\n';

    text += '  READINGS\n';
    chemList.forEach(ch=>{
      const v = reading[ch.key];
      text += '    ' + pad(ch.label || ch.key, 22) + ' '
        + (v !== '' && v !== undefined ? v : '—')
        + (ch.unit ? ' ' + ch.unit : '') + '\n';
    });

    const used = doseList.filter(d=>{
      const v = reading[d.key];
      return v !== '' && v !== undefined && v !== null && parseFloat(v) !== 0;
    });
    if(used.length){
      text += '  PRODUCTS ADDED\n';
      used.forEach(d=>{
        text += '    ' + pad(d.label, 22) + ' ' + reading[d.key]
          + (d.unit ? ' ' + d.unit : '') + '\n';
      });
    }

    if(reading.notes){
      text += '  SERVICE NOTES\n';
      text += '    ' + reading.notes.replace(/\n/g, '\n    ') + '\n';
    }
  });
  return text;
}

function openMultiReportPicker(){
  const customer = customers.find(c => c.id === selectedHistoryCustomerId);
  if(!customer){ showToast('Open a customer first'); return; }
  const dates = allHistoryDates(customer);
  if(dates.length === 0){ showToast('No readings logged for this customer yet'); return; }

  const available = new Map(dates.map(d => [d.dateStr, d.ts]));
  let picked = [];

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:440px;max-height:86vh;display:flex;flex-direction:column;">
      <h3 style="font-size:15px;margin:0 0 4px;">Download multiple reports</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">Add each visit you want by picking its date. They'll be compiled oldest to newest into one document.</p>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
        <input type="date" id="mrDateSearch" autocomplete="off" style="flex:1;" title="Pick a visit date to add">
        <button type="button" class="btn btn-ghost" id="mrDateSearchClear" style="width:auto;padding:9px 12px;">Reset</button>
      </div>
      <label style="display:flex;align-items:center;gap:9px;font-size:13px;margin-bottom:12px;cursor:pointer;">
        <input type="checkbox" id="mrAllBodies" checked style="flex-shrink:0;">
        <span>Include all bodies of water</span>
      </label>
      <div id="mrDateList" style="flex:1;overflow-y:auto;margin-bottom:14px;"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="mrDownload" style="flex:1;">Download</button>
        <button class="btn btn-ghost" id="mrCancel" style="width:auto;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const listEl = overlay.querySelector('#mrDateList');
  const searchEl = overlay.querySelector('#mrDateSearch');

  function renderPicked(){
    listEl.innerHTML = '';
    if(picked.length === 0){
      listEl.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:10px 2px;">No visits added yet — pick a date above.</div>';
      return;
    }
    picked.slice().sort().forEach(dateStr=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 4px;border-bottom:1px solid var(--line);font-size:13.5px;';
      const label = document.createElement('span');
      label.textContent = fmtDate(available.get(dateStr));
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.innerHTML = WEIR_BIN_SVG;   // the square bin here (Tyrus, Oct 2)
      rm.setAttribute('aria-label', 'Remove this visit');
      rm.style.cssText = 'border:none;background:none;color:var(--rust);font-size:16px;line-height:1;cursor:pointer;padding:0 4px;flex-shrink:0;';
      rm.addEventListener('click', ()=>{
        picked = picked.filter(d => d !== dateStr);
        renderPicked();
      });
      row.appendChild(label);
      row.appendChild(rm);
      listEl.appendChild(row);
    });
  }

  searchEl.addEventListener('change', ()=>{
    const want = searchEl.value;
    if(!want) return;
    if(!available.has(want)){
      showToast('No visit on that date');
      searchEl.value = '';
      return;
    }
    if(picked.includes(want)){
      showToast('That visit is already added');
    } else {
      picked.push(want);
      renderPicked();
    }
    searchEl.value = '';
  });

  overlay.querySelector('#mrDateSearchClear').addEventListener('click', async ()=>{
    const confirmed = await confirmDialog('Are you sure you want to reset? This removes every visit you have added.');
    if(!confirmed) return;
    picked = [];
    searchEl.value = '';
    renderPicked();
  });

  const cleanup = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#mrCancel').addEventListener('click', cleanup);

  overlay.querySelector('#mrDownload').addEventListener('click', ()=>{
    if(picked.length === 0){ showToast('Add at least one visit'); return; }
    const order = picked.slice().sort();

    const allBodies = overlay.querySelector('#mrAllBodies').checked;
    const onlyType = allBodies ? null : selectedHistoryType;
    const parts = order
      .map(dateStr => ({dateStr, text: buildDayReportText(customer, dateStr, onlyType)}))
      .filter(p => p.text.trim());
    if(parts.length === 0){ showToast('Nothing to export for those dates'); return; }

    const addr = [customer.address, customer.city, customer.state, customer.zip].filter(Boolean).join(', ');
    let doc = '========================================\n';
    doc += 'POOLLOG SERVICE REPORTS\n';
    doc += customer.name + '\n';
    if(addr) doc += addr + '\n';
    doc += parts.length + (parts.length === 1 ? ' visit' : ' visits');
    doc += allBodies ? ' — all bodies of water\n'
      : ' — ' + historyTypeLabel(customer, selectedHistoryType) + ' only\n';
    doc += 'Generated ' + new Date().toLocaleString() + '\n';
    doc += '========================================\n';

    parts.forEach((p, i)=>{
      const d = new Date(p.dateStr + 'T12:00:00');
      doc += '\n\n----------------------------------------\n';
      doc += 'VISIT ' + (i + 1) + ' OF ' + parts.length + ' — '
        + d.toLocaleDateString(undefined,{weekday:'long', month:'long', day:'numeric', year:'numeric'}) + '\n';
      doc += '----------------------------------------\n';
      doc += p.text;
    });

    const blob = new Blob([doc], {type:'text/plain'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const safe = customer.name.replace(/[^a-z0-9]+/gi,'-').toLowerCase();
    a.download = `poollog-reports-${safe}-${order[0]}-to-${order[order.length-1]}.txt`;
    a.click();
    URL.revokeObjectURL(a.href);
    cleanup();
    showToast(parts.length + (parts.length === 1 ? ' report' : ' reports') + ' downloaded');
  });

  renderPicked();
}

// Removes every stored image, everywhere. Readings, notes and service records
// are untouched — only the pictures go.
function stripEveryPhoto(){
  let removed = 0;
  let keys = [];
  try{
    for(let i = 0; i < localStorage.length; i++){
      const k = localStorage.key(i);
      if(k && k.indexOf(STORAGE_PREFIX) === 0) keys.push(k.slice(STORAGE_PREFIX.length));
    }
  }catch(e){ return 0; }

  keys.forEach(key=>{
    const val = lsGet(key);

    // Visit readings
    if(Array.isArray(val) && val.length && typeof val[0] === 'object'){
      let changed = false;
      val.forEach(r=>{
        if(!r || typeof r !== 'object') return;
        ['photo','beforePhoto','gatePhoto'].forEach(p=>{
          if(r[p]){ r[p] = null; r.photosCleared = true; removed++; changed = true; }
        });
        if(r.customPhotos && typeof r.customPhotos === 'object'){
          Object.keys(r.customPhotos).forEach(id=>{
            if(r.customPhotos[id]){ r.customPhotos[id] = null; removed++; changed = true; }
          });
        }
      });
      if(changed) lsSet(key, val);
    }

    // Equipment photos are deliberately left alone. They are reference
    // material for the equipment itself, not a record of a single visit,
    // and they don't accumulate the way visit photos do.
  });
  return removed;
}

function renderStorageMeter(){
  const fill = document.getElementById('storageBarFill');
  const text = document.getElementById('storageBarText');
  if(!fill || !text) return;
  const bytes = storageUsage();
  const cap = 5 * 1024 * 1024;
  const pct = Math.min(100, Math.round((bytes / cap) * 100));
  fill.style.width = pct + '%';
  fill.style.background = pct > 85 ? 'var(--rust)' : (pct > 65 ? 'var(--gold)' : 'var(--teal-mid)');
  const mb = (bytes / (1024 * 1024)).toFixed(2);
  text.textContent = mb + ' MB used — about ' + pct + '% of the usual limit'
    + (pct > 85 ? '. Download a backup and clear old photos soon.' : '');
  text.style.color = pct > 85 ? 'var(--rust)' : 'var(--muted)';

  renderStorageBreakdown();
  renderPhotoRetentionNotice();
}

// How many photos are close to the three-year mark, and how many are past it
function surveyOldPhotos(){
  const cutoff = photoCutoffDate().getTime();
  const warnFrom = cutoff + PHOTO_WARN_DAYS * 86400000;
  let expiring = 0, expired = 0;

  const countOn = (r)=>{
    let n = 0;
    ['photo','beforePhoto','gatePhoto'].forEach(f => { if(r[f]) n++; });
    if(r.customPhotos) n += Object.keys(r.customPhotos).filter(k => r.customPhotos[k]).length;
    return n;
  };

  try{
    for(let i = 0; i < localStorage.length; i++){
      const full = localStorage.key(i);
      if(!full || full.indexOf(STORAGE_PREFIX) !== 0) continue;
      const key = full.slice(STORAGE_PREFIX.length);
      if(!(key.indexOf('readings:') === 0 || key.indexOf('spaReadings:') === 0
           || key.indexOf('fountainReadings:') === 0)) continue;
      const list = lsGet(key);
      if(!Array.isArray(list)) continue;
      list.forEach(r=>{
        if(!r || !r.date) return;
        const t = new Date(r.date).getTime();
        if(isNaN(t)) return;
        const n = countOn(r);
        if(!n) return;
        if(t < cutoff) expired += n;
        else if(t < warnFrom) expiring += n;
      });
    }
  }catch(e){ return {expiring:0, expired:0}; }
  return {expiring, expired};
}

function renderPhotoRetentionNotice(){
  const box = document.getElementById('photoRetentionNotice');
  if(!box) return;

  const {expiring, expired} = surveyOldPhotos();
  if(!expiring && !expired){ box.style.display = 'none'; return; }

  box.style.display = 'block';
  const urgent = expiring > 0;
  box.style.background = urgent ? '#FDF3E7' : 'var(--surface-alt)';
  box.style.border = '1px solid ' + (urgent ? '#EDC79B' : 'var(--line)');
  box.style.color = 'var(--ink)';

  const n = expiring || expired;
  const word = n === 1 ? 'photo' : 'photos';

  box.innerHTML = '';
  const head = document.createElement('div');
  head.style.cssText = 'font-weight:700;margin-bottom:6px;';
  head.textContent = urgent
    ? n + ' ' + word + ' will be deleted soon'
    : n + ' ' + word + ' from over ' + PHOTO_KEEP_YEARS + ' years ago '
      + (n === 1 ? 'has' : 'have') + ' been removed';
  box.appendChild(head);

  const body = document.createElement('div');
  body.style.color = 'var(--muted)';
  body.textContent = urgent
    ? 'Photos are kept for ' + PHOTO_KEEP_YEARS + ' years, then removed automatically to stop your '
      + 'storage filling up. These ones are approaching that mark.\n\n'
      + 'Your service reports are NOT affected \u2014 every visit, reading, dosage and note stays '
      + 'exactly where it is, for good. Only the photographs go.\n\n'
      + 'So you will still be able to show that a pool was serviced and what the chemistry was. '
      + 'What you lose is the picture. If you might ever need the images themselves \u2014 an '
      + 'insurance claim, a dispute over when damage started, anything only a photograph would '
      + 'settle \u2014 download a backup now. Once they are gone they are gone for good, and '
      + 'there is no copy anywhere else.'
    : 'Your service reports were not affected \u2014 every visit, reading, dosage and note is '
      + 'still there. Only the photographs were removed.\n\n'
      + 'Download a backup regularly if you want to keep the images beyond '
      + PHOTO_KEEP_YEARS + ' years.';
  body.style.whiteSpace = 'pre-line';
  box.appendChild(body);
}

function renderStorageBreakdown(){
  const box = document.getElementById('storageBreakdown');
  if(!box) return;

  const groups = {};
  try{
    for(let i = 0; i < localStorage.length; i++){
      const full = localStorage.key(i);
      if(!full || full.indexOf(STORAGE_PREFIX) !== 0) continue;
      const key = full.slice(STORAGE_PREFIX.length);
      const size = (localStorage.getItem(full) || '').length;

      let label;
      if(key === 'customers') label = 'Customers (incl. equipment photos)';
      else if(key.indexOf('readings:') === 0 || key.indexOf('spaReadings:') === 0
              || key.indexOf('fountainReadings:') === 0) label = 'Service reports and their photos';
      else if(key.indexOf('skipped:') === 0) label = 'Skipped visits';
      else if(key === 'chemConfig' || key === 'customChemConfig') label = 'Readings and dosages setup';
      else label = 'Everything else';

      groups[label] = (groups[label] || 0) + size;
    }
  }catch(e){ return; }

  const rows = Object.keys(groups)
    .map(k => ({label: k, bytes: groups[k]}))
    .sort((a,b)=> b.bytes - a.bytes);

  box.innerHTML = '';
  rows.forEach(r=>{
    const line = document.createElement('div');
    line.style.cssText = 'display:flex;justify-content:space-between;gap:10px;'
      + 'font-size:11.5px;color:var(--muted);padding:2px 0;';
    const name = document.createElement('span');
    name.textContent = r.label;
    const amt = document.createElement('span');
    amt.style.cssText = "font-family:'JetBrains Mono',monospace;flex-shrink:0;";
    amt.textContent = (r.bytes / (1024 * 1024)).toFixed(2) + ' MB';
    line.appendChild(name);
    line.appendChild(amt);
    box.appendChild(line);
  });

  // Whether equipment photos are still held in the old storage
  let inline = 0;
  (customers || []).forEach(cust=>{
    (cust.equipment || []).forEach(item=>{
      (item.photos || []).forEach(p=>{ if(p && p.dataUrl) inline++; });
    });
  });
  const note = document.createElement('div');
  note.style.cssText = 'font-size:11.5px;margin-top:8px;'
    + 'color:' + (inline ? 'var(--rust)' : 'var(--muted)') + ';';
  note.textContent = inline
    ? inline + ' equipment photo' + (inline === 1 ? '' : 's') + ' still in browser storage — reload to move them'
    : 'Equipment photos are in the larger database';
  box.appendChild(note);
}

function collectBackup(){
  const data = {};
  for(let i = 0; i < localStorage.length; i++){
    const fullKey = localStorage.key(i);
    if(fullKey && fullKey.startsWith(STORAGE_PREFIX)){
      const k = fullKey.slice(STORAGE_PREFIX.length);
      if(BACKUP_SKIP_KEYS.indexOf(k) !== -1) continue;
      data[k] = localStorage.getItem(fullKey);
    }
  }
  return {
    app: 'Weir',
    version: 1,
    createdAt: new Date().toISOString(),
    keyCount: Object.keys(data).length,
    data
  };
}

// Every picture held on this device: visit photos, equipment photos, skip
// proof. They live in the photo database, not in the saved data above, so a
// backup has to carry them separately or a restore brings back empty frames.
async function collectBackupPhotos(){
  const out = {};
  try{
    const db = await openPhotoDb();
    await new Promise((resolve, reject)=>{
      const tx = db.transaction(PHOTO_STORE, 'readonly');
      const st = tx.objectStore(PHOTO_STORE);
      const kr = st.getAllKeys(), vr = st.getAll();
      tx.oncomplete = ()=>{
        const ks = kr.result || [], vs = vr.result || [];
        ks.forEach((k, i)=>{ if(typeof vs[i] === 'string') out[String(k)] = vs[i]; });
        resolve();
      };
      tx.onerror = ()=> reject(tx.error || new Error('photos could not be read'));
    });
  }catch(e){ if(window.indexedDB) throw e; }
  return out;
}

// The file is put together in pieces so a few hundred photos never have to
// sit in one giant string
function backupToBlob(payload, photos){
  const head = Object.assign({}, payload, {version: 2, photoCount: Object.keys(photos).length});
  const headJson = JSON.stringify(head, null, 2);
  const parts = [headJson.slice(0, headJson.lastIndexOf('}')).replace(/\s+$/, ''), ',\n"photos": {'];
  let first = true;
  Object.keys(photos).forEach(id=>{
    parts.push((first ? '\n' : ',\n') + JSON.stringify(id) + ': ' + JSON.stringify(photos[id]));
    first = false;
  });
  parts.push('\n}\n}');
  return new Blob(parts, {type: 'application/json'});
}

function backupSummary(){
  const custs = lsGet('customers') || [];
  const techs = lsGet('technicians') || [];
  return custs.length + (custs.length === 1 ? ' customer' : ' customers')
    + ', ' + techs.length + (techs.length === 1 ? ' technician' : ' technicians');
}

function historySections(customer){
  const sections = [];
  if(customer.hasPool !== false) sections.push({type: 'pool', label: 'Pool'});
  if(customer.hasSpa) sections.push({type: 'spa', label: 'Spa'});
  (customer.fountains || []).forEach(f=>{
    sections.push({type: f.id, label: f.name});
  });
  return sections;
}

function historyTypeLabel(customer, type){
  if(type === 'pool') return 'Pool';
  if(type === 'spa') return 'Spa';
  const fountain = (customer.fountains || []).find(f => f.id === type);
  return fountain ? fountain.name : 'Fountain';
}

function historyStorageKey(customerId, type){
  if(type === 'pool') return 'readings:' + customerId;
  if(type === 'spa') return 'spaReadings:' + customerId;
  return 'fountainReadings:' + customerId + ':' + type;
}

// "3 days ago" within the same week, "2 weeks ago" beyond it. Plain enough to
// read at a glance down a list of bars.
function howLongAgo(dateStr){
  const then = new Date(dateStr);
  if(isNaN(then)) return '';
  const startOfDay = d => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((startOfDay(new Date()) - startOfDay(then)) / 86400000);
  if(days < 0) return '';
  if(days === 0) return 'today';
  if(days === 1) return 'yesterday';
  if(days < 7) return days + ' days ago';
  const weeks = Math.floor(days / 7);
  return weeks === 1 ? 'a week ago' : weeks + ' weeks ago';
}

// Takes a report off this customer for good. The reading is what the report is
// made from, so removing it removes the report; there is no copy to fall back
// on, which is why it is asked about plainly first.
async function deleteHistoryReport(customerId, type, reading){
  const when = fmtDate(reading.date);
  const sure = await confirmDialog(
    'Delete the service report from ' + when + '?\n\n'
    + 'It is removed for good from the website and the office\u2019s records, and cannot be brought back. '
    + 'The copy on the technician\u2019s phone and the one already emailed to the customer are not affected.',
    'Delete for good');
  if(!sure) return;

  removeHistoryReport(customerId, type, reading.id);
}

// The removal itself, once it has been agreed to
function removeHistoryReport(customerId, type, readingId, quiet){
  const key = historyStorageKey(customerId, type);
  const list = (lsGet(key) || []).filter(r => r && r.id !== readingId);
  if(!lsSet(key, list)){
    showToast('Could not delete — storage may be full');
    return false;
  }
  // Removed on the server too, so it's gone on every device and a later sync
  // can't bring it back (a phone still updating today's report used to)
  const body = type === 'pool' ? 'pool' : (type === 'spa' ? 'spa' : 'fountain:' + type);
  const waiting = lsGet('visitDeletesToSend') || [];
  waiting.push({customerId: customerId, body: body, id: String(readingId)});
  lsSet('visitDeletesToSend', waiting);
  sendVisitDeletes();
  if(historyOpenId === readingId) historyOpenId = null;
  if(quiet) return true;
  const cust = customers.find(c => c.id === customerId);
  showHistory(customerId, cust ? cust.name : '');
  showToast('Report deleted');
  return true;
}

async function sendVisitDeletes(){
  // One send at a time; anything added meanwhile goes on the next pass
  if(visitDeletesSending){ visitDeletesSending = 'again'; return; }
  const waiting = lsGet('visitDeletesToSend') || [];
  if(!waiting.length || typeof sbFetch !== 'function') return;
  visitDeletesSending = true;
  const left = [];
  for(const d of waiting){
    try{
      const res = await sbFetch('/rest/v1/rpc/amend_visit', {method: 'POST', body: JSON.stringify({
        p_customer_id: d.customerId, p_kind: 'reading', p_body: d.body, p_id: d.id, p_data: null, p_deleted: true})});
      if(!res || !res.ok) left.push(d);
    }catch(e){ left.push(d); }
  }
  // Keep whatever was added while this pass was running
  const sent = waiting.filter(d => !left.includes(d));
  const now = (lsGet('visitDeletesToSend') || []).filter(d =>
    !sent.some(x => x.customerId === d.customerId && x.body === d.body && x.id === d.id));
  lsSet('visitDeletesToSend', now);
  const again = visitDeletesSending === 'again';
  visitDeletesSending = false;
  if(again && now.length) sendVisitDeletes();
}

function visitDeleteWaiting(customerId, body, id){
  return (lsGet('visitDeletesToSend') || []).some(d =>
    d.customerId === customerId && d.body === body && d.id === String(id));
}

function renderHistorySegControl(customer){
  const container = document.getElementById('historySegControl');
  container.innerHTML = '';
  const sections = historySections(customer);
  sections.forEach(section=>{
    const btn = document.createElement('button');
    btn.className = 'history-type-btn' + (section.type === selectedHistoryType ? ' active' : '');
    btn.textContent = section.label;
    btn.addEventListener('click', ()=>{
      selectedHistoryType = section.type;
      renderHistorySegControl(customer);
      showHistory(customer.id, customer.name);
    });
    container.appendChild(btn);
  });
}

function reportVisitsFor(customer){
  const all = [];
  historySections(customer).forEach(sec=>{
    (lsGet(historyStorageKey(customer.id, sec.type)) || []).forEach(r=>{
      if(r && r.id) all.push({type: sec.type, label: sec.label, r: r});
    });
  });
  // A whole visit skipped: a report of its own, "Service skipped"
  (lsGet('skippedVisits:' + customer.id) || []).forEach(sk=>{
    if(!sk || !sk.id) return;
    all.push({type: 'skip', label: 'Service skipped',
      r: {id: sk.id, date: sk.timestamp || sk.date, skipped: true, wholeVisit: true, notes: sk.reason || ''}});
  });
  all.sort((a, b) => String(a.r.date || '').localeCompare(String(b.r.date || '')));
  const visits = [];
  let cur = null;
  all.forEach(x=>{
    const t = new Date(x.r.date || 0).getTime();
    const day = String(x.r.date || '').slice(0, 10);
    if(!cur || cur.day !== day || t - cur.last > VISIT_GAP_MS || cur.parts.some(p => p.type === x.type)){
      cur = {day: day, first: t, last: t, parts: []};
      visits.push(cur);
    }
    cur.parts.push(x);
    cur.last = Math.max(cur.last, t);
  });
  // An id and a date for each visit; its bodies in the customer's own order
  const order = historySections(customer).map(sec => sec.type);
  visits.forEach(v=>{
    v.parts.sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type));
    v.id = v.parts.map(p => p.r.id).join('+');
    v.date = v.parts.reduce((m, p) => String(p.r.date || '') > m ? String(p.r.date || '') : m, '');
  });
  return visits.reverse();
}

// One confirmation, then every body's report in the visit goes (each sent to
// the office as before)
async function deleteHistoryVisit(customerId, visit){
  const bodies = visit.parts.map(p => p.label).join(' and ');
  const sure = await confirmDialog(
    'Delete the service report from ' + fmtDate(visit.date) + (visit.parts.length > 1 ? ' (' + bodies + ')' : '') + '?\n\n'
    + 'It is removed for good from the website and the office\u2019s records, and cannot be brought back. '
    + 'The copy on the technician\u2019s phone and the one already emailed to the customer are not affected.',
    'Delete for good');
  if(!sure) return;
  visit.parts.forEach(p => removeHistoryReport(customerId, p.type, p.r.id));
}

// The visit's video: fetched from the office's storage when pressed, never
// kept on this computer (videos go after 7 days)
function visitVideoButton(refs){
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost';
  btn.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;margin:8px 0 0 8px;';
  btn.textContent = '\u25b6 Watch video' + (refs.length > 1 ? 's (' + refs.length + ')' : '');
  btn.title = 'The technician\u2019s video \u2014 office only, not in the customer\u2019s email';
  btn.addEventListener('click', e=>{ e.stopPropagation(); openVisitVideos(refs); });
  return btn;
}

// Every video on the visit saved to this computer, one after another
function downloadAllVideosButton(refs){
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost';
  btn.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;margin:8px 0 0 8px;';
  btn.textContent = refs.length > 1 ? 'Download all videos' : 'Download video';
  btn.addEventListener('click', async e=>{
    e.stopPropagation();
    if(btn.disabled) return;
    btn.disabled = true;
    const was = btn.textContent;
    btn.textContent = 'Downloading\u2026';
    let saved = 0;
    const st = siteUser && siteUser.companyId ? loadSyncState(siteUser.companyId) : null;
    const known = st ? syncPhotoIndex(st).known : {};
    for(let i = 0; i < refs.length; i++){
      const id = isPhotoRef(refs[i]) ? refs[i].slice(PHOTO_REF.length) : null;
      const rec = id ? known[id] : null;
      if(!rec || !rec.path || rec.deleted) continue;
      try{
        const session = sbSession();
        const r = await fetch(SUPABASE_URL + '/storage/v1/object/' + SYNC_PHOTO_BUCKET + '/' + rec.path, {
          headers: {'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + (session && session.access_token)}
        });
        if(!r.ok) continue;
        const bl = await r.blob();
        const url = URL.createObjectURL(bl);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'weir-video-' + new Date().toISOString().slice(0, 10) + (refs.length > 1 ? '-' + (i + 1) : '') + (/webm/i.test(bl.type) ? '.webm' : '.mp4');
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(()=>{ try{ URL.revokeObjectURL(url); }catch(err){ weirProblem('downloadAllVideosButton', err); } }, 20000);
        saved++;
        await new Promise(res => setTimeout(res, 700));
      }catch(err){}
    }
    btn.disabled = false;
    btn.textContent = was;
    showToast(saved ? saved + (saved === 1 ? ' video' : ' videos') + ' downloaded' : 'Couldn\u2019t download (past their 7 days, or no connection)');
  });
  return btn;
}

// The visit's videos in one window: ‹ › (or a swipe) between them, each sized
// to the video itself so a phone video isn't framed in black on both sides.
// Fetched from the office's storage when shown, never kept on this computer.
async function openVisitVideos(refs){
  const vids = (refs || []).filter(Boolean);
  if(!vids.length) return;
  let at = 0, url = null, vtype = '';
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:640px;width:100%;">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 4px;">'
    + '<h3 style="font-size:16px;margin:0;" data-title>Visit video</h3>'
    + '<span data-nav style="display:none;align-items:center;gap:6px;">'
    + '<button type="button" class="btn btn-ghost" data-prev style="width:auto;padding:4px 12px;font-size:18px;line-height:1;">\u2039</button>'
    + '<button type="button" class="btn btn-ghost" data-next style="width:auto;padding:4px 12px;font-size:18px;line-height:1;">\u203a</button>'
    + '</span></div>'
    + '<p style="font-size:12px;color:var(--muted);margin:0 0 10px;">Office only, not emailed \u00b7 kept 7 days</p>'
    + '<div data-v style="min-height:120px;display:flex;align-items:center;justify-content:center;font-size:13px;color:var(--muted);">Loading\u2026</div>'
    + '<button type="button" class="btn btn-ghost" data-dl style="width:100%;margin-top:10px;display:none;">Download video</button>'
    + '<button class="btn btn-primary" type="button" data-close style="width:100%;margin-top:8px;">Close</button></div>';
  document.body.appendChild(overlay);
  const box = overlay.querySelector('[data-v]');
  const dl = overlay.querySelector('[data-dl]');
  const free = ()=>{ if(url){ try{ URL.revokeObjectURL(url); }catch(e){} } url = null; };
  async function show(){
    free();
    vtype = '';
    dl.style.display = 'none';
    box.textContent = 'Loading\u2026';
    overlay.querySelector('[data-title]').textContent = vids.length > 1 ? 'Video ' + (at + 1) + ' of ' + vids.length : 'Visit video';
    const ref = vids[at];
    const id = isPhotoRef(ref) ? ref.slice(PHOTO_REF.length) : null;
    const rec = id && siteUser && siteUser.companyId
      ? syncPhotoIndex(loadSyncState(siteUser.companyId)).known[id] : null;
    if(rec && rec.path && !rec.deleted){
      try{
        const session = sbSession();
        const r = await fetch(SUPABASE_URL + '/storage/v1/object/' + SYNC_PHOTO_BUCKET + '/' + rec.path, {
          headers: {'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + (session && session.access_token)}
        });
        if(r.ok){ const bl = await r.blob(); vtype = bl.type || ''; url = URL.createObjectURL(bl); }
      }catch(e){ weirProblem('openVisitVideos', e); }
    }
    if(!url){ box.textContent = 'This video isn\u2019t available (past its 7 days, or no connection).'; return; }
    box.innerHTML = '';
    const v = document.createElement('video');
    v.controls = true; v.playsInline = true; v.src = url;
    v.style.cssText = 'width:100%;max-height:65vh;border-radius:10px;background:#000;';
    box.appendChild(v);
    // Plays as soon as it opens (Oct 2). If the browser won't start it with
    // sound, it starts muted and the sound can be turned on in its controls.
    try{
      const go = v.play();
      if(go && go.catch) go.catch(()=>{ v.muted = true; v.play().catch(()=>{}); });
    }catch(e){}
    dl.style.display = '';
  }
  dl.addEventListener('click', ()=>{
    if(!url) return;
    const a2 = document.createElement('a');
    a2.href = url;
    a2.download = 'weir-video-' + new Date().toISOString().slice(0, 10) + (vids.length > 1 ? '-' + (at + 1) : '') + (/webm/i.test(vtype) ? '.webm' : '.mp4');
    document.body.appendChild(a2); a2.click(); a2.remove();
  });
  if(vids.length > 1){
    overlay.querySelector('[data-nav]').style.display = 'inline-flex';
    overlay.querySelector('[data-prev]').addEventListener('click', ()=>{ at = (at - 1 + vids.length) % vids.length; show(); });
    overlay.querySelector('[data-next]').addEventListener('click', ()=>{ at = (at + 1) % vids.length; show(); });
  }
  // Closes from Close, a click anywhere outside the window, or Escape (like a picture)
  overlay.dataset.closesOutside = '1';
  const shut = ()=>{ free(); document.removeEventListener('keydown', onKey, true); overlay.remove(); };
  const onKey = (e)=>{ if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); shut(); } };
  overlay.querySelector('[data-close]').addEventListener('click', shut);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) shut(); });
  document.addEventListener('keydown', onKey, true);
  show();
}

// The same email the phone sends: the report style set on the website, the
// readings, chemicals added and service performed for each body of water, and
// the before and after photos. Sent the normal way, through the office.
function reportEmailRows(pairs){
  return pairs.map((p, i)=>
    '<tr><td style="padding:7px 10px;border-bottom:1px solid #E6E9E8;color:#4A5A58;font-size:14px;'
    + (i === 0 ? 'border-top:1px solid #E6E9E8;' : '') + '">' + esc(p[0]) + '</td>'
    + '<td style="padding:7px 10px;border-bottom:1px solid #E6E9E8;color:#16302E;font-size:14px;font-weight:600;text-align:right;white-space:nowrap;'
    + (i === 0 ? 'border-top:1px solid #E6E9E8;' : '') + '">' + esc(p[1]) + '</td></tr>').join('');
}

function reportEmailBlock(title, pairs){
  if(!pairs.length) return '';
  return '<tr><td style="padding:18px 0 6px;"><div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;">'
    + esc(title) + '</div></td></tr><tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">'
    + reportEmailRows(pairs) + '</table></td></tr>';
}

// Repairs / Replacements on a service report (Nov 10): each item, with its photo beside it
function repairsReportDom(r, parent){
  const items = (Array.isArray(r && r.repairs) ? r.repairs : []).filter(x => x && String(x.name || '').trim());
  if(!items.length) return;
  const lbl = document.createElement('div');
  lbl.className = 'report-sec';
  lbl.textContent = 'Repairs / Replacements';
  parent.appendChild(lbl);
  items.forEach(it=>{
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:12px;padding:6px 0;border-bottom:1px solid var(--line);';
    const nm = document.createElement('div');
    nm.style.cssText = 'flex:1;min-width:0;font-size:14px;';
    nm.textContent = it.name;
    row.appendChild(nm);
    if(it.photo){
      const img = document.createElement('img');
      img.alt = it.name + ' photo';
      img.style.cssText = 'width:64px;height:64px;object-fit:cover;border-radius:8px;border:1px solid var(--line);flex-shrink:0;';
      row.appendChild(img);
      resolvePhoto(it.photo).then(d => { if(d) img.src = d; else img.remove(); }).catch(()=>{ img.remove(); });
    }
    parent.appendChild(row);
  });
}

function reportEmailSection(customer, part){
  const r = part.r || {};
  const label = historyTypeLabel(customer, part.type);
  if(part.type === 'skip' || r.skipped) return {label, skipped: true};
  const cfgType = part.type === 'spa' ? 'spa' : (part.type === 'pool' ? 'pool' : 'fountain');
  const readingPairs = [], productPairs = [], servicePairs = [];
  chemListFor(cfgType).forEach(chem=>{
    const v = r[chem.key];
    if(v === '' || v === undefined || v === null) return;
    readingPairs.push([chem.label, v + (chem.unit ? ' ' + chem.unit : '')]);
  });
  dosageListFor(cfgType).forEach(d=>{
    const v = r[d.key];
    if(v === '' || v === undefined || v === null || parseFloat(v) === 0) return;
    productPairs.push([d.label, v + (d.unit ? ' ' + d.unit : '')]);
  });
  [['filterBackwashed', 'Filter backwashed'], ['saltCellCleaned', 'Salt cell cleaned'],
   ['skimmerBasketEmptied', 'Skimmer basket emptied'], ['pumpBasketEmptied', 'Pump basket emptied'],
   ['poolSkimmed', 'Pool skimmed'], ['wallsBrushed', 'Walls brushed']].forEach(([f, l]) => { if(r[f]) servicePairs.push([l, 'Yes']); });
  return {label, readingPairs, productPairs, servicePairs};
}

// The repairs and replacements ticked for the customer (Nov 10): a box near the
// top naming each one, with its photo beside it
function repairsEmailRow(items){
  if(!items || !items.length) return '';
  const only = items.every(x => /spa/i.test(x.body)) ? 'spa' : 'pool';
  return '<tr><td style="padding:20px 26px 0;">'
    + '<div style="border:1.5px solid #EFC9BC;background:#FDF3EF;border-radius:10px;padding:14px 16px;">'
    + '<div style="font-size:14.5px;font-weight:600;color:#8C3B2A;">We noticed an issue while servicing your ' + only + ' today.</div>'
    + items.map(x =>
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;border:1px solid #EFD6CD;border-radius:8px;margin-top:10px;"><tr>'
        + '<td style="padding:10px 12px;font-size:14.5px;font-weight:600;color:#16302E;">' + esc(x.name) + '</td>'
        // No picture here (Nov 17): the photo is in the report's photos at the bottom
        + '</tr></table>').join('')
    + '</div></td></tr>';
}

function buildServiceReportEmailHtml(customer, whenText, sections, techName, repairs){
  const b = loadEmailStyle();
  const company = companyName();
  let body = '';
  sections.forEach(sec=>{
    body += '<tr><td style="padding:22px 0 0;"><div style="font-size:16px;font-weight:700;color:#16302E;">' + esc(sec.label) + '</div></td></tr>';
    if(sec.skipped){ body += '<tr><td style="padding:6px 0 0;font-size:14px;color:#B8492E;font-weight:600;">Skipped this visit</td></tr>'; return; }
    if(b.showReadings !== false) body += reportEmailBlock('Readings', sec.readingPairs);
    body += reportEmailBlock('Chemicals added', sec.productPairs);
    body += reportEmailBlock('Service performed', sec.servicePairs);
  });
  const plain = t => '<span style="color:#4A5A58;text-decoration:none;">' + esc(t) + '</span>';
  const contact = b.showContact !== false ? ['accountPhone', 'accountEmail', 'businessWebsite'].map(k => lsGet(k)).filter(Boolean).map(plain).join(' &nbsp;&middot;&nbsp; ') : '';
  return '<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<meta name="format-detection" content="telephone=no,address=no,email=no,date=no">'
    + '<style>a[href^="tel"],a[href^="mailto"],a[href^="http"],a[x-apple-data-detectors]{color:inherit !important;text-decoration:none !important;font-size:inherit !important;font-family:inherit !important;font-weight:inherit !important;}</style>'
    + '</head><body style="margin:0;padding:0;background:#F4F6F5;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F6F5;padding:24px 12px;"><tr><td align="center">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;background:#FFFFFF;border-radius:12px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;">'
    + '<tr><td style="background:' + esc(b.colour) + ';padding:22px 26px;"><div style="font-size:19px;font-weight:700;color:#FFFFFF;">' + esc(company) + '</div></td></tr>'
    + '<tr><td style="padding:24px 26px 0;">'
    + (b.greeting ? '<div style="font-size:14.5px;color:#4A5A58;margin-bottom:16px;">' + esc(b.greeting) + '</div>' : '')
    + (techName ? '<div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">Technician: ' + esc(techName) + '</div>' : '')
    + '<div style="font-size:17px;font-weight:700;color:#16302E;">' + esc(customer.name) + '</div>'
    + (customer.address ? '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + esc(customer.address) + '</div>' : '')
    + '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + esc(whenText) + '</div>'
    + '</td></tr>'
    + repairsEmailRow(repairs)
    + '<tr><td style="padding:0 26px;"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">' + body + '</table></td></tr>'
    + '<tr><td style="padding:26px;">'
    + (b.signoff ? '<div style="font-size:14px;color:#4A5A58;padding-top:18px;border-top:1px solid #E6E9E8;">' + esc(b.signoff) + '</div>' : '')
    + '<div style="font-size:13.5px;font-weight:600;color:#16302E;margin-top:10px;">' + esc(company) + '</div>'
    + (contact ? '<div style="font-size:12.5px;color:#4A5A58;margin-top:4px;">' + contact + '</div>' : '')
    + (lsGet('licenseNumber') ? '<div style="font-size:11.5px;color:#8A9997;margin-top:3px;">License ' + esc(lsGet('licenseNumber')) + '</div>' : '')
    + '</td></tr></table></td></tr></table></body></html>';
}

// A photo as JPEG for the email (phones keep them as WebP, which some mail can't show)
function reportPhotoJpeg(dataUrl){
  return new Promise(resolve=>{
    try{
      if(/^data:image\/jpe?g/i.test(dataUrl)){ resolve(String(dataUrl).split(',')[1] || ''); return; }
      const img = new Image();
      img.onload = ()=>{
        try{
          const max = 1600, k = Math.min(1, max / Math.max(img.width, img.height));
          const cv = document.createElement('canvas');
          cv.width = Math.round(img.width * k); cv.height = Math.round(img.height * k);
          cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL('image/jpeg', 0.85).split(',')[1] || '');
        }catch(e){ resolve(String(dataUrl).split(',')[1] || ''); }
      };
      img.onerror = ()=> resolve(String(dataUrl).split(',')[1] || '');
      img.src = dataUrl;
    }catch(e){ resolve(''); }
  });
}

async function resendServiceReport(customer, v){
  const to = customerEmailTo(customer);
  if(!to){ showToast('This customer has no email on file'); return false; }
  const ok = await confirmDialog('Email this report to ' + (customer.name || 'the customer') + ' at ' + to + '?', 'Resend');
  if(!ok) return false;
  const parts = (v.parts || []).filter(p => p && p.r);
  const sections = parts.map(p => reportEmailSection(customer, p));
  const first = (parts[0] || {}).r || {};
  const when = new Date(first.date || v.date);
  const whenText = isNaN(when) ? String(v.date || '') : when.toLocaleString(undefined, {month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit'});
  const techName = technicianNameById(customer.technicianId) || '';
  const photos = [];
  for(const p of parts){
    if(p.type === 'skip' || p.r.skipped) continue;
    const body = historyTypeLabel(customer, p.type);
    for(const [lbl, ref] of reportPhotoPairs(p.r)){
      if(photos.length >= 12) break;
      let data = null;
      try{ data = await resolvePhoto(ref); }catch(e){ weirProblem('resendServiceReport', e); }
      if(!data) continue;
      const content = await reportPhotoJpeg(data);
      if(content) photos.push({filename: (body + '-' + lbl).toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.jpg', content, caption: body + ' ' + lbl.toLowerCase()});
    }
  }
  // Repairs ticked for the customer, each with its photo placed beside it
  const repairs = [];
  let repN = 0;
  for(const p of parts){
    if(p.type === 'skip' || p.r.skipped) continue;
    for(const it of (Array.isArray(p.r.repairs) ? p.r.repairs : [])){
      if(!it || it.share !== true || !String(it.name || '').trim()) continue;
      let cid = '';
      if(it.photo){
        let data = null;
        try{ data = await resolvePhoto(it.photo); }catch(e){ weirProblem('resendServiceReport', e); }
        const content = data ? await reportPhotoJpeg(data) : '';
        if(content){ cid = 'repair-' + (++repN); photos.push({filename: cid + '.jpg', content, caption: String(it.name), cid}); }
      }
      repairs.push({name: String(it.name).trim(), cid, body: historyTypeLabel(customer, p.type)});
    }
  }
  // "Pool", or "Pool & Spa" for more than one, as the phone names it
  const label = sections.length ? sections.map(x => x.label).join(' & ') : 'Pool';
  try{
    const res = await sbFetch('/functions/v1/send-report', {
      method: 'POST',
      body: JSON.stringify({to, subject: label + ' service report — ' + customer.name,
        html: buildServiceReportEmailHtml(customer, whenText, sections, techName, repairs), customerId: customer.id, photos, kind: 'report'})
    });
    if(res && res.ok){ showToast('Report sent to ' + to); return true; }
    recordEmailFailure(customer, 'Service report', to, emailFailReason(res));
    showToast('The report didn’t go out — ' + emailFailReason(res));
    return false;
  }catch(e){
    recordEmailFailure(customer, 'Service report', to, 'No connection to the office');
    showToast('The report didn’t go out — no connection to the office');
    return false;
  }
}

function buildReportDoc(customerId, name, customer, type, r, onDelete){
  const label = type === 'skip' ? 'Service' : historyTypeLabel(customer, type);
  const cfgType = type === 'spa' ? 'spa' : (type === 'pool' ? 'pool' : 'fountain');
  const chemList = chemListFor(cfgType);
  const doseList = dosageListFor(cfgType);
    const doc = document.createElement('div');
    doc.className = 'report-doc';
    doc.style.marginTop = '8px';

    let html = `
      <div class="report-head">
        <div>
          <h3>${label} service report</h3>
          <div class="rdate">${fmtDate(r.date)}</div>
        </div>
        <div class="report-badge"${r.skipped ? ' style="background:#FBEAE6;color:#B8492E;"' : ''}>${r.skipped ? 'Skipped' : 'Serviced'}</div>
      </div>`;

    // Skipped on this visit: said plainly, with the reason the technician gave
    if(r.skipped){
      html += '<div class="report-notes" style="border-color:#EFC9BC;"><strong style="color:var(--rust);">'
        + (r.wholeVisit ? 'Service skipped on this visit' : escapeSyncText(label) + ' skipped on this visit') + '</strong>'
        + (r.notes ? '<div style="margin-top:4px;">' + escapeSyncText(r.notes) + '</div>' : '') + '</div>';
    } else {
    html += '<div class="report-sec">Chemical readings</div><table class="report-table">';
    chemList.forEach(chem=>{
      const val = r[chem.key];
      const shown = (val !== '' && val !== undefined && val !== null) ? val : '—';
      const st = statusOf(chem, val);
      const tag = st ? ` <span class="status-tag ${st}">${st.toUpperCase()}</span>` : '';
      html += `<tr><td>${chem.label}${chem.unit ? ' (' + chem.unit + ')' : ''}</td><td>${shown}${tag}</td></tr>`;
    });
    html += '</table>';

    const used = doseList.filter(d=>{
      const v = r[d.key];
      return v !== '' && v !== undefined && v !== null && parseFloat(v) !== 0;
    });
    if(used.length){
      html += '<div class="report-sec">Chemicals Added</div><table class="report-table">';
      used.forEach(d=>{
        html += `<tr><td>${d.label}</td><td>${r[d.key]}${d.unit ? ' ' + d.unit : ''}</td></tr>`;
      });
      html += '</table>';
    }

    // Service performed (Oct 3): backwash, salt cell, and the pool's
    // after-photos buttons, as the app's report and the email list them
    const doneHere = [['filterBackwashed', 'Filter backwashed'], ['saltCellCleaned', 'Salt cell cleaned'],
      ['skimmerBasketEmptied', 'Skimmer basket emptied'], ['pumpBasketEmptied', 'Pump basket emptied'],
      ['poolSkimmed', 'Pool skimmed'], ['wallsBrushed', 'Walls brushed']].filter(([f]) => r[f]);
    if(doneHere.length){
      html += '<div class="report-sec">Service performed</div><table class="report-table">';
      doneHere.forEach(([, label]) => { html += '<tr><td>' + label + '</td><td>Yes</td></tr>'; });
      html += '</table>';
    }

    if(r.notes){
      html += '<div class="report-sec">Service notes</div>';
      html += `<div class="report-notes">${r.notes}</div>`;
    }
    }

    doc.innerHTML = html;
    repairsReportDom(r, doc);

    if(r.beforePhoto || r.photo){
      const secLabel = document.createElement('div');
      secLabel.className = 'report-sec';
      secLabel.textContent = 'Photos';
      doc.appendChild(secLabel);

      const wrap = document.createElement('div');
      wrap.className = 'report-photos';
      reportPhotoPairs(r).forEach(([lbl, data])=>{
        if(!data) return;
        const holder = document.createElement('div');
        const cap = document.createElement('div');
        cap.style.cssText = 'font-size:11px;color:var(--muted);margin-bottom:4px;text-align:center;';
        cap.textContent = lbl;
        const img = document.createElement('img');
        // A reference is fetched from the database; anything older is already
        // the image itself
        if(isPhotoRef(data)){
          resolvePhoto(data).then(src=>{ if(src) img.src = src; });
        } else {
          img.src = data;
        }
        img.alt = lbl + ' photo';
        img.addEventListener('click', ()=> openHistoryPhotoModal(r, fmtDate(r.date)));
        holder.appendChild(cap);
        holder.appendChild(img);
        wrap.appendChild(holder);
      });
      doc.appendChild(wrap);
    }

    // The same again at the foot of the report, so it can be read and then
    // removed without scrolling back to the bar
    const footer = document.createElement('div');
    footer.style.cssText = 'display:flex;justify-content:flex-end;margin-top:14px;'
      + 'padding-top:12px;border-top:1px solid var(--line);';
    const delOpen = document.createElement('button');
    delOpen.className = 'btn btn-ghost';
    delOpen.type = 'button';
    delOpen.textContent = 'Delete this visit';
    delOpen.style.cssText = 'width:auto;color:var(--rust);border-color:#EFC0B4;';
    delOpen.addEventListener('click', ()=> onDelete());
    footer.appendChild(delOpen);
    if(type !== 'skip') doc.appendChild(footer);

  // Start and finish on a map, for the office only (never emailed)
  if(r && r.visitLocation && (r.visitLocation.start || r.visitLocation.end)){
    const headText = doc.querySelector('.report-head > div') || doc;
    headText.appendChild(visitLocationButton(customer, r.visitLocation));
  }
  // The technician's video, for the office only (never emailed; kept 7 days)
  if(r && r.video){
    const headText = doc.querySelector('.report-head > div') || doc;
    const vids = [r.video].concat(r.videoMore || []).filter(Boolean);
    // One button for all of them; the window steps between. Download all beside it.
    headText.appendChild(visitVideoButton(vids));
    headText.appendChild(downloadAllVideosButton(vids));
  }
  return doc;
}

function localDayOfStamp(stamp){
  const d = new Date(stamp);
  if(isNaN(d)) return String(stamp || '').slice(0, 10);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Gone everywhere: Service reports, WorkCenter History, and (with the next
// sync) the server and every phone
function removeWorkOrderVisits(ids){
  const set = new Set(ids.map(String));
  lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !(j && set.has(String(j.id)))));
  lsSet('jobSubmissions', (lsGet('jobSubmissions') || []).filter(x => !(x && x.kind === 'work order' && set.has(String(x.sourceId)))));
  set.forEach(id => { if(historyOpenId === 'wo:' + id) historyOpenId = null; });
  try{ if(document.getElementById('wcSubmittedList')) renderSubmittedHistory('work order'); }catch(e){ weirProblem('removeWorkOrderVisits', e); }
}

// A finished filter clean, gone everywhere (Oct 3)
// Pool drains taken off (Oct 15), as filter cleans are
function removePoolDrainVisits(ids){
  const set = new Set(ids.map(String));
  lsSet('scheduledPoolDrains', (lsGet('scheduledPoolDrains') || []).filter(f => !(f && set.has(String(f.id)))));
}

function removeFilterCleanVisits(ids){
  const set = new Set(ids.map(String));
  lsSet('scheduledFilterCleans', (lsGet('scheduledFilterCleans') || []).filter(f => !(f && set.has(String(f.id)))));
  set.forEach(id => { if(historyOpenId === 'fc:' + id) historyOpenId = null; });
}

async function deleteWorkOrderVisit(customerId, j){
  const num = j.workOrderNumber ? ' #' + quoteNumberText(j.workOrderNumber) : '';
  const sure = await confirmDialog(
    'Delete ' + (j._clean ? 'this filter clean' : j._drain ? 'this ' + String(j._drainLabel || 'pool drain').toLowerCase() : 'work order' + num) + ' from ' + fmtDate((j.date || '') + 'T12:00:00') + '?\n\n'
    + 'It is removed for good from Jobs' + (j._clean || j._drain ? '' : ' and WorkCenter History') + ', on every device, and cannot be brought back.',
    'Delete for good');
  if(!sure) return;
  if(j._clean) removeFilterCleanVisits([j.id]); else if(j._drain) removePoolDrainVisits([j.id]); else removeWorkOrderVisits([j.id]);
  try{ renderCustomerWorkOrders(customerId); }catch(e){}
  showToast(j._clean ? 'Filter clean deleted' : j._drain ? (j._drainLabel || 'Pool drain') + ' deleted' : 'Work order deleted');
}

function renderWorkOrderReportRow(histList, customerId, customer, name, v, repKey, redrawRep){
  const j = v.wo;
  const isOpen = historyOpenId === v.id;
  const repTick = selectionTick(repKey, v.id, redrawRep);
  const bar = document.createElement('div');
  bar.dataset.histId = v.id;
  bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;'
    + 'padding:11px 12px;border:1px solid var(--line);border-radius:10px;margin-top:8px;'
    + 'cursor:pointer;user-select:none;background:' + (isOpen ? 'var(--teal-pale)' : 'var(--card)') + ';';
  const when = document.createElement('div');
  when.style.cssText = 'font-size:13.5px;font-weight:600;color:var(--ink);min-width:0;';
  when.textContent = fmtDate(v.date);
  const tag = document.createElement('span');
  tag.style.cssText = 'margin-left:10px;font-family:\'JetBrains Mono\',monospace;font-size:10.5px;font-weight:600;'
    + 'letter-spacing:0.07em;text-transform:uppercase;color:var(--ink);padding:3px 7px;border-radius:6px;'
    + 'background:' + (isOpen ? 'var(--card)' : 'var(--teal-pale)') + ';';
  tag.textContent = j._clean ? 'Filter clean' : 'Work order' + (j.workOrderNumber ? ' #' + quoteNumberText(j.workOrderNumber) : '');
  when.appendChild(tag);
  const what = document.createElement('span');
  what.style.cssText = 'font-weight:500;color:var(--muted);margin-left:8px;font-size:12.5px;';
  what.textContent = j._clean ? (j.groupName || '') : (j.title || '');
  when.appendChild(what);
  const right = document.createElement('div');
  right.style.cssText = 'display:flex;align-items:center;gap:10px;flex-shrink:0;';
  const ago = document.createElement('div');
  ago.style.cssText = 'font-size:12px;color:var(--muted);';
  ago.textContent = howLongAgo(v.date) + (isOpen ? '  \u25b4' : '  \u25be');
  right.appendChild(ago);
  const del = document.createElement('button');
  del.className = 'btn btn-ghost';
  del.type = 'button';
  del.textContent = 'Delete';
  del.title = j._clean ? 'Delete this filter clean for good' : 'Delete this work order for good';
  del.style.cssText = 'width:auto;padding:4px 10px;font-size:11.5px;color:var(--rust);border-color:#EFC0B4;';
  del.addEventListener('click', e=>{ e.stopPropagation(); deleteWorkOrderVisit(customerId, j); });
  right.appendChild(del);
  if(repTick){
    const lead = document.createElement('div');
    lead.style.cssText = 'display:flex;align-items:center;min-width:0;';
    lead.appendChild(repTick); lead.appendChild(when);
    bar.appendChild(lead);
  } else bar.appendChild(when);
  bar.appendChild(right);
  bar.addEventListener('click', ()=>{
    if(listSel(repKey).on){ toggleSelected(repKey, v.id, redrawRep); return; }
    historyOpenId = isOpen ? null : v.id;
    historyOpenBody = null;
    showHistory(selectedHistoryCustomerId, name);
  });
  histList.appendChild(bar);
  if(isOpen) histList.appendChild(buildWorkOrderDoc(customerId, j));
}

// How long a job took, as the app shows it (Oct 10)
function jobDurationText(ms){
  const sec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s2 = sec % 60;
  return h ? h + 'h ' + m + 'm' : m ? m + 'm ' + s2 + 's' : s2 + 's';
}

// Time on the job in a pale teal pill with a clock (Oct 25)
function jobTimePill(ms){
  return '<span class="job-time-pill"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>Time on the job <b>'
    + escapeSyncText(jobDurationText(ms)) + '</b></span>';
}

function buildWorkOrderDoc(customerId, j){
  const esc = escapeSyncText;
  const doc = document.createElement('div');
  doc.className = 'report-doc';
  doc.style.marginTop = '8px';
  const num = j.workOrderNumber ? ' #' + quoteNumberText(j.workOrderNumber) : '';
  const by = j.doneBy === 'office' ? 'the office' : (technicianNameById(j.doneBy || j.technicianId) || 'a technician');
  const items = (j.lineItems || []).filter(li => li && String(li.description || '').trim());
  let total = 0, rows = '';
  items.forEach(li=>{
    const qty = Number(li.qty) || 1, price = Number(li.price) || 0;
    total += qty * price;
    rows += '<tr><td>' + esc(li.description) + '</td>'
      + '<td style="text-align:right;color:var(--muted);font-family:\'Inter\',sans-serif;font-weight:500;white-space:nowrap;">'
      + qty + ' \u00d7 ' + workOrderMoney(price) + '</td>'
      + '<td style="width:90px;">' + workOrderMoney(qty * price) + '</td></tr>';
  });
  if(items.length){
    rows += '<tr><td style="color:var(--ink);font-weight:600;border-bottom:none;">Total</td><td style="border-bottom:none;"></td>'
      + '<td style="color:var(--gold);border-bottom:none;">' + workOrderMoney(total) + '</td></tr>';
  }
  doc.innerHTML = '<div class="report-head"><div>'
    + '<h3>' + (j._clean ? 'Filter clean' : j._drain ? esc(j._drainLabel || 'Pool drain') : 'Work order' + esc(num)) + '</h3>'
    + '<div class="rdate">Scheduled for <b>' + esc(fmtDate((j.date || '') + 'T12:00:00')) + '</b>'
    + (j.doneAt ? ' &nbsp;\u00b7&nbsp; Submitted <b>' + esc(fmtDate(j.doneAt)) + ' at '
       + esc(new Date(j.doneAt).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})) + '</b>' : '') + '</div>'
    // Submitted by, with the time on the job in its pill to the right (Oct 25)
    + '<div class="rdate rdate-row"><span>Submitted by <b>' + esc(by) + '</b></span>'
    + (j.doneDurationMs ? jobTimePill(j.doneDurationMs) : '') + '</div>'
    + '</div><div class="report-badge">Completed</div></div>'
    + (items.length ? '<div class="report-sec">' + (j._drain ? 'Extra work' : 'Line items') + '</div><table class="report-table">' + rows + '</table>' : '')
    + (j.notes ? '<div class="report-sec">Work order notes</div><div class="report-notes">' + esc(j.notes) + '</div>' : '')
    + ((j.doneReplacements || []).length ? '<div class="report-sec">Needs replacing</div><div class="report-notes">' + esc(j.doneReplacements.join(', ')) + '</div>' : '')
    + (splitDrainChecks(j.doneExtraWork)[0].length ? '<div class="report-sec">Before draining</div><div class="report-notes">' + esc(splitDrainChecks(j.doneExtraWork)[0].map(t => t + ' \u2713').join(' \u00b7 ')) + '</div>' : '')
    + (splitDrainChecks(j.doneExtraWork)[1].length ? '<div class="report-sec">Extra work done</div><div class="report-notes">' + esc(splitDrainChecks(j.doneExtraWork)[1].join(', ')) + '</div>' : '')
    + (j.doneNotes ? '<div class="report-sec">Technician\u2019s notes</div><div class="report-notes">' + esc(j.doneNotes) + '</div>' : '')
    + (j.donePhoto ? '<div class="report-sec">' + ((j.donePhotoMore || []).length ? 'Photos' : 'Photo') + '</div><div class="report-photos" data-wo-photo>'
       + '<span style="font-size:12.5px;color:var(--muted);">Loading the photo\u2026</span></div>' : '');

  // The photo, full size when pressed
  if(j.donePhoto){
    const wrap = doc.querySelector('[data-wo-photo]');
    Promise.all([j.donePhoto].concat(j.donePhotoMore || []).map(r => resolvePhoto(r))).then(list=>{
      const srcs = list.filter(Boolean);
      if(!srcs.length){ wrap.firstChild.textContent = 'The photos haven\u2019t reached the office yet. They come with the technician\u2019s next sync.'; return; }
      wrap.innerHTML = '';
      const shown = srcs.map((src, i) => [srcs.length > 1 ? 'Photo ' + (i + 1) : 'Photo', src]);
      srcs.forEach((src, i)=>{
        const img = document.createElement('img');
        img.src = src;
        img.alt = 'Photo ' + (i + 1);
        img.addEventListener('click', ()=> openPhotoWindow(shown, fmtDate(j.doneAt || ((j.date || '') + 'T12:00:00'))));
        wrap.appendChild(img);
      });
    });
  }
  // The video, beside the heading as on a visit (office only, kept 7 days)
  if(j.doneVideo){
    const headText = doc.querySelector('.report-head > div');
    const vids = [j.doneVideo].concat(j.doneVideoMore || []).filter(Boolean);
    headText.appendChild(visitVideoButton(vids));
    headText.appendChild(downloadAllVideosButton(vids));
  }
  // Delete at the foot, as on a visit
  const footer = document.createElement('div');
  footer.style.cssText = 'display:flex;justify-content:flex-end;margin-top:14px;padding-top:12px;border-top:1px solid var(--line);';
  const delOpen = document.createElement('button');
  delOpen.className = 'btn btn-ghost';
  delOpen.type = 'button';
  delOpen.textContent = j._clean ? 'Delete this filter clean' : j._drain ? 'Delete this ' + String(j._drainLabel || 'pool drain').toLowerCase() : 'Delete this work order';
  delOpen.style.cssText = 'width:auto;color:var(--rust);border-color:#EFC0B4;';
  delOpen.addEventListener('click', ()=> deleteWorkOrderVisit(customerId, j));
  footer.appendChild(delOpen);
  doc.appendChild(footer);
  return doc;
}

// Every report on a customer's Service reports, newest first: visits, and the
// work orders and filter cleans submitted from the field (Oct 3)
function historyEntriesFor(customer){
  const cid = customer.id;
  // Work orders and filter cleans live in Quotes & Orders now (Oct 3)
  void cid;
  return reportVisitsFor(customer);
}

// From WorkCenter → Work Order → History: the customer's Service reports, with
// that work order opened and in view (Oct 3)
function openWorkOrderReport(customerId, jobId){ return openJobReport(customerId, 'wo:' + jobId); }

function openJobReport(customerId, key){
  // Opens in Quotes & Orders, with that one opened and in view (Oct 3)
  const c = (customers || []).find(x => x && String(x.id) === String(customerId));
  if(!c){ showToast('This customer is no longer on file'); return; }
  switchView('customers');
  viewCustomer(c);
  const tab = document.querySelector('#profileTabControl .history-type-btn[data-tab="workorders"]');
  if(tab) tab.click();
  const found = qoEntriesFor(c.id).some(x => x.key === key);
  qoOpenId = found ? key : null;
  try{ renderCustomerWorkOrders(c.id); }catch(e){}
  if(!found){ showToast('That one is no longer here \u2014 showing everything for this customer'); return; }
  setTimeout(()=>{
    const bar = document.querySelector('#custWorkOrderList [data-qo-id="' + key + '"]');
    if(bar) bar.scrollIntoView({block: 'start'});
  }, 0);
}

function showHistory(customerId, name){
  try{ syncHistoryDateClear(); }catch(e){ weirProblem('showHistory', e); }
  selectedHistoryCustomerId = customerId;
  const customer = customers.find(c => c.id === customerId);
  if(!customer) return;

  document.getElementById('historyTitle').textContent = 'Service reports';
  const headEl = document.getElementById('historyHead');
  if(headEl) headEl.style.display = 'none';
  // One list for every body of water: no tabs above it
  const seg = document.getElementById('historySegControl');
  if(seg) seg.style.display = 'none';

  let list = historyEntriesFor(customer);
  const countEl = document.getElementById('historyCount');
  if(countEl) countEl.textContent = list.length ? list.length + (list.length === 1 ? ' report' : ' reports') : '';
  const selSlot = document.getElementById('historySelectSlot');
  if(selSlot) selSlot.innerHTML = '';
  const woDay = j => j.doneAt ? localDayOfStamp(j.doneAt) : (j.date || '');
  if(historyDateFilter){
    list = list.filter(v => v.wo ? (woDay(v.wo) === historyDateFilter || v.wo.date === historyDateFilter)
      : v.parts.some(p => (p.r.date || '').slice(0, 10) === historyDateFilter));
  }

  const histList = document.getElementById('historyList');
  if(list.length === 0){
    histList.innerHTML = emptyState(historyDateFilter
      ? 'No service report on that date.'
      : 'No service reports yet for this customer.');
    return;
  }

  histList.innerHTML = '';
  // Only the one opened last time survives a redraw
  if(historyOpenId && !list.some(v => v.id === historyOpenId)) historyOpenId = null;

  const type = 'visits';
  const pageKey = customerId + '|' + type + '|' + (historyDateFilter || '');
  if(pageKey !== historyPageKey){ historyPageKey = pageKey; historyPage = 1; }
  const totalPages = Math.max(1, Math.ceil(list.length / HISTORY_PER_PAGE));
  historyPage = Math.min(totalPages, Math.max(1, historyPage));
  const pageStart = (historyPage - 1) * HISTORY_PER_PAGE;
  const fullCount = list.length;
  list = list.slice(pageStart, pageStart + HISTORY_PER_PAGE);

  const repKey = 'reports:' + customerId;
  const redrawRep = () => showHistory(selectedHistoryCustomerId, name);
  const byId = {};
  list.forEach(v => { byId[v.id] = v; });
  const selRow = selectionBar(repKey, list.map(v => v.id), 'service report', ids=>{
    ids.forEach(id => { const v = byId[id]; if(v) v.parts.forEach(pt => removeHistoryReport(customerId, pt.type, pt.r.id, true)); });
    // A work order selected goes everywhere, as its own Delete does
    const woIds = ids.filter(id => byId[id] && byId[id].wo && !byId[id].wo._clean).map(id => String(byId[id].wo.id));
    if(woIds.length) removeWorkOrderVisits(woIds);
    const fcIds = ids.filter(id => byId[id] && byId[id].wo && byId[id].wo._clean).map(id => String(byId[id].wo.id));
    if(fcIds.length) removeFilterCleanVisits(fcIds);
  }, redrawRep);
  selRow.style.margin = '0';
  if(selSlot) selSlot.appendChild(selRow); else histList.appendChild(selRow);

  list.forEach(v=>{
    if(v.wo){ renderWorkOrderReportRow(histList, customerId, customer, name, v, repKey, redrawRep); return; }
    const bar = document.createElement('div');
    bar.dataset.histId = v.id;
    const isOpen = historyOpenId === v.id;
    const repTick = selectionTick(repKey, v.id, redrawRep);
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;'
      + 'padding:11px 12px;border:1px solid var(--line);border-radius:10px;margin-top:8px;'
      + 'cursor:pointer;user-select:none;background:' + (isOpen ? 'var(--teal-pale)' : 'var(--card)') + ';';
    const when = document.createElement('div');
    when.style.cssText = 'font-size:13.5px;font-weight:600;color:var(--ink);min-width:0;';
    when.textContent = fmtDate(v.date);
    const which = document.createElement('span');
    which.style.cssText = 'font-weight:500;color:var(--muted);margin-left:10px;font-size:12.5px;';
    which.textContent = v.parts.map(p => p.label + (p.r && p.r.skipped ? ' (skipped)' : '')).join(' \u00b7 ');
    when.appendChild(which);
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:10px;flex-shrink:0;';
    // Completed or Skipped, in the badge Quotes & Orders uses (Oct 3)
    const skippedVisit = v.parts.length && v.parts.every(p => p.type === 'skip' || (p.r && p.r.skipped));
    const mark = document.createElement('span');
    mark.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:92px;padding:4px 0;border-radius:7px;'
      + 'font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#fff;flex-shrink:0;'
      + 'background:' + (skippedVisit ? 'var(--rust)' : 'var(--green)') + ';';
    mark.textContent = skippedVisit ? 'SKIPPED' : 'COMPLETED';
    right.appendChild(mark);
    // One width for "how long ago", so the badges stand in one column (Oct 3)
    const ago = document.createElement('div');
    ago.style.cssText = 'font-size:12px;color:var(--muted);width:104px;text-align:right;white-space:nowrap;flex-shrink:0;';
    ago.textContent = howLongAgo(v.date) + (isOpen ? '  \u25b4' : '  \u25be');
    right.appendChild(ago);
    const del = document.createElement('button');
    del.className = 'btn btn-ghost';
    del.type = 'button';
    del.textContent = 'Delete';
    del.title = 'Delete this report for good';
    del.style.cssText = 'width:auto;padding:4px 10px;font-size:11.5px;color:var(--rust);border-color:#EFC0B4;';
    del.addEventListener('click', (e)=>{
      e.stopPropagation();                 // not a press on the bar
      deleteHistoryVisit(customerId, v);
    });
    // A skipped visit is undone with Reservice on the phone, not deleted here
    // A skipped visit has no bin, but keeps its space so the row lines up
    if(v.parts.every(p => p.type === 'skip')) del.style.visibility = 'hidden';
    // Resend (Oct 14): the report emailed to the customer again, the normal way
    const resend = document.createElement('button');
    resend.className = 'btn btn-ghost';
    resend.type = 'button';
    resend.textContent = 'Resend';
    resend.title = 'Email this report to the customer again';
    resend.style.cssText = 'width:auto;padding:4px 10px;font-size:11.5px;';
    resend.addEventListener('click', async (e)=>{
      e.stopPropagation();                 // not a press on the bar
      if(resend.disabled) return;
      resend.disabled = true; resend.textContent = 'Sending\u2026';
      try{ await resendServiceReport(customer, v); }
      finally{ resend.disabled = false; resend.textContent = 'Resend'; }
    });
    if(v.parts.every(p => p.type === 'skip')) resend.style.visibility = 'hidden';
    right.appendChild(resend);
    right.appendChild(del);
    if(repTick){
      const lead = document.createElement('div');
      lead.style.cssText = 'display:flex;align-items:center;min-width:0;';
      lead.appendChild(repTick); lead.appendChild(when);
      bar.appendChild(lead);
    } else bar.appendChild(when);
    bar.appendChild(right);
    bar.addEventListener('click', ()=>{
      // While selecting, a press ticks the visit instead of opening it
      if(listSel(repKey).on){ toggleSelected(repKey, v.id, redrawRep); return; }
      historyOpenId = isOpen ? null : v.id;
      historyOpenBody = null;
      showHistory(selectedHistoryCustomerId, name);
    });
    histList.appendChild(bar);

    if(!isOpen) return;

    // Inside the report: a tab for each body of water in this visit
    const part = v.parts.find(p => p.type === historyOpenBody) || v.parts[0];
    if(v.parts.length > 1){
      const tabs = document.createElement('div');
      tabs.className = 'seg-control';
      tabs.style.marginTop = '8px';
      v.parts.forEach(p=>{
        const t = document.createElement('button');
        t.type = 'button';
        t.className = 'history-type-btn' + (p === part ? ' active' : '');
        t.textContent = p.label;
        t.addEventListener('click', (e)=>{
          e.stopPropagation();
          historyOpenBody = p.type;
          showHistory(selectedHistoryCustomerId, name);
        });
        tabs.appendChild(t);
      });
      histList.appendChild(tabs);
    }
    histList.appendChild(buildReportDoc(customerId, name, customer, part.type, part.r, ()=> deleteHistoryVisit(customerId, v)));
  });

  markOpenRow(histList, '[data-hist-id]', r => r.dataset.histId === historyOpenId);
  // Page numbers, only once there's more than one page. Built the same way as
  // the customer list's.
  if(totalPages > 1){
    const again = ()=> showHistory(customerId, name);
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);';

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.textContent = '\u2039';
    prev.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
    prev.disabled = historyPage === 1;
    if(prev.disabled) prev.style.opacity = '0.35';
    prev.addEventListener('click', ()=>{ if(historyPage > 1){ historyPage--; again(); } });
    pager.appendChild(prev);

    for(let p = 1; p <= totalPages; p++){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      const isCurrent = p === historyPage;
      b.dataset.historyPage = String(p);
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;font-family:\'JetBrains Mono\',monospace;'
        + (isCurrent
          ? 'background:var(--teal-deep);color:var(--card);border:1px solid var(--teal-deep);'
          : 'background:var(--card);color:var(--ink);border:1px solid var(--line);');
      b.addEventListener('click', ()=>{ historyPage = p; again(); });
      pager.appendChild(b);
    }

    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = '\u203a';
    next.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
    next.disabled = historyPage === totalPages;
    if(next.disabled) next.style.opacity = '0.35';
    next.addEventListener('click', ()=>{ if(historyPage < totalPages){ historyPage++; again(); } });
    pager.appendChild(next);

    const info = document.createElement('div');
    info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info.textContent = 'Showing ' + (pageStart + 1) + '\u2013' + Math.min(pageStart + HISTORY_PER_PAGE, fullCount)
      + ' of ' + fullCount;
    pager.appendChild(info);

    histList.appendChild(pager);
  }
}

// A visit's before and after photos, up to three each, labelled and numbered
// in the order taken ("After 1", "After 2"), just "Before" / "After" when one
function reportPhotoPairs(r){
  const out = [];
  const add = (word, list)=>{
    const all = list.filter(Boolean);
    all.forEach((d, i)=> out.push([word + (all.length > 1 ? ' ' + (i + 1) : ''), d]));
  };
  add('Before', [r.beforePhoto].concat(r.beforePhotoMore || []));
  add('After', [r.photo].concat(r.photoMore || []));
  return out;
}

async function openHistoryPhotoModal(source, dateLabel){
  // Accepts either a reading (with beforePhoto / photo, and up to two more of
  // each) or a single data URL. Any may be a database reference.
  if(source && typeof source === 'object'){
    const pairs = reportPhotoPairs(source);
    const shown = [];
    for(const [label, ref] of pairs){
      const data = await resolvePhoto(ref);
      if(data) shown.push([label, data]);
    }
    return openPhotoWindow(shown, dateLabel);
  }
  const single = await resolvePhoto(typeof source === 'string' ? source : null);
  return openPhotoWindow(single ? [['After', single]] : [], dateLabel);
}

async function openPhotoWindow(shownList, dateLabel){

  const shot = (label, data)=> data ? `
    <div style="margin-bottom:14px;">
      <div style="display:table;font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:600;color:var(--ink);background:var(--teal-pale);text-transform:uppercase;letter-spacing:0.06em;padding:3px 8px;border-radius:6px;margin-bottom:6px;">${label}</div>
      <img src="${data}" style="width:100%;border-radius:10px;border:1px solid var(--line);display:block;" alt="${label} photo">
    </div>` : '';

  const body = shownList.length
    ? shownList.map(([label, data]) => shot(label, data)).join('')
    : '<p style="font-size:13px;color:var(--muted);margin:0 0 14px;">No photo was taken on this visit.</p>';

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:520px;max-height:86vh;overflow-y:auto;">
      <h3 style="font-size:15px;margin:0 0 12px;">Photos — ${dateLabel}</h3>
      ${body}
      <div class="btn-row">
        <button class="btn btn-primary" id="historyPhotoClose">Close</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  // A picture closes from Close, a click anywhere outside it, or Escape
  // (an exception to windows closing only from their buttons, Sept 30)
  overlay.dataset.closesOutside = '1';
  const onKey = (e)=>{
    if(e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    cleanup();
  };
  const cleanup = ()=>{
    document.removeEventListener('keydown', onKey, true);
    if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
  };
  overlay.querySelector('#historyPhotoClose').addEventListener('click', cleanup);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) cleanup(); });
  document.addEventListener('keydown', onKey, true);
}

function applyProfileTab(){
  // Keep the customer's name on screen whichever tab is open
  const nameEl = document.getElementById('profileCustomerName');
  if(nameEl){
    const cust = (profileCustomerId || editingId) ? customers.find(x => x.id === (profileCustomerId || editingId)) : null;
    // First name first here — lists stay "Last, First" for sorting, but the
    // heading reads the way you would say it. Adding one: "New customer".
    nameEl.textContent = cust ? (cust.name || '').trim() : (isEditingCustomerForm ? 'New customer' : '');
  }

  const activeBtn = document.querySelector('#profileTabControl .history-type-btn.active');
  const tab = activeBtn ? activeBtn.dataset.tab : 'profile';
  const onProfile = tab === 'profile';
  document.getElementById('customerProfileCard').style.display = (onProfile && !isEditingCustomerForm) ? 'block' : 'none';
  document.getElementById('formCard').style.display = (onProfile && isEditingCustomerForm) ? 'block' : 'none';
  document.getElementById('equipmentPhotosCard').style.display = tab === 'equipment' ? 'block' : 'none';
  document.getElementById('historyCard').style.display = tab === 'history' ? 'block' : 'none';
  const woCard = document.getElementById('workOrdersCard');
  if(woCard) woCard.style.display = tab === 'workorders' ? 'block' : 'none';
  if(tab === 'workorders' && editingId) renderCustomerWorkOrders(editingId);
}

function showCustomerProfileView(){
  const profileTabsCard = document.getElementById('profileTabsCard');
  document.getElementById('allCustomersCard').style.display = 'none';
  isEditingCustomerForm = false;
  profileTabsCard.style.display = 'block';
  applyProfileTab();
  document.getElementById('customerList').style.display = 'none';
  document.getElementById('addCustomerCard').style.display = 'none';
  document.getElementById('backToListCard').style.display = 'block';
  refreshCustomerStepButtons();
  clearCustomerSearchField();
  hideCustomerSearchSuggestions();
  // Opening a customer brings their profile into view; stepping to the
  // previous or next one leaves the page where it was scrolled to
  if(!keepProfileTab) scrollProfileIntoView();
}

// Opening a profile scrolls down past the green banner, but stops with the
// Back to Customer List / Previous / Next card still at the top of the screen
// (Oct 2; it used to scroll that card out of sight)
function scrollProfileIntoView(){
  const card = document.getElementById('backToListCard');
  if(!card || card.style.display === 'none') return;
  const top = card.getBoundingClientRect().top + window.scrollY - 12;
  window.scrollTo({top: Math.max(0, top), behavior: 'smooth'});
}

function showCustomerForm(){
  const profileTabsCard = document.getElementById('profileTabsCard');
  document.getElementById('allCustomersCard').style.display = 'none';
  isEditingCustomerForm = true;
  if(!keepProfileTab){
    document.querySelectorAll('#profileTabControl .history-type-btn').forEach(b=>{
      b.classList.toggle('active', b.dataset.tab === 'profile');
    });
  }
  profileTabsCard.style.display = 'block';
  applyProfileTab();
  document.getElementById('customerList').style.display = 'none';
  document.getElementById('addCustomerCard').style.display = 'none';
  document.getElementById('backToListCard').style.display = 'block';
  clearCustomerSearchField();
  hideCustomerSearchSuggestions();
  // Opening a customer brings their profile into view; stepping to the
  // previous or next one leaves the page where it was scrolled to
  if(!keepProfileTab) scrollProfileIntoView();
}

function hideCustomerForm(){
  document.getElementById('allCustomersCard').style.display = 'block';
  isEditingCustomerForm = false;
  document.getElementById('formCard').style.display = 'none';
  document.getElementById('customerProfileCard').style.display = 'none';
  document.getElementById('profileTabsCard').style.display = 'none';
  document.getElementById('equipmentPhotosCard').style.display = 'none';
  document.getElementById('historyCard').style.display = 'none';
  const woCard = document.getElementById('workOrdersCard');
  if(woCard) woCard.style.display = 'none';
  document.getElementById('addCustomerCard').style.display = 'block';
  document.getElementById('backToListCard').style.display = 'none';
  document.getElementById('customerList').style.display = 'block';
  clearCustomerSearchField();
  customerSearchTerm = '';
  hideCustomerSearchSuggestions();
  renderList();
}

function resizeImageFile(file, maxDim, quality){
  return new Promise((resolve, reject)=>{
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Could not load image'));
      img.onload = () => {
        let { width, height } = img;
        if(width > maxDim || height > maxDim){
          if(width > height){
            height = Math.round(height * (maxDim / width));
            width = maxDim;
          } else {
            width = Math.round(width * (maxDim / height));
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, width, height);

        // WebP is about a third smaller than JPEG at the same size and quality,
        // with no visible difference. Falls back to JPEG if a browser refuses.
        let out = canvas.toDataURL('image/webp', quality);
        if(out.indexOf('data:image/webp') !== 0){
          out = canvas.toDataURL('image/jpeg', quality);
        }
        resolve(out);
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

// {field on the equipment item, field on a visit, words}, or null when this
// piece of equipment has nothing to date
function equipmentServiceFor(type, item){
  const base = baseEquipmentType(type);
  if(base === 'Filter' && item && (item.filterTypeChoice === 'Sand' || item.filterTypeChoice === 'DE')){
    return {field: 'lastBackwashed', visitField: 'filterBackwashed', verb: 'Backwashed', lastWords: 'Last backwashed', title: 'When was the filter last backwashed?'};
  }
  if(base === 'Chlorination' && item && item.chlorinationChoice === 'Salt Cell'){
    return {field: 'saltCellCleanedOn', visitField: 'saltCellCleaned', verb: 'Cleaned', lastWords: 'Last cleaned', title: 'When was the salt cell last cleaned?'};
  }
  return null;
}

// The later of the date set here and the last visit a technician ticked it on
function equipmentServiceLast(item, service){
  let best = item && item[service.field] ? String(item[service.field]).slice(0, 10) : '';
  const list = editingId ? (lsGet('readings:' + editingId) || []) : [];
  list.forEach(r=>{
    if(!r || !r[service.visitField]) return;
    const d = new Date(r.date || r.timestamp || 0);
    if(isNaN(d)) return;
    const iso = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
    if(iso > best) best = iso;
  });
  return best;
}

function equipmentServiceButton(type, service){
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost';
  btn.style.cssText = 'width:auto;flex:0 0 auto;padding:6px 10px;font-size:12px;white-space:nowrap;';
  const it = currentEquipmentItems.find(i => i.type === type);
  const last = equipmentServiceLast(it, service);
  btn.textContent = last
    ? service.lastWords + ' ' + new Date(last + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'})
    : service.lastWords + ': set date';
  btn.title = service.title;
  btn.addEventListener('click', (e)=>{ e.stopPropagation(); openEquipmentServiceDate(type, service); });
  return btn;
}

// The Cleaning frequency / Backwash frequency button under the date button (Dec 26):
// shows the customer's own number once they have one
function equipmentFrequencyButton(type, kind){
  const info = cleaningInfo(kind);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost cleaning-frequency-btn';
  btn.style.cssText = 'width:100%;flex:0 0 auto;padding:6px 10px;font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  const it = currentEquipmentItems.find(i => i.type === type);
  const own = cleaningCustomWeeks(it);
  btn.textContent = own ? info.everyWords + ' ' + own + (own === 1 ? ' week' : ' weeks') : info.buttonWords;
  btn.addEventListener('click', (e)=>{ e.stopPropagation(); openCleaningFrequencyWindow(type, kind); });
  return btn;
}

// Customize: this customer's number. All customers: the company's number for every one
// that has no number of their own. In weeks, 1 or more.
function openCleaningFrequencyWindow(type, kind){
  const info = cleaningInfo(kind);
  const it = ensureEquipmentItem(type);
  const cust = customers.find(c => c.id === editingId);
  const who = cust ? displayName(cust.name) : 'This customer';
  const last = equipmentServiceLast(it, equipmentServiceFor(type, it) || {field: info.doneField, visitField: info.visitField});
  let mode = 'customize';
  let own = cleaningCustomWeeks(it) || cleaningDefaultWeeks(kind);
  let all = cleaningDefaultWeeks(kind);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:400px;width:100%;">'
    + '<h3 style="font-size:15px;margin:0 0 10px;"></h3>'
    + '<div class="seg-control" id="cfqSeg" style="margin-bottom:14px;">'
    + '<button type="button" class="history-type-btn active" data-mode="customize">Customize</button>'
    + '<button type="button" class="history-type-btn" data-mode="all">All customers</button></div>'
    + '<div id="cfqBody"></div></div>';
  overlay.querySelector('h3').textContent = info.buttonWords;
  document.body.appendChild(overlay);
  const body = overlay.querySelector('#cfqBody');
  const shut = ()=> overlay.remove();
  overlay.addEventListener('click', e=>{ if(e.target === overlay) shut(); });
  const note = (t)=>{ const p = document.createElement('p'); p.style.cssText = 'font-size:12.5px;color:var(--muted);margin:8px 0 14px;'; p.textContent = t; return p; };
  const draw = ()=>{
    overlay.querySelectorAll('#cfqSeg .history-type-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    body.innerHTML = '';
    const line = document.createElement('div');
    line.style.cssText = 'display:flex;align-items:center;gap:10px;font-size:14px;flex-wrap:wrap;';
    const lead = document.createElement('span'); lead.textContent = mode === 'customize' ? who + ': every' : 'Every';
    const num = shopStepper(mode === 'customize' ? own : all, n => { if(mode === 'customize') own = n; else all = n; refreshNote(); }, 'cfqWeeks');
    const tail = document.createElement('span'); tail.textContent = 'weeks';
    line.appendChild(lead); line.appendChild(num); line.appendChild(tail);
    body.appendChild(line);
    const noteBox = document.createElement('div'); body.appendChild(noteBox);
    const refreshNote = ()=>{
      noteBox.innerHTML = '';
      if(mode === 'customize'){
        let t = last ? info.lastWords + ' ' + cleaningShortDate(last) + ', so next due ' + cleaningShortDate((()=>{ const d = new Date(last + 'T12:00:00'); d.setDate(d.getDate() + own * 7); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); })()) + '. ' : '';
        noteBox.appendChild(note(t + 'Company default is ' + cleaningDefaultWeeks(kind) + ' weeks.'));
      } else {
        noteBox.appendChild(note('Applies to every ' + (kind === 'salt' ? 'salt cell' : 'sand and DE filter') + ' customer, except those with their own customized number.'));
      }
    };
    refreshNote();
    const row = document.createElement('div'); row.className = 'btn-row';
    const mk = (label, cls, fn)=>{ const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label; b.addEventListener('click', fn); row.appendChild(b); return b; };
    if(mode === 'customize'){
      mk('Use company default', 'btn btn-ghost', ()=>{
        delete it.cleanEveryWeeks;
        persistCurrentEquipmentItems(); shut(); renderEquipmentTypeList();
      });
      mk('Save', 'btn btn-primary', ()=>{
        it.cleanEveryWeeks = Math.max(1, own);
        persistCurrentEquipmentItems(); shut(); renderEquipmentTypeList();
        showToast(info.everyWords + ' ' + it.cleanEveryWeeks + ' weeks');
      });
    } else {
      mk('Cancel', 'btn btn-ghost', shut);
      mk('Save', 'btn btn-primary', ()=>{
        const saved = Object.assign({}, lsGet('cleaningDefaults') || {});
        saved[kind] = Math.max(1, all);
        lsSet('cleaningDefaults', saved);
        shut(); renderEquipmentTypeList();
        showToast('All customers: every ' + saved[kind] + ' weeks');
      });
    }
    body.appendChild(row);
  };
  overlay.querySelectorAll('#cfqSeg .history-type-btn').forEach(b => b.addEventListener('click', ()=>{ mode = b.dataset.mode; draw(); }));
  draw();
}

function openEquipmentServiceDate(type, service){
  const it = ensureEquipmentItem(type);
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:360px;width:100%;">'
    + '<h3 style="font-size:16px;margin:0 0 4px;"></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">The technicians\u2019 \u201clast done\u201d counts from this date, or from a later visit where they ticked it.</p>'
    + '<input type="date" data-date style="width:100%;margin-bottom:14px;">'
    + '<button class="btn btn-primary" type="button" data-save style="width:100%;">Save</button>'
    + '<button class="btn btn-ghost" type="button" data-clear style="width:100%;margin-top:8px;">Clear date</button>'
    + '<button class="btn btn-ghost" type="button" data-cancel style="width:100%;margin-top:8px;">Cancel</button></div>';
  overlay.querySelector('h3').textContent = service.title;
  const input = overlay.querySelector('[data-date]');
  input.value = it[service.field] ? String(it[service.field]).slice(0, 10) : today;
  input.max = today;
  const close = ()=> overlay.remove();
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.querySelector('[data-clear]').addEventListener('click', ()=>{
    delete it[service.field];
    persistCurrentEquipmentItems();
    close();
    renderEquipmentTypeList();
  });
  overlay.querySelector('[data-save]').addEventListener('click', ()=>{
    if(!input.value){ showToast('Pick a date'); return; }
    it[service.field] = input.value;
    persistCurrentEquipmentItems();
    close();
    renderEquipmentTypeList();
    showToast(service.verb + ' ' + new Date(input.value + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'}));
  });
  document.body.appendChild(overlay);
}

// Options the user defines for their own equipment types, kept globally by
// type name so every customer with that equipment gets the same buttons.
function customEquipmentOptions(type){
  const store = lsGet('equipmentChoices') || {};
  const list = store[baseEquipmentType(type)];
  return Array.isArray(list) ? list.slice() : [];
}

function saveCustomEquipmentOptions(type, options){
  const store = lsGet('equipmentChoices') || {};
  store[baseEquipmentType(type)] = options;
  lsSet('equipmentChoices', store);
}

// Lets the user build the button list for an equipment type they created
function openEquipmentOptionsModal(type, onDone){
  const base = baseEquipmentType(type);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:440px;max-height:80vh;display:flex;flex-direction:column;">
      <h3 style="font-size:15px;margin:0 0 4px;">Quick buttons for ${base}</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">These are added alongside the built-in choices and appear for every customer who has ${base}, so you only set them up once.</p>
      <div id="eqOptList" style="flex:1;overflow-y:auto;"></div>
      <div class="btn-row" style="margin-top:12px;">
        <button class="btn btn-ghost" id="eqOptAdd" style="flex:1;">+ Add a button</button>
        <button class="btn btn-primary" id="eqOptDone" style="width:auto;">Done</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  let opts = customEquipmentOptions(type);
  const listBox = overlay.querySelector('#eqOptList');

  function draw(){
    listBox.innerHTML = '';
    if(opts.length === 0){
      listBox.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:6px 0;">No buttons yet. Add one for each kind you want to choose from.</div>';
      return;
    }
    opts.forEach((opt, idx)=>{
      const row = document.createElement('div');
      row.dataset.reorderKey = 'opt' + idx;
      row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--line);';

      const grip = document.createElement('span');
      grip.textContent = '\u2261';
      grip.style.cssText = 'font-size:16px;color:var(--muted);flex-shrink:0;cursor:grab;';
      attachTouchReorder(grip, row, listBox, '[data-reorder-key]', (keys)=>{
        opts = keys.map(k => opts[parseInt(k.replace('opt',''), 10)]).filter(Boolean);
        saveCustomEquipmentOptions(type, opts);
        draw();
      });
      row.appendChild(grip);

      const input = document.createElement('input');
      input.value = opt;
      input.placeholder = 'Button name';
      input.style.cssText = 'flex:1;min-width:0;font-size:13px;padding:6px 8px;';
      input.addEventListener('change', ()=>{
        opts[idx] = input.value.trim();
        saveCustomEquipmentOptions(type, opts.filter(Boolean));
      });
      row.appendChild(input);

      const del = document.createElement('button');
      del.type = 'button';
      del.textContent = '\u00D7';
      del.style.cssText = 'flex:0 0 30px;width:30px;height:30px;padding:0;border:1px solid #EFC9BC;'
        + 'border-radius:8px;background:#fff;color:var(--rust);font-size:16px;cursor:pointer;';
      del.addEventListener('click', ()=>{
        opts.splice(idx, 1);
        saveCustomEquipmentOptions(type, opts);
        draw();
      });
      row.appendChild(del);

      listBox.appendChild(row);
    });
  }

  overlay.querySelector('#eqOptAdd').addEventListener('click', ()=>{
    opts.push('');
    saveCustomEquipmentOptions(type, opts);
    draw();
  });

  const close = ()=>{
    opts = opts.map(o => String(o || '').trim()).filter(Boolean);
    saveCustomEquipmentOptions(type, opts);
    document.body.removeChild(overlay);
    if(onDone) onDone();
  };
  overlay.querySelector('#eqOptDone').addEventListener('click', close);

  draw();
}

// ---- Filter sizes (Nov 5) ----
// The sizes are kept once for the whole company (with the equipment buttons),
// so every customer with a filter picks from the same list. A customer's own
// choice is kept on their filter as filterSize.
// Styles (Nov 5): every kind of equipment has its own list of styles, kept once
// for the company. The filter's is the list it started with as sizes
// (__filterSizes, chosen on the filter as filterSize); the rest are kept by type
// in __styles and chosen on the item as style.
function styleField(type){ return baseEquipmentType(type) === 'Filter' ? 'filterSize' : 'style'; }

function styleList(type){
  const store = lsGet('equipmentChoices') || {};
  if(baseEquipmentType(type) === 'Filter') return Array.isArray(store.__filterSizes) ? store.__filterSizes.slice() : [];
  const own = store.__styles && store.__styles[baseEquipmentType(type)];
  return Array.isArray(own) ? own.slice() : [];
}

function saveStyleList(type, list){
  const store = lsGet('equipmentChoices') || {};
  if(baseEquipmentType(type) === 'Filter') store.__filterSizes = list;
  else { store.__styles = Object.assign({}, store.__styles || {}); store.__styles[baseEquipmentType(type)] = list; }
  lsSet('equipmentChoices', store);
}

// ---- Filter models (Dec 6) ----
// Every pool filter model we could find published, by brand and by what kind of
// filter it is. Held in one function so it loads with the page and costs nothing
// until the Style window is opened. A customer's filter already says whether it is
// Cartridge, Sand or DE, so the window only lists models of that kind.
function weirFilterModels(){
  if(weirFilterModels.rows) return weirFilterModels.rows;
  const groups = [
  {b:'Anthony',t:'DE',m:['Apollo VA-26','Apollo VA-32','Apollo VA-38','Apollo VA-52']},
  {b:'AquaRevival',t:'Sand',m:['BSG 20','BSG 20T','BSG 25','BSG 25T','BSG 30','BSG 30T','BSG 40','BSG 40T','BSG 50','BSG 50T','BSG 60','BSG 60T']},
  {b:'AquaStar',t:'Cartridge',m:['PLF 27000']},
  {b:'Aquify Systems',t:'Cartridge',m:['PMF-26-75','PMF-30-150','PMF-36-300','PMF-42-600','PMF-48-900','PMF-60-1600']},
  {b:'AstralPool / Fluidra',t:'Cartridge',m:['ClariSave','Viron','ZX Series']},
  {b:'AstralPool / Fluidra',t:'Sand',m:['Cantabric','Berlin','CA Series','Oslo','Rodas','Aster','Poltank','SFSM']},
  {b:'Baker Hydro',t:'Cartridge',m:['HRC','HRV Series','HRV 42"','HRV 48"','Newport Series','Ultra-Mite','Ful-Flo 200','Ful-Flo 300','Ful-Flo 400','HM 50','HydroMite 12.5','HydroMite 150','HydroPak']},
  {b:'Baker Hydro',t:'Sand',m:['Baker II']},
  {b:'Bestway',t:'Cartridge',m:['Flowclear cartridge']},
  {b:'Bestway',t:'Sand',m:['Flowclear sand']},
  {b:'Carvin / Jacuzzi',t:'Cartridge',m:['CFR25 / CFT25 (spa)','CFR 50','CFR 75','CFR 100','CFR 125','CFR 150','CFR-200','Tri-Clops TC-300','Tri-Clops TC-400','Tri-Clops TC-500','Tri-Clops TC-600','Tri-Clops TC-330-550-MB','AGE above-ground','SherLok 80','SherLok 120','SherLok 160','SherLok 200','EF Series']},
  {b:'Carvin / Jacuzzi',t:'DE',m:['Avalanche AV40','Avalanche AV60','Avalanche AV80','Avalanche AV100','Landslide LS40','Landslide LS55','Landslide LS70','Earthworks EW75','Earthworks EW100','Earthworks EW125','Earthworks EW150','Dirtbag']},
  {b:'Carvin / Jacuzzi',t:'Sand',m:['Laser 160L','Laser 192L','Laser 225L','Laser 250L','MFM 15','RMST-24','Sandstorm 31','ST27','ST33']},
  {b:'Clarus Pool & Spa',t:'Cartridge',m:['CPF-0121','CPF-1230','CPF-2440','CPF-3650','CPF-4860','CPF-6325']},
  {b:'Com-Pac Filtration',t:'Cartridge',m:['VAC T-9','VAC T-12','VAC T-16','VAC T-20','VAC T-24','VAC T-28']},
  {b:'Commercial Energy Specialists / Aquafinity',t:'Cartridge',m:['AMF-24-0322-20','AMF-30-0520-20','AMF-36-0720-25','AMF-42-0920-25','AMF-48-1216-30S']},
  {b:'Emaux',t:'Cartridge',m:['Galaxy 100 sq ft','Galaxy 200 sq ft','ICF100 element','ICF200 element']},
  {b:'Emaux',t:'Sand',m:['MFV Series top-mount','NL Series commercial']},
  {b:'Epco',t:'Cartridge',m:['EDM']},
  {b:'Eureka Manufacturing',t:'Cartridge',m:['HRG 48','HRL 48','HRL 2120','HRL 2C 48','HRL 2C 90']},
  {b:'General Foam',t:'Cartridge',m:['5','7','10','15']},
  {b:'Harmsco',t:'Cartridge',m:['BF55SC','BF75SC','BF105SC','BF155SC','BKP Portable','Cluster BF42','Cluster BF126','Cluster BF96','Cluster BF144','Cluster BF168','Cluster BF336','Cluster BF450','Cluster BF1200FL','Hurricane HUR40','Hurricane HUR90','Hurricane HUR170','Tropic-Flo TF50','Tropic-Flo TF100','Tropic-Flo TF150','SuperTuf']},
  {b:'Hayward',t:'Cartridge',m:['Star-Clear C120','Star-Clear C200','Micro Star-Clear C225','Star-Clear C250','Star-Clear C400','Star-Clear C410','Star-Clear C500','EasyClear C550','Star-Clear C570','Star-Clear C750','Star-Clear C1000','Star-Clear II C1100','Star-Clear C1200','Star-Clear C1500','Star-Clear C1750','Star-Clear C1900','Star-Clear Plus C751','Star-Clear Plus C800','Star-Clear Plus C850','Star-Clear Plus C900','Star-Clear Plus C1502','Star-Clear Plus C7502','Star-Clear Plus C9002','Star-Clear Plus C12002','Star-Clear Plus C17502','C9002SEP separation tank','Super Star-Clear C2000','Super Star-Clear C3000','Super Star-Clear C4000','Super Star-Clear C4500','Super Star-Clear C5000','Super Star-Clear C5500','SwimClear C100S','SwimClear C150S','SwimClear C200S','SwimClear C2000','SwimClear C2020','SwimClear C2025','SwimClear C2030','SwimClear C3000','SwimClear C3020','SwimClear C3025','SwimClear C3030','SwimClear C4000','SwimClear C4020','SwimClear C4025','SwimClear C4030','SwimClear C4520','SwimClear C5000','SwimClear C5020','SwimClear C5025','SwimClear C5030','SwimClear C5520','SwimClear C7000','SwimClear C7020','SwimClear C7030','XStream CC1000','XStream CC1500','XStream CC1750','XStream CC10092S','XStream CC15093S','ASL Full-Flo C1250','ASL Full-Flo C1500','HCF230C','HCF234C','HCF236C','HCF336C','HCF342C','HCF348C','HCF455C','HCF663C','HCF7030C']},
  {b:'Hayward',t:'DE',m:['Perflex EC30','Perflex EC40','Perflex EC40AC','Perflex EC50A','Perflex EC50AC','Perflex EC60','Perflex EC65','Perflex EC65A','Perflex EC75','Perflex EC75A','ProGrid DE2420','ProGrid DE3620','ProGrid DE4820','ProGrid DE6020','ProGrid DE7220','DEP60','DEP80','DEP100','Micro-Clear GM140','Micro-Clear GM142','Micro-Clear GM152','Micro-Clear GM161','Micro-Clear PermaGlass','RegenX regenerative']},
  {b:'Hayward',t:'Sand',m:['ProSeries S140T','ProSeries S144T','ProSeries S160T','ProSeries S164T','ProSeries S166T','ProSeries S180T','ProSeries S200','ProSeries S210T','ProSeries S220T','ProSeries S220T2','ProSeries S230T','ProSeries S240','ProSeries S244T','ProSeries S244T2','ProSeries S270T','ProSeries S270T2','ProSeries S310T','ProSeries S310T2','ProSeries S360T','ProSeries S360T2','S210S side mount','S220S side mount','S244S side mount','S310S side mount','Pro Series Plus S311SC','Pro Series Plus S311SXV','Pro Series Plus S360SX','VL210 Series','VL40T32 Series','PermaGlass XL']},
  {b:'Hydronix Water Technology',t:'Cartridge',m:['HPF-0121']},
  {b:'Intex',t:'Cartridge',m:['Krystal Clear C1000','Krystal Clear 28633EG','Krystal Clear 28635EG','Krystal Clear 28637EG']},
  {b:'Intex',t:'Sand',m:['Krystal Clear 28643EG','Krystal Clear 26645EG','Krystal Clear 26647EG']},
  {b:'Jandy / Zodiac',t:'Cartridge',m:['CJ Series','CS100','CS150','CS200','CS250','CL340','CL460','CL580','CV340','CV460','CV580','CT-75','CT-100']},
  {b:'Jandy / Zodiac',t:'DE',m:['DEV48','DEV60','DEL48','DEL60']},
  {b:'Jandy / Zodiac',t:'Sand',m:['JS40','JS60','JS100','JS-SM','SFTM']},
  {b:'Mer-Made Filter',t:'Sand',m:['132 Series horizontal','143 Series horizontal','160 Series horizontal']},
  {b:'Natare',t:'Sand',m:['22-800 vacuum','22-900 vacuum']},
  {b:'Neptune-Benson / Evoqua',t:'DE',m:['Defender regenerative media','Defender FP-Series','SP-Series tube DE','10L135 vacuum DE']},
  {b:'Neptune-Benson / Evoqua',t:'Sand',m:['Legacy','36-CCFG','42-CCFG','48-CCFG','SHF horizontal','SRF vertical','SDC vertical','STC vertical']},
  {b:'Pentair',t:'Cartridge',m:['Clean & Clear 50','Clean & Clear 75','Clean & Clear 100','Clean & Clear 150','Clean & Clear 200','Clean & Clear Plus CCP240','Clean & Clear Plus CCP320','Clean & Clear Plus CCP420','Clean & Clear Plus CCP520','Clean & Clear RP','Predator 50','Predator 75','Predator 100','Predator 150','Predator 200','Predator II Mini-Cellular','PRD above-ground','PXC above-ground','FullFloXF','FreeFlo','Purex CF-50','Purex CF 105','Quantum 240','Quantum 320','Quantum 420','Quantum 520','Commander 100','American Quantum CM','American Quantum RPM','Dynamic Series I','Dynamic Series II RTL/RCF','Dynamic Series III RTL/RCF','Dynamic Series IV DFM','Dynamic Series IV DSF','Dynamic Series V']},
  {b:'Pentair',t:'DE',m:['Quad D.E. 60','Quad D.E. 80','Quad D.E. 100','FNS','FNS Plus 24','FNS Plus 36','FNS Plus 48','FNS Plus 60','Star DE35','Star DE50','Star DE80','Starbright ST35','Starbright ST50','Starbright ST80','Nautilus stainless','Nautilus Plus stainless','SM 2000 Series','SMBW 2000 Series','SM 4000 Series','SMBW 4000 Series','Easy Clean D.E.','SEP 100 separation tank','Titan','Titan CM','System:2 Modular DE','System:3 Modular DE','Warrior']},
  {b:'Pentair',t:'Sand',m:['Triton II TR40','Triton II TR50','Triton II TR60','Triton II TR100','Triton II TR100HD','Triton II TR140','TR100C','TR140C','Triton C-3','Triton HD','Tagelus TA30','Tagelus TA40','Tagelus TA50','Tagelus TA60D','Tagelus TA100D','Tagelus above-ground','Sand Dollar SD35','Sand Dollar SD40','Sand Dollar SD60','Sand Dollar SD80','Sand Dollar above-ground','Starbright','Meteor','Eclipse side mount','HRPB high-rate','Cristal-Flo II','Sandpiper 18"','Sandpiper 24"','Sandpiper 30"','Pantera','LeisureTime II','Stark AQ','4X10','5S30','RS60','SA72','SB48','SC Series','SS48','THS Series']},
  {b:'Pentair Pac-Fab',t:'Cartridge',m:['Mytilus FMY50','Mytilus FMY60','Mytilus FMY80','Mytilus FMY100','Mytilus FMY140','Mytilus FMY150','Mitra MA-60','Mitra MA-80','Mitra MA-100','Seahorse 75','Seahorse FSH-300','Seahorse FSH-400']},
  {b:'Porex',t:'Cartridge',m:['Spa Radial Filter']},
  {b:'Speck',t:'Cartridge',m:['ACF 30','ACF 60','ACF 90','ACF 120','ACF 150','ACF 180']},
  {b:'Sta-Rite',t:'Cartridge',m:['System:2 PLM100','System:2 PLM150','PLM above-ground','System:3 SD S7D75','System:3 SD S8D110','System:3 SM S7M120','System:3 SM S7M400','System:3 SM S8M150','System:3 SM S8M500','Posi-Clear','Posi-Clear RP','PXC-75','PXC-95','PXC-125','PXC-150','PXC-175','PRC 50','PRC 75','PRC above-ground','Posi-Flo 35 (TX/TXR)','Posi-Flo 50 (TX/TXR)','Posi-Flo 70 (TX/TXR)','Posi-Flo 100 (TX/TXR)','Posi-Flo 135 (TX/TXR)','Posi-Flo T-50','Posi-Flo T-70','Posi-Flo T-100','TXC25','TXC25B','TXC50','TXC50B','TXC75','TXC100','Posi-Clean FCP50','Posi-Clean FCP100']},
  {b:'Sta-Rite',t:'DE',m:['DEP25','DEP36','DEP51','DEP83','DES25','DES36','DES51','DES60','DEPB vertical','PLD above-ground','PLD50','PLD70','PLDE','System:3 SMD S7MD60','System:3 SMD S7MD72','60SEP separation tank','415SW separation tank','615SW separation tank','620SW separation tank','820SW separation tank']},
  {b:'Sta-Rite',t:'Sand',m:['System:3 SS S7S50','System:3 SS S8S70','Cristal-Flo T-BP Series','Cristal-Flo T150BP1','Cristal-Flo T240BP1','Cristal-Flo T-240BP-2','Cristal-Flo T-300BP-2','Cristal-Flo II','Cristal-Flo II above-ground','Waterford','High Rate HRS16','High Rate HRS20','High Rate HRS24','High Rate HRP20','High Rate HRP24','High Rate HRP30','High Rate HRP36','High Rate HRPB20','High Rate HRPB24','High Rate HRPB30']},
  {b:'Summer Waves (Polygroup)',t:'Cartridge',m:['RP-350','RP-400','RP-600','RX-600','SkimmerPlus']},
  {b:'Summer Waves (Polygroup)',t:'Sand',m:['SFS-350','SFS-600']},
  {b:'Swimline / HydroTools',t:'Cartridge',m:['Sure-Flo 40 sq ft','Sure-Flo 90 sq ft','Sure-Flo 150 sq ft']},
  {b:'United Industries',t:'Sand',m:['P25 Series','F-Series horizontal high-rate']},
  {b:'Waterco',t:'Cartridge',m:['Trimline C-Series','Trimline CC50','Trimline CC75','Trimline CC100','Trimline CC150','Fulflo Tri','Opal 225','Opal 270','Opal XL']},
  {b:'Waterco',t:'Sand',m:['Micron S500','Micron S600','Micron S602','Micron S700','Micron S702','Micron S800','Micron S900','SM1200','SMD1200','SMD1400','SMD1600','Exotuf E500','Exotuf E600','Exotuf E602','Exotuf E702','HRV 30"','HRV 36"','Thermoplastic']},
  {b:'Waterway',t:'Cartridge',m:['Clearwater','Clearwater II 75','Clearwater II 100','Clearwater II 125','Clearwater II 150','Clearwater II 200','Pro-Clean 75','Pro-Clean 100','Pro-Clean 125','Pro-Clean 150','Pro-Clean 175','Pro-Clean 200','ProClean Plus','Crystal Water 325','Crystal Water 425','Crystal Water 525','Eco-Kleer 150','Eco-Kleer 200','Pool 75','Pool 100','Pool 150','Leisure Bay WW-50','Leisure Bay WW-100','Leisure Bay WW-150','Top Load','Skim Filter 50','Skim Filter 100','Skim Filter 200','Dyna-Flo Plus','Dyna-Flo XL','Flo-Pro','Front Access','Ultra Skim']},
  {b:'Waterway',t:'DE',m:['Clearwater DE','Clearwater II DE','Crystal Water DE 36','Crystal Water DE 48','Crystal Water DE 60','Aqua Clean']},
  {b:'Waterway',t:'Sand',m:['Clearwater 19"','Clearwater 22"','Clearwater 26"','Carefree 19"','Carefree 22"','SmartClean','UltraClean Pro']},
  {b:'Whitten Products / Hydrotech',t:'Sand',m:['HVS vacuum','HVSM vacuum','HPSB bi-flow vertical']}
  ];
  const rows = [];
  groups.forEach(g => g.m.forEach(m => rows.push({b: g.b, t: g.t, m: m, full: g.b + ' ' + m})));
  rows.sort((a, b) => a.b.localeCompare(b.b) || a.m.localeCompare(b.m, undefined, {numeric: true}));
  weirFilterModels.rows = rows;
  return rows;
}

// The models starred, kept once for the company beside the equipment buttons, so a
// star put on for one customer is at the top for every other one (and every computer)
function filterFavs(){
  const store = lsGet('equipmentChoices') || {};
  return Array.isArray(store.__filterFavs) ? store.__filterFavs.slice() : [];
}

function saveFilterFavs(list){
  const store = lsGet('equipmentChoices') || {};
  store.__filterFavs = list;
  lsSet('equipmentChoices', store);
}

// The last ten filter styles chosen, newest first. Kept for the company beside
// the favorites, so whatever anyone picked lately is a press away on the next
// customer without having to star it (Dec 7).
function filterRecents(){
  const store = lsGet('equipmentChoices') || {};
  return Array.isArray(store.__filterRecent) ? store.__filterRecent.slice() : [];
}

function rememberFilterChoice(value){
  if(!value) return;
  const list = filterRecents().filter(v => v !== value);
  list.unshift(value);
  const store = lsGet('equipmentChoices') || {};
  store.__filterRecent = list.slice(0, 10);
  lsSet('equipmentChoices', store);
}

// A star, filled when it is a favorite
function filterStarSvg(on){
  return '<svg viewBox="0 0 24 24" width="15" height="15" fill="' + (on ? '#FFC94A' : 'none') + '" stroke="'
    + (on ? '#FFC94A' : 'rgba(255,255,255,.72)') + '" stroke-width="2" stroke-linejoin="round" aria-hidden="true">'
    + '<path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.7l6.1-.9z"/></svg>';
}

// Right of a Cartridge, DE or Other filter: a Size button, or the size chosen
function addStyleControl(container, type, choiceField){
  const F = styleField(type);
  const item = currentEquipmentItems.find(i => i.type === type);
  // Only once a button has been chosen for the row (sand included)
  if(!(item && item[choiceField])) return;
  // Held to the width of the chosen button above it, so it sits in the middle of it
  const slot = document.createElement('div');
  // Wide enough for a brand and model together, e.g. Hayward SwimClear C4030 (Dec 6)
  slot.style.cssText = 'width:280px;flex:0 0 auto;display:flex;justify-content:center;align-self:flex-start;';
  container.appendChild(slot);
  container = slot;
  if(item[F]){
    const pill = document.createElement('div');
    pill.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:100%;box-sizing:border-box;flex:0 0 auto;'
      + 'padding:6px 11px;border-radius:9px;background:var(--teal-deep);color:#fff;font-size:14.4px;font-weight:600;'
      + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;position:relative;cursor:pointer;';
    const text = document.createElement('span');
    text.style.cssText = 'display:block;width:100%;text-align:center;overflow:hidden;white-space:nowrap;transition:opacity .12s ease;';
    text.textContent = item[F];
    const x = document.createElement('span');
    x.textContent = '×';
    x.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:19px;line-height:1;opacity:0;transition:opacity .12s ease;pointer-events:none;';
    pill.appendChild(text); pill.appendChild(x);
    pill.addEventListener('mouseenter', ()=>{ text.style.opacity = '0'; x.style.opacity = '1'; });
    pill.addEventListener('mouseleave', ()=>{ text.style.opacity = '1'; x.style.opacity = '0'; });
    pill.title = 'Press again to clear';
    pill.addEventListener('click', (e)=>{
      e.stopPropagation();
      item[F] = '';
      persistCurrentEquipmentItems();
      renderEquipmentTypeList();
    });
    container.appendChild(pill);
    // A style longer than the button slides across to show the rest
    webMarqueeIfCut(text);
    return;
  }
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost';
  // As wide as the chosen button above it, so the column lines up either way (Dec 6)
  btn.style.cssText = 'width:100%;flex:1 1 auto;padding:6px 12px;font-size:13px;';
  btn.textContent = 'Style';
  btn.addEventListener('click', (e)=>{ e.stopPropagation(); openStyleWindow(type); });
  container.appendChild(btn);
}

// The Style window for a filter (Dec 6). Every published filter model, narrowed to
// the kind this filter already is: a Cartridge filter is never offered a sand model.
// Favorites sit at the top, then the styles this company typed in, then the models
// by brand. Everything typed in and every star is kept for the whole company.
function openFilterStyleWindow(type){
  const F = styleField(type);
  const item = currentEquipmentItems.find(i => i.type === type);
  const kind = item && ['Cartridge', 'Sand', 'DE'].indexOf(item.filterTypeChoice) !== -1 ? item.filterTypeChoice : '';
  let tFilter = kind;                                  // locked when the filter says what it is
  const locked = !!kind;
  const rows = weirFilterModels();
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:560px;width:100%;max-height:86vh;display:flex;flex-direction:column;">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 4px;"><h3 style="font-size:15px;margin:0;">Filter style</h3>'
    + '<button type="button" id="fmClose" aria-label="Close" title="Close" style="flex:0 0 auto;width:28px;height:28px;padding:0;border-radius:50%;border:1.5px solid var(--line);background:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;">'
    + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--teal-deep)" stroke-width="2.6" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 10px;">Press a model to set it on this filter. Star one to keep it at the top for every customer.</p>'
    + (locked ? '<div style="font-size:11.5px;color:var(--teal-mid);font-weight:600;background:var(--teal-pale);padding:4px 9px;border-radius:7px;display:inline-block;align-self:flex-start;margin:0 0 10px;">This filter is set to '
        + esc(kind) + ' — only ' + esc(kind) + ' models are listed</div>' : '')
    + '<div id="fmChips" style="display:flex;gap:6px;flex-wrap:wrap;margin:0 0 10px;' + (locked ? 'display:none;' : '') + '"></div>'
    + '<div style="display:flex;gap:7px;margin:0 0 10px;">'
    + '<input id="fmQ" placeholder="Search brand or model" autocomplete="off" style="flex:1;min-width:0;">'
    + '<select id="fmBrand" style="flex:0 1 165px;min-width:0;"></select>'
    + '<select id="fmSort" style="flex:0 1 130px;min-width:0;"><option value="brand">By brand</option><option value="model">A–Z by model</option></select></div>'
    + '<div id="fmCount" style="font-size:11.5px;color:var(--muted);margin:0 0 8px;"></div>'
    + '<div id="fmList" style="flex:1;overflow-y:auto;min-height:0;padding:0 3px 4px;margin:0 -3px;"></div>'
    + '<div style="display:flex;gap:8px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line);">'
    + '<input id="fmOwn" placeholder="Not listed? Type it in" maxlength="60" autocomplete="off" style="flex:1;min-width:0;">'
    + '<button type="button" class="btn btn-primary" id="fmAdd" style="width:auto;flex:0 0 auto;padding:9px 18px;">Add</button></div></div>';
  document.body.appendChild(overlay);
  const list = overlay.querySelector('#fmList'), q = overlay.querySelector('#fmQ');
  const brandSel = overlay.querySelector('#fmBrand'), sortSel = overlay.querySelector('#fmSort');
  const own = overlay.querySelector('#fmOwn');
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.addEventListener('click', e=>{ if(e.target === overlay) shut(); });
  const chosen = ()=>{ const it = currentEquipmentItems.find(i => i.type === type); return it ? it[F] || '' : ''; };

  function choose(value){
    const it = ensureEquipmentItem(type);
    it[F] = value;
    rememberFilterChoice(value);
    persistCurrentEquipmentItems();
    shut();
    renderEquipmentTypeList();
  }

  function drawChips(){
    const box = overlay.querySelector('#fmChips');
    if(locked){ box.style.display = 'none'; return; }
    box.innerHTML = '';
    [['', 'All types'], ['Cartridge', 'Cartridge'], ['DE', 'DE'], ['Sand', 'Sand']].forEach(([v, txt])=>{
      const c = document.createElement('button');
      c.type = 'button';
      c.textContent = txt;
      c.style.cssText = 'padding:5px 12px;border-radius:999px;border:1px solid ' + (tFilter === v ? 'var(--teal-deep)' : 'var(--line)')
        + ';background:' + (tFilter === v ? 'var(--teal-deep)' : '#fff') + ';color:' + (tFilter === v ? '#fff' : 'var(--teal-deep)')
        + ';font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;';
      c.addEventListener('click', ()=>{ tFilter = v; drawChips(); draw(); });
      box.appendChild(c);
    });
  }

  function drawBrands(){
    const keep = brandSel.value;
    const names = [];
    rows.forEach(r => { if((!tFilter || r.t === tFilter) && names.indexOf(r.b) === -1) names.push(r.b); });
    names.sort((a, b) => a.localeCompare(b));
    brandSel.innerHTML = '<option value="">All brands</option>';
    names.forEach(n=>{ const o = document.createElement('option'); o.value = n; o.textContent = n; brandSel.appendChild(o); });
    if(names.indexOf(keep) !== -1) brandSel.value = keep;
  }

  // One model button: the name, a star on the right, and the × only on a style
  // this company typed in (the published models are not ours to delete)
  function pick(label, full, opts){
    opts = opts || {};
    const mine = chosen();
    const b = document.createElement('div');
    b.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 10px;border-radius:9px;background:var(--teal-deep);'
      + 'color:#fff;font-size:13.4px;font-weight:600;cursor:pointer;min-width:0;line-height:1.25;'
      + (full === mine ? 'box-shadow:0 0 0 2px #fff,0 0 0 4px var(--teal-mid);' : '');
    b.dataset.fmPick = full;
    const t = document.createElement('span');
    // Centered in the button, and a name wider than the button slides across
    t.style.cssText = 'flex:1;min-width:0;overflow:hidden;white-space:nowrap;text-align:center;';
    t.textContent = (full === mine ? '✓ ' : '') + label;
    t.title = full;
    const right = document.createElement('span');
    right.style.cssText = 'display:flex;align-items:center;gap:7px;flex:0 0 auto;';
    if(opts.tag){
      const g = document.createElement('span');
      g.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:9px;letter-spacing:.06em;padding:2px 5px;border-radius:5px;background:rgba(255,255,255,.18);";
      g.textContent = opts.tag.toUpperCase();
      right.appendChild(g);
    }
    const favs = filterFavs(), on = favs.indexOf(full) !== -1;
    const star = document.createElement('button');
    star.type = 'button';
    star.dataset.fmStar = full;
    star.title = on ? 'A favorite — press to take it off the top' : 'Make it a favorite, at the top for every customer';
    star.setAttribute('aria-label', star.title);
    star.setAttribute('aria-pressed', on ? 'true' : 'false');
    star.style.cssText = 'flex:0 0 auto;width:22px;height:22px;display:flex;align-items:center;justify-content:center;border:none;'
      + 'background:transparent;padding:0;cursor:pointer;border-radius:5px;';
    star.innerHTML = filterStarSvg(on);
    star.addEventListener('click', e=>{
      e.stopPropagation();
      const now = filterFavs();
      const at = now.indexOf(full);
      if(at === -1) now.push(full); else now.splice(at, 1);
      saveFilterFavs(now);
      draw();
    });
    right.appendChild(star);
    if(opts.own){
      const x = document.createElement('span');
      x.textContent = '×';
      x.title = 'Delete this style';
      x.style.cssText = 'opacity:.75;font-size:17px;line-height:1;flex:0 0 auto;padding:0 2px;cursor:pointer;';
      x.addEventListener('click', async e=>{
        e.stopPropagation();
        const ok = await confirmDialog('Delete the style "' + full + '"? It will be taken off every one of your customers who has it.', 'Delete');
        if(!ok) return;
        saveStyleList(type, styleList(type).filter(v => v !== full));
        let changed = false;
        customers.forEach(c => (c.equipment || []).forEach(it => { if(it && baseEquipmentType(it.type) === 'Filter' && it[F] === full){ it[F] = ''; changed = true; } }));
        currentEquipmentItems.forEach(it => { if(it && baseEquipmentType(it.type) === 'Filter' && it[F] === full) it[F] = ''; });
        if(changed) saveCustomers();
        draw();
        renderEquipmentTypeList();
      });
      right.appendChild(x);
    }
    // The same space on the left as the star and tag take on the right, so the
    // name is centered in the whole button rather than in what is left over
    const spacer = right.cloneNode(true);
    spacer.style.visibility = 'hidden';
    spacer.style.pointerEvents = 'none';
    spacer.setAttribute('aria-hidden', 'true');
    // It is only there to take up room: nothing in it is a star anyone can find,
    // press or tab to, and only the real one on the right carries the mark
    spacer.querySelectorAll('[data-fm-star]').forEach(n=>{
      n.removeAttribute('data-fm-star');
      n.removeAttribute('aria-pressed');
      n.removeAttribute('aria-label');
      n.removeAttribute('title');
      n.tabIndex = -1;
      n.disabled = true;
    });
    b.appendChild(spacer);
    b.appendChild(t);
    b.appendChild(right);
    b.addEventListener('click', ()=> choose(full));
    // A name wider than its button slides across rather than being cut
    try{ webMarqueeIfCut(t); }catch(e){}
    return b;
  }

  function head(text, count, gold, clock){
    const h = document.createElement('div');
    h.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:" + (gold ? '#B07D0A' : 'var(--teal-mid)')
      + ';text-transform:uppercase;letter-spacing:0.07em;margin:13px 0 5px;display:flex;align-items:center;gap:7px;';
    h.dataset.fmHead = text;
    if(gold) h.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" fill="#E0A21B" stroke="#E0A21B" stroke-width="2" stroke-linejoin="round" style="flex:0 0 auto;"><path d="M12 3.2l2.7 5.6 6.1.9-4.4 4.3 1 6.1-5.4-2.9-5.4 2.9 1-6.1L3.2 9.7l6.1-.9z"/></svg>';
    else if(clock) h.innerHTML = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="var(--teal-mid)" stroke-width="2.4" style="flex:0 0 auto;"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2" stroke-linecap="round"/></svg>';
    h.appendChild(document.createTextNode(text));
    const n = document.createElement('span');
    n.style.cssText = 'color:var(--muted);font-weight:600;';
    n.textContent = String(count);
    h.appendChild(n);
    return h;
  }

  function gridOf(){
    const g = document.createElement('div');
    g.style.cssText = 'display:grid;grid-template-columns:repeat(2,1fr);gap:7px;';
    return g;
  }

  function rule(){
    const r = document.createElement('div');
    r.style.cssText = 'border-top:1px solid var(--line);margin:15px 0 0;';
    return r;
  }

  function draw(){
    drawBrands();
    // Every word typed has to be in there somewhere, in any order, so "hayward c4030"
    // finds Hayward SwimClear C4030 even though those words are not side by side
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const hit = v => { const low = String(v).toLowerCase(); return words.every(x => low.indexOf(x) !== -1); };
    const bf = brandSel.value, sort = sortSel.value;
    const favs = filterFavs();
    const hits = rows.filter(r => (!tFilter || r.t === tFilter) && (!bf || r.b === bf) && hit(r.full));
    // The company's own, which belong to no brand and no kind of filter
    const ours = styleList(type).filter(v => !bf && hit(v));
    const favHits = hits.filter(r => favs.indexOf(r.full) !== -1);
    const favOurs = ours.filter(v => favs.indexOf(v) !== -1);
    // The last ten chosen, newest first, and only ones this list could show anyway
    const recent = filterRecents().filter(v => hits.some(r => r.full === v) || ours.indexOf(v) !== -1);
    overlay.querySelector('#fmCount').textContent = (hits.length + ours.length)
      + ((hits.length + ours.length) === 1 ? ' style' : ' styles')
      + (tFilter ? ' · ' + tFilter : '') + (bf ? ' · ' + bf : '')
      + (favHits.length + favOurs.length ? ' · ' + (favHits.length + favOurs.length) + ' favorite'
          + (favHits.length + favOurs.length === 1 ? '' : 's') : '');
    list.innerHTML = '';
    if(recent.length){
      const rh = head('Recent', recent.length, false, true);
      rh.style.marginTop = '2px';
      list.appendChild(rh);
      const g = gridOf();
      recent.forEach(v => g.appendChild(pick(v, v, {own: ours.indexOf(v) !== -1})));
      list.appendChild(g);
      list.appendChild(rule());
    }
    if(favHits.length + favOurs.length){
      list.appendChild(head('Favorites', favHits.length + favOurs.length, true));
      const g = gridOf();
      favOurs.slice().sort((a, b) => a.localeCompare(b, undefined, {numeric: true}))
        .forEach(v => g.appendChild(pick(v, v, {own: true})));
      favHits.slice().sort((a, b) => a.full.localeCompare(b.full, undefined, {numeric: true}))
        .forEach(r => g.appendChild(pick(r.full, r.full, {tag: tFilter ? '' : r.t})));
      list.appendChild(g);
      list.appendChild(rule());
    }
    // A favorite is copied to the top, not moved: it stays where it always was,
    // under its own brand, so the list never shuffles under you (Dec 6)
    const restOurs = ours;
    if(restOurs.length){
      list.appendChild(head('Your own', restOurs.length));
      const g = gridOf();
      restOurs.forEach(v => g.appendChild(pick(v, v, {own: true})));
      list.appendChild(g);
    }
    const rest = hits;
    if(!rest.length && !restOurs.length && !(favHits.length + favOurs.length) && !recent.length){
      const none = document.createElement('div');
      none.style.cssText = 'font-size:12.5px;color:var(--muted);padding:14px 0;';
      none.textContent = 'Nothing matches that. Type it in at the bottom to add it.';
      list.appendChild(none);
      return;
    }
    if(sort === 'model'){
      if(!rest.length) return;
      list.appendChild(head('All models', rest.length));
      const g = gridOf();
      rest.slice().sort((a, b) => a.m.localeCompare(b.m, undefined, {numeric: true}))
        .forEach(r => g.appendChild(pick(r.full, r.full, {tag: tFilter ? '' : r.t})));
      list.appendChild(g);
      return;
    }
    const by = {};
    rest.forEach(r => { (by[r.b] = by[r.b] || []).push(r); });
    Object.keys(by).sort((a, b) => a.localeCompare(b)).forEach(bn=>{
      list.appendChild(head(bn, by[bn].length));
      const g = gridOf();
      by[bn].forEach(r => g.appendChild(pick(r.m, r.full, {tag: tFilter ? '' : r.t})));
      list.appendChild(g);
    });
  }

  function add(){
    const v = own.value.trim();
    if(!v){ own.focus(); return; }
    if(rows.some(r => r.full.toLowerCase() === v.toLowerCase())){
      showToast('That one is already on the list — search for it above');
      own.select();
      return;
    }
    const mine = styleList(type);
    if(mine.some(x => x.toLowerCase() === v.toLowerCase())){ showToast('That style is already there'); own.select(); return; }
    mine.push(v);
    saveStyleList(type, mine);
    own.value = '';
    draw();
  }

  overlay.querySelector('#fmAdd').addEventListener('click', add);
  overlay.querySelector('#fmClose').addEventListener('click', shut);
  own.addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); add(); } if(e.key === 'Escape') shut(); });
  q.addEventListener('input', draw);
  q.addEventListener('keydown', e=>{ if(e.key === 'Escape') shut(); });
  brandSel.addEventListener('change', draw);
  sortSel.addEventListener('change', draw);
  drawChips();
  draw();
}

function openStyleWindow(type){
  // A filter has its own window: the published models, narrowed to its kind (Dec 6)
  if(baseEquipmentType(type) === 'Filter') return openFilterStyleWindow(type);
  const F = styleField(type), baseName = baseEquipmentType(type);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 4px;"><h3 style="font-size:15px;margin:0;">' + esc(baseName) + ' styles</h3>'
    + '<button type="button" id="fsClose" aria-label="Close" title="Close" style="flex:0 0 auto;width:28px;height:28px;padding:0;border-radius:50%;border:1.5px solid var(--line);background:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;">'
    + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--teal-deep)" stroke-width="2.6" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">Add the styles you use for ' + esc(baseName.toLowerCase()) + '. They are kept for every customer with one, so you only add each one once. Press a style to choose it.</p>'
    + '<div style="display:flex;gap:8px;margin-bottom:14px;"><input id="fsNew" placeholder="' + (baseName === 'Filter' ? 'e.g. 100 sq ft' : 'Add a style') + '" maxlength="40" autocomplete="off" style="flex:1;min-width:0;">'
    + '<button type="button" class="btn btn-primary" id="fsAdd" style="width:auto;padding:0 16px;">Add</button></div>'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin:0 0 8px;"><span id="fsArrangeNote" style="font-size:11.5px;color:var(--muted);"></span>'
    + '<button type="button" class="btn btn-ghost" id="fsArrange" style="width:auto;flex:0 0 auto;padding:5px 12px;font-size:12.5px;">Arrange order</button></div>'
    + '<div id="fsGrid" style="display:grid;grid-template-columns:repeat(3,1fr);gap:8px;min-height:44px;max-height:50vh;overflow-y:auto;padding:3px;margin:-3px;"></div></div>';
  document.body.appendChild(overlay);
  let arranging = false;
  const grid = overlay.querySelector('#fsGrid'), input = overlay.querySelector('#fsNew');
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) shut(); });
  const current = ()=>{ const it = currentEquipmentItems.find(i => i.type === type); return it ? it[F] || '' : ''; };
  function draw(){
    const list = styleList(type), mine = current();
    grid.innerHTML = '';
    const arrBtn = overlay.querySelector('#fsArrange');
    arrBtn.style.display = list.length > 1 ? '' : 'none';
    if(list.length < 2) arranging = false;
    arrBtn.textContent = arranging ? 'Done' : 'Arrange order';
    arrBtn.className = 'btn ' + (arranging ? 'btn-primary' : 'btn-ghost');
    overlay.querySelector('#fsArrangeNote').textContent = arranging ? 'Drag a size to where you want it.' : '';
    if(!list.length){
      const none = document.createElement('div');
      none.style.cssText = 'grid-column:1/-1;font-size:12.5px;color:var(--muted);padding:6px 0;';
      none.textContent = 'No styles yet. Type one above and press Add.';
      grid.appendChild(none);
      return;
    }
    list.forEach(size=>{
      const b = document.createElement('div');
      b.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:8px;padding:8px 6px;border-radius:9px;background:var(--teal-deep);'
        + 'color:#fff;font-size:14.4px;font-weight:600;white-space:normal;text-align:center;line-height:1.2;cursor:pointer;min-width:0;'
        + (size === mine ? 'box-shadow:0 0 0 2px #fff,0 0 0 4px var(--teal-mid);' : '');
      const t = document.createElement('span');
      t.style.cssText = 'min-width:0;overflow-wrap:anywhere;';
      t.textContent = (size === mine ? '✓ ' : '') + size;
      const x = document.createElement('span');
      x.textContent = '×';
      x.title = 'Delete this style';
      x.style.cssText = 'opacity:.75;font-size:17px;line-height:1;flex:0 0 auto;padding:0 2px;';
      b.appendChild(t); b.appendChild(x);
      // Arranging: drag to reorder; pressing does nothing else
      if(arranging){
        x.style.display = 'none';
        b.dataset.reorderKey = size;
        b.style.cursor = 'grab';
        b.style.touchAction = 'none';
        b.style.userSelect = 'none';
        b.style.boxShadow = '0 0 0 1.5px var(--teal-mid)';
        t.textContent = size;
        grid.appendChild(b);
        attachTouchReorder(b, b, grid, ':scope > [data-reorder-key]', keys=>{
          const known = new Set(styleList(type));
          const next = keys.filter(k => known.has(k));
          styleList(type).forEach(k => { if(next.indexOf(k) === -1) next.push(k); });
          saveStyleList(type, next);
        });
        return;
      }
      // Pressing a size chooses it and closes the window
      b.addEventListener('click', ()=>{
        const it = ensureEquipmentItem(type);
        it[F] = size;
        persistCurrentEquipmentItems();
        shut();
        renderEquipmentTypeList();
      });
      // The x deletes it, for every customer, after asking
      x.addEventListener('click', async (e)=>{
        e.stopPropagation();
        const ok = await confirmDialog('Delete the style "' + size + '"? It will be taken off every one of your customers who has it.', 'Delete');
        if(!ok) return;
        saveStyleList(type, styleList(type).filter(v => v !== size));
        let changed = false;
        customers.forEach(c => (c.equipment || []).forEach(it => { if(it && baseEquipmentType(it.type) === baseName && it[F] === size){ it[F] = ''; changed = true; } }));
        currentEquipmentItems.forEach(it => { if(it && baseEquipmentType(it.type) === baseName && it[F] === size) it[F] = ''; });
        if(changed) saveCustomers();
        draw();
        renderEquipmentTypeList();
      });
      grid.appendChild(b);
    });
  }
  function add(){
    const v = input.value.trim();
    if(!v){ input.focus(); return; }
    const list = styleList(type);
    if(list.some(x => x.toLowerCase() === v.toLowerCase())){ showToast('That style is already there'); input.select(); return; }
    list.push(v);
    saveStyleList(type, list);
    input.value = '';
    draw();
    input.focus();
  }
  overlay.querySelector('#fsAdd').addEventListener('click', add);
  overlay.querySelector('#fsArrange').addEventListener('click', ()=>{ arranging = !arranging; draw(); });
  overlay.querySelector('#fsClose').addEventListener('click', shut);
  input.addEventListener('keydown', (e)=>{ if(e.key === 'Enter'){ e.preventDefault(); add(); } if(e.key === 'Escape') shut(); });
  draw();
  setTimeout(()=>{ try{ input.focus(); }catch(e){} }, 50);
}

function renderChoicePicker(container, type, options, choiceField, customField, onChange){
  container.innerHTML = '';

  // Anything previously typed into "Other" for this kind of equipment becomes
  // a button here too, for every customer — so a one-off only has to be typed
  // once rather than on each customer in turn.
  const saved = customEquipmentOptions(type);
  const merged = [];
  options.forEach(o => { if(o !== 'Other' && merged.indexOf(o) === -1) merged.push(o); });
  saved.forEach(o => { if(o && merged.indexOf(o) === -1) merged.push(o); });
  if(options.indexOf('Other') !== -1) merged.push('Other');
  options = merged;
  const item = currentEquipmentItems.find(i => i.type === type);
  const choice = item ? item[choiceField] : '';
  if(choice){
    const displayRow = document.createElement('div');
    displayRow.style.display = 'flex';
    displayRow.style.alignItems = 'center';
    displayRow.style.gap = '8px';

    const displayText = document.createElement('div');
    displayText.style.display = 'inline-flex';
    displayText.style.alignItems = 'center';
    displayText.style.justifyContent = 'center';
    displayText.style.width = '280px';
    displayText.style.overflow = 'hidden';
    displayText.style.textOverflow = 'ellipsis';
    displayText.style.whiteSpace = 'nowrap';
    displayText.style.padding = '6px 11px';
    displayText.style.borderRadius = '9px';
    displayText.style.background = 'var(--teal-deep)';
    displayText.style.color = '#fff';
    displayText.style.fontSize = '14.4px';
    displayText.style.fontWeight = '600';
    // The × sits on top of the text rather than beside it, so the label keeps
    // the full width and never gets truncated. Hovering swaps one for the
    // other, both centred in the same place.
    displayText.textContent = '';
    displayText.style.position = 'relative';

    const chosenText = document.createElement('span');
    chosenText.style.cssText = 'display:block;width:100%;text-align:center;'
      + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'
      + 'transition:opacity .12s ease;';
    chosenText.textContent = (choice === 'Other' && customField) ? (item[customField] || 'Other') : choice;
    displayText.appendChild(chosenText);

    const hoverX = document.createElement('span');
    hoverX.textContent = '\u00D7';
    hoverX.style.cssText = 'position:absolute;inset:0;display:flex;align-items:center;'
      + 'justify-content:center;font-size:19px;line-height:1;opacity:0;'
      + 'transition:opacity .12s ease;pointer-events:none;';
    displayText.appendChild(hoverX);

    displayText.addEventListener('mouseenter', ()=>{
      chosenText.style.opacity = '0';
      hoverX.style.opacity = '1';
    });
    displayText.addEventListener('mouseleave', ()=>{
      chosenText.style.opacity = '1';
      hoverX.style.opacity = '0';
    });

    displayText.style.cursor = 'pointer';
    displayText.title = 'Press again to clear';
    displayText.addEventListener('click', (e)=>{
      e.stopPropagation();
      const it = currentEquipmentItems.find(i => i.type === type);
      if(!it) return;
      it[choiceField] = '';
      if(customField) it[customField] = '';
      persistCurrentEquipmentItems();
      onChange();
    });
    displayRow.appendChild(displayText);


    container.appendChild(displayRow);
  } else {
    const btnRow = document.createElement('div');
    btnRow.className = 'btn-row';
    btnRow.style.gap = '6px';
    btnRow.style.flexWrap = 'wrap';

    options.forEach(opt=>{
      const optBtn = document.createElement('button');
      optBtn.type = 'button';
      optBtn.className = 'btn btn-secondary';
      optBtn.style.width = 'auto';
      optBtn.style.minWidth = '140px';
      optBtn.style.padding = '6px 11px';
      optBtn.style.fontSize = '14.4px';
      optBtn.textContent = opt;
      optBtn.addEventListener('click', async (e)=>{
        e.stopPropagation();
        const it = ensureEquipmentItem(type);
        if(opt === 'Other' && customField){
          const customName = await promptDialog('Describe the ' + type.toLowerCase() + ' type', 'Type here');
          if(!customName) return;
          const trimmedName = customName.trim();
          it[choiceField] = 'Other';
          it[customField] = trimmedName;

          // Keep it as a button for this equipment type from now on
          if(trimmedName){
            const list = customEquipmentOptions(type);
            if(list.indexOf(trimmedName) === -1){
              list.push(trimmedName);
              saveCustomEquipmentOptions(type, list);
            }
          }
        } else {
          it[choiceField] = opt;
          if(customField) it[customField] = '';
        }
        persistCurrentEquipmentItems();
        onChange();
      });
      btnRow.appendChild(optBtn);
    });

    container.appendChild(btnRow);
  }
}

// Deleting a piece of equipment: from this customer alone, or from a chosen
// set of the customers who have it.
function openDeleteEquipmentModal(typeName){
  return new Promise((resolve)=>{
    const others = customers
      .filter(x => x.active !== false
        && x.id !== editingId
        && (Array.isArray(x.equipmentTypeOptions)
              ? x.equipmentTypeOptions
              : DEFAULT_EQUIPMENT_TYPES).includes(typeName))
      .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)));

    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box" style="max-width:460px;max-height:82vh;display:flex;flex-direction:column;">
        <h3 style="font-size:15px;margin:0 0 6px;">Delete ${typeName}?</h3>
        <p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">Photos and notes on it go too, and this cannot be undone.</p>

        <div class="btn-row" style="flex-direction:column;gap:8px;">
          <button class="btn btn-primary" id="delEqOne" style="width:100%;">Just this customer</button>
          ${others.length
            ? '<button class="btn btn-ghost" id="delEqPick" style="width:100%;">Delete from multiple customers</button>'
            : ''}
        </div>

        <div id="delEqPickArea" style="display:none;margin-top:12px;flex:1;overflow-y:auto;">
          <div style="display:flex;gap:8px;margin-bottom:8px;">
            <input id="delEqSearch" autocomplete="off" placeholder="Search customers" style="flex:1;font-size:13px;padding:7px 9px;">
            <button class="btn btn-ghost" id="delEqAll" style="width:auto;padding:6px 11px;font-size:12px;">Select all</button>
          </div>
          <div id="delEqList" style="border:1px solid var(--line);border-radius:10px;padding:4px 10px;max-height:230px;overflow-y:auto;"></div>
        </div>

        <div class="btn-row" style="margin-top:12px;">
          <button class="btn btn-ghost" id="delEqCancel" style="flex:1;">Cancel</button>
          <button class="btn btn-ghost" id="delEqGo" style="flex:1;display:none;color:var(--rust);border-color:#EFC9BC;">Delete from selected</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const picked = new Set();
    const pickArea = overlay.querySelector('#delEqPickArea');
    const listBox = overlay.querySelector('#delEqList');
    const searchEl = overlay.querySelector('#delEqSearch');
    const goBtn = overlay.querySelector('#delEqGo');

    function draw(){
      const q = searchEl.value.trim().toLowerCase();
      const shown = others.filter(x => !q || (x.name || '').toLowerCase().includes(q));
      listBox.innerHTML = '';
      if(shown.length === 0){
        listBox.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:10px 0;">No matches.</div>';
        return;
      }
      shown.forEach(cust=>{
        const row = document.createElement('label');
        row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 0;'
          + 'border-bottom:1px solid var(--line);font-size:13.5px;cursor:pointer;';
        const box = document.createElement('input');
        box.type = 'checkbox';
        box.checked = picked.has(cust.id);
        box.style.margin = '0';
        box.addEventListener('change', ()=>{
          if(box.checked) picked.add(cust.id); else picked.delete(cust.id);
          updateGo();
        });
        row.appendChild(box);
        const name = document.createElement('span');
        name.style.flex = '1';
        nameWithAddress(name, cust);
        row.appendChild(name);
        listBox.appendChild(row);
      });
    }

    function updateGo(){
      goBtn.textContent = picked.size
        ? 'Delete from ' + picked.size + ' customer' + (picked.size === 1 ? '' : 's')
        : 'Delete from selected';
      goBtn.disabled = picked.size === 0;
      goBtn.style.opacity = picked.size ? '' : '0.45';
      // Select all, or Unselect all once everyone shown is ticked (Oct 20)
      const q0 = searchEl.value.trim().toLowerCase();
      const shown0 = others.filter(x => !q0 || (x.name || '').toLowerCase().includes(q0));
      const allBtn = overlay.querySelector('#delEqAll');
      if(allBtn) allBtn.textContent = shown0.length && shown0.every(x => picked.has(x.id)) ? 'Unselect all' : 'Select all';
    }

    const finish = (choice)=>{ document.body.removeChild(overlay); resolve(choice); };

    overlay.querySelector('#delEqOne').addEventListener('click', ()=> finish({scope:'one'}));

    const pickBtn = overlay.querySelector('#delEqPick');
    if(pickBtn){
      pickBtn.addEventListener('click', ()=>{
        pickArea.style.display = 'block';
        pickBtn.style.display = 'none';
        overlay.querySelector('#delEqOne').style.display = 'none';
        goBtn.style.display = 'inline-flex';
        updateGo();
        draw();
      });
    }

    searchEl.addEventListener('input', draw);
    searchEl.addEventListener('input', ()=> updateGo());
    overlay.querySelector('#delEqAll').addEventListener('click', ()=>{
      const q = searchEl.value.trim().toLowerCase();
      const shown = others.filter(x => !q || (x.name || '').toLowerCase().includes(q));
      const allOn = shown.length && shown.every(x => picked.has(x.id));
      shown.forEach(x => { if(allOn) picked.delete(x.id); else picked.add(x.id); });
      draw(); updateGo();
    });

    goBtn.addEventListener('click', ()=>{
      if(picked.size === 0) return;
      finish({scope:'some', ids: Array.from(picked)});
    });

    overlay.querySelector('#delEqCancel').addEventListener('click', ()=> finish(null));
  });
}

// Takes an equipment type off every other customer that has it
function removeEquipmentTypeFromCustomers(typeName, ids){
  let removed = 0;
  (ids || []).forEach(id=>{
    const cust = customers.find(x => x.id === id);
    if(!cust || cust.id === editingId) return;
    // An unedited customer has no saved list and is showing the defaults
    const list = Array.isArray(cust.equipmentTypeOptions)
      ? cust.equipmentTypeOptions
      : [...DEFAULT_EQUIPMENT_TYPES];
    if(!list.includes(typeName)) return;
    cust.equipmentTypeOptions = list.filter(t => t !== typeName);
    if(Array.isArray(cust.equipment)){
      cust.equipment = cust.equipment.filter(i => i.type !== typeName);
    }
    removed++;
  });
  if(removed) saveCustomers();
  return removed;
}
