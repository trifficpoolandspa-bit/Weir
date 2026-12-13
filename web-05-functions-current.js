// web-05-functions-current.js
// Part 5 of 9 of the website's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function wcShortDate(iso){
  return iso ? new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}) : 'No date';
}

// While a repeat is open: its dates still to come, each with a bin. A date
// taken off here stays off when Save changes lays the dates out again.
function renderEditDates(){
  ['task', 'wo'].forEach(kind=>{
    const anchor = kind === 'task'
      ? (document.getElementById('taskRepeat') || {}).closest && document.getElementById('taskRepeat').closest('.field')
      : document.getElementById('wcRepeatField');
    if(!anchor) return;
    let box = document.getElementById(kind === 'task' ? 'taskEditDates' : 'wcEditDates');
    if(!box){
      box = document.createElement('div');
      box.id = kind === 'task' ? 'taskEditDates' : 'wcEditDates';
      box.className = 'field';
      box.style.display = 'none';
      anchor.parentNode.insertBefore(box, anchor.nextSibling);
    }
    const ed = wcEditSeries && wcEditSeries.kind === kind ? wcEditSeries : null;
    if(!ed || ed.ids.length < 1){ box.style.display = 'none'; box.innerHTML = ''; return; }
    const list = kind === 'task'
      ? tasks.filter(t => ed.ids.indexOf(t.id) !== -1)
      : (lsGet('scheduledWorkOrders') || []).filter(j => ed.ids.indexOf(j.id) !== -1);
    list.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    box.innerHTML = '<label>Dates still to come (' + list.length + ')</label>'
      + '<div data-dates style="border:1px solid var(--line);border-radius:10px;padding:2px 10px;max-height:220px;overflow-y:auto;"></div>';
    const holder = box.querySelector('[data-dates]');
    list.forEach((item, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:7px 0;'
        + (i === list.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
      const when = document.createElement('span');
      when.style.cssText = 'flex:1;font-size:13.5px;';
      when.textContent = wcShortDate(item.date);
      // Done without going through the field: to History
      const done = document.createElement('button');
      done.type = 'button';
      done.className = 'btn btn-ghost';
      done.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;flex:0 0 auto;';
      done.textContent = 'Mark completed';
      done.addEventListener('click', ()=>{
        const stamp = new Date().toISOString();
        if(kind === 'task'){
          const t = tasks.find(x => x.id === item.id);
          if(t){ Object.assign(t, {done: true, doneAt: stamp, doneBy: 'office'}); saveTasks(); }
        } else {
          const jobs = lsGet('scheduledWorkOrders') || [];
          const j = jobs.find(x => x.id === item.id);
          if(j){ Object.assign(j, {status: 'done', doneAt: stamp, doneBy: 'office'}); lsSet('scheduledWorkOrders', jobs); }
        }
        if(!wcEditSeries) return;
        wcEditSeries.ids = wcEditSeries.ids.filter(id => id !== item.id);
        wcEditSeries.skip = (wcEditSeries.skip || []).concat(item.date);
        showToast(wcShortDate(item.date) + ' completed');
        if(!wcEditSeries.ids.length){ if(kind === 'task') clearTaskForm(); else resetWorkOrderForm(); return; }
        renderEditDates();
      });
      row.appendChild(when); row.appendChild(done);
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'btn btn-ghost fountain-remove';
      x.title = 'Take ' + wcShortDate(item.date) + ' off the route';
      x.textContent = '\u00d7';
      x.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Take ' + wcShortDate(item.date) + ' off the route?', 'Remove');
        if(!ok) return;
        if(kind === 'task'){ tasks = tasks.filter(t => t.id !== item.id); saveTasks(); }
        else lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.id !== item.id));
        if(!wcEditSeries) return;
        wcEditSeries.ids = wcEditSeries.ids.filter(id => id !== item.id);
        wcEditSeries.skip = (wcEditSeries.skip || []).concat(item.date);
        showToast(wcShortDate(item.date) + ' removed');
        if(!wcEditSeries.ids.length){ if(kind === 'task') clearTaskForm(); else resetWorkOrderForm(); return; }
        renderEditDates();
      });
      row.appendChild(x);
      holder.appendChild(row);
    });
    box.style.display = '';
  });
}

// A repeating task or work order's own window: every date still to come,
// each with Mark completed and a ×. Closes from Close only. (Oct 2)
function openRepeatWindow(kind, r, onClose){
  const isTask = kind === 'Task';
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:460px;width:100%;max-height:82vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:16px;margin:0 0 2px;" data-title></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></p>'
    + '<div data-dates style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:0 10px;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close style="flex:1;">Close</button></div>'
    + '</div>';
  document.body.appendChild(overlay);
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); renderCurrentList(kind); if(onClose) onClose(); };
  overlay.querySelector('[data-close]').addEventListener('click', close);
  const left = ()=>{
    if(isTask) return tasks.filter(t => t && !t.done && t.seriesId === r.group)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    return (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'scheduled' && j.workOrderId === r.group
      && String(j.technicianId || '') === String(r.techId || ''))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  };
  const draw = ()=>{
    const list = left();
    if(!list.length){ close(); return; }
    const first = list[0];
    overlay.querySelector('[data-title]').textContent = r.what;
    const bits = [r.who, r.techName];
    if(r.every) bits.push('Every ' + repeatWords(r.every));
    else if(!isTask && first.workOrderNumber) bits.push('#' + quoteNumberText(first.workOrderNumber));
    bits.push(list.length + ' left');
    overlay.querySelector('[data-sub]').textContent = bits.filter(Boolean).join(' \u00b7 ');
    const box = overlay.querySelector('[data-dates]');
    box.innerHTML = '';
    list.forEach((item, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 0;font-size:13.5px;'
        + (i === list.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
      const when = document.createElement('span');
      when.style.flex = '1';
      when.textContent = wcShortDate(item.date);
      if(i === 0){
        const nx = document.createElement('span');
        nx.style.cssText = 'font-size:11px;color:var(--muted);margin-left:6px;';
        nx.textContent = '\u00b7 next';
        when.appendChild(nx);
      }
      const done = document.createElement('button');
      done.type = 'button';
      done.className = 'btn btn-ghost';
      done.style.cssText = 'width:auto;flex:0 0 auto;padding:5px 10px;font-size:12px;';
      done.textContent = 'Mark completed';
      done.addEventListener('click', ()=>{
        const stamp = new Date().toISOString();
        if(isTask){
          const t = tasks.find(x => x.id === item.id);
          if(t){ Object.assign(t, {done: true, doneAt: stamp, doneBy: 'office'}); saveTasks(); }
        } else {
          const jobs = lsGet('scheduledWorkOrders') || [];
          const j = jobs.find(x => x.id === item.id);
          if(j){ Object.assign(j, {status: 'done', doneAt: stamp, doneBy: 'office'}); lsSet('scheduledWorkOrders', jobs); }
        }
        showToast(wcShortDate(item.date) + ' completed');
        draw();
      });
      // The square bin here, as on the pages (Tyrus, Oct 2)
      const x = document.createElement('button');
      x.type = 'button';
      x.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
      x.title = 'Take ' + wcShortDate(item.date) + ' off the route';
      x.setAttribute('aria-label', x.title);
      x.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Take ' + wcShortDate(item.date) + ' off the route?', 'Remove');
        if(!ok) return;
        if(isTask){ tasks = tasks.filter(t => t.id !== item.id); saveTasks(); }
        else lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.id !== item.id));
        showToast(wcShortDate(item.date) + ' removed');
        draw();
      });
      row.appendChild(when); row.appendChild(done); row.appendChild(x);
      box.appendChild(row);
      // Pressing the date opens it underneath, to change just that date (Oct 19)
      row.style.cursor = 'pointer';
      row.title = 'Change this date';
      row.addEventListener('click', e=>{
        if(e.target.closest('button, input, a, select, textarea')) return;
        openId = openId === item.id ? null : item.id;
        draw();
      });
      if(openId === item.id){
        row.style.background = 'var(--teal-pale)';
        row.style.borderBottom = 'none';
        row.style.padding = '8px';
        row.style.borderRadius = '8px 8px 0 0';
        box.appendChild(wcVisitEditor(kind, item.id, ()=>{ openId = null; draw(); }, ()=>{ openId = null; draw(); }));
      }
    });
  };
  let openId = null;
  draw();
}

// Current shows them as one row: Edit all, a bin for everyone, and pressing it
// opens a window with a row per technician — Edit for just them, a bin for
// theirs, Mark completed on a one-off; a repeat opens its dates in a window on
// top. Built fresh from what's stored each time, so it's never out of date.
function bundleTechRows(kind, key){
  const tname = id => technicianNameById(id) || 'No technician';
  const custNameOf = id => { const c = customers.find(x => String(x.id) === String(id)); return c ? displayName(c.name) : 'A customer no longer on file'; };
  const items = kind === 'Task'
    ? tasks.filter(t => t && !t.done && t.taskGroupId === key && !jobCustomerGone(t))
    : (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'scheduled' && j.workOrderId === key);
  const byTech = {};
  items.forEach(x=>{ (byTech[String(x.technicianId || '')] = byTech[String(x.technicianId || '')] || []).push(x); });
  return Object.keys(byTech).map(techId=>{
    const list = byTech[techId].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const first = list[0];
    const names = kind === 'Task' ? (first.customerIds || []).map(custNameOf) : [custNameOf(first.customerId)];
    return {id: first.id, date: first.date, techId, techName: tname(techId),
      what: kind === 'Task' ? (first.title || 'Task') : (first.title || 'Work order'),
      who: names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'No customer',
      group: kind === 'Task' ? (first.seriesId || '') : (first.workOrderId || ''),
      groupLeft: list.length, every: kind === 'Task' ? (first.everyDays || (first.everyWeeks ? first.everyWeeks * 7 : 0)) : 0,
      workOrderId: first.workOrderId, ids: list.map(x => x.id)};
  }).sort((a, b) => a.techName.localeCompare(b.techName));
}

function binButton(title){
  const b = document.createElement('button');
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
  return b;
}

function smallGhost(text){
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn-ghost';
  b.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;flex:0 0 auto;';
  b.textContent = text;
  return b;
}

function removeBundleItems(kind, ids){
  const set = new Set(ids);
  if(kind === 'Task'){ tasks = tasks.filter(t => !set.has(t.id)); saveTasks(); }
  else lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !set.has(j.id)));
}

function renderBundleRow(kind, r, row, ticking, today){
  if(!ticking){
    row.style.cursor = 'pointer';
    row.title = 'See each technician';
    row.addEventListener('click', e=>{
      if(e.target.closest('button, input, a, select')) return;
      openBundleWindow(kind, r.bundle);
    });
  }
  const when = document.createElement('div');
  when.style.cssText = 'flex:0 0 118px;font-size:12.5px;font-weight:600;';
  when.textContent = wcShortDate(r.date);
  if(r.date && r.date < today){
    const od = document.createElement('div');
    od.style.cssText = 'font-size:11px;font-weight:700;color:var(--rust);';
    od.textContent = 'Overdue';
    when.appendChild(od);
  }
  const mid = document.createElement('div');
  mid.style.cssText = 'flex:1;min-width:0;';
  const l1 = document.createElement('div');
  l1.style.cssText = 'font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  l1.textContent = r.who + ' \u2013 ' + r.what;
  const l2 = document.createElement('div');
  l2.style.cssText = 'font-size:12px;color:var(--muted);';
  const techs = bundleTechRows(kind, r.bundle);
  const bits = [];
  if(kind !== 'Task' && r.workOrderNumber) bits.push('#' + quoteNumberText(r.workOrderNumber));
  bits.push(techs.length + ' technicians');
  if(r.every) bits.push('Every ' + repeatWords(r.every));
  l2.textContent = bits.join(' \u00b7 ');
  mid.appendChild(l1); mid.appendChild(l2);
  row.appendChild(when); row.appendChild(mid);
  const acts = document.createElement('div');
  acts.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
  const editAll = smallGhost('Edit all');
  editAll.title = 'Change it for every technician';
  editAll.addEventListener('click', e=>{ e.stopPropagation(); openBundleForEditing(kind, r.bundle); });
  acts.appendChild(editAll);
  const all = techs.reduce((n, t) => n + t.ids.length, 0);
  const bin = binButton('Take it off every technician\u2019s route');
  bin.addEventListener('click', async e=>{
    e.stopPropagation();
    const ok = await confirmDialog('Take \u201c' + escapeSyncText(r.who + ' \u2013 ' + r.what) + '\u201d off every technician\u2019s route? That\u2019s '
      + all + (all === 1 ? ' date' : ' dates') + ' still to come.', 'Remove all');
    if(!ok) return;
    removeBundleItems(kind, techs.reduce((a, t) => a.concat(t.ids), []));
    renderCurrentList(kind);
    showToast('Removed');
  });
  acts.appendChild(bin);
  const chev = document.createElement('span');
  chev.textContent = '\u203a';
  chev.setAttribute('aria-hidden', 'true');
  chev.style.cssText = 'color:var(--muted);font-size:20px;line-height:1;padding:0 2px;';
  acts.appendChild(chev);
  row.appendChild(acts);
}

function openBundleWindow(kind, key){
  const isTask = kind === 'Task';
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:520px;width:100%;max-height:82vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:16px;margin:0 0 2px;" data-title></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></p>'
    + '<div data-list style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:0 10px;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close style="flex:1;">Close</button></div>'
    + '</div>';
  document.body.appendChild(overlay);
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); renderCurrentList(kind); };
  overlay.querySelector('[data-close]').addEventListener('click', close);
  const draw = ()=>{
    if(!overlay.parentNode) return;
    const techs = bundleTechRows(kind, key);
    if(!techs.length){ close(); return; }
    overlay.querySelector('[data-title]').textContent = techs[0].who + ' \u2013 ' + techs[0].what;
    overlay.querySelector('[data-sub]').textContent = techs.length + (techs.length === 1 ? ' technician' : ' technicians');
    const box = overlay.querySelector('[data-list]');
    box.innerHTML = '';
    techs.forEach((t, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 0;'
        + (i === techs.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
      const repeats = t.groupLeft > 1;
      const body = document.createElement('div');
      body.style.cssText = 'flex:1;min-width:0;';
      body.innerHTML = '<div style="font-size:13.5px;font-weight:600;"></div><div style="font-size:12px;color:var(--muted);"></div>';
      body.children[0].textContent = t.techName;
      body.children[1].textContent = [wcShortDate(t.date),
        repeats ? (t.every ? 'Every ' + repeatWords(t.every) : 'Repeats') + ' \u00b7 ' + t.groupLeft + ' left' : 'just once'].join(' \u00b7 ');
      row.appendChild(body);
      const edit = smallGhost('Edit');
      edit.title = 'Change it for ' + t.techName + ' only';
      edit.addEventListener('click', e=>{
        e.stopPropagation();
        if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
        openCurrentForEditing(kind, t);
      });
      row.appendChild(edit);
      if(!repeats){
        const done = smallGhost('Mark completed');
        done.addEventListener('click', e=>{
          e.stopPropagation();
          const stamp = new Date().toISOString();
          if(isTask){ const x = tasks.find(y => y.id === t.id); if(x){ Object.assign(x, {done: true, doneAt: stamp, doneBy: 'office'}); saveTasks(); } }
          else { const jobs = lsGet('scheduledWorkOrders') || []; const j = jobs.find(y => y.id === t.id);
            if(j){ Object.assign(j, {status: 'done', doneAt: stamp, doneBy: 'office'}); lsSet('scheduledWorkOrders', jobs); } }
          showToast(t.techName + '\u2019s completed');
          draw();
        });
        row.appendChild(done);
      }
      const bin = binButton('Take it off ' + t.techName + '\u2019s route');
      bin.addEventListener('click', async e=>{
        e.stopPropagation();
        const ok = await confirmDialog('Take it off ' + escapeSyncText(t.techName) + '\u2019s route'
          + (repeats ? ' \u2014 all ' + t.groupLeft + ' dates still to come' : '') + '?', repeats ? 'Remove all ' + t.groupLeft : 'Remove');
        if(!ok) return;
        removeBundleItems(kind, t.ids);
        showToast('Removed');
        draw();
      });
      row.appendChild(bin);
      if(repeats){
        const chev = document.createElement('span');
        chev.textContent = '\u203a';
        chev.setAttribute('aria-hidden', 'true');
        chev.style.cssText = 'color:var(--muted);font-size:20px;line-height:1;padding:0 2px;';
        row.appendChild(chev);
        // A window within the window: this technician's dates
        row.style.cursor = 'pointer';
        row.addEventListener('click', e=>{
          if(e.target.closest('button')) return;
          openRepeatWindow(kind, t, draw);
        });
      }
      box.appendChild(row);
    });
  };
  draw();
}

// Edit all: every technician's dates still to come, in the form, changed in
// place (the same work order and number, or the same group of tasks)
function openBundleForEditing(kind, key){
  const techs = bundleTechRows(kind, key);
  if(!techs.length) return;
  const techIds = techs.map(t => t.techId);
  const allIds = techs.reduce((a, t) => a.concat(t.ids), []);
  if(kind === 'Task'){
    const items = tasks.filter(t => allIds.indexOf(t.id) !== -1).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const first = items[0];
    const mine = items.filter(t => String(t.technicianId) === String(first.technicianId));
    openCurrentForEditing('Task', {group: first.seriesId || '', id: first.id});
    setPickedTechIds(document.getElementById('taskTechnician'), techIds);
    wcEditSeries = {kind: 'task', ids: allIds, groupId: key};
    if(mine.length > 1) document.getElementById('taskRepeatUntil').value = items[items.length - 1].date || '';
    renderEditDates();
    showToast('Editing it for all ' + techIds.length + ' technicians');
    return;
  }
  const jobs = (lsGet('scheduledWorkOrders') || []).filter(j => allIds.indexOf(j.id) !== -1)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const first = jobs[0];
  openCurrentForEditing('Work Order', {group: first.workOrderId, techId: String(first.technicianId || ''), id: first.id});
  setTimeout(()=>{
    setPickedTechIds(document.getElementById('wcTechnician'), techIds);
    wcEditSeries = {kind: 'wo', ids: allIds, workOrderId: first.workOrderId || '',
      lastDate: jobs[jobs.length - 1].date || '', number: first.workOrderNumber || 0};
    renderEditDates();
    showToast('Editing it for all ' + techIds.length + ' technicians');
  }, 200);
}

function repeatFromGap(days){
  const near = (a, b) => Math.abs(days - a) <= b;
  if(days === 7) return {repeat: 'weekly'};
  if(days === 14) return {repeat: 'biweekly'};
  if(near(30, 2)) return {repeat: 'monthly'};
  if(near(61, 2)) return {repeat: 'bimonthly'};
  if(near(91, 2)) return {repeat: 'quarterly'};
  if(near(182, 3)) return {repeat: 'biannual'};
  if(near(365, 1)) return {repeat: 'yearly'};
  return {repeat: 'custom', every: days, unit: days % 7 === 0 ? 'weeks' : 'days'};
}

function openCurrentForEditing(kind, r){
  if(kind === 'Task'){
    const open = tasks.filter(t => t && !t.done);
    const left = (r.group ? open.filter(t => t.seriesId === r.group) : open.filter(t => t.id === r.id))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    if(!left.length) return;
    const first = left[0];
    openTaskForEditing(first);
    editingTaskId = null;
    wcEditSeries = {kind: 'task', ids: left.map(t => t.id), groupId: first.taskGroupId || ''};
    const every = first.everyDays || (first.everyWeeks ? first.everyWeeks * 7 : 0);
    const rep = document.getElementById('taskRepeat');
    if(left.length > 1 && every){
      if(every % 7 === 0 && every / 7 >= 1 && every / 7 <= 4) rep.value = String(every / 7);
      else {
        rep.value = 'custom';
        const days = every % 7 !== 0;
        document.getElementById('taskRepeatUnit').value = days ? 'days' : 'weeks';
        document.getElementById('taskRepeatWeeks').max = days ? '365' : '52';
        document.getElementById('taskRepeatWeeks').value = String(days ? every : every / 7);
      }
      // Ends where it ended before
      document.getElementById('taskRepeatUntil').value = left[left.length - 1].date || '';
    } else {
      rep.value = 'none';
      document.getElementById('taskRepeatUntil').value = '';
    }
    applyTaskRepeat();
    document.getElementById('btnSaveTask').textContent = 'Save changes';
    renderEditDates();
    showToast(left.length > 1 ? 'Editing ' + left.length + ' dates still to come' : 'Editing this task');
    return;
  }
  // A work order: this technician's visits still to come
  const jobs = (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'scheduled');
  const left = (r.group
      ? jobs.filter(j => j.workOrderId === r.group && String(j.technicianId || '') === String(r.techId || ''))
      : jobs.filter(j => j.id === r.id))
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  if(!left.length) return;
  const first = left[0];
  const header = first.workOrderId ? (workOrders || []).find(w => w && w.id === first.workOrderId) : null;
  let rep = {repeat: 'none'};
  if(left.length > 1){
    rep = header && header.repeat && header.repeat !== 'none' ? {repeat: header.repeat}
      : repeatFromGap(Math.round((new Date(left[1].date + 'T12:00:00') - new Date(first.date + 'T12:00:00')) / 86400000));
  }
  loadWorkOrderIntoForm({type: 'Work Order', customerId: first.customerId, date: first.date,
    photoRequired: !!first.photoRequired, videoRequired: !!first.videoRequired, emailCustomer: first.emailCustomer !== false, emailPrices: first.emailPrices !== false, lineItems: first.lineItems || [], notes: first.notes || '',
    technicianIds: [String(first.technicianId || '')], repeat: rep.repeat, placeAfter: first.placeAfter});
  setTimeout(()=>{
    if(rep.repeat === 'custom'){
      document.getElementById('wcCustomEvery').value = String(rep.unit === 'weeks' ? rep.every / 7 : rep.every);
      document.getElementById('wcCustomUnit').value = rep.unit;
      document.getElementById('wcCustomRepeat').style.display = 'flex';
    }
    wcEditSeries = {kind: 'wo', ids: left.map(j => j.id), workOrderId: first.workOrderId || '',
      lastDate: left[left.length - 1].date || '',
      number: first.workOrderNumber || (header && header.number) || 0};
    const num = document.getElementById('wcQuoteNumber');
    if(num && wcEditSeries.number) num.textContent = '#' + quoteNumberText(wcEditSeries.number);
    document.getElementById('btnSendWorkOrder').textContent = 'Save changes';
    renderEditDates();
    showToast(left.length > 1 ? 'Editing ' + left.length + ' visits still to come' : 'Editing this work order');
  }, 120);
}

   // the id open on Current, one at a time
function wcVisitEditor(kind, id, onSaved, onCancel){
  const isTask = kind === 'Task';
  const item = isTask ? tasks.find(t => t && t.id === id) : (lsGet('scheduledWorkOrders') || []).find(j => j && j.id === id);
  const panel = document.createElement('div');
  panel.className = 'wc-cur-editor';
  panel.style.cssText = 'border:1px solid var(--line);border-top:none;border-radius:0 0 12px 12px;padding:14px 16px 16px;margin:-1px 0 10px;background:#fff;cursor:default;';
  panel.addEventListener('click', e => e.stopPropagation());
  if(!item){ panel.textContent = 'This one is no longer on the schedule.'; return panel; }
  const lab = t => { const l = document.createElement('label'); l.style.cssText = 'display:block;font-size:11.5px;font-weight:600;color:var(--muted);margin-bottom:5px;text-transform:uppercase;letter-spacing:0.04em;'; l.textContent = t; return l; };
  const field = (t, el) => { const f = document.createElement('div'); f.style.marginBottom = '12px'; f.appendChild(lab(t)); f.appendChild(el); return f; };
  const tick = (t, on) => { const l = document.createElement('label'); l.style.cssText = 'display:inline-flex;align-items:center;gap:7px;font-size:13.5px;cursor:pointer;white-space:nowrap;margin:0;text-transform:none;letter-spacing:0;color:var(--ink);font-weight:400;'; const b = document.createElement('input'); b.type = 'checkbox'; b.checked = !!on; b.style.cssText = 'margin:0;'; l.appendChild(b); l.appendChild(document.createTextNode(' ' + t)); l._box = b; return l; };
  // The date, then the ticks beside it, as on the forms
  const top = document.createElement('div');
  top.style.cssText = 'display:grid;grid-template-columns:auto 1fr;column-gap:28px;align-items:end;margin-bottom:12px;';
  const dWrap = document.createElement('div');
  dWrap.appendChild(lab('Scheduled date'));
  const date = document.createElement('input');
  date.type = 'date'; date.setAttribute('data-nopast', '1'); date.value = item.date || ''; date.style.cssText = 'width:auto;';
  dWrap.appendChild(date);
  top.appendChild(dWrap);
  const ticks = document.createElement('div');
  const photo = tick('Photo required', item.photoRequired), video = tick('Video required', item.videoRequired);
  let email = null, prices = null;
  if(isTask){
    ticks.style.cssText = 'display:flex;flex-direction:column;gap:8px;';
    ticks.appendChild(photo); ticks.appendChild(video);
  } else {
    email = tick('Email customer', item.emailCustomer !== false); prices = tick('Include prices', item.emailPrices !== false);
    ticks.style.cssText = 'display:grid;grid-template-columns:auto auto;gap:8px 28px;justify-content:start;';
    ticks.appendChild(photo); ticks.appendChild(email); ticks.appendChild(video); ticks.appendChild(prices);
  }
  top.appendChild(ticks);
  panel.appendChild(top);
  // The technician
  const techSel = document.createElement('select');
  techSel.style.cssText = 'width:220px;';
  technicians.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
    .forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name || 'Technician'; techSel.appendChild(o); });
  if(!technicians.some(t => String(t.id) === String(item.technicianId))){ const o = document.createElement('option'); o.value = ''; o.textContent = 'No technician'; techSel.insertBefore(o, techSel.firstChild); }
  techSel.value = String(item.technicianId || '');
  panel.appendChild(field('Technician', techSel));
  let lines = null, notes = null, title = null, details = null;
  if(isTask){
    title = document.createElement('input'); title.value = item.title || '';
    panel.appendChild(field(calIsRefill(item) ? 'Clean & refill' : 'Task', title));
    details = document.createElement('textarea'); details.rows = 3; details.value = item.details || '';
    panel.appendChild(field('Details', details));
  } else {
    // Line items: description, quantity, price, and a bin
    lines = (item.lineItems || []).map(li => Object.assign({description: li.description || '', qty: li.qty === undefined ? '' : li.qty, price: li.price === undefined ? '' : li.price, filterClean: li.filterClean}, li.detail ? {detail: li.detail} : {}));   // keeps its description (Nov 1)
    if(!lines.length) lines.push({description: '', qty: 1, price: ''});
    const liBox = document.createElement('div');
    const drawLines = ()=>{
      liBox.innerHTML = '';
      lines.forEach((li, i)=>{
        const r = document.createElement('div');
        r.style.cssText = 'display:flex;gap:6px;margin-bottom:6px;align-items:center;';
        const d = document.createElement('input'); d.value = li.description; d.placeholder = 'Description'; d.style.cssText = 'flex:2;min-width:0;';
        const q = document.createElement('input'); q.value = li.qty; q.placeholder = 'Qty'; q.inputMode = 'decimal'; q.style.cssText = 'flex:0 0 64px;';
        const pr = document.createElement('input'); pr.value = li.price; pr.placeholder = 'Price'; pr.inputMode = 'decimal'; pr.style.cssText = 'flex:0 0 96px;';
        d.addEventListener('input', ()=>{ li.description = d.value; });
        q.addEventListener('input', ()=>{ li.qty = q.value; });
        pr.addEventListener('input', ()=>{ li.price = pr.value; });
        const bin = document.createElement('button');
        bin.type = 'button'; bin.innerHTML = WEIR_BIN_SVG; bin.dataset.xDrawn = 'bin'; bin.dataset.binSize = 's';
        bin.title = 'Take this line off'; bin.setAttribute('aria-label', bin.title);
        bin.addEventListener('click', ()=>{ lines.splice(i, 1); if(!lines.length) lines.push({description: '', qty: 1, price: ''}); drawLines(); });
        r.appendChild(d); r.appendChild(q); r.appendChild(pr); r.appendChild(bin);
        liBox.appendChild(r);
      });
    };
    drawLines();
    const add = document.createElement('button');
    add.type = 'button'; add.className = 'btn btn-ghost'; add.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;';
    add.textContent = '+ Add line item';
    add.addEventListener('click', ()=>{ lines.push({description: '', qty: 1, price: ''}); drawLines(); const ins = liBox.querySelectorAll('input'); if(ins.length) ins[ins.length - 3].focus(); });
    const wrap = document.createElement('div'); wrap.appendChild(liBox); wrap.appendChild(add);
    panel.appendChild(field('Line items', wrap));
    notes = document.createElement('textarea'); notes.rows = 2; notes.value = item.notes || '';
    panel.appendChild(field('Notes', notes));
  }
  const btns = document.createElement('div');
  btns.style.cssText = 'display:flex;gap:8px;';
  const save = document.createElement('button');
  save.type = 'button'; save.className = 'btn btn-primary'; save.style.cssText = 'width:auto;padding:9px 16px;font-size:13px;';
  save.textContent = 'Save changes';
  const cancel = document.createElement('button');
  cancel.type = 'button'; cancel.className = 'btn btn-ghost'; cancel.style.cssText = 'width:auto;padding:9px 16px;font-size:13px;';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', ()=>{ if(onCancel) onCancel(); });
  save.addEventListener('click', ()=>{
    if(!date.value){ showToast('Pick a date'); return; }
    if(!techSel.value){ showToast('Choose a technician'); return; }
    if(isTask){
      const t = tasks.find(x => x && x.id === id); if(!t){ showToast('This task is no longer on the schedule'); return; }
      if(!title.value.trim()){ showToast('Say what needs doing'); return; }
      Object.assign(t, {date: date.value, technicianId: techSel.value, title: title.value.trim(), details: details.value.trim(),
        photoRequired: photo._box.checked, videoRequired: video._box.checked});
      saveTasks();
      try{ renderTaskList(); }catch(e){ weirProblem('wcVisitEditor', e); }
    } else {
      const valid = lines.filter(li => String(li.description || '').trim()).map(li=>{
        const o = {description: String(li.description).trim(), qty: li.qty, price: li.price};
        if(li.filterClean) o.filterClean = true;
        return o;
      });
      if(!valid.length){ showToast('Add at least one line item'); return; }
      const jobs = lsGet('scheduledWorkOrders') || [];
      const j = jobs.find(x => x && x.id === id); if(!j){ showToast('This visit is no longer on the schedule'); return; }
      Object.assign(j, {date: date.value, technicianId: techSel.value, lineItems: valid, title: valid.map(v => v.description).join(', '),
        notes: notes.value.trim(), photoRequired: photo._box.checked, videoRequired: video._box.checked,
        emailCustomer: email._box.checked, emailPrices: prices._box.checked});
      lsSet('scheduledWorkOrders', jobs);
      // A work order with this one visit: the work order itself follows
      if(j.workOrderId && jobs.filter(x => x && x.workOrderId === j.workOrderId).length === 1){
        const w = workOrders.find(x => x && x.id === j.workOrderId);
        if(w){
          const total = valid.reduce((n, v) => n + (parseFloat(v.qty) || 0) * (parseFloat(v.price) || 0), 0);
          Object.assign(w, {lineItems: valid, notes: j.notes, date: j.date, technicianId: j.technicianId, technicianIds: [j.technicianId], total,
            photoRequired: j.photoRequired, videoRequired: j.videoRequired, emailCustomer: j.emailCustomer, emailPrices: j.emailPrices});
          saveWorkOrders();
        }
      }
      try{ renderWorkOrderHistory(); }catch(e){ weirProblem('wcVisitEditor', e); }
    }
    try{ wcalRefresh(); }catch(e){}
    showToast('Saved');
    if(onSaved) onSaved();
  });
  btns.appendChild(save); btns.appendChild(cancel);
  panel.appendChild(btns);
  return panel;
}

function renderCurrentList(kind){
  const box = document.getElementById('wcCurrentList');
  const count = document.getElementById('wcCurrentCount');
  const heading = document.getElementById('wcCurrentHeading');
  const note = document.getElementById('wcCurrentNote');
  const techSel = document.getElementById('wcCurrentTech');
  const filters = document.getElementById('wcCurrentFilters');
  if(!box) return;
  const today = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const term = (document.getElementById('wcCurrentSearch').value || '').trim().toLowerCase();
  const custName = id => { const c = customers.find(x => String(x.id) === String(id)); return c ? displayName(c.name) : 'A customer no longer on file'; };
  // What the search looks through: each customer's name, address, phone and email
  const custLook = ids => ids.map(id => customers.find(x => String(x.id) === String(id))).filter(Boolean)
    .map(c => [c.name, displayName(c.name), c.address, c.phone, c.email].filter(Boolean).join(' ')).join(' ');

  // The technician filter (not for quotes)
  const keepTech = techSel.value;
  techSel.innerHTML = '';
  [['', 'All technicians']].concat(technicians.map(t => [String(t.id), t.name || 'Technician'])).forEach(([v, t])=>{
    const o = document.createElement('option'); o.value = v; o.textContent = t; techSel.appendChild(o);
  });
  techSel.value = keepTech && technicians.some(t => String(t.id) === keepTech) ? keepTech : '';
  techSel.style.display = kind === 'Quote' ? 'none' : '';
  const tech = techSel.value;

  let rows = [];
  // No heading or note on any of them, just the list
  heading.parentElement.style.display = 'none';
  note.style.display = 'none';
  if(kind === 'Work Order'){
    const woIds = new Set(workOrders.map(w => w.id));
    const jobs = (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'scheduled');
    rows = jobs.filter(j => !tech || String(j.technicianId) === tech).map(j => ({
      id: j.id, date: j.date, who: custName(j.customerId), look: custLook([j.customerId]), what: j.title || 'Work order',
      techName: technicianNameById(j.technicianId) || 'No technician',
      // A work order made in the app has no copy here yet (that comes with
      // quotes), so it isn't one that was deleted
      orphan: !!j.workOrderId && !j.madeOnPhone && !woIds.has(j.workOrderId),
      workOrderId: j.workOrderId,
      bundle: j.workOrderId || '',
      workOrderNumber: j.workOrderNumber || 0,
      // A repeat is one work order's visits for one technician (Oct 2)
      techId: String(j.technicianId || ''),
      group: j.workOrderId || '',
      groupLeft: j.workOrderId ? jobs.filter(x => x.workOrderId === j.workOrderId
        && String(x.technicianId || '') === String(j.technicianId || '')).length : 1
    }));
  } else if(kind === 'Task'){
    heading.textContent = 'Scheduled tasks';
    note.textContent = 'Every task not yet done, soonest first. Take off any that no longer need doing.';
    const open = tasks.filter(t => t && !t.done && !jobCustomerGone(t));
    rows = open.filter(t => !tech || String(t.technicianId) === tech).map(t => {
      const names = (t.customerIds || []).map(custName);
      return {id: t.id, date: t.date, what: t.title || 'Task', look: custLook(t.customerIds || []),
        who: names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'No customer',
        techName: technicianNameById(t.technicianId) || 'No technician',
        techId: String(t.technicianId || ''),
        bundle: t.taskGroupId || '',
        every: t.everyDays || (t.everyWeeks ? t.everyWeeks * 7 : 0),
        group: t.seriesId || '', groupLeft: t.seriesId ? open.filter(x => x.seriesId === t.seriesId).length : 1};
    });
  } else {
    expireOldQuotes();
    heading.textContent = 'Open estimates';
    note.textContent = 'Estimates sent and not yet closed, newest first. Close one once it\u2019s been answered or no longer needs following up \u2014 it stays in History.';
    rows = workOrders.filter(w => (w.type || 'Quote') === 'Quote' && !w.closed).map(w => ({
      id: w.id, date: w.date || (w.createdAt || '').slice(0, 10), who: custName(w.customerId), look: custLook([w.customerId]),
      quoteName: w.name || '',
      what: (w.lineItems || []).map(li => li.description).filter(Boolean).join(', ') || 'Estimate',
      total: w.total
    }));
  }
  rows = rows.filter(r => !term || [r.who, r.look, r.what].filter(Boolean).join(' ').toLowerCase().includes(term));
  rows.sort((a, b) => kind === 'Quote' ? String(b.date).localeCompare(String(a.date)) : String(a.date).localeCompare(String(b.date)));
  // A repeating task or work order is one row: its next date, with how many
  // are left (Oct 2). History still lists each one.
  if(kind !== 'Quote'){
    const seen = new Set();
    rows = rows.filter(r=>{
      if(!r.group || r.groupLeft < 2) return true;
      const key = r.group + '|' + (r.techId || '');
      if(seen.has(key)) return false;
      seen.add(key);
      return true;
    });
    // One work order or task for several technicians is one row; it opens a
    // window with a row per technician (Oct 2)
    const byBundle = {};
    rows.forEach(r=>{ if(r.bundle){ (byBundle[r.bundle] = byBundle[r.bundle] || []).push(r); } });
    const placed = new Set();
    rows = rows.reduce((acc, r)=>{
      const members = r.bundle ? byBundle[r.bundle] : null;
      if(!members || new Set(members.map(m => m.techId)).size < 2){ acc.push(r); return acc; }
      if(placed.has(r.bundle)) return acc;
      placed.add(r.bundle);
      acc.push({isBundle: true, bundle: r.bundle, id: 'bundle:' + r.bundle, date: r.date, who: r.who, look: r.look,
        what: r.what, members, every: r.every || 0, workOrderNumber: r.workOrderNumber || 0,
        techName: members.length + ' technicians'});
      return acc;
    }, []);
  }

  count.textContent = rows.length ? String(rows.length) : '';
  box.innerHTML = '';
  if(!rows.length){
    box.innerHTML = emptyState(kind === 'Quote' ? 'No open estimates.' : 'Nothing scheduled' + (tech ? ' for ' + technicianNameById(tech) : '') + '.');
    return;
  }
  const pages = Math.max(1, Math.ceil(rows.length / CUSTOM_PER_PAGE));
  wcCurrentPage = Math.min(pages, Math.max(1, wcCurrentPage));
  const pageRows = rows.slice((wcCurrentPage - 1) * CUSTOM_PER_PAGE, wcCurrentPage * CUSTOM_PER_PAGE);
  const selKey = 'current:' + kind;
  const redrawCur = () => renderCurrentList(kind);
  box.appendChild(selectionBar(selKey, pageRows.map(r => r.id),
    kind === 'Task' ? 'task' : (kind === 'Quote' ? 'estimate' : 'scheduled visit'), ids=>{
      const set = new Set();
      ids.forEach(id=>{
        if(String(id).indexOf('bundle:') !== 0){ set.add(id); return; }
        const key = String(id).slice(7);
        if(kind === 'Task') tasks.filter(t => t.taskGroupId === key && !t.done).forEach(t => set.add(t.id));
        else (lsGet('scheduledWorkOrders') || []).filter(j => j.workOrderId === key && j.status === 'scheduled').forEach(j => set.add(j.id));
      });
      if(kind === 'Task'){ tasks = tasks.filter(t => !set.has(t.id)); saveTasks(); }
      else if(kind === 'Quote'){ workOrders = workOrders.filter(w => !set.has(w.id)); saveWorkOrders(); }
      else lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !set.has(j.id)));
    }, redrawCur, pages > 1 ? buildListPager(wcCurrentPage, pages, rows.length, pg => { wcCurrentPage = pg; renderCurrentList(kind); }, '') : null, true));
  pageRows.forEach((r, i, shown)=>{
    const row = document.createElement('div');
    row.className = 'wc-row';
    row.style.cssText = 'display:flex;align-items:center;gap:12px;padding:11px 0;'
      + (i === shown.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
    const tick = selectionTick(selKey, r.id, redrawCur);
    if(tick){ row.appendChild(tick); row.style.cursor = 'pointer'; row.addEventListener('click', e=>{ if(e.target.closest('button')) return; toggleSelected(selKey, r.id, redrawCur); }); }
    if(r.isBundle){ renderBundleRow(kind, r, row, !!tick, today); box.appendChild(row); return; }
    let editorEl = null;
    if(tick){}
    else if(kind !== 'Quote' && !(r.groupLeft > 1)){
      // A single one opens underneath to change it (Oct 19); pressed again it closes
      row.style.cursor = 'pointer';
      row.title = kind === 'Task' ? (calIsRefill({title: r.what}) ? 'Change this Clean & refill' : 'Change this task') : 'Change this work order';
      if(wcCurOpen === r.id){
        row.style.background = 'var(--teal-pale)';
        row.style.borderRadius = '10px 10px 0 0';
        row.style.paddingLeft = '10px'; row.style.paddingRight = '10px';
        editorEl = wcVisitEditor(kind, r.id, ()=>{ wcCurOpen = null; renderCurrentList(kind); }, ()=>{ wcCurOpen = null; renderCurrentList(kind); });
      }
      row.addEventListener('click', e=>{
        if(e.target.closest('button, input, a, select, textarea')) return;
        wcCurOpen = wcCurOpen === r.id ? null : r.id;
        renderCurrentList(kind);
      });
    }
    else if(kind !== 'Quote' && r.groupLeft > 1){
      // A repeat opens its own window of dates (Oct 2); a single one doesn't open
      row.style.cursor = 'pointer';
      row.title = 'See every date';
      row.addEventListener('click', e=>{
        if(e.target.closest('button, input, a, select')) return;
        openRepeatWindow(kind, r);
      });
    }
    else if(kind === 'Quote'){
      // A quote's row shows the email the customer got
      row.style.cursor = 'pointer';
      row.addEventListener('click', e=>{
        if(e.target.closest('button')) return;
        const w = workOrders.find(x => x.id === r.id);
        if(w) showSentQuoteEmail(w);
      });
    }
    const when = document.createElement('div');
    when.style.cssText = 'flex:0 0 118px;font-size:12.5px;font-weight:600;';
    when.textContent = wcShortDate(r.date);
    if(kind !== 'Quote' && r.date && r.date < today){
      const od = document.createElement('div');
      od.style.cssText = 'font-size:11px;font-weight:700;color:var(--rust);';
      od.textContent = 'Overdue';
      when.appendChild(od);
    }
    const mid = document.createElement('div');
    mid.style.cssText = 'flex:1;min-width:0;';
    const l1 = document.createElement('div');
    l1.style.cssText = 'font-size:13.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    // A quote: the customer and the quote's name, like History
    l1.textContent = kind === 'Quote'
      ? r.who + (r.quoteName ? ' \u2014 ' + r.quoteName : '')
      : r.who + ' \u2013 ' + r.what;
    const l2 = document.createElement('div');
    l2.style.cssText = 'font-size:12px;color:var(--muted);';
    const bits = [];
    if(kind === 'Quote') bits.push('$' + (Number(r.total) || 0).toFixed(2));
    else bits.push(r.techName);
    if(r.group && r.groupLeft > 1){
      bits.push((r.every ? 'Every ' + repeatWords(r.every) : 'Repeats') + ' \u00b7 ' + r.groupLeft + ' left');
    }
    l2.textContent = bits.join(' \u00b7 ');
    if(kind === 'Quote') addQuoteMessagePill(l2, workOrders.find(x => x.id === r.id));
    if(r.orphan){
      const tag = document.createElement('span');
      tag.style.cssText = 'color:var(--rust);font-weight:600;margin-left:6px;';
      tag.textContent = '\u00b7 Work order deleted';
      l2.appendChild(tag);
    }
    mid.appendChild(l1); mid.appendChild(l2);
    row.appendChild(when); row.appendChild(mid);

    const acts = document.createElement('div');
    acts.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
    if(kind === 'Quote'){
      // Resend: one press emails the customer the same quote again, exactly as
      // first sent (its number, buttons and expiry date unchanged)
      const resend = document.createElement('button');
      resend.type = 'button';
      resend.className = 'btn btn-ghost';
      resend.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;';
      resend.textContent = 'Resend';
      resend.title = 'Email this estimate to the customer again';
      resend.addEventListener('click', async (e)=>{
        e.stopPropagation();
        if(resend.disabled) return;
        const w = workOrders.find(x => x.id === r.id);
        const customer = w ? customers.find(c => c.id === w.customerId) : null;
        if(!w || !customer){ showToast('This customer is no longer on file'); return; }
        resend.disabled = true;
        resend.textContent = 'Sending\u2026';
        try{ await resendQuoteEmail(w, customer); }
        finally{ resend.disabled = false; resend.textContent = 'Resend'; }
      });
      acts.appendChild(resend);
      const close = document.createElement('button');
      close.type = 'button';
      close.className = 'btn btn-ghost';
      close.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;';
      close.textContent = 'Mark approved';
      close.title = 'Approved by the customer';
      close.addEventListener('click', ()=>{
        const w = workOrders.find(x => x.id === r.id);
        if(!w) return;
        w.closed = true;
        w.approved = true;
        w.approvedAt = new Date().toISOString();
        saveWorkOrders();
        renderCurrentList(kind);
        showToast('Approved');
      });
      acts.appendChild(close);
      // Mark denied, to its right: also moves the quote to History
      const deny = document.createElement('button');
      deny.type = 'button';
      deny.className = 'btn btn-ghost';
      deny.style.cssText = close.style.cssText;
      deny.textContent = 'Mark declined';
      deny.title = 'Turned down by the customer';
      deny.addEventListener('click', ()=>{
        const w = workOrders.find(x => x.id === r.id);
        if(!w) return;
        w.closed = true;
        w.denied = true;
        w.deniedAt = new Date().toISOString();
        saveWorkOrders();
        renderCurrentList(kind);
        showToast('Declined');
      });
      acts.appendChild(deny);
    } else {
      // Edit: this one, in its form, for this technician only (Oct 2). Saving
      // changes it in place — the same work order and number, only this
      // technician's visits still to come — never a new one, never a copy
      // for another technician. Tasks have it too.
      {
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.className = 'btn btn-ghost';
        edit.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;';
        edit.textContent = 'Edit';
        edit.title = kind === 'Task' ? (calIsRefill({title: r.what}) ? 'Change this Clean & refill' : 'Change this task') : 'Change this work order';
        edit.addEventListener('click', e => { e.stopPropagation(); openCurrentForEditing(kind, r); });
        acts.appendChild(edit);
      }
      // Done without going through the field: to History, as if submitted there
      const complete = document.createElement('button');
      complete.type = 'button';
      complete.className = 'btn btn-ghost';
      complete.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;';
      complete.textContent = 'Mark completed';
      complete.title = 'Done';
      complete.addEventListener('click', e=>{
        e.stopPropagation();
        const stamp = new Date().toISOString();
        if(kind === 'Task'){
          const t = tasks.find(x => x.id === r.id);
          if(!t) return;
          Object.assign(t, {done: true, doneAt: stamp, doneBy: 'office'});
          saveTasks();
        } else {
          const jobs = lsGet('scheduledWorkOrders') || [];
          const j = jobs.find(x => x.id === r.id);
          if(!j) return;
          Object.assign(j, {status: 'done', doneAt: stamp, doneBy: 'office'});
          lsSet('scheduledWorkOrders', jobs);
        }
        renderCurrentList(kind);
        showToast('Completed');
      });
      // Mark completed on a single one; a repeat's is in its window (Oct 2)
      if(!(r.groupLeft > 1)) acts.appendChild(complete);
      if(r.groupLeft > 1){
        const all = document.createElement('button');
        all.type = 'button';
        all.className = 'btn btn-ghost';
        all.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;color:var(--rust);border-color:#EFC9BC;';
        all.textContent = 'Remove all ' + r.groupLeft;
        all.title = kind === 'Task' ? (calIsRefill({title: r.what}) ? 'Every date still to come in this repeating Clean & refill' : 'Every date still to come in this repeating task') : 'Every visit still to come for this work order';
        all.addEventListener('click', async ()=>{
          const ok = await confirmDialog('Take all ' + r.groupLeft + (kind === 'Task' ? ' remaining dates of \u201c' + r.what + '\u201d' : ' remaining visits of this work order') + ' off the routes?', 'Remove all ' + r.groupLeft);
          if(!ok) return;
          if(kind === 'Task'){ tasks = tasks.filter(t => !(t.seriesId === r.group && !t.done)); saveTasks(); }
          else lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !(j.workOrderId === r.group && j.status === 'scheduled'
            && String(j.technicianId || '') === String(r.techId || ''))));
          renderCurrentList(kind);
          showToast('Removed ' + r.groupLeft);
        });
        acts.appendChild(all);
      }
      // One bin per row (Oct 2): a repeat's takes every date still to come
      // (single dates come off from inside it); otherwise this one
      if(!(r.groupLeft > 1)){
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'btn btn-ghost fountain-remove';
      // The full-size bin, the same as History and the repeats' (Oct 2)
      x.textContent = '\u00d7';
      x.title = 'Take this one off the route';
      x.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Take \u201c' + r.who + ' \u2013 ' + r.what + '\u201d on ' + wcShortDate(r.date) + ' off ' + r.techName + '\u2019s route?', 'Remove');
        if(!ok) return;
        if(kind === 'Task'){ tasks = tasks.filter(t => t.id !== r.id); saveTasks(); }
        else lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.id !== r.id));
        renderCurrentList(kind);
        showToast('Removed');
      });
      acts.appendChild(x);
      }
      if(r.groupLeft > 1){
        const chev = document.createElement('span');
        chev.textContent = '\u203a';
        chev.setAttribute('aria-hidden', 'true');
        chev.style.cssText = 'color:var(--muted);font-size:20px;line-height:1;padding:0 2px;';
        acts.appendChild(chev);
      }
    }
    row.appendChild(acts);
    box.appendChild(row);
    if(editorEl){ row.style.borderBottom = 'none'; box.appendChild(editorEl); }
  });
}

function renderSubmittedHistory(kind){
  const box = document.getElementById('wcSubmittedList');
  const countEl = document.getElementById('wcSubmittedCount');
  if(!box) return;
  // Finished in the field: tasks ticked done and work order visits marked done
  // on the phone (sent with their notes, snippet 16), plus any submissions
  // kept on this device from before that
  const nameOf = id => { const c = customers.find(x => String(x.id) === String(id)); return c ? displayName(c.name) : ''; };
  const lookupOf = ids => ids.map(id => customers.find(x => String(x.id) === String(id))).filter(Boolean)
    .map(c => [c.name, displayName(c.name), c.address, c.phone, c.email].filter(Boolean).join(' ')).join(' ');
  const fromServer = kind === 'task'
    ? tasks.filter(t => t && t.done).map(t => ({key: 'task:' + t.id, sourceId: t.id, title: t.title || 'Task',
        group: t.seriesId || '',
        customerName: (t.customerIds || []).map(nameOf).filter(Boolean).join(', '),
        submittedAt: t.doneAt || '', notes: t.doneNotes || '', by: t.doneBy === 'office' ? 'the office' : (technicianNameById(t.doneBy || t.technicianId) || ''), techId: String(t.doneBy === 'office' ? (t.technicianId || '') : (t.doneBy || t.technicianId || '')),
        lookup: lookupOf(t.customerIds || [])}))
    : (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'done').map(j => ({key: 'wo:' + j.id, sourceId: j.id, workOrderId: j.workOrderId, customerId: j.customerId,
        group: j.workOrderId ? j.workOrderId + '|' + (j.technicianId || '') : '',
        title: j.title || 'Work order', customerName: nameOf(j.customerId),
        submittedAt: j.doneAt || '', notes: j.doneNotes || '', by: j.doneBy === 'office' ? 'the office' : (technicianNameById(j.doneBy || j.technicianId) || ''), techId: String(j.doneBy === 'office' ? (j.technicianId || '') : (j.doneBy || j.technicianId || '')),
        lookup: lookupOf([j.customerId])}));
  const seen = new Set(fromServer.map(x => String(x.sourceId)));
  // The technician menu, kept on whoever was picked
  const techSel = document.getElementById('wcSubmittedTech');
  const keepTech = techSel.value;
  techSel.innerHTML = '';
  [['', 'All technicians']].concat(technicians.slice()
      .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
      .map(t => [String(t.id), t.name || 'Technician']))
    .forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; techSel.appendChild(o); });
  techSel.value = keepTech && technicians.some(t => String(t.id) === keepTech) ? keepTech : '';
  const wantTech = techSel.value;
  const term = (document.getElementById('wcSubmittedSearch').value || '').trim().toLowerCase();
  const onDay = document.getElementById('wcSubmittedDate').value || '';
  const dayOf = at => at ? new Date(new Date(at).getTime() - new Date(at).getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '';
  let list = fromServer.concat((lsGet('jobSubmissions') || [])
      .filter(sub => sub && sub.kind === kind && !seen.has(String(sub.sourceId))))
    .filter(sub => !wantTech || String(sub.techId || sub.technicianId || '') === wantTech)
    .filter(sub => !onDay || dayOf(sub.submittedAt) === onDay)
    .filter(sub => !term || [sub.customerName, sub.lookup, sub.title, sub.notes, sub.by].filter(Boolean).join(' ').toLowerCase().includes(term))
    .sort((a, b) => String(b.submittedAt || '').localeCompare(String(a.submittedAt || '')));
  // A repeat is one row, placed by its latest completion, so completing one
  // brings it back to the top (Oct 2). Its row opens every completed date.
  {
    const lead = {};
    list = list.filter(sub=>{
      if(!sub.group) return true;
      if(lead[sub.group]){ lead[sub.group].members.push(sub); return false; }
      sub.members = [sub];
      lead[sub.group] = sub;
      return true;
    });
  }
  const membersOf = key => { const x = list.find(s => s.key === key); return x && x.members ? x.members : null; };
  countEl.textContent = list.length ? String(list.length) : '';
  if(!list.length){
    box.innerHTML = emptyState((wantTech || term || onDay) ? 'Nothing matches.'
      : 'Nothing submitted from the field yet. A ' + kind + ' a technician submits will show up here.');
    return;
  }
  box.innerHTML = '';
  const subKey = 'submitted:' + kind;
  const redrawSub = () => renderSubmittedHistory(kind);
  // Ten a page
  const subPages = Math.max(1, Math.ceil(list.length / CUSTOM_PER_PAGE));
  wcSubmittedPage = Math.min(subPages, Math.max(1, wcSubmittedPage));
  const allSubs = list;
  const pageSubs = allSubs.slice((wcSubmittedPage - 1) * CUSTOM_PER_PAGE, wcSubmittedPage * CUSTOM_PER_PAGE);
  box.appendChild(selectionBar(subKey, pageSubs.map(x => x.key), 'submitted ' + kind, ids=>{
    // A repeat's row stands for all its completed dates
    const set = new Set();
    ids.forEach(id=>{ const m = membersOf(id); (m || [{key: id}]).forEach(x => set.add(x.key)); });
    tasks = tasks.filter(t => !set.has('task:' + t.id)); saveTasks();
    lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !set.has('wo:' + j.id)));
    lsSet('jobSubmissions', (lsGet('jobSubmissions') || []).filter(x => !(x && x.kind === kind && set.has(x.key))));
  }, redrawSub, subPages > 1 ? buildListPager(wcSubmittedPage, subPages, allSubs.length, pg => { wcSubmittedPage = pg; renderSubmittedHistory(kind); }, '') : null, true));
  pageSubs.forEach(sub=>{
    const row = document.createElement('div');
    row.className = 'wc-row';
    row.style.cssText = 'padding:12px 0;border-bottom:1px solid var(--line);';
    const subTick = selectionTick(subKey, sub.key, redrawSub);
    if(subTick){ row.style.display = 'flex'; row.style.alignItems = 'center'; row.style.cursor = 'pointer';
      row.appendChild(subTick); row.addEventListener('click', e=>{ if(e.target.tagName === 'INPUT') return; toggleSelected(subKey, sub.key, redrawSub); }); }
    // The lines stack together, beside the tick when selecting
    const body = document.createElement('div');
    body.style.cssText = 'flex:1;min-width:0;';
    const title = document.createElement('div');
    title.style.cssText = 'font-weight:700;font-size:14px;';
    title.textContent = (sub.customerName ? sub.customerName + ' \u2013 ' : '') + (sub.title || kind);
    const when = document.createElement('div');
    when.style.cssText = 'font-size:12px;color:var(--muted);margin-top:2px;';
    const many = sub.members && sub.members.length > 1;
    when.textContent = [(many ? 'Last completed ' : '') + (sub.submittedAt ? new Date(sub.submittedAt).toLocaleString() : ''),
        sub.by ? 'by ' + sub.by : '', many ? sub.members.length + ' completed' : '']
      .filter(Boolean).join(' \u00b7 ');
    if(many && !subTick){
      row.style.cursor = 'pointer';
      row.title = 'See every completed date';
      row.addEventListener('click', e=>{
        if(e.target.closest('button, input, a, select')) return;
        openHistoryGroupWindow(kind, sub);
      });
    } else if(!subTick && kind === 'work order' && sub.customerId && sub.sourceId){
      // A work order opens on the customer's Service reports (Oct 3)
      row.style.cursor = 'pointer';
      row.title = 'Open this work order in the customer\u2019s Jobs';
      row.addEventListener('click', e=>{
        if(e.target.closest('button, input, a, select')) return;
        openWorkOrderReport(sub.customerId, sub.sourceId);
      });
    }
    body.appendChild(title); body.appendChild(when);
    if(sub.notes){
      const notes = document.createElement('div');
      notes.style.cssText = 'font-size:13px;margin-top:6px;white-space:pre-line;';
      notes.textContent = sub.notes;
      body.appendChild(notes);
    }
    row.appendChild(body);
    row.style.display = 'flex'; row.style.alignItems = 'center'; row.style.gap = '10px';   // buttons centred top to bottom
    const acts = document.createElement('div');
    acts.style.cssText = 'display:flex;gap:8px;flex-shrink:0;';
    // Edit & resend: a work order opens on the Work Order tab, a task on the Task tab
    const woOf = kind === 'work order' && sub.workOrderId ? workOrders.find(x => x.id === sub.workOrderId) : null;
    const taskOf = kind === 'task' && String(sub.key || '').indexOf('task:') === 0 ? tasks.find(x => String(x.id) === String(sub.sourceId)) : null;
    if((woOf || taskOf) && !many){
      const again = document.createElement('button');
      again.type = 'button';
      again.className = 'btn btn-ghost';
      again.style.cssText = 'width:auto;flex-shrink:0;padding:5px 10px;font-size:12px;';
      again.textContent = 'Edit & resend';
      again.addEventListener('click', e => { e.stopPropagation(); if(woOf) loadWorkOrderIntoForm(woOf); else openTaskForEditing(taskOf); });
      acts.appendChild(again);
    }
    // Delete, the same on work orders and tasks
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-ghost';
    del.style.cssText = 'width:auto;flex-shrink:0;padding:5px 10px;font-size:12px;color:var(--rust);border-color:#EFC9BC;';
    del.textContent = 'Delete';
    del.addEventListener('click', async e=>{
      e.stopPropagation();
      const ok = await confirmDialog(many
        ? 'Delete all ' + sub.members.length + ' completed dates of "' + (sub.title || kind) + '"' + (sub.customerName ? ' for ' + sub.customerName : '') + '? This cannot be undone.'
        : 'Delete "' + (sub.title || kind) + '"' + (sub.customerName ? ' for ' + sub.customerName : '') + '? This cannot be undone.',
        many ? 'Delete all ' + sub.members.length : 'Delete');
      if(!ok) return;
      (many ? sub.members : [sub]).forEach(removeSubmitted);
      renderSubmittedHistory(kind);
      showToast(many ? 'Deleted ' + sub.members.length : 'Deleted');
    });
    acts.appendChild(del);
    if(many){
      const chev = document.createElement('span');
      chev.textContent = '\u203a';
      chev.setAttribute('aria-hidden', 'true');
      chev.style.cssText = 'color:var(--muted);font-size:20px;line-height:1;align-self:center;padding:0 2px;';
      acts.appendChild(chev);
    }
    row.appendChild(acts);
    box.appendChild(row);
  });
}

// Takes one completed task or work order visit out of History
function removeSubmitted(sub){
  if(String(sub.key).indexOf('task:') === 0 && !sub.kind){ tasks = tasks.filter(t => 'task:' + t.id !== sub.key); saveTasks(); }
  else if(String(sub.key).indexOf('wo:') === 0){ lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => 'wo:' + j.id !== sub.key)); }
  else lsSet('jobSubmissions', (lsGet('jobSubmissions') || []).filter(x => x.key !== sub.key));
}

// A repeat's completed dates, newest first, in their own window (Oct 2)
function openHistoryGroupWindow(kind, lead){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:480px;width:100%;max-height:82vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:16px;margin:0 0 2px;" data-title></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></p>'
    + '<div data-list style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:0 10px;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close style="flex:1;">Close</button></div>'
    + '</div>';
  document.body.appendChild(overlay);
  let members = lead.members.slice();
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); renderSubmittedHistory(kind); };
  overlay.querySelector('[data-close]').addEventListener('click', close);
  const draw = ()=>{
    if(!members.length){ close(); return; }
    overlay.querySelector('[data-title]').textContent = lead.title || kind;
    overlay.querySelector('[data-sub]').textContent = [lead.customerName, members.length + ' completed'].filter(Boolean).join(' \u00b7 ');
    const box = overlay.querySelector('[data-list]');
    box.innerHTML = '';
    members.forEach((m, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:flex-start;gap:10px;padding:9px 0;'
        + (i === members.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
      // A work order's date opens it on the customer's Service reports (Oct 3)
      if(kind === 'work order' && m.customerId && m.sourceId){
        row.style.cursor = 'pointer';
        row.title = 'Open this one in the customer\u2019s Jobs';
        row.addEventListener('click', e=>{
          if(e.target.closest('button')) return;
          if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
          openWorkOrderReport(m.customerId, m.sourceId);
        });
      }
      const body = document.createElement('div');
      body.style.cssText = 'flex:1;min-width:0;';
      const l1 = document.createElement('div');
      l1.style.cssText = 'font-size:13.5px;font-weight:600;';
      l1.textContent = m.submittedAt ? new Date(m.submittedAt).toLocaleString() : 'Completed';
      const l2 = document.createElement('div');
      l2.style.cssText = 'font-size:12px;color:var(--muted);';
      l2.textContent = m.by ? 'by ' + m.by : '';
      body.appendChild(l1); body.appendChild(l2);
      if(m.notes){
        const n = document.createElement('div');
        n.style.cssText = 'font-size:13px;margin-top:4px;white-space:pre-line;';
        n.textContent = m.notes;
        body.appendChild(n);
      }
      const x = document.createElement('button');
      x.type = 'button';
      x.innerHTML = WEIR_BIN_SVG;   // the square bin here (Tyrus, Oct 2)
      x.title = 'Delete this one';
      x.style.cssText = 'flex:0 0 30px;width:30px;height:30px;padding:0;border:1px solid #EFC9BC;'
        + 'border-radius:8px;background:#fff;color:var(--rust);font-size:16px;cursor:pointer;';
      x.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Delete this completed one? This cannot be undone.', 'Delete');
        if(!ok) return;
        removeSubmitted(m);
        members = members.filter(y => y.key !== m.key);
        showToast('Deleted');
        draw();
      });
      row.appendChild(body); row.appendChild(x);
      box.appendChild(row);
    });
  };
  draw();
}

// ---- What a job needs before it goes out (Oct 21) ----
// Each missing thing gets a red ring and a line under it saying what's needed,
// all at once; it clears as soon as it's filled in. after = where the line goes.
function needIt(el, msg, after){
  if(!el) return;
  el.classList.add('need-it');
  const spot = after || el;
  let m = spot.nextElementSibling;
  if(!(m && m.classList && m.classList.contains('need-msg'))){
    m = document.createElement('p'); m.className = 'need-msg';
    spot.parentNode.insertBefore(m, spot.nextSibling);
  }
  m.textContent = msg;
  const off = ()=>{ el.classList.remove('need-it'); if(m.parentNode) m.parentNode.removeChild(m);
    ['input', 'change', 'click'].forEach(ev => el.removeEventListener(ev, off)); };
  ['input', 'change', 'click'].forEach(ev => el.addEventListener(ev, off));
}

function clearNeeds(root){
  (root || document).querySelectorAll('.need-it').forEach(el => el.classList.remove('need-it'));
  (root || document).querySelectorAll('.need-msg').forEach(m => m.remove());
}

// Checks a list of [missing?, element, message, where the line goes]: marks
// every missing one and says the first. True when nothing is missing.
function jobHasAll(form, checks){
  clearNeeds(form);
  const missing = checks.filter(c => c[0]);
  missing.forEach(c => needIt(c[1], c[2], c[3]));
  if(missing.length) showToast(missing.length === 1 ? missing[0][2] : 'Fill in what’s marked in red first');
  return !missing.length;
}

// On a work order or task with a date and one technician, that technician's
// route for the day shows under the form with the job in it. A tap on a gap
// moves it there; Assign keeps that place (saving with a place tapped but not
// assigned is stopped). Saved as placeAfter on each copy: the stop it comes
// straight after, '' for first. Never assigned: under its own customer.
// o = {host, active(), date(), techIds(), customerIds(), label(), stopsFor(techId, iso),
//      techName(id), nameOf(c)}
function makeRoutePlace(o){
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
    if(c.note){
      st.pending = undefined;
      host.innerHTML = '<label>Where in the route</label><div class="rp-note">' + esc2(c.note) + '</div>';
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
      + '<span style="font-size:12px;color:var(--muted);white-space:nowrap;">' + esc2(dayText) + ' · ' + c.stops.length + (c.stops.length === 1 ? ' stop' : ' stops') + '</span></div>'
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
        e.stopPropagation();
        // Back where it already is: nothing to assign
        st.pending = (ok(st.assigned) ? st.assigned : ownAt) === after ? undefined : after;
        draw();
      });
      return g;
    };
    if(shown === '') box.appendChild(jobRow()); else box.appendChild(gap(''));
    c.stops.forEach((s, i)=>{
      const r = document.createElement('div');
      r.className = 'rp-stop';
      r.innerHTML = '<span class="rp-num">' + (i + 1) + '</span><div style="min-width:0;"><div>' + esc2(o.nameOf(s)) + '</div><div class="rp-addr">'
        + esc2(s.address || 'No address on file') + '</div></div>'
        + (String(s.id) === String(c.own) ? '<span class="rp-own">its customer</span>' : '');
      box.appendChild(r);
      if(shown === String(s.id)) box.appendChild(jobRow()); else box.appendChild(gap(String(s.id)));
    });
    if(shown === null) box.appendChild(jobRow());
    const foot = host.querySelector('.rp-foot');
    const after = v => v === '' ? 'at the start of the route' : 'after ' + o.nameOf(c.stops.find(s => String(s.id) === v) || {});
    if(st.pending !== undefined){
      foot.innerHTML = '<div class="btn-row" style="flex-wrap:nowrap;margin-top:10px;">'
        + '<button type="button" class="btn btn-primary" data-rp-assign style="flex:1 1 0;min-width:0;">Assign</button>'
        + '<button type="button" class="btn btn-ghost" data-rp-back style="flex:1 1 0;min-width:0;">Put it back</button></div>';
      foot.querySelector('[data-rp-assign]').addEventListener('click', e=>{ e.stopPropagation(); st.assigned = st.pending; st.pending = undefined; draw(); });
      foot.querySelector('[data-rp-back]').addEventListener('click', e=>{ e.stopPropagation(); st.pending = undefined; draw(); });
    } else if(ok(st.assigned)){
      foot.innerHTML = '<div class="rp-done">✓ Assigned ' + esc2(after(st.assigned)) + '</div>'
        + '<button type="button" class="btn btn-ghost" data-rp-own style="width:auto;margin-top:6px;padding:5px 10px;font-size:12px;">Put it under its customer</button>';
      foot.querySelector('[data-rp-own]').addEventListener('click', e=>{ e.stopPropagation(); st.assigned = undefined; draw(); });
    } else {
      foot.innerHTML = '<div class="rp-note">' + (ownAt ? 'It goes under its customer. ' : (c.own ? 'Its customer isn’t on this route that day, so it goes at the end. ' : 'It goes at the end. '))
        + 'Tap a gap to move it, then press Assign.</div>';
    }
  }
  return {
    refresh: draw,
    // The place to save: only an assigned one, and only for one technician and one customer
    value: ()=>{ const c = ctx(); return (!c.off && !c.note && typeof st.assigned === 'string') ? st.assigned : undefined; },
    unassigned: ()=> st.pending !== undefined && !!el() && !!el().querySelector('[data-rp-assign]'),
    assignBtn: ()=> el() && el().querySelector('[data-rp-assign]'),
    set: v=>{ st.assigned = typeof v === 'string' ? v : undefined; st.pending = undefined; draw(); },
    reset: ()=>{ st.assigned = undefined; st.pending = undefined; draw(); }
  };
}

function routePlaceRefresh(){
  try{
    if(!rpWo) rpWo = makeRoutePlace({host: 'wcRoutePlace',
      active: ()=> document.getElementById('wcType').value === 'Work Order' && (typeof wcView === 'undefined' || wcView === 'main'),
      date: ()=> document.getElementById('wcDate').value,
      techIds: ()=> pickedTechIds(document.getElementById('wcTechnician')),
      customerIds: ()=> wcSelectedCustomerIds.slice(),
      label: ()=> '\ud83d\udee0 ' + ((currentLineItems || []).map(i => i && i.description).filter(Boolean).join(', ') || 'Work order')
        + (wcSelectedCustomerIds.length === 1 ? ' \u00b7 ' + displayName((customers.find(c => c.id === wcSelectedCustomerIds[0]) || {}).name || '') : ''),
      stopsFor: (t, iso)=> twRouteFor(t, iso).list,
      techName: id => twTechName(id), nameOf: c => displayName(c.name || '')});
    if(!rpTask) rpTask = makeRoutePlace({host: 'taskRoutePlace',
      active: ()=> document.getElementById('wcType').value === 'Task' && (typeof wcView === 'undefined' || wcView === 'main'),
      date: ()=> document.getElementById('taskDate').value,
      techIds: ()=> pickedTechIds(document.getElementById('taskTechnician')),
      customerIds: ()=> Array.from(taskPicked),
      label: ()=> '\ud83d\udccb ' + (document.getElementById('taskTitle').value.trim() || 'Task')
        + (taskPicked.size === 1 ? ' \u00b7 ' + displayName((customers.find(c => c.id === Array.from(taskPicked)[0]) || {}).name || '') : ''),
      stopsFor: (t, iso)=> twRouteFor(t, iso).list,
      techName: id => twTechName(id), nameOf: c => displayName(c.name || '')});
    rpWo.refresh(); rpTask.refresh();
  }catch(e){}
}

function applyWorkOrderType(){
  setTimeout(routePlaceRefresh, 0);
  const chosen = document.getElementById('wcType').value;
  const isTask = chosen === 'Task';
  const isWO = chosen === 'Work Order';

  // Photo required is for work orders only, never a quote
  const photoWrap = document.getElementById('wcPhotoRequiredWrap');
  if(photoWrap) photoWrap.style.display = isWO ? 'inline-flex' : 'none';
  const videoWrap = document.getElementById('wcVideoRequiredWrap');
  if(videoWrap) videoWrap.style.display = isWO ? 'inline-flex' : 'none';
  const emailWrap = document.getElementById('wcEmailCustomerWrap');
  if(emailWrap) emailWrap.style.display = isWO ? 'inline-flex' : 'none';
  const pricesWrap = document.getElementById('wcEmailPricesWrap');
  if(pricesWrap) pricesWrap.style.display = isWO ? 'inline-flex' : 'none';
  // The number sits at the far right of its grid column whatever shows
  // (A quote never carries it: saved only when the kind is Work Order)

  document.querySelectorAll('#wcTypeToggle [data-wctype]').forEach(btn=>{
    btn.className = btn.dataset.wctype === chosen ? 'btn btn-primary' : 'btn btn-ghost';
  });

  // The two tabs: named for the kind chosen, then History
  const history = wcView === 'history';
  const current = wcView === 'current';
  const mainTab = document.getElementById('btnWcViewMain');
  if(mainTab) mainTab.textContent = kindLabel(chosen);
  document.querySelectorAll('#wcViewControl [data-wcview]').forEach(b=>{
    b.classList.toggle('active', b.dataset.wcview === (wcView || 'main'));
  });
  document.getElementById('wcCurrentCard').style.display = current ? 'block' : 'none';

  // Tasks have their own form, so the quote fields step aside entirely; and on
  // History no form shows at all
  const quoteBits = document.getElementById('wcQuotesSection');
  Array.from(quoteBits.children).forEach(el=>{
    if(el.id === 'wcFormHeading' || el.id === 'wcTypeToggle' || el.id === 'wcType' || el.id === 'wcViewControl') return;
    el.style.display = (isTask || history || current) ? 'none' : '';
  });
  // After the form's boxes are shown: the quote's name is for quotes only, and
  // the number for quotes and work orders
  const qName = document.getElementById('wcQuoteNameField');
  if(qName) qName.style.display = chosen === 'Quote' ? '' : 'none';
  const qExp = document.getElementById('wcExpiresWrap');
  if(qExp) qExp.style.display = chosen === 'Quote' ? 'inline-flex' : 'none';
  const qNum = document.getElementById('wcQuoteNumber');
  if(qNum){ const numbered = chosen === 'Quote' || chosen === 'Work Order'; qNum.style.display = numbered ? '' : 'none'; if(numbered) showNextQuoteNumber(); }

  // The heading only appears while editing something, so leave it as it is
  if(isTask || history || current) document.getElementById('wcFormHeading').style.display = 'none';
  // Quotes sent and work orders finalised now live on History, each on its own
  // Quote History lists quotes sent. Work Order History holds only work
  // submitted in the field, so a finalized work order sits in Current until then.
  document.getElementById('wcQuotesHistoryCard').style.display = (history && !isTask && !isWO) ? 'block' : 'none';
  document.getElementById('wcSubmittedCard').style.display = (history && chosen !== 'Quote') ? 'block' : 'none';
  document.getElementById('wcTaskSection').style.display = (isTask && !history && !current) ? 'block' : 'none';
  // "Tasks on the schedule" is no longer shown; Task → Current lists them
  document.getElementById('wcTaskListCard').style.display = 'none';

  if(current){
    renderCurrentList(chosen);
    return;
  }

  if(history){
    if(!isTask && !isWO){
      document.getElementById('wcHistoryHeading').textContent = 'Estimates sent';
      renderWorkOrderHistory();
    }
    if(chosen !== 'Quote') renderSubmittedHistory(isTask ? 'task' : 'work order');
    return;
  }

  if(isTask){
    renderTaskForm();
    renderTaskList();
    return;
  }

  document.getElementById('btnSendWorkOrder').textContent = isWO ? 'Finalize' : 'Send to customer';
  // + Filter clean is for work orders only (Oct 21: not on quotes)
  const fcBtn = document.getElementById('btnAddFilterClean');
  if(fcBtn) fcBtn.style.display = isWO ? '' : 'none';
  // Only quotes are emailed, so only Quote offers to customise the email
  document.getElementById('btnCustomizeQuoteEmail').style.display = isWO ? 'none' : '';

  // Scheduling fields are work-order only; the date line shows on both
  ['wcTechField','wcRepeatField'].forEach(id=>{
    const el = document.getElementById(id);
    if(el) el.style.display = isWO ? 'block' : 'none';
  });
  const dateLabel = document.querySelector('#wcDateField label');
  if(dateLabel) dateLabel.textContent = isWO ? 'Scheduled date' : 'Date';
  // A quote has no date of its own (Oct 27): it's dated the day it's sent
  if(dateLabel) dateLabel.style.display = isWO ? '' : 'none';
  { const d = document.getElementById('wcDate'); if(d) d.style.display = isWO ? '' : 'none'; }

  const notesEl = document.getElementById('wcNotes');
  if(notesEl) notesEl.placeholder = isWO
    ? 'Any additional details for the technician...'
    : 'Any additional details for the customer...';
}

function populateWorkOrderTechnicians(){
  renderTechPicker(document.getElementById('wcTechnician'));
}

function captureWcDraft(type){
  let state, hasContent;
  if(type === 'Task'){
    state = {
      title: document.getElementById('taskTitle').value,
      details: document.getElementById('taskDetails').value,
      date: document.getElementById('taskDate').value,
      photoRequired: document.getElementById('taskPhotoRequired').checked, videoRequired: document.getElementById('taskVideoRequired').checked, emailCustomer: document.getElementById('taskEmailCustomer').checked,
      repeat: document.getElementById('taskRepeat').value,
      until: document.getElementById('taskRepeatUntil').value,
      search: document.getElementById('taskCustomerSearch').value,
      customers: Array.from(taskPicked),
      techs: pickedTechIds(document.getElementById('taskTechnician')),
      editing: editingTaskId
    };
    hasContent = !!(state.title.trim() || state.details.trim() || state.customers.length
      || state.techs.length || state.editing || state.search.trim());
  } else {
    const heading = document.getElementById('wcFormHeading');
    state = {
      customers: wcSelectedCustomerIds.slice(),
      search: document.getElementById('wcCustomerSearch').value,
      lineItems: currentLineItems.map(li => Object.assign({}, li)),
      notes: document.getElementById('wcNotes').value,
      date: document.getElementById('wcDate').value,
      photoRequired: document.getElementById('wcPhotoRequired').checked, videoRequired: document.getElementById('wcVideoRequired').checked,
      emailCustomer: document.getElementById('wcEmailCustomer').checked,
      emailPrices: document.getElementById('wcEmailPrices').checked,
      quoteName: document.getElementById('wcQuoteName').value,
      expiresDays: document.getElementById('wcExpiresDays').value,
      techs: pickedTechIds(document.getElementById('wcTechnician')),
      repeat: document.getElementById('wcRepeat').value,
      customEvery: (document.getElementById('wcCustomEvery') || {}).value,
      customUnit: (document.getElementById('wcCustomUnit') || {}).value,
      heading: heading ? heading.textContent : ''
    };
    hasContent = !!(state.customers.length || state.search.trim() || state.lineItems.length
      || state.notes.trim() || state.techs.length || state.heading || state.quoteName.trim());
  }
  if(hasContent) wcDrafts[type] = {at: Date.now(), state: state};
  else delete wcDrafts[type];
}

function clearWcForm(type){
  if(type === 'Task') clearTaskForm();
  else resetWorkOrderForm();
}

// Puts back what was held for this kind, if it's under a minute old
function restoreWcDraft(type){
  const held = wcDrafts[type];
  delete wcDrafts[type];
  if(!held || Date.now() - held.at > WC_DRAFT_MS) return;
  const st = held.state;
  if(type === 'Task'){
    document.getElementById('taskTitle').value = st.title;
    document.getElementById('taskDetails').value = st.details;
    document.getElementById('taskDate').value = st.date;
    document.getElementById('taskPhotoRequired').checked = !!st.photoRequired;
    document.getElementById('taskVideoRequired').checked = !!st.videoRequired;
    document.getElementById('taskEmailCustomer').checked = !!st.emailCustomer;
    document.getElementById('taskRepeat').value = st.repeat;
    document.getElementById('taskRepeatUntil').value = st.until;
    document.getElementById('taskCustomerSearch').value = st.search;
    taskPicked.clear(); st.customers.forEach(id => taskPicked.add(id));
    renderTaskChips();
    setPickedTechIds(document.getElementById('taskTechnician'), st.techs);
    editingTaskId = st.editing;
    applyTaskRepeat();
    if(st.editing){
      document.getElementById('btnSaveTask').textContent = 'Save changes';
    }
  } else {
    wcSelectedCustomerIds = st.customers.slice();
    renderWcCustomerChips();
    document.getElementById('wcCustomerSearch').value = st.search;
    currentLineItems = st.lineItems.map(li => Object.assign({}, li));
    renderLineItems();
    document.getElementById('wcNotes').value = st.notes;
    document.getElementById('wcDate').value = st.date;
    document.getElementById('wcPhotoRequired').checked = !!st.photoRequired;
    document.getElementById('wcVideoRequired').checked = !!st.videoRequired;
    document.getElementById('wcEmailCustomer').checked = st.emailCustomer !== false;
    document.getElementById('wcEmailPrices').checked = st.emailPrices !== false;
    document.getElementById('wcQuoteName').value = st.quoteName || '';
    document.getElementById('wcExpiresDays').value = st.expiresDays || String(QUOTE_ANSWER_DAYS || 30);
    setPickedTechIds(document.getElementById('wcTechnician'), st.techs);
    document.getElementById('wcRepeat').value = st.repeat;
    if(document.getElementById('wcCustomEvery')) document.getElementById('wcCustomEvery').value = st.customEvery;
    if(document.getElementById('wcCustomUnit')) document.getElementById('wcCustomUnit').value = st.customUnit;
    const box = document.getElementById('wcCustomRepeat');
    if(box) box.style.display = st.repeat === 'custom' ? 'flex' : 'none';
    const heading = document.getElementById('wcFormHeading');
    if(heading && st.heading){ heading.textContent = st.heading; heading.style.display = ''; }
    recalcWorkOrderTotal();
  }
}

// Leaving whichever of the three is showing: hold it, and empty the form
function leaveWcForm(){
  const type = document.getElementById('wcType').value;
  captureWcDraft(type);
  clearWcForm(type);
}

// Builds the repeat dates, a year out from the start
function workOrderDates(startISO, repeat, customEvery, customUnit){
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

function renderWcCustomerChips(){
  const box = document.getElementById('wcCustomerChips');
  if(!box) return;
  if(typeof routePlaceRefresh === 'function') setTimeout(routePlaceRefresh, 0);
  box.innerHTML = '';
  wcSelectedCustomerIds.forEach(id=>{
    const cust = customers.find(x => x.id === id);
    if(!cust) return;
    const chip = document.createElement('span');
    chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;background:var(--teal-pale);color:var(--ink);font-size:12.5px;font-weight:600;padding:5px 9px;border-radius:8px;';
    chip.textContent = displayName(cust.name);
    const x = document.createElement('button');
    x.type = 'button';
    x.textContent = '×';
    x.style.cssText = 'border:none;background:none;color:var(--rust);cursor:pointer;font-size:14px;line-height:1;padding:0;';
    x.addEventListener('click', ()=>{
      wcSelectedCustomerIds = wcSelectedCustomerIds.filter(i => i !== id);
      renderWcCustomerChips();
    });
    chip.appendChild(x);
    box.appendChild(chip);
  });
}

function hideWcSuggest(){
  const s = document.getElementById('wcCustomerSuggest');
  if(s){ s.style.display = 'none'; s.innerHTML = ''; }
}

function renderWcSuggest(term){
  const box = document.getElementById('wcCustomerSuggest');
  if(!box) return;
  const t = (term || '').trim().toLowerCase();

  // No list until something is typed
  if(!t){
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  const matches = customers
    .filter(c => c.active !== false && !c.oneTime)
    .filter(c => !wcSelectedCustomerIds.includes(c.id))
    .filter(c => [c.name, c.address, c.phone, c.email]
      .filter(Boolean).join(' ').toLowerCase().includes(t))
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)))
    .slice(0, 10);

  box.innerHTML = '';
  // Someone not on file, for a work order (Oct 26): the name as typed
  const typed = (term || '').trim();
  const wcT = (document.getElementById('wcType') || {}).value;
  const isWO = wcT === 'Work Order' || wcT === 'Quote';
  const addRow = ()=>{
    if(!isWO) return;
    const r = jobNameOnlyRow(typed, (name, keep)=>{
      const c = addNameOnlyCustomer(name, keep);
      wcSelectedCustomerIds.push(c.id);
      renderWcCustomerChips();
      const inp = document.getElementById('wcCustomerSearch');
      inp.value = '';
      renderWcSuggest('');
      inp.focus();
    }, 'padding:10px 12px;font-size:13.5px;cursor:pointer;border-bottom:1px solid var(--line);');
    if(r) box.appendChild(r);
  };
  if(matches.length === 0){
    box.innerHTML = '<div style="padding:10px 12px;font-size:13px;color:var(--muted);">No customers match that search.</div>';
    addRow();
    box.style.display = 'block';
    return;
  }
  matches.forEach(cust=>{
    const item = document.createElement('div');
    item.style.cssText = 'padding:10px 12px;font-size:13.5px;cursor:pointer;border-bottom:1px solid var(--line);';
    item.innerHTML = '<div style="font-weight:600;">' + displayName(cust.name) +
      '</div><div style="font-size:11.5px;color:var(--muted);">' + (cust.address || 'No address on file') + '</div>';
    item.addEventListener('mouseenter', ()=>{ item.style.background = 'var(--teal-pale)'; });
    item.addEventListener('mouseleave', ()=>{ item.style.background = '#fff'; });
    item.addEventListener('mousedown', (e)=>{
      e.preventDefault();
      wcSelectedCustomerIds.push(cust.id);
      renderWcCustomerChips();
      const inp = document.getElementById('wcCustomerSearch');
      inp.value = '';
      renderWcSuggest('');
      inp.focus();
    });
    box.appendChild(item);
  });
  addRow();
  box.style.display = 'block';
}

function addNameOnlyCustomer(name, keep){
  // keep === false: used for one job only. The record has to exist so the job
  // can show the name, but it's kept out of the customer list and the searches.
  const c = {id: 'cust_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), name: String(name || '').trim(),
             active: true, hasPool: false, hasSpa: false, technicianId: '', nameOnly: true, createdAt: new Date().toISOString()};
  if(keep === false) c.oneTime = true;
  customers.push(c);
  try{ saveCustomers(); }catch(e){ weirProblem('addNameOnlyCustomer', e); }
  try{ jobAskContact(c); }catch(e){ weirProblem('addNameOnlyCustomer', e); }
  return c;
}

// Someone added to a job by name only (Nov 9): a window for their email address
// and phone number, wherever on the website a job is added. Both can be skipped.
function jobAskContact(c){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:400px;width:100%;text-align:left;padding:20px;';
  box.innerHTML = '<h3 style="font-size:16px;margin:0 0 4px;"></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">Add how to reach them, or skip for now.</p>'
    + '<div class="field"><label>Email</label><input type="email" data-ce placeholder="name@example.com" autocomplete="off"></div>'
    + '<div class="field"><label>Phone</label><input type="tel" data-cp placeholder="(555) 555-5555" autocomplete="off"></div>'
    + '<div class="btn-row"><button type="button" class="btn btn-primary" data-save style="flex:1;">Save</button>'
    + '<button type="button" class="btn btn-ghost" data-skip style="width:auto;">Skip</button></div>';
  box.querySelector('h3').textContent = (typeof displayName === 'function' ? displayName(c.name) : c.name) + ' \u2013 contact';
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const em = box.querySelector('[data-ce]'), ph = box.querySelector('[data-cp]');
  const close = ()=> overlay.remove();
  const save = ()=>{
    const e = em.value.trim(), p = ph.value.trim();
    if(e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)){ showToast('That email address doesn\u2019t look right.'); em.focus(); return; }
    if(e) c.email = e;
    if(p) c.phone = p;
    if(e || p){ try{ saveCustomers(); }catch(x){ weirProblem('jobAskContact', x); } }
    close();
  };
  box.querySelector('[data-save]').addEventListener('click', save);
  box.querySelector('[data-skip]').addEventListener('click', close);
  overlay.addEventListener('click', ev=>{ if(ev.target === overlay) close(); });
  box.addEventListener('keydown', ev=>{ if(ev.key === 'Enter'){ ev.preventDefault(); save(); } });
  setTimeout(()=>{ try{ em.focus(); }catch(x){} }, 30);
}

function loadQuoteEmailStyle(){
  return Object.assign({}, QUOTE_EMAIL_DEFAULTS, lsGet('quoteEmailStyle') || {});
}

function quoteLinkCanDownload(url){
  const m = String(url || '').match(/[?&]t=([0-9a-f]+)/);
  return !!(m && quoteCanDownload[m[1]]);
}

function quoteEmailHtml(customer, type, dateText, items, total, notes, styleOverride, respondUrl, quoteNumber, expiresDays){
  const style = lsGet('reportEmailStyle') || {};
  const q = styleOverride || loadQuoteEmailStyle();
  const colour = style.colour || '#134E4A';
  const company = companyName();
  const headerText = (q.header || '').trim() || company;
  const money = n => '$' + (Number(n) || 0).toFixed(2);
  const cell = 'padding:9px 10px;border-bottom:1px solid #E6E9E8;font-size:14px;';
  const head = 'padding:8px 10px;border-bottom:2px solid #E6E9E8;font-size:11.5px;font-weight:700;'
    + 'color:#0F766E;text-transform:uppercase;letter-spacing:0.05em;';

  // One answer for the whole quote (Nov 1): no buttons on the lines; Approve
  // and Decline at the bottom
  const rows = items.map(item=>{
    const qty = parseFloat(item.qty) || 0;
    const price = parseFloat(item.price) || 0;
    return '<tr>'
      + '<td style="' + cell + 'color:#16302E;">' + esc(item.description)
        + (item.detail ? '<div style="font-size:12.5px;color:#6B7B79;margin-top:3px;line-height:1.4;white-space:pre-wrap;">' + esc(item.detail) + '</div>' : '') + '</td>'
      + '<td style="' + cell + 'color:#4A5A58;text-align:center;white-space:nowrap;">' + esc(String(qty)) + '</td>'
      + '<td style="' + cell + 'color:#4A5A58;text-align:right;white-space:nowrap;">' + money(price) + '</td>'
      + '<td style="' + cell + 'color:#16302E;font-weight:600;text-align:right;white-space:nowrap;">' + money(qty * price) + '</td>'
      + '</tr>';
  }).join('');

  const bits = [];
  const plain = t => '<span style="color:#4A5A58;text-decoration:none;">' + esc(t) + '</span>';
  if(q.showContact !== false){
    if(lsGet('accountPhone')) bits.push(plain(lsGet('accountPhone')));
    if(lsGet('accountEmail')) bits.push(plain(lsGet('accountEmail')));
    if(lsGet('businessWebsite')) bits.push(plain(lsGet('businessWebsite')));
  }
  const signoff = q.signoff !== null && q.signoff !== undefined ? q.signoff
    : (style.signoff !== undefined ? style.signoff : 'Thank you for your business.');

  return emailLinksKeepLook('<!DOCTYPE html><html><head><meta charset="utf-8">'
    + '<meta name="format-detection" content="telephone=no,address=no,email=no,date=no">'
    + '<style>a[href^="tel"],a[href^="mailto"],a[href^="http"],a[x-apple-data-detectors]{'
    + 'color:inherit !important;text-decoration:none !important;font-size:inherit !important;'
    + 'font-family:inherit !important;font-weight:inherit !important;}</style>'
    + '</head><body style="margin:0;padding:0;background:#F4F6F5;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F6F5;padding:24px 12px;">'
    + '<tr><td align="center">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
    + 'style="max-width:580px;background:#FFFFFF;border-radius:12px;overflow:hidden;'
    + 'font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;">'
    // Header
    + '<tr><td style="background:' + esc(colour) + ';padding:22px 26px;">'
    + '<div style="font-size:19px;font-weight:700;color:#FFFFFF;">' + esc(headerText) + '</div>'
    + ((q.subheader || '').trim() ? '<div style="font-size:13px;color:#FFFFFF;opacity:0.85;margin-top:4px;">'
        + esc(q.subheader.trim()) + '</div>' : '')
    + '</td></tr>'
    // What, who and when
    + '<tr><td style="padding:24px 26px 0;">'
    // The top line: QUOTE, with the quote's number just to its right
    + '<div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">'
    + esc(kindLabel(type))
    // The number as on the form: large, with a light # (Oct 2)
    + (quoteNumber ? '<span style="display:inline-block;vertical-align:middle;margin-left:10px;'
        + 'font-family:\'Space Grotesk\',Arial,Helvetica,sans-serif;font-size:22px;font-weight:700;letter-spacing:-0.01em;color:#0E4A4D;text-transform:none;line-height:1;">'
        + '<span style="color:#A9BCB9;font-weight:500;">#</span>' + esc(quoteNumberText(quoteNumber)) + '</span>' : '')
    + '</div>'
    + '<div style="font-size:17px;font-weight:700;color:#16302E;">' + esc(customer.name) + '</div>'
    + (customer.address ? '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + esc(customer.address) + '</div>' : '')
    + '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + esc(dateText) + '</div>'
    + '</td></tr>'
    // The body (Nov 1): a soft panel under the customer, above the items
    + (quoteBodyText(q.body, customer) ? '<tr><td style="padding:20px 26px 0;"><div style="font-size:14.5px;color:#33463F;line-height:1.6;white-space:pre-wrap;padding:16px 18px;background:#F6F9F8;border-radius:10px;">' + esc(quoteBodyText(q.body, customer)) + '</div></td></tr>' : '')
    // The items
    + '<tr><td style="padding:20px 26px 0;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">'
    + '<tr><td style="' + head + '">Item</td><td style="' + head + 'text-align:center;">Qty</td>'
    + '<td style="' + head + 'text-align:right;">Price</td><td style="' + head + 'text-align:right;">Amount</td></tr>'
    + rows
    + '<tr><td colspan="3" style="padding:12px 10px 0;font-size:14.5px;font-weight:700;color:#16302E;text-align:right;">Total</td>'
    + '<td style="padding:12px 10px 0;font-size:16px;font-weight:700;color:#16302E;text-align:right;white-space:nowrap;">' + money(total) + '</td></tr>'
    + '</table></td></tr>'
    // Notes
    + (notes ? '<tr><td style="padding:20px 26px 0;">'
        + '<div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">Notes</div>'
        + '<div style="font-size:14px;color:#4A5A58;line-height:1.5;white-space:pre-wrap;">' + esc(notes) + '</div></td></tr>' : '')
    // Footer
    + '<tr><td style="padding:26px;">'
    // How long this quote is good for (quotes sent with a set number of days)
    + (expiresDays ? '<div style="font-size:13.5px;color:#4A5A58;margin:0 0 4px;">This estimate expires in <strong>'
        + expiresDays + (expiresDays === 1 ? ' day' : ' days') + '</strong>, on '
        + esc(new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000).toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'}))
        + '.</div>' : '')
    // Approve / Deny, when the quote can take an answer
    + (respondUrl ? '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;width:100%;"><tr>'
        + '<td style="padding-right:6px;width:50%;"><a href="' + respondUrl + '&a=approve" style="display:block;text-align:center;padding:13px 10px;border-radius:10px;background:' + colour + ';color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;">Approve</a></td>'
        + '<td style="padding-left:6px;width:50%;"><a href="' + respondUrl + '&a=deny" style="display:block;text-align:center;padding:13px 10px;border-radius:10px;background:#B8492E;color:#ffffff;border:1.5px solid #B8492E;font-weight:700;font-size:15px;text-decoration:none;">Decline</a></td>'
        + '</tr></table>'
        // Download quote (Oct 15): the breakdown as a PDF to keep
        + (!quoteLinkCanDownload(respondUrl) ? '' : '<a href="' + respondUrl + '&a=download" style="display:block;text-align:center;margin:12px 0 6px;padding:12px 10px;border-radius:10px;'
        + 'background:#F1F8F7;color:' + esc(colour) + ';border:1.5px solid #BFDCD8;font-weight:700;font-size:14.5px;text-decoration:none;">'
        + '&#8615;&nbsp; Download ' + esc(kindLabel(type || 'Quote').toLowerCase()) + ' (PDF)</a>')
        // Send a message (Oct 22): the customer asks something without answering
        + '<a href="' + respondUrl + '&a=message" style="display:block;text-align:center;margin:12px 0 6px;padding:12px 10px;border-radius:10px;'
        + 'background:#F1F8F7;color:' + esc(colour) + ';border:1.5px solid #BFDCD8;font-weight:700;font-size:14.5px;text-decoration:none;">'
        + '&#9993;&nbsp; Send a message</a>' : '')
    + (((q.closing || '').trim() || signoff) ? '<div style="font-size:14px;color:#4A5A58;padding-top:18px;border-top:1px solid #E6E9E8;white-space:pre-wrap;">'
        + esc((q.closing || '').trim())
        + ((q.closing || '').trim() && signoff ? '<br>' : '') + (signoff ? esc(signoff) : '') + '</div>' : '')
    + '<div style="font-size:13.5px;font-weight:600;color:#16302E;margin-top:10px;">' + esc(company) + '</div>'
    + (bits.length ? '<div style="font-size:12.5px;color:#4A5A58;margin-top:4px;">' + bits.join(' &nbsp;&middot;&nbsp; ') + '</div>' : '')
    + (lsGet('licenseNumber') ? '<div style="font-size:11.5px;color:#8A9997;margin-top:3px;">License ' + esc(lsGet('licenseNumber')) + '</div>' : '')
    + '</td></tr>'
    + '</table></td></tr></table></body></html>');
}

function quoteEmailFormValues(){
  return {
    header: document.getElementById('qeHeader').value,
    subheader: document.getElementById('qeSubheader').value,
    body: document.getElementById('qeBody').value,
    closing: document.getElementById('qeClosing').value,
    signoff: document.getElementById('qeSignoff').value,
    showContact: document.getElementById('qeContact').checked
  };
}

function fillQuoteEmailForm(q){
  const report = lsGet('reportEmailStyle') || {};
  document.getElementById('qeHeader').value = q.header || '';
  document.getElementById('qeHeader').placeholder = companyName();
  document.getElementById('qeSubheader').value = q.subheader || '';
  document.getElementById('qeBody').value = q.body || '';
  document.getElementById('qeClosing').value = q.closing || '';
  document.getElementById('qeSignoff').value = q.signoff !== null && q.signoff !== undefined ? q.signoff
    : (report.signoff !== undefined ? report.signoff : 'Thank you for your business.');
  document.getElementById('qeContact').checked = q.showContact !== false;
}

// Quote numbers: each quote sent gets the next one (1, 2, 3...). The last one
// used is kept in quoteCounter, synced, so numbering carries on from any computer.
function nextQuoteNumber(){
  const used = (workOrders || []).filter(w => w && (w.type || 'Quote') === 'Quote')
    .reduce((m, w) => Math.max(m, Number(w.number) || 0), 0);
  return Math.max(used, Number(lsGet('quoteCounter')) || 0) + 1;
}

// Work orders count on their own, from #0001. The visits on the routes count
// too, so one made in the app is never numbered again here (Oct 2)
function nextWorkOrderNumber(){
  const used = (workOrders || []).filter(w => w && w.type === 'Work Order')
    .reduce((m, w) => Math.max(m, Number(w.number) || 0), 0);
  const onRoutes = (lsGet('scheduledWorkOrders') || [])
    .reduce((m, j) => Math.max(m, Number(j && j.workOrderNumber) || 0), 0);
  return Math.max(used, onRoutes, Number(lsGet('workOrderCounter')) || 0) + 1;
}

// Shown with four digits: #0007
function quoteNumberText(n){ return String(n).padStart(4, '0'); }

function showNextQuoteNumber(){
  const el = document.getElementById('wcQuoteNumber');
  const isWO = (document.getElementById('wcType') || {}).value === 'Work Order';
  if(el) el.textContent = '#' + quoteNumberText(isWO ? nextWorkOrderNumber() : nextQuoteNumber());
}

// A quote from History started as a new work order: its customer and items on
// the Work Order tab, ready for a date, technician and Finalize. The quote
// itself is left as it is.
function convertQuoteToWorkOrder(q){
  switchView('workcenter');
  applyWorkCenterMode('quotes');
  setTimeout(()=>{
    document.getElementById('wcType').value = 'Work Order';
    wcView = 'main';
    resetWorkOrderForm();
    applyWorkOrderType();
    wcSelectedCustomerIds = q.customerId ? [q.customerId] : [];
    renderWcCustomerChips();
    currentLineItems = (q.lineItems || []).map(li => Object.assign({}, li));
    renderLineItems();
    recalcWorkOrderTotal();
    applyWcTicks('wo');
    showToast('Estimate copied to a new work order');
  }, 0);
}

// Resend a quote exactly as it was first sent. Quotes sent before copies were
// kept are rebuilt from today's template (without Approve / Decline).
async function resendQuoteEmail(w, customer){
  if(!customer.email){ showToast('This customer has no email on file'); return false; }
  let html = w.emailHtml;
  if(!html){
    const dateText = w.date
      ? new Date(w.date + 'T12:00:00').toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'})
      : new Date(w.createdAt || Date.now()).toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'});
    html = quoteEmailHtml(customer, w.type || 'Quote', dateText, w.lineItems || [], Number(w.total) || 0, w.notes || '', null, null, w.number);
  }
  const subject = w.emailSubject || (kindLabel(w.type || 'Quote') + ' from ' + companyName() + ' \u2014 ' + customer.name);
  // Plain words, only if the email service can't send the designed one
  let plain = kindLabel(w.type || 'Quote').toUpperCase() + '\n' + customer.name + '\n\n';
  (w.lineItems || []).forEach(li => {
    const qty = parseFloat(li.qty) || 0, price = parseFloat(li.price) || 0;
    plain += (li.description || '') + '  x' + qty + '  $' + price.toFixed(2) + ' each  =  $' + (qty * price).toFixed(2) + '\n';
  });
  plain += '\nTOTAL: $' + (Number(w.total) || 0).toFixed(2);
  if(w.notes) plain += '\n\nNotes: ' + w.notes;
  const sent = await sendQuoteEmail(customer, subject, html, plain);
  if(!sent){ showToast('Could not resend \u2014 check the connection and try again'); return false; }
  w.lastResentAt = new Date().toISOString();
  saveWorkOrders();
  showToast('Estimate resent to ' + (customer.email || customer.name));
  return true;
}

function showSentQuoteEmail(w){
  const customer = customers.find(c => c.id === w.customerId) || {name: 'Customer'};
  let html = w.emailHtml;
  let rebuilt = false;
  if(!html){
    // Sent before copies were kept: rebuilt with today's template, no buttons
    const dateText = w.date
      ? new Date(w.date + 'T12:00:00').toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'})
      : new Date(w.createdAt || Date.now()).toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'});
    html = quoteEmailHtml(customer, w.type || 'Quote', dateText, w.lineItems || [], Number(w.total) || 0, w.notes || '', null, null, w.number);
    rebuilt = true;
  }
  const view = document.createElement('div');
  view.className = 'confirm-overlay';
  const card = document.createElement('div');
  card.className = 'confirm-box';
  card.style.cssText = 'max-width:720px;width:100%;display:flex;flex-direction:column;max-height:90vh;';
  const head = document.createElement('div');
  head.style.cssText = 'margin:0 0 10px;';
  head.innerHTML = '<h3 style="font-size:15px;margin:0 0 3px;"></h3><p style="font-size:12px;color:var(--muted);margin:0;"></p>';
  head.children[0].textContent = w.emailSubject || (kindLabel(w.type || 'Quote') + ' to ' + displayName(customer.name));
  const when = w.createdAt ? new Date(w.createdAt).toLocaleString() : '';
  head.children[1].textContent = rebuilt
    ? 'Sent before copies were kept \u2014 shown with today\u2019s template'
    : 'Sent ' + when + (customer.email ? ' to ' + customer.email : '');
  card.appendChild(head);
  const frame = document.createElement('iframe');
  frame.style.cssText = 'flex:1;min-height:440px;width:100%;border:1px solid var(--line);border-radius:10px;background:#F4F6F5;';
  card.appendChild(frame);
  const shut = document.createElement('button');
  shut.type = 'button';
  shut.className = 'btn btn-primary';
  shut.style.cssText = 'width:auto;align-self:flex-end;margin-top:12px;';
  shut.textContent = 'Close';
  card.appendChild(shut);
  view.appendChild(card);
  document.body.appendChild(view);
  const doc = frame.contentDocument || frame.contentWindow.document;
  doc.open(); doc.write(quoteHtmlForLook(html, w.lineAnswers)); doc.close();
  // Quotes sent while the number sat on the date line: shown here with it on
  // the top line beside QUOTE, like quotes sent now
  try{
    const num = Array.from(doc.querySelectorAll('td span')).find(sp => /^#\d{4,}$/.test((sp.textContent || '').trim()));
    const cell = num && num.closest('td');
    const top = Array.from(doc.querySelectorAll('div')).find(d => /text-transform:\s*uppercase/i.test(d.getAttribute('style') || ''));
    if(num && cell && top && !top.querySelector('span')){
      num.style.verticalAlign = 'middle';
      num.style.marginLeft = '10px';
      num.style.padding = '2px 10px';
      num.style.fontSize = '12.5px';
      num.style.textTransform = 'none';
      top.appendChild(num);
      cell.remove();
    }
  }catch(e){ weirProblem('showSentQuoteEmail', e); }
  // Only a look: the Approve / Decline buttons show as they were sent (Oct 20),
  // and no link can be followed
  try{
    doc.querySelectorAll('a').forEach(a => a.addEventListener('click', e => e.preventDefault()));
  }catch(e){ weirProblem('showSentQuoteEmail', e); }
  shut.addEventListener('click', ()=> view.remove());
}

// Each quote sent gets a secret code on the server (quote_responses, snippet
// 17). The email's buttons open the quote-response function, which asks the
// customer to confirm and records the answer. Each sync picks answers up and
// files the quote into History as Approved or Denied.
// The days set on the Quote form (1 to 365; 30 if left blank)
function quoteExpiresDays(){
  const el = document.getElementById('wcExpiresDays');
  const n = Math.round(Number(el && el.value));
  return n >= 1 && n <= 365 ? n : QUOTE_ANSWER_DAYS;
}

// What the customer's downloaded quote (PDF) shows, kept on the server with the
// quote's code (snippet 34) so the email's Download button works on any phone
// or computer, for good. Read back only by someone holding the email's link.
function quoteDownloadDetails(customer, type, dateText, items, total, notes, quoteNumber, expiresDays, quoteName){
  const style = lsGet('reportEmailStyle') || {};
  const q = loadQuoteEmailStyle();
  const signoff = q.signoff !== null && q.signoff !== undefined ? q.signoff
    : (style.signoff !== undefined ? style.signoff : 'Thank you for your business.');
  const expiresOn = expiresDays
    ? new Date(Date.now() + expiresDays * 86400000).toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'})
    : '';
  return {
    v: 1,
    type: type || 'Quote',
    number: quoteNumber ? quoteNumberText(quoteNumber) : '',
    name: quoteName || '',
    date: dateText || '',
    expiresOn: expiresOn,
    customer: {name: customer.name || '', address: customer.address || ''},
    items: (items || []).map(li => Object.assign({description: String(li.description || ''), qty: parseFloat(li.qty) || 0, price: parseFloat(li.price) || 0},
      li.detail ? {detail: String(li.detail)} : {})),
    total: Number(total) || 0,
    notes: notes || '',
    colour: style.colour || '#134E4A',
    company: {
      name: companyName(),
      phone: q.showContact !== false ? (lsGet('accountPhone') || '') : '',
      email: q.showContact !== false ? (lsGet('accountEmail') || '') : '',
      website: q.showContact !== false ? (lsGet('businessWebsite') || '') : '',
      license: lsGet('licenseNumber') || ''
    },
    signoff: signoff || ''
  };
}

async function registerQuoteResponse(quoteId, expiresDays, details){
  try{
    if(typeof siteUser === 'undefined' || !siteUser || !siteUser.companyId) return null;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    const put = withDetails => sbFetch('/rest/v1/quote_responses?on_conflict=company_id,quote_id', {
      method: 'POST',
      headers: {'Prefer': 'resolution=merge-duplicates,return=minimal'},
      // Sent now: the customer has the quote's days (30 unless set) from this
      // sending to answer. expires_days needs snippet 20 on the server.
      body: JSON.stringify(Object.assign({company_id: siteUser.companyId, quote_id: quoteId, token: token, outcome: null, responded_at: null, created_at: new Date().toISOString()},
        expiresDays && expiresDays !== QUOTE_ANSWER_DAYS ? {expires_days: expiresDays} : {},
        // The breakdown for Download quote (needs snippet 34)
        withDetails ? {details: details} : {}))
    });
    let res = await put(!!details);
    let canDownload = !!details && !!res && res.ok;
    // A server without snippet 34 yet turns the breakdown away: the quote still
    // goes with Approve and Decline, just without Download
    if(details && (!res || !res.ok) && !(res && res.offline)){ res = await put(false); canDownload = false; }
    if(!res || !res.ok) return null;
    quoteCanDownload[token] = canDownload;
    // The page on this website that asks the customer to confirm (Supabase shows
    // pages from its own addresses as plain text); it carries which server to tell
    return new URL('quote-response.html', location.href).href.split('?')[0]
      + '?s=' + encodeURIComponent(SUPABASE_URL) + '&t=' + token;
  }catch(e){ return null; }
}

function expireOldQuotes(){
  let changed = false;
  (workOrders || []).forEach(w=>{
    if(!w || (w.type || 'Quote') !== 'Quote' || w.closed || w.status === 'draft') return;
    // Each quote's own days (30 for quotes sent before they could be set)
    const days = Number(w.expiresDays) || QUOTE_ANSWER_DAYS;
    const cutoff = Date.now() - days * 24 * 60 * 60 * 1000;
    const sent = new Date(w.createdAt || 0).getTime();
    if(sent && sent < cutoff){
      w.closed = true;
      w.expired = true;
      w.expiredAt = new Date(sent + days * 24 * 60 * 60 * 1000).toISOString();
      changed = true;
    }
  });
  if(changed) saveWorkOrders();
  return changed;
}

// "✉ 1 message" beside a quote that has some (Oct 22); pressing it opens the
// quote in the customer's Jobs tab, where the messages are
function addQuoteMessagePill(el, w){
  const n = (w && w.customerMessages || []).length;
  if(!el || !n) return;
  const pill = document.createElement('button');
  pill.type = 'button';
  pill.style.cssText = 'margin-left:8px;padding:2px 8px;border-radius:7px;border:0;background:#FBEAE4;color:var(--rust);'
    + 'font:inherit;font-size:11.5px;font-weight:700;cursor:pointer;';
  pill.textContent = '\u2709 ' + n + (n === 1 ? ' message' : ' messages');
  pill.title = 'See the customer\u2019s ' + (n === 1 ? 'message' : 'messages');
  pill.addEventListener('click', e=>{ e.stopPropagation(); try{ openJobReport(w.customerId, 'q:' + w.id); }catch(err){} });
  el.appendChild(pill);
}

async function takeQuoteAnswers(){
  if(typeof restoringBackup !== 'undefined' && restoringBackup) return;   // restoring: nothing writes
  try{
    // Expired ones first, then any answers
    if(expireOldQuotes()){
      const page = document.getElementById('view-workcenter');
      // Only while Quote / Work Order / Task is the WorkCenter tab showing (Oct 3)
      if(page && page.classList.contains('active') && workCenterMode === 'quotes') applyWorkOrderType();
    }
    if(typeof siteUser === 'undefined' || !siteUser || !siteUser.companyId) return;
    const res = await sbFetch('/rest/v1/quote_responses?select=quote_id,outcome,responded_at,details&outcome=not.is.null', {method: 'GET'});
    if(!res || !res.ok || !Array.isArray(res.body)) return;
    let changed = false;
    res.body.forEach(a=>{
      const w = workOrders.find(x => x.id === a.quote_id);
      if(!w) return;
      const approved = a.outcome === 'approved';
      // Each line's answer (Nov 1): 'approved', 'denied' or null, in line order
      const lines = a.details && Array.isArray(a.details.answers) ? a.details.answers.map(x => x === 'approved' || x === 'denied' ? x : null) : null;
      const sameLines = JSON.stringify(lines || null) === JSON.stringify(w.lineAnswers || null);
      if(w.closed && !w.expired && !!w.approved === approved && !!w.denied === !approved && sameLines) return;
      if(lines) w.lineAnswers = lines; else delete w.lineAnswers;
      w.closed = true;
      w.approved = approved;
      w.denied = !approved;
      w.expired = false;
      w[approved ? 'approvedAt' : 'deniedAt'] = a.responded_at || new Date().toISOString();
      w.answeredByCustomer = true;
      changed = true;
    });
    // Messages the customer sent from the quote email (Oct 22, snippet 37)
    try{
      const mr = await sbFetch('/rest/v1/quote_responses?select=quote_id,messages&messages=neq.%5B%5D', {method: 'GET'});
      if(mr && mr.ok && Array.isArray(mr.body)) mr.body.forEach(a=>{
        const w = workOrders.find(x => x.id === a.quote_id);
        if(!w || !Array.isArray(a.messages)) return;
        const now = a.messages.filter(m => m && m.text).map(m => ({at: String(m.at || ''), text: String(m.text)}));
        if(JSON.stringify(now) === JSON.stringify(w.customerMessages || [])) return;
        w.customerMessages = now;
        changed = true;
      });
    }catch(e){}
    if(changed){
      saveWorkOrders();
      // A customer's Jobs tab that's open shows the message straight away
      try{ if(typeof editingId !== 'undefined' && editingId) renderCustomerWorkOrders(editingId, true); }catch(e){ weirProblem('takeQuoteAnswers', e); }
      try{ const cl = document.getElementById('wcCurrentList'); if(cl && cl.offsetParent && workCenterMode === 'quotes' && wcView === 'current' && !wcCurOpen) renderCurrentList(document.getElementById('wcType').value); }catch(e){ weirProblem('takeQuoteAnswers', e); }
      const wcPage = document.getElementById('view-workcenter');
      if(wcPage && wcPage.classList.contains('active') && workCenterMode === 'quotes') applyWorkOrderType();
      // The answer shows in Alerts straight away (Oct 15)
      try{ renderAlerts(); }catch(e){ try{ updateAlertsBadge(); }catch(e2){} }
    }
  }catch(e){}
}

// Through the report function, and only that (Oct 3: the EmailJS fallback
// is gone — it sent from one shared mailbox)
async function sendQuoteEmail(customer, subject, html, plainText){
  if(!customer.email){ showToast('This customer has no email on file'); return false; }
  const res = await sbFetch('/functions/v1/send-report', {
    method: 'POST',
    body: JSON.stringify({to: customerEmailTo(customer), subject: subject, html: html, customerId: customer.id, kind: 'quote'})
  });
  if(res.ok) return true;
  recordEmailFailure(customer, 'Estimate', customerEmailTo(customer), emailFailReason(res));
  showToast('Could not send the estimate \u2014 the office could not be reached. Try again in a moment.');
  return false;
}

// Reopens an existing quote or work order in the WorkCenter form for editing
function loadWorkOrderIntoForm(w){
  switchView('workcenter');
  applyWorkCenterMode('quotes');
  setTimeout(()=>{
    document.getElementById('wcType').value = w.type || 'Quote';
    // Straight to its own tab, where the form is
    wcView = 'main';
    applyWorkOrderType();

    wcSelectedCustomerIds = w.customerId ? [w.customerId] : [];
    renderWcCustomerChips();

    const dateEl = document.getElementById('wcDate');
    if(dateEl) dateEl.value = w.date || '';
    document.getElementById('wcPhotoRequired').checked = !!w.photoRequired;
    document.getElementById('wcVideoRequired').checked = !!w.videoRequired;
    document.getElementById('wcEmailCustomer').checked = w.emailCustomer !== false;
    document.getElementById('wcEmailPrices').checked = w.emailPrices !== false;
    document.getElementById('wcQuoteName').value = w.name || '';
    document.getElementById('wcExpiresDays').value = String(w.expiresDays || QUOTE_ANSWER_DAYS || 30);

    currentLineItems = (w.lineItems || []).map(li => ({...li}));
    renderLineItems();
    recalcWorkOrderTotal();

    document.getElementById('wcNotes').value = w.notes || '';

    populateWorkOrderTechnicians();
    setPickedTechIds(document.getElementById('wcTechnician'),
      (w.technicianIds || (w.technicianId ? [w.technicianId] : [])).map(String));

    const repeatEl = document.getElementById('wcRepeat');
    if(repeatEl){
      repeatEl.value = w.repeat || 'none';
      // An older work order set to months: no longer a choice, so Just once
      if(!repeatEl.value) repeatEl.value = 'none';
      const box = document.getElementById('wcCustomRepeat');
      if(box) box.style.display = repeatEl.value === 'custom' ? 'flex' : 'none';
      const untilWrap = document.getElementById('wcRepeatUntilWrap');
      if(untilWrap) untilWrap.style.display = repeatEl.value === 'none' ? 'none' : 'block';
      const untilEl = document.getElementById('wcRepeatUntil');
      if(untilEl) untilEl.value = w.repeatUntil || '';
    }

    // No "Editing a saved …" heading: it only took up space

    // Where it was put in the route (Oct 23)
    routePlaceRefresh(); if(rpWo) rpWo.set(w.placeAfter);

    window.scrollTo({top: 0, behavior: 'smooth'});
    showToast('Loaded — make your changes, then send or finalize');
  }, 60);
}

function qoMoney(n){ return '$' + (Number(n) || 0).toFixed(2); }

function qoEntriesFor(customerId){
  const cid = String(customerId);
  const out = [];
  const jobs = lsGet('scheduledWorkOrders') || [];
  (workOrders || []).filter(w => w && String(w.customerId) === cid).forEach(w=>{
    const isQuote = (w.type || 'Quote') === 'Quote';
    const num = w.number ? ' #' + quoteNumberText(w.number) : '';
    if(isQuote){
      const lt = quoteLineTally(w);
      const outcome = w.approved ? (lt.mixed ? 'Approved ' + lt.yes + ' of ' + lt.of : 'Approved') : w.denied ? 'Declined' : w.expired ? 'Expired' : (w.status === 'draft' ? 'Draft' : 'Sent');
      // The badge says where the customer stands; the row says what's on it (Oct 3)
      const status = w.approved ? 'approved' : w.denied ? 'declined' : w.expired ? 'expired' : 'pending';
      out.push({key: 'q:' + w.id, kind: 'quote', w: w, tag: 'Estimate' + num, badge: 'Estimate', num: num.trim(), outcome: outcome, status: status,
        title: (w.lineItems || []).map(li => li.description).filter(Boolean).join(', ') || w.name || '',
        done: !!w.closed, date: w.createdAt || ''});
      return;
    }
    const mine = jobs.filter(j => j && j.workOrderId === w.id);
    if(!mine.length){
      out.push({key: 'wh:' + w.id, kind: 'workorder', w: w, tag: 'Work order' + num, badge: 'Work order', num: num.trim(),
        title: (w.lineItems || []).map(li => li.description).filter(Boolean).join(', '), done: false,
        date: w.date ? w.date + 'T12:00:00' : (w.createdAt || '')});
      return;
    }
    // A repeat's upcoming visits are one row that opens to them (Oct 3);
    // finished ones keep a row each
    const upcoming = mine.filter(j => j.status !== 'done').sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    if(upcoming.length > 1){
      out.push({key: 'ws:' + w.id, kind: 'series', of: 'workorder', w: w, items: upcoming, tag: 'Work order' + num, badge: 'Work order', num: num.trim(),
        title: (upcoming[0].title || '') + ' \u00b7 ' + upcoming.length + ' scheduled', done: false,
        date: (upcoming[0].date || '') + 'T12:00:00'});
    }
    mine.forEach(j=>{
      if(upcoming.length > 1 && j.status !== 'done') return;
      out.push({key: 'wo:' + j.id, kind: 'workorder', w: w, j: j, tag: 'Work order' + num, badge: 'Work order', num: num.trim(),
        title: j.title || '', done: j.status === 'done',
        date: j.status === 'done' && j.doneAt ? j.doneAt : (j.date || '') + 'T12:00:00'});
    });
  });
  (lsGet('scheduledFilterCleans') || []).filter(f => f && String(f.customerId) === cid).forEach(f=>{
    // What the row says: whether it needs parts replaced (Oct 3)
    const parts = Array.isArray(f.doneReplacements) ? f.doneReplacements.filter(Boolean) : [];
    const said = f.status !== 'done' ? 'Not done yet'
      : parts.length ? 'Needs replacing: ' + parts.join(', ') : 'No replacements needed';
    // Parts the office has ticked as replaced show crossed through
    const replaced = new Set(f.replacedItems || []);
    const html = parts.length && f.status === 'done'
      ? 'Needs replacing: ' + parts.map(x => replaced.has(x)
          ? '<s title="Replaced">' + escapeSyncText(x) + '</s>' : escapeSyncText(x)).join(', ')
      : '';
    out.push({key: 'fc:' + f.id, kind: 'clean', f: f, tag: 'Filter clean', title: said, titleHtml: html,
      done: f.status === 'done', date: f.status === 'done' && f.doneAt ? f.doneAt : (f.date || '') + 'T12:00:00'});
  });
  // Pool drains (Oct 15): each drain sent to the app, done or still to do
  (lsGet('scheduledPoolDrains') || []).filter(f => f && f.id && String(f.customerId) === cid).forEach(f=>{
    const label = f.bodyName ? f.bodyName + ' drain'
      : ({spa: 'Spa drain', fountain: 'Fountain drain', extra: 'Extra body drain'}[f.bodyKind] || 'Pool drain');
    const extra = (Array.isArray(f.lineItems) ? f.lineItems : []).map(li => li && li.description).filter(Boolean);
    out.push({key: 'pd:' + f.id, kind: 'drain', f: f, tag: label,
      title: f.status !== 'done' ? 'Not done yet' + (extra.length ? ' · ' + extra.join(', ') : '') : (extra.length ? extra.join(', ') : 'Done'),
      done: f.status === 'done', date: f.status === 'done' && f.doneAt ? f.doneAt : (f.date || '') + 'T12:00:00'});
  });
  // Repeating tasks the same way: their upcoming ones are one row
  const myTasks = (tasks || []).filter(t => t && (t.customerIds || []).map(String).indexOf(cid) !== -1);
  const taskSeries = {};
  myTasks.filter(t => !t.done && t.seriesId).forEach(t=>{ (taskSeries[t.seriesId] = taskSeries[t.seriesId] || []).push(t); });
  Object.keys(taskSeries).forEach(sid=>{
    const list = taskSeries[sid].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    if(list.length < 2){ delete taskSeries[sid]; return; }
    out.push({key: 'ts:' + sid, kind: 'series', of: 'task', items: list, tag: calIsRefill(list[0]) ? 'Clean & refill' : 'Task', shown: calIsRefill(list[0]) ? 'refill' : '',
      title: (list[0].title || 'Task') + ' \u00b7 ' + list.length + ' scheduled', done: false,
      date: list[0].date ? list[0].date + 'T12:00:00' : ''});
  });
  myTasks.filter(t => !(t.seriesId && !t.done && taskSeries[t.seriesId])).forEach(t=>{
    out.push({key: 'tk:' + t.id, kind: 'task', t: t, tag: calIsRefill(t) ? 'Clean & refill' : 'Task', shown: calIsRefill(t) ? 'refill' : '', title: t.title || '',
      done: !!t.done, date: t.done && t.doneAt ? t.doneAt : (t.date ? t.date + 'T12:00:00' : (t.createdAt || ''))});
  });
  return out.sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

// The opened part of a row: the same report layout as Service Reports
// "Completed <date> by <who>" with the time on the job beside it (Oct 25)
function qoDoneRow(word, date, who, ms){
  const d = document.createElement('div');
  d.className = 'rdate rdate-row';
  d.innerHTML = '<span>' + escapeSyncText(word) + ' <b>' + escapeSyncText(date) + '</b>' + (who ? ' by <b>' + escapeSyncText(who) + '</b>' : '') + '</span>'
    + (ms ? jobTimePill(ms) : '');
  return d;
}

function qoDoc(heading, lines, current, onComplete){
  const doc = document.createElement('div');
  doc.className = 'report-doc';
  doc.style.marginTop = '8px';
  const head = document.createElement('div');
  head.className = 'report-head';
  const left = document.createElement('div');
  const h = document.createElement('h3');
  h.textContent = heading;
  left.appendChild(h);
  // The label grey, the answer dark and bold (Oct 25)
  lines.filter(Boolean).forEach(t=>{
    const d = document.createElement('div'); d.className = 'rdate';
    if(t && t.nodeType === 1){ left.appendChild(t); return; }
    const m = String(t).match(/^(Scheduled for|Written|Technician:|Group:|Status:|Completed|Submitted by)\s+(.+)$/);
    if(m){ d.appendChild(document.createTextNode(m[1] + ' ')); const b = document.createElement('b'); b.textContent = m[2]; d.appendChild(b); }
    else d.textContent = t;
    left.appendChild(d);
  });
  const badge = document.createElement('div');
  badge.className = 'report-badge';
  badge.textContent = current ? 'Current' : 'Completed';
  head.appendChild(left);
  // Mark completed beside the Current badge (Oct 15)
  if(current && onComplete){
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
    const done = document.createElement('button');
    done.type = 'button';
    done.className = 'btn btn-ghost';
    done.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;';
    done.textContent = 'Mark completed';
    done.addEventListener('click', e=>{ e.stopPropagation(); onComplete(); });
    right.appendChild(done); right.appendChild(badge);
    head.appendChild(right);
  } else head.appendChild(badge);
  doc.appendChild(head);
  return doc;
}

function qoSection(doc, label, el){
  const sec = document.createElement('div');
  sec.className = 'report-sec';
  sec.textContent = label;
  doc.appendChild(sec);
  doc.appendChild(el);
}

function qoNotes(text){ const n = document.createElement('div'); n.className = 'report-notes'; n.textContent = text; return n; }

function qoItems(items){
  const table = document.createElement('table');
  table.className = 'report-table';
  let total = 0;
  items.filter(li => li && String(li.description || '').trim()).forEach(li=>{
    const qty = Number(li.qty) || 1, price = Number(li.price) || 0;
    total += qty * price;
    const tr = document.createElement('tr');
    const a = document.createElement('td'); a.textContent = li.description;
    const b = document.createElement('td');
    b.style.cssText = "text-align:right;color:var(--muted);font-family:'Inter',sans-serif;font-weight:500;white-space:nowrap;";
    b.textContent = qty + ' \u00d7 ' + qoMoney(price);
    const c = document.createElement('td'); c.style.width = '90px'; c.textContent = qoMoney(qty * price);
    tr.appendChild(a); tr.appendChild(b); tr.appendChild(c);
    table.appendChild(tr);
  });
  const tr = document.createElement('tr');
  tr.innerHTML = '<td style="color:var(--ink);font-weight:600;border-bottom:none;">Total</td><td style="border-bottom:none;"></td>'
    + '<td style="color:var(--gold);border-bottom:none;"></td>';
  tr.lastChild.textContent = qoMoney(total);
  table.appendChild(tr);
  return table;
}

// Done by the office without going through the field, as WorkCenter's Current
// and the drain and filter clean calendars do it (Oct 15). The report stays open.
function qoMarkCompleted(item, customerId){
  const stamp = new Date().toISOString();
  const mark = r => { r.status = 'done'; r.doneAt = stamp; r.doneBy = 'office'; };
  if(item.kind === 'task'){
    const t = tasks.find(x => x.id === item.t.id);
    if(!t) return;
    Object.assign(t, {done: true, doneAt: stamp, doneBy: 'office'});
    saveTasks();
  } else {
    const listKey = {workorder: 'scheduledWorkOrders', clean: 'scheduledFilterCleans', drain: 'scheduledPoolDrains'}[item.kind];
    const rec = item.kind === 'workorder' ? item.j : item.f;
    if(!listKey || !rec) return;
    const list = lsGet(listKey) || [];
    const r = list.find(x => x && x.id === rec.id);
    if(!r || r.status === 'done') return;
    mark(r);
    lsSet(listKey, list);
  }
  renderCustomerWorkOrders(customerId);
  try{ renderWorkOrderHistory(); }catch(e){ weirProblem('qoMarkCompleted', e); }
  try{ if(typeof renderTaskList === 'function') renderTaskList(); }catch(e){}
  showToast('Completed');
}

// On the same line as the job's heading, at the far right: the job as the
// customer would read it, emailed (from "<company> via Weir", replies to the
// company) or saved as a PDF. A quote is resent exactly as it first went, with
// its Approve and Decline buttons.
function qoJobInfo(item){
  const when = d => d ? fmtDate(String(d).length === 10 ? d + 'T12:00:00' : d) : '';
  const at = d => { try{ return new Date(d).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'}); }catch(e){ return ''; } };
  const tech = id => id === 'office' ? 'the office' : (technicianNameById(id) || '');
  const info = {title: '', lines: [], items: [], itemsLabel: 'Line items', sections: [], photos: [], kind: 'email', prices: true};
  const done = (x, word)=>{
    if(x.doneAt) info.lines.push((word || 'Completed') + ' ' + when(x.doneAt) + (at(x.doneAt) ? ' at ' + at(x.doneAt) : '')
      + (x.doneBy ? ' by ' + (tech(x.doneBy) || 'a technician') : ''));
    if(x.doneDurationMs) info.lines.push('Time on the job: ' + jobDurationText(x.doneDurationMs));
    if((x.doneReplacements || []).length) info.sections.push(['Needs replacing', x.doneReplacements.join(', ')]);
    if(Array.isArray(x.doneExtraWork) && x.doneExtraWork.length){
      const [checks, rest] = splitDrainChecks(x.doneExtraWork);
      if(checks.length) info.sections.push(['Before draining', checks.map(t => t + ' \u2713').join(' \u00b7 ')]);
      if(rest.length) info.sections.push(['Extra work done', rest.join(', ')]);
    }
    if(x.doneNotes) info.sections.push(['Technician’s notes', x.doneNotes]);
    info.photos = [x.donePhoto].concat(x.donePhotoMore || []).filter(Boolean);
  };
  if(item.kind === 'quote'){
    const w = item.w;
    info.title = 'Estimate' + (w.number ? ' #' + quoteNumberText(w.number) : '');
    info.kind = 'quote';
    if(w.createdAt) info.lines.push('Written ' + when(w.createdAt));
    info.lines.push('Status: ' + item.outcome);
    info.items = w.lineItems || [];
    if(w.notes) info.sections.push(['Notes', w.notes]);
  } else if(item.kind === 'workorder'){
    const w = item.w, j = item.j || w;
    info.title = 'Work order' + (w.number ? ' #' + quoteNumberText(w.number) : (j.workOrderNumber ? ' #' + quoteNumberText(j.workOrderNumber) : ''));
    info.kind = 'workorder';
    info.prices = j.emailPrices !== false;
    if(j.date) info.lines.push('Scheduled for ' + when(j.date));
    if(!j.doneAt && tech(j.technicianId)) info.lines.push('Technician: ' + tech(j.technicianId));
    info.items = j.lineItems || w.lineItems || [];
    if(j.notes || w.notes) info.sections.push(['Work order notes', j.notes || w.notes]);
    if(item.j) done(item.j, 'Submitted');
  } else if(item.kind === 'clean'){
    const f = item.f;
    info.title = 'Filter clean';
    info.kind = 'clean';
    if(f.date) info.lines.push('Scheduled for ' + when(f.date));
    if(!f.doneAt && tech(f.technicianId)) info.lines.push('Technician: ' + tech(f.technicianId));
    info.items = f.lineItems || [];
    info.itemsLabel = 'Extra work';
    done(f);
  } else if(item.kind === 'drain'){
    const f = item.f;
    info.title = item.tag || 'Pool drain';
    info.kind = 'drain';
    if(f.date) info.lines.push('Scheduled for ' + when(f.date));
    if(!f.doneAt && tech(f.technicianId)) info.lines.push('Technician: ' + tech(f.technicianId));
    info.items = f.lineItems || [];
    info.itemsLabel = 'Extra work';
    if(f.notes) info.sections.push(['Notes', f.notes]);
    done(f);
  } else {
    const t = item.t;
    info.title = calIsRefill(t) ? 'Clean & refill' : 'Task' + (t.title ? ': ' + t.title : '');
    if(t.date) info.lines.push('Scheduled for ' + when(t.date));
    if(!t.done && tech(t.technicianId)) info.lines.push('Technician: ' + tech(t.technicianId));
    if(t.details) info.sections.push(['Details', t.details]);
    if(t.done) done(t);
  }
  info.items = (info.items || []).filter(li => li && String(li.description || '').trim());
  return info;
}

function qoJobEmailHtml(customer, info){
  const esc = escapeSyncText;
  const style = loadEmailStyle();
  const colour = style.colour || '#134E4A';
  const money = n => '$' + (Number(n) || 0).toFixed(2);
  let rows = '', total = 0;
  info.items.forEach(li=>{
    const qty = Number(li.qty) || 1, price = Number(li.price) || 0;
    total += qty * price;
    rows += '<tr><td style="padding:9px 10px;border-bottom:1px solid #E6E9E8;font-size:14px;color:#16302E;">' + esc(li.description) + '</td>'
      + (info.prices ? '<td style="padding:9px 10px;border-bottom:1px solid #E6E9E8;font-size:14px;color:#4A5A58;text-align:center;white-space:nowrap;">' + qty + '</td>'
        + '<td style="padding:9px 10px;border-bottom:1px solid #E6E9E8;font-size:14px;color:#16302E;font-weight:600;text-align:right;white-space:nowrap;">' + money(qty * price) + '</td>' : '') + '</tr>';
  });
  const bits = [];
  if(style.showContact !== false){
    if(lsGet('accountPhone')) bits.push(esc(lsGet('accountPhone')));
    if(lsGet('accountEmail')) bits.push(esc(lsGet('accountEmail')));
  }
  return '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background:#F4F6F5;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#F4F6F5;padding:24px 12px;"><tr><td align="center">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:580px;background:#FFFFFF;border-radius:12px;overflow:hidden;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;">'
    + '<tr><td style="background:' + esc(colour) + ';padding:22px 26px;"><div style="font-size:19px;font-weight:700;color:#ffffff;">' + esc(companyName()) + '</div>'
    + (bits.length ? '<div style="font-size:12.5px;color:#DCEDEA;margin-top:4px;">' + bits.join(' &nbsp;&middot;&nbsp; ') + '</div>' : '') + '</td></tr>'
    + '<tr><td style="padding:22px 26px 0;"><div style="font-size:18px;font-weight:700;color:#16302E;">' + esc(info.title) + '</div>'
    + '<div style="font-size:14px;color:#4A5A58;margin-top:4px;">' + esc(customer.name || '') + (customer.address ? ' &middot; ' + esc(customer.address) : '') + '</div>'
    + info.lines.map(l => '<div style="font-size:13.5px;color:#4A5A58;margin-top:3px;">' + esc(l) + '</div>').join('') + '</td></tr>'
    + (rows ? '<tr><td style="padding:18px 26px 0;"><div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">' + esc(info.itemsLabel) + '</div>'
      + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;">' + rows
      + (info.prices && total ? '<tr><td colspan="2" style="padding:12px 10px 0;font-size:14.5px;font-weight:700;color:#16302E;text-align:right;">Total</td><td style="padding:12px 10px 0;font-size:16px;font-weight:700;color:#16302E;text-align:right;white-space:nowrap;">' + money(total) + '</td></tr>' : '')
      + '</table></td></tr>' : '')
    + info.sections.map(([h, t]) => '<tr><td style="padding:18px 26px 0;"><div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">' + esc(h) + '</div>'
      + '<div style="font-size:14px;color:#4A5A58;line-height:1.5;white-space:pre-wrap;">' + esc(t) + '</div></td></tr>').join('')
    + '<tr><td style="padding:26px;"><div style="font-size:14px;color:#4A5A58;padding-top:18px;border-top:1px solid #E6E9E8;">' + esc(style.signoff || 'Thank you for your business.') + '</div>'
    + '<div style="font-size:13.5px;font-weight:600;color:#16302E;margin-top:10px;">' + esc(companyName()) + '</div></td></tr>'
    + '</table></td></tr></table></body></html>';
}

async function qoEmailJob(item, customerId){
  const customer = customers.find(c => c.id === customerId);
  if(!customer){ showToast('This customer is no longer on file'); return; }
  if(item.kind === 'quote'){
    const ok = await confirmDialog('Email this estimate to ' + esc(customerEmailTo(customer) || 'the customer') + ' again, exactly as it first went?', 'Send');
    if(ok) await resendQuoteEmail(item.w, customer);
    return;
  }
  const to = customerEmailTo(customer);
  if(!to){ showToast('This customer has no email on file'); return; }
  const info = qoJobInfo(item);
  const ok = await confirmDialog('Email this ' + info.title.replace(/:.*/, '').toLowerCase() + ' to ' + esc(to) + '?', 'Send');
  if(!ok) return;
  showToast('Sending…');
  const photos = [];
  for(let i = 0; i < Math.min(info.photos.length, 10); i++){
    try{
      const src = await resolvePhoto(info.photos[i]);
      const m = String(src || '').match(/^data:image\/[a-z]+;base64,(.+)$/);
      if(m) photos.push({filename: 'photo-' + (i + 1) + '.jpg', content: m[1], caption: info.photos.length > 1 ? 'Photo ' + (i + 1) : 'Photo'});
    }catch(e){ weirProblem('qoEmailJob', e); }
  }
  const subject = info.title.replace(/^Task: /, '') + ' — ' + companyName();
  const res = await sbFetch('/functions/v1/send-report', {method: 'POST',
    body: JSON.stringify({to: to, subject: subject, html: qoJobEmailHtml(customer, info), customerId: customer.id, kind: info.kind, photos: photos})});
  if(res && res.ok){ showToast('Emailed to ' + to); return; }
  recordEmailFailure(customer, info.title, to, emailFailReason(res));
  showToast('Could not send it — the office could not be reached. Try again in a moment.');
}

function qoLoadPdfLib(){
  if(window.jspdf) return Promise.resolve(true);
  return new Promise(resolve=>{
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
    sc.onload = ()=> resolve(!!window.jspdf);
    sc.onerror = ()=> resolve(false);
    document.head.appendChild(sc);
  });
}

async function qoDownloadJob(item, customerId){
  const customer = customers.find(c => c.id === customerId) || {};
  const info = qoJobInfo(item);
  if(!(await qoLoadPdfLib())){ showToast('The PDF maker couldn’t load. Check the connection and try again.'); return; }
  const {jsPDF} = window.jspdf;
  const doc = new jsPDF({unit: 'pt', format: 'letter'});
  const W = doc.internal.pageSize.getWidth(), H = doc.internal.pageSize.getHeight(), L = 48, R = W - 48;
  let y = 56;
  const room = need => { if(y + need > H - 48){ doc.addPage(); y = 56; } };
  const style = loadEmailStyle();
  const hex = String(style.colour || '#134E4A').replace('#', '');
  const rgb = [0, 2, 4].map(i => parseInt(hex.substr(i, 2), 16) || 0);
  doc.setFillColor(rgb[0], rgb[1], rgb[2]); doc.rect(0, 0, W, 40, 'F');
  doc.setTextColor(255, 255, 255); doc.setFont('helvetica', 'bold'); doc.setFontSize(14);
  doc.text(companyName(), L, 26);
  doc.setTextColor(22, 48, 46); doc.setFontSize(18); y = 76;
  doc.text(info.title, L, y); y += 20;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(74, 90, 88);
  [String(customer.name || '') + (customer.address ? ' · ' + customer.address : '')].concat(info.lines).forEach(l=>{
    doc.splitTextToSize(l, R - L).forEach(t => { room(16); doc.text(t, L, y); y += 15; });
  });
  const heading = t => { y += 12; room(24); doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.setTextColor(15, 118, 110); doc.text(t.toUpperCase(), L, y); y += 14; doc.setFont('helvetica', 'normal'); doc.setFontSize(11); doc.setTextColor(22, 48, 46); };
  if(info.items.length){
    heading(info.itemsLabel);
    let total = 0;
    info.items.forEach(li=>{
      const qty = Number(li.qty) || 1, price = Number(li.price) || 0;
      total += qty * price;
      const desc = doc.splitTextToSize(String(li.description), info.prices ? R - L - 150 : R - L);
      room(desc.length * 14 + 6);
      desc.forEach((t, i) => doc.text(t, L, y + i * 14));
      if(info.prices){ doc.text(qty + ' × $' + price.toFixed(2), R - 70, y, {align: 'right'}); doc.text('$' + (qty * price).toFixed(2), R, y, {align: 'right'}); }
      y += desc.length * 14 + 6;
      doc.setDrawColor(230, 233, 232); doc.line(L, y - 10, R, y - 10);
    });
    if(info.prices && total){ room(18); doc.setFont('helvetica', 'bold'); doc.text('Total', R - 70, y + 4, {align: 'right'}); doc.text('$' + total.toFixed(2), R, y + 4, {align: 'right'}); doc.setFont('helvetica', 'normal'); y += 18; }
  }
  info.sections.forEach(([h, t])=>{
    heading(h);
    doc.setTextColor(74, 90, 88);
    doc.splitTextToSize(String(t), R - L).forEach(line => { room(15); doc.text(line, L, y); y += 15; });
  });
  if(info.photos.length){
    heading(info.photos.length === 1 ? 'Photo' : 'Photos');
    const w = (R - L - 12) / 2;
    let col = 0, rowH = 0;
    for(const ref of info.photos){
      let src = null;
      try{ src = await resolvePhoto(ref); }catch(e){ weirProblem('qoDownloadJob', e); }
      if(!src || !/^data:image\//.test(src)) continue;
      const dims = await new Promise(res=>{ const im = new Image(); im.onload = ()=> res([im.naturalWidth, im.naturalHeight]); im.onerror = ()=> res([4, 3]); im.src = src; });
      const h = w * dims[1] / (dims[0] || 1);
      if(col === 0) room(h + 10);
      try{ doc.addImage(src, /png/.test(src.slice(0, 20)) ? 'PNG' : 'JPEG', L + col * (w + 12), y, w, h); }catch(e){}
      rowH = Math.max(rowH, h);
      col++;
      if(col === 2){ col = 0; y += rowH + 10; rowH = 0; }
    }
    if(col) y += rowH + 10;
  }
  const safe = s => String(s || '').replace(/[^A-Za-z0-9 #-]+/g, '').trim().replace(/\s+/g, ' ');
  doc.save(safe(info.title.replace(/^Task: .*/, 'Task')) + ' - ' + safe(customer.name || 'customer') + '.pdf');
}

// Puts the two buttons at the far right of the job's heading line, before
// Mark completed and the Current / Completed badge
function qoAddJobButtons(doc, item, customerId){
  try{
    if(!doc || item.kind === 'series') return doc;
    const head = doc.querySelector('.report-head');
    if(!head) return doc;
    let right = head.lastElementChild;
    if(!right || right === head.firstElementChild) return doc;
    if(right.classList.contains('report-badge')){
      const wrap = document.createElement('div');
      head.insertBefore(wrap, right);
      wrap.appendChild(right);
      right = wrap;
    }
    right.style.display = 'flex'; right.style.alignItems = 'center'; right.style.gap = '8px';
    right.style.flexWrap = 'wrap'; right.style.justifyContent = 'flex-end'; right.style.flexShrink = '0';
    const mk = (label, svg, fn)=>{
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-ghost';
      b.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;display:inline-flex;align-items:center;gap:6px;';
      b.innerHTML = svg + '<span></span>';
      b.lastChild.textContent = label;
      b.addEventListener('click', e=>{ e.stopPropagation(); fn(); });
      return b;
    };
    const email = mk('Email to customer', '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/></svg>', ()=> qoEmailJob(item, customerId));
    const dl = mk('Download', '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>', ()=> qoDownloadJob(item, customerId));
    right.insertBefore(dl, right.firstChild);
    right.insertBefore(email, dl);
  }catch(e){ weirProblem('qoAddJobButtons', e); }
  return doc;
}

// Reply in Weir (Oct 25): a box for the office's answer to a customer's quote
// message, emailed from "<company> via Weir" (their reply comes to the
// business email) and kept on the quote under their message
function qoReplyInWeir(w, cust, customerId){
  const to = customerEmailTo(cust);
  if(!to){ showToast('This customer has no email on file'); return; }
  const last = (w.customerMessages || []).slice().sort((a, b) => String(a.at || '').localeCompare(String(b.at || ''))).pop();
  const num = w.number ? ' #' + quoteNumberText(w.number) : '';
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:440px;width:100%;text-align:left;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 4px;"></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;"></p>'
    + (last ? '<div data-q style="background:var(--surface-alt, #F6F8F7);border-left:3px solid #BFDCD8;border-radius:6px;padding:8px 10px;font-size:12.5px;color:var(--muted);margin-bottom:10px;white-space:pre-wrap;max-height:120px;overflow-y:auto;"></div>' : '')
    + '<textarea id="qoReplyText" rows="5" placeholder="Type your reply" style="width:100%;min-height:110px;"></textarea>'
    + '<div class="btn-row" style="flex-wrap:nowrap;margin-top:12px;"><button type="button" class="btn btn-primary" data-send style="flex:1 1 0;">Send</button>'
    + '<button type="button" class="btn btn-ghost" data-cancel style="flex:1 1 0;">Cancel</button></div>';
  box.querySelector('h3').textContent = 'Reply to ' + displayName(cust.name || 'the customer');
  box.querySelector('p').textContent = 'Goes to ' + to + ' from "' + companyName() + ' via Weir". Their reply comes to your business email.';
  if(last) box.querySelector('[data-q]').textContent = last.text;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const ta = box.querySelector('#qoReplyText');
  setTimeout(()=> ta.focus(), 0);
  const close = ()=> overlay.remove();
  box.querySelector('[data-cancel]').addEventListener('click', close);
  const send = box.querySelector('[data-send]');
  send.addEventListener('click', async ()=>{
    const text = ta.value.trim();
    if(!jobHasAll(box, [[!text, ta, 'Write your reply first.']])) return;
    send.disabled = true; send.textContent = 'Sending…';
    const info = {title: 'Re: Estimate' + num, lines: [], items: [], itemsLabel: '', prices: false,
      sections: [['Reply', text]].concat(last ? [['Your message', last.text]] : []), photos: []};
    const res = await sbFetch('/functions/v1/send-report', {method: 'POST',
      body: JSON.stringify({to: to, subject: 'Re: Estimate' + num + ' — ' + companyName(), html: qoJobEmailHtml(cust, info), customerId: cust.id, kind: 'quote'})});
    if(!(res && res.ok)){
      send.disabled = false; send.textContent = 'Send';
      recordEmailFailure(cust, 'Estimate reply', to, emailFailReason(res));
      showToast('Could not send it — the office could not be reached. Try again in a moment.');
      return;
    }
    const it = workOrders.find(x => x && x.id === w.id);
    if(it){
      it.officeReplies = (it.officeReplies || []).concat([{at: new Date().toISOString(), text: text}]);
      saveWorkOrders();
    }
    close();
    try{ renderCustomerWorkOrders(customerId); }catch(e){ weirProblem('qoReplyInWeir', e); }
    showToast('Reply sent to ' + to);
  });
}

function qoBody(item, customerId){ return qoAddJobButtons(qoBodyInner(item, customerId), item, customerId); }

function qoBodyInner(item, customerId){
  const when = d => d ? fmtDate(String(d).length === 10 ? d + 'T12:00:00' : d) : '';
  const complete = ()=> qoMarkCompleted(item, customerId);
  const tech = id => id === 'office' ? 'the office' : (technicianNameById(id) || '');
  if(item.kind === 'quote'){
    const w = item.w;
    const doc = qoDoc('Estimate' + (w.number ? ' #' + quoteNumberText(w.number) : ''),
      ['Written ' + when(w.createdAt), item.outcome], !item.done);
    const card = doc;
    if((w.lineItems || []).length){
      const table = document.createElement('table');
      table.className = 'report-table';
      w.lineItems.forEach(li=>{
        const qty = parseFloat(li.qty) || 0;
        const price = parseFloat(li.price) || 0;
        const tr = document.createElement('tr');
        const td1 = document.createElement('td');
        td1.textContent = li.description + (qty > 1 ? '  ×' + qty : '');
        if(li.detail){ const dd = document.createElement('div'); dd.style.cssText = 'font-size:12px;color:var(--muted);margin-top:2px;white-space:pre-wrap;'; dd.textContent = li.detail; td1.appendChild(dd); }
        const td2 = document.createElement('td');
        td2.textContent = '$' + (qty * price).toFixed(2);
        // The customer's answer on this line (Nov 1)
        const ans = Array.isArray(w.lineAnswers) ? w.lineAnswers[w.lineItems.indexOf(li)] : null;
        if(ans){
          const pill = document.createElement('span');
          pill.textContent = ans === 'approved' ? 'Approved' : 'Declined';
          pill.style.cssText = 'margin-left:8px;padding:1px 7px;border-radius:6px;font-size:11px;font-weight:700;vertical-align:1px;'
            + (ans === 'approved' ? 'background:#E3F2E8;color:#2E6B47;' : 'background:#FBEAE4;color:var(--rust);');
          td1.appendChild(pill);
        }
        tr.appendChild(td1); tr.appendChild(td2);
        table.appendChild(tr);
      });
      card.appendChild(table);
    }

    const totalRow = document.createElement('div');
    totalRow.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-top:8px;';
    const tl = document.createElement('span');
    tl.style.cssText = 'font-size:12.5px;font-weight:600;color:var(--muted);';
    tl.textContent = 'Total';
    const tv = document.createElement('span');
    tv.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:16px;font-weight:700;color:var(--ink);";
    tv.textContent = '$' + (parseFloat(w.total) || 0).toFixed(2);
    totalRow.appendChild(tl); totalRow.appendChild(tv);
    card.appendChild(totalRow);

    if(w.notes){
      const n = document.createElement('div');
      n.className = 'report-notes';
      n.style.marginTop = '10px';
      n.textContent = w.notes;
      card.appendChild(n);
    }

    // Messages the customer sent from the email (Oct 22), and the office's
    // replies sent through Weir (Oct 25), in time order
    if((w.customerMessages || []).length){
      const cust = (customers || []).find(x => x && String(x.id) === String(w.customerId));
      const head = document.createElement('div');
      head.style.cssText = 'font-size:12px;font-weight:700;color:var(--ink);text-transform:uppercase;letter-spacing:.06em;margin-top:14px;';
      head.textContent = 'Messages';
      card.appendChild(head);
      const thread = w.customerMessages.map(m => ({at: m.at, text: m.text, office: false}))
        .concat((w.officeReplies || []).map(m => ({at: m.at, text: m.text, office: true})))
        .sort((a, b) => String(a.at || '').localeCompare(String(b.at || '')));
      thread.forEach(m=>{
        const b = document.createElement('div');
        b.style.cssText = 'margin-top:8px;border-radius:12px;padding:10px 12px;font-size:13.5px;line-height:1.45;white-space:pre-wrap;max-width:85%;'
          + (m.office ? 'background:var(--teal-pale);border:1px solid #BFDCD8;margin-left:auto;' : 'background:var(--surface-alt, #F6F8F7);border:1px solid var(--line);');
        const who = document.createElement('div');
        who.style.cssText = 'font-size:11.5px;color:var(--muted);margin-bottom:3px;white-space:normal;';
        const t = m.at ? new Date(m.at) : null;
        who.textContent = (m.office ? 'You, through Weir' : (cust ? displayName(cust.name) : 'Customer'))
          + (t && !isNaN(t) ? ' · ' + t.toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'}) : '');
        b.appendChild(who);
        b.appendChild(document.createTextNode(m.text));
        card.appendChild(b);
      });
      const to = cust ? customerEmailTo(cust) : '';
      if(to){
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;gap:8px;margin-top:10px;flex-wrap:wrap;';
        // Reply in Weir: sent from "<company> via Weir", kept on the quote
        const inWeir = document.createElement('button');
        inWeir.type = 'button';
        inWeir.className = 'btn btn-primary';
        inWeir.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;';
        inWeir.textContent = 'Reply in Weir';
        inWeir.addEventListener('click', e=>{ e.stopPropagation(); qoReplyInWeir(w, cust, customerId); });
        row.appendChild(inWeir);
        // Reply by email: the office's own email app, handy on a phone
        const reply = document.createElement('a');
        reply.className = 'btn btn-ghost';
        reply.style.cssText = 'display:inline-flex;width:auto;padding:7px 12px;font-size:12.5px;text-decoration:none;';
        reply.href = 'mailto:' + to + '?subject=' + encodeURIComponent('Re: Estimate' + (w.number ? ' #' + quoteNumberText(w.number) : ''));
        reply.textContent = 'Reply by email';
        reply.addEventListener('click', e => e.stopPropagation());
        row.appendChild(reply);
        card.appendChild(row);
      }
    }

    const actions = document.createElement('div');
    actions.className = 'btn-row';
    actions.style.marginTop = '12px';

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-ghost';
    editBtn.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;';
    editBtn.textContent = 'Edit & resend';
    editBtn.addEventListener('click', ()=> loadWorkOrderIntoForm(w));
    actions.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-ghost';
    delBtn.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;color:var(--rust);border-color:#EFC9BC;';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async ()=>{
      const ok = await confirmDialog('Delete this ' + kindLabel(w.type || 'record').toLowerCase() + '? This cannot be undone.');
      if(!ok) return;
      workOrders = workOrders.filter(x => x.id !== w.id);
      saveWorkOrders();
      lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.workOrderId !== w.id));
      renderCustomerWorkOrders(customerId);
      try{ renderWorkOrderHistory(); }catch(e){ weirProblem('qoBodyInner', e); }
      showToast('Record deleted');
    });
    actions.appendChild(delBtn);

    card.appendChild(actions);
    return doc;
  }
  if(item.kind === 'workorder' && item.j && item.done) return buildWorkOrderDoc(customerId, item.j);
  if(item.kind === 'clean' && item.done) return buildWorkOrderDoc(customerId, Object.assign({}, item.f, {_clean: true}));
  if(item.kind === 'drain' && item.done) return buildWorkOrderDoc(customerId, Object.assign({}, item.f, {_drain: true, _drainLabel: item.tag}));
  if(item.kind === 'drain'){
    const f = item.f;
    const doc = qoDoc(item.tag, ['Scheduled for ' + when(f.date), tech(f.technicianId) ? 'Technician: ' + tech(f.technicianId) : 'No technician yet'], true, complete);
    if((f.lineItems || []).length) qoSection(doc, 'Extra work', qoItems(f.lineItems));
    if(f.notes) qoSection(doc, 'Notes', qoNotes(f.notes));
    return doc;
  }
  if(item.kind === 'workorder'){
    const w = item.w, j = item.j || w;
    const doc = qoDoc('Work order' + (w.number ? ' #' + quoteNumberText(w.number) : ''),
      ['Scheduled for ' + when(j.date), tech(j.technicianId) ? 'Technician: ' + tech(j.technicianId) : 'No technician yet'], true, item.j ? complete : null);
    if((j.lineItems || w.lineItems || []).length) qoSection(doc, 'Line items', qoItems(j.lineItems || w.lineItems));
    if(j.notes || w.notes) qoSection(doc, 'Work order notes', qoNotes(j.notes || w.notes));
    const acts = document.createElement('div');
    acts.className = 'btn-row';
    acts.style.marginTop = '12px';
    const edit = document.createElement('button');
    edit.type = 'button'; edit.className = 'btn btn-ghost';
    edit.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;';
    edit.textContent = 'Edit & resend';
    edit.addEventListener('click', ()=> loadWorkOrderIntoForm(w));
    acts.appendChild(edit);
    doc.appendChild(acts);
    return doc;
  }
  if(item.kind === 'clean'){
    const f = item.f;
    return qoDoc('Filter clean', ['Scheduled for ' + when(f.date), f.groupName ? 'Group: ' + f.groupName : '',
      tech(f.technicianId) ? 'Technician: ' + tech(f.technicianId) : ''], true, complete);
  }
  // A task
  const t = item.t;
  const doc = qoDoc(calIsRefill(t) ? 'Clean & refill' : 'Task', [calIsRefill(t) ? '' : (t.title || ''), t.date ? 'Scheduled for ' + when(t.date) : '',
    t.done && t.doneAt ? qoDoneRow('Completed', when(t.doneAt), t.doneBy ? (tech(t.doneBy) || 'a technician') : '', t.doneDurationMs) : '',
    !t.done && tech(t.technicianId) ? 'Technician: ' + tech(t.technicianId) : ''], !t.done, complete);
  if(t.details) qoSection(doc, 'Details', qoNotes(t.details));
  if(Array.isArray(t.doneExtraWork) && t.doneExtraWork.length) qoSection(doc, 'Extra work done', qoNotes(t.doneExtraWork.join(', ')));
  if(t.doneNotes) qoSection(doc, 'Technician\u2019s notes', qoNotes(t.doneNotes));
  // The photos taken on the phone (Nov 30), full size when pressed, like a work order's
  const taskShots = [t.donePhoto].concat(t.donePhotoMore || []).filter(Boolean);
  if(t.done && taskShots.length){
    const wrap = document.createElement('div');
    wrap.className = 'report-photos';
    const wait = document.createElement('span');
    wait.style.cssText = 'font-size:12.5px;color:var(--muted);';
    wait.textContent = 'Loading the photo\u2026';
    wrap.appendChild(wait);
    qoSection(doc, taskShots.length > 1 ? 'Photos' : 'Photo', wrap);
    Promise.all(taskShots.map(r => resolvePhoto(r))).then(list=>{
      const srcs = list.filter(Boolean);
      if(!srcs.length){ wait.textContent = 'The photos haven\u2019t reached the office yet. They come with the technician\u2019s next sync.'; return; }
      wrap.innerHTML = '';
      const shown = srcs.map((src, i) => [srcs.length > 1 ? 'Photo ' + (i + 1) : 'Photo', src]);
      srcs.forEach((src, i)=>{
        const img = document.createElement('img');
        img.src = src; img.alt = 'Photo ' + (i + 1);
        img.addEventListener('click', ()=> openPhotoWindow(shown, fmtDate(t.doneAt || ((t.date || '') + 'T12:00:00'))));
        wrap.appendChild(img);
      });
    });
  }
  return doc;
}

// The calendar day an item is on, in this computer's time
function qoDay(item){
  const d = String(item.date || '');
  if(!d) return '';
  if(/T12:00:00$/.test(d)) return d.slice(0, 10);
  const t = new Date(d);
  if(isNaN(t)) return d.slice(0, 10);
  return new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// A repeat's upcoming visits (Oct 3), as Current's window shows them: each date
// with Mark completed and its bin, and Select multiple to delete several
function openQoSeriesWindow(item, customerId){
  const isTask = item.of === 'task';
  const groupId = isTask ? item.items[0].seriesId : item.w.id;
  const selKey = 'qoseries:' + groupId;
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:480px;width:100%;max-height:82vh;display:flex;flex-direction:column;">'
    + '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;">'
    + '<div><h3 style="font-size:16px;margin:0 0 2px;" data-title></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></p></div>'
    + '<div data-sel style="flex-shrink:0;"></div></div>'
    + '<div data-dates style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:0 10px;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close style="flex:1;">Close</button></div></div>';
  document.body.appendChild(overlay);
  const close = ()=>{
    const st = listSel(selKey); st.on = false; st.ids.clear();
    if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
    renderCustomerWorkOrders(customerId);
    try{ renderWorkOrderHistory(); }catch(e){}
  };
  overlay.querySelector('[data-close]').addEventListener('click', close);
  const left = ()=> isTask
    ? tasks.filter(t => t && !t.done && t.seriesId === groupId).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')))
    : (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status !== 'done' && j.workOrderId === groupId)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const removeIds = ids=>{
    const set = new Set(ids.map(String));
    if(isTask){ tasks = tasks.filter(t => !set.has(String(t.id))); saveTasks(); }
    else lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !set.has(String(j.id))));
  };
  const draw = ()=>{
    const list = left();
    if(!list.length){ close(); return; }
    const first = list[0];
    overlay.querySelector('[data-title]').textContent = (isTask ? (first.title || 'Task') : (first.title || 'Work order'))
      + (!isTask && item.w && item.w.number ? ' #' + quoteNumberText(item.w.number) : '');
    const tech = technicianNameById(first.technicianId) || '';
    overlay.querySelector('[data-sub]').textContent = [tech, list.length + ' scheduled'].filter(Boolean).join(' \u00b7 ');
    // Select multiple, at the top right of the window
    const selSlot = overlay.querySelector('[data-sel]');
    selSlot.innerHTML = '';
    const bar = selectionBar(selKey, list.map(x => String(x.id)), 'visit', ids => removeIds(ids), draw);
    bar.style.margin = '0'; bar.style.display = 'flex'; bar.style.gap = '8px';
    selSlot.appendChild(bar);
    const st = listSel(selKey);
    const box = overlay.querySelector('[data-dates]');
    box.innerHTML = '';
    list.forEach((x, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 0;font-size:13.5px;'
        + (i === list.length - 1 ? '' : 'border-bottom:1px solid var(--line);') + (st.on ? 'cursor:pointer;' : '');
      const tick = selectionTick(selKey, String(x.id), draw);
      if(tick) row.appendChild(tick);
      const when = document.createElement('span');
      when.style.flex = '1';
      when.textContent = wcShortDate(x.date);
      if(i === 0){
        const nx = document.createElement('span');
        nx.style.cssText = 'font-size:11px;color:var(--muted);margin-left:6px;';
        nx.textContent = '\u00b7 next';
        when.appendChild(nx);
      }
      row.appendChild(when);
      if(st.on){
        row.addEventListener('click', e=>{ if(e.target.closest('input, button')) return; toggleSelected(selKey, String(x.id), draw); });
      } else {
        const done = document.createElement('button');
        done.type = 'button'; done.className = 'btn btn-ghost';
        done.style.cssText = 'width:auto;flex:0 0 auto;padding:5px 10px;font-size:12px;';
        done.textContent = 'Mark completed';
        done.addEventListener('click', ()=>{
          const stamp = new Date().toISOString();
          if(isTask){ const t = tasks.find(y => y.id === x.id); if(t){ Object.assign(t, {done: true, doneAt: stamp, doneBy: 'office'}); saveTasks(); } }
          else { const jobs = lsGet('scheduledWorkOrders') || []; const j = jobs.find(y => y.id === x.id);
            if(j){ Object.assign(j, {status: 'done', doneAt: stamp, doneBy: 'office'}); lsSet('scheduledWorkOrders', jobs); } }
          showToast(wcShortDate(x.date) + ' completed');
          draw();
        });
        const bin = document.createElement('button');
        bin.type = 'button';
        bin.innerHTML = WEIR_BIN_SVG;
        bin.title = 'Take ' + wcShortDate(x.date) + ' off the route';
        bin.setAttribute('aria-label', bin.title);
        bin.addEventListener('click', async ()=>{
          const ok = await confirmDialog('Take ' + wcShortDate(x.date) + ' off the route?', 'Remove');
          if(!ok) return;
          removeIds([x.id]);
          showToast(wcShortDate(x.date) + ' removed');
          draw();
        });
        row.appendChild(done); row.appendChild(bin);
      }
      box.appendChild(row);
    });
  };
  draw();
}

// The bin on a row: gone from here and from WorkCenter, after asking (Oct 3)
// Removes one item with no question asked (Select's Delete asks once for all)
function qoRemove(item, customerId){
  if(item.kind === 'series'){
    const ids = new Set(item.items.map(x => String(x.id)));
    if(item.of === 'task'){ tasks = tasks.filter(t => !ids.has(String(t.id))); saveTasks(); }
    else lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !ids.has(String(j.id))));
    return;
  }
  if(item.done && item.kind === 'workorder' && item.j){ removeWorkOrderVisits([item.j.id]); return; }
  if(item.done && item.kind === 'clean'){ removeFilterCleanVisits([item.f.id]); return; }
  if(item.kind === 'drain'){ removePoolDrainVisits([item.f.id]); return; }
  if(item.kind === 'quote' || (item.kind === 'workorder' && !item.j)){
    workOrders = workOrders.filter(x => x.id !== item.w.id);
    saveWorkOrders();
    lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.workOrderId !== item.w.id));
  } else if(item.kind === 'workorder'){
    lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.id !== item.j.id));
  } else if(item.kind === 'clean'){
    lsSet('scheduledFilterCleans', (lsGet('scheduledFilterCleans') || []).filter(f => f.id !== item.f.id));
  } else {
    const t = tasks.find(x => x.id === item.t.id);
    if(t){
      const left = (t.customerIds || []).filter(id => String(id) !== String(customerId));
      if(left.length) t.customerIds = left; else tasks = tasks.filter(x => x.id !== t.id);
      saveTasks();
    }
  }
}

async function qoDelete(item, customerId){
  if(item.kind === 'series'){
    const ok = await confirmDialog('Delete all ' + item.items.length + ' scheduled visits of this ' + (item.of === 'task' ? (calIsRefill(item.items[0]) ? 'Clean & refill' : 'task') : 'work order')
      + '? They come off the routes and WorkCenter too. Finished ones stay.', 'Delete all');
    if(!ok) return;
    qoRemove(item, customerId);
    renderCustomerWorkOrders(customerId);
    try{ renderWorkOrderHistory(); }catch(e){}
    showToast(item.items.length + ' visits deleted');
    return;
  }
  const what = item.kind === 'quote' ? 'quote' : item.kind === 'workorder' ? 'work order'
    : item.kind === 'clean' ? 'filter clean' : item.kind === 'drain' ? String(item.tag || 'pool drain').toLowerCase() : (item.t && calIsRefill(item.t) ? 'clean & refill' : 'task');
  if(item.done && (item.kind === 'workorder' && item.j || item.kind === 'clean' || item.kind === 'drain')){
    // A finished one goes everywhere, as its report's own Delete does
    return deleteWorkOrderVisit(customerId, item.kind === 'clean' ? Object.assign({}, item.f, {_clean: true})
      : item.kind === 'drain' ? Object.assign({}, item.f, {_drain: true, _drainLabel: item.tag}) : item.j);
  }
  const when = item.date ? ' from ' + fmtDate(item.date) : '';
  const ok = await confirmDialog('Delete this ' + what + when + '? It is removed from WorkCenter too, and this cannot be undone.', 'Delete');
  if(!ok) return;
  if(item.kind === 'quote' || (item.kind === 'workorder' && !item.j)){
    workOrders = workOrders.filter(x => x.id !== item.w.id);
    saveWorkOrders();
    lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.workOrderId !== item.w.id));
  } else if(item.kind === 'workorder'){
    // Just this visit, as Current's bin does
    lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.id !== item.j.id));
  } else if(item.kind === 'clean'){
    lsSet('scheduledFilterCleans', (lsGet('scheduledFilterCleans') || []).filter(f => f.id !== item.f.id));
  } else if(item.kind === 'drain'){
    removePoolDrainVisits([item.f.id]);
  } else {
    // A task for several customers loses just this one; the last one, the task
    const t = tasks.find(x => x.id === item.t.id);
    if(t){
      const left = (t.customerIds || []).filter(id => String(id) !== String(customerId));
      if(left.length) t.customerIds = left; else tasks = tasks.filter(x => x.id !== t.id);
      saveTasks();
    }
  }
  if(qoOpenId === item.key) qoOpenId = null;
  renderCustomerWorkOrders(customerId);
  try{ renderWorkOrderHistory(); }catch(e){}
  try{ if(typeof renderTaskList === 'function') renderTaskList(); }catch(e){}
  showToast(what.charAt(0).toUpperCase() + what.slice(1) + ' deleted');
}

// Download multiple items, as Download multiple reports: add each date, then
// one text file of everything on those dates, oldest first (Oct 3)
function qoItemText(item){
  const lines = [];
  const tech = id => id === 'office' ? 'the office' : (technicianNameById(id) || '');
  const items = arr => {
    let total = 0;
    (arr || []).filter(li => li && String(li.description || '').trim()).forEach(li=>{
      const qty = Number(li.qty) || 1, price = Number(li.price) || 0;
      total += qty * price;
      lines.push('  ' + li.description + '  ' + qty + ' x ' + qoMoney(price) + ' = ' + qoMoney(qty * price));
    });
    if(total) lines.push('  Total: ' + qoMoney(total));
  };
  lines.push(item.tag.toUpperCase() + ' \u2014 ' + (item.done ? 'COMPLETED' : 'CURRENT'));
  if(item.kind === 'series'){
    lines.push((item.items[0].title || '') + ' \u2014 ' + item.items.length + ' scheduled');
    item.items.forEach(x => lines.push('  ' + fmtDate((x.date || '') + 'T12:00:00')));
    return lines.join('\n');
  }
  if(item.kind === 'quote'){
    const w = item.w;
    if(w.createdAt) lines.push('Written ' + fmtDate(w.createdAt));
    lines.push('Status: ' + item.outcome);
    if((w.lineItems || []).length){ lines.push('Line items:'); items(w.lineItems); }
    if(w.notes) lines.push('Notes: ' + w.notes);
  } else if(item.kind === 'workorder'){
    const w = item.w, j = item.j || w;
    if(j.date) lines.push('Scheduled for ' + fmtDate(j.date + 'T12:00:00'));
    if(tech(j.technicianId)) lines.push('Technician: ' + tech(j.technicianId));
    if((j.lineItems || w.lineItems || []).length){ lines.push('Line items:'); items(j.lineItems || w.lineItems); }
    if(j.notes || w.notes) lines.push('Work order notes: ' + (j.notes || w.notes));
    if(item.j && item.j.doneAt) lines.push('Submitted ' + fmtDate(item.j.doneAt) + (item.j.doneBy ? ' by ' + (tech(item.j.doneBy) || 'a technician') : ''));
    if(item.j && Array.isArray(item.j.doneExtraWork) && item.j.doneExtraWork.length) lines.push('Extra work done: ' + item.j.doneExtraWork.join(', '));
    if(item.j && item.j.doneNotes) lines.push('Technician\u2019s notes: ' + item.j.doneNotes);
  } else if(item.kind === 'drain'){
    const f = item.f;
    if(f.date) lines.push('Scheduled for ' + fmtDate(f.date + 'T12:00:00'));
    if(tech(f.technicianId)) lines.push('Technician: ' + tech(f.technicianId));
    if((f.lineItems || []).length){ lines.push('Extra work:'); items(f.lineItems); }
    if(f.doneAt) lines.push('Completed ' + fmtDate(f.doneAt) + (f.doneBy ? ' by ' + (tech(f.doneBy) || 'a technician') : ''));
    if(f.doneNotes) lines.push('Technician\u2019s notes: ' + f.doneNotes);
  } else if(item.kind === 'clean'){
    const f = item.f;
    if(f.date) lines.push('Scheduled for ' + fmtDate(f.date + 'T12:00:00'));
    if(f.groupName) lines.push('Group: ' + f.groupName);
    if(f.doneAt) lines.push('Completed ' + fmtDate(f.doneAt) + (f.doneBy ? ' by ' + (tech(f.doneBy) || 'a technician') : ''));
    if((f.doneReplacements || []).length) lines.push('Needs replacing: ' + f.doneReplacements.join(', '));
    if(f.doneNotes) lines.push('Technician\u2019s notes: ' + f.doneNotes);
  } else {
    const t = item.t;
    if(t.title) lines.push('Task: ' + t.title);
    if(t.date) lines.push('Scheduled for ' + fmtDate(t.date + 'T12:00:00'));
    if(t.details) lines.push('Details: ' + t.details);
    if(t.done && t.doneAt) lines.push('Completed ' + fmtDate(t.doneAt) + (t.doneBy ? ' by ' + (tech(t.doneBy) || 'a technician') : ''));
    if(Array.isArray(t.doneExtraWork) && t.doneExtraWork.length) lines.push('Extra work done: ' + t.doneExtraWork.join(', '));
    if(t.doneNotes) lines.push('Technician\u2019s notes: ' + t.doneNotes);
  }
  return lines.join('\n');
}

function openMultiQoPicker(){
  const customer = customers.find(c => c.id === qoCustomerId);
  if(!customer){ showToast('Open a customer first'); return; }
  const all = qoEntriesFor(customer.id);
  if(!all.length){ showToast('Nothing for this customer yet'); return; }
  const days = new Set(all.map(qoDay).filter(Boolean));
  let picked = [];
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:440px;max-height:86vh;display:flex;flex-direction:column;">
      <h3 style="font-size:15px;margin:0 0 4px;">Download multiple items</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">Add each date you want by picking it. Everything on those dates is compiled oldest to newest into one document.</p>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:10px;">
        <input type="date" data-pick autocomplete="off" style="flex:1;" title="Pick a date to add">
        <button type="button" class="btn btn-ghost" data-reset style="width:auto;padding:9px 12px;">Reset</button>
      </div>
      <div data-list style="flex:1;overflow-y:auto;margin-bottom:14px;"></div>
      <div class="btn-row">
        <button class="btn btn-primary" data-go style="flex:1;">Download</button>
        <button class="btn btn-ghost" data-cancel style="width:auto;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const listEl = overlay.querySelector('[data-list]');
  const pickEl = overlay.querySelector('[data-pick]');
  const draw = ()=>{
    listEl.innerHTML = '';
    if(!picked.length){
      listEl.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:10px 2px;">No dates added yet \u2014 pick a date above.</div>';
      return;
    }
    picked.slice().sort().forEach(day=>{
      const n = all.filter(x => qoDay(x) === day).length;
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 4px;border-bottom:1px solid var(--line);font-size:13.5px;';
      const label = document.createElement('span');
      label.textContent = fmtDate(day + 'T12:00:00') + ' \u00b7 ' + n + (n === 1 ? ' item' : ' items');
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.innerHTML = WEIR_BIN_SVG;
      rm.setAttribute('aria-label', 'Remove this date');
      rm.style.cssText = 'border:none;background:none;color:var(--rust);font-size:16px;line-height:1;cursor:pointer;padding:0 4px;flex-shrink:0;';
      rm.addEventListener('click', ()=>{ picked = picked.filter(d => d !== day); draw(); });
      row.appendChild(label); row.appendChild(rm);
      listEl.appendChild(row);
    });
  };
  pickEl.addEventListener('change', ()=>{
    const want = pickEl.value;
    if(!want) return;
    if(!days.has(want)) showToast('Nothing on that date');
    else if(picked.includes(want)) showToast('That date is already added');
    else { picked.push(want); draw(); }
    pickEl.value = '';
  });
  overlay.querySelector('[data-reset]').addEventListener('click', async ()=>{
    const sure = await confirmDialog('Are you sure you want to reset? This removes every date you have added.');
    if(!sure) return;
    picked = []; draw();
  });
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.querySelector('[data-go]').addEventListener('click', ()=>{
    if(!picked.length){ showToast('Add at least one date'); return; }
    const order = picked.slice().sort();
    const chosen = all.filter(x => order.includes(qoDay(x))).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const addr = [customer.address, customer.city, customer.state, customer.zip].filter(Boolean).join(', ');
    let doc = '========================================\n';
    doc += 'JOBS\n' + customer.name + '\n';
    if(addr) doc += addr + '\n';
    doc += chosen.length + (chosen.length === 1 ? ' item' : ' items') + '\n';
    doc += 'Generated ' + new Date().toLocaleString() + '\n';
    doc += '========================================\n';
    chosen.forEach((it, i)=>{
      doc += '\n\n----------------------------------------\n';
      doc += 'ITEM ' + (i + 1) + ' OF ' + chosen.length + ' \u2014 ' + (it.date ? fmtDate(it.date) : 'No date') + '\n';
      doc += '----------------------------------------\n';
      doc += qoItemText(it) + '\n';
    });
    const blob = new Blob([doc], {type: 'text/plain'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const safe = customer.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    a.download = 'weir-quotes-orders-' + safe + '-' + order[0] + '-to-' + order[order.length - 1] + '.txt';
    a.click();
    URL.revokeObjectURL(a.href);
    close();
    showToast(chosen.length + (chosen.length === 1 ? ' item' : ' items') + ' downloaded');
  });
  draw();
}

// Clear date shows only while a date is in the box, as on Service reports (Oct 13)
function syncQoDateClear(){
  const b = document.getElementById('qoDateClear'), i = document.getElementById('qoDateFilter');
  if(b && i) b.style.display = i.value ? '' : 'none';
}

// What the Jobs list last drew, so a sync that changes nothing on it doesn't
// draw it again: each redraw reloaded an open job's photos, and a steady run
// of syncs made an open row flicker (Oct 21)
// The open job or report stands out (Nov 1): the other rows fade (back to
// full colour on hover) and the open row and what opens under it get a teal
// outline, as one piece
function markOpenRow(container, rowSel, isOpenRow){
  if(!container) return;
  const rows = Array.from(container.querySelectorAll(':scope > ' + rowSel));
  const open = rows.find(isOpenRow) || null;
  rows.forEach(r=>{ r.classList.toggle('row-dim', !!open && r !== open); r.classList.toggle('row-open', r === open); });
  if(!open) return;
  const pieces = [];
  let n = open.nextElementSibling;
  while(n && !n.matches(rowSel) && !n.querySelector('[data-list-page], [data-history-page]')){ pieces.push(n); n = n.nextElementSibling; }
  if(!pieces.length) return;
  const wrap = document.createElement('div');
  wrap.className = 'row-open-body';
  open.after(wrap);
  pieces.forEach(x => wrap.appendChild(x));
}

function splitDrainChecks(list){
  const all = (Array.isArray(list) ? list : []).map(e => (e && (e.description || e)) || '').filter(Boolean);
  return [all.filter(t => DRAIN_CHECKS.indexOf(t) !== -1), all.filter(t => DRAIN_CHECKS.indexOf(t) === -1)];
}

function renderCustomerWorkOrders(customerId, fromSync){
  const container = document.getElementById('custWorkOrderList');
  const countEl = document.getElementById('custWorkOrderCount');
  if(!container) return;
  // Another customer starts back on All records
  if(qoCustomerId !== customerId){ const k = document.getElementById('qoKindFilter'); if(k) k.value = ''; }
  qoCustomerId = customerId;
  const all = qoEntriesFor(customerId);
  const qoSlot = document.getElementById('qoSelectSlot');
  if(countEl) countEl.textContent = all.length ? all.length + (all.length === 1 ? ' record' : ' records') : '';
  const box = document.getElementById('qoDateFilter');
  if(box && box.value !== qoDateFilter) box.value = qoDateFilter;
  try{ syncQoDateClear(); }catch(e){ weirProblem('renderCustomerWorkOrders', e); }
  const kindSel = document.getElementById('qoKindFilter');
  const kind = kindSel ? kindSel.value : '';
  let list = all.filter(x => (!qoDateFilter || qoDay(x) === qoDateFilter) && (!kind || x.kind === kind));
  if(!list.length){
    const kindName = {quote: 'estimates', workorder: 'work orders', clean: 'filter cleans', drain: 'pool drains', task: 'tasks'}[kind];
    if(qoSlot) qoSlot.innerHTML = '';
    container.innerHTML = emptyState(qoDateFilter ? 'Nothing on that date.'
      : kindName ? 'No ' + kindName + ' for this customer yet.'
      : 'No estimates, work orders, filter cleans, pool drains or tasks for this customer yet.');
    return;
  }
  if(qoOpenId && !list.some(x => x.key === qoOpenId)) qoOpenId = null;
  // Pages of 10 (Nov 1): the page with the open one on it, if one is open
  const pk = customerId + '|' + qoDateFilter + '|' + kind;
  if(pk !== qoPageKey){ qoPageKey = pk; qoPage = 1; }
  const qoPages = Math.max(1, Math.ceil(list.length / QO_PER_PAGE));
  if(qoOpenId){ const at = list.findIndex(x => x.key === qoOpenId); if(at !== -1) qoPage = Math.floor(at / QO_PER_PAGE) + 1; }
  qoPage = Math.min(qoPages, Math.max(1, qoPage));
  const fullList = list;
  list = list.slice((qoPage - 1) * QO_PER_PAGE, qoPage * QO_PER_PAGE);
  // Select, on the hint's line, as on Service Reports (Oct 3)
  const qoKey = 'qo:' + customerId;
  let drawn = '';
  try{
    const sel = listSel(qoKey);
    drawn = JSON.stringify([customerId, qoOpenId, qoDateFilter, kind, qoPage, fullList.length, sel && sel.on, sel && sel.ids ? Array.from(sel.ids) : null,
      list.map(x => [x.key, x.done, x.title, x.date, x.status, x.w || null, x.j || null, x.f || null, x.t || null, (x.items || []).length])]);
  }catch(e){ drawn = ''; }
  // Nothing changed: the list and its Select multiple stay as they are. (The
  // Select multiple slot used to be emptied before this check, so a sync that
  // changed nothing left the list with no Select multiple; Nov 1)
  if(fromSync && drawn && drawn === qoLastDrawn && container.childElementCount && (!qoSlot || qoSlot.childElementCount)) return;
  qoLastDrawn = drawn;
  if(qoSlot) qoSlot.innerHTML = '';
  container.innerHTML = '';
  const redrawQo = () => renderCustomerWorkOrders(customerId);
  const byKey = {};
  list.forEach(x => { byKey[x.key] = x; });
  const qoSel = selectionBar(qoKey, list.map(x => x.key), 'item', keys=>{
    keys.forEach(k => { if(byKey[k]) qoRemove(byKey[k], customerId); });
    qoOpenId = null;
    try{ renderWorkOrderHistory(); }catch(e){}
    try{ if(typeof renderTaskList === 'function') renderTaskList(); }catch(e){}
  }, redrawQo);
  qoSel.style.margin = '0';
  if(qoSlot) qoSlot.appendChild(qoSel);
  list.forEach(item=>{
    const isOpen = qoOpenId === item.key;
    const qoTick = selectionTick(qoKey, item.key, redrawQo);
    const bar = document.createElement('div');
    bar.dataset.qoId = item.key;
    bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;'
      + 'padding:11px 12px;border:1px solid var(--line);border-radius:10px;margin-top:8px;'
      + 'cursor:pointer;user-select:none;background:' + (isOpen ? 'var(--teal-pale)' : 'var(--card)') + ';';
    // Three columns, each the same width on every row, so the dates, the tags
    // and what each one is line up down the list (Oct 3)
    const when = document.createElement('div');
    when.style.cssText = 'display:flex;align-items:center;min-width:0;flex:1 1 auto;font-size:13.5px;font-weight:600;color:var(--ink);';
    const dateCell = document.createElement('span');
    dateCell.style.cssText = 'flex:0 0 112px;white-space:nowrap;';
    dateCell.textContent = item.date ? fmtDate(item.date) : 'No date';
    when.appendChild(dateCell);
    const tagCell = document.createElement('span');
    tagCell.style.cssText = 'flex:0 0 168px;';
    // Each kind its own colour (Tyrus, Oct 3): quote plum, work order slate,
    // filter clean gold, task sage
    const TAG_COLOURS = {quote: ['#F1E8F3', '#6B3E78'], workorder: ['#E9EEF0', '#3E5560'],
      clean: ['#FBF1DD', '#8A5E0B'], task: ['#C9EBC3', '#24601F'],
      // Pool drains in the app's sky blue (Oct 15)
      drain: ['#C3DEF3', '#174C78'],
      // Clean & refill is its own kind, never a task (Nov 17), in the app's colours
      refill: ['#8EC5F5', '#0D3A66']};
    if(CB_ON){ TAG_COLOURS.refill = CB_JOB.CR; TAG_COLOURS.workorder = CB_JOB.WO; TAG_COLOURS.clean = CB_JOB.FC; TAG_COLOURS.task = CB_JOB.TK; TAG_COLOURS.drain = CB_JOB.PD; }
    const tc = TAG_COLOURS[item.shown || (item.kind === 'series' ? item.of : item.kind)] || ['var(--teal-pale)', 'var(--ink)'];
    const tag = document.createElement('span');
    tag.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;white-space:nowrap;"
      + 'letter-spacing:0.07em;text-transform:uppercase;padding:3px 7px;border-radius:6px;'
      + 'color:' + tc[1] + ';background:' + tc[0] + ';';
    // Just what it is (Oct 25): the number goes with the contents beside it
    tag.textContent = item.badge || item.tag;
    tag.className = 'qo-kind-tag';
    tagCell.appendChild(tag);
    when.appendChild(tagCell);
    const what = document.createElement('span');
    what.style.cssText = 'flex:1 1 auto;min-width:0;font-weight:500;color:var(--muted);font-size:12.5px;'
      + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;padding-right:10px;';
    if(item.titleHtml) what.innerHTML = item.titleHtml; else what.textContent = item.title || '';
    what.title = (item.num ? item.num + ' ' : '') + (item.title || '');
    // The quote or work order's number first, dark and bold (Oct 25)
    if(item.num){
      const n = document.createElement('b');
      n.textContent = item.num;
      n.style.cssText = "color:var(--ink);font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:700;margin-right:6px;";
      what.insertBefore(n, what.firstChild);
    }
    when.appendChild(what);
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:10px;flex-shrink:0;';
    // Current or Completed, marked on every row
    const mark = document.createElement('span');
    // The website's status badge (as SCHEDULED, APPROVED), one width so they line up
    // A quote: Pending until the customer answers, then Approved or Declined
    // (Expired if they never did), in WorkCenter History's colours
    const quoteLook = {pending: ['PENDING', 'var(--gold)'], approved: ['APPROVED', '#2E8B57'],
      declined: ['DECLINED', '#B8492E'], expired: ['EXPIRED', '#8A9795']};
    // A repeat's upcoming visits say RECURRING (Oct 3)
    const look = item.kind === 'quote' ? quoteLook[item.status]
      : item.kind === 'series' ? ['RECURRING', 'var(--teal-deep)']
      : (item.done ? ['COMPLETED', 'var(--green)'] : ['CURRENT', 'var(--teal-deep)']);
    mark.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:92px;padding:4px 0;border-radius:7px;'
      + 'font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#fff;flex-shrink:0;'
      + 'background:' + look[1] + ';';
    mark.textContent = look[0];
    right.appendChild(mark);
    // One width for "how long ago", so the badges stand in one column (Oct 3)
    const ago = document.createElement('div');
    ago.style.cssText = 'font-size:12px;color:var(--muted);width:104px;text-align:right;white-space:nowrap;flex-shrink:0;';
    ago.textContent = (item.date ? howLongAgo(item.date) : '') + (isOpen ? '  \u25b4' : '  \u25be');
    right.appendChild(ago);
    // The bin at the far right, as on Service Reports' rows
    const del = document.createElement('button');
    del.className = 'btn btn-ghost';
    del.type = 'button';
    del.textContent = 'Delete';
    del.title = 'Delete this ' + item.tag.replace(/ #.*/, '').toLowerCase();
    del.style.cssText = 'width:auto;padding:4px 10px;font-size:11.5px;color:var(--rust);border-color:#EFC0B4;';
    del.addEventListener('click', e=>{ e.stopPropagation(); qoDelete(item, customerId); });
    right.appendChild(del);
    if(qoTick){
      const lead = document.createElement('div');
      lead.style.cssText = 'display:flex;align-items:center;min-width:0;flex:1 1 auto;';
      lead.appendChild(qoTick); lead.appendChild(when);
      bar.appendChild(lead);
    } else bar.appendChild(when);
    bar.appendChild(right);
    bar.addEventListener('click', ()=>{
      if(listSel(qoKey).on){ toggleSelected(qoKey, item.key, redrawQo); return; }
      if(item.kind === 'series'){ openQoSeriesWindow(item, customerId); return; }
      qoOpenId = isOpen ? null : item.key;
      renderCustomerWorkOrders(customerId);
    });
    container.appendChild(bar);
    if(isOpen) container.appendChild(qoBody(item, customerId));
  });
  markOpenRow(container, '[data-qo-id]', r => r.dataset.qoId === qoOpenId);
  // Page numbers under the list, as on Service reports (Nov 1)
  if(qoPages > 1){
    container.appendChild(buildListPager(qoPage, qoPages, fullList.length, pg=>{
      qoPage = pg; qoOpenId = null; renderCustomerWorkOrders(customerId);
      const top = document.getElementById('custWorkOrderList');
      if(top){ const r = top.getBoundingClientRect(); if(r.top < 0) window.scrollBy(0, r.top - 120); }
    }, 'margin-top:16px;padding-top:14px;border-top:1px solid var(--line);'));
  }
  // Every badge as wide as the widest (Oct 25), centred, so they line up
  const tags = Array.from(container.querySelectorAll('.qo-kind-tag'));
  tags.forEach(t => { t.style.display = 'inline-block'; t.style.textAlign = 'center'; t.style.width = ''; });
  // At least as wide as "Work order", whatever kinds this customer has
  let widest = 0;
  if(tags.length){
    const probe = tags[0].cloneNode(false);
    probe.textContent = 'Work order';
    probe.style.position = 'absolute'; probe.style.visibility = 'hidden';
    tags[0].parentNode.appendChild(probe);
    widest = probe.getBoundingClientRect().width;
    probe.remove();
  }
  widest = tags.reduce((m, t) => Math.max(m, t.getBoundingClientRect().width), widest);
  if(widest) tags.forEach(t => { t.style.width = Math.ceil(widest) + 'px'; });
}
