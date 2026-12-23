// app-06-functions-extra-work-on-a.js
// Part 6 of 8 of the phone app's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

// A window to add or take off the items; each shows on the job in the app as a
// box to tick, like a drain's. onSave(items) answers true when it went through.
function acalExtraWindow(name, current, onSave){
  let items = (current || []).filter(li => li && String(li.description || '').trim()).map(li => Object.assign({}, li));
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;text-align:left;">'
    + '<h3 style="font-size:15px;margin:0 0 2px;">Extra work</h3>'
    + '<p data-who style="font-size:12px;color:var(--muted);margin:0 0 10px;"></p>'
    + '<div data-list></div>'
    + '<div style="display:flex;gap:8px;margin-top:10px;"><input type="text" data-new placeholder="Type an item\u2026" autocomplete="off" style="flex:1;min-width:0;">'
    + '<button type="button" class="btn btn-ghost" data-add style="width:auto;flex:0 0 auto;padding:6px 12px;font-size:13px;">Add</button></div>'
    + '<div class="btn-row" style="flex-direction:column;gap:8px;margin-top:14px;">'
    + '<button type="button" class="btn btn-primary" data-done style="width:100%;">Done</button>'
    + '<button type="button" class="btn btn-ghost" data-cancel style="width:100%;">Cancel</button></div></div>';
  overlay.querySelector('[data-who]').textContent = name;
  document.body.appendChild(overlay);
  const listEl = overlay.querySelector('[data-list]');
  const input = overlay.querySelector('[data-new]');
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  const draw = ()=>{
    listEl.innerHTML = '';
    if(!items.length){ const n = document.createElement('div'); n.style.cssText = 'font-size:12.5px;color:var(--muted);padding:4px 0;'; n.textContent = 'Nothing added yet.'; listEl.appendChild(n); }
    items.forEach((li, i)=>{
      const r = document.createElement('div');
      r.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--line);font-size:13.5px;font-weight:600;';
      const t = document.createElement('span'); t.style.cssText = 'flex:1;min-width:0;overflow-wrap:anywhere;'; t.textContent = li.description + ((Number(li.qty) || 1) > 1 ? ' \u00d7 ' + Number(li.qty) : '');
      const bin = document.createElement('button');
      bin.type = 'button'; bin.title = 'Take this off'; bin.setAttribute('aria-label', 'Take this off');
      bin.style.cssText = 'display:inline-flex;cursor:pointer;flex-shrink:0;';
      bin.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      bin.addEventListener('click', ()=>{ items.splice(i, 1); draw(); });
      r.appendChild(t); r.appendChild(bin); listEl.appendChild(r);
    });
  };
  const addOne = ()=>{
    const v = input.value.trim();
    if(!v){ input.focus(); return; }
    items.push({description: v, qty: 1, price: ''});
    input.value = ''; draw(); input.focus();
  };
  overlay.querySelector('[data-add]').addEventListener('click', addOne);
  // Suggestions from Products & Services as the item is typed (Dec 10); anything else still adds as typed
  const sug = document.createElement('div'); sug.className = 'xw-sug'; sug.style.display = 'none';
  input.parentNode.insertAdjacentElement('afterend', sug);
  input.addEventListener('input', ()=>{
    const q = input.value.trim().toLowerCase();
    if(!q){ sug.style.display = 'none'; return; }
    const CAT = {repairs: 'Repair', products: 'Product', services: 'Service', chemicals: 'Chemical'};
    const hit = (lsGet('productsServices') || []).filter(p => p && p.name && p.name.toLowerCase().includes(q))
      .sort((a, b) => (b.name.toLowerCase().startsWith(q) - a.name.toLowerCase().startsWith(q)) || a.name.localeCompare(b.name)).slice(0, 5);
    sug.style.display = hit.length ? 'block' : 'none';
    const mark = t => { const k = t.toLowerCase().indexOf(q); return k < 0 ? acalEsc(t) : acalEsc(t.slice(0, k)) + '<b>' + acalEsc(t.slice(k, k + q.length)) + '</b>' + acalEsc(t.slice(k + q.length)); };
    sug.innerHTML = hit.map((p, n) => '<button type="button" data-n="' + n + '"><span>' + mark(p.name) + '</span><small>' + (CAT[p.category] || '') + (p.price ? ' \u00b7 $' + Number(p.price).toFixed(2) : '') + '</small></button>').join('');
    sug.querySelectorAll('button').forEach((b, n) => b.addEventListener('click', ()=>{ input.value = hit[n].name; addOne(); sug.style.display = 'none'; }));
  });
  input.addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); e.stopPropagation(); if(input.value.trim()) addOne(); else overlay.querySelector('[data-done]').click(); } });
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.addEventListener('click', e=>{ if(e.target === overlay) close(); });   // outside click closes
  overlay.querySelector('[data-done]').addEventListener('click', async ()=>{
    if(input.value.trim()) addOne();
    const btn = overlay.querySelector('[data-done]'); btn.disabled = true;
    const ok = await onSave(items);
    if(!ok){ btn.disabled = false; showToast('Couldn\u2019t reach the office \u2014 try again with a connection'); return; }
    try{ fieldNoteLocalChange(); }catch(e){}
    close(); acalDraw();
    showToast(items.length ? 'Extra work saved' : 'Extra work taken off');
  });
  draw();
  setTimeout(()=>{ try{ input.focus(); }catch(e){} }, 50);
}

function acalDayWindow(on){
  const iso = acalSel;
  const seenKeys = {}, winKeys = []; let lastKey = '';
  const sheet = document.createElement('div');
  sheet.id = 'acalDay';
  sheet.style.cssText = 'position:relative;margin-top:14px;border:1px solid var(--line);border-radius:14px;padding:12px;background:#fff;box-shadow:0 -4px 16px rgba(19,78,74,.08);';
  const top = document.createElement('div');
  top.style.cssText = 'display:flex;align-items:center;gap:6px;margin-bottom:6px;';
  const h = document.createElement('b');
  h.style.cssText = 'flex:1;font-size:15px;';
  h.textContent = new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const add = document.createElement('button');
  add.type = 'button'; add.className = 'btn btn-ghost'; add.style.cssText = 'width:auto;flex:0 0 auto;padding:7px 12px;font-size:13px;';
  add.textContent = '+ Job';
  // A window with every kind of job (Nov 2): the drop-down ran off the screen
  add.addEventListener('click', e=>{ e.stopPropagation(); acalJobMenu = false; acalJobWindow(iso); });
  const close = document.createElement('button');
  close.type = 'button'; close.setAttribute('aria-label', 'Close'); close.title = 'Close';
  close.style.cssText = 'flex:0 0 auto;width:34px;height:34px;padding:0;border:0;background:none;font-size:26px;line-height:1;cursor:pointer;color:var(--muted);border-radius:8px;';
  close.textContent = '\u00d7';
  close.addEventListener('click', ()=>{ acalSel = ''; acalJobMenu = false; acalDraw(); });
  if(!Array.isArray(acalReg) && acalPickedIso !== iso){ acalPicked = {}; acalPickedIso = iso; }
  const selAll = document.createElement('button');
  selAll.type = 'button'; selAll.id = 'acalSelAll'; selAll.className = 'btn btn-ghost'; selAll.style.cssText = 'width:auto;flex:0 0 auto;padding:7px 12px;font-size:13px;';
  selAll.textContent = 'Select all';
  selAll.addEventListener('click', e=>{
    e.stopPropagation();
    const all = winKeys.length && winKeys.every(k => acalPicked[k]);
    winKeys.forEach(k => { if(all) delete acalPicked[k]; else acalPicked[k] = true; });
    acalPickPaint(sheet);
  });
  top.appendChild(h); top.appendChild(selAll); if(iso >= todayDateStr()) top.appendChild(add); top.appendChild(close);   // no + Job on a past day (Nov 14)
  sheet.appendChild(top);
  const pickBar = document.createElement('div');
  pickBar.id = 'acalPickBar';
  sheet.appendChild(pickBar);
  sheet.__winKeys = winKeys;
  if(acalJobMenu){
    const menu = document.createElement('div');
    menu.id = 'acalJobMenu';
    menu.style.cssText = 'position:absolute;top:50px;right:12px;z-index:5;width:200px;background:#fff;border:1px solid var(--line);border-radius:12px;box-shadow:0 6px 18px rgba(19,78,74,.18);padding:4px;';
    // Filter clean and Pool drain under Work order and Task (Oct 26)
    [['wo', 'Work order', 'Work Order'], ['tk', 'Task', 'Task'], ['fc', 'Filter clean', 'fc'], ['pd', 'Drain', 'pd']].forEach(([k, label, kind])=>{
      const it = document.createElement('div');
      it.className = 'press-row';
      it.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px;border-radius:8px;font-size:14px;font-weight:600;cursor:pointer;';
      it.innerHTML = "<span style=\"font-family:'JetBrains Mono',monospace;font-size:10px;font-weight:700;width:30px;text-align:center;padding:3px 0;border-radius:6px;background:" + ACAL_TAGS[k][2] + ';color:' + ACAL_TAGS[k][3] + ';">' + ACAL_TAGS[k][0] + '</span>' + label;
      it.addEventListener('click', ()=>{ acalJobMenu = false; vjOpenManual({wo: 'Work order', tk: 'Task', fc: 'Filter clean', pd: 'Pool drain'}[k], iso); });
      menu.appendChild(it);
    });
    sheet.appendChild(menu);
  }
  const empty = !['fc', 'pd', 'wo', 'tk'].some(k => acalCount(on, k));
  if(empty){
    const p = document.createElement('div');
    p.style.cssText = 'font-size:13px;color:var(--muted);padding:6px 0 2px;';
    p.textContent = 'Nothing on this day yet.';
    sheet.appendChild(p);
    return sheet;
  }
  setTimeout(()=>{ try{ acalPickPaint(sheet); }catch(e){} }, 0);
  const badge = (k, extra)=>{
    const d = document.createElement('div');
    d.style.cssText = 'display:flex;align-items:center;gap:8px;margin:14px 0 4px;';
    d.innerHTML = "<span style=\"font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:3px 8px;border-radius:6px;background:" + ACAL_TAGS[k][2] + ';color:' + ACAL_TAGS[k][3] + ';">' + ACAL_TAGS[k][1] + '</span>'
      + (extra ? '<span style="font-size:11.5px;font-weight:600;color:var(--muted);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + acalEsc(extra) + '</span>' : '');
    sheet.appendChild(d);
  };
  // A job's row (Nov 3), each job its own block:
  //  1. its kind badge at the left (POOL DRAINS...), and at the far right
  //     Extra work, Move, then the bin
  //  2. the customer at the far left, the status in the middle, then the
  //     technician menu
  //  3. what it is (the body, the work order or task) at the left, then any
  //     extra work added, to the right of it
  const row = (name, sub, st, right, xi, tagKey, tagExtra)=>{
    const r = document.createElement('div');
    r.style.cssText = 'display:flex;flex-direction:column;gap:7px;padding:10px 0;border-bottom:1px solid var(--line);font-size:13px;';
    // 1
    const top = document.createElement('div');
    top.style.cssText = 'display:flex;align-items:center;gap:8px;';
    if(tagKey && ACAL_TAGS[tagKey]){
      const tg = document.createElement('span');
      tg.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;padding:3px 8px;border-radius:6px;white-space:nowrap;flex-shrink:0;background:" + ACAL_TAGS[tagKey][2] + ';color:' + ACAL_TAGS[tagKey][3] + ';';
      tg.textContent = ACAL_TAGS[tagKey][1];
      top.appendChild(tg);
      if(tagExtra){
        const te = document.createElement('span');
        te.style.cssText = 'font-size:11px;font-weight:600;color:var(--muted);min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        te.textContent = tagExtra;
        top.appendChild(te);
      }
    }
    const ctl = (right || []).filter(Boolean);
    const menu = ctl.length && ctl[0].tagName === 'SELECT' ? ctl.shift() : null;
    const acts = document.createElement('div');
    acts.style.cssText = 'display:flex;align-items:center;gap:6px;margin-left:auto;flex-shrink:0;';
    if(xi && !xi.done){
      const xb = document.createElement('button');
      xb.type = 'button';
      xb.textContent = xi.items.length ? 'Extra work ✓' : '+ Extra work';
      xb.style.cssText = 'flex:0 0 auto;white-space:nowrap;border:1px dashed #BFDCD8;color:var(--ink);background:#fff;border-radius:7px;padding:4px 8px;font-size:11px;font-weight:700;cursor:pointer;';
      xb.addEventListener('click', e=>{ e.stopPropagation(); acalExtraWindow(name, xi.items, xi.save); });
      acts.appendChild(xb);
    }
    ctl.forEach(el => acts.appendChild(el));
    top.appendChild(acts);
    r.appendChild(top);
    // 2
    const mid = document.createElement('div');
    mid.style.cssText = 'display:flex;align-items:center;gap:8px;';
    const nm = document.createElement('div');
    nm.style.cssText = 'flex:1 1 0;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    nm.textContent = name;
    mid.appendChild(nm);
    const badgeEl = document.createElement('span');
    badgeEl.style.cssText = 'font-size:10px;font-weight:700;color:#fff;padding:3px 7px;border-radius:6px;white-space:nowrap;flex-shrink:0;background:' + ACAL_STATES[st][1] + ';';
    badgeEl.textContent = ACAL_STATES[st][0];
    mid.appendChild(badgeEl);
    if(menu) mid.appendChild(menu);
    r.appendChild(mid);
    // 3
    const hasItems = xi && xi.items.length;
    if(sub || hasItems){
      const low = document.createElement('div');
      low.style.cssText = 'display:flex;align-items:center;gap:8px;';
      if(sub){
        const sb = document.createElement('div');
        sb.style.cssText = 'flex:0 1 auto;min-width:0;font-size:12px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        sb.textContent = sub;
        low.appendChild(sb);
      }
      if(hasItems){
        const tags = document.createElement('div');
        tags.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px;margin-left:auto;justify-content:flex-end;';
        xi.items.forEach(li=>{
          const t = document.createElement('span');
          t.style.cssText = 'background:#E9EEF0;color:#3E5560;font-size:11px;font-weight:600;padding:2px 8px;border-radius:7px;';
          t.textContent = li.description + ((Number(li.qty) || 1) > 1 ? ' × ' + Number(li.qty) : '');
          tags.appendChild(t);
        });
        low.appendChild(tags);
      }
      r.appendChild(low);
    }
    sheet.appendChild(r);
    if(lastKey && !Array.isArray(acalReg)){ acalPickWire(r, lastKey, sheet); }
    lastKey = '';
    return r;
  };
  const techText = id=>{ const s = document.createElement('span'); s.style.cssText = 'font-size:11.5px;color:var(--muted);width:84px;text-align:right;flex-shrink:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;'; s.textContent = acalTechName(id); return s; };
  // The technician menu a work order or task has (Nov 2), for a filter clean or
  // a pool drain: onPick saves it and answers true, or false if it didn't go
  const techPick = (curId, locked, onPick)=>{
    if(locked) return null;   // a finished job shows no technician menu (Nov 3)
    const sel = document.createElement('select');
    sel.style.cssText = 'width:90px;padding:4px 6px;font-size:11.5px;flex-shrink:0;';
    techniciansInOrder().forEach(t => { if(t && t.id){ const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name || 'Technician'; sel.appendChild(o); } });
    if(!Array.from(sel.options).some(o => o.value === String(curId || ''))){ const o = document.createElement('option'); o.value = String(curId || ''); o.textContent = acalTechName(curId); sel.insertBefore(o, sel.firstChild); }
    sel.value = String(curId || '');
    sel.disabled = locked;
    sel.addEventListener('change', async ()=>{
      if(!sel.value){ sel.value = String(curId || ''); return; }
      if(!(await onPick(sel.value))){ showToast('Couldn’t reach the office — try again with a connection'); acalDraw(); return; }
      try{ fieldNoteLocalChange(); }catch(e){ weirProblem('acalDayWindow', e); }
      acalDraw();
      showToast('Now on ' + acalTechName(sel.value) + '’s route');
    });
    return sel;
  };
  // Move to another day (Nov 1): the calendar-with-arrow button
  const moveBtn = opts=>{
    const m = document.createElement('button');
    m.type = 'button';
    m.title = 'Move to another day';
    m.setAttribute('aria-label', m.title);
    m.style.cssText = 'width:28px;height:28px;flex-shrink:0;border-radius:7px;border:1px solid #BFDCD8;background:#fff;color:var(--teal-deep);display:flex;align-items:center;justify-content:center;padding:0;cursor:pointer;';
    m.innerHTML = '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M10 15h6M13.5 12.5L16 15l-2.5 2.5"/></svg>';
    m._opts = Object.assign({fromIso: iso}, opts);
    m.addEventListener('click', e=>{ e.stopPropagation(); acalMoveDialog(Object.assign({fromIso: iso}, opts)); });
    return m;
  };
  // Saying "move" or "delete" in the calendar voice (Dec 13): while acalReg is a list, each job's move
  // settings and bin are noted here so the voice window can use them
  const regAdd = (kind, cid, move, bin, tech)=>{
    lastKey = '';
    if(cid && ((move && move._opts) || bin)){ const b = iso + '|' + kind + '|' + cid; seenKeys[b] = (seenKeys[b] || 0) + 1; lastKey = b + '|' + seenKeys[b]; winKeys.push(lastKey); }
    if(Array.isArray(acalReg) && cid && ((move && move._opts) || bin)) acalReg.push({key: lastKey, kind: kind, cid: String(cid), iso: iso, move: (move && move._opts) || null, bin: bin || null, tech: String(tech || (move && move._opts && move._opts.techId) || '')}); };
  on.fc.forEach(g=>{
    const fcTagExtra = g.solo ? '' : g.name + (g.tech ? ' · ' + acalTechName(g.tech) : '');
    g.rows.forEach(r => {
    // The bin (Nov 3): this customer off the day and off the route, same bin as the WorkCenter's
    let fcBin = null;
    if(r.st !== 'done'){
      fcBin = document.createElement('button');
      fcBin.type = 'button';
      fcBin.title = 'Take this filter clean off';
      fcBin.setAttribute('aria-label', fcBin.title);
      fcBin.style.cssText = 'display:inline-flex;cursor:pointer;';
      fcBin.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      fcBin.addEventListener('click', async e=>{
        e.stopPropagation();
        const who = (acalCust(r.cid) || {}).name || 'this customer';
        const ok = await confirmDialog('Take ' + who + '\u2019s filter clean off ' + h.textContent + '? It comes off the route too.', 'Take off');
        if(!ok) return;
        const grp = r.gid ? (acalOffice.filterGroups || []).find(x => x && x.id === r.gid) : null;
        if(grp){
          const ng = JSON.parse(JSON.stringify(grp));
          ng.customerIds = (ng.customerIds || []).filter(id => id !== r.cid);
          ['custTech', 'custExtra', 'custPhoto', 'custEmail', 'custPlace', 'custHold'].forEach(k=>{ if(ng[k]) delete ng[k][r.cid]; });
          if(!(await acalPushOffice('filter_group', ng, false, true))){ showToast('Couldn\u2019t reach the office \u2014 try again with a connection'); return; }
          grp.customerIds = ng.customerIds;
        }
        const sch = lsGet('scheduledFilterCleans') || [];
        const keep = [];
        sch.forEach(f=>{
          if(f && !f.reopened && f.status !== 'done' && String(f.customerId) === String(r.cid) && f.date === iso && (!r.gid || f.groupId === r.gid)){ queueOfficeWork('filter_clean', f.id, true); }
          else keep.push(f);
        });
        lsSet('scheduledFilterCleans', keep);
        try{ fieldNoteLocalChange(); }catch(err){ weirProblem('acalDayWindow', err); }
        acalDraw();
        showToast('Taken off');
      });
    }
    const fcMove = r.st === 'done' ? null : moveBtn({
      name: (acalCust(r.cid) || {}).name || 'Customer', what: 'Filter clean', techId: r.tech || '',
      onMove: async (to, tech)=>{
        // Out of its group onto its own filter clean that day, with its technician
        // and extra work; the route follows (as the website's Move does)
        const grp = r.gid ? (acalOffice.filterGroups || []).find(x => x && x.id === r.gid) : null;
        const own = String((acalCust(r.cid) || {}).technicianId || '');
        const useTech = tech || r.tech || own;
        const photo = grp && grp.custPhoto && grp.custPhoto[r.cid] !== undefined ? !!grp.custPhoto[r.cid] : !(grp && grp.photoRequired === false);
        const email = grp && grp.custEmail && grp.custEmail[r.cid] !== undefined ? !!grp.custEmail[r.cid] : !(grp && grp.emailCustomer === false);
        if(!(await acalAddFilterCleans(to, [r.cid], useTech, photo, email))) return false;
        const solo = (acalOffice.filterGroups || []).find(x => x && x.solo && x.date === to);
        const extra = (r.extra || []).filter(li => li && String(li.description || '').trim());
        if(solo && extra.length){
          const ns = JSON.parse(JSON.stringify(solo));
          ns.custExtra = ns.custExtra || {}; ns.custExtra[r.cid] = extra;
          if(await acalPushOffice('filter_group', ns)) solo.custExtra = ns.custExtra;
          const sch = lsGet('scheduledFilterCleans') || [];
          sch.forEach(f=>{ if(f && !f.reopened && f.status !== 'done' && solo && f.groupId === solo.id && String(f.customerId) === String(r.cid)){ f.lineItems = (f.lineItems || []).filter(li => li && li.replacement).concat(extra.map(li => ({description: String(li.description).trim(), qty: Number(li.qty) || 1, price: li.price === undefined ? '' : li.price}))); queueOfficeWork('filter_clean', f.id, false); } });
          lsSet('scheduledFilterCleans', sch);
        }
        if(grp && (!solo || grp.id !== solo.id)){
          const ng = JSON.parse(JSON.stringify(grp));
          ng.customerIds = (ng.customerIds || []).filter(id => id !== r.cid);
          ['custTech', 'custExtra', 'custPhoto', 'custEmail', 'custPlace', 'custHold'].forEach(k=>{ if(ng[k]) delete ng[k][r.cid]; });
          if(!(await acalPushOffice('filter_group', ng))) return false;
          grp.customerIds = ng.customerIds;
          const sch = lsGet('scheduledFilterCleans') || [];
          const keep = [];
          sch.forEach(f=>{
            if(f && !f.reopened && f.status !== 'done' && f.groupId === grp.id && String(f.customerId) === String(r.cid) && f.date === iso){ queueOfficeWork('filter_clean', f.id, true); }
            else keep.push(f);
          });
          lsSet('scheduledFilterCleans', keep);
        }
        try{ fieldNoteLocalChange(); }catch(e){ weirProblem('acalDayWindow', e); }
        return true;
      }
    });
    regAdd('Filter clean', r.cid, fcMove, fcBin, r.tech);
    row((acalCust(r.cid) || {}).name || 'Customer', '', r.st, [techPick(r.tech, r.st === 'done', async tech=>{
      // The group's own list says who does this customer; the filter clean on
      // the route (if it's been sent) follows
      const grp = r.gid ? (acalOffice.filterGroups || []).find(x => x && x.id === r.gid) : null;
      if(grp){
        const ng = JSON.parse(JSON.stringify(grp));
        ng.custTech = ng.custTech || {};
        ng.custTech[r.cid] = tech;
        if(!(await acalPushOffice('filter_group', ng))) return false;
        grp.custTech = ng.custTech;
      }
      const sched = lsGet('scheduledFilterCleans') || [];
      let n = 0;
      sched.forEach(f=>{
        if(f && !f.reopened && f.status !== 'done' && String(f.customerId) === String(r.cid) && f.date === iso && (!r.gid || f.groupId === r.gid)){
          f.technicianId = tech; queueOfficeWork('filter_clean', f.id, false); n++;
        }
      });
      if(n && !lsSet('scheduledFilterCleans', sched)){ showToast('Could not save — the phone is full'); return true; }
      return true;
    }), fcMove, fcBin], {done: r.st === 'done', items: (r.extra || []).filter(li => li && String(li.description || '').trim()), save: async items=>{
      // Extra work on the group's list for this customer (Nov 3); the filter
      // clean on the route follows, keeping any replacements it carries
      const grp = r.gid ? (acalOffice.filterGroups || []).find(x => x && x.id === r.gid) : null;
      if(grp){
        const ng = JSON.parse(JSON.stringify(grp));
        ng.custExtra = ng.custExtra || {};
        if(items.length) ng.custExtra[r.cid] = items; else delete ng.custExtra[r.cid];
        if(!(await acalPushOffice('filter_group', ng))) return false;
        grp.custExtra = ng.custExtra;
      }
      const sched = lsGet('scheduledFilterCleans') || [];
      let n = 0;
      sched.forEach(f=>{
        if(f && !f.reopened && f.status !== 'done' && String(f.customerId) === String(r.cid) && f.date === iso && (!r.gid || f.groupId === r.gid)){
          f.lineItems = (f.lineItems || []).filter(li => li && li.replacement).concat(items.map(li => ({description: String(li.description).trim(), qty: Number(li.qty) || 1, price: li.price === undefined ? '' : li.price})));
          queueOfficeWork('filter_clean', f.id, false); n++;
        }
      });
      if(n && !lsSet('scheduledFilterCleans', sched)){ showToast('Could not save — the phone is full'); return false; }
      r.extra = items;
      return true;
    }}, 'fc', fcTagExtra); });
  });
  if(on.pd.length){
    on.pd.forEach(r=>{
      const right = [techPick(r.tech, r.st === 'done', async tech=>{
        // The calendar entry at the office, and each of its drains on the route
        const real = r.entry && Array.isArray(acalOffice.drainCalendar) ? acalOffice.drainCalendar.find(x => x && x.id === r.entry.id) : null;
        if(real){
          const e = JSON.parse(JSON.stringify(real));
          e.technicianId = tech;
          if(!(await acalPushOffice('drain_entry', e))) return false;
          real.technicianId = tech;
        }
        const ids = real ? Object.keys(real.pushed || {}).map(k => real.pushed[k]).concat(real.pushedId ? [real.pushedId] : []) : [];
        const recs = lsGet('scheduledPoolDrains') || [];
        let n = 0;
        recs.forEach(x=>{
          if(x && !x.reopened && x.status !== 'done' && (ids.indexOf(x.id) !== -1 || (String(x.customerId) === String(r.cid) && x.date === iso))){
            x.technicianId = tech; queueOfficeWork('pool_drain', x.id, false); n++;
          }
        });
        if(n && !lsSet('scheduledPoolDrains', recs)){ showToast('Could not save — the phone is full'); return true; }
        return true;
      })];
      // Move (Nov 1): the day's drain and anything of it on the route, not done
      if(r.entry && r.st !== 'done') right.push(moveBtn({
        name: (acalCust(r.cid) || {}).name || 'Customer', what: 'Drain', techId: r.tech || '',
        // Its Clean & refill, when it has one not done yet: the window asks which day (Dec 2)
        refill: weirOpenRefillOf(lsGet('tasks'), r.entry.id, weirRefillGap(r.entry, acalCust(r.cid))),
        onMove: async (to, tech, refillTo)=>{
          const e = JSON.parse(JSON.stringify(r.entry));
          const c = acalCust(r.cid) || {};
          e.date = to;
          if(tech && String(tech) !== String(c.technicianId || '')) e.technicianId = tech; else delete e.technicianId;
          if(!(await acalPushOffice('drain_entry', e))) return false;
          Object.assign(r.entry, e);
          const ids = Object.keys(e.pushed || {}).map(k => e.pushed[k]).concat(e.pushedId ? [e.pushedId] : []);
          if(ids.length){
            const recs = lsGet('scheduledPoolDrains') || [];
            recs.forEach(x=>{ if(x && ids.indexOf(x.id) !== -1 && x.status !== 'done'){ x.date = to; x.technicianId = tech || c.technicianId || x.technicianId; queueOfficeWork('pool_drain', x.id, false); } });
            lsSet('scheduledPoolDrains', recs);
          }
          // The day picked for its Clean & refill
          if(refillTo){
            const list = lsGet('tasks') || [];
            const t = list.find(x => x && x.refillOf === r.entry.id && !x.done);
            if(t){
              t.date = refillTo; delete t.placeAfter;
              if(!lsSet('tasks', list)){ showToast('Could not save \u2014 the phone is full'); return false; }
              try{ if(typeof tasks !== 'undefined') tasks = list; }catch(err){ weirProblem('acalMoveDrain', err); }
              queueOfficeWork('task', t.id, false);
              try{ fieldNoteLocalChange(); }catch(err){ weirProblem('acalMoveDrain', err); }
            }
          }
          return true;
        }
      }));
      // Take it off (Nov 2): the drain, what of it is on the route, and its
      // Clean & refill, with the same bin as the WorkCenter's
      if(r.st !== 'done'){
        const bin = document.createElement('button');
        bin.type = 'button';
        bin.title = 'Take this pool drain off';
        bin.setAttribute('aria-label', bin.title);
        bin.style.cssText = 'display:inline-flex;cursor:pointer;';
        bin.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        bin.addEventListener('click', async e=>{
          e.stopPropagation();
          const who = (acalCust(r.cid) || {}).name || 'this customer';
          const ok = await confirmDialog('Take ' + who + '\u2019s pool drain off ' + h.textContent + '? It comes off the route too, with its Clean & refill.', 'Take off');
          if(!ok) return;
          if(!(await acalTakeOffDrain(r, iso))){ showToast('Couldn\u2019t reach the office \u2014 try again with a connection'); return; }
          acalDraw();
          showToast('Taken off');
        });
        right.push(bin);
        regAdd('Pool drain', r.cid, right.find(x => x && x._opts), bin, r.tech);
      }
      const pdItems = r.entry && Array.isArray(r.entry.extraWork) ? r.entry.extraWork.filter(li => li && String(li.description || '').trim()) : [];
      row((acalCust(r.cid) || {}).name || 'Customer', r.bodies.length > 1 ? r.bodies.join(', ') : '', r.st, right, !r.entry ? null : {done: r.st === 'done', items: pdItems, save: async items=>{
        // The calendar entry at the office, and its drain on the route that isn't
        // done: the first carries the items, as on the website (Nov 3)
        const real = Array.isArray(acalOffice.drainCalendar) ? acalOffice.drainCalendar.find(x => x && x.id === r.entry.id) : null;
        const e = JSON.parse(JSON.stringify(real || r.entry));
        if(items.length) e.extraWork = items; else delete e.extraWork;
        if(!(await acalPushOffice('drain_entry', e))) return false;
        if(real){ if(items.length) real.extraWork = items; else delete real.extraWork; }
        if(items.length) r.entry.extraWork = items; else delete r.entry.extraWork;
        const ids = Object.keys(e.pushed || {}).map(k => e.pushed[k]).concat(e.pushedId ? [e.pushedId] : []);
        const recs = lsGet('scheduledPoolDrains') || [];
        let placed = false, n = 0;
        recs.forEach(x=>{
          if(!x || ids.indexOf(x.id) === -1 || x.status === 'done') return;
          if(!placed && items.length){ x.lineItems = items.map(li => ({description: String(li.description).trim(), qty: Number(li.qty) || 1, price: li.price === undefined ? '' : li.price})); placed = true; }
          else x.lineItems = [];
          queueOfficeWork('pool_drain', x.id, false); n++;
        });
        if(n && !lsSet('scheduledPoolDrains', recs)){ showToast('Could not save — the phone is full'); return false; }
        return true;
      }}, 'pd');
    });
  }
  // Work orders and tasks: the technician can be changed and one taken off
  // here, as on the website
  const kinds = {wo: ['scheduledWorkOrders', 'work_order', 'work order'], tk: ['tasks', 'task', 'task']};
  // Clean & refill visits under their own CR heading (Nov 2), then the tasks
  // (Nov 3: Clean & refill goes right under the pool drains, before work orders)
  [['cr', 'tk', on.tk.filter(it => it.crLike)], ['wo', 'wo', on.wo], ['tk', 'tk', on.tk.filter(it => !it.crLike)]].forEach(([tag, k, items])=>{
    if(!items.length) return;
    items.forEach(it=>{
      const rec = it.rec;
      const c = acalCust(it.cid);
      const name = k === 'wo' ? ((c && c.name) || 'Customer') : (c ? c.name : (rec.title || 'Task'));
      const sub = k === 'wo' ? ((rec.workOrderNumber ? '#' + String(rec.workOrderNumber).padStart(4, '0') + ' · ' : '') + (rec.title || '')) : tag === 'cr' ? '' : (rec.title || '');   // the badge already says it (Nov 3)
      const right = [];
      const done = it.st === 'done';
      const sel = document.createElement('select');
      sel.style.cssText = 'width:90px;padding:4px 6px;font-size:11.5px;flex-shrink:0;';
      techniciansInOrder().forEach(t => { if(t && t.id){ const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name || 'Technician'; sel.appendChild(o); } });
      if(!Array.from(sel.options).some(o => o.value === String(rec.technicianId || ''))){ const o = document.createElement('option'); o.value = String(rec.technicianId || ''); o.textContent = acalTechName(rec.technicianId); sel.insertBefore(o, sel.firstChild); }
      sel.value = String(rec.technicianId || '');
      sel.disabled = done;
      sel.addEventListener('change', ()=>{
        const list = lsGet(kinds[k][0]) || [];
        const x = list.find(y => y && String(y.id) === String(rec.id)); if(!x) return;
        x.technicianId = sel.value;
        if(Array.isArray(x.technicianIds)) x.technicianIds = [sel.value];
        if(!lsSet(kinds[k][0], list)){ showToast('Could not save — the phone is full'); return; }
        if(k === 'tk'){ try{ if(typeof tasks !== 'undefined') tasks = list; }catch(e){ weirProblem('acalDayWindow', e); } }
        queueOfficeWork(kinds[k][1], x.id, false);
        try{ fieldNoteLocalChange(); }catch(e){ weirProblem('acalDayWindow', e); }
        acalDraw();
        showToast('Now on ' + acalTechName(sel.value) + '’s route');
      });
      if(!done) right.push(sel);   // a finished job shows no technician menu (Nov 3)
      // Move (Nov 1): to another day; the route follows
      if(!done) right.push(moveBtn({
        name: name, what: k === 'wo' ? 'Work order' + (rec.workOrderNumber ? ' #' + String(rec.workOrderNumber).padStart(4, '0') : '') : (tag === 'cr' ? 'Clean & refill' : 'Task' + (c && rec.title ? ': ' + rec.title : '')),
        techId: rec.technicianId || '',
        onMove: (to, tech)=>{
          const list = lsGet(kinds[k][0]) || [];
          const x = list.find(y => y && String(y.id) === String(rec.id)); if(!x) return false;
          // A task for several customers is one record: moving one customer's row takes only that customer
          // to the new day, as a task of its own, and the rest stay where they are (Dec 18)
          if(k === 'tk' && it.many && it.cid && (x.customerIds || []).length > 1){
            const one = JSON.parse(JSON.stringify(x));
            one.id = awcNewId('task_'); one.customerIds = [String(it.cid)]; one.date = to;
            one.seriesId = ''; one.everyWeeks = 0; one.everyDays = 0; one.done = false; delete one.doneAt; delete one.placeAfter;
            if(tech){ one.technicianId = tech; if(Array.isArray(one.technicianIds)) one.technicianIds = [tech]; }
            x.customerIds = (x.customerIds || []).filter(id => String(id) !== String(it.cid));
            list.push(one);
            if(!lsSet('tasks', list)){ showToast('Could not save — the phone is full'); return false; }
            try{ if(typeof tasks !== 'undefined') tasks = list; }catch(e){ weirProblem('acalDayWindow', e); }
            queueOfficeWork('task', one.id, false); queueOfficeWork('task', x.id, false);
            try{ fieldNoteLocalChange(); }catch(e){ weirProblem('acalDayWindow', e); }
            return true;
          }
          x.date = to;
          if(tech){ x.technicianId = tech; if(Array.isArray(x.technicianIds)) x.technicianIds = [tech]; }
          delete x.placeAfter;
          if(!lsSet(kinds[k][0], list)){ showToast('Could not save — the phone is full'); return false; }
          if(k === 'tk'){ try{ if(typeof tasks !== 'undefined') tasks = list; }catch(e){ weirProblem('acalDayWindow', e); } }
          queueOfficeWork(kinds[k][1], x.id, false);
          try{ fieldNoteLocalChange(); }catch(e){ weirProblem('acalDayWindow', e); }
          return true;
        }
      }));
      if(!done){
        const bin = document.createElement('button');
        bin.type = 'button';
        bin.title = 'Take this ' + kinds[k][2] + ' off';
        bin.setAttribute('aria-label', bin.title);
        // The same bin as the WorkCenter's (Nov 1)
        bin.style.cssText = 'display:inline-flex;cursor:pointer;';
        bin.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>';
        bin.addEventListener('click', async ()=>{
          // A task for several customers: the bin on one customer's row takes only that customer off it
          if(k === 'tk' && it.many && it.cid){
            const okOne = await confirmDialog('Take ' + String(name || 'this customer').replace(/&/g, '&amp;').replace(/</g, '&lt;') + ' off this task on ' + h.textContent + '? The other customers stay on it.', 'Take off');
            if(!okOne) return;
            const all = lsGet('tasks') || [];
            const x = all.find(y => y && String(y.id) === String(rec.id));
            if(!x) return;
            x.customerIds = (x.customerIds || []).filter(id => String(id) !== String(it.cid));
            if(!lsSet('tasks', all)) return;
            try{ if(typeof tasks !== 'undefined') tasks = all; }catch(e){ weirProblem('acalDayWindow', e); }
            queueOfficeWork('task', x.id, false);
            try{ fieldNoteLocalChange(); }catch(e){ weirProblem('acalDayWindow', e); }
            acalDraw();
            showToast('Taken off');
            return;
          }
          const ok = await confirmDialog('Take this ' + kinds[k][2] + ' off ' + h.textContent + '? It comes off the route too.', 'Take off');
          if(!ok) return;
          const list = (lsGet(kinds[k][0]) || []).filter(y => !(y && String(y.id) === String(rec.id)));
          if(!lsSet(kinds[k][0], list)) return;
          if(k === 'tk'){ try{ if(typeof tasks !== 'undefined') tasks = list; }catch(e){ weirProblem('acalDayWindow', e); } }
          queueOfficeWork(kinds[k][1], rec.id, true);
          // A Clean & refill taken off stays off (Nov 2): its drain says so
          if(tag === 'cr' && rec.refillOf && Array.isArray(acalOffice.drainCalendar)){
            const ent = acalOffice.drainCalendar.find(x => x && x.id === rec.refillOf);
            if(ent && !ent.refillMade){ ent.refillMade = true; try{ await acalPushOffice('drain_entry', ent); }catch(e){} }
          }
          try{ fieldNoteLocalChange(); }catch(e){}
          acalDraw();
          showToast('Taken off');
        });
        right.push(bin);
        regAdd(k === 'wo' ? 'Work order' : tag === 'cr' ? 'Clean & refill' : 'Task', it.cid, right.find(x => x && x._opts), bin, rec.technicianId);
      }
      row(name, sub, it.st, right, {done: done, items: (Array.isArray(rec.extraWork) ? rec.extraWork : []).filter(li => li && String(li.description || '').trim()), save: async items=>{
        // Extra work on a work order, task or Clean & refill (Nov 3): each item a
        // box to tick on the job
        const list = lsGet(kinds[k][0]) || [];
        const x = list.find(y => y && String(y.id) === String(rec.id)); if(!x) return false;
        if(items.length) x.extraWork = items; else delete x.extraWork;
        if(!lsSet(kinds[k][0], list)){ showToast('Could not save — the phone is full'); return false; }
        if(k === 'tk'){ try{ if(typeof tasks !== 'undefined') tasks = list; }catch(e){ weirProblem('acalDayWindow', e); } }
        queueOfficeWork(kinds[k][1], x.id, false);
        return true;
      }}, tag);
    });
  });
  return sheet;
}

// As on the website: quick picks or any date, and the same technician or
// another. opts: name, what, fromIso, techId, onMove(iso, techId) (true, or a
// promise of true, when moved).
function acalAddDays(iso, n){ const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

function acalMoveDialog(opts){
  const from = opts.fromIso;
  const nice = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const short = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
  const curTech = String(opts.techId || '');
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:400px;width:100%;text-align:left;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 4px;">Move to another day</h3>'
    + '<p data-sub style="font-size:13px;color:var(--muted);margin:0 0 12px;"></p>'
    + '<div data-chips style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;"></div>'
    + '<div style="font-size:12.5px;font-weight:600;color:var(--muted);margin-bottom:4px;">Or pick a date</div>'
    + '<input type="date" data-date data-nopast style="margin:0 0 12px;">'
    + '<label data-keepwrap class="inline-check" style="display:flex;white-space:normal;font-size:14px;font-weight:600;margin:0 0 8px;gap:8px;"><input type="checkbox" data-keep checked style="width:20px;height:20px;margin:0;flex:0 0 auto;"> <span data-keepword></span></label>'
    + '<select data-tech style="display:none;margin:0 0 8px;"></select>'
    + '<div style="display:flex;gap:8px;margin-top:12px;"><button type="button" class="btn btn-ghost" data-cancel style="flex:1 1 0;">Cancel</button><button type="button" class="btn btn-primary" data-go style="flex:1 1 0;">Move</button></div>';
  box.querySelector('[data-sub]').textContent = (opts.name || '') + ' \u00b7 ' + (opts.what || 'Job') + ' on ' + nice(from);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const dateEl = box.querySelector('[data-date]'), go = box.querySelector('[data-go]'), keep = box.querySelector('[data-keep]'), techSel = box.querySelector('[data-tech]');
  dateEl.value = acalAddDays(from, 1);
  // A drain with a Clean & refill also asks which day that should be (Dec 2)
  const rq = opts.refill ? weirRefillQuestion(box, box.querySelector('[data-keepwrap]'), opts.refill, from) : null;
  const chips = [];
  // Counted from today: today, tomorrow, and a week from today
  [['Today', 0], ['Tomorrow', 1], ['Next week', 7]].forEach(([w, n])=>{
    const ch = document.createElement('button');
    ch.type = 'button'; ch.className = 'btn btn-ghost';
    ch.style.cssText = 'width:auto;flex:0 0 auto;padding:7px 13px;font-size:13.5px;border-radius:999px;';
    ch.dataset.iso = acalAddDays(todayDateStr(), n);
    // each button shows its day (Dec 2)
    const lab = document.createElement('div'); lab.textContent = w;
    const dd = document.createElement('div'); dd.textContent = short(ch.dataset.iso); dd.style.cssText = 'font-size:11px;font-weight:500;opacity:.75;';
    ch.style.lineHeight = '1.2'; ch.appendChild(lab); ch.appendChild(dd);
    ch.addEventListener('click', ()=>{ dateEl.value = ch.dataset.iso; upd(); });
    box.querySelector('[data-chips]').appendChild(ch); chips.push(ch);
  });
  if(curTech) box.querySelector('[data-keepword]').textContent = 'Keep the same technician (' + acalTechName(curTech) + ')';
  else { box.querySelector('[data-keepwrap]').style.display = 'none'; keep.checked = false; }
  const none = document.createElement('option'); none.value = ''; none.textContent = curTech ? 'Pick a technician' : 'No technician';
  techSel.appendChild(none);
  techniciansInOrder().forEach(t => { if(t && t.id){ const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name || 'Technician'; techSel.appendChild(o); } });
  techSel.value = curTech;
  const upd = ()=>{
    const v = dateEl.value;
    if(rq) rq.sync(v);
    go.textContent = v ? (v === from ? 'Same day' : 'Move to ' + short(v)) : 'Move';
    go.disabled = !v || v === from || !!(rq && !rq.valid()); go.style.opacity = go.disabled ? '0.5' : '';
    chips.forEach(ch=>{ const on = ch.dataset.iso === v; ch.style.background = on ? 'var(--teal-pale)' : ''; ch.style.borderColor = on ? '#9CC5BF' : ''; });
    techSel.style.display = keep.checked ? 'none' : 'block';
  };
  dateEl.addEventListener('input', upd); dateEl.addEventListener('change', upd);
  box.addEventListener('weir-refill-change', upd);
  keep.addEventListener('change', ()=>{ if(!keep.checked && !techSel.value) techSel.value = curTech; upd(); });
  upd();
  box.querySelector('[data-cancel]').addEventListener('click', ()=> overlay.remove());
  go.addEventListener('click', async ()=>{
    const to = dateEl.value;
    if(!to || to === from) return;
    if(rq && !rq.valid()) return;
    const refillTo = rq ? rq.value() : undefined;
    const tech = keep.checked ? curTech : techSel.value;
    go.disabled = true; go.textContent = 'Moving\u2026';
    let moved = false;
    try{ moved = (await opts.onMove(to, tech, refillTo)) !== false; }catch(e){ console.warn('move failed', e); }
    overlay.remove();
    if(!moved){ showToast('Couldn\u2019t move that \u2014 check the signal and try again'); return; }
    acalDraw();
    showToast((opts.name || 'Moved') + ' moved to ' + nice(to) + (refillTo ? ', Clean & refill ' + short(refillTo) : ''));
  });
}

// + Job: the WorkCenter's own Work Order or Task form, with the day filled in
// + Job's window (Nov 2): Work order, Task, Filter clean, Pool drain and
// Clean & refill, each in its calendar color
function acalJobWindow(iso){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:380px;width:100%;text-align:left;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 2px;">Add a job</h3><p data-day style="font-size:13px;color:var(--muted);margin:0 0 12px;"></p>';
  box.querySelector('[data-day]').textContent = new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'});
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  [['wo', 'Work order'], ['tk', 'Task'], ['fc', 'Filter clean'], ['pd', 'Drain'], ['cr', 'Clean & refill']].forEach(([k, label])=>{
    const it = document.createElement('div');
    it.className = 'press-row';
    it.style.cssText = 'display:flex;align-items:center;gap:12px;padding:13px 12px;border:1px solid var(--line);border-radius:12px;margin-bottom:8px;font-size:15.5px;font-weight:600;cursor:pointer;';
    it.innerHTML = "<span style=\"font-family:'JetBrains Mono',monospace;font-size:11px;font-weight:700;width:34px;text-align:center;padding:4px 0;border-radius:6px;background:" + ACAL_TAGS[k][2] + ';color:' + ACAL_TAGS[k][3] + ';">' + ACAL_TAGS[k][0] + '</span>'
      + '<span style="flex:1;"></span><span style="color:var(--muted);font-size:20px;">\u203a</span>';
    it.children[1].textContent = label;
    it.addEventListener('click', ()=>{
      shut();
      // The same window as the voice one, blank, with this day filled in (Dec 9)
      vjOpenManual({wo: 'Work order', tk: 'Task', fc: 'Filter clean', pd: 'Pool drain', cr: 'Clean & refill'}[k], iso);
    });
    box.appendChild(it);
  });
  const cancel = document.createElement('button');
  cancel.type = 'button'; cancel.className = 'btn btn-ghost'; cancel.style.cssText = 'width:100%;margin-top:4px;';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', shut);
  box.appendChild(cancel);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
}

function acalNewJob(kind, iso, title){
  switchView('customers');
  showCustomerPane('work');
  awcKind = kind; awcView = 'main'; awcApply();
  // Finalize brings them back to the calendar, on that day (Oct 26)
  window.acalReturnTo = {kind: kind, iso: iso};
  setTimeout(()=>{
    const d = document.getElementById(kind === 'Task' ? 'awcTaskDate' : 'awcWoDate');
    if(d){ d.value = iso; d.dispatchEvent(new Event('change', {bubbles: true})); }
    // Clean & refill (Nov 2): the task's title filled in, so it shows as CR
    const t = document.getElementById('awcTaskTitle');
    if(title && kind === 'Task' && t){ t.value = title; t.dispatchEvent(new Event('input', {bubbles: true})); }
    window.scrollTo(0, 0);
  }, 50);
}

// A work order or task started from the calendar's + Job, once finalized:
// back to the calendar, on its day. Started in the WorkCenter itself, it
// stays there. True if it went back.
function acalBackAfterSave(kind){
  const r = window.acalReturnTo;
  if(!r || r.kind !== kind) return false;
  window.acalReturnTo = null;
  switchView('home');
  showHomeTab('calendar');
  acalMonth = r.iso.slice(0, 7); acalSel = r.iso; acalJobMenu = false;
  acalDraw();
  window.scrollTo(0, 0);
  return true;
}

// Customers / WorkCenter
function showCustomerPane(which){
  rememberPlace();
  const work = which === 'work';
  const a = document.getElementById('custPaneList'), b = document.getElementById('custPaneWork');
  if(!a || !b) return;
  a.style.display = work ? 'none' : '';
  b.style.display = work ? '' : 'none';
  document.getElementById('btnCustPaneList').className = 'btn ' + (work ? 'btn-ghost' : 'btn-primary');
  document.getElementById('btnCustPaneWork').className = 'btn ' + (work ? 'btn-primary' : 'btn-ghost');
  if(work) renderAppWorkCenter();
}

function applyLeftHanded(){
  document.body.classList.toggle('left-handed', !!(appSettings && appSettings.leftHanded === true));
}

function joinVisitCards(){
  const view = document.getElementById('view-visit');
  if(!view) return;
  const cards = Array.from(view.children).filter(el => el.classList && el.classList.contains('card'));
  cards.forEach(c => c.classList.remove('join-top', 'join-mid', 'join-bottom'));
  const tabs = document.getElementById('visitSectionCard');
  const wrap = document.getElementById('visitTabsWrap');
  if(tabs) tabs.classList.remove('join-top');
  if(wrap) wrap.classList.remove('joined');
  if(!tabs || getComputedStyle(tabs).display === 'none') return;
  // The tabs, then every card showing below them, in order
  const kids = Array.from(view.children);
  const at = kids.indexOf(wrap || tabs);
  const chain = [tabs].concat(kids.slice(at + 1).filter(c => c.classList && c.classList.contains('card') && getComputedStyle(c).display !== 'none'));
  if(chain.length < 2) return;
  chain.forEach((c, i)=>{
    c.classList.add(i === 0 ? 'join-top' : (i === chain.length - 1 ? 'join-bottom' : 'join-mid'));
  });
  if(wrap) wrap.classList.add('joined');
}

function startPushToTalk(){
  if(!pttSupported()){
    showToast('Voice entry needs Chrome on Android, or Safari on iPhone');
    return;
  }
  if(pttListening) return;

  const Rec = window.SpeechRecognition || window.webkitSpeechRecognition;
  pttRecognition = new Rec();
  speechUseDevice(pttRecognition);
  // Held down, so keep listening through pauses until the finger lifts
  pttRecognition.continuous = true;
  pttRecognition.interimResults = false;
  pttRecognition.lang = 'en-US';

  pttHeardSoFar = '';
  pttRecognition.onresult = (e)=>{
    for(let i = e.resultIndex; i < e.results.length; i++){
      if(e.results[i].isFinal) pttHeardSoFar += e.results[i][0].transcript + ' ';
    }
  };
  // Recognition stops itself after a pause. While the button is still held
  // that is not the end of the hold, so start it again and keep listening.
  pttRecognition.onerror = (e)=>{
    // "no-speech" and "aborted" are just silence — keep going if still held
    if(pttHolding && e && (e.error === 'no-speech' || e.error === 'aborted')) return;
    if(!pttHolding) setPttState(false);
  };

  pttRecognition.onend = ()=>{
    if(pttHolding){
      try{
        pttRecognition.start();      // still held, so resume listening
        return;
      }catch(err){
        // Occasionally the engine needs a moment before it will restart
        setTimeout(()=>{
          if(!pttHolding) return;
          try{ pttRecognition.start(); }catch(e2){}
        }, 120);
        return;
      }
    }

    setPttState(false);
    // Everything heard across the whole hold is applied in one go on release
    const applied = parseSpokenReadings(pttHeardSoFar);
    if(applied.length) showToast('Got ' + applied.join(', '));
    else if(pttHeardSoFar.trim()) showToast('Didn\'t catch a reading in that');
    pttHeardSoFar = '';
  };

  try{
    pttHolding = true;
    pttRecognition.start();
    setPttState(true);
    showToast('Listening — keep holding');
  }catch(e){
    pttHolding = false;
    setPttState(false);
  }
}

function stopPushToTalk(){
  // Clearing this first is what tells onend the hold is genuinely over
  pttHolding = false;
  if(pttRecognition){
    try{ pttRecognition.stop(); }catch(e){}
  }
  setPttState(false);
}

function goToVisitStep(step){
  currentVisitStep = step;
  applyVisitStep();
  // The pool's buttons and the notes are put in place now, before the page is
  // drawn (Oct 8: on a timer they arrived a frame late and pushed the photos
  // down — the stutter on the after-photos page)
  try{ drawServiceTasks(); }catch(e){ weirProblem('goToVisitStep', e); }
  try{ placeVisitNotes(); }catch(e){ weirProblem('goToVisitStep', e); }
}

function fountainFieldIds(){
  const ids = [];
  // Whichever fountain is open, for whichever customer — a custom setup has
  // its own field ids and the global list would miss them entirely.
  const lists = currentVisitCustomerId
    ? listsForBody(currentVisitCustomerId, currentVisitFountainId || 'fountain', 'fountain')
    : chemConfig.fountain;
  (lists.chemicals || []).forEach(item => ids.push(fieldId('fountain','chem',item.key)));
  (lists.dosages || []).forEach(item => ids.push(fieldId('fountain','dose',item.key)));
  ids.push('inFountainNotes');
  return ids;
}

function stashFountainDraft(){
  if(currentVisibleSection !== 'fountain' || !currentVisitFountainId) return;
  const draft = {};
  fountainFieldIds().forEach(id=>{
    const el = document.getElementById(id);
    if(el) draft[id] = el.value;
  });
  draft.__photo = fountainPhotoController.getData() || null;
  draft.__beforePhoto = fountainBeforePhotoController.getData() || null;
  draft.__photos = fountainPhotoController.getAll();
  draft.__beforePhotos = fountainBeforePhotoController.getAll();
  fountainDraftValues[currentVisitFountainId] = draft;
}

function restoreFountainDraft(fountainId){
  const draft = fountainDraftValues[fountainId];
  fountainFieldIds().forEach(id=>{
    const el = document.getElementById(id);
    if(el) el.value = draft && draft[id] !== undefined ? draft[id] : '';
  });
  fountainPhotoController.clear();
  fountainBeforePhotoController.clear();
  if(draft && (draft.__photos || draft.__photo)) fountainPhotoController.setAll(draft.__photos || [draft.__photo]);
  if(draft && (draft.__beforePhotos || draft.__beforePhoto)) fountainBeforePhotoController.setAll(draft.__beforePhotos || [draft.__beforePhoto]);
}

// Puts a finished body of water's readings back on screen. The values are held
// in the package until the visit is submitted, so coming back to a completed
// tab should show what was recorded rather than a blank form with the quick
// buttons still lit.
function restoreFinishedSection(type){
  const cid = currentVisitCustomerId;
  if(!cid) return false;
  const pkg = loadVisitPackage(cid);
  if(!pkg) return false;

  const sectionId = type === 'fountain' ? currentVisitFountainId : type;
  const reading = (pkg.sections || {})[sectionId];
  if(!reading) return false;
  // A correction fills each page once; coming back to a tab must not wipe what was changed
  if(correctionJob && correctionJob.customerId === cid){
    if(correctionJob.prefilled[sectionId]) return false;
    correctionJob.prefilled[sectionId] = true;
  }

  const lists = listsForBody(cid, sectionId, type);
  (lists.chemicals || []).forEach(item=>{
    const el = document.getElementById(fieldId(type, 'chem', item.key));
    if(el && reading[item.key] !== undefined) el.value = reading[item.key];
  });
  (lists.dosages || []).forEach(item=>{
    const el = document.getElementById(fieldId(type, 'dose', item.key));
    if(el && reading[item.key] !== undefined) el.value = reading[item.key];
  });

  const notesId = type === 'pool' ? 'inNotes'
    : (type === 'spa' ? 'inSpaNotes' : 'inFountainNotes');
  const notes = document.getElementById(notesId);
  if(notes && reading.notes !== undefined) notes.value = reading.notes;
  // The after-photos buttons pressed on that visit (Oct 3)
  if(type === 'pool'){
    visitTasksDone = SERVICE_TASKS.filter(t => reading[SERVICE_TASK_FIELDS[t]]);
    try{ drawServiceTasks(); }catch(e){ weirProblem('restoreFinishedSection', e); }
  }

  // Photos come back too — they are part of what was recorded
  const after = type === 'pool' ? poolPhotoController
    : (type === 'spa' ? spaPhotoController : fountainPhotoController);
  if(after && reading.photo) after.setAll([reading.photo].concat(reading.photoMore || []));
  const before = beforeControllerFor(type);
  if(before && reading.beforePhoto) before.setAll([reading.beforePhoto].concat(reading.beforePhotoMore || []));
  // The gate photo belongs to whichever body of water was serviced last, not
  // to the pool. Restoring it only on the pool meant one taken on a spa or a
  // fountain vanished as soon as the technician looked at another section.
  if(reading.gatePhoto && typeof gatePhotoController !== 'undefined'){
    gatePhotoController.setAll([reading.gatePhoto].concat(reading.gatePhotoMore || []));
  }
  if(reading.video) restoreVisitVideos([reading.video].concat(reading.videoMore || []));

  return true;
}

function showVisitSection(sectionId){
  // A skipped body whose required photo or note was taken away: nowhere else
  // until they're back, or it's unskipped
  if(skippedScreenFor && sectionId !== skippedScreenFor && skippedProofMissing(skippedScreenFor)){
    const need = document.getElementById('skippedNeed');
    const msg = 'Take a photo and write a note for the skipped ' + skippedLabel(skippedScreenFor) + ' before moving on, or press Unskip.';
    if(need){ need.textContent = msg; need.style.display = 'block'; }
    showToast(msg);
    return;
  }
  // Preserve whatever's in progress before leaving the current section
  stashFountainDraft();
  if(currentVisibleSection){
    const key = currentVisibleSection === 'fountain' ? currentVisitFountainId : currentVisibleSection;
    if(key) visitStepBySection[key] = currentVisitStep;
  }

  hideAllVisitSections();

  if(sectionId === 'history'){
    currentVisibleSection = 'history';
    document.getElementById('visitHistorySection').style.display = 'block';
    renderVisitHistorySeg();
    renderVisitHistory();
    renderVisitSectionButtons();
    window.scrollTo({top: 0, behavior: 'smooth'});
    return;
  }

  if(sectionId === 'equipment'){
    currentVisibleSection = 'equipment';
    const customer = customers.find(c => c.id === currentVisitCustomerId);
    loadEquipmentForCustomer(customer);
    document.getElementById('visitEquipmentSection').style.display = 'block';
    renderVisitSectionButtons();
    try{ syncStepChrome(); }catch(e){ weirProblem('showVisitSection', e); }   // its bottom bar goes (Oct 28)
    window.scrollTo({top: 0, behavior: 'smooth'});
    return;
  }

  if(pendingVisit && pendingVisit.customerId === currentVisitCustomerId
     && pendingVisit.doneSections[sectionId] === 'skipped'){
    showSkippedScreen(sectionId);
    return;
  }

  currentVisitStep = visitStepBySection[sectionId] || 1;

  if(sectionId === 'pool'){
    visitVoiceController.setTarget(buildVoiceFieldsForType('pool'), renderStripPreview);
    currentVisibleSection = 'pool';
    renderStripPreview();
  } else if(sectionId === 'spa'){
    visitVoiceController.setTarget(buildVoiceFieldsForType('spa'), renderSpaStripPreview);
    currentVisibleSection = 'spa';
    renderSpaStripPreview();
  } else {
    currentVisitFountainId = sectionId;
    const customer = customers.find(c => c.id === currentVisitCustomerId);
    // Every body of water uses the same wording for this step; the fountain's
    // own name is already shown on its tab above.
    document.getElementById('visitFountainTitle').textContent = 'Chemical Readings';
    visitVoiceController.setTarget(buildVoiceFieldsForType('fountain'), function(){});
    currentVisibleSection = 'fountain';
    // renderAllConfigFields rebuilds EVERY section's inputs, not just this
    // fountain's — which blanked anything already typed for the pool or spa.
    // Hold the whole visit before rebuilding and put it back afterwards.
    captureVisitDraft();
    renderAllConfigFields();
    restoreVisitDraft(currentVisitCustomerId);
    restoreFountainDraft(sectionId);
  }
  // If this body was already finished, put what was recorded back on screen.
  // Done after the section is visible so the fields exist to write into.
  restoreFinishedSection(currentVisibleSection);

  renderVisitSectionButtons();
  applyVisitStep();
}

async function requestVisitWakeLock(){
  if(!('wakeLock' in navigator)) return;
  try{
    visitWakeLock = await navigator.wakeLock.request('screen');
  }catch(e){
    visitWakeLock = null;
  }
}

async function releaseVisitWakeLock(){
  if(visitWakeLock){
    try{ await visitWakeLock.release(); }catch(e){ weirProblem('releaseVisitWakeLock', e); }
    visitWakeLock = null;
  }
}

function captureVisitDraft(){
  if(!currentVisitCustomerId) return;
  const view = document.getElementById('view-visit');
  if(!view) return;
  const values = {};
  view.querySelectorAll('input, textarea, select').forEach(el=>{
    if(!el.id) return;
    if(el.type === 'file') return;
    values[el.id] = el.type === 'checkbox' ? el.checked : el.value;
  });
  visitDraft = {
    customerId: currentVisitCustomerId,
    values,
    section: currentVisibleSection,
    step: currentVisitStep,
    fountainId: currentVisitFountainId
  };
}

function vipDb(){
  if(vipDbPromise) return vipDbPromise;
  vipDbPromise = new Promise((resolve, reject)=>{
    if(!window.indexedDB){ reject(new Error('no indexeddb')); return; }
    let req;
    try{ req = indexedDB.open(VIP_DB, 1); }catch(e){ reject(e); return; }
    req.onupgradeneeded = ()=>{ const db = req.result; if(!db.objectStoreNames.contains(VIP_STORE)) db.createObjectStore(VIP_STORE); };
    req.onsuccess = ()=> resolve(req.result);
    req.onerror = ()=> reject(req.error || new Error('indexeddb failed'));
  });
  return vipDbPromise;
}

function vipDo(mode, fn){
  return vipDb().then(db => new Promise((resolve, reject)=>{
    const tx = db.transaction(VIP_STORE, mode);
    let req;
    try{ req = fn(tx.objectStore(VIP_STORE)); }catch(e){ reject(e); return; }
    tx.oncomplete = ()=> resolve(req && 'result' in req ? req.result : undefined);
    tx.onerror = ()=> reject(tx.error || new Error('transaction failed'));
  }));
}

function vipControllers(){
  return {pool: poolPhotoController, spa: spaPhotoController, fountain: fountainPhotoController, gate: gatePhotoController,
          poolBefore: poolBeforePhotoController, spaBefore: spaBeforePhotoController, fountainBefore: fountainBeforePhotoController};
}

async function saveVisitInProgress(){
  if(vipRestoring) return;
  if(typeof correctionJob !== 'undefined' && correctionJob) return;      // a correction is never kept as a new report
  if(!currentVisitCustomerId){ return; }
  // Only a report still open: on screen, or left open while on another tab.
  // One finished or cancelled is never kept again.
  if(currentViewName !== 'visit' && !visitLeftOpenFor) return;
  try{ captureVisitDraft(); }catch(e){ weirProblem('saveVisitInProgress', e); }
  try{ if(currentVisitFountainId && typeof stashFountainDraft === 'function') stashFountainDraft(); }catch(e){ weirProblem('saveVisitInProgress', e); }
  const photos = {};
  Object.entries(vipControllers()).forEach(([k, c])=>{ try{ const a = c && c.getAll(); if(a && a.length) photos[k] = a.slice(); }catch(e){ weirProblem('saveVisitInProgress', e); } });
  const rec = {date: todayDateStr(), user: currentUser ? String(currentUser.id) : '', customerId: currentVisitCustomerId,
    draft: visitDraft, section: currentVisibleSection, step: currentVisitStep, fountainId: currentVisitFountainId,
    fountainDrafts: fountainDraftValues || {}, photos, savedAt: Date.now()};
  const sig = JSON.stringify([rec.customerId, rec.draft && rec.draft.values, rec.section, rec.step, rec.fountainId,
    Object.keys(photos).map(k => k + ':' + photos[k].map(x => String(x).length + String(x).slice(-24)).join(',')),
    Object.keys(rec.fountainDrafts).map(k => k + ':' + JSON.stringify(rec.fountainDrafts[k]).length)]);
  if(sig === vipLastSig) return;
  vipLastSig = sig;
  try{ await vipDo('readwrite', st => st.put(rec, VIP_KEY)); }catch(e){ weirProblem('saveVisitInProgress', e); }
}

function forgetVisitInProgress(){
  vipLastSig = '';
  try{ vipDo('readwrite', st => st.delete(VIP_KEY)).catch(()=>{}); }catch(e){}
}

// Opening again the same day: straight back into the report, as it was
async function restoreVisitInProgress(){
  let rec = null;
  try{ rec = await vipDo('readonly', st => st.get(VIP_KEY)); }catch(e){ return false; }
  if(!rec || !rec.customerId) return false;
  const who = currentUser ? String(currentUser.id) : '';
  const c = customers.find(x => x && x.id === rec.customerId);
  if(rec.date !== todayDateStr() || (rec.user && rec.user !== who) || !c){ forgetVisitInProgress(); return false; }
  const hasPhotos = Object.keys(rec.photos || {}).length > 0;
  const vals = (rec.draft && rec.draft.values) || {};
  const typed = Object.keys(vals).some(k => vals[k] !== '' && vals[k] !== false && vals[k] !== null);
  if(!hasPhotos && !typed && !(pendingVisit && pendingVisit.customerId === rec.customerId)){ forgetVisitInProgress(); return false; }
  vipRestoring = true;
  try{
    try{ selectedHomeDay = DAYS_OF_WEEK[new Date().getDay()]; weekOffset = 0; }catch(e){ weirProblem('restoreVisitInProgress', e); }
    await openVisit(rec.customerId);
    await new Promise(r => setTimeout(r, 250));
    if(currentVisitCustomerId !== rec.customerId) return false;
    fountainDraftValues = rec.fountainDrafts || {};
    if(rec.section){ try{ showVisitSection(rec.section); }catch(e){} }
    visitDraft = Object.assign({}, rec.draft || {}, {customerId: rec.customerId});
    try{ restoreVisitDraft(rec.customerId); }catch(e){}
    const ctl = vipControllers();
    Object.keys(rec.photos || {}).forEach(k=>{
      // A fountain's photos belong to the fountain they were taken at
      if((k === 'fountain' || k === 'fountainBefore') && rec.fountainId && currentVisitFountainId !== rec.fountainId) return;
      try{ if(ctl[k]) ctl[k].setAll(rec.photos[k]); }catch(e){ weirProblem('restoreVisitInProgress', e); }
    });
    if(rec.step){ try{ goToVisitStep(rec.step); }catch(e){ weirProblem('restoreVisitInProgress', e); } }
    showToast('Your report for ' + (c.name || 'this customer') + ' was kept — carry on where you left off');
    return true;
  }finally{
    vipRestoring = false;
    vipLastSig = '';
  }
}

// Bringing the report back, with a second and third try if the first one finds
// the app not ready, and again whenever the app comes back to the front while
// a kept report is waiting (Nov 6). A report finished, cancelled or deliberately
// left is forgotten, so one still kept was lost by accident.
async function restoreKeptReport(tries){
  tries = tries || 0;
  let ok = false;
  try{ ok = await restoreVisitInProgress(); }catch(e){ weirProblem('restoreKeptReport', e); }
  if(ok) return true;
  if(tries >= 2) return false;
  let rec = null;
  try{ rec = await vipDo('readonly', st => st.get(VIP_KEY)); }catch(e){}
  if(!rec || !rec.customerId) return false;
  await new Promise(r => setTimeout(r, tries ? 2500 : 1200));
  if(currentViewName === 'visit' || vipRestoring) return true;
  return restoreKeptReport(tries + 1);
}

// Was a report still open when the technician switched tabs? If so, coming
// back to Today reopens it. If they had already returned to the route, Today
// shows the route — which is what it should have done all along.
function visitHasWorkInProgress(){
  return !!(visitLeftOpenFor && customers.some(c => c.id === visitLeftOpenFor));
}

function restoreVisitDraft(customerId){
  if(!visitDraft.customerId || visitDraft.customerId !== customerId) return false;
  Object.keys(visitDraft.values).forEach(id=>{
    const el = document.getElementById(id);
    if(!el) return;
    if(el.type === 'checkbox') el.checked = visitDraft.values[id];
    else el.value = visitDraft.values[id];
    // Let the quick buttons re-mark themselves against the restored value
    el.dispatchEvent(new Event('input', {bubbles:true}));
  });
  return true;
}

// Is there anything to lose by leaving? Either something typed and not yet
// saved, or a section already saved during this same visit. The second case
// used to be missed entirely: once a technician saved the pool, leaving was
// treated as having nothing to discard, so the half-report stayed behind.
function visitHasAnything(){
  return hasUnsavedSectionData() || visitSavedReadings.length > 0;
}

async function removeVisitSavedReadings(){
  for(const rec of visitSavedReadings){
    try{
      const list = await loadReadings(rec.customerId, rec.type);
      const left = (list || []).filter(r => r.id !== rec.id);
      if(left.length !== (list || []).length){
        await saveReadings(rec.customerId, left, rec.type);
      }
    }catch(e){
      // One failure must not stop the rest being removed
    }
  }
  visitSavedReadings = [];
  readingsCache = {};
}

// Throws away everything typed for the current visit that hasn't been saved
async function discardVisitInProgress(){
  // Nothing held for this customer survives a cancelled report
  if(currentVisitCustomerId) clearVisitPackage(currentVisitCustomerId);
  poolServicePressed = {customerId: null, on: {}};
  visitTasksDone = []; try{ drawServiceTasks(); }catch(e){}
  // Anything already written for this visit goes too — cancelling means there
  // should be no report at all, not a partial one.
  await removeVisitSavedReadings();

  const view = document.getElementById('view-visit');
  if(view){
    view.querySelectorAll('input, textarea').forEach(el=>{
      if(el.type === 'file') return;
      if(el.type === 'checkbox') el.checked = false;
      else el.value = '';
    });
  }
  [poolPhotoController, spaPhotoController, fountainPhotoController].forEach(ctrl=>{
    if(ctrl) ctrl.clear();
  });
  ['pool','spa','fountain'].forEach(t=>{
    const b = beforeControllerFor(t);
    if(b) b.clear();
  });
  visitDraft = {customerId: null, values: {}, section: null, step: 1}; forgetVisitInProgress();
  visitLeftOpenFor = null;
  fountainDraftValues = {};
  visitStepBySection = {};
  currentVisibleSection = null;
  currentVisitStep = 1;

  // The ticks against each body of water live here. Without clearing it,
  // reopening the customer reused the old list and showed the pool as done
  // even though the report had been thrown away.
  pendingVisit = null;
  visitSavedReadings = [];
  // Cancelling the report that was open also ends a correction on it, so the next report doesn't carry its yellow banner (Dec 16)
  if(correctionJob){ correctionJob = null; }
  try{ syncCorrectionBanner(); }catch(e){}
}

function pushGuardEntry(){
  try{
    history.pushState({poollog:true}, '');
    guardDepth++;
    backGuardArmed = true;
    return true;
  }catch(e){
    return false;
  }
}

// Only ever called from a real user gesture. That matters: Chrome marks any
// history entry pushed WITHOUT a gesture as skippable and the back button
// jumps straight past it, so a guard pushed from anywhere else is imaginary.
function armBackButton(){
  let tries = 0;
  while(guardDepth < GUARD_TARGET && tries < GUARD_TARGET){
    if(!pushGuardEntry()) break;
    tries++;
  }
}

// Where exactly the app is (Oct 3): the tab, and within it the sub-tab, the
// day on show, the customer whose reports are open, the technician's route.
// Back returns to the last one, like a browser's.
function snapshotPlace(){
  const shown = id => { const el = document.getElementById(id); return !!(el && el.style.display !== 'none' && el.offsetParent !== null); };
  const place = {
    view: currentViewName,
    section: currentVisibleSection,
    fountainId: currentVisitFountainId,
    step: currentVisitStep,
    customerId: currentVisitCustomerId
  };
  try{
    if(currentViewName === 'home'){ place.homeDay = selectedHomeDay; place.weekOffset = weekOffset; }
    if(currentViewName === 'customers'){
      place.pane = shown('custPaneWork') ? 'work' : 'list';
      if(place.pane === 'work'){ place.awcKind = awcKind; place.awcView = awcView; }
    }
    if(currentViewName === 'report'){
      place.reportMode = reportMode;
      const sel = document.getElementById('reportCustomerSelect');
      place.reportCustomer = sel ? sel.value : '';
      place.reportOpen = reportOpenKey || null;
    }
    if(currentViewName === 'technicians'){
      place.routeTech = shown('techRouteCard') ? selectedTechId : null;
      place.techDay = techRouteDay;
      place.techWeek = techRouteWeekOffset;
    }
  }catch(e){}
  return place;
}

function rememberPlace(){
  if(navigatingBack) return;
  const place = snapshotPlace();
  const last = navStack[navStack.length - 1];
  if(samePlace(last, place)) return;
  navStack.push(place);
  if(navStack.length > NAV_STACK_LIMIT) navStack.shift();
}

// Puts the app back at a remembered place
async function restorePlace(p){
  navigatingBack = true;
  try{
    const leaving = currentViewName;
    switchView(p.view, {skipRefresh: true});
    // Back within Today (or out of a report) keeps the day; Back from another
    // tab lands on today, like pressing the Today tab (Oct 15)
    if(p.view === 'home' && p.homeDay){
      if(leaving === 'home' || leaving === 'visit'){ selectedHomeDay = p.homeDay; weekOffset = p.weekOffset || 0; }
      else { selectedHomeDay = DAYS_OF_WEEK[new Date().getDay()]; weekOffset = 0; }
      try{ renderHomeList(); }catch(e){}
    }
    if(p.view === 'customers'){
      showCustomerPane(p.pane || 'list');
      if(p.pane === 'work' && typeof awcApply === 'function'){
        awcKind = p.awcKind || awcKind; awcView = p.awcView || 'main';
        try{ awcApply(); }catch(e){}
      }
    }
    if(p.view === 'report'){
      if(isAdminUser() && p.reportMode) setReportMode(p.reportMode);
      const sel = document.getElementById('reportCustomerSelect');
      if(sel){
        populateCustomerSelect(sel, 'Add a customer first');
        sel.value = p.reportCustomer || '';
        syncReportCustomerSearchField();
        if(sel.value){
          await refreshDateSelector(sel.value);
          if(p.reportOpen){
            const ds = document.getElementById('reportReadingSelect');
            if(ds) ds.value = p.reportOpen;
            await renderDateReport(sel.value, p.reportOpen);
          }
        } else {
          reportRowsCustomer = null; reportRowsList = []; reportOpenKey = null;
          putReportBackHome(); drawReportRows();
        }
      }
    }
    if(p.view === 'technicians'){
      const t = p.routeTech && (adminTechnicians || []).find(x => x && x.id === p.routeTech)
        || (p.routeTech && (typeof technicians !== 'undefined') && technicians.find(x => x && x.id === p.routeTech));
      if(t){
        openTechRoute(t);
        techRouteDay = p.techDay || techRouteDay; techRouteWeekOffset = p.techWeek || 0;
        renderTechRoute();
      } else {
        renderTechList();
      }
    }
  } finally {
    setTimeout(()=>{ navigatingBack = false; }, 0);
  }
}

// Returns to the most recent place that is not where we already are
function goBackOnePlace(){
  // The stack holds places already left — the current one was never pushed —
  // so the top of it IS the previous place. Popping first would skip one.
  const here = snapshotPlace();
  while(navStack.length){
    const p = navStack.pop();
    // Never retrace into a service report. Backing out of a tab means the
    // technician wants the route, not to be dropped inside a half-finished
    // visit they have to escape from again.
    if(p.view === 'visit') continue;
    if(samePlace(p, here)) continue;          // already there
    return p;
  }
  return null;
}

// The date a visit should be recorded against. Normally today, but when an
// admin services a day other than today, the report belongs to that day so it
// counts against that route rather than appearing on today's.
// When the work was actually done, which is today whichever day's route is
// being looked at. Servicing a Wednesday customer on a Monday is still a
// Monday visit: that is the date the customer sees on their report, and the
// date that puts them in Serviced today.
function visitDateStr(){
  return todayDateStr();
}

// The day whose route is on screen. Used for deciding what is due, never for
// stamping work that has just been done.
function routeDateStr(){
  const d = dateForWeekday(selectedHomeDay);
  if(!d) return todayDateStr();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10);
}

// A timestamp for that date. Same clock time, so duration and ordering still
// make sense, but on the correct day.
function visitTimestamp(){
  return new Date().toISOString();
}

function viewingToday(){
  const d = dateForWeekday(selectedHomeDay);
  if(!d) return false;
  return d.toDateString() === new Date().toDateString();
}

// Bodies of water already filled in for this customer but not yet submitted
function heldSectionsFor(customerId){
  const out = {};
  const pkg = loadVisitPackage(customerId);
  if(!pkg) return out;
  Object.keys(pkg.sections || {}).forEach(id=>{
    const r = pkg.sections[id];
    if(r && r.id) out[id] = r.id;
  });
  return out;
}

function sectionsAlreadyDoneToday(customer){
  const done = {};
  if(!customer) return done;

  // A customer sent back for a redo starts from scratch. Their earlier reports
  // still stand, but none of those bodies of water count as done for this
  // visit — otherwise the redo ticks them off and the technician can only
  // service whichever one happened to be left, and the report goes out short.
  if(customer.pendingRedo) return done;
  const todayStr = todayDateStr();
  const sameDay = r => r && r.date && String(r.date).slice(0, 10) === todayStr;
  const firstToday = (key)=>{
    try{
      const list = lsGet(key);
      return Array.isArray(list) ? list.find(sameDay) : null;
    }catch(e){ return null; }
  };

  if(customer.hasPool){
    const hit = firstToday('readings:' + customer.id);
    if(hit) done.pool = hit.id;
  }
  if(customer.hasSpa){
    const hit = firstToday('spaReadings:' + customer.id);
    if(hit) done.spa = hit.id;
  }
  (customer.fountains || []).forEach(f=>{
    const fid = typeof f === 'string' ? f : f.id;
    if(!fid) return;
    const hit = firstToday('fountainReadings:' + customer.id + ':' + fid);
    if(hit) done[fid] = hit.id;
  });
  return done;
}

function openVisit(...args){
  // A different customer's visit starts with no after-photos buttons pressed (Oct 3)
  try{
    const id = args[0] && typeof args[0] === 'object' ? args[0].id : args[0];
    if(!(pendingVisit && pendingVisit.customerId === id)) visitTasksDone = [];
  }catch(e){}
  return isAdminUser() ? adminVersion_openVisit.apply(this, args) : techVersion_openVisit.apply(this, args);
}

async function adminVersion_openVisit(customerId){
  // Admins can service any day — useful for catching up or working ahead.
  // It confirms first, and says plainly what date the report will carry.
  const resumingThisReport = !!(pendingVisit && pendingVisit.customerId === customerId);
  if(!viewingToday() && !resumingThisReport){
    const d = dateForWeekday(selectedHomeDay);
    const when = d ? d.toLocaleDateString(undefined, {weekday:'long', month:'short', day:'numeric'}) : selectedHomeDay;
    const today = new Date().toLocaleDateString(undefined, {weekday:'long', month:'short', day:'numeric'});
    const ok = await confirmDialog(
      'This route is for ' + when + ', but today is ' + today + '. '
      + 'The report will be dated ' + when + ' so it counts against that day\u2019s route. Continue?',
      'Service anyway');
    if(!ok) return;
  }

  // A part-finished report for somebody else. Only one visit can be in
  // progress at a time, so say plainly what will be lost before losing it.
  // Checked before the generic warning below, which says far less.
  const other = otherOpenPackage(customerId);
  if(!other && currentVisitCustomerId && currentVisitCustomerId !== customerId
     && hasUnsavedSectionData()){
    const confirmed = await confirmDialog('You have unsaved readings for this visit. Switching customers will discard them. Continue?', 'Discard & switch');
    if(!confirmed) return;
  }

  if(other){
    const who = customers.find(x => x.id === other.customerId);
    const bodies = Object.keys(other.pkg.sections || {}).length;
    const ok = await confirmDialog(
      'You have a service report part-finished for '
      + (who ? who.name : 'another customer') + ' \u2014 '
      + bodies + ' body of water' + (bodies === 1 ? '' : 's') + ' filled in but not submitted.'
      + '\n\nStarting a report here will throw that away. It cannot be recovered.',
      'Discard and start here');
    if(!ok) return;
    clearVisitPackage(other.customerId);
    if(pendingVisit && pendingVisit.customerId === other.customerId) pendingVisit = null;
  }

  // A fresh visit — nothing saved yet that a cancel should undo
  if(currentVisitCustomerId !== customerId) visitSavedReadings = [];

  const customer = customers.find(c => c.id === customerId);
  if(!customer) return;

  // The customer must be set BEFORE the fields are built, because
  // renderAllConfigFields reads currentVisitCustomerId to decide whose custom
  // setup to use. Rendering first meant every visit was laid out with the
  // PREVIOUS customer's chemicals — so a custom setup showed up on whoever
  // came before them on the route.
  currentVisitCustomerId = customerId;
  currentVisitFountainId = null;

  chemConfig = loadChemConfig();
  renderAllConfigFields();
  refreshDynamicFieldLabels();

  if(!pendingVisit || pendingVisit.customerId !== customerId){
    pendingVisit = {
      customerId,
      neededSections: computeNeededSections(customer),
      // Bodies serviced earlier today, plus anything held from a visit that
      // was interrupted — a dead battery must not cost the technician work.
      doneSections: Object.assign(
        sectionsAlreadyDoneToday(customer),
        heldSectionsFor(customerId))
    };
    // Which day's visit this is, and where the phone is as the report starts
    visitRouteDay = (typeof isoForDay === 'function' && selectedHomeDay) ? isoForDay(selectedHomeDay) : todayDateStr();
    visitLocation = {customerId: customerId, start: null, end: null};
    grabVisitLocation('start');
    visitStepBySection = {};
    fountainDraftValues = {};
    // Also clear the live step, otherwise showVisitSection saves the previous
    // customer's position back into the map before reading it
    currentVisibleSection = null;
    currentVisitStep = 1;
    startVisitTimer();
  } else if(!visitTimerRunning){
    startVisitTimer();
  }

  document.getElementById('visitCustomerName').textContent = customer.name;

  isFilterCleanVisit = detectFilterCleanVisit(customerId);
  gatePhotoController.clear();
  clearVisitVideo();
  resetDoseRuleTracking();
  clearCustomPhotoData();
  syncGatePhotoBlock();

  // A filter clean gets its own wording, and skips the equipment toggles
  const beforeCard = document.getElementById('visitPoolBeforePhotoSection');
  const afterCard = document.getElementById('visitPoolPhotoSection');
  if(beforeCard){
    const h = beforeCard.querySelector('h2');
    const p = beforeCard.querySelector('.voice-hint');
    if(h) h.textContent = isFilterCleanVisit ? 'Before photos' : 'Before photos';
    if(p) p.textContent = isFilterCleanVisit
      ? 'Tap a photo to access the delete button.'
      : 'Tap a photo to access the delete button.';
  }
  if(afterCard){
    const p2 = afterCard.querySelector('.voice-hint');
    if(p2) p2.textContent = isFilterCleanVisit
      ? 'Tap a photo to access the delete button.'
      : 'Tap a photo to access the delete button.';
  }

  if(isFilterCleanVisit){
    const box = document.getElementById('poolServiceChecks');
    if(box){ box.style.display = 'none'; box.innerHTML = ''; }
    poolSaltCellEl = null; try{ drawServiceTasks(); }catch(e){}
  } else {
    renderPoolServiceChecks(customer);
  }
  renderVisitSectionButtons();
  hideAllVisitSections();
  switchView('visit');
  applyVoiceModeSetting();
  if(appSettings.voiceModeEnabled){
    requestVisitWakeLock();
  }

  const resuming = visitDraft.customerId === customerId;
  if(pendingVisit.neededSections.length > 0){
    // Go back to the section and step they were on, not the beginning
    const target = (resuming && visitDraft.section
      && pendingVisit.neededSections.indexOf(visitDraft.section) !== -1)
      ? visitDraft.section
      // Open on the first body of water still outstanding. Landing on one that
      // was already serviced this morning makes the technician hunt for the
      // tab that actually needs doing.
      : (pendingVisit.neededSections.find(id => pendingVisit.doneSections[id] === undefined)
         || pendingVisit.neededSections[0]);
    if(resuming && visitDraft.fountainId) currentVisitFountainId = visitDraft.fountainId;
    if(resuming && visitDraft.step) visitStepBySection[target] = visitDraft.step;
    showVisitSection(target);
  }

  // Put back anything they had typed but not yet saved
  if(resuming){
    restoreVisitDraft(customerId);
    renderStripPreview();
    refreshSaveButtons();
  }

  if(appSettings.voiceModeEnabled){
    visitVoiceController.startListening();
  }
}

async function techVersion_openVisit(customerId){
  if(!viewingToday()){
    const d = dateForWeekday(selectedHomeDay);
    const when = d ? d.toLocaleDateString(undefined, {weekday:'long', month:'short', day:'numeric'}) : selectedHomeDay;
    await alertDialog(
      'This route is for ' + when + ', not today. Service reports can only be logged on the day the work is done.',
      'Not today\u2019s route');
    return;
  }

  // A part-finished report for somebody else. Only one visit can be in
  // progress at a time, so say plainly what will be lost before losing it.
  // Checked before the generic warning below, which says far less.
  const other = otherOpenPackage(customerId);
  if(!other && currentVisitCustomerId && currentVisitCustomerId !== customerId
     && hasUnsavedSectionData()){
    const confirmed = await confirmDialog('You have unsaved readings for this visit. Switching customers will discard them. Continue?', 'Discard & switch');
    if(!confirmed) return;
  }

  if(other){
    const who = customers.find(x => x.id === other.customerId);
    const bodies = Object.keys(other.pkg.sections || {}).length;
    const ok = await confirmDialog(
      'You have a service report part-finished for '
      + (who ? who.name : 'another customer') + ' \u2014 '
      + bodies + ' body of water' + (bodies === 1 ? '' : 's') + ' filled in but not submitted.'
      + '\n\nStarting a report here will throw that away. It cannot be recovered.',
      'Discard and start here');
    if(!ok) return;
    clearVisitPackage(other.customerId);
    if(pendingVisit && pendingVisit.customerId === other.customerId) pendingVisit = null;
  }

  // A fresh visit — nothing saved yet that a cancel should undo
  if(currentVisitCustomerId !== customerId) visitSavedReadings = [];

  const customer = customers.find(c => c.id === customerId);
  if(!customer) return;

  // The customer must be set BEFORE the fields are built, because
  // renderAllConfigFields reads currentVisitCustomerId to decide whose custom
  // setup to use. Rendering first meant every visit was laid out with the
  // PREVIOUS customer's chemicals — so a custom setup showed up on whoever
  // came before them on the route.
  currentVisitCustomerId = customerId;
  currentVisitFountainId = null;

  chemConfig = loadChemConfig();
  renderAllConfigFields();
  refreshDynamicFieldLabels();

  if(!pendingVisit || pendingVisit.customerId !== customerId){
    pendingVisit = {
      customerId,
      neededSections: computeNeededSections(customer),
      // Bodies serviced earlier today, plus anything held from a visit that
      // was interrupted — a dead battery must not cost the technician work.
      doneSections: Object.assign(
        sectionsAlreadyDoneToday(customer),
        heldSectionsFor(customerId))
    };
    // Which day's visit this is, and where the phone is as the report starts
    visitRouteDay = (typeof isoForDay === 'function' && selectedHomeDay) ? isoForDay(selectedHomeDay) : todayDateStr();
    visitLocation = {customerId: customerId, start: null, end: null};
    grabVisitLocation('start');
    visitStepBySection = {};
    fountainDraftValues = {};
    // Also clear the live step, otherwise showVisitSection saves the previous
    // customer's position back into the map before reading it
    currentVisibleSection = null;
    currentVisitStep = 1;
    startVisitTimer();
  } else if(!visitTimerRunning){
    startVisitTimer();
  }

  document.getElementById('visitCustomerName').textContent = customer.name;

  isFilterCleanVisit = detectFilterCleanVisit(customerId);
  gatePhotoController.clear();
  clearVisitVideo();
  resetDoseRuleTracking();
  clearCustomPhotoData();
  syncGatePhotoBlock();

  // A filter clean gets its own wording, and skips the equipment toggles
  const beforeCard = document.getElementById('visitPoolBeforePhotoSection');
  const afterCard = document.getElementById('visitPoolPhotoSection');
  if(beforeCard){
    const h = beforeCard.querySelector('h2');
    const p = beforeCard.querySelector('.voice-hint');
    if(h) h.textContent = isFilterCleanVisit ? 'Before photos' : 'Before photos';
    if(p) p.textContent = isFilterCleanVisit
      ? 'Tap a photo to access the delete button.'
      : 'Tap a photo to access the delete button.';
  }
  if(afterCard){
    const p2 = afterCard.querySelector('.voice-hint');
    if(p2) p2.textContent = isFilterCleanVisit
      ? 'Tap a photo to access the delete button.'
      : 'Tap a photo to access the delete button.';
  }

  if(isFilterCleanVisit){
    const box = document.getElementById('poolServiceChecks');
    if(box){ box.style.display = 'none'; box.innerHTML = ''; }
    poolSaltCellEl = null; try{ drawServiceTasks(); }catch(e){}
  } else {
    renderPoolServiceChecks(customer);
  }
  renderVisitSectionButtons();
  hideAllVisitSections();
  switchView('visit');
  applyVoiceModeSetting();
  if(appSettings.voiceModeEnabled){
    requestVisitWakeLock();
  }

  const resuming = visitDraft.customerId === customerId;
  if(pendingVisit.neededSections.length > 0){
    // Go back to the section and step they were on, not the beginning
    const target = (resuming && visitDraft.section
      && pendingVisit.neededSections.indexOf(visitDraft.section) !== -1)
      ? visitDraft.section
      // Open on the first body of water still outstanding. Landing on one that
      // was already serviced this morning makes the technician hunt for the
      // tab that actually needs doing.
      : (pendingVisit.neededSections.find(id => pendingVisit.doneSections[id] === undefined)
         || pendingVisit.neededSections[0]);
    if(resuming && visitDraft.fountainId) currentVisitFountainId = visitDraft.fountainId;
    if(resuming && visitDraft.step) visitStepBySection[target] = visitDraft.step;
    showVisitSection(target);
  }

  // Put back anything they had typed but not yet saved
  if(resuming){
    restoreVisitDraft(customerId);
    renderStripPreview();
    refreshSaveButtons();
  }

  if(appSettings.voiceModeEnabled){
    visitVoiceController.startListening();
  }
}

// When a technician is required to justify a skip, this asks for a photo and a
// note and refuses to go ahead without both. Returns null if they back out, or
// {photo, note} once it has what it needs.
function askSkipProof(label, required, o){
  if(required === undefined) required = true;
  o = o || {};
  return new Promise(resolve=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box" style="max-width:420px;">
        <h3 style="margin:0 0 6px;">${o.title ? esc(o.title) : 'Skipping the ' + esc(label)}</h3>
        <p style="font-size:13px;color:var(--muted);margin:0 0 14px;line-height:1.5;">${required
          ? 'You need a photo of why it is being skipped, and a short note. Both are required before this can be skipped.'
          : (o.intro || 'Add a photo of why it is being skipped, and a short note, if you like \u2014 neither is needed.')}</p>

        <div class="field">
          <button class="btn btn-secondary" type="button" id="skipProofPhotoBtn" style="width:auto;padding:16px 40px;font-size:17px;background:#B8492E;color:#fff;border:1.5px solid #B8492E;display:block;margin:0 auto;">Take photo</button>
          <input type="file" accept="image/*" capture="environment" id="skipProofFile" style="display:none;">
          <div id="skipProofPreview" style="display:none;margin-top:10px;text-align:center;">
            <img id="skipProofImg" style="width:25%;min-width:96px;border-radius:8px;display:inline-block;cursor:zoom-in;" alt="Reason photo" title="Tap to see it full size">
            <div>
              <button class="btn btn-ghost" type="button" id="skipProofRemove"
                style="display:none;">Remove photo</button>
            </div>
          </div>
        </div>

        <div class="field">
          <label>${o.noteLabel ? esc(o.noteLabel) : 'Why is it being skipped?'}</label>
          <textarea id="skipProofNote" rows="3" placeholder="Spa drained for repairs, fountain switched off for winter..." style="min-height:74px;"></textarea>
        </div>

        <p id="skipProofErr" style="font-size:12.5px;color:var(--rust);margin:0 0 10px;display:none;"></p>

        <div class="btn-row">
          <button class="btn btn-primary" id="skipProofSave" style="flex:1;">${o.saveText ? esc(o.saveText) : 'Skip it'}</button>
          <button class="btn btn-ghost" id="skipProofCancel" style="width:auto;">Cancel</button>
        </div>
      </div>`;

    document.body.appendChild(overlay);

    let photoData = null;
    const fileEl = overlay.querySelector('#skipProofFile');
    const errEl = overlay.querySelector('#skipProofErr');
    const say = (m)=>{ errEl.textContent = m; errEl.style.display = 'block'; };

    overlay.querySelector('#skipProofPhotoBtn').addEventListener('click', async ()=>{
      // The app's own camera, like every other photo: one tap of the shutter and
      // it's back here with Remove photo. The phone's camera app (which asks
      // for a tick first) is only used if this one can't open.
      try{
        const data = await captureFromCamera(900, 0.5);
        if(!data) return;
        photoData = data;
        overlay.querySelector('#skipProofImg').src = photoData;
        overlay.querySelector('#skipProofPreview').style.display = 'block';
        overlay.querySelector('#skipProofPhotoBtn').textContent = 'Retake photo';
        errEl.style.display = 'none';
      }catch(err){
        fileEl.click();
      }
    });

    // Same as every other photo in the app: tap to see it full size
    overlay.querySelector('#skipProofImg').addEventListener('click', ()=>{
      if(photoData) openPhotoFullSize(photoData, ()=> overlay.querySelector('#skipProofRemove').click());
    });

    overlay.querySelector('#skipProofRemove').addEventListener('click', ()=>{
      photoData = null;
      fileEl.value = '';
      overlay.querySelector('#skipProofPreview').style.display = 'none';
      overlay.querySelector('#skipProofPhotoBtn').textContent = 'Take photo';
      errEl.style.display = 'none';
    });

    fileEl.addEventListener('change', async ()=>{
      const f = fileEl.files && fileEl.files[0];
      if(!f) return;
      try{
        photoData = await resizeImageFile(f, 1200, 0.7);
        overlay.querySelector('#skipProofImg').src = photoData;
        overlay.querySelector('#skipProofPreview').style.display = 'block';
        overlay.querySelector('#skipProofPhotoBtn').textContent = 'Retake photo';
        errEl.style.display = 'none';
      }catch(e){
        say('That photo could not be read. Try again.');
      }
    });

    const close = (val)=>{
      if(overlay.parentNode) document.body.removeChild(overlay);
      resolve(val);
    };

    overlay.querySelector('#skipProofCancel').addEventListener('click', ()=> close(null));

    overlay.querySelector('#skipProofSave').addEventListener('click', ()=>{
      const note = overlay.querySelector('#skipProofNote').value.trim();
      if(required && !photoData){ say('A photo is required before this can be skipped.'); return; }
      if(required && !note){ say('Write a short note saying why.'); return; }
      close({photo: photoData || null, note: note, required: !!required});
    });
  });
}

async function skipBodyOfWater(type){
  if(!pendingVisit || !currentVisitCustomerId) return;

  const sectionId = type === 'fountain' ? currentVisitFountainId : type;
  if(!sectionId) return;

  const label = type === 'fountain'
    ? (sectionLabel(customers.find(c => c.id === currentVisitCustomerId), sectionId) || 'fountain')
    : type;

  // Already skipped on this visit: offer to put it back on the report
  if(pendingVisit.customerId === currentVisitCustomerId
     && pendingVisit.doneSections[sectionId] === 'skipped'){
    const back = await confirmDialog(
      'The ' + label + ' is skipped on this visit.\n\n'
      + 'Unskip it? It goes back on the service report, and you can take its readings and photos.',
      'Unskip it');
    if(!back) return;
    delete pendingVisit.doneSections[sectionId];
    // The photo and note that justified the skip no longer apply
    const kept = (lsGet('skipProof:' + currentVisitCustomerId) || []).filter(s => s.section !== sectionId);
    if(kept.length) lsSet('skipProof:' + currentVisitCustomerId, kept);
    else lsRemove('skipProof:' + currentVisitCustomerId);
    // Start it from its first step, like any body not yet done
    visitStepBySection[sectionId] = 1;
    renderVisitSectionButtons();
    showVisitSection(sectionId);
    showToast(label.charAt(0).toUpperCase() + label.slice(1) + ' back on the report');
    return;
  }

  // Some technicians must justify a skip with a photo and a note. Set per
  // technician on the Technicians page.
  let proof = null;
  if(techRequires('requireSkipProof') || photoEveryoneOn('skip', 'skip')){
    proof = await askSkipProof(label, true);
    if(!proof) return;                      // backed out
  } else {
    // Not required (Nov 10): the same window is still there, nothing in it needed
    proof = await askSkipProof(label, false);
    if(!proof) return;                      // backed out
    if(!proof.photo && !proof.note) proof = null;   // nothing added: a plain skip
  }

  // Anything already typed for this body goes, so a half-filled reading cannot
  // be committed later by accident
  const pkg = loadVisitPackage(currentVisitCustomerId);
  if(pkg && pkg.sections && pkg.sections[sectionId]){
    delete pkg.sections[sectionId];
    saveVisitPackage(currentVisitCustomerId, pkg);
  }

  // Keep the justification against the visit, so a skip is never invisible
  if(proof){
    const skips = lsGet('skipProof:' + currentVisitCustomerId) || [];
    skips.push({
      section: sectionId,
      label: label,
      note: proof.note,
      photo: proof.photo,
      required: proof.required !== false,   // optional ones are never owed (Oct 3)
      technician: currentUser ? currentUser.name : '',
      at: new Date().toISOString()
    });
    lsSet('skipProof:' + currentVisitCustomerId, skips);
  }

  // Marked done so the visit moves on; no reading id, so nothing is committed
  markSectionDone(sectionId, 'skipped');
  showToast(label.charAt(0).toUpperCase() + label.slice(1) + ' skipped');
}

function skippedLabel(sectionId){
  if(sectionId === 'pool' || sectionId === 'spa') return sectionId;
  const customer = customers.find(c => c.id === currentVisitCustomerId);
  return sectionLabel(customer, sectionId) || 'body of water';
}

function skipProofEntry(sectionId){
  const list = lsGet('skipProof:' + currentVisitCustomerId) || [];
  return list.find(x => x && x.section === sectionId) || null;
}

function saveSkipProofEntry(sectionId, changes){
  const list = lsGet('skipProof:' + currentVisitCustomerId) || [];
  const e = list.find(x => x && x.section === sectionId);
  if(!e) return;
  Object.assign(e, changes);
  lsSet('skipProof:' + currentVisitCustomerId, list);
}

// Skipped with a photo and note (they were required): both must still be there
function skippedProofMissing(sectionId){
  const e = skipProofEntry(sectionId);
  if(!e) return false;
  if(e.required === false) return false;      // given though it wasn't needed (Oct 3)
  return !e.photo || !String(e.note || '').trim();
}

function showSkippedScreen(sectionId){
  skippedScreenFor = null;              // set again below, after the redraw
  hideAllVisitSections();
  hideStepBar();
  if(sectionId === 'pool' || sectionId === 'spa') currentVisibleSection = sectionId;
  else { currentVisitFountainId = sectionId; currentVisibleSection = 'fountain'; }
  skippedScreenFor = sectionId;
  const label = skippedLabel(sectionId);
  document.getElementById('skippedIntro').textContent = 'No readings or photos for the ' + label + ' on this visit.';
  const e = skipProofEntry(sectionId);
  const proof = document.getElementById('skippedProof');
  proof.style.display = e ? 'block' : 'none';
  document.getElementById('skippedNeed').style.display = 'none';
  if(e){
    renderSkippedPhoto(e);
    document.getElementById('skippedNote').value = e.note || '';
  }
  document.getElementById('visitSkippedSection').style.display = 'block';
  renderVisitSectionButtons();
}

// The photo small, like every photo on a report; tap for full size
function renderSkippedPhoto(e){
  const box = document.getElementById('skippedPhotoBox');
  box.innerHTML = '';
  if(e.photo){
    const img = document.createElement('img');
    img.src = e.photo;
    img.alt = 'Why it was skipped';
    img.title = 'Tap to see it full size';
    img.style.cssText = 'max-width:25%;min-width:96px;border-radius:10px;border:1px solid var(--line);display:block;cursor:zoom-in;';
    img.addEventListener('click', ()=> openPhotoFullSize(e.photo, ()=> document.getElementById('btnSkippedRemovePhoto').click()));
    box.appendChild(img);
  } else {
    const none = document.createElement('p');
    none.style.cssText = 'font-size:12.5px;color:var(--muted);margin:0;';
    none.textContent = 'No photo yet.';
    box.appendChild(none);
  }
  document.getElementById('btnSkippedRetake').textContent = e.photo ? 'Retake photo' : 'Take photo';
  document.getElementById('btnSkippedRemovePhoto').style.display = 'none';   // removed from the full-size photo
}

function markSectionDone(sectionId, readingId){
  if(!pendingVisit || pendingVisit.customerId !== currentVisitCustomerId) return;
  pendingVisit.doneSections[sectionId] = readingId;
  renderVisitSectionButtons();
  const allDone = pendingVisit.neededSections.length > 0
    && pendingVisit.neededSections.every(id => pendingVisit.doneSections[id] !== undefined);
  const missingProof = pendingVisit.neededSections.find(id =>
    pendingVisit.doneSections[id] === 'skipped' && skippedProofMissing(id));
  if(allDone && missingProof){
    showSkippedScreen(missingProof);
    const msg = 'Take a photo and write a note for the skipped ' + skippedLabel(missingProof) + ' before the report can go, or press Unskip.';
    const need = document.getElementById('skippedNeed');
    if(need){ need.textContent = msg; need.style.display = 'block'; }
    showToast(msg);
    return;
  }
  if(allDone){
    finalizeVisitSend();
    return;
  }

  // Bodies of water still to do — move straight on to the next one, opening
  // it at its chemical readings rather than leaving the tech on a finished
  // section to find the right tab themselves.
  const next = pendingVisit.neededSections.find(id =>
    pendingVisit.doneSections[id] === undefined);
  if(!next) return;

  // Open at the first step, which is the before photo when that step is on.
  // Jumping straight to the readings meant the spa and every extra body of
  // water never got a before photo taken.
  visitStepBySection[next] = 1;

  showVisitSection(next);

  const cust = customers.find(x => x.id === currentVisitCustomerId);
  showToast('Next: ' + sectionLabel(cust, next));
}

// No remove helper existed — everything so far only ever wrote or read
function lsRemove(key){
  try{ localStorage.removeItem(STORAGE_PREFIX + key); }catch(e){ weirProblem('lsRemove', e); }
}

// A service report covers the whole property, not one body of water at a time.
// Submitting the pool used to write a real reading straight away, so a visit
// abandoned halfway left a permanent half-report in the customer's history.
//
// Instead, each body is held in a package on disk. Nothing appears in history,
// nothing is emailed and nothing counts as serviced until the final submit.
// It is kept on disk rather than in memory so a dead battery or a closed tab
// loses nothing — reopening the customer picks up exactly where they were.
function packageKey(customerId){ return 'visitPackage:' + customerId; }

function loadVisitPackage(customerId){
  if(!customerId) return null;
  const p = lsGet(packageKey(customerId));
  if(!p || !p.sections) return null;
  // A correction in progress is never kept across a restart
  if(p.correction && !(typeof correctionJob !== 'undefined' && correctionJob && correctionJob.customerId === customerId)){
    lsRemove(packageKey(customerId));
    return null;
  }
  // A package from a previous day is stale — the readings belong to that day,
  // not this one, and silently committing them later would be wrong.
  if(p.day && p.day !== todayDateStr()){
    lsRemove(packageKey(customerId));
    return null;
  }
  return p;
}

function saveVisitPackage(customerId, pkg){
  if(!customerId) return;
  lsSet(packageKey(customerId), pkg);
}

function clearVisitPackage(customerId){
  if(!customerId) return;
  lsRemove(packageKey(customerId));
}

// Any package belonging to someone other than this customer
function otherOpenPackage(exceptCustomerId){
  try{
    for(let i = 0; i < localStorage.length; i++){
      const full = localStorage.key(i);
      if(!full || full.indexOf(STORAGE_PREFIX + 'visitPackage:') !== 0) continue;
      const id = full.slice((STORAGE_PREFIX + 'visitPackage:').length);
      if(id === exceptCustomerId) continue;
      const p = loadVisitPackage(id);
      if(p && Object.keys(p.sections || {}).length) return {customerId: id, pkg: p};
    }
  }catch(e){}
  return null;
}

// Holds one body of water's readings until the visit is submitted
function stashSectionReading(customerId, sectionId, reading){
  if(typeof correctionJob !== 'undefined' && correctionJob && correctionJob.customerId === customerId) correctionDecorate(sectionId, reading);
  const pkg = loadVisitPackage(customerId)
           || {customerId, day: todayDateStr(), startedAt: new Date().toISOString(), sections: {}};
  pkg.sections[sectionId] = reading;
  saveVisitPackage(customerId, pkg);
}

// Writes every held body of water into the real reading history, at once
async function commitVisitPackage(customerId){
  const pkg = loadVisitPackage(customerId);
  if(!pkg) return [];
  const committed = [];

  const where = visitLocation.customerId === customerId && (visitLocation.start || visitLocation.end)
    ? {start: visitLocation.start, end: visitLocation.end} : null;
  for(const sectionId of Object.keys(pkg.sections)){
    const reading = pkg.sections[sectionId];
    if(!reading) continue;
    if(where) reading.visitLocation = where;
    if(sectionId === 'pool'){
      const list = await loadReadings(customerId, 'pool');
      list.unshift(reading);
      await saveReadings(customerId, list, 'pool');
      committed.push({type:'pool', id: reading.id});
    } else if(sectionId === 'spa'){
      const list = await loadReadings(customerId, 'spa');
      list.unshift(reading);
      await saveReadings(customerId, list, 'spa');
      committed.push({type:'spa', id: reading.id});
    } else {
      const list = await loadFountainReadings(customerId, sectionId);
      list.unshift(reading);
      await saveFountainReadings(customerId, sectionId, list);
      committed.push({type:'fountain', fountainId: sectionId, id: reading.id});
    }
  }

  clearVisitPackage(customerId);
  if(visitLocation.customerId === customerId) visitLocation = {customerId: null, start: null, end: null};
  return committed;
}

async function finalizeVisitSend(){
  if(!pendingVisit) return;
  if(correctionJob && correctionJob.customerId === pendingVisit.customerId){ await finalizeCorrection(); return; }
  const saveOnly = visitSaveOnly;
  visitSaveOnly = false;
  const { customerId, doneSections } = pendingVisit;
  {
    const proofs = lsGet('skipProof:' + customerId) || [];
    let pkg = loadVisitPackage(customerId);
    let added = false;
    Object.keys(doneSections).forEach(id=>{
      if(doneSections[id] !== 'skipped') return;
      const proof = proofs.find(p => p && p.section === id);
      const rid = 'skip_' + id + '_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
      if(!pkg) pkg = {day: todayDateStr(), sections: {}};
      pkg.sections[id] = {
        id: rid, date: visitTimestamp(), skipped: true,
        notes: proof && proof.note ? proof.note : '',
        customPhotos: proof && proof.photo ? {skip: proof.photo} : {}
      };
      doneSections[id] = rid;
      added = true;
    });
    if(added){ saveVisitPackage(customerId, pkg); lsRemove('skipProof:' + customerId); }
  }
  const poolReadingId = doneSections['pool'] || null;
  const spaReadingId = doneSections['spa'] || null;
  const fountainReadings = Object.keys(doneSections)
    .filter(id => id !== 'pool' && id !== 'spa')
    .map(fountainId => ({ fountainId, readingId: doneSections[fountainId] }));

  if(!poolReadingId && !spaReadingId && fountainReadings.length === 0){
    showToast('Nothing logged yet for this visit');
    return;
  }

  visitVoiceController.stopListening();
  await releaseVisitWakeLock();

  // This is the moment the visit becomes real. Everything held for every body
  // of water is written to the reading history in one go.
  // Back to the route first. Saving clears the photos and rebuilds the visit
  // screen, and doing that while it is still on show is the flash of the after
  // photos page emptying on the way out.
  renderHomeList();
  renderServicedList();
  switchView('home');

  await commitVisitPackage(customerId);

  pendingVisit = null;
  visitDraft = {customerId: null, values: {}, section: null, step: 1}; forgetVisitInProgress();
  visitLeftOpenFor = null;

  const elapsedMs = stopVisitTimer();
  const customer = customers.find(c => c.id === customerId);
  if(customer){
    customer.lastServicedDate = visitDateStr();
    noteServicedFor(customer);
    // The report is finished and meant to stay, so a later cancel on a different
    // visit must not reach back and delete it
    visitSavedReadings = [];
    customer.lastServicedAt = visitTimestamp();
    if(elapsedMs !== null) customer.lastServiceDurationMs = elapsedMs;
    await saveCustomers();
    // Now that they count as serviced, the route and the Serviced list are
    // drawn again. The drawing above happens first so the visit screen doesn't
    // flash on the way out, but it came before this, so the customer stayed on
    // Today until something else redrew the list.
    renderHomeList();
    renderServicedList();
  }

  // Someone further down the route may want warning before you arrive
  await checkHeadsUpAfter(customerId);

  populateCustomerSelect(document.getElementById('reportCustomerSelect'), 'Add a customer first');
  document.getElementById('reportCustomerSelect').value = customerId;
  syncReportCustomerSearchField();
  await renderFullCombinedReport(customerId, poolReadingId, spaReadingId, fountainReadings);

  // Back to the route straight away. The email goes out in the background so a
  // weak signal can't strand the tech on the after-photos page.
  // Clear the visit identity before leaving, otherwise switchView captures a
  // fresh draft on the way out and the finished visit resumes next time.
  // The redo flag belongs to this visit only
  const redoCust = customers.find(x => x.id === customerId);
  if(redoCust && redoCust.pendingRedo){
    delete redoCust.pendingRedo;
    saveCustomers();
  }

  currentVisitCustomerId = null;
  try{ if(typeof syncApplyHeldSettings === 'function') syncApplyHeldSettings(); }catch(e){ weirProblem('finalizeVisitSend', e); }
  currentVisibleSection = null;
  currentVisitStep = 1;
  visitStepBySection = {};
  fountainDraftValues = {};
  visitDraft = {customerId: null, values: {}, section: null, step: 1}; forgetVisitInProgress();
  visitLeftOpenFor = null;

  const who = customer ? customer.name : 'Customer';
  if(saveOnly){
    // Saved to the report history like a sent one; nothing goes to the customer
    showToast(who + ' saved — report not sent');
    return;
  }
  showToast(who + ' done — sending report');

  Promise.resolve()
    .then(()=> attemptAutoSend(customerId, 'combined'))
    .then(()=> showToast('Report sent for ' + who))
    .catch(()=> showToast("Couldn't send " + who + "'s report — it's saved, try again from the report tab"));
}

async function renderReport(customerId, readingId){
  if(!customerId || !readingId) return;
  const customer = customers.find(c=>c.id===customerId);
  if(!customer) return;

  const skipList = await loadSkippedVisits(customerId);
  const skipRecord = skipList.find(r => r.id === readingId);
  if(!skipRecord) return;

  const out = document.getElementById('reportOutput');
  out.innerHTML = `
    <div class="report-doc">
      <div class="report-head">
        <div>
          <h2>Service skipped</h2>
          <div class="rdate">${customer.name}${customer.address ? ' — '+customer.address : ''}</div>
          <div class="rdate">${fmtDateTime(skipRecord.timestamp || skipRecord.date)}</div>
        </div>
        <div class="report-badge" style="background:var(--gold-pale);color:#7A5A0C;">Skipped</div>
      </div>
      <p style="font-size:14px;color:var(--muted);margin-top:14px;">No service was performed for this customer on this day.</p>
    </div>
  `;
  currentReportText = `SERVICE SKIPPED\n${customer.name}${customer.address ? ' — '+customer.address : ''}\nDate: ${fmtDate(skipRecord.timestamp || skipRecord.date)}\n\nNo service was performed for this customer on this day.`;

  document.getElementById('reportActions').style.display = 'flex';
  document.getElementById('reportActions').dataset.email = customerEmailTo(customer) || customer.email || '';
  document.getElementById('reportActions').dataset.customerName = customer.name;
  document.getElementById('reportActions').dataset.customerId = customerId;
  document.getElementById('reportActions').dataset.readingId = readingId;
  document.getElementById('reportActions').dataset.type = 'skipped';
  document.getElementById('reportActions').dataset.photo = '';
  document.getElementById('btnSharePhoto').style.display = 'none';
}

function buildReadingSection(...args){
  return isAdminUser() ? adminVersion_buildReadingSection.apply(this, args) : techVersion_buildReadingSection.apply(this, args);
}

function adminVersion_buildReadingSection(reading, chemList, prodList){
  let rowsHtml = '';
  let rowsText = '';
  // Plain label/value pairs, so the emailed version can be rebuilt without
  // parsing the on-screen markup back apart
  const readingPairs = [];
  const productPairs = [];
  const servicePairs = [];
  // Anything left blank is simply left out — no "not tested" filler
  chemList.forEach(chem=>{
    const val = reading[chem.key];
    if(val === '' || val === undefined || val === null) return;
    const st = chem.noStatus ? null : statusOf(chem, val);
    const display = val + (chem.unit ? ' '+chem.unit : '');
    rowsHtml += `<tr><td>${chem.full}</td><td>${display}${st ? `<span class="status-tag ${st}">${st.toUpperCase()}</span>` : ''}</td></tr>`;
    rowsText += `${chem.full}: ${display}${st ? ' ['+st.toUpperCase()+']' : ''}\n`;
    readingPairs.push([chem.full, display]);
  });

  let productsHtml = '';
  let productsText = '';
  const usedProducts = prodList.filter(p=>{
    const v = reading[p.key];
    return v !== '' && v !== undefined && v !== null && parseFloat(v) !== 0;
  });
  if(usedProducts.length){
    let prows = '';
    usedProducts.forEach(p=>{
      const display = reading[p.key] + (p.unit ? ' '+p.unit : '');
      prows += `<tr><td>${p.label}</td><td>${display}</td></tr>`;
      productsText += `${p.label}: ${display}\n`;
      productPairs.push([p.label, display]);
    });
    productsHtml = `<h3 style="font-size:13px;color:var(--teal-deep);margin:16px 0 6px;">Chemicals Added</h3><table class="report-table">${prows}</table>`;
  }

  // Photos the user defined, listed by name so a customer knows what they show
  const namedShots = [];
  if(reading.customPhotos){
    Object.keys(reading.customPhotos).forEach(id=>{
      if(!reading.customPhotos[id]) return;
      namedShots.push({label: customPhotoLabelFor(id) || 'Extra photo', data: reading.customPhotos[id]});
    });
  }

  // Equipment servicing — only listed when it was actually done
  const doneItems = [];
  if(reading.filterBackwashed) doneItems.push('Filter backwashed');
  if(reading.saltCellCleaned) doneItems.push('Salt cell cleaned');
  // The after-photos buttons (Oct 3)
  SERVICE_TASKS.forEach(t => { if(reading[SERVICE_TASK_FIELDS[t]]) doneItems.push(t); });

  let servicedHtml = '';
  let servicedText = '';
  if(doneItems.length){
    const srows = doneItems.map(d => `<tr><td>${d}</td><td>Yes</td></tr>`).join('');
    servicedHtml = `<h3 style="font-size:13px;color:var(--teal-deep);margin:16px 0 6px;">Service performed</h3><table class="report-table">${srows}</table>`;
    servicedText = doneItems.join('\n') + '\n';
    doneItems.forEach(dI => servicePairs.push([dI, 'Yes']));
  }

  let namedHtml = '';
  let namedText = '';
  if(namedShots.length){
    namedHtml = namedShots.map(s =>
      '<div style="margin-top:12px;"><div style="font-size:12.5px;font-weight:600;color:var(--teal-deep);margin-bottom:4px;">'
      + s.label + '</div><img src="' + s.data + '" style="max-width:100%;border-radius:8px;border:1px solid var(--line);"></div>').join('');
    namedText = namedShots.map(s => s.label + ': photo attached').join('\n') + '\n';
  }

  return {rowsHtml, rowsText, productsHtml, productsText, servicedHtml, servicedText,
          readingPairs, productPairs, servicePairs,
          namedHtml, namedText};
}

function techVersion_buildReadingSection(reading, chemList, prodList){
  let rowsHtml = '';
  let rowsText = '';
  // Plain label/value pairs, so the emailed version can be rebuilt without
  // parsing the on-screen markup back apart
  const readingPairs = [];
  const productPairs = [];
  const servicePairs = [];
  // Anything left blank is simply left out — no "not tested" filler
  chemList.forEach(chem=>{
    const val = reading[chem.key];
    if(val === '' || val === undefined || val === null) return;
    const display = val + (chem.unit ? ' '+chem.unit : '');
    rowsHtml += `<tr><td>${chem.label}</td><td>${display}</td></tr>`;
    rowsText += `${chem.label}: ${display}\n`;
    readingPairs.push([chem.label, display]);
  });

  let productsHtml = '';
  let productsText = '';
  const usedProducts = prodList.filter(p=>{
    const v = reading[p.key];
    return v !== '' && v !== undefined && v !== null && parseFloat(v) !== 0;
  });
  if(usedProducts.length){
    let prows = '';
    usedProducts.forEach(p=>{
      const display = reading[p.key] + (p.unit ? ' '+p.unit : '');
      prows += `<tr><td>${p.label}</td><td>${display}</td></tr>`;
      productsText += `${p.label}: ${display}\n`;
      productPairs.push([p.label, display]);
    });
    productsHtml = `<h3 style="font-size:13px;color:var(--teal-deep);margin:16px 0 6px;">Chemicals Added</h3><table class="report-table">${prows}</table>`;
  }

  // Photos the user defined, listed by name so a customer knows what they show
  const namedShots = [];
  if(reading.customPhotos){
    Object.keys(reading.customPhotos).forEach(id=>{
      if(!reading.customPhotos[id]) return;
      namedShots.push({label: customPhotoLabelFor(id) || 'Extra photo', data: reading.customPhotos[id]});
    });
  }

  // Equipment servicing — only listed when it was actually done
  const doneItems = [];
  if(reading.filterBackwashed) doneItems.push('Filter backwashed');
  if(reading.saltCellCleaned) doneItems.push('Salt cell cleaned');
  // The after-photos buttons (Oct 3)
  SERVICE_TASKS.forEach(t => { if(reading[SERVICE_TASK_FIELDS[t]]) doneItems.push(t); });

  let servicedHtml = '';
  let servicedText = '';
  if(doneItems.length){
    const srows = doneItems.map(d => `<tr><td>${d}</td><td>Yes</td></tr>`).join('');
    servicedHtml = `<h3 style="font-size:13px;color:var(--teal-deep);margin:16px 0 6px;">Service performed</h3><table class="report-table">${srows}</table>`;
    servicedText = doneItems.join('\n') + '\n';
    doneItems.forEach(dI => servicePairs.push([dI, 'Yes']));
  }

  let namedHtml = '';
  let namedText = '';
  if(namedShots.length){
    namedHtml = namedShots.map(s =>
      '<div style="margin-top:12px;"><div style="font-size:12.5px;font-weight:600;color:var(--teal-deep);margin-bottom:4px;">'
      + s.label + '</div><img src="' + s.data + '" style="max-width:100%;border-radius:8px;border:1px solid var(--line);"></div>').join('');
    namedText = namedShots.map(s => s.label + ': photo attached').join('\n') + '\n';
  }

  return {rowsHtml, rowsText, productsHtml, productsText, servicedHtml, servicedText,
          readingPairs, productPairs, servicePairs,
          namedHtml, namedText};
}

// Photos are stored as WebP because it is roughly a third smaller. Email is a
// different problem: WebP is not always offered as an attachment content type
// and some mail clients still will not preview it. So convert to JPEG on the
// way out — storage stays small, the customer gets something that opens
// anywhere.
function webpToJpegDataUrl(dataUrl){
  return new Promise((resolve)=>{
    if(!dataUrl){ resolve(''); return; }
    // Already a JPEG, nothing to do
    // A JPEG still goes through, so it is sized for an email like the rest
    try{
      const img = new Image();
      // If the image never decodes, neither onload nor onerror may fire — and
      // an email that hangs forever is worse than one with an unconverted
      // photo. Give up after a moment and send what we already have.
      let settled = false;
      const finish = (value)=>{ if(settled) return; settled = true; resolve(value); };
      setTimeout(()=> finish(dataUrl), 4000);

      img.onload = ()=>{
        try{
          // Sized for an email rather than for printing. A camera photo is
          // several megabytes; seven of those overflow what an email can carry
          // and the last ones were being dropped. The longest edge is capped,
          // which is still far more detail than the report shows or than
          // anyone needs when they open it full size.
          const LONGEST_EDGE = 1600;
          const wide = img.naturalWidth || img.width;
          const tall = img.naturalHeight || img.height;
          const shrink = Math.min(1, LONGEST_EDGE / Math.max(wide, tall));
          const canvas = document.createElement('canvas');
          canvas.width = Math.max(1, Math.round(wide * shrink));
          canvas.height = Math.max(1, Math.round(tall * shrink));
          const ctx = canvas.getContext('2d');
          // JPEG has no transparency, so anything see-through would go black
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          finish(canvas.toDataURL('image/jpeg', 0.78));
        }catch(e){ finish(dataUrl); }
      };
      // Conversion failed — send what we have rather than nothing
      img.onerror = ()=> finish(dataUrl);
      img.src = dataUrl;
    }catch(e){ resolve(dataUrl); }
  });
}

function collectReportPhotos(sections){
  const out = [];
  const tally = {taken: 0, missing: []};
  // The caption is decided here, where the body of water is known — "Pool
  // before", "Spa after" — rather than guessed from a file name later
  const add = (dataUrl, name, caption)=>{
    tally.taken++;
    if(!dataUrl){ tally.missing.push(caption || name); return; }
    if(out.length >= MAX_REPORT_PHOTOS){ tally.missing.push((caption || name) + ' (over the limit)'); return; }
    // Held as-is here; converted to JPEG just before sending
    out.push({name: name, source: dataUrl, caption: caption || ''});
  };

  // The photos beside repairs ticked for the customer go first, so they are never
  // the ones left out; each is placed in the repair box by its cid, not in Photos
  sharedRepairsOf(sections).filter(x => x.photo).forEach(x=>{
    out.push({name: x.cid + '.jpg', source: x.photo, caption: x.name, inline: x.cid});
  });
  (sections || []).forEach(s=>{
    const r = s.reading || {};
    const body = String(s.label || '').trim();
    const label = (body || 'photo').toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const says = what => (body ? body + ' ' + what : what.charAt(0).toUpperCase() + what.slice(1));
    const numbered = (list, file, what)=>{
      const all = list.filter(Boolean);
      all.forEach((src, i)=> add(src, label + '-' + file + (all.length > 1 ? '-' + (i + 1) : '') + '.jpg',
        says(what) + (all.length > 1 ? ' ' + (i + 1) : '')));
    };
    numbered([r.beforePhoto].concat(r.beforePhotoMore || []), 'before', 'before');
    numbered([r.photo].concat(r.photoMore || []), 'after', 'after');
    // Anything the company added themselves
    Object.keys(r.customPhotos || {}).forEach(k=>{
      if(k === 'skip') return;          // why it was skipped: the office's, not emailed
      // Labelled with the name the office gave it, e.g. "Pool Filter gauge"
      const what = customPhotoLabelFor(k) || 'extra photo';
      add(r.customPhotos[k], label + '-' + String(k).replace(/[^a-z0-9]+/gi, '-') + '.jpg',
          says(what || 'photo'));
    });
  });

  // The gate goes last — it is proof the property was left secure
  const gateAt = (sections || []).map(s => s.reading || {}).find(r => r.gatePhoto);
  if(gateAt){
    const gates = [gateAt.gatePhoto].concat(gateAt.gatePhotoMore || []).filter(Boolean);
    gates.forEach((src, i)=> add(src, 'gate' + (gates.length > 1 ? '-' + (i + 1) : '') + '.jpg', 'Gate' + (gates.length > 1 ? ' ' + (i + 1) : '')));
  }

  lastPhotoTally = tally;
  return out;
}

function grabVisitLocation(kind){
  if(!navigator.geolocation || !visitLocation.customerId) return;
  const forCustomer = visitLocation.customerId;
  try{
    navigator.geolocation.getCurrentPosition(pos=>{
      if(visitLocation.customerId !== forCustomer) return;
      visitLocation[kind] = {lat: pos.coords.latitude, lng: pos.coords.longitude,
        acc: Math.round(pos.coords.accuracy || 0), at: new Date().toISOString()};
    // The finish must be where the phone is now, not a remembered position
    }, ()=>{}, {enableHighAccuracy: true, timeout: 20000, maximumAge: kind === 'end' ? 0 : 60000});
  }catch(e){}
}

function renderFullCombinedReport(...args){
  return renderFullCombinedReportWithMarker(args, ()=> isAdminUser()
    ? adminVersion_renderFullCombinedReport.apply(this, args)
    : techVersion_renderFullCombinedReport.apply(this, args));
}

// The visit's video, for owners and admins: from this phone if it was taken
// here, otherwise from the office (videos are kept 7 days)
async function visitVideoSources(sections){
  const at = (sections || []).map(s => s.reading || {}).find(r => r.video);
  const refs = at ? [at.video].concat(at.videoMore || []).filter(Boolean) : [];
  const out = [];
  for(const ref of refs){
    if(!isPhotoRef(ref)) continue;
    const here = await loadPhotoData(ref.slice(PHOTO_REF.length));
    if(here) out.push({data: here});
  }
  if(out.length && out.length === refs.length) return out;
  const ref = refs[0];
  const ids = (sections || []).map(s => s.reading && s.reading.id).filter(Boolean);
  if(!ids.length || !deviceGet('session')) return out.length ? out : (ref ? [{gone: true}] : []);
  try{
    const s = deviceGet('session');
    const list = ids.map(i => '"' + String(i).replace(/"/g, '') + '"').join(',');
    const r = await fetch(FIELD_SUPABASE_URL + '/rest/v1/photos?select=id,path&kind=eq.video&deleted=eq.false'
      + '&visit_id=in.(' + encodeURIComponent(list) + ')&order=taken_at.asc,id.asc&limit=3', {
      headers: {'apikey': FIELD_SUPABASE_KEY, 'Authorization': 'Bearer ' + (s && s.access_token)}
    });
    if(!r.ok) return out.length ? out : (ref ? [{gone: true}] : []);
    const rows = await r.json();
    if(Array.isArray(rows) && rows.length) return rows.filter(x => x && x.path).map(x => ({path: x.path}));
  }catch(e){}
  return out.length ? out : (ref ? [{gone: true}] : []);
}

// The visit's videos in one window: ‹ › (or a swipe) between them, each sized
// to the video itself so a phone video isn't framed in black on both sides
async function openVisitVideos(list){
  const vids = (list || []).filter(x => x && !x.gone);
  if(!vids.length) return;
  let at = 0, url = null, vtype = '';
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;">'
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
  const free = ()=>{ if(url && url.indexOf('blob:') === 0){ try{ URL.revokeObjectURL(url); }catch(e){ weirProblem('openVisitVideos', e); } } url = null; };
  async function show(){
    free();
    vtype = '';
    dl.style.display = 'none';
    box.textContent = 'Loading\u2026';
    overlay.querySelector('[data-title]').textContent = vids.length > 1 ? 'Video ' + (at + 1) + ' of ' + vids.length : 'Visit video';
    const src = vids[at];
    if(src.data){ url = src.data; vtype = (String(src.data).match(/^data:([^;,]+)/) || [])[1] || ''; }
    else if(src.path){
      try{
        const s = deviceGet('session');
        const r = await fetch(FIELD_SUPABASE_URL + '/storage/v1/object/' + SYNC_PHOTO_BUCKET + '/' + src.path, {
          headers: {'apikey': FIELD_SUPABASE_KEY, 'Authorization': 'Bearer ' + (s && s.access_token)}
        });
        if(r.ok){ const bl = await r.blob(); vtype = bl.type || ''; url = URL.createObjectURL(bl); }
      }catch(e){ weirProblem('openVisitVideos', e); }
    }
    if(!url){ box.textContent = 'This video couldn\u2019t be loaded (no signal, or past its 7 days).'; return; }
    box.innerHTML = '';
    const v = document.createElement('video');
    v.controls = true; v.setAttribute('controlsList', 'nofullscreen noremoteplayback'); v.disablePictureInPicture = true; v.playsInline = true; v.src = url;
    // As wide as the video itself, no wider: no black bars beside a tall video
    v.style.cssText = 'display:block;max-width:100%;max-height:60vh;width:auto;height:auto;margin:0 auto;border-radius:10px;background:transparent;';
    box.appendChild(v);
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
    // A sideways swipe on the video does the same
    let sx = null;
    box.addEventListener('touchstart', e=>{ sx = e.touches[0].clientX; }, {passive: true});
    box.addEventListener('touchend', e=>{
      if(sx === null) return;
      const dx = e.changedTouches[0].clientX - sx; sx = null;
      if(Math.abs(dx) < 50) return;
      at = (at + (dx < 0 ? 1 : -1) + vids.length) % vids.length; show();
    });
  }
  overlay.querySelector('[data-close]').addEventListener('click', ()=>{ free(); overlay.remove(); });
  show();
}

async function addVisitVideoButton(out, sections){
  const list = await visitVideoSources(sections);
  const headText = out.querySelector('.report-head > div');
  if(!headText) return;
  headText.querySelectorAll('.visit-video-btn').forEach(b => b.remove());
  if(!list.length) return;
  const live = list.filter(x => x && !x.gone);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-ghost visit-video-btn';
  btn.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;margin:8px 0 0 8px;';
  if(!live.length){
    btn.textContent = 'Video deleted after 7 days';
    btn.disabled = true;
    btn.style.opacity = '0.6';
  } else {
    btn.textContent = '\u25b6 Watch video' + (live.length > 1 ? 's (' + live.length + ')' : '');
    btn.title = 'The technician\u2019s video \u2014 office only, not in the customer\u2019s email';
    btn.addEventListener('click', e=>{ e.stopPropagation(); openVisitVideos(live); });
  }
  headText.appendChild(btn);
  if(live.length){
    const dlAll = document.createElement('button');
    dlAll.type = 'button';
    dlAll.className = 'btn btn-ghost visit-video-btn';
    dlAll.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;margin:8px 0 0 8px;';
    dlAll.textContent = live.length > 1 ? 'Download all videos' : 'Download video';
    dlAll.addEventListener('click', async e=>{
      e.stopPropagation();
      if(dlAll.disabled) return;
      dlAll.disabled = true;
      const was = dlAll.textContent;
      dlAll.textContent = 'Downloading\u2026';
      let saved = 0;
      for(let i = 0; i < live.length; i++){
        const src = live[i];
        let url = null, type = '';
        if(src.data){ url = src.data; type = (String(src.data).match(/^data:([^;,]+)/) || [])[1] || ''; }
        else if(src.path){
          try{
            const s = deviceGet('session');
            const r = await fetch(FIELD_SUPABASE_URL + '/storage/v1/object/' + SYNC_PHOTO_BUCKET + '/' + src.path, {
              headers: {'apikey': FIELD_SUPABASE_KEY, 'Authorization': 'Bearer ' + (s && s.access_token)}
            });
            if(r.ok){ const bl = await r.blob(); type = bl.type || ''; url = URL.createObjectURL(bl); }
          }catch(err){ weirProblem('addVisitVideoButton', err); }
        }
        if(!url) continue;
        const a = document.createElement('a');
        a.href = url;
        a.download = 'weir-video-' + new Date().toISOString().slice(0, 10) + (live.length > 1 ? '-' + (i + 1) : '') + (/webm/i.test(type) ? '.webm' : '.mp4');
        document.body.appendChild(a); a.click(); a.remove();
        saved++;
        if(url.indexOf('blob:') === 0) setTimeout(()=>{ try{ URL.revokeObjectURL(url); }catch(err){ weirProblem('addVisitVideoButton', err); } }, 20000);
        await new Promise(r => setTimeout(r, 700));    // one at a time, so none is dropped
      }
      dlAll.disabled = false;
      dlAll.textContent = was;
      showToast(saved ? saved + (saved === 1 ? ' video' : ' videos') + ' downloaded' : 'Couldn\u2019t download (no signal, or past their 7 days)');
    });
    headText.appendChild(dlAll);
  }
}

async function adminVersion_renderFullCombinedReport(customerId, poolReadingId, spaReadingId, fountainReadingRefs){
  fountainReadingRefs = fountainReadingRefs || [];
  const customer = customers.find(c=>c.id===customerId);
  if(!customer) return;

  const sections = [];

  if(poolReadingId){
    const list = await loadReadings(customerId, 'pool');
    const reading = list.find(r=>r.id===poolReadingId);
    if(reading) sections.push({label: 'Pool', reading, ...buildReadingSection(reading,
      chemListFor('pool', customerId, 'pool'), productListFor('pool', customerId, 'pool'))});
  }
  if(spaReadingId){
    const list = await loadReadings(customerId, 'spa');
    const reading = list.find(r=>r.id===spaReadingId);
    if(reading) sections.push({label: 'Spa', reading, ...buildReadingSection(reading,
      chemListFor('spa', customerId, 'spa'), productListFor('spa', customerId, 'spa'))});
  }
  for(const ref of fountainReadingRefs){
    const list = await loadFountainReadings(customerId, ref.fountainId);
    const reading = list.find(r=>r.id===ref.readingId);
    if(reading){
      const fountain = getValidFountains(customer).find(f => f.id === ref.fountainId);
      const label = fountain ? fountain.name : 'Fountain';
      sections.push({label, reading, ...buildReadingSection(reading,
        chemListFor('fountain', customerId, ref.fountainId),
        productListFor('fountain', customerId, ref.fountainId))});
    }
  }

  if(sections.length === 0) return;

  // Pull the images back out of the database for display. Only the photos on
  // this one report are loaded, not the whole library.
  // A reading can hold a photo whose stored copy will not come back. That is
  // the real loss, and it is counted here where both are visible at once.
  photosNotOnThisPhone = [];
  for(const s of sections){
    for(const field of ['photoMore','beforePhotoMore','gatePhotoMore']){
      if(!Array.isArray(s.reading[field])) continue;
      const backs = [];
      for(const ref of s.reading[field]){
        const back = ref ? await resolvePhoto(ref) : null;
        if(back) backs.push(back);
        else if(ref) photosNotOnThisPhone.push(s.label + ' ' + (field === 'photoMore' ? 'after' : field === 'beforePhotoMore' ? 'before' : 'gate'));
      }
      s.reading[field] = backs;
    }
    for(const field of ['photo','beforePhoto','gatePhoto']){
      if(s.reading[field]){
        const back = await resolvePhoto(s.reading[field]);
        if(!back){
          photosNotOnThisPhone.push(s.label + ' '
            + (field === 'photo' ? 'after' : field === 'beforePhoto' ? 'before' : 'gate'));
        }
        s.reading[field] = back;
      }
    }
    if(s.reading.customPhotos){
      for(const id of Object.keys(s.reading.customPhotos)){
        if(s.reading.customPhotos[id]){
          s.reading.customPhotos[id] = await resolvePhoto(s.reading.customPhotos[id]);
        }
      }
    }
    if(Array.isArray(s.reading.repairs)){
      for(const it of s.reading.repairs) if(it && it.photo) it.photo = await resolvePhoto(it.photo);
    }
  }

  const labelParts = sections.map(s => s.label);
  const reportLabel = labelParts.length > 1
    ? labelParts.slice(0, -1).join(', ') + ' & ' + labelParts[labelParts.length - 1]
    : labelParts[0];

  let sectionsHtml = '';
  let sectionsText = '';
  sections.forEach((s, i)=>{
    if(s.reading && s.reading.skipped){
      sectionsHtml += `
      <h3 style="font-size:13px;color:var(--teal-deep);margin:${i === 0 ? '6px' : '20px'} 0 6px;">${s.label}</h3>
      <div class="report-notes" style="border-color:#EFC9BC;"><strong style="color:var(--rust);">Skipped this visit</strong>${s.reading.notes ? '<div style="margin-top:4px;">' + s.reading.notes + '</div><div style="font-size:11px;color:var(--muted);margin-top:6px;">The reason is internal only \u2014 not emailed to the customer.</div>' : ''}</div>
    `;
      sectionsText += `\n${s.label.toUpperCase()}\nSkipped this visit\n`;
      return;
    }
    const photoHtml = s.reading.photo
      ? [s.reading.photo].concat(s.reading.photoMore || []).map((src, i, all) =>
          `<div style="margin-top:14px;">${all.length > 1 ? `<div style="font-size:11px;color:var(--muted);margin-bottom:4px;text-align:center;">After ${i + 1}</div>` : ''}<img src="${src}" style="max-width:100%;border-radius:10px;border:1px solid var(--line);display:block;margin:0 auto;" alt="${s.label} visit photo ${i + 1}"></div>`).join('')
      : '';
    sectionsHtml += `
      <h3 style="font-size:13px;color:var(--teal-deep);margin:${i === 0 ? '6px' : '20px'} 0 6px;">${s.label}</h3>
      <table class="report-table">${s.rowsHtml}</table>
      ${s.productsHtml}
      ${s.servicedHtml || ''}
      ${s.namedHtml || ''}
      ${s.reading.notes ? `<div class="report-notes">${s.reading.notes}<div style="font-size:11px;color:var(--muted);margin-top:6px;">Internal only — not emailed to the customer.</div></div>` : ''}
      ${photoHtml}
    `;
    // Notes are internal only — deliberately excluded from the emailed report
    sectionsText += `\n${s.label.toUpperCase()}\n${s.rowsText}${s.productsText ? '\nCHEMICALS ADDED\n'+s.productsText : ''}${s.servicedText ? '\nSERVICE PERFORMED\n'+s.servicedText : ''}\n`;
  });

  const durationMs = customer.lastServiceDurationMs;
  const durationHtml = durationMs
    ? `<div class="rdate" style="margin-top:6px;"><span style="font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);text-transform:uppercase;letter-spacing:0.06em;">Service time</span> <span style="font-family:'JetBrains Mono',monospace;font-weight:600;color:var(--ink);">${formatDuration(durationMs)}</span> <span style="font-size:11px;color:var(--muted);">· internal only, not emailed</span></div>`
    : '';

  const out = document.getElementById('reportOutput');
  out.innerHTML = `
    <div class="report-doc">
      <div class="report-head">
        <div>
          <h2>Service report</h2>
          <div class="rdate">${customer.name}${customer.address ? ' — '+customer.address : ''}</div>
          <div class="rdate">${fmtDateTime(sections[0].reading.date)}</div>
          ${durationHtml}
        </div>
        <div class="report-badge">Serviced</div>
      </div>
      ${sectionsHtml}
    </div>
  `;
  // Start and finish on a map, for the office only
  const whereAt = (sections.find(x => x.reading && x.reading.visitLocation) || {}).reading;
  if(whereAt && whereAt.visitLocation){
    const headText = out.querySelector('.report-head > div');
    if(headText) headText.appendChild(visitLocationButton(customer, whereAt.visitLocation));
  }
  // The visit's video (office only, kept 7 days)
  addVisitVideoButton(out, sections);

  const wasRedone = sections.some(s => s.reading && s.reading.isRedo);
  currentReportText = `${reportLabel.toUpperCase()} SERVICE REPORT${wasRedone ? ' (REDONE)' : ''}\n${customer.name}${customer.address ? ' — '+customer.address : ''}\nServiced: ${fmtDateTime(sections[0].reading.date)}\n${sectionsText}`;

  // The version the customer actually receives
  try{
    currentReportHtml = buildReportEmailHtml(
      customer,
      fmtDateTime(sections[0].reading.date),
      sections.map(s => ({
        label: s.label,
        skipped: !!(s.reading && s.reading.skipped),
        readingPairs: s.readingPairs || [],
        productPairs: s.productPairs || [],
        servicePairs: s.servicePairs || []
      })),
      {technician: (currentUser && currentUser.name) ? currentUser.name : '', repairs: sharedRepairsOf(sections)});
  }catch(e){
    // Never let a formatting problem stop a report going out
    currentReportHtml = '';
  }

  // Only one photo can attach automatically (a single email can only carry one dynamic
  // attachment via EmailJS) — prefer earliest section with a photo (pool, then spa, then fountains in order).
  const sectionWithPhoto = sections.find(s => s.reading.photo);
  const attachablePhoto = sectionWithPhoto ? sectionWithPhoto.reading.photo : '';
  // Everything taken this visit, for the email
  currentReportPhotos = collectReportPhotos(sections);
  const photoCount = sections.filter(s => s.reading.photo).length;

  document.getElementById('reportActions').style.display = 'flex';
  document.getElementById('reportActions').dataset.email = customerEmailTo(customer) || customer.email || '';
  document.getElementById('reportActions').dataset.customerName = customer.name;
  document.getElementById('reportActions').dataset.customerId = customerId;
  document.getElementById('reportActions').dataset.readingId = poolReadingId || spaReadingId || (fountainReadingRefs[0] && fountainReadingRefs[0].readingId) || '';
  document.getElementById('reportActions').dataset.poolReadingId = poolReadingId || '';
  document.getElementById('reportActions').dataset.spaReadingId = spaReadingId || '';
  document.getElementById('reportActions').dataset.fountainReadings = JSON.stringify(fountainReadingRefs);
  document.getElementById('reportActions').dataset.type = 'combined';
  document.getElementById('reportActions').dataset.reportLabel = reportLabel;
  document.getElementById('reportActions').dataset.photo = attachablePhoto;

  const sharePhotoBtn = document.getElementById('btnSharePhoto');
  sharePhotoBtn.style.display = attachablePhoto ? 'inline-flex' : 'none';

  if(photoCount > 1){
    showToast(photoCount + ' photos saved — only one can attach to the email automatically');
  }
}

async function techVersion_renderFullCombinedReport(customerId, poolReadingId, spaReadingId, fountainReadingRefs){
  fountainReadingRefs = fountainReadingRefs || [];
  const customer = customers.find(c=>c.id===customerId);
  if(!customer) return;

  const sections = [];

  if(poolReadingId){
    const list = await loadReadings(customerId, 'pool');
    const reading = list.find(r=>r.id===poolReadingId);
    // Use THIS customer's own reading list, not the global one. A customer with
    // a custom setup stores readings under their own keys, so looking them up
    // against the global list found nothing and left the section blank.
    const L = listsForBody(customerId, 'pool', 'pool');
    if(reading) sections.push({label: 'Pool', reading, ...buildReadingSection(reading, L.chemicals, L.dosages)});
  }
  if(spaReadingId){
    const list = await loadReadings(customerId, 'spa');
    const reading = list.find(r=>r.id===spaReadingId);
    const L = listsForBody(customerId, 'spa', 'spa');
    if(reading) sections.push({label: 'Spa', reading, ...buildReadingSection(reading, L.chemicals, L.dosages)});
  }
  for(const ref of fountainReadingRefs){
    const list = await loadFountainReadings(customerId, ref.fountainId);
    const reading = list.find(r=>r.id===ref.readingId);
    if(reading){
      const fountain = getValidFountains(customer).find(f => f.id === ref.fountainId);
      const label = fountain ? fountain.name : 'Fountain';
      const L = listsForBody(customerId, ref.fountainId, 'fountain');
      sections.push({label, reading, ...buildReadingSection(reading, L.chemicals, L.dosages)});
    }
  }

  if(sections.length === 0) return;

  // Pull the images back out of the database for display. Only the photos on
  // this one report are loaded, not the whole library.
  // A reading can hold a photo whose stored copy will not come back. That is
  // the real loss, and it is counted here where both are visible at once.
  photosNotOnThisPhone = [];
  for(const s of sections){
    for(const field of ['photoMore','beforePhotoMore','gatePhotoMore']){
      if(!Array.isArray(s.reading[field])) continue;
      const backs = [];
      for(const ref of s.reading[field]){
        const back = ref ? await resolvePhoto(ref) : null;
        if(back) backs.push(back);
        else if(ref) photosNotOnThisPhone.push(s.label + ' ' + (field === 'photoMore' ? 'after' : field === 'beforePhotoMore' ? 'before' : 'gate'));
      }
      s.reading[field] = backs;
    }
    for(const field of ['photo','beforePhoto','gatePhoto']){
      if(s.reading[field]){
        const back = await resolvePhoto(s.reading[field]);
        if(!back){
          photosNotOnThisPhone.push(s.label + ' '
            + (field === 'photo' ? 'after' : field === 'beforePhoto' ? 'before' : 'gate'));
        }
        s.reading[field] = back;
      }
    }
    if(s.reading.customPhotos){
      for(const id of Object.keys(s.reading.customPhotos)){
        if(s.reading.customPhotos[id]){
          s.reading.customPhotos[id] = await resolvePhoto(s.reading.customPhotos[id]);
        }
      }
    }
    if(Array.isArray(s.reading.repairs)){
      for(const it of s.reading.repairs) if(it && it.photo) it.photo = await resolvePhoto(it.photo);
    }
  }

  const labelParts = sections.map(s => s.label);
  const reportLabel = labelParts.length > 1
    ? labelParts.slice(0, -1).join(', ') + ' & ' + labelParts[labelParts.length - 1]
    : labelParts[0];

  let sectionsHtml = '';
  let sectionsText = '';
  sections.forEach((s, i)=>{
    if(s.reading && s.reading.skipped){
      sectionsHtml += `
      <h3 style="font-size:13px;color:var(--teal-deep);margin:${i === 0 ? '6px' : '20px'} 0 6px;">${s.label}</h3>
      <div class="report-notes" style="border-color:#EFC9BC;"><strong style="color:var(--rust);">Skipped this visit</strong>${s.reading.notes ? '<div style="margin-top:4px;">' + s.reading.notes + '</div><div style="font-size:11px;color:var(--muted);margin-top:6px;">The reason is internal only \u2014 not emailed to the customer.</div>' : ''}</div>
    `;
      sectionsText += `\n${s.label.toUpperCase()}\nSkipped this visit\n`;
      return;
    }
    const photoHtml = s.reading.photo
      ? [s.reading.photo].concat(s.reading.photoMore || []).map((src, i, all) =>
          `<div style="margin-top:14px;">${all.length > 1 ? `<div style="font-size:11px;color:var(--muted);margin-bottom:4px;text-align:center;">After ${i + 1}</div>` : ''}<img src="${src}" style="max-width:100%;border-radius:10px;border:1px solid var(--line);display:block;margin:0 auto;" alt="${s.label} visit photo ${i + 1}"></div>`).join('')
      : '';
    sectionsHtml += `
      <h3 style="font-size:13px;color:var(--teal-deep);margin:${i === 0 ? '6px' : '20px'} 0 6px;">${s.label}</h3>
      <table class="report-table">${s.rowsHtml}</table>
      ${s.productsHtml}
      ${s.servicedHtml || ''}
      ${s.namedHtml || ''}
      ${s.reading.notes ? `<div class="report-notes">${s.reading.notes}<div style="font-size:11px;color:var(--muted);margin-top:6px;">Internal only — not emailed to the customer.</div></div>` : ''}
      ${photoHtml}
    `;
    // Notes are internal only — deliberately excluded from the emailed report
    sectionsText += `\n${s.label.toUpperCase()}\n${s.rowsText}${s.productsText ? '\nCHEMICALS ADDED\n'+s.productsText : ''}${s.servicedText ? '\nSERVICE PERFORMED\n'+s.servicedText : ''}\n`;
  });

  const durationMs = customer.lastServiceDurationMs;
  const durationHtml = durationMs
    ? `<div class="rdate" style="margin-top:6px;"><span style="font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);text-transform:uppercase;letter-spacing:0.06em;">Service time</span> <span style="font-family:'JetBrains Mono',monospace;font-weight:600;color:var(--ink);">${formatDuration(durationMs)}</span> <span style="font-size:11px;color:var(--muted);">· internal only, not emailed</span></div>`
    : '';

  const out = document.getElementById('reportOutput');
  out.innerHTML = `
    <div class="report-doc">
      <div class="report-head">
        <div>
          <h2>${reportLabel} service report</h2>
          <div class="rdate">${customer.name}${customer.address ? ' — '+customer.address : ''}</div>
          <div class="rdate">${fmtDateTime(sections[0].reading.date)}</div>
          ${durationHtml}
        </div>
        <div class="report-badge">Serviced</div>
      </div>
      ${sectionsHtml}
    </div>
  `;
  // Start and finish on a map, for the office only
  const whereAt = (sections.find(x => x.reading && x.reading.visitLocation) || {}).reading;
  if(whereAt && whereAt.visitLocation){
    const headText = out.querySelector('.report-head > div');
    if(headText) headText.appendChild(visitLocationButton(customer, whereAt.visitLocation));
  }

  const wasRedone = sections.some(s => s.reading && s.reading.isRedo);
  currentReportText = `${reportLabel.toUpperCase()} SERVICE REPORT${wasRedone ? ' (REDONE)' : ''}\n${customer.name}${customer.address ? ' — '+customer.address : ''}\nServiced: ${fmtDateTime(sections[0].reading.date)}\n${sectionsText}`;

  // The version the customer actually receives
  try{
    currentReportHtml = buildReportEmailHtml(
      customer,
      fmtDateTime(sections[0].reading.date),
      sections.map(s => ({
        label: s.label,
        skipped: !!(s.reading && s.reading.skipped),
        readingPairs: s.readingPairs || [],
        productPairs: s.productPairs || [],
        servicePairs: s.servicePairs || []
      })),
      {technician: (currentUser && currentUser.name) ? currentUser.name : '', repairs: sharedRepairsOf(sections)});
  }catch(e){
    // Never let a formatting problem stop a report going out
    currentReportHtml = '';
  }

  // Only one photo can attach automatically (a single email can only carry one dynamic
  // attachment via EmailJS) — prefer earliest section with a photo (pool, then spa, then fountains in order).
  const sectionWithPhoto = sections.find(s => s.reading.photo);
  const attachablePhoto = sectionWithPhoto ? sectionWithPhoto.reading.photo : '';
  // Everything taken this visit, for the email
  currentReportPhotos = collectReportPhotos(sections);
  const photoCount = sections.filter(s => s.reading.photo).length;

  document.getElementById('reportActions').style.display = 'flex';
  document.getElementById('reportActions').dataset.email = customerEmailTo(customer) || customer.email || '';
  document.getElementById('reportActions').dataset.customerName = customer.name;
  document.getElementById('reportActions').dataset.customerId = customerId;
  document.getElementById('reportActions').dataset.readingId = poolReadingId || spaReadingId || (fountainReadingRefs[0] && fountainReadingRefs[0].readingId) || '';
  document.getElementById('reportActions').dataset.poolReadingId = poolReadingId || '';
  document.getElementById('reportActions').dataset.spaReadingId = spaReadingId || '';
  document.getElementById('reportActions').dataset.fountainReadings = JSON.stringify(fountainReadingRefs);
  document.getElementById('reportActions').dataset.type = 'combined';
  document.getElementById('reportActions').dataset.reportLabel = reportLabel;
  document.getElementById('reportActions').dataset.photo = attachablePhoto;

  const sharePhotoBtn = document.getElementById('btnSharePhoto');
  sharePhotoBtn.style.display = attachablePhoto ? 'inline-flex' : 'none';

  if(photoCount > 1){
    showToast(photoCount + ' photos saved — only one can attach to the email automatically');
  }
}

function emailjsIsConfigured(){
  // Off for good (Oct 3): EmailJS sent every company's reports from one shared
  // mailbox. Reports go only through the office's sender now; if it can't
  // send, the report waits for the technician to resend it.
  return false;
  return EMAILJS_PUBLIC_KEY !== 'YOUR_PUBLIC_KEY'
    && EMAILJS_SERVICE_ID !== 'YOUR_SERVICE_ID'
    && EMAILJS_TEMPLATE_ID !== 'YOUR_TEMPLATE_ID'
    && typeof emailjs !== 'undefined';
}

function reportTypeLabel(type){
  if(type === 'combined'){
    const stored = document.getElementById('reportActions').dataset.reportLabel;
    return stored || 'Pool & Spa';
  }
  if(type === 'spa') return 'Spa';
  return 'Pool';
}


// ----- picking several jobs on a day (Dec 16): press and hold a job, tap others, then Reschedule all or Delete all -----
function acalPickWire(r, key, sheet){
  r.dataset.jobKey = key;
  let timer = 0, sx = 0, sy = 0, fired = false;
  const stop = ()=>{ if(timer){ clearTimeout(timer); timer = 0; } };
  const inControl = e => !!(e.target && e.target.closest && e.target.closest('button,select,input,textarea,a'));
  r.addEventListener('pointerdown', e=>{
    fired = false;
    if(inControl(e)) return;
    sx = e.clientX; sy = e.clientY; stop();
    timer = setTimeout(()=>{ timer = 0; fired = true; try{ if(navigator.vibrate) navigator.vibrate(15); }catch(x){} acalPickToggle(key, sheet); }, 500);
  });
  r.addEventListener('pointermove', e=>{ if(timer && (Math.abs(e.clientX - sx) > 10 || Math.abs(e.clientY - sy) > 10)) stop(); });
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(n => r.addEventListener(n, stop));
  r.addEventListener('contextmenu', e=>{ if(fired || Object.keys(acalPicked).length) e.preventDefault(); });
  r.addEventListener('click', e=>{
    if(fired){ fired = false; e.stopPropagation(); return; }
    if(Object.keys(acalPicked).length && !inControl(e)){ e.stopPropagation(); acalPickToggle(key, sheet); }
  });
  r.style.userSelect = 'none'; r.style.webkitUserSelect = 'none'; r.style.webkitTouchCallout = 'none';
}
function acalPickToggle(key, sheet){
  if(acalPicked[key]) delete acalPicked[key]; else acalPicked[key] = true;
  acalPickPaint(sheet);
}
// Colors the picked rows, sets the Select all label and draws the bar with what can be done to them
function acalPickPaint(sheet){
  if(!sheet) return;
  const keys = sheet.__winKeys || [], n = keys.filter(k => acalPicked[k]).length;
  sheet.querySelectorAll('[data-job-key]').forEach(r=>{
    const on = !!acalPicked[r.dataset.jobKey];
    r.style.background = on ? 'var(--teal-soft,rgba(14,116,120,.12))' : '';
    r.style.boxShadow = on ? 'inset 3px 0 0 var(--gold,#c9a227)' : '';
  });
  const sa = sheet.querySelector('#acalSelAll');
  if(sa) sa.textContent = keys.length && n === keys.length ? 'Clear all' : 'Select all';
  const bar = sheet.querySelector('#acalPickBar');
  if(!bar) return;
  bar.innerHTML = '';
  if(!n){ bar.style.cssText = ''; return; }   // nothing picked: no leftover colored bar (Dec 18)
  bar.style.cssText = 'display:flex;align-items:center;gap:8px;margin:6px 0 2px;padding:8px 10px;border-radius:10px;background:var(--teal-soft,rgba(14,116,120,.12));';
  const lab = document.createElement('b'); lab.style.cssText = 'flex:1;font-size:13px;'; lab.textContent = n + ' selected';
  const mk = (txt, fn, danger)=>{ const b = document.createElement('button'); b.type = 'button'; b.className = 'btn btn-ghost'; b.style.cssText = 'width:auto;flex:0 0 auto;padding:6px 10px;font-size:13px;' + (danger ? 'color:var(--rust);' : ''); b.textContent = txt; b.addEventListener('click', e=>{ e.stopPropagation(); fn(); }); return b; };
  bar.appendChild(lab);
  bar.appendChild(mk('Reschedule all', ()=>acalPickMove(sheet)));
  bar.appendChild(mk('Take off all', ()=>acalPickDelete(sheet), true));
  bar.appendChild(mk('Clear', ()=>{ acalPicked = {}; acalPickPaint(sheet); }));
}
// The picked jobs as the calendar day window builds them (each with its move settings and bin)
function acalPickedEntries(){
  return vjJobsUpcoming(true).filter(e => e.key && acalPicked[e.key]);
}
async function acalPickDelete(sheet){
  const list = acalPickedEntries().filter(e => e.bin);
  if(!list.length){ showToast('Nothing to delete'); return; }
  const when = new Date(acalSel + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const ok = await confirmDialog('Take ' + list.length + (list.length === 1 ? ' job' : ' jobs') + ' off ' + when + '? They come off the routes too.', 'Take off all');
  if(!ok) return;
  acalPicked = {};
  for(const e of list){
    acalAutoYes = true;
    try{ e.bin.click(); }catch(err){ weirProblem('acalPickDelete', err); }
    acalAutoYes = false;
    await new Promise(res => setTimeout(res, 30));
  }
  acalDraw();
  showToast(list.length === 1 ? 'Taken off' : list.length + ' jobs taken off');
}
function acalPickMove(sheet){
  const list = acalPickedEntries().filter(e => e.move);
  if(!list.length){ showToast('Nothing to reschedule'); return; }
  const o = document.createElement('div');
  o.className = 'confirm-overlay'; o.id = 'acalPickMoveWin';
  const tom = typeof weirAddDaysISO === 'function' ? weirAddDaysISO(acalSel, 1) : acalSel;
  o.innerHTML = '<div class="confirm-box"><p>Move ' + list.length + (list.length === 1 ? ' job' : ' jobs') + ' to which day?</p><input type="date" id="acalPickDay" value="' + tom + '" style="width:100%;margin:0 0 14px;padding:10px;font-size:15px;border:1px solid var(--line);border-radius:10px;"><div class="btn-row"><button class="btn btn-ghost" id="acalPickNo">Cancel</button><button class="btn btn-primary" id="acalPickYes">Move all</button></div></div>';
  document.body.appendChild(o);
  o.addEventListener('click', e=>{ if(e.target === o) o.remove(); });
  o.querySelector('#acalPickNo').addEventListener('click', ()=>o.remove());
  o.querySelector('#acalPickYes').addEventListener('click', async ()=>{
    const to = o.querySelector('#acalPickDay').value;
    if(!to){ showToast('Pick a day'); return; }
    o.remove();
    let bad = 0;
    for(const e of list){
      let moved = false;
      try{ moved = (await e.move.onMove(to, e.tech || e.move.techId || '', undefined)) !== false; }catch(err){ console.warn('move failed', err); }
      if(!moved) bad++;
    }
    acalPicked = {};
    acalDraw();
    showToast(bad ? (list.length - bad) + ' moved, ' + bad + ' couldn’t be' : (list.length === 1 ? 'Moved' : list.length + ' jobs moved'));
  });
}
