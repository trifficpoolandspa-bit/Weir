// web-03-functions-calendar-export-nov-2.js
// Part 3 of 9 of the website's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function loadExcelJs(){
  if(window.ExcelJS) return Promise.resolve(window.ExcelJS);
  return new Promise((res, rej)=>{
    const sc = document.createElement('script');
    sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js';
    sc.onload = ()=> window.ExcelJS ? res(window.ExcelJS) : rej(new Error('no ExcelJS'));
    sc.onerror = ()=> rej(new Error('not loaded'));
    document.head.appendChild(sc);
  });
}

// One day's jobs as lines: [tag, customer, technician, details]
function calExportLines(on){
  const out = [];
  const nm = c => c ? displayName(c.name) : '';
  const techName = id => { const n = technicianNameById(id); return n ? String(n).split(/\s+/)[0] : ''; };
  const cust = id => customers.find(c => c && c.id === id);
  (on.fc || []).forEach(g => fgLiveIds(g).forEach(cid=>{
    const c = cust(cid); if(!c) return;
    out.push(['FC', nm(c), techName(fgCustTech(g, cid) || c.technicianId), g.solo ? '' : (g.name || '')]);
  }));
  (on.pd || []).forEach(e=>{
    const c = cust(e.customerId); if(!c) return;
    out.push(['PD', nm(c), techName(e.technicianId || c.technicianId), '']);
  });
  (on.wo || []).forEach(j=>{
    const c = cust(j.customerId); if(!c) return;
    const li = j.lineItems || [];
    const fc = li.some(x => (typeof isFilterCleanItem === 'function' && isFilterCleanItem(x)) || /filter\s*clean/i.test(String((x && x.description) || '')));
    const num = j.workOrderNumber ? '#' + quoteNumberText(j.workOrderNumber) : '';
    out.push([fc ? 'FC' : 'WO', nm(c), techName(j.technicianId), [num, j.title || ''].filter(Boolean).join(' ')]);
  });
  (on.tk || []).forEach(t=>{
    const cr = calIsRefill(t);
    const cs = (t.customerIds || (t.customerId ? [t.customerId] : [])).map(cust).filter(Boolean);
    if(!cs.length) out.push([cr ? 'CR' : 'TK', t.title || 'Task', techName(t.technicianId), '']);
    cs.forEach(c => out.push([cr ? 'CR' : 'TK', nm(c), techName(t.technicianId), cr ? '' : (t.title || '')]));
  });
  const order = CAL_EXPORT_TYPES.map(x => x[0]);
  return out.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]) || a[1].localeCompare(b[1], undefined, {sensitivity: 'base'}));
}

async function calBuildExport(fromMonth, toMonth, byDay, techLabel){
  const ExcelJS = await loadExcelJs();
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Weir';
  const F = 'Arial';
  const thin = {style: 'thin', color: {argb: 'FFC9D6D3'}};
  const hair = {style: 'hair', color: {argb: 'FFDCE5E3'}};
  const fill = hex => ({type: 'pattern', pattern: 'solid', fgColor: {argb: 'FF' + hex}});
  const now = new Date();
  const stamp = now.toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'America/Phoenix'})
    + ', ' + now.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: 'America/Phoenix'}) + ' Arizona time';
  const pad = n => String(n).padStart(2, '0');
  let [y, m] = fromMonth.split('-').map(Number);
  const [ty, tm] = toMonth.split('-').map(Number);
  let total = 0;
  while(y < ty || (y === ty && m <= tm)){
    const title = new Date(y, m - 1, 1).toLocaleDateString('en-US', {month: 'long', year: 'numeric'});
    const ws = wb.addWorksheet(title, {views: [{showGridLines: false}],
      pageSetup: {orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, horizontalCentered: true}});
    ws.columns = Array.from({length: 7}, () => ({width: 37}));
    ws.mergeCells('A1:G1');
    ws.getCell('A1').value = title;
    ws.getCell('A1').font = {name: F, bold: true, size: 20, color: {argb: 'FF0B2422'}};
    ws.getRow(1).height = 34;
    ws.mergeCells('A2:G2');
    ws.getCell('A2').value = 'Weir calendar' + (techLabel ? ' · ' + techLabel : '') + ' · exported ' + stamp;
    ws.getCell('A2').font = {name: F, italic: true, size: 9, color: {argb: 'FF5B7370'}};
    ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].forEach((w, i)=>{
      const c = ws.getCell(3, i + 1);
      c.value = w; c.font = {name: F, bold: true, color: {argb: 'FFFFFFFF'}}; c.fill = fill('134E4A');
      c.alignment = {horizontal: 'center', vertical: 'middle'}; c.border = {top: thin, left: thin, right: thin, bottom: thin};
    });
    ws.getRow(3).height = 22;
    // The weeks, Sunday first
    const first = new Date(y, m - 1, 1);
    let d = new Date(first); d.setDate(d.getDate() - d.getDay());
    let r = 4;
    const lastDay = new Date(y, m, 0);
    while(d <= lastDay){
      const week = Array.from({length: 7}, (_, i) => { const x = new Date(d); x.setDate(d.getDate() + i); return x; });
      const lists = week.map(x => x.getMonth() === m - 1 ? calExportLines(byDay[x.getFullYear() + '-' + pad(x.getMonth() + 1) + '-' + pad(x.getDate())] || {}) : []);
      const n = Math.max(2, ...lists.map(l => l.length));
      week.forEach((x, i)=>{
        const inMonth = x.getMonth() === m - 1;
        const h = ws.getCell(r, i + 1);
        if(inMonth) h.value = x.getDate();
        h.font = {name: F, bold: true, size: 12, color: {argb: inMonth ? 'FF0B2422' : 'FFB7C4C1'}};
        h.alignment = {horizontal: 'left', vertical: 'middle', indent: 1};
        h.fill = fill(inMonth ? 'EEF4F3' : 'F7F9F9');
        h.border = {top: thin, left: thin, right: thin};
        for(let k = 0; k < n; k++){
          const c = ws.getCell(r + 1 + k, i + 1);
          c.border = {left: thin, right: thin, bottom: k === n - 1 ? thin : hair};
          c.alignment = {vertical: 'middle', indent: 1};
          if(!inMonth){ c.fill = fill('F7F9F9'); continue; }
          const line = lists[i][k];
          if(!line) continue;
          const t = CAL_EXPORT_TYPES.find(z => z[0] === line[0]);
          const tail = (line[3] ? ' · ' + line[3] : '') + (line[2] ? ' (' + line[2] + ')' : '');
          c.value = {richText: [
            {text: '• ', font: {name: F, size: 10, color: {argb: 'FF9AA8A6'}}},
            {text: line[0] + '  ', font: {name: F, bold: true, size: 9, color: {argb: 'FF' + t[2]}}},
            {text: line[1], font: {name: F, size: 10, color: {argb: 'FF0B2422'}}},
            {text: tail, font: {name: F, size: 8, color: {argb: 'FF6B7B79'}}}
          ]};
          total++;
        }
      });
      ws.getRow(r).height = 20;
      for(let k = 0; k < n; k++) ws.getRow(r + 1 + k).height = 17;
      r += 1 + n;
      d.setDate(d.getDate() + 7);
    }
    r += 1;
    ws.getCell(r, 1).value = 'Key';
    ws.getCell(r, 1).font = {name: F, bold: true, size: 10};
    CAL_EXPORT_TYPES.forEach((t, i)=>{
      const c = ws.getCell(r + 1, i + 1);
      c.value = t[0] + '  ' + t[1]; c.font = {name: F, bold: true, size: 10, color: {argb: 'FF' + t[2]}}; c.fill = fill(t[3]);
      c.alignment = {indent: 1};
    });
    ws.getCell(r + 2, 1).value = 'One job a line. Technician in brackets.';
    ws.getCell(r + 2, 1).font = {name: F, italic: true, size: 9, color: {argb: 'FF5B7370'}};
    m++; if(m > 12){ m = 1; y++; }
  }
  return {buffer: await wb.xlsx.writeBuffer(), jobs: total};
}

function calExportWindow(shownMonth, viewTech, onDaysFn){
  // Months that have jobs, and the months either side of the one on screen
  const byDay = onDaysFn();
  const days = Object.keys(byDay).filter(k => calExportLines(byDay[k]).length).sort();
  const months = new Set([shownMonth]);
  days.forEach(k => months.add(k.slice(0, 7)));
  const list = Array.from(months).sort();
  const nice = mm => { const [y, m] = mm.split('-').map(Number); return new Date(y, m - 1, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'}); };
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:400px;width:100%;text-align:left;';
  box.innerHTML = '<h3 style="font-size:16px;margin:0 0 4px;">Export the calendar</h3>'
    + '<p data-sub style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">A spreadsheet with a tab for each month, laid out like the calendar: every day’s jobs, one to a line, with the customer and technician. Keep it somewhere safe.</p>'
    + '<div style="display:flex;gap:10px;"><div class="field" style="flex:1;"><label>From</label><select data-from></select></div><div class="field" style="flex:1;"><label>To</label><select data-to></select></div></div>'
    + '<div class="btn-row" style="margin-top:6px;"><button type="button" class="btn btn-primary" data-go style="flex:1;">Download spreadsheet</button><button type="button" class="btn btn-ghost" data-cancel style="width:auto;">Cancel</button></div>';
  const from = box.querySelector('[data-from]'), to = box.querySelector('[data-to]');
  list.forEach(mm=>{ [from, to].forEach(sel => { const o = document.createElement('option'); o.value = mm; o.textContent = nice(mm); sel.appendChild(o); }); });
  from.value = list.indexOf(shownMonth) !== -1 ? shownMonth : list[0];
  to.value = list[list.length - 1];
  if(viewTech){ const sub = box.querySelector('[data-sub]'); sub.textContent += ' Just ' + (technicianNameById(viewTech) || 'this technician') + '’s jobs, as the calendar is showing.'; }
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  box.querySelector('[data-cancel]').addEventListener('click', close);
  const go = box.querySelector('[data-go]');
  go.addEventListener('click', async ()=>{
    let a = from.value, b = to.value;
    if(b < a){ const x = a; a = b; b = x; }
    go.disabled = true; go.textContent = 'Making the spreadsheet…';
    try{
      const out = await calBuildExport(a, b, byDay, viewTech ? (technicianNameById(viewTech) || '') : 'All technicians');
      const blob = new Blob([out.buffer], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'Weir calendar ' + nice(a) + (a === b ? '' : ' to ' + nice(b)) + '.xlsx';
      document.body.appendChild(link); link.click(); link.remove();
      setTimeout(()=> URL.revokeObjectURL(link.href), 4000);
      close();
      showToast('Calendar saved — ' + out.jobs + (out.jobs === 1 ? ' job' : ' jobs'));
    }catch(err){
      go.disabled = false; go.textContent = 'Download spreadsheet';
      showToast('Couldn’t make the spreadsheet — check the internet connection and try again');
    }
  });
}

function openWorkCalendar(startDay, stayHere){
  try{ calFollowRoute(); pdEnsureRefills(); }catch(e){}   // jobs moved in the app, and any drain still missing its clean & refill (Nov 2)
  // Opened at a day from elsewhere in WorkCenter: over to the Calendar first,
  // unless asked to stay (Nov 1: the drain list's Scheduled tag opens just the
  // day's window over the page it's on)
  if(startDay && !stayHere && workCenterMode !== 'calendar') applyWorkCenterMode('calendar');
  const host = document.getElementById('wcCalendarCard');
  if(!host) return;
  const keepMonth = host._month;
  let month = (startDay || keepMonth || pdToday()).slice(0, 7);       // YYYY-MM
  let sel = startDay || '';
  let selecting = false;
  const picked = new Set();
  let viewTech = '';
  let monthPick = false, pickYear = 0;
  if(host._dayWin){ host._dayWin.remove(); host._dayWin = null; }
  if(host._calKey) document.removeEventListener('keydown', host._calKey, true);
  host.innerHTML = '';
  const overlay = document.createElement('div');
  host.appendChild(overlay);
  const box = document.createElement('div');
  overlay.appendChild(box);
  // Left and right arrow keys step between months, unless typing in a box or
  // another window is open on top
  const onCalKey = e=>{
    if(!overlay.isConnected){ document.removeEventListener('keydown', onCalKey, true); return; }
    if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    if(e.metaKey || e.ctrlKey || e.altKey) return;
    const el = document.activeElement;
    if(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
    if(document.querySelector('.confirm-overlay') || !host.offsetParent) return;
    e.preventDefault(); e.stopPropagation();
    const [y, m] = month.split('-').map(Number);
    const d = new Date(y, m - 1 + (e.key === 'ArrowRight' ? 1 : -1), 1);
    month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    draw();
  };
  document.addEventListener('keydown', onCalKey, true);
  host._calKey = onCalKey;
  const custOf = id => customers.find(c => c.id === id);
  const techName = id => technicianNameById(id) || 'No technician';
  const smallBtn = (text, cls, extra) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + (cls || 'btn-ghost'); b.style.cssText = 'width:auto;flex:0 0 auto;padding:6px 12px;font-size:12.5px;' + (extra || ''); b.textContent = text; return b; };
  const sortedTechs = ()=> technicians.slice().sort((a, b2) => String(a.name || '').localeCompare(String(b2.name || ''), undefined, {sensitivity: 'base'}));
  // Where each customer in a filter clean group is up to; one held off the
  // app on their own shows as not sent
  const fcState = (g, cid, done) => done[cid] === 'done' ? 'done' : (g.finalized && !(g.custHold && g.custHold[cid]) ? 'app' : '');
  const pdState = e => { const r = pdCalRecord(e); return r ? (r.status === 'done' ? 'done' : 'app') : ''; };
  const woJobs = ()=> lsGet('scheduledWorkOrders') || [];
  const taskCusts = t => (t.customerIds || (t.customerId ? [t.customerId] : [])).map(custOf).filter(Boolean);
  // Everything on each day, for the technician chosen
  function onDays(){
    const by = {};
    const day = d => (by[d] = by[d] || {fc: [], pd: [], wo: [], tk: []});
    filterGroups.forEach(g=>{
      if(!g || !g.date) return;
      if(viewTech && (g.solo ? !fgLiveIds(g).some(cid => String(fgCustTech(g, cid)) === String(viewTech)) : String(g.technicianId || '') !== String(viewTech))) return;
      if(!fgLiveIds(g).length) return;
      day(g.date).fc.push(g);
    });
    pdCal().forEach(e=>{
      const c = custOf(e.customerId);
      if(!c || !e.date) return;
      if(viewTech && String(e.technicianId || c.technicianId || '') !== String(viewTech)) return;
      day(e.date).pd.push(e);
    });
    woJobs().forEach(j=>{
      if(!j || j.reopened || !j.date || !custOf(j.customerId)) return;   // its fresh copy is the one shown (Oct 19)
      if(viewTech && String(j.technicianId || '') !== String(viewTech)) return;
      day(j.date).wo.push(j);
    });
    (tasks || []).forEach(t=>{
      if(!t || t.reopened || !t.date || jobCustomerGone(t)) return;
      if(viewTech && String(t.technicianId || '') !== String(viewTech)) return;
      day(t.date).tk.push(t);
    });
    return by;
  }
  const fcCount = gs => gs.reduce((n, g) => n + fgLiveIds(g).length, 0);
  // Days that have something Select for route can send: filter cleans or drains
  const routable = d => !!d && (d.fc.length || d.pd.length);
  function draw(){
    host._month = month;
    const byDay = onDays();
    box.innerHTML = '';
    // Heading row
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;';
    head.innerHTML = '<h2 style="font-size:17px;margin:0;">Calendar</h2>';
    const nav = document.createElement('div');
    nav.style.cssText = 'display:flex;align-items:center;gap:6px;margin-left:12px;';
    const prev = smallBtn('‹', 'btn-ghost', 'width:32px;padding:4px 0;');
    const next = smallBtn('›', 'btn-ghost', 'width:32px;padding:4px 0;');
    const [yy, mm] = month.split('-').map(Number);
    // The month in DM Serif Display, bigger (Oct 25)
    const label = document.createElement('b');
    label.style.cssText = "font-family:'DM Serif Display',Georgia,serif;font-size:25px;font-weight:400;line-height:1.1;min-width:180px;text-align:center;";
    label.dataset.calMonth = '1';
    label.textContent = new Date(yy, mm - 1, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
    prev.addEventListener('click', ()=>{ const d = new Date(yy, mm - 2, 1); month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); draw(); });
    next.addEventListener('click', ()=>{ const d = new Date(yy, mm, 1); month = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); draw(); });
    nav.appendChild(prev); nav.appendChild(label); nav.appendChild(next);
    // A little calendar: pick any month and year
    const pickBtn = smallBtn('', 'btn-ghost', 'width:32px;padding:4px 0;display:inline-flex;align-items:center;justify-content:center;' + (monthPick ? 'background:var(--teal-pale);' : ''));
    pickBtn.title = 'Pick a month and year';
    pickBtn.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>';
    // A window now, not a box above the calendar (Nov 1)
    pickBtn.addEventListener('click', ()=> monthPickWindow(month, m=>{ month = m; sel = ''; draw(); }, 13));
    nav.appendChild(pickBtn);
    head.appendChild(nav);
    { const tm = calTechMenu(viewTech, v => { viewTech = v; draw(); }); tm.style.marginLeft = '6px'; nav.appendChild(tm); }
    // Select for route on a row of its own below, at the right: filter cleans
    // and drains on the days picked go to the app
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:8px;justify-content:flex-end;flex:1 0 100%;flex-wrap:wrap;';
    // No Select for route button any more (Nov 3): jobs go to the app when
    // they're put on a day, so this mode can't be started
    selecting = false;
    if(selecting){
      const hint = document.createElement('span');
      hint.style.cssText = 'font-size:12.5px;font-weight:600;color:var(--ink);';
      hint.textContent = 'Tap the days to send';
      right.appendChild(hint);
      const cancel = smallBtn('Cancel');
      cancel.addEventListener('click', ()=>{ selecting = false; picked.clear(); draw(); });
      right.appendChild(cancel);
      // Every day this month with something to send; once they're all picked
      // it clears them instead
      const monthDays = Object.keys(byDay).filter(d => d.slice(0, 7) === month && routable(byDay[d]));
      const allOn = monthDays.length && monthDays.every(d => picked.has(d));
      const selAll = smallBtn(allOn ? 'Unselect all' : 'Select all');
      selAll.addEventListener('click', ()=>{ if(allOn) picked.clear(); else monthDays.forEach(d => picked.add(d)); draw(); });
      if(!monthDays.length){ selAll.disabled = true; selAll.style.opacity = '0.5'; }
      right.appendChild(selAll);
      const days = Array.from(picked);
      const cleans = days.reduce((t, d) => t + fcCount(((byDay[d] || {}).fc || []).filter(g => !g.finalized)), 0);
      const drains = days.reduce((t, d) => t + ((byDay[d] || {}).pd || []).length, 0);
      // Remove from route: the picked days' filter cleans and drains come off
      // the app, except ones already done
      const sentGroups = days.reduce((a, d) => a.concat(((byDay[d] || {}).fc || []).filter(g => g.finalized)), []);
      const sentEnts = days.reduce((a, d) => a.concat(((byDay[d] || {}).pd || []).filter(e => pdEntryRecords(e).some(x => x.rec && x.rec.status !== 'done'))), []);
      const offParts = [];
      if(sentGroups.length) offParts.push(sentGroups.length + (sentGroups.length === 1 ? ' group' : ' groups'));
      if(sentEnts.length) offParts.push(sentEnts.length + (sentEnts.length === 1 ? ' drain' : ' drains'));
      const off = smallBtn(offParts.length ? 'Remove from route (' + offParts.join(', ') + ')' : 'Remove from route', 'btn-ghost', 'color:var(--rust);border-color:#EFC9BC;');
      off.disabled = !offParts.length;
      if(!offParts.length) off.style.opacity = '0.5';
      off.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Take ' + offParts.join(' and ') + ' off the route? They come off the app, except any already done. Everyone stays on their days.', 'Remove');
        if(!ok) return;
        sentGroups.forEach(g => { const it = filterGroups.find(x => x && x.id === g.id); if(it) unscheduleFilterGroup(it); });
        if(sentGroups.length){ saveFilterGroups(); renderFilterGroups(); }
        if(sentEnts.length){
          const all = pdCal();
          sentEnts.forEach(e=>{
            const it = all.find(x => x.id === e.id); if(!it) return;
            pdEntryNormalize(it);
            pdCalUnpush(it);
            // Only done jobs stay filed on the day
            const recs = pdScheduled();
            Object.keys(it.pushed || {}).forEach(k => { if(!recs.some(r => r.id === it.pushed[k])) delete it.pushed[k]; });
          });
          pdCalSave(all);
        }
        selecting = false; picked.clear(); draw();
        showToast(offParts.join(' and ') + ' taken off the route');
      });
      right.appendChild(off);
      const parts = [];
      if(cleans) parts.push(cleans + (cleans === 1 ? ' clean' : ' cleans'));
      if(drains) parts.push(drains + (drains === 1 ? ' drain' : ' drains'));
      const push = smallBtn(days.length ? 'Push to app (' + days.length + (days.length === 1 ? ' day' : ' days') + (parts.length ? ', ' + parts.join(', ') : '') + ')' : 'Push to app', 'btn-primary');
      push.disabled = !days.length;
      if(!days.length) push.style.opacity = '0.5';
      push.addEventListener('click', ()=> pushDays(days));
      right.appendChild(push);
      // Mirrored (Nov 1): Push to app on the left, then Remove from route,
      // Select all, and Cancel at the far right; the hint stays first
      [push, off, selAll, cancel].forEach(el => right.appendChild(el));
    }
    // (the row below the heading is gone with the button, so the calendar sits higher)
    calHeadToPageStyle(head);
    box.appendChild(head);
    if(monthPick){
      const mp = document.createElement('div');
      mp.style.cssText = 'border:1px solid var(--line);border-radius:12px;padding:10px 12px;margin:-4px 0 12px;max-width:340px;background:#fff;';
      const yr = document.createElement('div');
      yr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;';
      const yPrev = smallBtn('‹', 'btn-ghost', 'width:30px;padding:3px 0;');
      const yNext = smallBtn('›', 'btn-ghost', 'width:30px;padding:3px 0;');
      const yLab = document.createElement('b');
      yLab.style.cssText = 'font-size:14px;';
      yLab.textContent = String(pickYear);
      yPrev.addEventListener('click', ()=>{ pickYear--; draw(); });
      yNext.addEventListener('click', ()=>{ pickYear++; draw(); });
      yr.appendChild(yPrev); yr.appendChild(yLab); yr.appendChild(yNext);
      mp.appendChild(yr);
      const mg = document.createElement('div');
      mg.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:6px;';
      for(let i = 0; i < 12; i++){
        const here = pickYear === yy && i === mm - 1;
        const mb = smallBtn(new Date(2000, i, 1).toLocaleDateString(undefined, {month: 'short'}), here ? 'btn-primary' : 'btn-ghost', 'width:100%;');
        mb.addEventListener('click', ()=>{ month = pickYear + '-' + String(i + 1).padStart(2, '0'); monthPick = false; draw(); });
        mg.appendChild(mb);
      }
      mp.appendChild(mg);
      box.appendChild(mp);
    }
    // The month: always six weeks of the same height, so it never changes size
    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;grid-template-rows:auto repeat(6,124px);';
    ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(d => grid.insertAdjacentHTML('beforeend', '<div style="font-size:11px;font-weight:700;color:var(--muted);text-align:center;padding:4px 0;">' + d + '</div>'));
    const first = new Date(yy, mm - 1, 1).getDay(), daysIn = new Date(yy, mm, 0).getDate();
    for(let i = 0; i < first; i++) grid.appendChild(document.createElement('div'));
    const today = pdToday();
    for(let d = 1; d <= daysIn; d++){
      const iso = month + '-' + String(d).padStart(2, '0');
      const on = byDay[iso] || {fc: [], pd: [], wo: [], tk: []};
      const cell = document.createElement('div');
      const isSel = !selecting && iso === sel, isPicked = selecting && picked.has(iso);
      const canPick = routable(on);
      cell.style.cssText = 'height:124px;overflow:hidden;border:1px solid var(--line);border-radius:8px;padding:4px 5px;background:#fff;cursor:pointer;min-width:0;'
        + (isSel ? 'background:var(--teal-pale);border-color:var(--teal-deep);box-shadow:inset 0 0 0 1px var(--teal-deep);' : '')
        + (isPicked ? 'background:#FBF1DD;border-color:#8A5E0B;box-shadow:inset 0 0 0 1.5px #8A5E0B;' : '')
        + (selecting && !canPick ? 'opacity:.55;cursor:default;' : '');
      cell.className = 'press-row';
      const num = document.createElement('div');
      num.style.cssText = 'font-size:11.5px;font-weight:700;' + (iso === today ? 'color:#fff;background:var(--teal-deep);border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;' : 'color:var(--ink);');
      num.textContent = d;
      cell.appendChild(num);
      // Up to four names, each tagged with what it is, then how many more
      const names = [];
      const stWords = st => st === 'done' ? ' — done' : st === 'app' ? ' — in the app' : ' — not in app';
      on.fc.forEach(g=>{ const done = fgCleanStatus(g); fgLiveIds(g).forEach(cid=>{ const c = custOf(cid); if(c){ const st = fcState(g, cid, done); names.push([displayName(c.name), st, 'Filter clean, ' + (g.solo ? 'on their own' : (g.name || 'Group')) + stWords(st), 'FC']); } }); });
      on.pd.forEach(e=>{ const st = pdState(e); names.push([displayName(custOf(e.customerId).name), st, pdEntryKindsText(e) + ' drain' + stWords(st), 'PD']); });
      on.wo.forEach(j=>{
        const st = j.status === 'done' ? 'done' : j.held ? '' : 'app';
        // A filter clean or pool drain on the work order shows in its tag (Oct 19)
        const li = j.lineItems || [];
        // Nov 1: one with a filter clean on it is a filter clean job: gold, tagged FC
        const hasFc = li.some(x => isFilterCleanItem(x) || /filter\s*clean/i.test(String((x && x.description) || '')));
        const hasPd = li.some(x => /\bdrain\b/i.test(String((x && x.description) || '')));
        const tag = hasFc ? 'FC' + (hasPd ? ' PD' : '') : 'WO' + (hasPd ? ' PD' : '');
        names.push([displayName(custOf(j.customerId).name), st, (hasFc ? 'Filter clean' : 'Work order') + (j.workOrderNumber ? ' #' + quoteNumberText(j.workOrderNumber) : '') + stWords(st), tag]);
      });
      on.tk.forEach(t=>{ const st = t.done ? 'done' : t.held ? '' : 'app'; const cs = taskCusts(t); const cr = calIsRefill(t); names.push([cs.length ? displayName(cs[0].name) : (t.title || 'Task'), st, (cr ? 'Clean & refill' : 'Task: ' + (t.title || '')) + stWords(st), cr ? 'CR' : 'TK']); });
      names.slice(0, 4).forEach(x => cell.appendChild(calNameChip(x[0], x[1], x[2], x[3])));
      if(names.length > 4) cell.insertAdjacentHTML('beforeend', '<div style="font-size:10px;color:var(--muted);margin-top:2px;">+ ' + (names.length - 4) + ' more</div>');
      cell.addEventListener('click', ()=>{
        if(selecting){
          if(!canPick) return;
          if(picked.has(iso)) picked.delete(iso); else picked.add(iso);
        } else sel = (sel === iso ? '' : iso);   // the chosen day again: closed
        draw();
      });
      cell.dataset.calDay = iso;
      grid.appendChild(cell);
    }
    box.appendChild(grid);
    setTimeout(()=> grid.querySelectorAll('.cal-chip-name').forEach(webMarqueeIfCut), 0);
    // What the tags and colours mean
    const key = document.createElement('div');
    key.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px 18px;font-size:12px;color:var(--muted);margin-top:12px;align-items:center;';
    // Each job in its colour, then the dots (Oct 28)
    [['FC', 'Filter clean'], ['PD', 'Drain'], ['CR', 'Clean & refill'], ['WO', 'Work order'], ['TK', 'Task']].forEach(([t, w])=>{
      const s = document.createElement('span');
      s.style.cssText = 'display:inline-flex;align-items:center;gap:5px;';
      s.innerHTML = '<b style="font-family:\'JetBrains Mono\',monospace;font-size:9px;font-weight:700;letter-spacing:.04em;padding:2px 4px;border-radius:4px;color:' + CAL_JOB_COLOURS[t][1] + ';background:' + CAL_JOB_COLOURS[t][0] + ';box-shadow:inset 0 0 0 1px ' + CAL_JOB_COLOURS[t][1] + '55;"></b>';
      s.firstChild.textContent = t;
      s.appendChild(document.createTextNode(w));
      key.appendChild(s);
    });
    key.appendChild(Object.assign(document.createElement('span'), {style: 'flex-basis:100%;height:0;'}));
    [['', 'Not in app'], ['app', 'In the app'], ['done', 'Done']].forEach(([st, w])=>{
      const k = document.createElement('span');
      k.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
      const d = calStateDot(st); d.style.marginLeft = '0';
      k.appendChild(d);
      k.appendChild(document.createTextNode(w));
      key.appendChild(k);
    });
    box.appendChild(key);
    // The chosen day, in a window over the calendar
    if(host._dayWin){ host._dayWin.remove(); host._dayWin = null; }
    if(!selecting && sel) drawDay(byDay[sel] || {fc: [], pd: [], wo: [], tk: []});
  }
  function drawDay(on){
    const dayWin = document.createElement('div');
    dayWin.className = 'confirm-overlay';
    host._dayWin = dayWin;
    // A click outside the window closes it, and the day with it
    dayWin.addEventListener('click', ev=>{ if(ev.target === dayWin){ sel = ''; draw(); } });
    const panel = document.createElement('div');
    panel.dataset.calPanel = '1';
    panel.className = 'confirm-box';
    panel.style.cssText = 'max-width:1000px;width:100%;max-height:88vh;overflow-y:auto;text-align:left;padding:18px 20px;position:relative;';
    dayWin.appendChild(panel);
    // The date and what's on it at the left; six buttons, three by two, at the
    // right, Close at the top right
    const ph = document.createElement('div');
    ph.style.cssText = 'display:flex;align-items:flex-start;gap:16px;margin-bottom:4px;';
    const phL = document.createElement('div');
    phL.style.cssText = 'min-width:0;';
    phL.innerHTML = '<b style="font-size:16px;display:block;"></b><span style="font-size:12px;color:var(--muted);"></span>';
    phL.children[0].textContent = pdDate(sel, true);
    const n = fcCount(on.fc), counts = [];
    if(n) counts.push(n + (n === 1 ? ' filter clean' : ' filter cleans'));
    if(on.pd.length) counts.push(on.pd.length + (on.pd.length === 1 ? ' drain' : ' drains'));
    if(on.wo.length) counts.push(on.wo.length + (on.wo.length === 1 ? ' work order' : ' work orders'));
    { const cr = on.tk.filter(t => calIsRefill(t)).length, tk = on.tk.length - cr;
      if(cr) counts.push(cr + ' Clean & refill');
      if(tk) counts.push(tk + (tk === 1 ? ' task' : ' tasks')); }
    phL.children[1].textContent = (counts.length ? counts.join(' · ') : 'Nothing on this day yet') + (sel < twLocalISO(new Date()) ? ' · A past day: nothing can be scheduled on it' : '');
    ph.appendChild(phL);
    const btns = document.createElement('div');
    btns.style.cssText = 'margin-left:auto;display:grid;grid-template-columns:repeat(3,170px);gap:8px;flex-shrink:0;';
    // Top row: Work order, Task, Filter clean (the X is at the top right). Bottom row: Pool drain, Clean & refill, Filter clean group (Nov 10)
    const pastDay = sel < twLocalISO(new Date());   // no scheduling on a past day (Nov 14)
    const gridBtn = (text, cls, fn, order)=>{
      if(pastDay && text.indexOf('+ ') === 0) return null;
      const b = smallBtn('', cls, 'width:100%;padding:6px 10px;font-size:12px;display:inline-flex;align-items:center;justify-content:center;gap:4px;order:' + order + ';');
      if(text.indexOf('+ ') === 0){
        const pl = document.createElement('span'); pl.textContent = '+'; pl.style.cssText = 'display:inline-block;transform:translateY(-1px);font-size:14px;line-height:1;';
        b.appendChild(pl); b.appendChild(document.createTextNode(text.slice(2)));
      } else b.textContent = text;
      b.addEventListener('click', fn); btns.appendChild(b); return b; };
    const after = ()=>{ saveFilterGroups(); renderFilterGroups(); draw(); };
    gridBtn('+ Work order', 'btn-ghost', ()=> wcalOpenForm('Work Order', sel, drawKeep), 1);
    gridBtn('+ Task', 'btn-ghost', ()=> wcalOpenForm('Task', sel, drawKeep), 2);
    gridBtn('+ Clean & refill', 'btn-ghost', ()=> wcalOpenForm('Task', sel, drawKeep, {title: 'Clean & refill', heading: 'New clean & refill'}), 6);
    gridBtn('+ Filter clean', 'btn-ghost', ()=> fcPickCustomersForDay(sel, after), 3);
    gridBtn('+ Filter clean group', 'btn-ghost', ()=> fcPickGroupForDay(sel, after), 7);
    gridBtn('+ Drain', 'btn-ghost', ()=>{
      // Grouped like the Drains page: overdue, due soon, never...
      pdOpenDayPicker(sel, on.pd.map(e => e.customerId), (ids, place, ov, opts)=>{
        let all = pdCal();
        const want = new Set(ids);
        all.filter(e => e.date === sel && !want.has(e.customerId)).forEach(pdCalUnpush);
        pdDropRefill(all.filter(e => e.date === sel && !want.has(e.customerId)).map(e => e.id));   // their clean & refill too (Nov 1)
        all = all.filter(e => e.date !== sel || want.has(e.customerId));
        const added = [];
        ids.forEach(cid=>{
          if(!all.some(e => e.date === sel && e.customerId === cid)){
            // Every body of water they have, listed on the one row
            const kinds = pdKindsFor(customers.find(x => x.id === cid));
            const ent = {id: 'dc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), date: sel, customerId: cid, bodyKind: kinds[0], bodyKinds: kinds.slice()};
            if(typeof place === 'string') ent.placeAfter = place;   // where in the route (Nov 2)
            // This drain's own Overnight tick and cleaning day, when they differ from the customer's (Nov 9)
            if(opts && opts.photo === false) ent.photoRequired = false;
            if(opts && opts.email === false) ent.emailCustomer = false;
            if(ov){
              const cu = customers.find(x => x && x.id === cid);
              if(ov.overnight !== pdIsOvernight(cu)) ent.overnight = ov.overnight;
              if(ov.overnight && ov.cleanDays !== pdCleanDays(cu)) ent.cleanDays = ov.cleanDays;
            }
            all.push(ent); added.push(ent);
          }
        });
        pdCalSave(all);
        // Straight to the app (Nov 2): each new drain goes onto its technician's route
        added.forEach(e => setDrainStatus(e.id, 'app', true));
        setTimeout(()=> pdAfterScheduled(added), 0);
        renderPoolDrains();
        draw();
      });
    }, 5);
    ph.appendChild(btns);
    // An X at the top right closes the window (Nov 14)
    const xBtn = document.createElement('button');
    xBtn.type = 'button'; xBtn.setAttribute('aria-label', 'Close'); xBtn.title = 'Close';
    xBtn.textContent = '\u00d7';
    xBtn.style.cssText = 'position:absolute;top:8px;right:10px;z-index:2;width:32px;height:32px;padding:0;margin:0;border:0;background:none;font-size:26px;line-height:1;cursor:pointer;color:var(--muted);border-radius:8px;';
    xBtn.addEventListener('click', ()=>{ sel = ''; draw(); });
    ph.style.paddingRight = '34px';   // room for the X
    panel.appendChild(xBtn);
    panel.appendChild(ph);
    // Nothing on the day yet (Oct 26): a narrower window, the buttons under
    // the date. Once anything is on it, the full width again for the list.
    if(!counts.length){
      panel.style.maxWidth = '580px';
      panel.dataset.calEmpty = '1';
      ph.style.flexDirection = 'column';
      ph.style.gap = '12px';
      btns.style.marginLeft = '0';
      btns.style.width = '100%';
      btns.style.gridTemplateColumns = 'repeat(3,minmax(0,1fr))';
    }
    // Every section on the same columns, so they line up down the window
    // The last column holds Move and the bin (Nov 1)
    const COLS = 'display:grid;grid-template-columns:22px 170px minmax(150px,1fr) 110px 140px 196px;gap:10px;align-items:center;min-width:868px;';
    const listWrap = document.createElement('div');
    listWrap.style.cssText = 'overflow-x:auto;';
    panel.appendChild(listWrap);
    const badge = k=>{
      const t = WCAL_TAGS[k];
      const w = document.createElement('div');
      w.innerHTML = '<span style="display:inline-block;font-family:\'JetBrains Mono\',monospace;font-size:10.5px;font-weight:600;white-space:nowrap;letter-spacing:0.07em;text-transform:uppercase;padding:3px 7px;border-radius:6px;margin:16px 0 6px;"></span>';
      w.firstChild.textContent = t[1];
      w.firstChild.style.background = t[2]; w.firstChild.style.color = t[3];
      listWrap.appendChild(w);
    };
    const colHead = (into, second)=>{
      const hd = document.createElement('div');
      hd.style.cssText = COLS + 'font-size:10.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;padding:4px 0;';
      hd.innerHTML = '<span></span><span>Customer</span><span></span><span>Status</span><span>Technician</span><span></span>';
      hd.children[2].textContent = second;
      into.appendChild(hd);
    };
    const nameCell = text=>{
      const nm = document.createElement('span');
      // A name too long for the column scrolls across
      nm.className = 'pd-scroll-name';
      nm.style.cssText = 'font-weight:600;min-width:0;overflow:hidden;white-space:nowrap;';
      nm.textContent = text; nm.title = text;
      return nm;
    };
    const textCell = (text, muted)=>{
      const s = document.createElement('span');
      // Too long for its column: it slides across rather than being cut (Dec 7),
      // the same as the names beside it
      s.className = 'pd-scroll-name';
      s.style.cssText = 'min-width:0;overflow:hidden;white-space:nowrap;' + (muted ? 'color:var(--muted);' : '');
      s.textContent = text; s.title = text;
      return s;
    };
    const binBtn = (title, fn)=>{
      const x = document.createElement('button');
      x.type = 'button';
      x.innerHTML = WEIR_BIN_SVG;
      x.dataset.xDrawn = 'bin';
      x.dataset.binSize = 's';
      x.title = title;
      x.setAttribute('aria-label', title);
      x.style.cssText = 'cursor:pointer;flex-shrink:0;justify-self:end;';
      x.addEventListener('click', fn);
      return x;
    };
    // Move to another day (Nov 1): a calendar-with-arrow button left of the
    // bin, opening calMoveDialog
    const moveBtn = (opts)=>{
      const m = document.createElement('button');
      m.type = 'button';
      m.className = 'cal-move-btn';
      m.title = 'Move to another day';
      m.setAttribute('aria-label', m.title);
      m.innerHTML = CAL_MOVE_SVG;
      m.addEventListener('click', ev=>{ ev.stopPropagation(); calMoveDialog(Object.assign({fromIso: sel, after: ()=>{ try{ renderPoolDrains(); }catch(e){} draw(); }}, opts)); });
      return m;
    };
    const actCell = (...els)=>{
      const w = document.createElement('span');
      w.style.cssText = 'display:inline-flex;gap:6px;align-items:center;justify-content:flex-end;justify-self:end;';
      els.forEach(el => { el.style.justifySelf = ''; w.appendChild(el); });
      return w;
    };
    // Which technician gets a work order or task: its own menu (Nov 3)
    const techMenu = (curId, onPick, locked)=>{
      // A finished job shows no technician menu (Nov 3)
      if(locked) return document.createElement('span');
      const m = document.createElement('select');
      m.style.cssText = 'width:100%;padding:4px 8px;font-size:12px;';
      m.title = 'Which technician gets this in the app';
      if(!curId){ const o = document.createElement('option'); o.value = ''; o.textContent = 'No technician'; m.appendChild(o); }
      sortedTechs().forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name; m.appendChild(o); });
      m.value = String(curId || '');
      m.disabled = !!locked;
      m.addEventListener('change', ()=>{ if(m.value) onPick(m.value); });
      return m;
    };
    const extraBtn = (has, fn)=>{
      const addX = document.createElement('button');
      addX.type = 'button';
      addX.textContent = has ? 'Edit extra work' : '+ Extra work';
      addX.style.cssText = 'width:auto;flex:0 0 auto;white-space:nowrap;border:1px dashed #BFDCD8;color:var(--ink);background:#fff;border-radius:7px;padding:3px 9px;font-size:11.5px;font-weight:700;cursor:pointer;';
      addX.addEventListener('click', fn);
      return addX;
    };
    // The button sits in the row, right of the technician menu (Nov 3), before
    // Move and the bin; the items added show under the item column
    const placeExtraBtn = (row, has, fn)=>{
      const b = extraBtn(has, fn);
      const acts = row.lastElementChild;
      if(acts && acts.tagName === 'SPAN' && acts.style.justifyContent === 'flex-end') acts.insertBefore(b, acts.firstChild);
      else { const w = actCell(b); row.appendChild(w); }
    };
    const extraLine = ()=>{
      const extra = document.createElement('div');
      // One line: tags that run past the end tuck away behind the button
      extra.style.cssText = 'grid-column:3 / 4;display:flex;gap:6px;flex-wrap:nowrap;align-items:center;padding:0 0 2px;min-width:0;';
      const tagsWrap = document.createElement('div');
      tagsWrap.style.cssText = 'display:flex;gap:6px;flex-wrap:nowrap;align-items:center;flex:0 1 auto;min-width:0;overflow:hidden;';
      tagsWrap.className = 'pd-extra-tags';
      extra.appendChild(tagsWrap);
      return [extra, tagsWrap];
    };

    // ----- Filter cleans, by group; customers on their own after the groups
    if(on.fc.length){
      badge('fc');
      const editGroup = (gid, fn)=>{ const it = filterGroups.find(x => x && x.id === gid); if(!it) return; fn(it); saveFilterGroups(); renderFilterGroups(); draw(); };
      on.fc.slice().sort((a, b2) => (a.solo ? 1 : 0) - (b2.solo ? 1 : 0)).forEach(g=>{
        const gh = document.createElement('div');
        gh.style.cssText = 'display:flex;align-items:center;gap:10px;margin:8px 0 2px;flex-wrap:wrap;';
        gh.innerHTML = '<b style="font-size:13.5px;"></b><span style="font-size:12px;color:var(--muted);"></span>';
        gh.children[0].textContent = g.solo ? 'Customers on their own' : (g.name || 'Untitled group');
        const blockers = filterGroupBlockers(g);
        gh.children[1].textContent = (g.solo ? 'not in a group' : (g.technicianId ? techName(g.technicianId) : 'No technician')) + ' · '
          + (g.finalized ? 'on the route' : blockers.length ? 'needs ' + blockers.join(', ') : 'not in app');
        if(g.finalized && !g.solo){
          const offB = smallBtn('Take off route', 'btn-ghost', 'margin-left:auto;padding:4px 10px;font-size:12px;color:var(--rust);border-color:#EFC9BC;');
          offB.addEventListener('click', async ()=>{
            const ok = await confirmDialog('Take "' + (g.name || 'this group') + '" off the route? The group stays so you can schedule it again.', 'Take off route');
            if(!ok) return;
            unscheduleFilterGroup(g); saveFilterGroups(); renderFilterGroups(); draw();
            showToast('Taken off the route');
          });
          gh.appendChild(offB);
        }
        // The group off this day: off the app too if it was sent. Each customer
        // on their own has their own bin instead.
        if(!g.solo){
          const gBin = binBtn('Take this group off this day', async ()=>{
            const ok = await confirmDialog('Take "' + (g.name || 'this group') + '" off this day?' + (g.finalized ? ' Its filter cleans come off the app too, except any already done.' : ''), 'Take off');
            if(!ok) return;
            const it = filterGroups.find(x => x && x.id === g.id); if(!it) return;
            if(it.finalized) unscheduleFilterGroup(it);
            it.date = '';
            saveFilterGroups(); renderFilterGroups(); draw();
            showToast((g.name || 'Group') + ' taken off this day');
          });
          if(!g.finalized) gBin.style.marginLeft = 'auto';
          gh.appendChild(gBin);
        }
        listWrap.appendChild(gh);
        colHead(listWrap, 'Replacements');
        const done = fgCleanStatus(g);
        // Drag a name by its grip to move it: the group takes the same order,
        // and so does the route in the app
        const listEl = document.createElement('div');
        listWrap.appendChild(listEl);
        const onReorder = keys=>{
          const it = filterGroups.find(x => x && x.id === g.id); if(!it) return;
          const ids = it.customerIds || [];
          const moved = keys.filter(k => ids.indexOf(k) !== -1);
          // Paused customers keep their places; the rest fill in, in the new order
          let i = 0;
          it.customerIds = ids.map(id => moved.indexOf(id) !== -1 ? moved[i++] : id);
          saveFilterGroups(); renderFilterGroups(); draw();
        };
        fgLiveIds(g).forEach(cid=>{
          const c = custOf(cid); if(!c) return;
          const st = fcState(g, cid, done);
          const isDone = st === 'done';
          const row = document.createElement('div');
          row.style.cssText = COLS + 'padding:6px 0;border-top:1px solid var(--line);font-size:13px;background:#fff;';
          row.dataset.reorderKey = cid;
          const grip = document.createElement('div');
          grip.textContent = '≡';
          grip.title = 'Drag to move';
          grip.style.cssText = 'color:var(--muted);font-size:19px;flex-shrink:0;padding:0 4px 0 2px;cursor:grab;touch-action:none;line-height:1;';
          attachTouchReorder(grip, row, listEl, '[data-reorder-key]', onReorder);
          row.appendChild(grip);
          row.appendChild(nameCell(displayName(c.name)));
          // The replacements they still need, or none
          const parts = fgNeededParts(cid);
          row.appendChild(textCell(parts.length ? parts.join(', ') : 'None needed', !parts.length));
          row.appendChild(calStatusBadge(st, want => setCleanStatus(g.id, cid, want)));
          // Which technician gets this one clean: the group's to start
          const techSel = document.createElement('select');
          techSel.style.cssText = 'width:100%;padding:4px 8px;font-size:12px;';
          techSel.title = 'Which technician gets this filter clean in the app';
          if(!fgCustTech(g, cid)){ const o = document.createElement('option'); o.value = ''; o.textContent = 'No technician'; techSel.appendChild(o); }
          sortedTechs().forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name; techSel.appendChild(o); });
          techSel.value = String(fgCustTech(g, cid) || '');
          techSel.disabled = isDone;
          techSel.addEventListener('change', ()=> editGroup(g.id, it=>{
            it.custTech = it.custTech || {};
            // The group's own technician is the default, not a choice to keep
            if(techSel.value && String(techSel.value) !== String(it.technicianId || '')) it.custTech[cid] = techSel.value; else delete it.custTech[cid];
          }));
          row.appendChild(isDone ? document.createElement('span') : techSel);   // none once finished (Nov 3)
          // A bin at the far right: out of the group for this day and off the
          // app. A done one too (Oct 19): it leaves the calendar, and the clean
          // stays in their history.
          {
            const bin = binBtn('Take off this day', async ()=>{
              const ok = await confirmDialog('Take ' + displayName(c.name) + ' off this day' + (isDone ? '? The finished filter clean stays in their history.' : g.finalized ? '? Their filter clean comes off the app.' : '?'), 'Take off');
              if(!ok) return;
              const it = filterGroups.find(x => x && x.id === g.id); if(!it) return;
              // Off the calendar only: they stay in the group, set aside (paused) so
              // the group can be scheduled again and they can be resumed
              const list = Array.isArray(it.pausedIds) ? it.pausedIds.slice() : [];
              if(list.indexOf(cid) === -1) list.push(cid);
              it.pausedIds = list;
              saveFilterGroups(); renderFilterGroups(); draw();
              showToast(displayName(c.name) + ' taken off this day, still in the group');
            });
            // Move (Nov 1): out of this group onto their own filter clean that
            // day, with their technician and extra work; still in the app if it was
            if(isDone) row.appendChild(bin);
            else row.appendChild(actCell(moveBtn({
              name: displayName(c.name), what: 'Filter clean', techId: fgCustTech(g, cid) || '',
              note: g.solo ? '' : 'They come out of ' + (g.name || 'this group') + ' onto their own filter clean that day.',
              onMove: (iso, tech)=>{
                const it = filterGroups.find(x => x && x.id === g.id); if(!it) return;
                const extra = fgCustExtra(it, cid);
                const wasInApp = st === 'app';
                it.customerIds = (it.customerIds || []).filter(id => id !== cid);
                if(it.custExtra) delete it.custExtra[cid];
                if(it.custTech) delete it.custTech[cid];
                const to = fgSoloFor(iso);
                if((to.customerIds || []).indexOf(cid) === -1) to.customerIds.push(cid);
                to.custTech = to.custTech || {};
                if(tech) to.custTech[cid] = tech;
                if(extra.length){ to.custExtra = to.custExtra || {}; to.custExtra[cid] = extra; }
                saveFilterGroups(); renderFilterGroups();
                if(wasInApp) setCleanStatus(to.id, cid, 'app');
                return true;
              }
            }), bin));
          }
          // Which filters (Nov 16): a customer with two or more shows each, ticked, and every
          // one ticked is its own filter clean on the technician's list
          let filterLine = null;
          {
            const picks = fgFilterPicks(g, cid);
            if(picks && !isDone){
              const all = custFilterList(c);
              const fl = document.createElement('div');
              fl.style.cssText = 'grid-column:2 / -1;display:flex;gap:14px;flex-wrap:wrap;align-items:center;padding:0 0 4px;font-size:12px;color:var(--muted);';
              const lab = document.createElement('span');
              lab.textContent = 'Filters:'; lab.style.fontWeight = '600';
              fl.appendChild(lab);
              all.forEach(f=>{
                const l = document.createElement('label');
                l.style.cssText = 'display:inline-flex;gap:5px;align-items:center;cursor:pointer;color:var(--ink);';
                const cb = document.createElement('input');
                cb.type = 'checkbox'; cb.checked = picks.some(p => p.key === f.key);
                cb.addEventListener('change', ()=>{
                  const cur = (fgFilterPicks(g, cid) || []).map(p => p.key);
                  const next = cb.checked ? cur.concat([f.key]) : cur.filter(k => k !== f.key);
                  if(!next.length){ cb.checked = true; showToast('Keep at least one filter, or take ' + displayName(c.name) + ' off this day'); return; }
                  editGroup(g.id, it=>{
                    it.filterPick = it.filterPick || {};
                    if(next.length === all.length) delete it.filterPick[cid]; else it.filterPick[cid] = next;
                  });
                });
                const t = document.createElement('span');
                t.textContent = f.label;
                l.appendChild(cb); l.appendChild(t);
                fl.appendChild(l);
              });
              filterLine = fl;   // added after the row's own buttons, so they stay in place
            }
          }
          // Extra work under the customer: ticked off on this filter clean in the app
          const [extra, tagsWrap] = extraLine();
          const exItems = fgCustExtra(g, cid);
          exItems.forEach((li, idx)=>{
            // A red × on hover takes it off, unless the clean is done
            tagsWrap.appendChild(pdExtraTag(li, isDone ? null : ()=> editGroup(g.id, it=>{
              const items = fgCustExtra(it, cid).slice(); items.splice(idx, 1);
              it.custExtra = it.custExtra || {};
              if(items.length) it.custExtra[cid] = items; else delete it.custExtra[cid];
            })));
          });
          if(!isDone) placeExtraBtn(row, exItems.length, ()=>{
            pdOpenExtraWork({extraWork: exItems}, displayName(c.name), items=> editGroup(g.id, it=>{
              it.custExtra = it.custExtra || {};
              if(items.length) it.custExtra[cid] = items; else delete it.custExtra[cid];
            }));
          });
          if(!tagsWrap.children.length) tagsWrap.remove();
          if(filterLine) row.appendChild(filterLine);
          if(extra.children.length) row.appendChild(extra);
          listEl.appendChild(row);
        });
      });
    }

    // ----- Pool drains: one row a customer, every body of water listed
    if(on.pd.length){
      badge('pd');
      colHead(listWrap, 'Body');
      on.pd.forEach(e=>{
        const c = custOf(e.customerId), st = pdState(e);
        const row = document.createElement('div');
        row.style.cssText = COLS + 'padding:6px 0;border-top:1px solid var(--line);font-size:13px;';
        row.appendChild(document.createElement('span'));
        row.appendChild(nameCell(displayName(c.name)));
        row.appendChild(textCell(pdEntryBodies(e).map(k => pdBodyLabel(c, k)).join(', ')));
        row.appendChild(calStatusBadge(st, want => setDrainStatus(e.id, want)));
        // Which technician this drain goes to: theirs to start with
        const techSel = document.createElement('select');
        techSel.style.cssText = 'width:100%;padding:4px 8px;font-size:12px;';
        techSel.title = 'Which technician gets this drain in the app';
        if(!c.technicianId){ const o = document.createElement('option'); o.value = ''; o.textContent = 'No technician'; techSel.appendChild(o); }
        sortedTechs().forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name; techSel.appendChild(o); });
        techSel.value = String(e.technicianId || c.technicianId || '');
        techSel.addEventListener('change', ()=>{
          const all = pdCal(); const it = all.find(x => x.id === e.id); if(!it) return;
          // Their own technician is the default, not a choice to keep
          if(techSel.value && String(techSel.value) !== String(c.technicianId || '')) it.technicianId = techSel.value; else delete it.technicianId;
          pdCalSave(all);
          // Already in the app and not done: they move to that technician
          const to = it.technicianId || c.technicianId || '';
          const ids = new Set(pdEntryRecords(it).filter(x => x.rec && x.rec.status !== 'done').map(x => x.rec.id));
          if(ids.size && to){ const recs = pdScheduled(); recs.forEach(rr => { if(ids.has(rr.id)) rr.technicianId = to; }); lsSet('scheduledPoolDrains', recs); }
          draw();
        });
        row.appendChild(st === 'done' ? document.createElement('span') : techSel);   // none once finished (Nov 3)
        {
          const bin = binBtn('Take off this day', ()=>{
            pdCalUnpush(e);
            pdDropRefill([e.id]);   // its clean & refill day too (Nov 1)
            pdCalSave(pdCal().filter(y => y.id !== e.id));
            renderPoolDrains();
            draw();
          });
          // Move (Nov 1): the day's entry and anything of it in the app, not done
          if(st === 'done') row.appendChild(bin);
          else row.appendChild(actCell(moveBtn({
            name: displayName(c.name), what: 'Drain', techId: e.technicianId || c.technicianId || '',
            refill: weirOpenRefillOf(tasks, e.id, pdEntryCleanDays(e, c)),   // asks which day its Clean & refill goes on (Dec 2)
            onMove: (iso, tech, refillTo)=>{
              const all = pdCal(); const it = all.find(y => y.id === e.id); if(!it) return;
              if(refillTo) pdSetRefillDate(e.id, refillTo);   // the day they picked for its clean & refill (Dec 2)
              else pdShiftRefill(e.id, it.date, iso);   // otherwise its clean & refill day moves with it (Nov 1)
              it.date = iso;
              if(tech && String(tech) !== String(c.technicianId || '')) it.technicianId = tech; else delete it.technicianId;
              const ids = new Set(pdEntryRecords(it).filter(x => x.rec && x.rec.status !== 'done').map(x => x.rec.id));
              if(ids.size){
                const recs = pdScheduled();
                recs.forEach(rr => { if(ids.has(rr.id)){ rr.date = iso; rr.technicianId = tech || c.technicianId || rr.technicianId; } });
                lsSet('scheduledPoolDrains', recs);
              }
              pdCalSave(all);
              return true;
            }
          }), bin));
        }
        // Extra work under the customer: it goes to the app on the same drain job
        const [extra, tagsWrap] = extraLine();
        const exItems = pdExtraOf(e);
        const isDone = st === 'done';
        const saveExtra = items=>{
          const all = pdCal(); const it = all.find(y => y.id === e.id); if(!it) return;
          if(items.length) it.extraWork = items; else delete it.extraWork;
          // Already in the app and not done: it follows
          if(it.pushed && Object.keys(it.pushed).length){ pdEntryNormalize(it); const recs = pdScheduled(); pdApplyExtra(it, recs); lsSet('scheduledPoolDrains', recs); }
          pdCalSave(all);
          draw();
        };
        exItems.forEach((li, idx)=>{
          tagsWrap.appendChild(pdExtraTag(li, isDone ? null : ()=>{ const items = exItems.slice(); items.splice(idx, 1); saveExtra(items); }));
        });
        if(!isDone) placeExtraBtn(row, exItems.length, ()=> pdOpenExtraWork(e, displayName(c.name), saveExtra));
        if(!tagsWrap.children.length) tagsWrap.remove();
        if(extra.children.length) row.appendChild(extra);
        listWrap.appendChild(row);
      });
    }

    // ----- Clean & refill: right under the pool drains (Nov 3), as the same
    // kind of job; the rows are the task rows below
    renderTaskRows(on.tk.filter(calIsRefill), 'cr');

    // ----- Work orders: one row a visit
    if(on.wo.length){
      badge('wo');
      colHead(listWrap, 'Item');
      on.wo.forEach(j=>{
        const c = custOf(j.customerId);
        const row = document.createElement('div');
        row.style.cssText = COLS + 'padding:6px 0;border-top:1px solid var(--line);font-size:13px;';
        row.appendChild(document.createElement('span'));
        row.appendChild(nameCell(displayName(c.name)));
        const what = (j.title || (j.lineItems || []).map(li => li.description).join(', ') || 'Work order');
        row.appendChild(textCell((j.workOrderNumber ? '#' + quoteNumberText(j.workOrderNumber) + ' · ' : '') + what));
        row.appendChild(calStatusBadge(j.status === 'done' ? 'done' : j.held ? '' : 'app', want => setJobStatus(j.id, want)));
        row.appendChild(techMenu(j.technicianId, id=>{
          const list = woJobs(); const it = list.find(x => x && x.id === j.id); if(!it) return;
          it.technicianId = id;
          delete it.placeAfter;   // a spot on the old technician's route no longer means anything
          lsSet('scheduledWorkOrders', list);
          try{ renderWorkOrderHistory(); }catch(e){ weirProblem('openWorkCalendar', e); }
          draw();
          showToast('Work order for ' + displayName(c.name) + ' now goes to ' + techName(id));
        }, j.status === 'done'));
        // A bin (Oct 19): this visit off the app and off the day
        const woBin = binBtn('Take off this day', async ()=>{
          const ok = await confirmDialog(j.status === 'done'
            ? 'Delete this finished work order visit for ' + displayName(c.name) + '? It comes off the calendar and out of their jobs.'
            : 'Take this work order visit for ' + displayName(c.name) + ' off this day? It comes off the app too.', j.status === 'done' ? 'Delete' : 'Take off');
          if(!ok) return;
          lsSet('scheduledWorkOrders', woJobs().filter(x => !(x && x.id === j.id)));
          try{ renderWorkOrderHistory(); }catch(e){ weirProblem('openWorkCalendar', e); }
          draw();
          showToast(displayName(c.name) + ' taken off');
        });
        // Move (Nov 1): this visit to another day; the app follows
        if(j.status === 'done') row.appendChild(woBin);
        else row.appendChild(actCell(moveBtn({
          name: displayName(c.name), what: 'Work order' + (j.workOrderNumber ? ' #' + quoteNumberText(j.workOrderNumber) : ''), techId: j.technicianId || '',
          onMove: (iso, tech)=>{
            const list = woJobs(); const it = list.find(x => x && x.id === j.id); if(!it) return;
            it.date = iso;
            if(tech) it.technicianId = tech;
            delete it.placeAfter;
            lsSet('scheduledWorkOrders', list);
            try{ renderWorkOrderHistory(); }catch(e){ weirProblem('openWorkCalendar', e); }
            return true;
          }
        }), woBin));
        // Extra work (Nov 3), in the same place as on drains and filter cleans:
        // it shows in the app on the job, each with a box to tick
        {
          const isDone = j.status === 'done';
          const saveWoExtra = items=>{
            const list = woJobs(); const it = list.find(x => x && x.id === j.id); if(!it) return;
            if(items.length) it.extraWork = items; else delete it.extraWork;
            lsSet('scheduledWorkOrders', list);
            try{ renderWorkOrderHistory(); }catch(e){ weirProblem('openWorkCalendar', e); }
            draw();
          };
          const [extra, tagsWrap] = extraLine();
          const exItems = pdExtraOf(j);
          exItems.forEach((li, idx)=>{ tagsWrap.appendChild(pdExtraTag(li, isDone ? null : ()=>{ const items = exItems.slice(); items.splice(idx, 1); saveWoExtra(items); })); });
          if(!isDone) placeExtraBtn(row, exItems.length, ()=> pdOpenExtraWork(j, displayName(c.name), saveWoExtra));
          if(!tagsWrap.children.length) tagsWrap.remove();
          if(extra.children.length) row.appendChild(extra);
        }
        listWrap.appendChild(row);
      });
    }

    // ----- Tasks (Clean & refill is shown above, under the drains)
    renderTaskRows(on.tk.filter(t => !calIsRefill(t)), 'tk');
    function renderTaskRows(list, tag){
    if(list.length){
      badge(tag);
      colHead(listWrap, tag === 'cr' ? 'Clean & refill' : 'Task');
      list.forEach(t=>{
        const cs = taskCusts(t);
        const row = document.createElement('div');
        row.style.cssText = COLS + 'padding:6px 0;border-top:1px solid var(--line);font-size:13px;';
        row.appendChild(document.createElement('span'));
        if(cs.length) row.appendChild(nameCell(cs.map(c => displayName(c.name)).join(', ')));
        else row.appendChild(textCell('No customer', true));
        row.appendChild(textCell(t.title || 'Task'));
        row.appendChild(calStatusBadge(t.done ? 'done' : t.held ? '' : 'app', want => setTaskStatus(t.id, want)));
        row.appendChild(techMenu(t.technicianId, id=>{
          const it = tasks.find(x => x && x.id === t.id); if(!it) return;
          it.technicianId = id;
          delete it.placeAfter;
          saveTasks();
          try{ renderTaskList(); }catch(e){ weirProblem('openWorkCalendar', e); }
          draw();
          showToast('"' + (t.title || 'Task') + '" now goes to ' + techName(id));
        }, t.done));
        // A bin (Oct 19): this task off the app and off the day
        const tkBin = binBtn('Take off this day', async ()=>{
          const ok = await confirmDialog(t.done
            ? 'Delete the finished ' + (calIsRefill(t) ? 'Clean & refill' : 'task "' + (t.title || 'Task') + '"') + '? It comes off the calendar and out of their jobs.'
            : 'Take ' + (calIsRefill(t) ? 'the Clean & refill' : 'the task "' + (t.title || 'Task') + '"') + ' off this day? It comes off the app too.', t.done ? 'Delete' : 'Take off');
          if(!ok) return;
          tasks = tasks.filter(x => !(x && x.id === t.id));
          saveTasks();
          try{ renderTaskList(); }catch(e){ weirProblem('openWorkCalendar', e); }
          draw();
          showToast((t.title || 'Task') + ' taken off');
        });
        // Move (Nov 1): this task to another day; the app follows
        if(t.done) row.appendChild(tkBin);
        else row.appendChild(actCell(moveBtn({
          name: cs.length ? cs.map(c => displayName(c.name)).join(', ') : (t.title || 'Task'), what: calIsRefill(t) ? 'Clean & refill' : 'Task' + (cs.length && t.title ? ': ' + t.title : ''), techId: t.technicianId || '',
          onMove: (iso, tech)=>{
            const it = tasks.find(x => x && x.id === t.id); if(!it) return;
            it.date = iso;
            if(tech) it.technicianId = tech;
            delete it.placeAfter;
            saveTasks();
            try{ renderTaskList(); }catch(e){ weirProblem('openWorkCalendar', e); }
            return true;
          }
        }), tkBin));
        // Extra work (Nov 3): same place as the drains, a Clean & refill too
        {
          const saveTkExtra = items=>{
            const it = tasks.find(x => x && x.id === t.id); if(!it) return;
            if(items.length) it.extraWork = items; else delete it.extraWork;
            saveTasks();
            try{ renderTaskList(); }catch(e){ weirProblem('openWorkCalendar', e); }
            draw();
          };
          const [extra, tagsWrap] = extraLine();
          const exItems = pdExtraOf(t);
          exItems.forEach((li, idx)=>{ tagsWrap.appendChild(pdExtraTag(li, t.done ? null : ()=>{ const items = exItems.slice(); items.splice(idx, 1); saveTkExtra(items); })); });
          if(!t.done) placeExtraBtn(row, exItems.length, ()=> pdOpenExtraWork(t, cs.length ? cs.map(c => displayName(c.name)).join(', ') : (t.title || 'Task'), saveTkExtra));
          if(!tagsWrap.children.length) tagsWrap.remove();
          if(extra.children.length) row.appendChild(extra);
        }
        listWrap.appendChild(row);
      });
    }
    }
    document.body.appendChild(dayWin);
    setTimeout(()=>{ panel.querySelectorAll('.pd-scroll-name').forEach(webMarqueeIfCut); pdFadeExtraTags(panel); }, 0);
  }
  // A click anywhere on the card that isn't a day, a button or a menu closes
  // the chosen day
  box.addEventListener('click', ev=>{
    if(!sel || selecting) return;
    const t = ev.target;
    if(!t || !t.isConnected) return;
    if(t.closest('[data-cal-day],[data-cal-panel],button,select,input,label,a')) return;
    sel = ''; draw();
  });
  // One customer's filter clean to another status: not sent (held off the
  // app), in the app, or done
  function setCleanStatus(gid, cid, want){
    const g = filterGroups.find(x => x && x.id === gid); if(!g) return;
    const c = custOf(cid);
    const mine = ()=> (lsGet('scheduledFilterCleans') || []);
    const ours = sc => sc && !sc.reopened && sc.groupId === g.id && sc.customerId === cid && (!g.date || sc.date === g.date);
    // A finished one taken out of done (Oct 19): it stays as it is, in their
    // Jobs, marked reopened; a fresh clean goes out in its place, as Reservice
    const reopenDone = ()=>{ const list = mine(); let n = 0; list.forEach(sc => { if(ours(sc) && sc.status === 'done'){ sc.reopened = true; n++; } }); if(n) lsSet('scheduledFilterCleans', list); };
    g.custHold = g.custHold || {};
    if(want === ''){
      reopenDone();
      lsSet('scheduledFilterCleans', mine().filter(sc => !(ours(sc) && sc.status !== 'done')));
      if(g.finalized) g.custHold[cid] = true;
    } else {
      if(want === 'app') reopenDone();
      if(!g.finalized){
        const blockers = filterGroupBlockers(g);
        if(blockers.length){ showToast((g.name || 'This group') + ' needs ' + blockers.join(', ') + ' first'); draw(); return; }
        // Sent on its own: everyone else in the group stays not sent
        fgLiveIds(g).forEach(id => { if(id !== cid) g.custHold[id] = true; });
        scheduleFilterGroup(g);
      }
      delete g.custHold[cid];
      saveFilterGroups();   // puts their clean on the app
      if(want === 'done'){
        const list = mine();
        let marked = 0;
        list.filter(ours).forEach(r=>{ if(r.status !== 'done'){ r.status = 'done'; r.doneAt = new Date().toISOString(); r.doneBy = 'office'; marked++; } });
        if(marked) lsSet('scheduledFilterCleans', list);
      }
    }
    saveFilterGroups(); renderFilterGroups(); draw();
    showToast((c ? displayName(c.name) : 'Customer') + ': ' + (want === 'done' ? 'done' : want === 'app' ? 'in the app' : 'not in app'));
  }
  // One customer's drain to another status: not sent (off the app), in the app
  // (sent to their technician, or back to not done), or done
  function setDrainStatus(entryId, want, quiet){
    const all = pdCal();
    const e = all.find(x => x.id === entryId); if(!e) return;
    const c = custOf(e.customerId); if(!c) return;
    let recs = pdScheduled();
    pdEntryNormalize(e);
    e.pushed = e.pushed || {};
    // A finished drain taken out of done (Oct 19): its record stays, in their
    // Jobs and drain history, marked reopened; a fresh one goes out in its place
    const reopenDone = ()=> Object.keys(e.pushed).forEach(k=>{
      const r = recs.find(x => x.id === e.pushed[k]);
      if(r && r.status === 'done'){ r.reopened = true; delete e.pushed[k]; }
    });
    if(want === ''){
      reopenDone();
      const ids = new Set(Object.values(e.pushed));
      recs = recs.filter(x => !ids.has(x.id));
      e.pushed = {};
    } else {
      if(want === 'app') reopenDone();
      const tech = e.technicianId || c.technicianId || '';
      if(!tech){ showToast('Give ' + displayName(c.name) + ' a technician first'); draw(); return; }
      const order = all.filter(x => x.date === e.date).findIndex(x => x.id === e.id);
      pdEntryKinds(e).forEach(k=>{
        let r = e.pushed[k] ? recs.find(x => x.id === e.pushed[k]) : null;
        if(!r){
          r = {id: 'pd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), calendarId: e.id, customerId: e.customerId, status: 'scheduled'};
          recs.push(r);
          e.pushed[k] = r.id;
        }
        r.date = e.date; r.technicianId = tech; r.bodyKind = pdBodyCategory(c, k); r.bodyKey = k; r.bodyName = pdBodyLabel(c, k); r.order = Math.max(0, order);
        r.photoRequired = pdCustPhoto(c) && e.photoRequired !== false;   // the customer's Drains settings (Oct 19)
        r.emailCustomer = pdCustEmail(c) && e.emailCustomer !== false;
        if(typeof e.placeAfter === 'string') r.placeAfter = e.placeAfter; else delete r.placeAfter;   // where in the route (Nov 2)
        if(want === 'done'){
          if(r.status !== 'done'){ r.status = 'done'; r.doneAt = new Date().toISOString(); r.doneBy = 'office'; }
        } else if(r.status === 'done'){
          r.status = 'scheduled'; delete r.doneAt; delete r.doneBy;
        }
      });
      pdApplyExtra(e, recs);
    }
    lsSet('scheduledPoolDrains', recs);
    pdCalSave(all);
    renderPoolDrains();
    if(quiet) return;
    draw();
    showToast(displayName(c.name) + ': ' + (want === 'done' ? 'done' : want === 'app' ? 'in the app' : 'not in app'));
  }
  // A work order visit: done, in the app, or not in app (Oct 19: it stays on
  // the day, held off the technician's route, as a filter clean or drain does).
  // A finished one taken out of done keeps its record, in their Jobs, marked
  // reopened; a fresh copy goes out in its place, as Reservice does.
  const freshId = p => p + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
  function setJobStatus(jobId, want){
    const list = woJobs();
    let j = list.find(x => x && x.id === jobId); if(!j) { draw(); return; }
    const c = custOf(j.customerId);
    if(want !== 'done' && j.status === 'done'){
      j.reopened = true;
      const copy = {};
      ['workOrderId', 'workOrderNumber', 'customerId', 'technicianId', 'technicianIds', 'date', 'title', 'lineItems', 'notes',
       'photoRequired', 'videoRequired', 'emailCustomer', 'emailPrices'].forEach(k => { if(j[k] !== undefined) copy[k] = JSON.parse(JSON.stringify(j[k])); });
      copy.id = freshId('woJob_'); copy.status = 'scheduled'; copy.reservice = true;
      list.push(copy);
      j = copy;
    }
    if(want === 'done'){ delete j.held; if(j.status !== 'done'){ j.status = 'done'; j.doneAt = new Date().toISOString(); j.doneBy = 'office'; } }
    else if(want === '') j.held = true;
    else delete j.held;
    lsSet('scheduledWorkOrders', list);
    try{ renderWorkOrderHistory(); }catch(e){ weirProblem('openWorkCalendar', e); }
    draw();
    showToast((c ? displayName(c.name) : 'Work order') + ': ' + (want === 'done' ? 'done' : want === 'app' ? 'in the app' : 'not in app'));
  }
  // A task: done, in the app, or not in app (stays on the day, off the route);
  // a finished one taken out of done the same way as a work order
  function setTaskStatus(taskId, want){
    let t = (tasks || []).find(x => x && x.id === taskId); if(!t){ draw(); return; }
    if(want !== 'done' && t.done){
      t.reopened = true;
      const copy = {};
      ['title', 'details', 'technicianId', 'date', 'customerIds', 'customerId', 'everyWeeks', 'everyDays', 'seriesId', 'taskGroupId',
       'photoRequired', 'videoRequired'].forEach(k => { if(t[k] !== undefined) copy[k] = JSON.parse(JSON.stringify(t[k])); });
      copy.id = freshId('task_'); copy.done = false; copy.createdAt = new Date().toISOString();
      tasks.push(copy);
      t = copy;
    }
    if(want === 'done'){ delete t.held; if(!t.done) Object.assign(t, {done: true, doneAt: new Date().toISOString(), doneBy: 'office'}); }
    else if(want === '') t.held = true;
    else delete t.held;
    saveTasks();
    try{ renderTaskList(); }catch(e){ weirProblem('openWorkCalendar', e); }
    draw();
    showToast((t.title || (calIsRefill(t) ? 'Clean & refill' : 'Task')) + ': ' + (want === 'done' ? 'done' : want === 'app' ? 'in the app' : 'not in app'));
  }
  // The picked days' filter cleans and drains to the app
  function pushDays(days){
    const byDay = onDays();
    let cleans = 0, blocked = 0;
    days.forEach(day=>{
      ((byDay[day] || {}).fc || []).forEach(g=>{
        if(g.finalized) return;
        if(filterGroupBlockers(g).length){ blocked++; return; }
        g.custHold = {};   // a push sends everyone in the group
        scheduleFilterGroup(g);
        cleans += fgLiveIds(g).length;
      });
    });
    saveFilterGroups();
    renderFilterGroups();
    const all = pdCal();
    const recs = pdScheduled();
    let drains = 0, noTech = 0;
    const shown = new Set(days.reduce((a, d) => a.concat(((byDay[d] || {}).pd || []).map(e => e.id)), []));
    days.forEach(day=>{
      all.filter(e => e.date === day && custOf(e.customerId)).forEach((e, i)=>{
        if(!shown.has(e.id)) return;   // another technician's, when one is chosen
        const c = custOf(e.customerId);
        const tech = e.technicianId || c.technicianId || '';
        if(!tech){ noTech++; return; }
        // One job in the app for each body of water
        pdEntryNormalize(e);
        e.pushed = e.pushed || {};
        pdEntryKinds(e).forEach(k=>{
          let r = e.pushed[k] ? recs.find(x => x.id === e.pushed[k]) : null;
          if(r && r.status === 'done') return;
          if(!r){
            r = {id: 'pd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), calendarId: e.id, customerId: e.customerId, status: 'scheduled'};
            recs.push(r);
            e.pushed[k] = r.id;
          }
          r.date = day; r.technicianId = tech; r.bodyKind = pdBodyCategory(c, k); r.bodyKey = k; r.bodyName = pdBodyLabel(c, k); r.order = i;
          r.photoRequired = pdCustPhoto(c) && e.photoRequired !== false;   // the customer's Drains settings (Oct 19)
          r.emailCustomer = pdCustEmail(c) && e.emailCustomer !== false;
          if(typeof e.placeAfter === 'string') r.placeAfter = e.placeAfter; else delete r.placeAfter;   // where in the route (Nov 2)
          drains++;
        });
        // Extra work on the first of them still to do
        pdApplyExtra(e, recs);
      });
    });
    lsSet('scheduledPoolDrains', recs);
    pdCalSave(all);
    renderPoolDrains();
    selecting = false; picked.clear();
    draw();
    const sent = [];
    if(cleans) sent.push(cleans + (cleans === 1 ? ' filter clean' : ' filter cleans'));
    if(drains) sent.push(drains + (drains === 1 ? ' drain' : ' drains'));
    const left = [];
    if(blocked) left.push(blocked + (blocked === 1 ? ' group' : ' groups') + ' left out (no technician)');
    if(noTech) left.push(noTech + (noTech === 1 ? ' drain' : ' drains') + ' left out with no technician');
    showToast((sent.length ? sent.join(' and ') : 'Nothing') + ' sent to the app' + (left.length ? ' · ' + left.join(' · ') : ''));
  }
  // Redrawn when anything on it changes; the month is kept for next time
  let drawing = false;
  const drawKeep = ()=>{ if(drawing) return; drawing = true; try{ host._month = month; draw(); } finally { drawing = false; } };
  host._refresh = drawKeep;
  drawKeep();
}

// The calendar redrawn if it's showing (called wherever its lists change)
function wcalRefresh(){
  try{ const h = document.getElementById('wcCalendarCard'); if(h && h._refresh && h.offsetParent) h._refresh(); }catch(e){}
}

// + Work order and + Task from a day (Oct 18): WorkCenter's own Work Order or
// Task form in a window of its own, the day already filled in. Finalize or Add
// to route puts it on the day; Cancel or a click outside closes it unsaved.
function wcalOpenForm(kind, iso, onSaved, preset){
  const isTask = kind === 'Task';
  const typeSel = document.getElementById('wcType');
  const formCard = document.getElementById('wcQuotesSection');
  if(!typeSel || !formCard) return;
  const prevType = typeSel.value;
  const prevView = wcView;
  const home = formCard.parentNode, homeNext = formCard.nextSibling;
  const prevCss = formCard.style.cssText;
  // Found before the form leaves the page: getElementById can't see it while
  // it's in a window not yet on the page
  const saveBtn = document.getElementById(isTask ? 'btnSaveTask' : 'btnSendWorkOrder');
  // The form, blank, as that kind
  typeSel.value = kind;
  wcView = 'main';
  if(isTask) clearTaskForm(); else resetWorkOrderForm();
  applyWorkOrderType();
  document.getElementById(isTask ? 'taskDate' : 'wcDate').value = iso;
  // A Clean & refill job (Nov 9): a task named so, which the app shows as one
  if(isTask && preset && preset.title){ const tt = document.getElementById('taskTitle'); if(tt) tt.value = preset.title; }
  // Into the window: no tabs above it, no Clear or Customize email below
  const hidden = [];
  const hide = id=>{ const el = document.getElementById(id); if(el){ hidden.push([el, el.style.display]); el.style.display = 'none'; } };
  ['wcFormHeading', 'wcTypeToggle', 'wcViewControl', 'wcTaskHeading', 'btnCustomizeQuoteEmail', 'btnClearWorkOrder', 'btnClearTask',
   'wcQuoteNumber'].forEach(hide);   // the number is on the heading line here (Dec 7)
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const panel = document.createElement('div');
  panel.className = 'confirm-box';
  // The heading stays at the top and the buttons at the bottom; only the form
  // between them scrolls, so the buttons can be pressed at any time (Dec 7)
  panel.style.cssText = 'max-width:640px;width:100%;max-height:88vh;overflow:hidden;text-align:left;padding:20px;'
    + 'display:flex;flex-direction:column;';
  const h = document.createElement('h3');
  h.style.cssText = 'font-size:16px;margin:0 0 16px;flex:0 0 auto;display:flex;align-items:baseline;justify-content:space-between;gap:12px;';
  const hText = document.createElement('span');
  hText.textContent = isTask ? (preset && preset.heading ? preset.heading : 'New task') : 'New work order';
  h.appendChild(hText);
  // The number it will be given, on the same line, over on the right (Dec 7)
  if(!isTask){
    const num = document.createElement('span');
    num.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:13px;font-weight:600;color:var(--muted);flex:0 0 auto;white-space:nowrap;";
    const shown = document.getElementById('wcQuoteNumber');
    const already = shown ? String(shown.textContent || '').trim() : '';
    try{ num.textContent = already || ('#' + quoteNumberText(nextWorkOrderNumber())); }catch(e){ num.textContent = already; }
    num.title = 'The number this work order will be given';
    h.appendChild(num);
  }
  panel.appendChild(h);
  overlay.appendChild(panel);
  document.body.appendChild(overlay);
  // A little room on every side, so a focused box's green edge isn't cut off by the window (Nov 9)
  formCard.style.cssText = 'display:block;border:none;padding:6px 5px 8px;margin:0;box-shadow:none;background:transparent;';
  const scrollPart = document.createElement('div');
  scrollPart.style.cssText = 'flex:1 1 auto;overflow-y:auto;min-height:0;margin:0 -20px;padding:0 20px;';
  panel.appendChild(scrollPart);
  scrollPart.appendChild(formCard);
  // Cancel at the end of the form's own buttons
  const cancel = document.createElement('button');
  cancel.type = 'button';
  cancel.className = 'btn btn-ghost';
  cancel.style.cssText = 'width:auto;';
  cancel.textContent = 'Cancel';
  const btnRow = saveBtn.parentNode;
  btnRow.appendChild(cancel);
  // The form's own button row comes out of the scrolling part and sits at the
  // bottom of the window; put back exactly where it was when this closes
  const rowHome = btnRow.parentNode, rowNext = btnRow.nextSibling, rowCss = btnRow.style.cssText;
  btnRow.style.cssText = rowCss + ';flex:0 0 auto;margin:0;padding-top:14px;border-top:1px solid var(--line);background:#fff;';
  panel.appendChild(btnRow);
  // Saved: a new visit or task appears, and the window closes
  const count = ()=> isTask ? (tasks || []).length : (lsGet('scheduledWorkOrders') || []).length;
  let before = 0;
  const onBefore = ()=>{ before = count(); };
  const onAfter = ()=>{ setTimeout(()=>{ if(overlay.isConnected && count() > before){ close(); if(onSaved) onSaved(); } }, 0); };
  saveBtn.addEventListener('click', onBefore, true);
  saveBtn.addEventListener('click', onAfter);
  let closed = false;
  function close(){
    if(closed) return;
    closed = true;
    saveBtn.removeEventListener('click', onBefore, true);
    saveBtn.removeEventListener('click', onAfter);
    cancel.remove();
    btnRow.style.cssText = rowCss;
    if(rowNext && rowNext.parentNode === rowHome) rowHome.insertBefore(btnRow, rowNext); else rowHome.appendChild(btnRow);
    if(isTask) clearTaskForm(); else resetWorkOrderForm();
    hidden.forEach(([el, d]) => { el.style.display = d; });
    formCard.style.cssText = prevCss;
    if(homeNext && homeNext.parentNode === home) home.insertBefore(formCard, homeNext); else home.appendChild(formCard);
    typeSel.value = prevType;
    wcView = prevView;
    // On the Work orders and quotes tab the form shows as it was
    if(workCenterMode === 'quotes') applyWorkOrderType();
    else formCard.style.display = 'none';
    overlay.remove();
  }
  // A click outside presses Cancel, as in every window
  cancel.addEventListener('click', close);
}

function loadDrainEmail(kind){
  const saved = lsGet(DRAIN_EMAIL_KEYS[kind]);
  if(saved && saved.body) return saved;
  return Object.assign({}, DRAIN_EMAIL_DEFAULTS[kind]);
}

function fillDrainEmail(text, vals){
  return String(text || '')
    .split('{body}').join(vals.body || '')
    .split('{due}').join(vals.due || '')
    .split('{date}').join(vals.date || '')
    .split('{company}').join(companyName());
}

// A body of water as it reads in a sentence: "pool", "spa", "fountain"
function pdBodyWord(c, key){
  const b = pdBodies(c).find(x => x.key === key);
  const word = (b && b.label) || ({pool: 'Pool', spa: 'Spa', fountain: 'Fountain', extra: 'Extra body'}[key] || 'Pool');
  return String(word).toLowerCase();
}

function pdMonthYear(iso){
  return new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
}

function pdLongDate(iso){
  return new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
}

function openDrainEmailEditor(kind){
  // Opened from the drain email window (200): sits just above it, as the
  // filter clean editor does, and below any confirmation (300)
  const t = loadDrainEmail(kind);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,46,0.45);'
    + 'display:flex;align-items:center;justify-content:center;z-index:210;padding:18px;';
  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;border-radius:14px;padding:20px;max-width:560px;width:100%;max-height:86vh;overflow-y:auto;';
  card.innerHTML = kind === 'soon'
    ? '<h2 style="margin:0 0 6px;">Edit the drain coming up email</h2>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">Write <strong>{due}</strong> where the month it’s due should go, '
      + '<strong>{body}</strong> for the body of water, and <strong>{company}</strong> for your company name. If a customer has several bodies ticked, '
      + '{body} becomes all of them (“pool and spa”) and {due} lists each one’s month.</p>'
    : '<h2 style="margin:0 0 6px;">Edit the drain scheduled email</h2>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">Write <strong>{date}</strong> where their scheduled day should go, '
      + '<strong>{body}</strong> for the body of water, and <strong>{company}</strong> for your company name. If a customer has several bodies ticked '
      + 'or is on several days, {body} and {date} list them all in one sentence.</p>';
  const subWrap = document.createElement('div');
  subWrap.className = 'field';
  subWrap.innerHTML = '<label>Subject</label>';
  const sub = document.createElement('input');
  sub.value = t.subject;
  subWrap.appendChild(sub);
  card.appendChild(subWrap);
  const bodyWrap = document.createElement('div');
  bodyWrap.className = 'field';
  bodyWrap.innerHTML = '<label>Message</label>';
  const body = document.createElement('textarea');
  body.rows = 14;
  body.style.minHeight = '240px';
  body.value = t.body;
  bodyWrap.appendChild(body);
  card.appendChild(bodyWrap);
  const row = document.createElement('div');
  row.className = 'btn-row';
  row.style.marginTop = '16px';
  const mk = (txt, cls) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.style.width = 'auto'; b.textContent = txt; row.appendChild(b); return b; };
  const save = mk('Save', 'btn-primary'), reset = mk('Reset to default', 'btn-ghost'), cancel = mk('Cancel', 'btn-ghost');
  card.appendChild(row);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  cancel.addEventListener('click', close);
  reset.addEventListener('click', ()=>{ sub.value = DRAIN_EMAIL_DEFAULTS[kind].subject; body.value = DRAIN_EMAIL_DEFAULTS[kind].body; });
  save.addEventListener('click', ()=>{
    if(!body.value.trim()){ showToast('The message cannot be empty'); return; }
    const need = kind === 'soon' ? '{due}' : '{date}';
    if(body.value.indexOf(need) === -1){
      showToast('Keep ' + need + ' somewhere in the message, or nobody is told when');
      return;
    }
    lsSet(DRAIN_EMAIL_KEYS[kind], {subject: sub.value.trim(), body: body.value});
    close();
    showToast('Email saved');
  });
}

function openDrainEmail(){
  let tab = 'soon';
  const hasEmail = c => !!(c && (c.email || '').trim());
  const custOf = id => customers.find(c => c.id === id);
  // Coming up: customer → the bodies ticked for them
  const soonPick = new Map();
  const soonOpen = new Set();
  // Scheduled: calendar lines ticked, and the month and day on screen
  const schedPick = new Set();
  let calMonth = pdToday().slice(0, 7);
  let calDay = '';

  const active = customers.filter(c => c && c.active !== false && !c.deleted && !c.oneTime);
  const byBucket = {overdue: [], soon: [], never: [], later: []};
  active.forEach(c => { let b; try{ b = pdBucket(c); }catch(e){ b = 'never'; } if(byBucket[b]) byBucket[b].push(c); });
  const byDue = (a, b) => pdDue(a).localeCompare(pdDue(b));
  const byName = (a, b) => sortKeyName(a.name).localeCompare(sortKeyName(b.name));
  // A–Z, as on the Drains page (Oct 13)
  Object.keys(byBucket).forEach(k => byBucket[k].sort(byName));
  const soonEdge = pdAddMonths(pdToday(), DRAIN_SOON_MONTHS);
  // Ticking a customer ticks the bodies that are due (or every body if none is)
  const defaultBodies = c=>{
    const keys = pdBodies(c).map(b => b.key);
    const due = keys.filter(k => { const d = pdDue(c, k); return d && d <= soonEdge; });
    return new Set(due.length ? due : keys);
  };
  const bodyTone = (c, k)=>{
    const d = pdDue(c, k);
    if(!d) return 'var(--muted)';
    if(d < pdToday()) return 'var(--rust)';
    return d <= soonEdge ? 'var(--gold)' : 'var(--green)';
  };
  const bodyDueText = (c, k)=>{ const d = pdDue(c, k); return d ? 'Due ' + pdDate(d).replace(/^\w+ \d+, /, m => m) : 'No drain on record'; };

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  // The same size as the Schedule drains calendar (Oct 11)
  box.style.cssText = 'max-width:980px;width:100%;max-height:92vh;display:flex;flex-direction:column;';
  overlay.style.zIndex = '200';   // its Edit email window opens above it (Oct 11)
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };

  // Who gets an email, and for what
  function soonPeople(){
    return Array.from(soonPick.entries()).map(([cid, set]) => ({c: custOf(cid), bodies: Array.from(set)}))
      .filter(p => p.c && hasEmail(p.c) && p.bodies.length);
  }
  function schedPeople(){
    const by = new Map();
    pdCal().forEach(e=>{
      if(!schedPick.has(e.id)) return;
      const c = custOf(e.customerId);
      if(!c || !hasEmail(c)) return;
      const p = by.get(c.id) || {c, lines: []};
      p.lines.push(e);
      by.set(c.id, p);
    });
    return Array.from(by.values()).map(p => { p.lines.sort((a, b) => a.date.localeCompare(b.date)); return p; });
  }

  function summary(){
    const wrap = document.createElement('div');
    const head = document.createElement('div');
    head.style.cssText = 'font-size:13px;font-weight:700;margin-bottom:8px;';
    let rows = [];
    if(tab === 'soon'){
      const ppl = soonPeople();
      const n = ppl.reduce((s, p) => s + p.bodies.length, 0);
      head.innerHTML = ppl.length ? ppl.length + (ppl.length === 1 ? ' email' : ' emails') + ' will go out <span style="font-size:12px;font-weight:600;color:var(--muted);">· ' + n + (n === 1 ? ' body of water' : ' bodies of water') + '</span>' : 'Nobody ticked yet';
      rows = ppl.sort((a, b) => byName(a.c, b.c)).map(p => [displayName(p.c.name), p.bodies.map(k => '✓ ' + pdBodyWord(p.c, k).replace(/^./, x => x.toUpperCase())).join(' ')]);
    } else {
      const ppl = schedPeople();
      const n = ppl.reduce((s, p) => s + p.lines.length, 0);
      head.innerHTML = ppl.length ? ppl.length + (ppl.length === 1 ? ' email' : ' emails') + ' will go out <span style="font-size:12px;font-weight:600;color:var(--muted);">· ' + n + (n === 1 ? ' body of water' : ' bodies of water') + '</span>' : 'Nobody ticked yet';
      rows = ppl.sort((a, b) => byName(a.c, b.c)).map(p => [displayName(p.c.name), p.lines.map(e => '✓ ' + pdEntryBodies(e).map(k => pdBodyWord(p.c, k).replace(/^./, x => x.toUpperCase())).join(' + ') + ' · ' + pdDate(e.date, true).replace(/, \d{4}$/, '')).join(' ')]);
    }
    wrap.appendChild(head);
    if(rows.length){
      const list = document.createElement('div');
      list.style.cssText = 'border:1px solid var(--line);border-radius:10px;padding:6px 10px;margin-bottom:10px;font-size:12px;background:#FAFCFB;max-height:120px;overflow-y:auto;';
      rows.forEach(([who, what])=>{
        const r = document.createElement('div');
        r.style.cssText = 'display:flex;justify-content:space-between;gap:10px;padding:3px 0;';
        r.innerHTML = '<span></span><span style="color:var(--muted);text-align:right;"></span>';
        r.children[0].textContent = who; r.children[1].textContent = what;
        list.appendChild(r);
      });
      wrap.appendChild(list);
    }
    return wrap;
  }

  function drawSoon(body){
    const list = document.createElement('div');
    list.style.cssText = 'border:1px solid var(--line);border-radius:10px;padding:2px 8px;';
    DRAIN_BUCKETS.filter(b => byBucket[b.key]).forEach(b=>{
      const all = byBucket[b.key];
      const mailable = all.filter(hasEmail);
      const ticked = all.filter(c => soonPick.has(c.id)).length;
      const isOpen = soonOpen.has(b.key) && all.length > 0;
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;gap:8px;padding:10px 4px;font-size:13px;font-weight:700;border-bottom:1px solid var(--line);' + (all.length ? 'cursor:pointer;' : '');
      const hcb = document.createElement('input');
      hcb.type = 'checkbox'; hcb.style.cssText = 'margin:0;width:auto;';
      hcb.disabled = !mailable.length;
      hcb.checked = mailable.length > 0 && mailable.every(c => soonPick.has(c.id));
      hcb.indeterminate = !hcb.checked && mailable.some(c => soonPick.has(c.id));
      hcb.addEventListener('click', e => e.stopPropagation());
      hcb.addEventListener('change', ()=>{
        if(hcb.checked) mailable.forEach(c => { if(!soonPick.has(c.id)) soonPick.set(c.id, defaultBodies(c)); });
        else mailable.forEach(c => soonPick.delete(c.id));
        draw();
      });
      head.appendChild(hcb);
      head.insertAdjacentHTML('beforeend', '<span style="width:9px;height:9px;border-radius:50%;flex-shrink:0;background:' + b.tone + ';"></span><span></span>'
        + '<span style="font-size:12px;font-weight:600;color:var(--muted);">' + (ticked ? ticked + ' of ' + all.length + ' ticked' : all.length) + '</span>'
        // Click to open / Click to close on every list (Nov 1)
        + '<span style="margin-left:auto;display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--muted);white-space:nowrap;">'
        + (isOpen ? 'Click to close' : 'Click to open') + ' <span style="font-size:15px;">' + (isOpen ? '‹' : '›') + '</span></span>');
      head.children[2].textContent = b.label;
      head.style.cursor = 'pointer';
      head.addEventListener('click', ()=>{ if(soonOpen.has(b.key)) soonOpen.delete(b.key); else soonOpen.add(b.key); draw(); });
      list.appendChild(head);
      if(!isOpen) return;
      if(!all.length){
        const none = document.createElement('div');
        none.style.cssText = 'font-size:12.5px;color:var(--muted);padding:4px 10px 10px 38px;';
        none.textContent = 'Nobody in this list right now.';
        list.appendChild(none);
        return;
      }
      all.forEach(c=>{
        const ok = hasEmail(c);
        const lbl = document.createElement('label');
        lbl.className = 'press-row';
        lbl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 6px 8px 26px;border-bottom:1px solid var(--line);font-size:13px;border-radius:6px;' + (ok ? 'cursor:pointer;' : 'opacity:.55;');
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.style.width = 'auto';
        cb.disabled = !ok;
        cb.checked = soonPick.has(c.id);
        cb.addEventListener('change', ()=>{ if(cb.checked) soonPick.set(c.id, defaultBodies(c)); else soonPick.delete(c.id); draw(); });
        lbl.appendChild(cb);
        const txt = document.createElement('span');
        txt.style.cssText = 'min-width:0;flex:1;';
        nameWithAddress(txt, c);
        if(!ok) txt.insertAdjacentHTML('beforeend', '<span style="display:block;font-size:11.5px;color:var(--rust);">No email on file</span>');
        lbl.appendChild(txt);
        const due = document.createElement('span');
        due.style.cssText = 'margin-left:auto;text-align:right;font-size:11.5px;white-space:nowrap;flex-shrink:0;color:' + b.tone + ';';
        if(b.key === 'never') due.textContent = 'No drain on record';
        else {
          const k = pdSoonestBody(c), d = pdDue(c, k);
          due.innerHTML = '<b style="display:block;font-size:12px;"></b><span></span>';
          due.children[0].textContent = 'Due ' + pdMonthYear(d).replace(/^(\w{3})\w*/, '$1');
          due.children[1].textContent = pdSpan(d) + ' · ' + pdBodyWord(c, k).replace(/^./, x => x.toUpperCase());
        }
        lbl.appendChild(due);
        list.appendChild(lbl);
        // More than one body of water: a tick for each, under their name
        const bodies = pdBodies(c);
        if(ok && bodies.length > 1){
          bodies.forEach(bd=>{
            const bl = document.createElement('label');
            bl.className = 'press-row';
            bl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:6px 6px 6px 52px;border-bottom:1px solid var(--line);font-size:12.5px;border-radius:6px;cursor:pointer;';
            const bcb = document.createElement('input');
            bcb.type = 'checkbox'; bcb.style.width = 'auto';
            bcb.checked = !!(soonPick.get(c.id) && soonPick.get(c.id).has(bd.key));
            bcb.addEventListener('change', ()=>{
              const set = soonPick.get(c.id) || new Set();
              if(bcb.checked) set.add(bd.key); else set.delete(bd.key);
              if(set.size) soonPick.set(c.id, set); else soonPick.delete(c.id);
              draw();
            });
            bl.appendChild(bcb);
            const bn = document.createElement('span');
            bn.style.flex = '1';
            bn.textContent = bd.label || pdBodyWord(c, bd.key);
            bl.appendChild(bn);
            const bdue = document.createElement('span');
            bdue.style.cssText = 'font-size:11.5px;white-space:nowrap;color:' + bodyTone(c, bd.key) + ';';
            const d = pdDue(c, bd.key);
            bdue.textContent = d ? 'Due ' + pdMonthYear(d).replace(/^(\w{3})\w*/, '$1') + ' · ' + pdSpan(d) : 'No drain on record';
            bl.appendChild(bdue);
            list.appendChild(bl);
          });
        }
      });
    });
    body.appendChild(list);
    body.insertAdjacentHTML('beforeend', '<p style="font-size:11.5px;color:var(--muted);margin:8px 0 0;">The box on a heading ticks or unticks everyone in it; clicking the rest of the heading opens its customers. A customer with more than one body of water has a tick for each — the email only mentions the ones ticked.</p>');
  }

  function drawSched(body){
    const cal = pdCal().filter(e => custOf(e.customerId));
    const [yy, mm] = calMonth.split('-').map(Number);
    const inMonth = cal.filter(e => e.date.slice(0, 7) === calMonth);
    const mailOk = e => hasEmail(custOf(e.customerId));
    const top = document.createElement('div');
    top.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:10px;flex-wrap:wrap;';
    const nb = t => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-ghost'; b.style.cssText = 'width:30px;flex:0 0 auto;padding:4px 0;'; b.textContent = t; return b; };
    const prev = nb('‹'), next = nb('›');
    const lab = document.createElement('b');
    lab.style.cssText = 'min-width:130px;text-align:center;font-size:14px;';
    lab.textContent = new Date(yy, mm - 1, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
    prev.addEventListener('click', ()=>{ const d = new Date(yy, mm - 2, 1); calMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); calDay = ''; draw(); });
    next.addEventListener('click', ()=>{ const d = new Date(yy, mm, 1); calMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); calDay = ''; draw(); });
    top.appendChild(prev); top.appendChild(lab); top.appendChild(next);
    // Whole month
    const ml = document.createElement('label');
    ml.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;margin:0 0 0 6px;cursor:pointer;';
    const mcb = document.createElement('input');
    mcb.type = 'checkbox'; mcb.style.cssText = 'margin:0;width:auto;';
    const mOk = inMonth.filter(mailOk);
    mcb.disabled = !mOk.length;
    mcb.checked = mOk.length > 0 && mOk.every(e => schedPick.has(e.id));
    mcb.indeterminate = !mcb.checked && mOk.some(e => schedPick.has(e.id));
    mcb.addEventListener('change', ()=>{ mOk.forEach(e => { if(mcb.checked) schedPick.add(e.id); else schedPick.delete(e.id); }); draw(); });
    ml.appendChild(mcb);
    ml.appendChild(document.createTextNode('Whole month (' + inMonth.length + (inMonth.length === 1 ? ' drain)' : ' drains)')));
    top.appendChild(ml);
    body.appendChild(top);

    const grid = document.createElement('div');
    grid.style.cssText = 'display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:4px;';
    ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].forEach(d => grid.insertAdjacentHTML('beforeend', '<div style="font-size:10.5px;font-weight:700;color:var(--muted);text-align:center;padding:2px 0;">' + d + '</div>'));
    const first = new Date(yy, mm - 1, 1).getDay(), daysIn = new Date(yy, mm, 0).getDate();
    for(let i = 0; i < first; i++) grid.appendChild(document.createElement('div'));
    for(let d = 1; d <= daysIn; d++){
      const iso = calMonth + '-' + String(d).padStart(2, '0');
      const ents = inMonth.filter(e => e.date === iso);
      const ok = ents.filter(mailOk);
      const all = ok.length > 0 && ok.every(e => schedPick.has(e.id));
      const some = !all && ok.some(e => schedPick.has(e.id));
      const cell = document.createElement('div');
      cell.style.cssText = 'min-height:84px;min-width:0;border:1px solid ' + (all ? '#9FCFC9' : some ? '#BFDCD8' : 'var(--line)') + ';border-radius:8px;padding:4px 5px;font-size:11px;position:relative;'
        + 'background:' + (all ? '#DCEFEC' : some ? '#F1F8F7' : '#fff') + ';' + (ents.length ? 'cursor:pointer;' : 'color:var(--muted);')
        + (calDay === iso ? 'outline:2px solid var(--teal-deep);' : '');
      cell.innerHTML = '<b style="font-size:11.5px;">' + d + '</b>';
      if(ents.length){
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.style.cssText = 'position:absolute;top:4px;right:4px;margin:0;width:auto;';
        cb.disabled = !ok.length;
        cb.checked = all; cb.indeterminate = some;
        cb.title = 'Tick everyone this day';
        cb.addEventListener('click', e => e.stopPropagation());
        cb.addEventListener('change', ()=>{ ok.forEach(e => { if(cb.checked) schedPick.add(e.id); else schedPick.delete(e.id); }); draw(); });
        cell.appendChild(cb);
        cell.insertAdjacentHTML('beforeend', '<span style="display:block;margin-top:4px;font-size:10.5px;font-weight:700;color:#1F5E86;background:#E4F0F8;border-radius:5px;padding:1px 4px;">'
          + ents.length + (ents.length === 1 ? ' drain' : ' drains') + '</span>');
        const n = ents.filter(e => schedPick.has(e.id)).length;
        if(some) cell.insertAdjacentHTML('beforeend', '<span style="font-size:10px;color:var(--muted);">' + n + ' ticked</span>');
        cell.addEventListener('click', ()=>{ calDay = calDay === iso ? '' : iso; draw(); });
      }
      grid.appendChild(cell);
    }
    body.appendChild(grid);

    if(calDay && calDay.slice(0, 7) === calMonth){
      const ents = inMonth.filter(e => e.date === calDay)
        .sort((a, b) => byName(custOf(a.customerId), custOf(b.customerId)));
      const panel = document.createElement('div');
      panel.style.cssText = 'border:1px solid var(--line);border-radius:10px;padding:8px 10px;margin-top:10px;';
      const n = ents.filter(e => schedPick.has(e.id)).length;
      panel.innerHTML = '<div style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:700;margin-bottom:4px;"><span></span><span style="font-size:12px;font-weight:600;color:var(--muted);"></span></div>';
      panel.firstChild.children[0].textContent = pdDate(calDay, true);
      panel.firstChild.children[1].textContent = n + ' of ' + ents.length + ' ticked';
      ents.forEach(e=>{
        const c = custOf(e.customerId), ok = hasEmail(c);
        const lbl = document.createElement('label');
        lbl.className = 'press-row';
        lbl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:7px 4px;border-top:1px solid var(--line);font-size:13px;border-radius:6px;' + (ok ? 'cursor:pointer;' : 'opacity:.55;');
        const cb = document.createElement('input');
        cb.type = 'checkbox'; cb.style.width = 'auto';
        cb.disabled = !ok;
        cb.checked = schedPick.has(e.id);
        cb.addEventListener('change', ()=>{ if(cb.checked) schedPick.add(e.id); else schedPick.delete(e.id); draw(); });
        lbl.appendChild(cb);
        const txt = document.createElement('span');
        txt.style.cssText = 'min-width:0;flex:1;';
        nameWithAddress(txt, c);
        if(!ok) txt.insertAdjacentHTML('beforeend', '<span style="display:block;font-size:11.5px;color:var(--rust);">No email on file</span>');
        lbl.appendChild(txt);
        const bk = document.createElement('span');
        bk.style.cssText = 'font-size:11.5px;color:var(--muted);white-space:nowrap;';
        bk.textContent = pdEntryBodies(e).map(k => pdBodyLabel(c, k)).join(' + ');
        lbl.appendChild(bk);
        panel.appendChild(lbl);
      });
      body.appendChild(panel);
    }
    body.insertAdjacentHTML('beforeend', '<p style="font-size:11.5px;color:var(--muted);margin:8px 0 0;">The box on a day ticks everyone that day; clicking the day shows its customers below to tick one by one. Whole month ticks every drain in the month on screen.</p>');
  }

  function draw(){
    const keepScroll = scroller ? scroller.scrollTop : 0;
    box.innerHTML = '';
    box.insertAdjacentHTML('beforeend', '<h3 style="font-size:16px;margin:0 0 8px;">Email about pool drains</h3>');
    const tabs = document.createElement('div');
    tabs.style.cssText = 'display:flex;gap:6px;margin-bottom:10px;';
    [['soon', 'Drain coming up'], ['sched', 'Drain scheduled']].forEach(([k, t])=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-ghost';
      b.style.cssText = 'width:auto;flex:0 0 auto;padding:6px 12px;font-size:12.5px;font-weight:700;'
        + (tab === k ? 'background:var(--teal-pale);color:var(--ink);border-color:#BFDCD8;' : 'color:var(--muted);');
      b.textContent = t;
      b.addEventListener('click', ()=>{ tab = k; draw(); });
      tabs.appendChild(b);
    });
    box.appendChild(tabs);
    box.insertAdjacentHTML('beforeend', '<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px;">'
      + (tab === 'soon' ? 'Each customer gets one email with their own due date and body of water.' : 'Each customer is told the day they’re on in the drain calendar.') + '</p>');
    box.appendChild(summary());
    scroller = document.createElement('div');
    scroller.style.cssText = 'flex:1;overflow-y:auto;min-height:0;';
    if(tab === 'soon') drawSoon(scroller); else drawSched(scroller);
    box.appendChild(scroller);
    const row = document.createElement('div');
    row.className = 'btn-row';
    row.style.marginTop = '14px';
    const mk = (txt, cls) => { const b = document.createElement('button'); b.className = 'btn ' + cls; b.style.width = 'auto'; b.textContent = txt; row.appendChild(b); return b; };
    const go = mk('Send emails', 'btn-primary'), edit = mk('Edit email', 'btn-ghost'), cancel = mk('Cancel', 'btn-ghost');
    edit.addEventListener('click', ()=> openDrainEmailEditor(tab));
    cancel.addEventListener('click', close);
    go.addEventListener('click', ()=> send(go));
    box.appendChild(row);
    scroller.scrollTop = keepScroll;
  }
  let scroller = null;

  async function send(go){
    const t = loadDrainEmail(tab);
    let jobs;
    if(tab === 'soon'){
      jobs = soonPeople().map(p=>{
        const words = p.bodies.map(k => pdBodyWord(p.c, k));
        const dues = p.bodies.map(k => { const d = pdDue(p.c, k); return (!d || d < pdToday()) ? 'now' : pdMonthYear(d); });
        const same = dues.every(x => x === dues[0]);
        return {c: p.c, vals: {body: joinDates(words), due: same ? dues[0] : joinDates(dues.map((d, i) => d + ' (' + words[i] + ')'))}};
      });
    } else {
      jobs = schedPeople().map(p=>{
        const words = [], dates = [];
        p.lines.forEach(e => pdEntryBodies(e).forEach(k=>{ const w = pdBodyWord(p.c, k); if(words.indexOf(w) === -1) words.push(w); }));
        const days = Array.from(new Set(p.lines.map(e => e.date)));
        let date;
        if(days.length === 1 || words.length === 1) date = joinDates(days.map(pdLongDate));
        else date = joinDates(p.lines.map(e => pdLongDate(e.date) + ' (' + joinDates(pdEntryBodies(e).map(k => pdBodyWord(p.c, k))) + ')'));
        return {c: p.c, vals: {body: joinDates(words), date}};
      });
    }
    if(!jobs.length){ showToast('Tick at least one customer first'); return; }
    if(!accountEmail()){ showToast('Add your business email on the Account page first'); return; }
    go.disabled = true;
    go.textContent = 'Sending…';
    let sent = 0, failed = 0;
    for(const j of jobs){
      const ok = await sendCustomerEmail(customerEmailTo(j.c), fillDrainEmail(t.subject, j.vals), fillDrainEmail(t.body, j.vals), j.c, 'Pool drain email');
      if(ok) sent++; else failed++;
    }
    close();
    showToast(sent + ' email' + (sent === 1 ? '' : 's') + ' sent' + (failed ? '  ·  ' + failed + ' failed' : ''));
  }

  draw();
}

function pdImportDate(raw){
  const t = String(raw || '').trim();
  if(!t) return '';
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if(m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
  // Two-digit years later than next year are last century: 6/98 is 1998 (Oct 25)
  const yr = y => { if(y.length > 2) return Number(y); const n = 2000 + Number(y); return n > new Date().getFullYear() + 1 ? n - 100 : n; };
  const ok = (y, mo, d) => mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y >= 1950 && y <= 2100;
  // Month / day / year
  m = t.match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2}|\d{4})\b/);
  if(m){
    const y = yr(m[3]), mo = Number(m[1]), d = Number(m[2]);
    if(!ok(y, mo, d)) return '';
    const last = new Date(y, mo, 0).getDate();
    return y + '-' + String(mo).padStart(2, '0') + '-' + String(Math.min(d, last)).padStart(2, '0');
  }
  // Two numbers: month / year
  m = t.match(/^(\d{1,2})[\/\-.](\d{2}|\d{4})$/);
  if(m){
    const y = yr(m[2]), mo = Number(m[1]);
    if(!ok(y, mo, 1)) return '';
    return y + '-' + String(mo).padStart(2, '0') + '-01';
  }
  // Words: "June 2024", "Jun 5, 2024"
  const d = new Date(t);
  if(!isNaN(d) && /[a-z]/i.test(t) && /\d{4}/.test(t)){
    const y = d.getFullYear();
    if(y >= 1950 && y <= 2100) return y + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  return '';
}

// Every drain date in one cell (Oct 25): "12/23, 6/20, 4/16". A year after a
// comma belongs to the date before it ("Jun 5, 2024").
function pdImportDates(raw){
  const parts = String(raw || '').split(/\s*[,;]\s*/).filter(Boolean);
  const out = [];
  parts.forEach(p=>{ if(/^\d{4}$/.test(p) && out.length) out[out.length - 1] += ', ' + p; else out.push(p); });
  return out;
}

function pdImportNameKey(n){ return String(n || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }

function pdImportFindCustomer(name, address){
  const k = pdImportNameKey(name);
  if(!k) return null;
  // "Ana Rivera", "Rivera, Ana" and "Rivera Ana" all find the same customer
  const flipped = String(name).indexOf(',') !== -1
    ? pdImportNameKey(String(name).split(',').slice(1).join(' ') + ' ' + String(name).split(',')[0]) : '';
  const live = customers.filter(c => c && !c.deleted);
  let hits = live.filter(c => pdImportNameKey(c.name) === k || (flipped && pdImportNameKey(c.name) === flipped));
  if(!hits.length) hits = live.filter(c => pdImportNameKey(displayName(c.name)) === k);
  if(hits.length < 2) return hits[0] || null;
  // The same name at two properties: the address decides (Oct 10)
  const street = a => pdImportNameKey(String(a || '').split(',')[0]);
  const want = street(address);
  if(want){
    const byAddr = hits.find(c => street(c.address) === want)
      || hits.find(c => street(c.address) && (street(c.address).indexOf(want) === 0 || want.indexOf(street(c.address)) === 0));
    if(byAddr) return byAddr;
  }
  return hits[0];
}

function pdImportBody(c, kind){
  const bodies = pdBodies(c);
  if(kind === 'pool' || kind === 'spa'){
    const b = bodies.find(x => x.key === kind);
    return b ? b.key : pdFirstBody(c);
  }
  const others = bodies.filter(x => x.key !== 'pool' && x.key !== 'spa');
  if(kind === 'fountain'){
    const f = others.find(x => /fountain/i.test(x.label || '')) || others[0];
    return f ? f.key : pdFirstBody(c);
  }
  // An extra body: the first one that isn't the pool, spa or a fountain
  const e = others.find(x => !/fountain/i.test(x.label || '')) || others[0];
  return e ? e.key : pdFirstBody(c);
}

function pdImportRead(text){
  const rows = parseCsv(String(text || '').replace(/^﻿/, ''));
  if(!rows.length) return {found: [], missing: [], noDate: 0};
  // A header row, if there is one: which columns hold the customer and the date
  const hi = rows.findIndex(r => r.some(f => /customer|name|client/i.test(f)) && r.some(f => /date|drain|item|service|product|description/i.test(f)));
  const header = hi !== -1 ? rows[hi].map(f => String(f).toLowerCase()) : [];
  const nameCol = header.findIndex(f => /customer|client/.test(f)) !== -1 ? header.findIndex(f => /customer|client/.test(f)) : header.findIndex(f => /name/.test(f));
  const dateCol = header.findIndex(f => /date/.test(f));
  const addrCol = header.findIndex(f => /address/.test(f) && !/e-?mail/.test(f));
  // Columns headed Pool Drain, Spa Drain… with the dates under them (Oct 10)
  const drainCols = [];
  header.forEach((f, i)=>{ const k = PD_IMPORT_KINDS.find(x => x.re.test(f)); if(k) drainCols.push({i, kind: k.kind}); });
  const found = [], missing = new Map();
  let noDate = 0, lastName = '';
  rows.slice(hi + 1).forEach(r=>{
    let name = nameCol !== -1 ? String(r[nameCol] || '').trim() : '';
    if(!name && nameCol === -1){
      // No header: the first cell that isn't a date, a drain or a number
      name = String((r.find(f => f && !pdImportDate(f) && !PD_IMPORT_KINDS.some(k => k.re.test(f)) && /[a-z]/i.test(f)) || '')).trim();
    }
    // Reports that print the customer once above their lines
    if(name) lastName = name; else name = lastName;
    if(drainCols.length){
      const address = addrCol !== -1 ? r[addrCol] : '';
      drainCols.forEach(col=>{
        const cell = String(r[col.i] || '').trim();
        if(!cell) return;
        // Several drains over the years in the one cell (Oct 25)
        const c = pdImportFindCustomer(name, address);
        pdImportDates(cell).forEach(one=>{
          const date = pdImportDate(one);
          if(!date){ noDate++; return; }
          if(!c){ missing.set(name || '(no name)', (missing.get(name || '(no name)') || 0) + 1); return; }
          found.push({c, date, body: pdImportBody(c, col.kind), kind: col.kind});
        });
      });
      return;
    }
    const kinds = PD_IMPORT_KINDS.filter(k => r.some(f => k.re.test(String(f || ''))));
    if(!kinds.length) return;
    const date = (dateCol !== -1 && pdImportDate(r[dateCol])) || r.map(pdImportDate).find(Boolean) || '';
    if(!date){ noDate++; return; }
    const c = pdImportFindCustomer(name);
    if(!c){ missing.set(name || '(no name)', (missing.get(name || '(no name)') || 0) + 1); return; }
    kinds.forEach(k => found.push({c, date, body: pdImportBody(c, k.kind), kind: k.kind}));
  });
  return {found, missing: Array.from(missing.entries()), noDate};
}

// Tells customers when their filter clean is booked. The date comes from the
// group itself, so it can't disagree with what's on the technician's route.
function filterGroupDateText(g){
  if(!g.date) return 'a date still to be confirmed';
  const d = new Date(g.date + 'T12:00:00');
  if(isNaN(d.getTime())) return g.date;
  return d.toLocaleDateString(undefined,
    {weekday:'long', month:'long', day:'numeric', year:'numeric'});
}

function loadFilterEmail(){
  const saved = lsGet('filterCleanEmail');
  const isOld = o => saved && saved.body === o.body && saved.subject === o.subject;
  if(saved && saved.body && !isOld(OLD_FILTER_EMAIL) && !isOld(OLD_FILTER_EMAIL_NOV6)) return saved;
  return Object.assign({}, DEFAULT_FILTER_EMAIL);
}

function saveFilterEmail(t){ lsSet('filterCleanEmail', t); }

// Turns one or more dates into something that reads naturally in a sentence
function joinDates(dates){
  if(dates.length === 1) return dates[0];
  if(dates.length === 2) return dates[0] + ' and ' + dates[1];
  return dates.slice(0, -1).join(', ') + ', and ' + dates[dates.length - 1];
}

// {price} is the cost of the customer's filter clean (Nov 6). Someone whose
// filter has no style, or a style with no price, gets no price: the paragraph
// that holds {price} is left out whole, so no sentence is left hanging.
function fillFilterEmail(text, dates, price){
  let t = String(text);
  // One price, or a list: a customer with two filters gets each filter's price
  // ("$135.00 and $145.00")
  const list = (Array.isArray(price) ? price : [price]).map(Number).filter(n => !isNaN(n) && n > 0);
  if(t.indexOf('{price}') !== -1){
    if(list.length){
      t = t.split('{price}').join(joinDates(list.map(formatFilterPrice)));
    } else {
      t = t.split(/\n[ \t]*\n/).filter(par => par.indexOf('{price}') === -1).join('\n\n');
    }
  }
  return t
    .split(FILTER_EMAIL_PLACEHOLDER).join(joinDates(dates))
    .split('{company}').join(companyName());
}

// A price, and the filter styles it covers: styles that cost the same share one.
// Kept as {tiers: [{id, price, styles: [style names]}]}, company-wide.
function loadFilterPrices(){
  const saved = lsGet('filterPrices');
  const tiers = saved && Array.isArray(saved.tiers) ? saved.tiers : [];
  return {tiers: tiers.map(t => ({id: t.id, price: t.price, styles: Array.isArray(t.styles) ? t.styles.slice() : []}))};
}

function saveFilterPrices(obj){ lsSet('filterPrices', obj); }

function formatFilterPrice(n){ return '$' + Number(n).toFixed(2).replace(/\B(?=(\d{3})+\.)/g, ','); }

// Every filter on a customer, by the style chosen on it
function customerFilterStyles(cust){
  return (cust.equipment || [])
    .filter(i => i && baseEquipmentType(i.type) === 'Filter')
    .map(i => String(i.filterSize || '').trim())
    .filter(Boolean);
}

// style name -> the customers who have a filter of that style
function filterCustomersByStyle(){
  const map = new Map();
  (customers || []).forEach(c=>{
    if(!c || c.deleted) return;
    customerFilterStyles(c).forEach(st=>{
      const k = fpKey(st);
      if(!map.has(k)) map.set(k, {name: st, ids: new Set()});
      map.get(k).ids.add(c.id);
    });
  });
  return map;
}

// The cost of this customer's filter clean: one price for each of their
// filters, in the order they have them (a customer with two filters gets two).
// A filter whose style has no price adds none. Empty when nothing is priced.
function filterPriceFor(cust, prices){
  const tiers = (prices || loadFilterPrices()).tiers;
  const out = [];
  customerFilterStyles(cust).forEach(st=>{
    const tier = tiers.find(t => (t.styles || []).some(s => fpKey(s) === fpKey(st)));
    const n = tier ? Number(tier.price) : NaN;
    if(!isNaN(n) && n > 0) out.push(n);
  });
  return out;
}

function openFilterPrices(){
  const byStyle = filterCustomersByStyle();
  // Every style made on the Style button, plus any a customer has that was since removed from it
  const all = [];
  styleList('Filter').forEach(n => { if(!all.some(a => fpKey(a) === fpKey(n))) all.push(n); });
  byStyle.forEach(v => { if(!all.some(a => fpKey(a) === fpKey(v.name))) all.push(v.name); });
  const tiers = loadFilterPrices().tiers;
  const countOf = n => (byStyle.get(fpKey(n)) || {ids: new Set()}).ids.size;
  const tierOf = n => tiers.find(t => t.styles.some(s => fpKey(s) === fpKey(n)));

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,46,0.45);display:flex;align-items:center;justify-content:center;z-index:215;padding:18px;';
  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;border-radius:14px;padding:20px;max-width:520px;width:100%;max-height:92vh;overflow-y:auto;';
  overlay.appendChild(card);
  document.body.appendChild(overlay);
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };

  const chip = (name, grey, onRemove)=>{
    const c = document.createElement('span');
    c.style.cssText = 'display:inline-flex;align-items:center;gap:6px;border:1px solid var(--line);border-radius:999px;padding:5px 11px;font-size:13px;font-weight:600;background:' + (grey ? '#EEF3F2' : 'var(--teal-pale)') + ';';
    c.appendChild(document.createTextNode(name));
    const n = document.createElement('span');
    n.style.cssText = 'font-weight:500;font-size:11.5px;color:var(--muted);';
    n.textContent = String(countOf(name));
    c.appendChild(n);
    if(onRemove){
      c.style.paddingRight = '6px';
      const x = document.createElement('button');
      x.type = 'button'; x.textContent = '\u00d7'; x.setAttribute('aria-label', 'Take ' + name + ' off this price');
      x.style.cssText = 'width:18px;height:18px;border-radius:50%;background:#fff;border:none;display:inline-flex;align-items:center;justify-content:center;font-size:12px;color:var(--muted);cursor:pointer;padding:0;';
      x.addEventListener('click', onRemove);
      c.appendChild(x);
    }
    return c;
  };

  function pickStyles(tier){
    const pick = new Set(tier.styles.map(fpKey));
    const ov = document.createElement('div');
    ov.className = 'confirm-overlay';
    ov.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,46,0.45);display:flex;align-items:center;justify-content:center;z-index:225;padding:18px;';
    const bx = document.createElement('div');
    bx.style.cssText = 'background:#fff;border-radius:14px;padding:20px;max-width:420px;width:100%;max-height:86vh;overflow-y:auto;';
    const priceNow = Number(tier.price);
    const h = document.createElement('h2'); h.style.margin = '0 0 4px';
    h.textContent = 'Styles for ' + (priceNow > 0 ? formatFilterPrice(priceNow) : 'this price');
    bx.appendChild(h);
    const p = document.createElement('p');
    p.style.cssText = 'font-size:12.5px;color:var(--muted);margin:0 0 8px;';
    p.textContent = 'Tick the filter styles this price covers. A style can only be under one price.';
    bx.appendChild(p);
    if(!all.length){
      const none = document.createElement('p');
      none.style.cssText = 'font-size:13px;color:var(--muted);';
      none.textContent = 'No filter styles yet. Make them with the Style button on a customer\u2019s Filter.';
      bx.appendChild(none);
    }
    all.forEach(name=>{
      const other = tierOf(name);
      const taken = other && other !== tier;
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line);' + (taken ? 'opacity:.5;' : 'cursor:pointer;');
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.style.margin = '0';
      cb.checked = pick.has(fpKey(name)); cb.disabled = !!taken;
      cb.addEventListener('change', ()=>{ if(cb.checked) pick.add(fpKey(name)); else pick.delete(fpKey(name)); });
      row.appendChild(cb);
      const t = document.createElement('span');
      t.style.cssText = 'flex:1;font-size:14px;font-weight:600;';
      const n = countOf(name);
      t.innerHTML = '';
      t.appendChild(document.createTextNode(name));
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:11.5px;font-weight:400;color:var(--muted);';
      sub.textContent = n + (n === 1 ? ' customer' : ' customers')
        + (taken ? ' \u00b7 already under ' + (Number(other.price) > 0 ? formatFilterPrice(other.price) : 'another price') : '');
      t.appendChild(sub);
      row.appendChild(t);
      bx.appendChild(row);
    });
    const br = document.createElement('div');
    br.className = 'btn-row'; br.style.marginTop = '14px';
    const done = document.createElement('button');
    done.className = 'btn btn-primary'; done.style.width = 'auto'; done.textContent = 'Done';
    const cancel = document.createElement('button');
    cancel.className = 'btn btn-ghost'; cancel.style.width = 'auto'; cancel.textContent = 'Cancel';
    br.appendChild(done); br.appendChild(cancel); bx.appendChild(br);
    ov.appendChild(bx); document.body.appendChild(ov);
    const shut = ()=>{ if(ov.parentNode) ov.parentNode.removeChild(ov); };
    cancel.addEventListener('click', shut);
    ov.addEventListener('click', e=>{ if(e.target === ov) shut(); });
    done.addEventListener('click', ()=>{
      tier.styles = all.filter(n => pick.has(fpKey(n)));
      shut(); render();
    });
  }

  function render(){
    card.innerHTML = '';
    const h = document.createElement('h2'); h.style.margin = '0 0 6px'; h.textContent = 'Filter prices'; card.appendChild(h);
    const p = document.createElement('p');
    p.style.cssText = 'font-size:12.5px;color:var(--muted);margin:0 0 12px;';
    p.textContent = 'Set a price, then choose which filter styles it covers. Styles that cost the same go under one price. Each customer\u2019s email shows the price for their filter\u2019s style.';
    card.appendChild(p);

    const list = document.createElement('div');
    card.appendChild(list);
    tiers.forEach(tier=>{
      const box = document.createElement('div');
      box.dataset.reorderKey = tier.id;
      box.style.cssText = 'border:1px solid var(--line);border-radius:12px;padding:12px;margin-bottom:10px;background:#fff;';
      const top = document.createElement('div');
      top.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:10px;';
      // Drag by the grip to put the prices in any order
      const grip = document.createElement('span');
      grip.textContent = '\u2261'; grip.title = 'Drag to reorder';
      grip.style.cssText = 'color:var(--muted);font-size:20px;flex-shrink:0;padding:0 2px;cursor:grab;touch-action:none;';
      top.appendChild(grip);
      attachTouchReorder(grip, box, list, ':scope > [data-reorder-key]', keys=>{
        const byId = {}; tiers.forEach(t => { byId[t.id] = t; });
        const next = keys.filter((k, i) => byId[k] && keys.indexOf(k) === i).map(k => byId[k]);
        if(next.length === tiers.length){ tiers.splice(0, tiers.length, ...next); }
        render();
      });
      const dollar = document.createElement('span');
      dollar.style.cssText = 'color:var(--muted);font-weight:700;font-size:16px;'; dollar.textContent = '$';
      const inp = document.createElement('input');
      inp.setAttribute('inputmode', 'decimal'); inp.placeholder = '0.00';
      inp.style.cssText = 'width:96px;font-size:16px;font-weight:700;';
      inp.value = tier.price === '' || tier.price == null ? '' : String(tier.price);
      inp.addEventListener('input', ()=>{ tier.price = inp.value.trim(); });
      const total = document.createElement('div');
      total.style.cssText = 'flex:1;font-size:12px;color:var(--muted);text-align:right;';
      const people = new Set();
      tier.styles.forEach(s => ((byStyle.get(fpKey(s)) || {ids: []}).ids).forEach(id => people.add(id)));
      total.textContent = people.size + (people.size === 1 ? ' customer' : ' customers');
      const rm = document.createElement('button');
      rm.type = 'button';
      rm.title = 'Delete this price'; rm.setAttribute('aria-label', 'Delete this price');
      rm.innerHTML = WEIR_BIN_SVG;
      rm.addEventListener('click', async ()=>{
        if(!(await confirmDialog('Are you sure you want to delete this?'))) return;
        tiers.splice(tiers.indexOf(tier), 1); render();
      });
      top.appendChild(dollar); top.appendChild(inp); top.appendChild(total); top.appendChild(rm);
      box.appendChild(top);
      const chips = document.createElement('div');
      chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
      tier.styles.forEach(s => chips.appendChild(chip(s, false, ()=>{ tier.styles = tier.styles.filter(x => fpKey(x) !== fpKey(s)); render(); })));
      const add = document.createElement('button');
      add.type = 'button'; add.className = 'btn btn-ghost';
      add.style.cssText = 'width:auto;padding:5px 11px;font-size:12.5px;border-radius:999px;'; add.textContent = '+ Add styles';
      add.addEventListener('click', ()=> pickStyles(tier));
      chips.appendChild(add);
      box.appendChild(chips);
      list.appendChild(box);
    });

    const nw = document.createElement('button');
    nw.type = 'button'; nw.className = 'btn btn-ghost'; nw.style.cssText = 'width:auto;margin-bottom:12px;'; nw.textContent = '+ New price';
    nw.addEventListener('click', ()=>{ tiers.push({id: 'fp_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6), price: '', styles: []}); render(); });
    card.appendChild(nw);

    const unpriced = all.filter(n => !tierOf(n));
    const none = document.createElement('div');
    none.style.cssText = 'border-top:1px solid var(--line);padding-top:10px;';
    const lab = document.createElement('div');
    lab.style.cssText = 'font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:6px;';
    lab.textContent = 'No price yet'; none.appendChild(lab);
    const wrap = document.createElement('div'); wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
    if(unpriced.length) unpriced.forEach(n => wrap.appendChild(chip(n, true)));
    else { const e = document.createElement('span'); e.style.cssText = 'font-size:12.5px;color:var(--muted);'; e.textContent = all.length ? 'Every style has a price.' : 'No filter styles have been made yet.'; wrap.appendChild(e); }
    none.appendChild(wrap);
    const note = document.createElement('div');
    note.style.cssText = 'font-size:11.5px;color:var(--muted);margin-top:6px;';
    note.textContent = 'Customers on these styles get no price in their email. Styles come from the Style button on a customer\u2019s Filter.';
    none.appendChild(note);
    card.appendChild(none);

    const br = document.createElement('div'); br.className = 'btn-row'; br.style.marginTop = '16px';
    const save = document.createElement('button'); save.className = 'btn btn-primary'; save.style.width = 'auto'; save.textContent = 'Save';
    const cancel = document.createElement('button'); cancel.className = 'btn btn-ghost'; cancel.style.width = 'auto'; cancel.textContent = 'Cancel';
    br.appendChild(save); br.appendChild(cancel); card.appendChild(br);
    cancel.addEventListener('click', close);
    save.addEventListener('click', ()=>{
      const out = [];
      for(const t of tiers){
        const has = t.styles.length > 0;
        const raw = String(t.price == null ? '' : t.price).replace(/[$,\s]/g, '');
        if(!has && raw === '') continue;                 // an empty one is just dropped
        const n = Number(raw);
        if(raw === '' || isNaN(n) || n < 0){ showToast('Give each price an amount, like 45.00'); return; }
        out.push({id: t.id, price: Math.round(n * 100) / 100, styles: t.styles.slice()});
      }
      saveFilterPrices({tiers: out});
      close();
      showToast('Filter prices saved');
    });
  }
  overlay.addEventListener('click', e=>{ if(e.target === overlay) close(); });
  render();
}

// Everyone in the chosen groups, each with every date that applies to them.
// A customer in two groups gets one email listing both, not two emails.
function filterEmailRecipients(groups){
  const byCustomer = new Map();

  groups.forEach(g=>{
    const when = filterGroupDateText(g);
    fgLiveIds(g).forEach(id=>{
      const cust = customers.find(c => c.id === id);
      if(!cust || !(cust.email || '').trim()) return;
      const seen = byCustomer.get(cust.id) || {customer: cust, dates: []};
      if(seen.dates.indexOf(when) === -1) seen.dates.push(when);
      byCustomer.set(cust.id, seen);
    });
  });

  return Array.from(byCustomer.values());
}

async function openFilterEmailEditor(onSaved){
  const t = loadFilterEmail();

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,46,0.45);'
    + 'display:flex;align-items:center;justify-content:center;z-index:210;padding:18px;';

  const card = document.createElement('div');
  // The buttons stay put at the bottom and only the email itself scrolls (Dec 7)
  card.style.cssText = 'background:#fff;border-radius:14px;padding:20px;max-width:560px;'
    + 'width:100%;max-height:86vh;overflow:hidden;display:flex;flex-direction:column;';

  card.innerHTML = '<h2 style="margin:0 0 6px;">Edit the filter clean email</h2>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">'
    + 'Write <strong>{dates}</strong> where the scheduled date should go, and '
    + '<strong>{company}</strong> for your company name. If a customer is in several groups, '
    + '{dates} becomes all of their dates listed in one sentence. '
    + '<strong>{price}</strong> is what their filter clean costs, from Filter prices. A customer with '
    + 'more than one filter gets each filter\u2019s price listed, like \u201c$135.00 and $145.00\u201d. '
    + 'If none of their filters has a price set, the paragraph with {price} in it is left out.</p>';

  const subWrap = document.createElement('div');
  subWrap.className = 'field';
  subWrap.innerHTML = '<label>Subject</label>';
  const sub = document.createElement('input');
  sub.value = t.subject;
  subWrap.appendChild(sub);
  card.appendChild(subWrap);

  const bodyWrap = document.createElement('div');
  bodyWrap.className = 'field';
  bodyWrap.innerHTML = '<label>Message</label>';
  const body = document.createElement('textarea');
  body.rows = 12;
  body.style.minHeight = '220px';
  body.value = t.body;
  bodyWrap.appendChild(body);
  card.appendChild(bodyWrap);

  // How it will read for a customer with two filters, so the layout is clear
  const prevWrap = document.createElement('div');
  prevWrap.className = 'field';
  prevWrap.innerHTML = '<label>How it reads (a customer with two filters, $135.00 and $145.00)</label>';
  const prev = document.createElement('div');
  prev.style.cssText = 'white-space:pre-wrap;font-size:13px;line-height:1.5;background:#F4F8F7;border:1px solid var(--line);border-radius:8px;padding:10px 12px;max-height:220px;overflow-y:auto;';
  prevWrap.appendChild(prev);
  card.appendChild(prevWrap);
  const drawPreview = ()=>{
    prev.textContent = fillFilterEmail(body.value, ['Monday, Nov 9'], [135, 145]);
  };
  body.addEventListener('input', drawPreview);
  drawPreview();

  // Everything above the buttons becomes the part that scrolls. The side padding
  // moves onto it so a scroll bar sits at the card's edge, not inside the text.
  const scrollPart = document.createElement('div');
  scrollPart.style.cssText = 'flex:1 1 auto;overflow-y:auto;min-height:0;margin:0 -20px;padding:0 20px;';
  while(card.firstChild) scrollPart.appendChild(card.firstChild);
  card.appendChild(scrollPart);

  const row = document.createElement('div');
  row.className = 'btn-row';
  row.style.cssText = 'flex:0 0 auto;margin:0;padding-top:14px;border-top:1px solid var(--line);background:#fff;';

  const save = document.createElement('button');
  save.className = 'btn btn-primary';
  save.style.width = 'auto';
  save.textContent = 'Save';

  const reset = document.createElement('button');
  reset.className = 'btn btn-ghost';
  reset.style.width = 'auto';
  reset.textContent = 'Reset to default';

  const cancel = document.createElement('button');
  cancel.className = 'btn btn-ghost';
  cancel.style.width = 'auto';
  cancel.textContent = 'Cancel';

  row.appendChild(save);
  row.appendChild(reset);
  row.appendChild(cancel);
  card.appendChild(row);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const close = ()=>{ if(overlay.parentNode) document.body.removeChild(overlay); };
  cancel.addEventListener('click', close);

  reset.addEventListener('click', ()=>{
    sub.value = DEFAULT_FILTER_EMAIL.subject;
    body.value = DEFAULT_FILTER_EMAIL.body;
    drawPreview();
  });

  save.addEventListener('click', ()=>{
    if(!body.value.trim()){ showToast('The message cannot be empty'); return; }
    if(body.value.indexOf(FILTER_EMAIL_PLACEHOLDER) === -1){
      showToast('Keep {dates} somewhere in the message, or nobody is told when');
      return;
    }
    saveFilterEmail({subject: sub.value.trim(), body: body.value});
    close();
    showToast('Email saved');
    if(onSaved) onSaved();
  });
}

// Today as YYYY-MM-DD in the user's own timezone, not UTC — a visit late in
// the evening must not be filed under tomorrow.
function taskTodayStr(){
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function previewReportEmail(){
  const b = loadEmailStyle();
  const company = companyName();

  const contactBits = [];
  if(b.showContact !== false){
    ['accountPhone','accountEmail','businessWebsite'].forEach(k=>{
      const v = lsGet(k);
      if(v) contactBits.push(esc(v));
    });
  }
  const contact = contactBits.join(' &nbsp;&middot;&nbsp; ');

  const rows = (pairs)=> pairs.map((p, i)=>
    '<tr><td style="padding:7px 10px;border-bottom:1px solid #E6E9E8;color:#4A5A58;'
    + 'font-size:14px;' + (i === 0 ? 'border-top:1px solid #E6E9E8;' : '') + '">'
    + esc(p[0]) + '</td>'
    + '<td style="padding:7px 10px;border-bottom:1px solid #E6E9E8;color:#16302E;'
    + 'font-size:14px;font-weight:600;text-align:right;white-space:nowrap;'
    + (i === 0 ? 'border-top:1px solid #E6E9E8;' : '') + '">' + esc(p[1]) + '</td></tr>').join('');

  const block = (title, pairs)=> !pairs.length ? '' :
    '<tr><td style="padding:18px 0 6px;"><div style="font-size:12px;font-weight:700;'
    + 'color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;">' + esc(title)
    + '</div></td></tr><tr><td><table role="presentation" width="100%" cellpadding="0" '
    + 'cellspacing="0" border="0" style="border-collapse:collapse;">' + rows(pairs)
    + '</table></td></tr>';

  let body = '<tr><td style="padding:22px 0 0;"><div style="font-size:16px;font-weight:700;'
    + 'color:#16302E;">Pool</div></td></tr>';
  if(b.showReadings !== false){
    body += block('Readings', [['Free chlorine','3.0 ppm'], ['pH level','7.4'],
                               ['Alkalinity','90 ppm']]);
  }
  body += block('Chemicals added', [['Chlorine tabs','2 tabs']]);
  body += block('Service performed', [['Filter backwashed','Yes']]);

  return '<!DOCTYPE html><html><body style="margin:0;padding:0;background:#F4F6F5;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
    + 'style="background:#F4F6F5;padding:24px 12px;"><tr><td align="center">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
    + 'style="max-width:580px;background:#FFFFFF;border-radius:12px;overflow:hidden;'
    + 'font-family:-apple-system,BlinkMacSystemFont,Arial,sans-serif;">'
    + '<tr><td style="background:' + esc(b.colour) + ';padding:22px 26px;">'
    + '<div style="font-size:19px;font-weight:700;color:#FFFFFF;">' + esc(company) + '</div>'
    + (contact ? '<div style="font-size:12.5px;color:rgba(255,255,255,0.85);margin-top:5px;">'
        + contact + '</div>' : '')
    + '</td></tr>'
    + '<tr><td style="padding:24px 26px 0;">'
    + (b.greeting ? '<div style="font-size:14.5px;color:#4A5A58;margin-bottom:16px;">'
        + esc(b.greeting) + '</div>' : '')
    + '<div style="font-size:17px;font-weight:700;color:#16302E;">Alpha One</div>'
    + '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">123 Palm Way</div>'
    + '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">'
    + esc(new Date().toLocaleDateString(undefined,
        {weekday:'long', month:'long', day:'numeric', year:'numeric'})) + ' at 10:14 AM</div>'
    + '</td></tr>'
    + '<tr><td style="padding:0 26px;"><table role="presentation" width="100%" cellpadding="0" '
    + 'cellspacing="0" border="0">' + body + '</table></td></tr>'
    + '<tr><td style="padding:26px;">'
    + (b.signoff ? '<div style="font-size:14px;color:#4A5A58;padding-top:18px;'
        + 'border-top:1px solid #E6E9E8;">' + esc(b.signoff) + '</div>' : '')
    + '<div style="font-size:13.5px;font-weight:600;color:#16302E;margin-top:10px;">'
    + esc(company) + '</div>'
    + (lsGet('licenseNumber') ? '<div style="font-size:11.5px;color:#8A9997;margin-top:3px;">'
        + 'License ' + esc(lsGet('licenseNumber')) + '</div>' : '')
    + '</td></tr></table></td></tr></table></body></html>';
}

function loadEmailStyle(){
  return Object.assign({}, EMAIL_STYLE_DEFAULTS, lsGet('reportEmailStyle') || {});
}

function saveEmailStyle(s){ lsSet('reportEmailStyle', s); }

function renderAccountEmail(){
  const s = loadEmailStyle();
  const set = (id, val)=>{ const el = document.getElementById(id); if(el) el.value = val; };
  set('acctEmailGreeting', s.greeting);
  set('acctEmailSignoff', s.signoff);
  const c1 = document.getElementById('acctEmailContact');
  const c2 = document.getElementById('acctEmailReadings');
  if(c1) c1.checked = s.showContact !== false;
  if(c2) c2.checked = s.showReadings !== false;
}

// A message already sitting in the Email tab was built with the old company
// name. Rewrite just the name, and only where the old one actually appears, so
// anything genuinely written by hand is left alone.
function refreshBroadcastSignoff(oldName){
  const body = document.getElementById('wcBroadcastBody');
  const subject = document.getElementById('wcBroadcastSubject');
  const now = companyName();
  const was = (oldName || '').trim() || 'Your pool service';
  if(!was || was === now) return;

  [body, subject].forEach(el=>{
    if(!el || !el.value) return;
    if(el.value.indexOf(was) === -1) return;
    el.value = el.value.split(was).join(now);
  });
}

function renderAccountButton(){
  const name = (lsGet('companyName') || '').trim();
  const label = document.getElementById('accountButtonLabel');
  const mark = document.getElementById('accountInitials');
  if(label) label.textContent = name || 'Account';
  if(mark){
    const initials = name
      ? name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase()
      : 'PL';
    mark.textContent = initials;
  }
}

function showSiteLogin(){
  const el = document.getElementById('loginScreen');
  if(el) el.style.display = 'flex';
}

function hideSiteLogin(){
  const el = document.getElementById('loginScreen');
  if(el) el.style.display = 'none';
}

// The signed-in session, kept so a reload does not sign you out
function sbSession(){ return lsGet('sbSession') || null; }

function setSbSession(s){ lsSet('sbSession', s || null); }

async function sbFetch(path, opts){
  const o = opts || {};
  const session = sbSession();
  const headers = Object.assign({
    'apikey': SUPABASE_KEY,
    'Content-Type': 'application/json'
  }, o.headers || {});
  // A signed-in request carries the user's token; without it the database
  // sees an anonymous caller and every policy refuses.
  if(session && session.access_token){
    headers['Authorization'] = 'Bearer ' + session.access_token;
  }
  // A dead connection must not escape as an exception — every caller would
  // have to guard, and one that forgot would break the page instead of showing
  // the sign-in screen.
  let res;
  try{
    res = await fetch(SUPABASE_URL + path, Object.assign({}, o, {headers}));
  }catch(e){
    return {ok: false, status: 0, body: null, offline: true};
  }
  let body = null;
  try{ body = await res.json(); }catch(e){ weirProblem('sbFetch', e); }
  return {ok: res.ok, status: res.status, body: body};
}

// Exchange an email and password for a session
async function sbSignIn(email, password){
  const res = await sbFetch('/auth/v1/token?grant_type=password', {
    method: 'POST',
    body: JSON.stringify({email: email, password: password})
  });
  if(res.offline){
    return {ok: false, message: 'Could not reach the server. Check your connection.'};
  }
  if(!res.ok || !res.body || !res.body.access_token){
    const msg = (res.body && (res.body.error_description || res.body.msg || res.body.message)) || '';
    return {ok: false, message: /invalid/i.test(msg)
      ? 'That email and password don\u2019t match.'
      : (msg || 'Could not sign in. Check your connection.')};
  }
  setSbSession(res.body);
  return {ok: true};
}

// A session expires after an hour; the refresh token gets a fresh one without
// asking the person to sign in again.
async function sbRefresh(){
  const session = sbSession();
  if(!session || !session.refresh_token) return false;
  const res = await sbFetch('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST',
    body: JSON.stringify({refresh_token: session.refresh_token})
  });
  if(res.ok && res.body && res.body.access_token){
    setSbSession(res.body);
    return true;
  }
  setSbSession(null);
  return false;
}

// Who is signed in, and which company they belong to
// Asks for the signed-in person's own membership. Reading the members table
// and taking the first row used to work only because nobody could read anyone
// else's row; owners can now see their technicians, so that would have signed
// an owner in as whichever member came back first.
async function sbWhoAmI(){
  const ask = () => sbFetch('/rest/v1/rpc/my_membership', {method: 'POST', body: '{}'});
  let res = await ask();
  if(res.status === 401){
    // Token expired — refresh once and try again
    if(await sbRefresh()) res = await ask();
  }
  const m = res.ok ? res.body : null;
  if(!m || typeof m !== 'object' || !m.company_id || m.removed) return null;
  return {role: m.role, name: m.name, company_id: m.company_id,
          companies: {name: m.company_name}, companyCode: m.company_code || null};
}

async function sbSignOut(){
  const session = sbSession();
  if(session && session.access_token){
    try{ await sbFetch('/auth/v1/logout', {method: 'POST'}); }catch(e){ weirProblem('sbSignOut', e); }
  }
  setSbSession(null);
}

async function siteLogout(){
  await sbSignOut();
  lsSet('ownerSession', false);
  siteUser = null;
  // Back to the first tab. Otherwise signing in again lands on whichever tab
  // was open when you signed out — usually Plan, since that is where the
  // password and sign-out live.
  accountTab = 'business';
  const u = document.getElementById('siteUsername');
  const p = document.getElementById('sitePassword');
  if(u) u.value = '';
  if(p) p.value = '';
  try{ siteFillSavedLogin(); }catch(e){}
  // Back to the customer list behind the sign-in screen. Otherwise signing
  // back in drops you wherever you happened to be when you signed out —
  // usually the Account page, since that is where the sign-out button is.
  try{ switchView('customers'); }catch(e){}
  showSiteLogin();
}

// Only for office accounts, which have a real email address. A technician's
// sign-in uses an address no mail can reach, so the office resets theirs from
// the Technicians tab instead.
function siteLoginNote(text){
  const el = document.getElementById('siteLoginNote');
  if(!el) return;
  el.textContent = text || '';
  el.style.display = text ? 'block' : 'none';
}

function openForgotBox(){
  const box = document.getElementById('forgotScreen');
  const field = document.getElementById('forgotEmail');
  // Whatever was already typed on the sign-in screen, so it rarely needs typing
  field.value = (document.getElementById('siteUsername').value || '').trim();
  document.getElementById('forgotError').style.display = 'none';
  document.getElementById('forgotDone').style.display = 'none';
  document.getElementById('btnSendReset').disabled = false;
  box.style.display = 'flex';
  field.focus();
}

function closeForgotBox(){
  document.getElementById('forgotScreen').style.display = 'none';
}

async function sendPasswordReset(){
  const field = document.getElementById('forgotEmail');
  const email = (field.value || '').trim();
  const err = document.getElementById('forgotError');
  const done = document.getElementById('forgotDone');
  const say = t => { err.textContent = t || ''; err.style.display = t ? 'block' : 'none'; };
  if(!email || email.indexOf('@') === -1){ say('Type the email address you sign in with.'); field.focus(); return; }
  const btn = document.getElementById('btnSendReset');
  btn.disabled = true;
  btn.textContent = 'Sending\u2026';
  say('');
  try{
    // Where the emailed link should land. It has to ride along in the address
    // of the request: sent inside the message instead, the server ignores it
    // and the link goes to the project's default page.
    const here = location.origin + location.pathname;
    await fetch(SUPABASE_URL + '/auth/v1/recover?redirect_to=' + encodeURIComponent(here), {
      method: 'POST',
      headers: {'apikey': SUPABASE_KEY, 'Content-Type': 'application/json'},
      body: JSON.stringify({email: email, gotrue_meta_security: {}})
    });
    // The same message either way: whether an address has an account here is
    // nobody else's business
    done.textContent = 'If that address has an account, the link is on its way. Check the junk folder if it does not appear.';
    done.style.display = 'block';
    btn.textContent = 'Sent';
    setTimeout(()=>{
      closeForgotBox();
      siteLoginNote('Check your email for the link to set a new password.');
    }, 2500);
  }catch(e){
    say('Could not reach the server. Check your connection and try again.');
    btn.disabled = false;
    btn.textContent = 'Send the link';
  }
}

// Arriving back from the link in that email
function siteResetTokenFromUrl(){
  const hash = (location.hash || '').replace(/^#/, '');
  if(!hash) return null;
  const parts = new URLSearchParams(hash);
  if(parts.get('type') !== 'recovery') return null;
  const token = parts.get('access_token');
  return token ? {token: token, refresh: parts.get('refresh_token')} : null;
}

async function setNewPassword(recovery){
  const one = document.getElementById('resetPassword').value || '';
  const two = document.getElementById('resetPassword2').value || '';
  const err = document.getElementById('resetError');
  const show = t => { err.textContent = t || ''; err.style.display = t ? 'block' : 'none'; };
  if(one.length < 8){ show('That is too short — use at least 8 characters.'); return; }
  if(one !== two){ show('Those two do not match.'); return; }
  const btn = document.getElementById('btnSetPassword');
  btn.disabled = true;
  show('');
  try{
    const res = await fetch(SUPABASE_URL + '/auth/v1/user', {
      method: 'PUT',
      headers: {'apikey': SUPABASE_KEY, 'Content-Type': 'application/json',
                'Authorization': 'Bearer ' + recovery.token},
      body: JSON.stringify({password: one})
    });
    if(!res.ok){
      const body = await res.json().catch(()=> ({}));
      show(body.msg || body.error_description || 'That link has expired. Ask for a new one.');
      btn.disabled = false;
      return;
    }
    history.replaceState(null, '', location.origin + location.pathname);
    document.getElementById('resetScreen').style.display = 'none';
    document.getElementById('resetPassword').value = '';
    document.getElementById('resetPassword2').value = '';
    showSiteLogin();
    siteLoginNote('Your password is set. Sign in with it.');
  }catch(e){
    show('Could not reach the server. Try again.');
    btn.disabled = false;
  }
}

function startPasswordReset(){
  const recovery = siteResetTokenFromUrl();
  if(!recovery) return false;
  const screen = document.getElementById('resetScreen');
  screen.style.display = 'flex';
  const go = ()=> setNewPassword(recovery);
  document.getElementById('btnSetPassword').addEventListener('click', go);
  document.getElementById('resetPassword2').addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); go(); } });
  return true;
}

function siteFillSavedLogin(){
  try{
    const raw = localStorage.getItem(SITE_SAVED_LOGIN_KEY);
    const box = document.getElementById('siteSaveLogin');
    const u = document.getElementById('siteUsername');
    if(raw === null){ if(box) box.checked = true; return; }
    const saved = JSON.parse(raw) || {};
    if(box) box.checked = !!saved.save;
    if(saved.save && saved.email && u && !u.value) u.value = saved.email;
  }catch(e){ weirProblem('siteFillSavedLogin', e); }
}

function siteRememberLogin(email){
  try{
    const box = document.getElementById('siteSaveLogin');
    const on = !box || box.checked;
    localStorage.setItem(SITE_SAVED_LOGIN_KEY, JSON.stringify(on ? {save: true, email: email} : {save: false}));
  }catch(e){ weirProblem('siteRememberLogin', e); }
}

async function attemptSiteLogin(){
  const err = document.getElementById('siteLoginError');
  const say = (msg)=>{ if(err){ err.textContent = msg; err.style.display = 'block'; } };
  const btn = document.getElementById('btnSiteLogin');

  const email = document.getElementById('siteUsername').value.trim();
  const pass = document.getElementById('sitePassword').value;

  if(!email){ say('Enter your email address.'); return; }
  if(!pass){ say('Enter your password.'); return; }

  // Signing in goes to the server, so it takes a moment and can fail
  if(btn){ btn.disabled = true; btn.textContent = 'Signing in\u2026'; }
  const done = ()=>{ if(btn){ btn.disabled = false; btn.textContent = 'Sign in'; } };

  let result;
  try{
    result = await sbSignIn(email, pass);
  }catch(e){
    done();
    say('Could not reach the server. Check your connection.');
    return;
  }

  if(!result.ok){ done(); say(result.message); return; }
  siteRememberLogin(email);

  // Signed in, but not necessarily part of a company. Without a membership
  // row there is no data to see, so say that rather than showing an empty app.
  const me = await sbWhoAmI();
  if(!me){
    await sbSignOut();
    done();
    say('That account is not attached to a company yet.');
    return;
  }

  done();
  if(err) err.style.display = 'none';
  siteUser = {
    name: me.name || email,
    email: email,
    role: me.role,
    companyId: me.company_id,
    companyName: me.companies ? me.companies.name : '',
    companyCode: me.companyCode || null
  };
  lsSet('ownerSession', true);
  document.getElementById('sitePassword').value = '';
  // This browser's copy must be this company's before anything syncs
  const match = siteMatchCompany(siteUser.companyId);
  if(match === 'blocked'){ await siteBlockedByOtherCompany(); return; }
  if(match === 'reload') return;
  try{ switchView('customers'); }catch(e){}
  hideSiteLogin();
  startCustomerSync();
}

async function guardSiteSession(){
  // A stored session is checked against the server rather than trusted, so an
  // account removed elsewhere cannot keep working on this device.
  if(!sbSession()){ showSiteLogin(); return false; }

  const me = await sbWhoAmI();
  if(!me){
    setSbSession(null);
    lsSet('ownerSession', false);
    showSiteLogin();
    return false;
  }

  siteUser = {
    name: me.name || '',
    role: me.role,
    companyId: me.company_id,
    companyName: me.companies ? me.companies.name : '',
    companyCode: me.companyCode || null
  };
  lsSet('ownerSession', true);
  // This browser's copy must be this company's before anything syncs
  const match = siteMatchCompany(siteUser.companyId);
  if(match === 'blocked'){ await siteBlockedByOtherCompany(); return false; }
  if(match === 'reload') return false;
  hideSiteLogin();
  startCustomerSync();
  return true;
}
