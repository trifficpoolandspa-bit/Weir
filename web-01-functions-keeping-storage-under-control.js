// web-01-functions-keeping-storage-under-control.js
// Part 1 of 9 of the website's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function syncNoteSave(key){
  if(SYNCED_RECORD_KEYS.indexOf(key) === -1) return;
  // Early in start-up the sign-in is not loaded yet; the first sync picks
  // everything up anyway
  if(typeof syncNoteRecordChange !== 'function') return;
  syncNoteRecordChange();
}

function lsSet(key, value){
  try{
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    // Never let telling sync about a change get in the way of the save itself
    try{ syncNoteSave(key); }catch(e){ weirProblem('lsSet', e); }
    try{ if(typeof alertsNoteSave === 'function') alertsNoteSave(key); }catch(e){ weirProblem('lsSet', e); }
    return true;
  }catch(e){
    weirProblem('save ' + String(key).split(':')[0], e);
    const full = e && (e.name === 'QuotaExceededError'
      || e.name === 'NS_ERROR_DOM_QUOTA_REACHED'
      || e.code === 22 || e.code === 1014);
    console.error('Could not save "' + key + '":', e);

    // Clear photos off older visits and try once more before troubling anyone
    if(full && typeof makeRoomForSave === 'function' && !lsSet._retrying){
      lsSet._retrying = true;
      try{
        const freed = makeRoomForSave();
        if(freed > 0){
          try{
            localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
            lsSet._retrying = false;
            try{ syncNoteSave(key); }catch(e){ weirProblem('lsSet', e); }
            if(typeof showToast === 'function'){
              showToast('Freed space by clearing photos from older visits');
            }
            return true;
          }catch(e2){ /* still full — fall through to the warning */ }
        }
      } finally { lsSet._retrying = false; }
    }

    if(full && !storageWarningShown){
      storageWarningShown = true;
      if(typeof alertDialog === 'function'){
        alertDialog(
          'The browser has run out of storage, so nothing new can be saved right now. ' +
          'Anything you change will be lost until space is freed up. ' +
          'Download a backup, then clear old visit photos — they take up the most room.',
          'Storage is full');
      } else {
        alert('Storage is full — changes are not being saved. Download a backup and clear old photos.');
      }
      setTimeout(()=>{ storageWarningShown = false; }, 30000);
    } else if(!full){
      // Not a quota problem, so something unexpected broke. A console message
      // helps nobody in the field — report it properly.
      if(typeof reportStorageFailure === 'function') reportStorageFailure(key, e);
      else if(typeof showToast === 'function') showToast("Couldn't save that");
    }
    return false;
  }
}

function dayColorFor(day){
  return DAY_COLORS[day] || NO_DAY_COLOR;
}

async function geocodeAddress(address){
  try{
    const url = 'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' + encodeURIComponent(address);
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    if(!res.ok) return null;
    const data = await res.json();
    if(data && data.length > 0){
      return { lat: parseFloat(data[0].lat), lng: parseFloat(data[0].lon) };
    }
    return null;
  }catch(e){
    return null;
  }
}

function wait(ms){
  return new Promise(resolve => setTimeout(resolve, ms));
}

function hideAddressSuggestions(){
  const box = document.getElementById('addressSuggestions');
  box.style.display = 'none';
  box.innerHTML = '';
}

async function searchAddressSuggestions(query){
  try{
    const url = 'https://nominatim.openstreetmap.org/search?format=json&addressdetails=1&limit=5&q=' + encodeURIComponent(query);
    const res = await fetch(url, { headers: { 'Accept-Language': 'en' } });
    if(!res.ok) return [];
    return await res.json();
  }catch(e){
    return [];
  }
}

function streetFromResult(r){
  const addr = r.address || {};
  const parts = [addr.house_number, addr.road].filter(Boolean);
  if(parts.length) return parts.join(' ');
  return (r.display_name || '').split(',')[0].trim();
}

function renderAddressSuggestions(results){
  const box = document.getElementById('addressSuggestions');
  if(!results || results.length === 0){
    hideAddressSuggestions();
    return;
  }
  box.innerHTML = '';
  results.forEach(r=>{
    const item = document.createElement('div');
    item.textContent = r.display_name;
    item.style.padding = '10px 12px';
    item.style.fontSize = '13px';
    item.style.cursor = 'pointer';
    item.style.borderBottom = '1px solid var(--line)';
    item.addEventListener('mouseenter', ()=>{ item.style.background = 'var(--surface-alt)'; });
    item.addEventListener('mouseleave', ()=>{ item.style.background = '#fff'; });
    item.addEventListener('mousedown', (e)=>{
      e.preventDefault();
      const addr = r.address || {};
      const street = streetFromResult(r);
      const city = addr.city || addr.town || addr.village || addr.hamlet || addr.suburb || '';
      const state = addr.state || '';
      const zip = addr.postcode || '';

      document.getElementById('icAddress').value = street;
      document.getElementById('icCity').value = city;
      document.getElementById('icState').value = state;
      document.getElementById('icZip').value = zip;

      selectedAddressCoords = {
        address: street, city, state, zip,
        lat: parseFloat(r.lat), lng: parseFloat(r.lon)
      };
      hideAddressSuggestions();
    });
    box.appendChild(item);
  });
  box.style.display = 'block';
}

function fullAddressFor(c){
  return [c.address, c.city, c.state, c.zip].filter(Boolean).join(', ');
}

// A customer in a search list: the name, with the full address beneath it, so
// two customers with the same name can be told apart
function nameWithAddress(el, c){
  const addr = fullAddressFor(c || {});
  el.innerHTML = '<span>' + esc(displayName((c && c.name) || '')) + '</span>'
    + '<span style="display:block;font-size:11.5px;font-weight:400;color:var(--muted);margin-top:1px;">'
    + esc(addr || 'No address on file') + '</span>';
}

function saveRoutes(){
  lsSet('routes', routes);
}

function saveRouteOrders(dayJustChanged){
  lsSet('routeOrders', routeOrders);

  // A technician dragging on their phone saves an override that would otherwise
  // shadow this order forever. Setting the order here is the admin's decision,
  // so clear those overrides for the day being changed.
  if(dayJustChanged){
    const fro = lsGet('fieldRouteOrder') || {};
    let touched = false;
    Object.keys(fro).forEach(k=>{
      // Keys look like "day:Monday", "date:2026-08-20", or an older bare day name
      if(k === dayJustChanged
         || k.startsWith('day:' + dayJustChanged)
         || k.startsWith('date:')){
        delete fro[k];
        touched = true;
      }
    });
    if(touched) lsSet('fieldRouteOrder', fro);
  }
}

// All of a customer's days, in week order, for showing ("Monday + Thursday")
function customerDaysText(c){
  const days = [c.day].concat(Array.isArray(c.extraDays) ? c.extraDays : []).filter(Boolean);
  const order = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  return days.length ? days.sort((a, b) => order.indexOf(a) - order.indexOf(b)).join(' + ') : '';
}

function routeKeyFor(c){
  return c.technicianId ? String(c.technicianId) : 'unassigned';
}

function routeLabelFor(key){
  if(key === 'unassigned') return 'Unassigned';
  const tech = (typeof technicians !== 'undefined' ? technicians : []).find(t => String(t.id) === String(key));
  return tech ? (tech.name || 'Technician') : 'Unassigned';
}

// Every technician, whether or not they have customers that day, and
// Unassigned when some of the day's customers have no technician
function routesForDay(day){
  const keys = (typeof technicians !== 'undefined' ? technicians : []).map(t => String(t.id));
  if(customers.some(c => customerServicedOn(c, day) && c.active !== false && !c.technicianId)) keys.push('unassigned');
  return keys
    .map(key => ({ key, label: routeLabelFor(key) }))
    .sort((a,b)=>{
      if(a.key === 'unassigned') return 1;
      if(b.key === 'unassigned') return -1;
      return a.label.localeCompare(b.label);
    });
}

function dayOrdersFor(day){
  if(!routeOrders[day]) routeOrders[day] = {};
  // An order saved under named routes (or the older single list) is split by
  // technician, keeping everyone's order relative to each other, so nobody's
  // route is shuffled by the change
  const techKeys = new Set((typeof technicians !== 'undefined' ? technicians : []).map(t => String(t.id)).concat('unassigned'));
  const saved = routeOrders[day];
  const oldShape = Array.isArray(saved) || Object.keys(saved).some(k => !techKeys.has(k));
  if(oldShape){
    const flat = Array.isArray(saved) ? saved.slice()
      : Object.keys(saved).reduce((all, k) => all.concat(Array.isArray(saved[k]) ? saved[k] : []), []);
    const byTech = {};
    flat.forEach(id=>{
      const c = customers.find(x => x.id === id);
      if(!c) return;
      const key = routeKeyFor(c);
      byTech[key] = byTech[key] || [];
      if(byTech[key].indexOf(id) === -1) byTech[key].push(id);   // never twice
    });
    routeOrders[day] = byTech;
    saveRouteOrders();
  }
  return routeOrders[day];
}

function getOrderedCustomersForDay(day, routeKey){
  const dayRouteCustomers = customers.filter(c => customerServicedOn(c, day) && c.active !== false && routeKeyFor(c) === routeKey);
  const dayIds = dayRouteCustomers.map(c => c.id);
  const dayOrders = dayOrdersFor(day);
  // Dec 12: the saved order is only ever added to here, never trimmed. A
  // customer who isn't on the list for a moment (not loaded yet, off this week,
  // another technician) keeps their place for when they come back; before, the
  // trimmed list was saved, so everyone was put back at the end in no order.
  const stored = Array.isArray(dayOrders[routeKey]) ? dayOrders[routeKey] : [];
  const added = dayIds.filter(id => !stored.includes(id));
  if(added.length || !Array.isArray(dayOrders[routeKey])){
    dayOrders[routeKey] = stored.concat(added);
    saveRouteOrders();
  }
  return dayOrders[routeKey].filter(id => dayIds.includes(id)).map(id => dayRouteCustomers.find(c => c.id === id)).filter(Boolean);
}

// placeBelow: drop landed on the lower half of the target row
function reorderCustomer(day, routeKey, draggedId, targetId, placeBelow){
  const dayOrders = dayOrdersFor(day);
  const order = dayOrders[routeKey] || [];
  const fromIndex = order.indexOf(draggedId);
  if(fromIndex === -1) return;

  order.splice(fromIndex, 1);

  // Work out the target position AFTER removal so indexes don't drift
  let toIndex = order.indexOf(targetId);
  if(toIndex === -1){ order.splice(fromIndex, 0, draggedId); return; }
  if(placeBelow) toIndex += 1;

  order.splice(toIndex, 0, draggedId);
  dayOrders[routeKey] = order;
  saveRouteOrders(day);
  renderRouteOrderList();
  renderRouteMapPins();
}

// Move one position up or down — precise, no dragging needed. One place among
// the stops that show, however many hidden ones sit between them in the list.
function nudgeRouteCustomer(day, routeKey, customerId, delta){
  const shown = getOrderedCustomersForDay(day, routeKey).map(c => c.id);
  const i = shown.indexOf(customerId);
  const neighbour = shown[i + delta];
  if(i === -1 || neighbour === undefined) return;
  const dayOrders = dayOrdersFor(day);
  const order = dayOrders[routeKey] || [];
  order.splice(order.indexOf(customerId), 1);
  order.splice(order.indexOf(neighbour) + (delta > 0 ? 1 : 0), 0, customerId);
  dayOrders[routeKey] = order;
  saveRouteOrders(day);
  renderRouteOrderList();
  renderRouteMapPins();
}

function renderRouteOrderList(){
  const container = document.getElementById('routeOrderList');
  if(!selectedRoute){
    container.innerHTML = emptyState('No customers scheduled for ' + selectedMapDay + ' yet.');
    return;
  }
  const ordered = getOrderedCustomersForDay(selectedMapDay, selectedRoute);
  if(ordered.length === 0){
    container.innerHTML = emptyState('No customers scheduled for ' + selectedMapDay + ' yet.');
    return;
  }
  container.innerHTML = '';
  ordered.forEach((c, i)=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    row.style.gap = '8px';
    row.dataset.customerId = c.id;
    row.dataset.reorderKey = c.id;

    const handle = document.createElement('div');
    handle.textContent = '\u2261';
    handle.title = 'Drag to reorder';
    handle.style.color = 'var(--muted)';
    handle.style.fontSize = '19px';
    handle.style.flexShrink = '0';
    handle.style.padding = '0 8px 0 2px';
    attachTouchReorder(handle, row, container, '[data-reorder-key]', (keys)=>{
      const dayOrders = dayOrdersFor(selectedMapDay);
      dayOrders[selectedRoute] = keys.slice();
      saveRouteOrders(selectedMapDay);
      renderRouteOrderList();
      renderRouteMapPins();
    });

    const badge = document.createElement('div');
    badge.style.width = '24px';
    badge.style.height = '24px';
    badge.style.borderRadius = '50%';
    badge.style.background = dayColorFor(selectedMapDay);
    badge.style.color = '#fff';
    badge.style.display = 'flex';
    badge.style.alignItems = 'center';
    badge.style.justifyContent = 'center';
    badge.style.fontSize = '11px';
    badge.style.fontWeight = '700';
    badge.style.flexShrink = '0';
    badge.textContent = i + 1;

    const info = document.createElement('div');
    info.style.flex = '1';
    info.style.minWidth = '0';
    info.innerHTML = `<div class="cust-name" style="font-size:13.5px;">${c.name}</div><div class="cust-meta" style="font-size:11.5px;">${c.address || 'No address on file'}</div>`;

    const nudgeWrap = document.createElement('div');
    nudgeWrap.style.cssText = 'display:flex;flex-direction:column;gap:2px;flex-shrink:0;';
    [['\u2191', -1, 'Move up', i === 0],
     ['\u2193',  1, 'Move down', i === ordered.length - 1]].forEach(([sym, delta, title, disabled])=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = sym;
      b.title = title;
      b.style.cssText = 'width:26px;height:20px;padding:0;border:1px solid var(--line);border-radius:5px;'
        + 'background:#fff;color:var(--ink);font-size:11px;line-height:1;cursor:pointer;'
        + (disabled ? 'opacity:0.3;pointer-events:none;' : '');
      b.addEventListener('click', (e)=>{
        e.stopPropagation();
        nudgeRouteCustomer(selectedMapDay, selectedRoute, c.id, delta);
      });
      nudgeWrap.appendChild(b);
    });

    row.appendChild(handle);
    row.appendChild(badge);
    row.appendChild(info);
    row.appendChild(nudgeWrap);

    row.addEventListener('dragstart', (e)=>{
      draggedCustomerId = c.id;
      row.style.opacity = '0.4';
      e.dataTransfer.effectAllowed = 'move';
    });
    row.addEventListener('dragend', ()=>{
      row.style.opacity = '1';
      draggedCustomerId = null;
      container.querySelectorAll('.cust-row').forEach(r => {
        r.style.borderTop = '';
        r.style.borderBottom = '';
      });
    });
    function dropIsBelow(e){
      const r = row.getBoundingClientRect();
      return (e.clientY - r.top) > r.height / 2;
    }
    function clearMarks(){
      row.style.borderTop = '';
      row.style.borderBottom = '';
    }

    row.addEventListener('dragover', (e)=>{
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      if(!draggedCustomerId || draggedCustomerId === c.id) return;
      // Show the line on the edge the customer will actually land on
      clearMarks();
      if(dropIsBelow(e)) row.style.borderBottom = '3px solid var(--gold)';
      else row.style.borderTop = '3px solid var(--gold)';
    });
    row.addEventListener('dragleave', clearMarks);
    row.addEventListener('drop', (e)=>{
      e.preventDefault();
      const below = dropIsBelow(e);
      clearMarks();
      if(draggedCustomerId && draggedCustomerId !== c.id){
        reorderCustomer(selectedMapDay, selectedRoute, draggedCustomerId, c.id, below);
      }
    });

    container.appendChild(row);
  });
}

function renderMapDayFilter(){
  const container = document.getElementById('mapDayFilter');
  container.innerHTML = '';
  DAYS_OF_WEEK.forEach(day=>{
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost';
    btn.style.width = 'auto';
    btn.style.padding = '7px 12px';
    btn.style.fontSize = '12.5px';
    btn.textContent = day.slice(0,3);
    if(day === selectedMapDay){
      btn.style.background = 'var(--teal-deep)';
      btn.style.color = '#fff';
      btn.style.borderColor = 'var(--teal-deep)';
    }
    btn.addEventListener('click', ()=>{
      selectedMapDay = day;
      // The technician picked stays picked on the new day
      renderMapDayFilter();
      renderRouteFilter();
      renderRouteOrderList();
      renderRouteMapPins();
    });
    container.appendChild(btn);
  });
}

function renderRouteFilter(){
  const container = document.getElementById('mapRouteFilter');
  const options = routesForDay(selectedMapDay);
  if(!selectedRoute || !options.some(o => o.key === selectedRoute)){
    selectedRoute = options.length ? options[0].key : null;
  }
  container.innerHTML = '';
  if(options.length === 0) return;
  // A dropdown of technicians (and Unassigned when that day has any)
  const pick = document.createElement('select');
  pick.id = 'mapTechnicianSelect';
  pick.setAttribute('aria-label', 'Technician');
  pick.style.cssText = 'width:auto;min-width:200px;padding:7px 10px;font-size:13.5px;';
  options.forEach(opt=>{
    const o = document.createElement('option');
    o.value = opt.key; o.textContent = opt.label;
    pick.appendChild(o);
  });
  pick.value = selectedRoute;
  pick.addEventListener('change', ()=>{
    selectedRoute = pick.value;
    renderRouteOrderList();
    renderRouteMapPins();
  });
  container.appendChild(pick);
}

function renderMapLegend(){
  const container = document.getElementById('mapLegend');
  container.innerHTML = '';
  DAYS_OF_WEEK.forEach(day=>{
    const span = document.createElement('span');
    span.style.display = 'inline-flex';
    span.style.alignItems = 'center';
    span.style.gap = '5px';
    span.innerHTML = `<span style="width:9px;height:9px;border-radius:50%;background:${dayColorFor(day)};display:inline-block;"></span>${day}`;
    container.appendChild(span);
  });
}

function owTech(){
  return selectedRoute && selectedRoute !== 'unassigned' ? technicians.find(t => String(t.id) === String(selectedRoute)) : null;
}

function owShort(iso){ return new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'}); }

// The start of the stretch now running, or the next one
function owSeasonStart(ow){
  const today = owLocalISO(new Date());
  const y = Number(today.slice(0, 4));
  let s = y + '-' + (ow.from || '11-01');
  if(s > today && owInSeason(ow, today)) s = (y - 1) + '-' + (ow.from || '11-01');
  if(s < today && !owInSeason(ow, today)) s = (y + 1) + '-' + (ow.from || '11-01');
  return s;
}

// The first full week of the stretch starts on its first Monday
function owFirstMonday(ow){
  const s = owSeasonStart(ow), m = owMonday(s);
  return m === s ? m : owLocalISO(new Date(new Date(m + 'T12:00:00').getTime() + 7 * 86400000));
}

function owSave(t){ saveTechnicians(); renderRouteOrderList(); }

function renderOffWeeks(){
  const card = document.getElementById('offWeeksCard');
  if(!card) return;
  const t = owTech();
  if(!t){ card.style.display = 'none'; card.innerHTML = ''; return; }
  card.style.display = 'block';
  const ow = t.offWeeks || {};
  const on = !!ow.on;
  const name = esc(t.name || 'This technician');
  card.innerHTML = '<div class="section-head"><h2 style="font-size:16px;">Weeks off &mdash; ' + name + '</h2>'
    + '<label class="toggle-switch" style="margin-left:auto;" title="Weeks off"><input type="checkbox" id="owOn"' + (on ? ' checked' : '') + '><span class="toggle-slider"></span></label></div>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:-6px 0 14px;">For part of the year ' + name + ' works some weeks and has others off. On an off week their phone shows only the customers below, plus any work orders, tasks or filter cleans the office sends &mdash; so the off weeks are free for repairs. Everyone else is skipped that week, not moved.</p>'
    + '<div id="owBody"></div>';
  card.querySelector('#owOn').addEventListener('change', e=>{
    if(e.target.checked){
      const fresh = Object.assign({from: '11-01', to: '03-31', keep: []}, t.offWeeks || {}, {on: true});
      // Every other week to start with, working the first week
      if(!fresh.work) fresh.work = 1;
      if(!fresh.off) fresh.off = 1;
      if(!fresh.firstOff) fresh.firstOff = owLocalISO(new Date(new Date(owFirstMonday(fresh) + 'T12:00:00').getTime() + owWork(fresh) * 7 * 86400000));
      t.offWeeks = fresh;
    } else {
      t.offWeeks = Object.assign({}, t.offWeeks || {}, {on: false});
    }
    owSave(t);
    showToast((e.target.checked ? 'Weeks off turned on for ' : 'Weeks off turned off for ') + (t.name || 'this technician'));
  });
  if(!on) return;

  const body = card.querySelector('#owBody');
  const mdSelects = (key, label)=>{
    const [m, d] = String(ow[key] || (key === 'from' ? '11-01' : '03-31')).split('-').map(Number);
    let h = '<div class="field" style="margin:0;flex:0 0 auto;"><label>' + label + '</label><div style="display:flex;gap:6px;">'
      + '<select data-ow="' + key + '-m" style="width:auto;">' + OW_MONTHS.map((n, i) => '<option value="' + (i + 1) + '"' + (i + 1 === m ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>'
      + '<select data-ow="' + key + '-d" style="width:auto;">';
    for(let i = 1; i <= 31; i++) h += '<option value="' + i + '"' + (i === d ? ' selected' : '') + '>' + i + '</option>';
    return h + '</select></div></div>';
  };
  // Work so many weeks, then off so many, and repeat (Oct 9)
  const work = owWork(ow), offN = owOff(ow), cycle = work + offN;
  const nums = (n, sel) => Array.from({length: n}, (_, i) => '<option value="' + (i + 1) + '"' + (i + 1 === sel ? ' selected' : '') + '>' + (i + 1) + '</option>').join('');
  let h = '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:14px;font-size:13.5px;font-weight:600;">'
    + '<span>Work</span><select id="owWork" style="width:auto;">' + nums(8, work) + '</select>'
    + '<span>' + (work === 1 ? 'week' : 'weeks') + ', then off</span><select id="owOff" style="width:auto;">' + nums(8, offN) + '</select>'
    + '<span>' + (offN === 1 ? 'week' : 'weeks') + '</span>'
    + '<span style="font-size:12px;font-weight:400;color:var(--muted);margin-left:6px;">and repeat &middot; 1 and 1 is every other week</span></div>';
  // First week off: any week of the first round of the pattern; the one
  // chosen is whichever starts a run of off weeks as things stand
  const m0 = owFirstMonday(ow);
  const choices = Array.from({length: cycle}, (_, i) => owLocalISO(new Date(new Date(m0 + 'T12:00:00').getTime() + i * 7 * 86400000)));
  const startsRun = iso => { const w = Math.round((new Date(iso + 'T12:00:00') - new Date(owMonday(ow.firstOff || m0) + 'T12:00:00')) / (7 * 86400000)); return ((w % cycle) + cycle) % cycle === 0; };
  h += '<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-end;margin-bottom:14px;">'
    + mdSelects('from', 'From') + mdSelects('to', 'To')
    + '<div class="field" style="margin:0;flex:0 0 auto;"><label>First week off</label><select id="owFirst" style="width:auto;min-width:170px;">'
    + choices.map(c => '<option value="' + c + '"' + (startsRun(c) ? ' selected' : '') + '>Week of ' + owShort(c) + '</option>').join('')
    + '</select></div>'
    + '<span style="font-size:12px;color:var(--muted);padding-bottom:10px;">Repeats every year</span></div>';

  // The coming weeks it covers, on or off
  const weeks = [];
  let mon = owMonday(owLocalISO(new Date()));
  for(let i = 0; i < 70 && weeks.length < 10; i++){
    // Weeks that start inside the stretch
    if(owInSeason(ow, mon)) weeks.push({mon, off: owIsOffWeek(ow, mon)});
    mon = owLocalISO(new Date(new Date(mon + 'T12:00:00').getTime() + 7 * 86400000));
  }
  h += '<div style="font-size:12px;font-weight:600;color:var(--muted);margin:0 0 6px;">Coming weeks</div>'
    + '<div style="display:flex;gap:6px;overflow-x:auto;padding-bottom:4px;margin-bottom:16px;">'
    + weeks.map(w => '<div style="flex:0 0 auto;text-align:center;padding:7px 10px;border-radius:9px;min-width:64px;'
        + (w.off ? 'background:#F1F3F2;border:1px dashed #C9D3D1;color:var(--muted);' : 'background:var(--teal-pale);border:1px solid #BFDAD6;color:var(--ink);') + '">'
        + '<div style="font-size:11px;font-weight:600;">' + owShort(w.mon) + '</div>'
        + '<div style="font-size:10.5px;font-weight:700;letter-spacing:.04em;margin-top:2px;">' + (w.off ? 'OFF' : 'ON') + '</div></div>').join('')
    + '</div>';

  const keep = (ow.keep || []).map(id => customers.find(c => c.id === id)).filter(Boolean);
  h += '<div style="border-top:1px solid var(--line);padding-top:14px;">'
    + '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px;"><div style="font-size:13.5px;font-weight:700;">Still serviced on off weeks</div>'
    + '<span class="section-count">' + keep.length + (keep.length === 1 ? ' customer' : ' customers') + '</span></div>'
    + '<div id="owKeep" style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;"></div>'
    + '<button type="button" class="btn btn-ghost" id="owAdd" style="width:auto;padding:7px 12px;font-size:12.5px;">+ Add customers</button></div>';
  body.innerHTML = h;

  const keepBox = body.querySelector('#owKeep');
  keep.forEach(c=>{
    const chip = document.createElement('span');
    chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;background:var(--teal-pale);color:var(--ink);font-size:12px;font-weight:600;padding:4px 8px;border-radius:8px;';
    chip.appendChild(document.createTextNode(displayName(c.name)));
    const x = document.createElement('button');
    x.type = 'button';
    x.textContent = '×';
    x.title = 'Skip them on off weeks too';
    x.style.cssText = 'border:none;background:none;color:var(--rust);cursor:pointer;font-size:14px;line-height:1;padding:0;';
    x.addEventListener('click', ()=>{ t.offWeeks.keep = (t.offWeeks.keep || []).filter(id => id !== c.id); owSave(t); });
    chip.appendChild(x);
    keepBox.appendChild(chip);
  });
  const setMD = (key)=>{
    const m = body.querySelector('[data-ow="' + key + '-m"]').value, d = body.querySelector('[data-ow="' + key + '-d"]').value;
    t.offWeeks[key] = String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
    owSave(t);
  };
  body.querySelectorAll('[data-ow]').forEach(s => s.addEventListener('change', ()=> setMD(s.dataset.ow.split('-')[0])));
  body.querySelector('#owFirst').addEventListener('change', e=>{ t.offWeeks.firstOff = e.target.value; owSave(t); });
  body.querySelector('#owWork').addEventListener('change', e=>{ t.offWeeks.work = Number(e.target.value); owSave(t); });
  body.querySelector('#owOff').addEventListener('change', e=>{ t.offWeeks.off = Number(e.target.value); owSave(t); });
  body.querySelector('#owAdd').addEventListener('click', ()=>{
    const holder = {name: (t.name || 'this technician') + '’s off weeks', customerIds: (t.offWeeks.keep || []).slice()};
    openGroupCustomerPicker(holder, {
      hint: 'Tick everyone ' + (t.name || 'this technician') + ' still services on an off week.',
      only: c => String(c.technicianId || '') === String(t.id),
      save: ()=>{ t.offWeeks.keep = holder.customerIds.slice(); saveTechnicians(); },
      done: ()=> renderRouteOrderList()
    });
  });
}

// The route list: who still goes on an off week, and how many stops are left
function markOffWeekRoute(){
  const list = document.getElementById('routeOrderList');
  const note = document.getElementById('owRouteNote');
  if(note){ note.style.display = 'none'; note.innerHTML = ''; }
  const t = owTech();
  const ow = t && t.offWeeks && t.offWeeks.on ? t.offWeeks : null;
  if(!ow || !list) return;
  const rows = list.querySelectorAll('[data-customer-id]');
  if(!rows.length) return;
  let kept = 0;
  rows.forEach(r=>{
    if((ow.keep || []).indexOf(r.dataset.customerId) === -1) return;
    kept++;
    const pill = document.createElement('span');
    pill.textContent = 'Every week';
    pill.title = 'Still visited on ' + (t.name || 'their') + '’s off weeks';
    pill.style.cssText = 'flex-shrink:0;background:var(--teal-pale);color:var(--ink);font-size:10.5px;font-weight:700;padding:3px 8px;border-radius:7px;white-space:nowrap;';
    r.insertBefore(pill, r.lastChild);
  });
  if(!note) return;
  const md = s => { const [m, d] = String(s).split('-').map(Number); return OW_MONTHS[m - 1] + ' ' + d; };
  note.innerHTML = 'Off weeks (' + md(ow.from || '11-01') + '&ndash;' + md(ow.to || '03-31') + '): <b style="color:var(--ink);">'
    + kept + ' of ' + rows.length + (rows.length === 1 ? ' stop' : ' stops') + '</b>';
  note.style.display = 'block';
}

function initRouteMap(){
  if(routeMapInstance) return;

  // The map library is loaded from the internet. Without it the map can't be
  // drawn, but the route list underneath is the useful part — so say what
  // happened and carry on rather than throwing and showing a blank page.
  if(typeof L === 'undefined'){
    const box = document.getElementById('routeMap');
    if(box && !box.dataset.noMapNoted){
      box.dataset.noMapNoted = 'true';
      box.style.display = 'flex';
      box.style.alignItems = 'center';
      box.style.justifyContent = 'center';
      box.style.textAlign = 'center';
      box.style.padding = '18px';
      box.style.background = 'var(--surface-alt)';
      box.style.border = '1px solid var(--line)';
      box.style.borderRadius = '12px';
      box.style.fontSize = '12.5px';
      box.style.color = 'var(--muted)';
      box.textContent = 'The map needs an internet connection. Your routes are listed below.';
    }
    return;
  }

  try{
    routeMapInstance = L.map('routeMap').setView([39.5, -98.35], 4);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap contributors'
    }).addTo(routeMapInstance);
  }catch(e){
    console.warn('Map could not start:', e);
    routeMapInstance = null;
  }
}

function renderRouteMapPins(){
  if(!routeMapInstance) return;
  routeMapMarkers.forEach(m => routeMapInstance.removeLayer(m));
  routeMapMarkers = [];

  if(!selectedRoute) return;
  const visible = getOrderedCustomersForDay(selectedMapDay, selectedRoute).filter(c => typeof c.lat === 'number' && typeof c.lng === 'number');

  visible.forEach((c, i)=>{
    const color = dayColorFor(c.day);
    const icon = L.divIcon({
      className: '',
      html: `<div style="width:26px;height:26px;border-radius:50%;background:${color};color:#fff;border:2px solid #fff;box-shadow:0 1px 3px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;font-family:'Inter',sans-serif;font-weight:700;font-size:12px;">${i + 1}</div>`,
      iconSize: [26, 26],
      iconAnchor: [13, 13]
    });
    const marker = L.marker([c.lat, c.lng], { icon }).addTo(routeMapInstance);

    const popupDiv = document.createElement('div');
    popupDiv.style.fontFamily = "'Inter',sans-serif";
    popupDiv.innerHTML = `<div style="font-weight:700;margin-bottom:2px;">${c.name}</div>
      <div style="font-size:12.5px;color:#5B7370;margin-bottom:6px;">${c.address || 'No address on file'}</div>
      <div style="font-size:12px;margin-bottom:8px;">${c.day || 'No day set'} · ${routeLabelFor(selectedRoute)} · Stop ${i + 1}</div>`;
    const editBtn = document.createElement('button');
    editBtn.className = 'btn btn-ghost';
    editBtn.style.width = 'auto';
    editBtn.style.padding = '6px 10px';
    editBtn.style.fontSize = '12px';
    editBtn.textContent = 'View this customer';
    editBtn.addEventListener('click', ()=>{
      switchView('customers');
      viewCustomer(c);
    });
    popupDiv.appendChild(editBtn);
    marker.bindPopup(popupDiv);
    routeMapMarkers.push(marker);
  });

  if(visible.length > 0){
    const bounds = L.latLngBounds(visible.map(c => [c.lat, c.lng]));
    routeMapInstance.fitBounds(bounds, { padding: [30, 30], maxZoom: 13 });
  }
}

function renderRoutesList(){
  const container = document.getElementById('routesList');
  const countEl = document.getElementById('routesCount');
  if(countEl) countEl.textContent = routes.length ? routes.length + (routes.length === 1 ? ' route' : ' routes') : '';
  if(routes.length === 0){
    container.innerHTML = emptyState('No routes yet — add your first one below.');
    return;
  }
  container.innerHTML = '';
  routes
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)))
    .forEach(r=>{
      const assignedCount = customers.filter(c => c.routeId === r.id && c.active !== false).length;
      const row = document.createElement('div');
      row.className = 'cust-row';
      row.innerHTML = `<div class="cust-left"><div class="cust-avatar">${initialOf(r.name)}</div><div class="cust-info"><div class="cust-name">${r.name}</div><div class="cust-meta">${assignedCount} ${assignedCount === 1 ? 'customer' : 'customers'} assigned</div></div></div>`;
      const rightWrap = document.createElement('div');
      rightWrap.style.display = 'flex';
      rightWrap.style.gap = '8px';
      rightWrap.style.flexShrink = '0';
      const manageBtn = document.createElement('button');
      manageBtn.className = 'btn btn-ghost';
      manageBtn.style.padding = '6px 10px';
      manageBtn.style.fontSize = '12px';
      manageBtn.style.color = 'var(--ink)';
      manageBtn.style.fontWeight = '700';
      manageBtn.textContent = 'Manage';
      manageBtn.addEventListener('click', ()=> openRouteDetail(r));
      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn btn-ghost';
      deleteBtn.style.padding = '6px 10px';
      deleteBtn.style.fontSize = '12px';
      deleteBtn.style.color = 'var(--rust)';
      deleteBtn.style.borderColor = '#EFC9BC';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', async ()=>{
        const confirmed = await confirmDialog('Delete "' + r.name + '"? Customers assigned to it will become unassigned; their day and technician stay unchanged.');
        if(!confirmed) return;
        routes = routes.filter(x => x.id !== r.id);
        saveRoutes();
        customers.forEach(c=>{ if(c.routeId === r.id) c.routeId = ''; });
        saveCustomers();
        renderRoutesList();
        renderRouteFilter();
        renderRouteOrderList();
        renderRouteMapPins();
      });
      rightWrap.appendChild(manageBtn);
      rightWrap.appendChild(deleteBtn);
      row.appendChild(rightWrap);
      container.appendChild(row);
    });
}

function updateRouteDetailCount(routeId){
  const count = customers.filter(c => c.routeId === routeId && c.active !== false).length;
  document.getElementById('routeDetailCount').textContent = count + (count === 1 ? ' customer' : ' customers');
}

function renderRouteAssignList(routeId){
  const container = document.getElementById('routeAssignList');
  const activeCustomers = customers.filter(c => c.active !== false);
  if(activeCustomers.length === 0){
    container.innerHTML = emptyState('No active customers yet — add one in the Customers tab.');
    return;
  }
  container.innerHTML = '';
  activeCustomers
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)))
    .forEach(c=>{
      const isAssigned = c.routeId === routeId;
      const row = document.createElement('div');
      row.className = 'cust-row';

      const label = document.createElement('label');
      label.className = 'cust-left';
      label.style.cursor = 'pointer';
      label.style.flex = '1';
      label.style.minWidth = '0';

      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.style.width = 'auto';
      checkbox.style.flexShrink = '0';
      checkbox.checked = isAssigned;

      const avatar = document.createElement('div');
      avatar.className = 'cust-avatar';
      avatar.textContent = initialOf(c.name);

      const info = document.createElement('div');
      info.className = 'cust-info';
      const otherRoute = !isAssigned && c.routeId ? routeLabelFor(c.routeId) : null;
      // Same treatment as assigning to a technician: ticking this moves the
      // customer off the route they are on now.
      info.innerHTML = `<div class="cust-name">${displayName(c.name)}</div>`
        + `<div class="cust-meta">${c.address || 'No address on file'}${c.day ? ' · ' + c.day : ''}</div>`
        + (otherRoute
            ? `<div style="margin-top:5px;text-align:center;font-size:13px;font-weight:700;`
              + `color:var(--rust);background:#FDF0EB;border:1px solid #EFC9BC;`
              + `border-radius:8px;padding:4px 10px;">Currently ${otherRoute}</div>`
            : '');

      label.appendChild(checkbox);
      label.appendChild(avatar);
      label.appendChild(info);

      checkbox.addEventListener('change', ()=>{
        c.routeId = checkbox.checked ? routeId : '';
        saveCustomers();
        updateRouteDetailCount(routeId);
        renderRouteAssignList(routeId);
        renderRoutesList();
      });

      row.appendChild(label);
      container.appendChild(row);
    });
}

function openRouteDetail(r){
  currentRouteDetailId = r.id;
  document.getElementById('routeDetailName').textContent = r.name;
  document.getElementById('routeDetailNameInput').value = r.name;
  updateRouteDetailCount(r.id);
  renderRouteAssignList(r.id);
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-route-detail').classList.add('active');
  document.querySelectorAll('.tab').forEach(tab=>{
    tab.classList.toggle('active', tab.dataset.view === 'map');
  });
  window.scrollTo({top: 0, behavior: 'smooth'});
}

function attachTouchReorder(handle, item, container, itemSelector, onReorder){
  const DRAG_THRESHOLD = 8;   // pixels of travel before it counts as a drag
  let dragging = false;
  let armed = false;          // touched the grip, but not yet moved enough
  let armX = 0, armY = 0;
  let placeholder = null;
  let startX = 0, startY = 0;
  let offsetX = 0, offsetY = 0;
  let lastX = 0, lastY = 0;
  let frame = null;
  let edgeTimer = null;

  function siblings(){
    return Array.from(container.querySelectorAll(itemSelector))
      .filter(el => el !== item && el !== placeholder);
  }

  let orderAtLift = [];
  // Whether the items sit side by side (chips in a grid) or one under another
  // (a list). Decided by how they're actually laid out: a wide list row is
  // still a list row. Judging it by the row's shape sent a drag toward the
  // bottom of a list by left/right, so the last place could never be reached.
  let sideBySide = false;

  function lift(clientX, clientY){
    // The list was redrawn since the grip was pressed: this row is gone, so
    // there's nothing to move (drag again on the new one)
    if(!item.isConnected || !item.parentNode || !container.isConnected){ armed = false; reorderInProgress = false; return; }
    const rect = item.getBoundingClientRect();
    const all = Array.from(container.querySelectorAll(itemSelector));
    orderAtLift = all.map(el => el.dataset.reorderKey).filter(k => k !== undefined);
    const boxes = all.map(el => el.getBoundingClientRect()).filter(b => b.width && b.height);
    sideBySide = boxes.some((a, i) => boxes.some((b, j) =>
      j !== i && Math.abs(a.top - b.top) < Math.min(a.height, b.height) / 2 && Math.abs(a.left - b.left) > 4));
    dragging = true;
    startX = clientX; startY = clientY;
    offsetX = clientX - rect.left;
    offsetY = clientY - rect.top;
    lastX = clientX; lastY = clientY;

    // A placeholder keeps the gap so nothing collapses underneath
    placeholder = document.createElement('div');
    placeholder.className = 'reorder-placeholder';
    placeholder.style.cssText = 'width:' + rect.width + 'px;height:' + rect.height + 'px;'
      + 'border-radius:10px;background:rgba(31,138,140,0.08);'
      + 'border:1.5px dashed rgba(31,138,140,0.45);box-sizing:border-box;'
      + 'flex:0 0 auto;';
    item.parentNode.insertBefore(placeholder, item);

    // Lift the row out of the flow so moving it costs nothing
    item.style.position = 'fixed';
    item.style.left = rect.left + 'px';
    item.style.top = rect.top + 'px';
    item.style.width = rect.width + 'px';
    item.style.margin = '0';
    item.style.zIndex = '400';
    item.style.pointerEvents = 'none';
    item.style.transition = 'box-shadow .15s ease, transform .15s ease';
    item.style.boxShadow = '0 10px 26px rgba(15,46,46,0.28)';
    item.style.transform = 'scale(1.02)';
    item.style.background = item.style.background || '#fff';

    // Neighbours glide rather than jump
    siblings().forEach(el => { el.style.transition = 'transform .18s ease'; });
  }

  function render(){
    frame = null;
    if(!dragging) return;
    item.style.transform = 'translate(' + (lastX - startX) + 'px,' + (lastY - startY) + 'px) scale(1.02)';

    // Move the placeholder once the finger clears a neighbour's midpoint
    for(const other of siblings()){
      const b = other.getBoundingClientRect();
      const horizontal = sideBySide;
      const overIt = lastX > b.left && lastX < b.right && lastY > b.top && lastY < b.bottom;
      if(!overIt) continue;
      const past = horizontal
        ? lastX > b.left + b.width / 2
        : lastY > b.top + b.height / 2;
      const ref = past ? other.nextSibling : other;
      if(ref !== placeholder) container.insertBefore(placeholder, ref);
      break;
    }
  }

  function schedule(){
    if(frame === null) frame = requestAnimationFrame(render);
  }

  function startEdgeScroll(){
    if(edgeTimer) return;
    edgeTimer = setInterval(()=>{
      if(!dragging) return;
      const zone = 90;
      const top = lastY;
      const bottom = window.innerHeight - lastY;
      let dy = 0;
      if(top < zone) dy = -Math.ceil((zone - top) / 5);
      else if(bottom < zone) dy = Math.ceil((zone - bottom) / 5);
      if(dy){ window.scrollBy(0, dy); schedule(); }
    }, 16);
  }

  function drop(){
    reorderInProgress = false;
    if(!dragging) return;
    dragging = false;
    if(frame !== null){ cancelAnimationFrame(frame); frame = null; }
    if(edgeTimer){ clearInterval(edgeTimer); edgeTimer = null; }
    // Redrawn mid-drag: put things straight and save nothing
    if(!item.isConnected || !container.isConnected || !placeholder || !placeholder.isConnected){
      if(placeholder && placeholder.parentNode) placeholder.parentNode.removeChild(placeholder);
      placeholder = null;
      ['position','left','top','width','margin','zIndex','pointerEvents',
       'transition','boxShadow','transform'].forEach(p => { item.style[p] = ''; });
      return;
    }

    // Put the row back where the placeholder ended up
    if(placeholder && placeholder.parentNode){
      placeholder.parentNode.insertBefore(item, placeholder);
      placeholder.parentNode.removeChild(placeholder);
    }
    placeholder = null;

    ['position','left','top','width','margin','zIndex','pointerEvents',
     'transition','boxShadow','transform'].forEach(p => { item.style[p] = ''; });
    siblings().forEach(el => { el.style.transition = ''; });

    // Each row counts once. If the list was redrawn while dragging (a sync
    // arriving, say), an old copy of a row can still be in it: the row being
    // dragged counts where it was dropped, and any leftover copy is taken out.
    // Read twice, a row was saved twice ("a whole extra row appears").
    const seen = new Set();
    const itemKey = item.dataset.reorderKey;
    const keys = [];
    Array.from(container.querySelectorAll(itemSelector)).forEach(el=>{
      const k = el.dataset.reorderKey;
      if(k === undefined) return;
      if(el !== item && k === itemKey && item.parentNode){ el.remove(); return; }
      if(seen.has(k)){ if(el !== item) el.remove(); return; }
      seen.add(k);
      keys.push(k);
    });
    // Only report a change if the order actually differs
    if(keys.length && onReorder && keys.join('\u0000') !== orderAtLift.join('\u0000')){
      onReorder(keys);
    }
  }

  handle.style.touchAction = 'none';
  handle.style.webkitUserSelect = 'none';
  handle.style.userSelect = 'none';
  handle.style.cursor = 'grab';

  handle.addEventListener('touchstart', (e)=>{
    if(e.touches.length !== 1) return;
    e.preventDefault();
    armed = true;
    reorderInProgress = true;
    armX = e.touches[0].clientX;
    armY = e.touches[0].clientY;
  }, {passive:false});

  handle.addEventListener('touchmove', (e)=>{
    const t = e.touches[0];
    if(armed && !dragging){
      // Wait for real movement before picking the row up
      if(Math.abs(t.clientX - armX) < DRAG_THRESHOLD
         && Math.abs(t.clientY - armY) < DRAG_THRESHOLD) return;
      e.preventDefault();
      lift(armX, armY);
      startEdgeScroll();
    }
    if(!dragging) return;
    e.preventDefault();
    lastX = t.clientX;
    lastY = t.clientY;
    schedule();
  }, {passive:false});

  ['touchend','touchcancel'].forEach(ev=>{
    handle.addEventListener(ev, (e)=>{
      armed = false;
      reorderInProgress = false;
      if(!dragging) return;   // a tap that never became a drag changes nothing
      e.preventDefault();
      drop();
    }, {passive:false});
  });

  handle.addEventListener('mousedown', (e)=>{
    e.preventDefault();
    armed = true; armX = e.clientX; armY = e.clientY;
    reorderInProgress = true;
    const onMove = (ev)=>{
      if(armed && !dragging){
        if(Math.abs(ev.clientX - armX) < DRAG_THRESHOLD
           && Math.abs(ev.clientY - armY) < DRAG_THRESHOLD) return;
        lift(armX, armY);
        startEdgeScroll();
      }
      if(!dragging) return;
      lastX = ev.clientX; lastY = ev.clientY;
      schedule();
    };
    const onUp = ()=>{
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      armed = false;
      if(dragging) drop();
      reorderInProgress = false;
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function addMissingChlorineButton(cfg){
  let changed = false;
  ['pool','spa','fountain'].forEach(t=>{
    ((cfg[t] || {}).chemicals || []).forEach(item=>{
      if(!item || item.key !== 'chlorine' || !Array.isArray(item.buttons)) return;
      const values = item.buttons.map(b => Number(btnValue(b)));
      const untouched = values.length === OLD_CHLORINE_SET.length
        && OLD_CHLORINE_SET.every((v, i) => values[i] === v);
      if(!untouched) return;
      // Keep any colour the 1 was given, so the new button matches its row
      const like = item.buttons[1];
      const two = (like && typeof like === 'object') ? {v: 2, c: like.c} : 2;
      item.buttons = item.buttons.slice(0, 2).concat([two], item.buttons.slice(2));
      changed = true;
    });
  });
  return changed;
}

function seedButtonSets(cfg){
  let changed = addMissingChlorineButton(cfg);
  ['pool','spa','fountain'].forEach(t=>{
    ['chemicals','dosages'].forEach(listKey=>{
      (cfg[t][listKey] || []).forEach(item=>{
        if(!Array.isArray(item.buttons)){
          item.buttons = (DEFAULT_BUTTON_SETS[item.key] || []).slice();
          changed = true;
        }
      });
    });
  });
  return changed;
}

function loadChemSeasons(){
  const saved = lsGet('chemSeasons');
  return Array.isArray(saved) ? saved.filter(x => x && x.id && x.start && x.end) : [];
}

function saveChemSeasons(){ lsSet('chemSeasons', chemSeasons); }

// "MM-DD" from a "YYYY-MM-DD" date
function seasonMonthDay(iso){ return String(iso || '').slice(5, 10); }

// Whether a day of the year ("MM-DD") falls in a season. A season can run over
// New Year (Nov to Feb).
function seasonCovers(season, md){
  const a = season.start, b = season.end;
  return a <= b ? (md >= a && md <= b) : (md >= a || md <= b);
}

// The season in use on a day (local date "YYYY-MM-DD"), or null for year-round
function seasonForDate(dateStr){
  const md = seasonMonthDay(dateStr);
  return chemSeasons.find(s => seasonCovers(s, md)) || null;
}

function seasonDayText(md){
  const m = parseInt(md.slice(0, 2), 10), d = parseInt(md.slice(3, 5), 10);
  return (SEASON_MONTHS[m - 1] || '') + ' ' + d;
}

function seasonDatesText(season){
  return seasonDayText(season.start) + ' \u2013 ' + seasonDayText(season.end);
}

function activeSeason(){
  if(!selectedSeasonId) return null;
  return chemSeasons.find(s => s.id === selectedSeasonId) || null;
}

// A season's own copy of the whole setup for each body of water: its own
// chemicals and dosages (a chemical taken off in Summer stays in Winter and
// year-round), their labels and units, dosage rules and quick buttons
function seasonSnapshot(cfg){
  const out = {};
  SEASON_BODIES.forEach(t=>{
    if(cfg[t]) out[t] = JSON.parse(JSON.stringify(cfg[t]));
  });
  return out;
}

// Seasons saved before Sept 29 held only rules and buttons, keyed by
// chemical; they're read as year-round with those laid over
function seasonHasFullLists(season){
  const lists = season && season.lists;
  return !!lists && SEASON_BODIES.some(t => lists[t] && Array.isArray(lists[t].chemicals));
}

function applySeasonTo(cfg, season){
  const lists = (season && season.lists) || {};
  // A season with its own lists: those, whole
  if(seasonHasFullLists(season)){
    SEASON_BODIES.forEach(t=>{
      if(lists[t] && Array.isArray(lists[t].chemicals)) cfg[t] = JSON.parse(JSON.stringify(lists[t]));
    });
    return cfg;
  }
  SEASON_BODIES.forEach(t=>{
    ['chemicals', 'dosages'].forEach(list=>{
      const own = (lists[t] && lists[t][list]) || {};
      ((cfg[t] && cfg[t][list]) || []).forEach(item=>{
        if(!item || !item.key || !own[item.key]) return;
        const held = own[item.key];
        SEASON_FIELDS.forEach(f=>{
          if(held[f] !== undefined) item[f] = JSON.parse(JSON.stringify(held[f]));
          else delete item[f];
        });
      });
    });
  });
  return cfg;
}

// The dosage setup as the page shows it: year-round, or the chosen season's
function loadChemConfig(){
  const cfg = loadBaseChemConfig();
  const season = activeSeason();
  if(season) applySeasonTo(cfg, season);
  return cfg;
}

// Writes the page's lists: to the chosen season only, whole, or to
// year-round. Changing a season never touches year-round or another season;
// changing year-round is carried into every season as well (Sept 29).
function storeChemConfig(){
  const season = activeSeason();
  if(!season){
    // Year-round as it was: what's saved, or the starting setup if it's never
    // been saved (without this, a first change never reached the seasons)
    const before = lsGet('chemConfig') || loadBaseChemConfig();
    lsSet('chemConfig', chemConfig);
    if(before && chemSeasons.length) carryYearRoundIntoSeasons(before, chemConfig);
    return;
  }
  season.lists = seasonSnapshot(chemConfig);
  saveChemSeasons();
}

// What changed on year-round, done to every season too: a chemical or dosage
// added, taken off or moved, and anything changed on one (its name, unit,
// required tick, dosage rules, quick buttons...). Only what changed is carried,
// so what a season set differently on everything else stays as it is.
function carryYearRoundIntoSeasons(before, after){
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const clone = v => JSON.parse(JSON.stringify(v));
  let touched = false;
  chemSeasons.forEach(season=>{
    // A season from before it had its own lists becomes its own copy first
    if(!seasonHasFullLists(season)){
      season.lists = seasonSnapshot(applySeasonTo(clone(before), season));
    }
    SEASON_BODIES.forEach(t=>{
      const was = before[t] || {}, now = after[t] || {};
      const own = season.lists[t] = season.lists[t] || clone(now);
      // Anything on the body of water itself (not the two lists)
      Object.keys(Object.assign({}, was, now)).forEach(prop=>{
        if(prop === 'chemicals' || prop === 'dosages') return;
        if(same(was[prop], now[prop])) return;
        if(now[prop] === undefined) delete own[prop]; else own[prop] = clone(now[prop]);
        touched = true;
      });
      ['chemicals', 'dosages'].forEach(k=>{
        const oldList = (was[k] || []).filter(x => x && x.key);
        const newList = (now[k] || []).filter(x => x && x.key);
        let mine = (own[k] || []).slice();
        const oldBy = new Map(oldList.map(x => [x.key, x]));
        const newKeys = new Set(newList.map(x => x.key));
        // Taken off year-round: off the season too
        const gone = oldList.filter(x => !newKeys.has(x.key)).map(x => x.key);
        if(gone.length){ mine = mine.filter(x => !(x && gone.includes(x.key))); touched = true; }
        newList.forEach((item, i)=>{
          const prev = oldBy.get(item.key);
          const at = mine.findIndex(x => x && x.key === item.key);
          if(!prev){
            // New on year-round: added to the season after the one above it
            if(at !== -1) return;
            const above = i > 0 ? newList[i - 1].key : null;
            const pos = above === null ? -1 : mine.findIndex(x => x && x.key === above);
            mine.splice(pos + 1, 0, clone(item));
            touched = true;
            return;
          }
          if(at === -1) return;         // the season took it off itself: left off
          // Each thing that changed on it, and only that
          Object.keys(Object.assign({}, prev, item)).forEach(prop=>{
            if(same(prev[prop], item[prop])) return;
            if(item[prop] === undefined) delete mine[at][prop]; else mine[at][prop] = clone(item[prop]);
            touched = true;
          });
        });
        // Moved on year-round: the ones both share take year-round's order,
        // in the places they already hold; the season's own stay put
        const oldOrder = oldList.map(x => x.key).filter(key => newKeys.has(key));
        const newOrder = newList.map(x => x.key).filter(key => oldBy.has(key));
        if(!same(oldOrder, newOrder)){
          const shared = new Set(newOrder);
          const slots = [];
          mine.forEach((x, i) => { if(x && shared.has(x.key)) slots.push(i); });
          const byKey = new Map(mine.filter(x => x && shared.has(x.key)).map(x => [x.key, x]));
          const ordered = newOrder.filter(key => byKey.has(key)).map(key => byKey.get(key));
          slots.forEach((slot, n) => { mine[slot] = ordered[n]; });
          touched = true;
        }
        own[k] = mine;
      });
    });
  });
  if(touched) saveChemSeasons();
}

function loadBaseChemConfig(){
  const stored = lsGet('chemConfig');
  const cfg = !stored
    ? JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG))
    : {
        pool: stored.pool || JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG.pool)),
        spa: stored.spa || JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG.spa)),
        fountain: stored.fountain || JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG.fountain))
      };
  // Filled in on the page only (see above); with nothing stored yet, the
  // defaults are used until the company's lists arrive, and never saved over them
  seedButtonSets(cfg);
  // A row copied by an earlier drag shows once (on the page only; the next real
  // change saves the lists without it)
  ['pool','spa','fountain'].forEach(t => ['chemicals','dosages'].forEach(k=>{
    const seen = new Set();
    if(Array.isArray(cfg[t][k])) cfg[t][k] = cfg[t][k].filter(i => !i || !i.key || (seen.has(i.key) ? false : (seen.add(i.key), true)));
  }));
  return cfg;
}

function saveActiveConfig(){
  if(selectedChemConfigType === 'custom'){
    // First real edit is what creates the customer's setup
    if(customCustomerId && customBodyKey && customWorking
       && customWorkingFor === customCustomerId + '|' + customBodyKey
       && !(customConfig[customCustomerId] && customConfig[customCustomerId][customBodyKey])){
      customConfig[customCustomerId] = customConfig[customCustomerId] || {};
      customConfig[customCustomerId][customBodyKey] = customWorking;
    }
    saveCustomConfig();
  } else {
    saveChemConfig();
  }
}

// A genuinely independent copy of a chemical or dosage. A spread only copies
// the top level, so doseRules and customPhotos stayed SHARED between bodies of
// water — editing a rule on the spa silently changed the pool's too.
function cloneListItem(item){
  return JSON.parse(JSON.stringify(item));
}

function cloneList(list){
  return (list || []).map(cloneListItem);
}

function saveChemConfig(){
  // Each list tracks the pool only if its own checkbox is on
  if(selectedChemConfigType === 'pool'){
    // The pool's list is copied across, but anything only the spa or extra body
    // has (a Sodium Bicarbonate added to the spa) is kept, not wiped
    // ...each back in its place: right after the row it sat under on its own
    // tab (at the top if it was first), not moved to the end
    const poolPlus = (poolList, ownList)=>{
      const out = cloneList(poolList);
      const inPool = k => poolList.some(pz => pz && pz.key === k);
      let after = null;                       // the row above, as it was on this tab
      (ownList || []).forEach(x=>{
        if(!x) return;
        if(!inPool(x.key)){
          const at = after === null ? -1 : out.findIndex(o => o && o.key === after);
          out.splice(at + 1, 0, x);
        }
        after = x.key;
      });
      return out;
    };
    ['spa','fountain'].forEach(t=>{
      if(appSettings.applyPoolChemicalsToAll){
        chemConfig[t].chemicals = poolPlus(chemConfig.pool.chemicals, chemConfig[t].chemicals);
      }
      if(appSettings.applyPoolDosagesToAll){
        chemConfig[t].dosages = poolPlus(chemConfig.pool.dosages, chemConfig[t].dosages);
      }
    });
  }
  storeChemConfig();
}

function applyPoolGallonsFieldVisibility(){
  document.getElementById('poolGallonsField').style.display = appSettings.showPoolSizeInProfile ? 'block' : 'none';
}

function saveProductsServices(){
  lsSet('productsServices', productsServices);
}

// One item's change, made to what's saved now (Oct 10). The page's copy can be
// out of date — another tab of the website, or a sync that arrived while a box
// was being typed in — and saving that whole copy put back old prices and
// extra charges. So only the fields changed are written, onto the saved list.
function psSet(item, changes){
  Object.assign(item, changes);
  const saved = lsGet('productsServices');
  const list = Array.isArray(saved) ? saved : productsServices.slice();
  const at = list.findIndex(x => x && x.key === item.key);
  if(at === -1) list.push(JSON.parse(JSON.stringify(item)));
  else Object.keys(changes).forEach(k => { if(changes[k] === undefined) delete list[at][k]; else list[at][k] = changes[k]; });
  lsSet('productsServices', list);
  productsServices = list;
}

// Items removed or added the same way: on the saved list, not the page's copy
function psRemove(key){
  const saved = lsGet('productsServices');
  const list = (Array.isArray(saved) ? saved : productsServices).filter(x => x && x.key !== key);
  lsSet('productsServices', list);
  productsServices = list;
}

function psAdd(item){
  const saved = lsGet('productsServices');
  const list = Array.isArray(saved) ? saved : productsServices.slice();
  if(!list.some(x => x && x.key === item.key)) list.push(item);
  lsSet('productsServices', list);
  productsServices = list;
}

// ---------- Inventory (Dec 8) ----------
// What is on hand of the products and chemicals on the Products and Services
// list. Saved company-wide under 'inventory' (like the list it draws from) so
// every office computer shows the same counts. A line holds which product it
// is (productKey), a brand typed for it, the count, and the level to reorder at.
// The name, unit and type come from the product itself, so renaming a product
// there renames it here; a copy of them is kept only in case it is removed.
// Changes are written onto the saved list, one field at a time, as psSet does.
function invSet(row, changes){
  Object.assign(row, changes);
  const saved = lsGet('inventory');
  const list = Array.isArray(saved) ? saved : inventory.slice();
  const at = list.findIndex(x => x && x.key === row.key);
  if(at === -1) list.push(JSON.parse(JSON.stringify(row)));
  else Object.keys(changes).forEach(k => { list[at][k] = changes[k]; });
  lsSet('inventory', list);
  inventory = list;
}

function invRemove(key){
  const saved = lsGet('inventory');
  const list = (Array.isArray(saved) ? saved : inventory).filter(x => x && x.key !== key);
  lsSet('inventory', list);
  inventory = list;
}

function invAddProducts(products){
  const saved = lsGet('inventory');
  const list = Array.isArray(saved) ? saved : inventory.slice();
  products.forEach(p=>{
    if(!p || !p.key || list.some(x => x && x.productKey === p.key)) return;
    list.push({
      key: 'inv_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
      productKey: p.key, name: p.name || '', unit: p.unit || '', category: p.category || '',
      brand: '', on: '', reorder: ''
    });
  });
  lsSet('inventory', list);
  inventory = list;
}

function invInfo(row){
  const p = productsServices.find(x => x && x.key === row.productKey) || null;
  const cat = p ? (p.category || '') : (row.category || '');
  return {
    name: String((p ? p.name : row.name) || ''),
    unit: String((p ? p.unit : row.unit) || ''),
    type: cat === 'chemicals' ? 'chemicals' : 'products',
    gone: !p
  };
}

function invNum(v){
  if(v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return isFinite(n) ? n : null;
}

// out: nothing left; low: at or under the reorder level; none: not counted yet
function invStatus(row){
  const on = invNum(row.on), re = invNum(row.reorder);
  if(on === null) return 'none';
  if(on <= 0) return 'out';
  if(re !== null && on <= re) return 'low';
  return 'ok';
}

function invStatusDraw(tag, status){
  tag.className = 'status-tag ' + (status === 'ok' ? 'ideal' : status === 'low' ? 'low' : status === 'out' ? 'high' : '');
  tag.style.color = status === 'none' ? 'var(--muted)' : '';
  tag.textContent = ({ok: 'In stock', low: 'Low', out: 'Out of stock', none: 'Not counted'})[status];
}

function invBrands(){
  const seen = {}, out = [];
  inventory.forEach(r=>{
    const b = String((r && r.brand) || '').trim();
    if(b && !seen[b.toLowerCase()]){ seen[b.toLowerCase()] = true; out.push(b); }
  });
  return out.sort((a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'}));
}

function invDrawBrandFilter(){
  const sel = document.getElementById('invBrandFilter');
  if(!sel) return;
  const names = invBrands();
  if(invBrandValue && !names.some(n => n.toLowerCase() === invBrandValue.toLowerCase())) invBrandValue = '';
  sel.innerHTML = '';
  const all = document.createElement('option');
  all.value = ''; all.textContent = 'All brands';
  sel.appendChild(all);
  names.forEach(n=>{ const o = document.createElement('option'); o.value = n; o.textContent = n; sel.appendChild(o); });
  sel.value = invBrandValue;
}

function renderInventoryList(){
  const container = document.getElementById('inventoryList');
  if(!container) return;
  container.innerHTML = '';
  invDrawBrandFilter();
  if(inventory.length === 0){
    container.innerHTML = emptyState('Nothing in inventory yet — press Add to inventory to choose from your products and chemicals.');
    return;
  }

  const term = invSearchTerm.trim().toLowerCase();
  const visible = inventory
    .filter(r => r && r.key)
    .map(r => ({row: r, info: invInfo(r)}))
    .filter(x => invType === 'all' || x.info.type === invType)
    .filter(x => !invBrandValue || String(x.row.brand || '').trim().toLowerCase() === invBrandValue.toLowerCase())
    .filter(x => invStockValue === 'all' || invStatus(x.row) === invStockValue)
    .filter(x => !term || (x.info.name + ' ' + (x.row.brand || '')).toLowerCase().includes(term))
    .sort((a, b) => a.info.name.localeCompare(b.info.name, undefined, {sensitivity: 'base', numeric: true}));

  if(visible.length === 0){
    container.innerHTML = emptyState(term ? 'Nothing matches "' + esc(invSearchTerm.trim()) + '".' : 'Nothing matches those filters.');
    return;
  }

  // 15 per page, as on Products and Services
  const PER_PAGE = 15;
  invTotalPagesNow = Math.max(1, Math.ceil(visible.length / PER_PAGE));
  if(invPage > invTotalPagesNow) invPage = invTotalPagesNow;
  if(invPage < 1) invPage = 1;
  const start = (invPage - 1) * PER_PAGE;

  visible.slice(start, start + PER_PAGE).forEach(({row, info})=>{
    const line = document.createElement('div');
    line.className = 'fountain-row';
    line.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:nowrap;';

    // The name comes from Products and Services, so it is not typed here
    const name = document.createElement('div');
    name.className = 'pd-scroll-name';
    name.textContent = info.name;
    name.title = info.gone ? 'This was removed from Products and Services' : info.name;
    name.style.cssText = 'flex:2 1 0;min-width:0;box-sizing:border-box;padding:10px 12px;border:1px solid var(--line);border-radius:9px;'
      + 'background:var(--surface-alt);color:var(--ink);font-size:15px;line-height:1.3;overflow:hidden;white-space:nowrap;';

    // Brand is chosen from a small window (Dec 8): the brands already entered, or a new one
    const brand = document.createElement('button');
    brand.type = 'button';
    brand.className = 'pill';
    brand.style.cssText = 'flex:0 0 120px;width:120px;box-sizing:border-box;margin-right:0;padding:9px 12px;font-size:12.5px;border:none;cursor:pointer;text-align:center;overflow:hidden;white-space:nowrap;font-family:inherit;';
    const drawBrand = ()=>{
      brand.innerHTML = '';
      const t = document.createElement('span');
      t.className = 'pd-scroll-name';
      t.style.cssText = 'display:block;overflow:hidden;white-space:nowrap;' + (row.brand ? '' : 'color:var(--muted);font-weight:500;');
      t.textContent = row.brand || 'Choose brand';
      brand.title = row.brand ? 'Brand: ' + row.brand + ' \u2014 press to change' : 'Press to choose a brand';
      brand.appendChild(t);
      webMarqueeIfCut(t);
    };
    drawBrand();
    brand.addEventListener('click', ()=> openInventoryBrandWindow(row, ()=>{ drawBrand(); invDrawBrandFilter(); }));

    const status = document.createElement('span');
    status.style.cssText = 'flex:1 1 0;min-width:0;margin-left:0;';
    const redrawStatus = ()=> invStatusDraw(status, invStatus(row));

    const countBox = (field, placeholder, width)=>{
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = '0';
      inp.step = 'any';
      inp.value = row[field] === undefined || row[field] === null ? '' : row[field];
      inp.placeholder = placeholder;
      inp.style.cssText = 'flex:0 0 ' + width + 'px;width:' + width + 'px;min-width:0;';
      inp.addEventListener('input', ()=>{
        const n = invNum(inp.value);
        invSet(row, {[field]: n === null ? '' : n});
        redrawStatus();
      });
      return inp;
    };
    const onHand = countBox('on', '0', 90);
    const reorder = countBox('reorder', 'None', 108);

    const unit = document.createElement('span');
    unit.textContent = info.unit;
    unit.style.cssText = 'flex:0 0 46px;font-size:12.5px;color:var(--muted);overflow:hidden;white-space:nowrap;';

    const type = document.createElement('span');
    type.className = 'pill';
    type.textContent = info.type === 'chemicals' ? 'Chemical' : 'Product';
    type.style.cssText = 'flex:0 0 84px;box-sizing:border-box;text-align:center;margin-right:0;padding:4px 7px;font-size:11.5px;';

    const bin = binButton('Take off inventory');
    bin.dataset.xDrawn = 'bin';
    bin.addEventListener('click', async ()=>{
      const confirmed = await confirmDialog('Remove "' + esc(info.name || 'this item') + '" from inventory? It stays on Products and Services.');
      if(!confirmed) return;
      invRemove(row.key);
      renderInventoryList();
    });

    redrawStatus();
    [name, brand, onHand, unit, reorder, type, status, bin].forEach(el => line.appendChild(el));
    container.appendChild(line);
  });
  setTimeout(()=> container.querySelectorAll('.pd-scroll-name').forEach(webMarqueeIfCut), 0);

  if(invTotalPagesNow > 1){
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);';
    const turn = (label, disabled, go)=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
      b.disabled = disabled;
      if(disabled) b.style.opacity = '0.35';
      b.addEventListener('click', go);
      return b;
    };
    pager.appendChild(turn('‹', invPage === 1, ()=>{ if(invPage > 1){ invPage--; renderInventoryList(); } }));
    for(let p = 1; p <= invTotalPagesNow; p++){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      const cur = p === invPage;
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;'
        + "font-family:'JetBrains Mono',monospace;"
        + (cur ? 'background:var(--teal-deep);color:#fff;border:1px solid var(--teal-deep);'
               : 'background:#fff;color:var(--ink);border:1px solid var(--line);');
      b.addEventListener('click', ()=>{ invPage = p; renderInventoryList(); });
      pager.appendChild(b);
    }
    pager.appendChild(turn('›', invPage === invTotalPagesNow, ()=>{ if(invPage < invTotalPagesNow){ invPage++; renderInventoryList(); } }));
    const info = document.createElement('div');
    info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info.textContent = 'Showing ' + (start + 1) + '–' + Math.min(start + PER_PAGE, visible.length) + ' of ' + visible.length;
    pager.appendChild(info);
    container.appendChild(pager);
  }
}

// ---------- Shopping list (Dec 23) ----------
// Anything to buy, typed freely. An item picked from (or typed to match) a
// product or chemical on Products and Services is linked to it (productKey), so
// it can say what is in inventory. Other items can be saved as a product or a
// chemical. Purchased slashes the item out; it is taken off the list the next
// day, or at once with Clear purchased. Saved company-wide under 'shoppingList'.
function shopSave(list){
  lsSet('shoppingList', list);
  shoppingList = list;
}

function shopLoad(){
  const saved = lsGet('shoppingList');
  return Array.isArray(saved) ? saved : shoppingList.slice();
}

function shopDayOf(ms){
  const d = new Date(ms);
  return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}

// Purchased on an earlier day: taken off
function shopSweep(){
  const today = shopDayOf(Date.now());
  const list = shopLoad();
  const keep = list.filter(x => x && !(x.done && x.doneAt && shopDayOf(x.doneAt) !== today));
  if(keep.length !== list.length) shopSave(keep);
}

// Products and chemicals (not repairs or services) that can be linked
function shopCatalog(){
  return productsServices.filter(p => p && p.name && (p.category === 'products' || p.category === 'chemicals'));
}

function shopFind(name){
  const n = String(name || '').trim().toLowerCase();
  if(!n) return null;
  return shopCatalog().find(p => String(p.name).trim().toLowerCase() === n) || null;
}

// "On hand" for a product, from the Inventory tab, or null when it is not counted there
function shopOnHand(productKey){
  const row = inventory.find(x => x && x.productKey === productKey);
  if(!row) return null;
  const on = invNum(row.on);
  const p = productsServices.find(x => x && x.key === productKey);
  return {on: on, unit: String((p ? p.unit : row.unit) || '')};
}

function shopStockText(productKey){
  const s = productKey ? shopOnHand(productKey) : null;
  if(!s) return '';
  if(s.on === null) return 'In inventory: not counted yet';
  return 'In inventory: ' + s.on + (s.unit ? ' ' + s.unit : '');
}

function shopSet(key, changes){
  const list = shopLoad();
  const at = list.findIndex(x => x && x.key === key);
  if(at === -1) return;
  Object.keys(changes).forEach(k => { if(changes[k] === undefined) delete list[at][k]; else list[at][k] = changes[k]; });
  shopSave(list);
}

// A quantity ticker: minus, the number, plus. A box typed in is read as a whole number, 1 or more.
function shopStepper(value, onChange, id){
  const wrap = document.createElement('span');
  wrap.className = 'shop-stepper';
  wrap.style.cssText = 'display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--card);flex:0 0 auto;height:38px;';
  const btn = (txt, label)=>{
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = txt; b.setAttribute('aria-label', label);
    b.style.cssText = 'width:32px;height:100%;padding:0;border:0;background:none;font:inherit;font-size:18px;line-height:1;color:var(--teal-deep);cursor:pointer;';
    return b;
  };
  const minus = btn('\u2212', 'One fewer'), plus = btn('+', 'One more');
  const num = document.createElement('input');
  num.type = 'text'; num.inputMode = 'numeric'; num.autocomplete = 'off';
  if(id) num.id = id;
  num.value = String(Math.max(1, parseInt(value, 10) || 1));
  num.style.cssText = 'width:42px;min-width:0;height:100%;border:0;border-left:1px solid var(--line);border-right:1px solid var(--line);border-radius:0;text-align:center;padding:0;margin:0;background:none;';
  const read = ()=> Math.max(1, parseInt(num.value, 10) || 1);
  const set = n =>{ num.value = String(Math.max(1, n)); if(onChange) onChange(read()); };
  minus.addEventListener('click', ()=> set(read() - 1));
  plus.addEventListener('click', ()=> set(read() + 1));
  num.addEventListener('input', ()=>{ if(onChange) onChange(read()); });
  num.addEventListener('blur', ()=>{ num.value = String(read()); });
  wrap.appendChild(minus); wrap.appendChild(num); wrap.appendChild(plus);
  return wrap;
}

// Stores typed in are kept (company-wide) to pick from next time
function shopStoresLoad(){
  const saved = lsGet('shoppingStores');
  return (Array.isArray(saved) ? saved : shoppingStores).filter(x => typeof x === 'string' && x.trim());
}

function shopStoresSave(list){
  lsSet('shoppingStores', list);
  shoppingStores = list;
}

// The store window: pick a saved store or type one. "Save this store" keeps it for next time.
function openShoppingStoreWindow(current, apply){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;max-height:86vh;overflow-y:auto;">'
    + '<h3 style="font-size:15px;margin:0 0 10px;">Store</h3>'
    + '<div id="shopStSaved" style="display:flex;flex-wrap:wrap;gap:8px;margin:0 0 12px;"></div>'
    + '<div class="field"><label>Type a store</label><input id="shopStName" autocomplete="off" autocapitalize="words" spellcheck="false"></div>'
    + '<label class="inline-check" style="margin:0 0 4px;"><input type="checkbox" id="shopStKeep" checked> Save this store for next time</label>'
    + '<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line);">'
    + '<button type="button" class="btn btn-ghost" id="shopStNone">No store</button>'
    + '<button type="button" class="btn btn-primary" id="shopStDone">Done</button></div></div>';
  document.body.appendChild(overlay);
  const $ = id => overlay.querySelector('#' + id);
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.addEventListener('click', e=>{ if(e.target === overlay) shut(); });
  const draw = ()=>{
    const box = $('shopStSaved'); box.innerHTML = '';
    const stores = shopStoresLoad().slice().sort((a, b) => a.localeCompare(b, undefined, {sensitivity: 'base'}));
    if(!stores.length){ box.style.display = 'none'; return; }
    box.style.display = 'flex';
    stores.forEach(s=>{
      const chip = document.createElement('span');
      chip.className = 'shop-store-chip';
      chip.style.cssText = 'display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:999px;overflow:hidden;background:' + (s === current ? 'var(--teal-pale)' : 'var(--card)') + ';';
      const pick = document.createElement('button');
      pick.type = 'button'; pick.textContent = s; pick.dataset.store = s;
      pick.style.cssText = 'border:0;background:none;font:inherit;font-size:13px;padding:6px 6px 6px 12px;color:var(--ink);cursor:pointer;';
      pick.addEventListener('click', ()=>{ shut(); apply(s); });
      const del = document.createElement('button');
      del.type = 'button'; del.textContent = '\u00d7'; del.setAttribute('aria-label', 'Forget ' + s); del.title = 'Forget this store';
      del.style.cssText = 'border:0;background:none;font:inherit;font-size:16px;line-height:1;padding:6px 10px 6px 4px;color:var(--muted);cursor:pointer;';
      del.addEventListener('click', ()=>{ shopStoresSave(shopStoresLoad().filter(x => x !== s)); draw(); });
      chip.appendChild(pick); chip.appendChild(del); box.appendChild(chip);
    });
  };
  draw();
  $('shopStName').value = current && shopStoresLoad().indexOf(current) === -1 ? current : '';
  const done = ()=>{
    const name = $('shopStName').value.trim();
    if(!name){ showToast('Type a store, or pick one above'); $('shopStName').focus(); return; }
    if($('shopStKeep').checked && !shopStoresLoad().some(x => x.toLowerCase() === name.toLowerCase())) shopStoresSave(shopStoresLoad().concat([name]));
    shut(); apply(name);
  };
  $('shopStDone').addEventListener('click', done);
  $('shopStName').addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); done(); } });
  $('shopStNone').addEventListener('click', ()=>{ shut(); apply(''); });
  try{ $('shopStName').focus(); }catch(e){}
}

function shopDrawStoreButton(){
  const b = document.getElementById('btnShopStore');
  if(b) b.textContent = shopStoreNew || 'Store';
}

function shopAdd(){
  const input = document.getElementById('shopItem');
  const name = input.value.trim();
  if(!name){ showToast('Type the item first'); input.focus(); return; }
  const hit = shopPicked || shopFind(name);
  const item = {
    key: 'shop_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7),
    name: hit ? hit.name : name,
    qty: Math.max(1, parseInt(document.getElementById('shopQty').value, 10) || 1),
    store: shopStoreNew,
    note: document.getElementById('shopNote').value.trim(),
    done: false
  };
  if(hit){ item.productKey = hit.key; item.type = hit.category === 'chemicals' ? 'chemicals' : 'products'; }
  const list = shopLoad(); list.push(item); shopSave(list);
  shopPicked = null;
  ['shopItem', 'shopNote'].forEach(id => { document.getElementById(id).value = ''; });
  document.getElementById('shopQty').value = '1';
  shopStoreNew = ''; shopDrawStoreButton();
  shopHideSuggest(); shopDrawStock();
  renderShoppingList();
  input.focus();
}

function shopHideSuggest(){
  const box = document.getElementById('shopSuggest');
  if(box){ box.style.display = 'none'; box.innerHTML = ''; }
}

// What is in inventory, shown under the item line for the item typed or picked
function shopDrawStock(){
  const el = document.getElementById('shopStock');
  if(!el) return;
  const hit = shopPicked || shopFind(document.getElementById('shopItem').value);
  el.textContent = hit ? shopStockText(hit.key) : '';
}

function shopDrawSuggest(){
  const box = document.getElementById('shopSuggest');
  const term = document.getElementById('shopItem').value.trim().toLowerCase();
  if(!term){ shopHideSuggest(); return; }
  const found = shopCatalog().filter(p => String(p.name).toLowerCase().includes(term))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, {sensitivity: 'base', numeric: true})).slice(0, 8);
  if(!found.length){ shopHideSuggest(); return; }
  box.innerHTML = '';
  found.forEach(p=>{
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.key = p.key;
    b.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;width:100%;text-align:left;background:none;border:0;border-bottom:1px solid var(--line);padding:9px 12px;font:inherit;font-size:14px;color:var(--ink);cursor:pointer;';
    const nm = document.createElement('span'); nm.textContent = p.name; nm.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    const tag = document.createElement('span'); tag.className = 'pill';
    tag.textContent = p.category === 'chemicals' ? 'Chemical' : 'Product';
    tag.style.cssText = 'flex:0 0 auto;margin-right:0;padding:3px 8px;font-size:11.5px;';
    b.appendChild(nm); b.appendChild(tag);
    // mousedown so the choice lands before the box loses focus
    b.addEventListener('mousedown', e=>{
      e.preventDefault();
      shopPicked = p;
      document.getElementById('shopItem').value = p.name;
      shopHideSuggest(); shopDrawStock();
      document.getElementById('shopQty').focus();
    });
    box.appendChild(b);
  });
  box.style.display = 'block';
}

// Saved as a product or chemical: one click, onto Products and Services; the price is set there
function shopSaveAs(entry, category){
  const exist = shopFind(entry.name);
  let p = exist;
  if(!p){
    p = {key: 'ps_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), name: entry.name, price: '', unit: '', extraCharge: false, category: category};
    psAdd(p);
    try{ renderProductsServicesList(); }catch(e){ weirProblem('shopSaveAs', e); }
  }
  shopSet(entry.key, {productKey: p.key, type: p.category === 'chemicals' ? 'chemicals' : 'products'});
  renderShoppingList();
  showToast(exist ? entry.name + ' is already on Products and Services' : entry.name + ' saved as a ' + (category === 'chemicals' ? 'chemical' : 'product'));
}

function renderShoppingList(){
  const box = document.getElementById('shopList');
  if(!box) return;
  const list = shopLoad().filter(x => x && x.name);
  box.innerHTML = '';
  const clearRow = document.getElementById('shopClearRow'), clearBtn = document.getElementById('btnShopClear');
  const doneCount = list.filter(x => x.done).length;
  if(clearRow){ clearBtn.style.visibility = doneCount ? 'visible' : 'hidden'; if(doneCount) clearBtn.textContent = 'Clear purchased (' + doneCount + ')'; }
  if(!list.length){ box.innerHTML = emptyState('Nothing on the list yet. Type an item above and press Add to list.'); return; }
  // To buy first, purchased after
  const ordered = list.filter(x => !x.done).concat(list.filter(x => x.done));
  ordered.forEach(entry=>{
    const p = entry.productKey ? productsServices.find(x => x && x.key === entry.productKey) : null;
    const line = document.createElement('div');
    line.className = 'fountain-row';
    line.dataset.key = entry.key;
    line.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
    const text = document.createElement('div');
    text.style.cssText = 'flex:1 1 200px;min-width:0;';
    // The name with its Product / Chemical bubble beside it
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
    const top = document.createElement('span');
    top.className = 'shop-name';
    top.textContent = (p ? p.name : entry.name);
    top.style.cssText = 'font-size:14px;font-weight:600;word-break:break-word;' + (entry.done ? 'text-decoration:line-through;color:var(--muted);' : '');
    head.appendChild(top);
    if(p){
      const tag = document.createElement('span'); tag.className = 'pill';
      tag.textContent = p.category === 'chemicals' ? 'Chemical' : 'Product';
      tag.style.cssText = 'margin-right:0;padding:3px 8px;font-size:11.5px;';
      head.appendChild(tag);
    }
    text.appendChild(head);
    const bits = [];
    // A quantity typed as text before the ticker existed is kept as a note
    if(entry.qty && typeof entry.qty === 'string' && isNaN(Number(entry.qty))) bits.push(entry.qty);
    if(entry.note) bits.push(entry.note);
    const stock = entry.done ? '' : (p ? shopStockText(p.key) : '');
    if(bits.length || stock){
      const sub = document.createElement('div');
      sub.className = 'shop-sub';
      sub.style.cssText = 'font-size:12px;color:var(--muted);margin-top:2px;' + (entry.done ? 'text-decoration:line-through;' : '');
      sub.textContent = bits.concat(stock ? [stock] : []).join(' · ');
      text.appendChild(sub);
    }
    line.appendChild(text);
    const mk = (label, cls, fn)=>{
      const b = document.createElement('button'); b.type = 'button'; b.className = cls; b.textContent = label;
      b.style.cssText = 'width:auto;white-space:nowrap;padding:6px 12px;font-size:13px;';
      b.addEventListener('click', fn); line.appendChild(b); return b;
    };
    if(!entry.done){
      line.appendChild(shopStepper(entry.qty, n => shopSet(entry.key, {qty: n})));
      mk('Store' , 'btn btn-ghost', ()=> openShoppingStoreWindow(entry.store || '', name => { shopSet(entry.key, {store: name}); renderShoppingList(); })).textContent = entry.store || 'Store';
    }
    if(entry.done){
      const tag = document.createElement('span'); tag.className = 'pill'; tag.textContent = 'Removes tomorrow';
      tag.style.cssText = 'margin-right:0;padding:4px 8px;font-size:11.5px;';
      line.appendChild(tag);
      mk('Undo', 'btn btn-ghost', ()=>{ shopSet(entry.key, {done: false, doneAt: undefined}); renderShoppingList(); });
    } else {
      if(!p){
        mk('Save as product', 'btn btn-ghost', ()=> shopSaveAs(entry, 'products'));
        mk('Save as chemical', 'btn btn-ghost', ()=> shopSaveAs(entry, 'chemicals'));
      }
      mk('Purchased', 'btn btn-primary', ()=>{ shopSet(entry.key, {done: true, doneAt: Date.now()}); renderShoppingList(); });
      const bin = binButton('Take off the list');
      bin.dataset.xDrawn = 'bin';
      bin.addEventListener('click', ()=>{ shopSave(shopLoad().filter(x => x && x.key !== entry.key)); renderShoppingList(); });
      line.appendChild(bin);
    }
    box.appendChild(line);
  });
}

// Choose from products: tick any number of products and chemicals, and each becomes its own row
function openShoppingChooseWindow(){
  const choices = shopCatalog().slice().sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, {sensitivity: 'base', numeric: true}));
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:520px;width:100%;max-height:86vh;display:flex;flex-direction:column;overflow:hidden;">'
    + '<h3 style="font-size:15px;margin:0 0 4px;">Choose from products</h3>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 10px;">Tick the products and chemicals to buy. Each one gets its own row.</p>'
    + '<input id="shopChQ" placeholder="Search products and chemicals" autocomplete="off" style="margin:0 0 10px;">'
    + '<div id="shopChList" style="flex:1;overflow-y:auto;min-height:0;"></div>'
    + '<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line);">'
    + '<button type="button" class="btn btn-ghost" id="shopChCancel">Cancel</button>'
    + '<button type="button" class="btn btn-primary" id="shopChGo" disabled style="opacity:.5;">Add ticked</button></div></div>';
  document.body.appendChild(overlay);
  const list = overlay.querySelector('#shopChList'), q = overlay.querySelector('#shopChQ'), go = overlay.querySelector('#shopChGo');
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.addEventListener('click', e=>{ if(e.target === overlay) shut(); });
  overlay.querySelector('#shopChCancel').addEventListener('click', shut);
  const ticked = ()=> Array.from(list.querySelectorAll('input[type=checkbox]:checked'));
  const update = ()=>{
    const n = ticked().length;
    go.disabled = n === 0;
    go.style.opacity = n === 0 ? '.5' : '';
    go.textContent = n > 1 ? 'Add ticked (' + n + ')' : 'Add ticked';
  };
  if(!choices.length){
    list.innerHTML = emptyState('Nothing to choose yet. Add products or chemicals on Products and Services first.');
  } else {
    choices.forEach(p=>{
      const lab = document.createElement('label');
      lab.dataset.name = String(p.name).toLowerCase();
      lab.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 8px;border-bottom:1px solid var(--line);cursor:pointer;text-transform:none;letter-spacing:0;font-family:inherit;color:var(--ink);font-size:13.5px;font-weight:500;margin:0;';
      lab.addEventListener('mouseenter', ()=>{ lab.style.background = 'var(--teal-pale)'; });
      lab.addEventListener('mouseleave', ()=>{ lab.style.background = ''; });
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.dataset.key = p.key;
      cb.style.cssText = 'width:auto;margin:0;flex:0 0 auto;';
      cb.addEventListener('change', update);
      const words = document.createElement('span');
      words.textContent = p.name;
      words.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      const kind = document.createElement('span');
      kind.className = 'pill';
      kind.textContent = p.category === 'chemicals' ? 'Chemical' : 'Product';
      kind.style.cssText = 'margin-right:0;flex:0 0 auto;';
      // How many, at the far right; changing it ticks the row
      const step = shopStepper(1, ()=>{ if(!cb.checked){ cb.checked = true; update(); } });
      step.addEventListener('click', e => e.stopPropagation());
      step.dataset.key = p.key;
      lab.appendChild(cb); lab.appendChild(words); lab.appendChild(kind); lab.appendChild(step);
      list.appendChild(lab);
    });
  }
  q.addEventListener('input', ()=>{
    const t = q.value.trim().toLowerCase();
    list.querySelectorAll('label[data-name]').forEach(l => { l.style.display = !t || l.dataset.name.includes(t) ? 'flex' : 'none'; });
  });
  go.addEventListener('click', ()=>{
    const keys = ticked().map(b => b.dataset.key);
    if(!keys.length) return;
    const howMany = {};
    list.querySelectorAll('.shop-stepper').forEach(s => { howMany[s.dataset.key] = Math.max(1, parseInt(s.querySelector('input').value, 10) || 1); });
    const all = shopLoad();
    let made = 0;
    choices.filter(p => keys.indexOf(p.key) !== -1).forEach(p=>{
      // Already waiting to be bought: not added twice
      if(all.some(x => x && !x.done && x.productKey === p.key)) return;
      all.push({key: 'shop_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7) + made, name: p.name, qty: howMany[p.key] || 1, note: '', done: false, productKey: p.key, type: p.category === 'chemicals' ? 'chemicals' : 'products'});
      made++;
    });
    shopSave(all);
    shut();
    renderShoppingList();
    showToast(made === 0 ? 'Those are already on the list' : made === 1 ? 'Added to the list' : made + ' items added to the list');
  });
  try{ q.focus(); }catch(e){}
}

// The list changed on another computer or tab
function shopRefreshFromSync(){
  shoppingList = lsGet('shoppingList') || [];
  const card = document.getElementById('shopCard');
  if(card && card.style.display !== 'none') renderShoppingList();
}

// Products and Services / Inventory / Shopping list: which one the page is showing
function setProductsPane(pane){
  const inv = pane === 'inventory', shop = pane === 'shopping';
  const ps = document.getElementById('psCard'), card = document.getElementById('invCard'), sc = document.getElementById('shopCard');
  if(ps) ps.style.display = (inv || shop) ? 'none' : '';
  if(card) card.style.display = inv ? '' : 'none';
  if(sc) sc.style.display = shop ? '' : 'none';
  const shown = shop ? 'shopping' : inv ? 'inventory' : 'products';
  document.querySelectorAll('#piTypeControl .history-type-btn').forEach(b => b.classList.toggle('active', b.dataset.pi === shown));
  if(shop){ shopSweep(); renderShoppingList(); shopDrawStock(); }
  else if(inv) renderInventoryList(); else renderProductsServicesList();
}

// Inventory counts changed on another computer or tab: shown now, unless a box
// in the list is being typed in, when it is drawn once that box is left
function invRefreshFromSync(){
  inventory = lsGet('inventory') || [];
  const card = document.getElementById('invCard');
  if(!card || card.style.display === 'none') return;
  const box = document.getElementById('inventoryList');
  const active = document.activeElement;
  if(box && active && box.contains(active)){
    active.addEventListener('blur', ()=> setTimeout(renderInventoryList, 0), {once: true});
  } else {
    renderInventoryList();
  }
}

// The window that sets a line's brand: press one already entered, or type a new one
function openInventoryBrandWindow(row, done){
  const info = invInfo(row);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:440px;width:100%;max-height:86vh;display:flex;flex-direction:column;overflow:hidden;">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 4px;"><h3 style="font-size:15px;margin:0;">Brand</h3>'
    + '<button type="button" id="invBrandClose" aria-label="Close" title="Close" style="flex:0 0 auto;width:28px;height:28px;padding:0;border-radius:50%;border:1.5px solid var(--line);background:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;">'
    + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--teal-deep)" stroke-width="2.6" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">For ' + esc(info.name) + '. Press a brand you have used, or type a new one below.</p>'
    + '<div id="invBrandChips" style="display:flex;gap:6px;flex-wrap:wrap;overflow-y:auto;min-height:0;flex:1;padding:0 3px 4px;margin:0 -3px;"></div>'
    + '<div style="display:flex;gap:8px;margin-top:12px;padding-top:12px;border-top:1px solid var(--line);">'
    + '<input id="invBrandNew" placeholder="Not listed? Type a new brand" maxlength="40" autocomplete="off" style="flex:1;min-width:0;">'
    + '<button type="button" class="btn btn-primary" id="invBrandSet" style="width:auto;flex:0 0 auto;padding:9px 18px;">Set brand</button></div></div>';
  document.body.appendChild(overlay);
  const box = overlay.querySelector('#invBrandChips'), typed = overlay.querySelector('#invBrandNew');
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.addEventListener('click', e=>{ if(e.target === overlay) shut(); });
  overlay.querySelector('#invBrandClose').addEventListener('click', shut);
  const choose = value=>{ invSet(row, {brand: value}); shut(); done(); };
  const chip = (text, on, go)=>{
    const c = document.createElement('button');
    c.type = 'button';
    c.textContent = text;
    c.style.cssText = 'padding:5px 12px;border-radius:999px;border:1px solid ' + (on ? 'var(--teal-deep)' : 'var(--line)')
      + ';background:' + (on ? 'var(--teal-deep)' : '#fff') + ';color:' + (on ? '#fff' : 'var(--teal-deep)')
      + ';font-size:12.5px;font-weight:600;cursor:pointer;font-family:inherit;';
    c.addEventListener('click', go);
    return c;
  };
  const draw = ()=>{
    box.innerHTML = '';
    const t = typed.value.trim().toLowerCase();
    const names = invBrands().filter(n => !t || n.toLowerCase().includes(t));
    if(row.brand && !t) box.appendChild(chip('No brand', false, ()=> choose('')));
    names.forEach(n => box.appendChild(chip(n, n.toLowerCase() === String(row.brand || '').toLowerCase(), ()=> choose(n))));
    if(!names.length){
      const none = document.createElement('div');
      none.style.cssText = 'font-size:12.5px;color:var(--muted);padding:4px 2px;';
      none.textContent = t ? 'No brand like that yet — press Set brand to add it.' : 'No brands entered yet — type the first one below.';
      box.appendChild(none);
    }
  };
  typed.addEventListener('input', draw);
  overlay.querySelector('#invBrandSet').addEventListener('click', ()=>{
    const v = typed.value.trim();
    if(!v) return;
    // A brand already entered keeps its spelling, however it was typed
    const same = invBrands().find(n => n.toLowerCase() === v.toLowerCase());
    choose(same || v);
  });
  draw();
  try{ typed.focus(); }catch(e){}
}

// The window that adds products and chemicals to inventory: tick any number
// (Shift-click ticks a run), then Add. Services are left out: they can't be counted.
// A new product or chemical made from the inventory tab (Dec 13): it goes on Products and Services and into inventory together
function openInventoryNewProductWindow(){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;max-height:92vh;overflow-y:auto;">'
    + '<h3 style="font-size:15px;margin:0 0 4px;">New product</h3>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">It is added to Products and Services and to your inventory in one step.</p>'
    + '<div class="field"><label>Type</label><select id="invNpType"><option value="products">Product</option><option value="chemicals">Chemical</option></select></div>'
    + '<div class="field"><label>Name</label><input id="invNpName" autocomplete="off" autocapitalize="sentences" spellcheck="false"></div>'
    + '<div class="field"><label>Price ($)</label><input id="invNpPrice" type="number" step="0.01" autocomplete="off" placeholder="0.00"></div>'
    + '<div class="field"><label>Unit (optional)</label><input id="invNpUnit" autocomplete="off" placeholder="gal, lb, oz, tab…"></div>'
    + '<div class="field"><label>Brand (optional)</label><input id="invNpBrand" autocomplete="off"></div>'
    + '<div style="display:flex;gap:10px;"><div class="field" style="flex:1;"><label>On hand</label><input id="invNpOn" type="number" step="any" min="0" autocomplete="off"></div>'
    + '<div class="field" style="flex:1;"><label>Reorder at</label><input id="invNpReorder" type="number" step="any" min="0" autocomplete="off"></div></div>'
    + '<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line);"><button type="button" class="btn btn-ghost" id="invNpCancel">Cancel</button><button type="button" class="btn btn-primary" id="invNpAdd">Add</button></div></div>';
  document.body.appendChild(overlay);
  const $ = id => overlay.querySelector('#' + id);
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.addEventListener('click', e=>{ if(e.target === overlay) shut(); });
  $('invNpCancel').addEventListener('click', shut);
  $('invNpAdd').addEventListener('click', ()=>{
    const name = $('invNpName').value.trim();
    if(!name){ showToast('Give it a name first'); $('invNpName').focus(); return; }
    if(productsServices.some(x => x && String(x.name || '').trim().toLowerCase() === name.toLowerCase())){ showToast('That name is already on Products and Services'); $('invNpName').focus(); return; }
    const chem = $('invNpType').value === 'chemicals';
    const item = {key: 'ps_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), name: name, price: $('invNpPrice').value.trim(), unit: $('invNpUnit').value.trim(), extraCharge: false, category: $('invNpType').value};
    psAdd(item);
    invAddProducts([item]);
    const row = inventory.find(x => x && x.productKey === item.key);
    if(row){
      const on = invNum($('invNpOn').value), re = invNum($('invNpReorder').value), brand = $('invNpBrand').value.trim();
      const ch = {};
      if(on !== null) ch.on = on; if(re !== null) ch.reorder = re; if(brand) ch.brand = brand;
      if(Object.keys(ch).length) invSet(row, ch);
    }
    shut();
    try{ renderProductsServicesList(); }catch(e){ weirProblem('openInventoryNewProductWindow', e); }
    renderInventoryList();
    showToast(name + ' added to Products and Services and inventory');
  });
  try{ $('invNpName').focus(); }catch(e){}
}

function openInventoryAddWindow(){
  const taken = {};
  inventory.forEach(r => { if(r && r.productKey) taken[r.productKey] = true; });
  const choices = productsServices
    .filter(p => p && p.key && p.name && (p.category || '') !== 'services' && !taken[p.key])
    .slice()
    .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, {sensitivity: 'base', numeric: true}));

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:520px;width:100%;max-height:86vh;display:flex;flex-direction:column;overflow:hidden;">'
    + '<div style="display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 4px;"><h3 style="font-size:15px;margin:0;">Add to inventory</h3>'
    + '<button type="button" id="invAddClose" aria-label="Close" title="Close" style="flex:0 0 auto;width:28px;height:28px;padding:0;border-radius:50%;border:1.5px solid var(--line);background:#fff;cursor:pointer;display:flex;align-items:center;justify-content:center;">'
    + '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="var(--teal-deep)" stroke-width="2.6" stroke-linecap="round"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 10px;">Tick the products and chemicals you keep in stock. Services can’t be counted, so they aren’t listed.</p>'
    + '<button type="button" class="btn btn-ghost" id="invNewProd" style="width:100%;margin:0 0 10px;padding:9px 12px;font-size:13.5px;border-style:dashed;display:flex;align-items:center;justify-content:center;gap:6px;"><span style="font-size:17px;line-height:1;">+</span> New product or chemical</button>'
    + '<input id="invAddQ" placeholder="Search products and chemicals" autocomplete="off" style="margin:0 0 10px;">'
    + '<div id="invAddList" style="flex:1;overflow-y:auto;min-height:0;"></div>'
    + '<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line);">'
    + '<button type="button" class="btn btn-ghost" id="invAddCancel">Cancel</button>'
    + '<button type="button" class="btn btn-primary" id="invAddGo" disabled style="opacity:.5;">Add ticked</button></div></div>';
  document.body.appendChild(overlay);
  const list = overlay.querySelector('#invAddList'), q = overlay.querySelector('#invAddQ'), go = overlay.querySelector('#invAddGo');
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.addEventListener('click', e=>{ if(e.target === overlay) shut(); });
  overlay.querySelector('#invNewProd').addEventListener('click', ()=>{ shut(); openInventoryNewProductWindow(); });
  overlay.querySelector('#invAddClose').addEventListener('click', shut);
  overlay.querySelector('#invAddCancel').addEventListener('click', shut);

  const ticked = ()=> Array.from(list.querySelectorAll('input[type=checkbox]:checked'));
  const update = ()=>{
    const n = ticked().length;
    go.disabled = n === 0;
    go.style.opacity = n === 0 ? '.5' : '';
    go.textContent = n > 1 ? 'Add ticked (' + n + ')' : 'Add ticked';
  };

  if(choices.length === 0){
    list.innerHTML = emptyState(productsServices.some(p => p && (p.category || '') !== 'services')
      ? 'Every product and chemical is already in inventory.'
      : 'Nothing to add yet — add products or chemicals on Products and Services first.');
  } else {
    choices.forEach(p=>{
      const lab = document.createElement('label');
      lab.dataset.name = String(p.name).toLowerCase();
      lab.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 8px;border-bottom:1px solid var(--line);cursor:pointer;text-transform:none;letter-spacing:0;font-family:inherit;color:var(--ink);font-size:13.5px;font-weight:500;margin:0;';
      lab.addEventListener('mouseenter', ()=>{ lab.style.background = 'var(--teal-pale)'; });
      lab.addEventListener('mouseleave', ()=>{ lab.style.background = ''; });
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.dataset.key = p.key;
      cb.style.cssText = 'width:auto;margin:0;flex:0 0 auto;';
      cb.addEventListener('change', update);
      const words = document.createElement('span');
      words.textContent = p.name;
      words.style.cssText = 'flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      const kind = document.createElement('span');
      kind.className = 'pill';
      kind.textContent = (p.category || '') === 'chemicals' ? 'Chemical' : 'Product';
      kind.style.cssText = 'margin-right:0;flex:0 0 auto;';
      lab.appendChild(cb); lab.appendChild(words); lab.appendChild(kind);
      list.appendChild(lab);
    });
  }
  q.addEventListener('input', ()=>{
    const t = q.value.trim().toLowerCase();
    list.querySelectorAll('label[data-name]').forEach(l => { l.style.display = !t || l.dataset.name.includes(t) ? 'flex' : 'none'; });
  });
  go.addEventListener('click', ()=>{
    const keys = ticked().map(b => b.dataset.key);
    if(!keys.length) return;
    invAddProducts(productsServices.filter(p => p && keys.indexOf(p.key) !== -1));
    shut();
    renderInventoryList();
    showToast(keys.length === 1 ? 'Added to inventory' : keys.length + ' items added to inventory');
  });
  try{ q.focus(); }catch(e){}
}

// A description's whole text in a card under its box (Nov 1), in the style of
// the calendar's group names card
function psDescTip(anchor, item){
  let tip = document.getElementById('psDescTip');
  const text = anchor ? String(anchor.value || '').trim() : '';
  if(!anchor || !text){ if(tip) tip.remove(); return; }
  if(!tip){ tip = document.createElement('div'); tip.id = 'psDescTip'; document.body.appendChild(tip); }
  const W = 300;
  tip.style.cssText = 'position:fixed;z-index:100000;width:' + W + 'px;background:#fff;border:1px solid var(--line);border-radius:12px;'
    + 'box-shadow:0 12px 30px rgba(14,74,77,.2);padding:10px 12px;font-size:13px;pointer-events:none;';
  tip.innerHTML = '';
  const head = document.createElement('div');
  head.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);margin-bottom:6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  head.textContent = (item && item.name ? item.name : 'Item') + ' \u00b7 Description';
  tip.appendChild(head);
  const body = document.createElement('div');
  body.style.cssText = 'padding-top:6px;border-top:1px solid #EEF3F2;line-height:1.5;color:var(--ink);white-space:pre-wrap;word-wrap:break-word;';
  body.textContent = text;
  tip.appendChild(body);
  const arrow = document.createElement('div');
  tip.appendChild(arrow);
  // Under the box, kept on screen; above it when there's no room below
  const r = anchor.getBoundingClientRect();
  const h = tip.offsetHeight;
  const left = Math.min(Math.max(8, r.left), window.innerWidth - W - 8);
  let top = r.bottom + 8, below = true;
  if(top + h > window.innerHeight - 8){ top = Math.max(8, r.top - h - 8); below = false; }
  tip.style.left = left + 'px'; tip.style.top = top + 'px';
  const ax = Math.min(Math.max(14, r.left + 24 - left), W - 26);
  arrow.style.cssText = 'position:absolute;left:' + ax + 'px;width:12px;height:12px;background:#fff;transform:rotate(45deg);'
    + (below ? 'top:-7px;border-left:1px solid var(--line);border-top:1px solid var(--line);' : 'bottom:-7px;border-right:1px solid var(--line);border-bottom:1px solid var(--line);');
}

function renderProductsServicesList(){
  psDescTip(null);
  const container = document.getElementById('productsServicesList');
  container.innerHTML = '';
  if(productsServices.length === 0){
    container.innerHTML = emptyState('No products or services yet — add your first one below.');
    return;
  }

  const term = psSearchTerm.trim().toLowerCase();
  const visible = productsServices
    .filter(i => psCategory === 'all' || (i.category || '') === psCategory)
    .filter(i => !term || (i.name || '').toLowerCase().includes(term))
    .slice()
    .sort((a,b)=>{
      // Repairs, Products, Services, Uncategorized, and chemicals last (Nov 1)
      const rank = i => { const n = ['repairs', 'products', 'services', '', 'chemicals'].indexOf(i.category || ''); return n === -1 ? 3 : n; };
      const ra = rank(a), rb = rank(b);
      if(ra !== rb) return ra - rb;
      // A–Z on every tab; no dragging (Oct 13)
      return String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base', numeric: true});
    });

  if(visible.length === 0){
    if(term){
      container.innerHTML = emptyState('Nothing matches "' + psSearchTerm.trim() + '".');
    } else {
      const label = ({repairs: 'repairs', chemicals: 'chemicals', products: 'products', services: 'services'})[psCategory] || psCategory;
      container.innerHTML = emptyState('Nothing filed under ' + label + ' yet.');
    }
    return;
  }

  // 15 per page (Oct 2)
  const PS_PER_PAGE = 15;
  psTotalPagesNow = Math.max(1, Math.ceil(visible.length / PS_PER_PAGE));
  const psTotalPages = Math.max(1, Math.ceil(visible.length / PS_PER_PAGE));
  if(psPage > psTotalPages) psPage = psTotalPages;
  if(psPage < 1) psPage = 1;
  const psStart = (psPage - 1) * PS_PER_PAGE;
  const pageItems = visible.slice(psStart, psStart + PS_PER_PAGE);

  // Drag a line to move it (Oct 3); the new order is kept. Not while searching,
  // when only some lines show.
  const canDrag = false;   // no dragging: always A–Z (Oct 13)
  const onReorderPs = keys=>{
    const pageKeys = pageItems.map(x => x.key);
    const moved = keys.filter(k => pageKeys.indexOf(k) !== -1);
    const full = visible.map(x => x.key);
    full.splice(psStart, pageKeys.length, ...moved);
    full.forEach((k, i)=>{ const it = productsServices.find(x => x.key === k); if(it) psSet(it, {order: i}); });
    renderProductsServicesList();
  };
  pageItems.forEach(item=>{
    const row = document.createElement('div');
    row.className = 'fountain-row';
    row.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:nowrap;';
    if(!item.key) item.key = 'ps_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
    row.dataset.reorderKey = item.key;
    if(canDrag){
      const handle = document.createElement('div');
      handle.textContent = '\u2261';
      handle.title = 'Drag to move';
      handle.style.cssText = 'color:var(--muted);font-size:19px;flex-shrink:0;padding:0 8px 0 2px;cursor:grab;touch-action:none;';
      attachTouchReorder(handle, row, container, '[data-reorder-key]', onReorderPs);
      row.appendChild(handle);
    }

    const nameInput = document.createElement('input');
    nameInput.value = item.name;
    nameInput.placeholder = 'Name (e.g. Filter replacement)';
    // A third narrower than it was (Nov 1): the spare third sits at the right
    nameInput.style.cssText = 'flex:2 1 0;min-width:0;';
    nameInput.addEventListener('input', ()=>{
      psSet(item, {name: nameInput.value});
    });

    const priceInput = document.createElement('input');
    priceInput.type = 'number';
    priceInput.step = 'any';
    priceInput.value = item.price !== undefined && item.price !== null ? item.price : '';
    priceInput.placeholder = 'Price';
    // A $ in front of the amount (Oct 2)
    priceInput.style.cssText = 'width:100%;padding-left:22px;';
    const priceWrap = document.createElement('div');
    priceWrap.style.cssText = 'position:relative;flex:0 0 110px;display:flex;';
    const dollar = document.createElement('span');
    dollar.textContent = '$';
    dollar.style.cssText = 'position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--muted);font-size:14px;pointer-events:none;';
    priceWrap.appendChild(dollar);
    priceWrap.appendChild(priceInput);
    priceInput.addEventListener('input', ()=>{
      psSet(item, {price: priceInput.value});
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-ghost fountain-remove';
    removeBtn.textContent = '×';
    removeBtn.setAttribute('aria-label', 'Remove');
    removeBtn.addEventListener('click', async ()=>{
      const confirmed = await confirmDialog('Remove "' + (item.name || 'this item') + '"?');
      if(!confirmed) return;
      psRemove(item.key);
      renderProductsServicesList();
    });

    const catSel = document.createElement('select');
    catSel.style.cssText = 'flex:0 0 132px;padding:8px 10px;font-size:12.5px;';
    const noneOpt = document.createElement('option');
    noneOpt.value = '';
    noneOpt.textContent = 'Uncategorized';
    catSel.appendChild(noneOpt);
    PS_CATEGORIES.forEach(cat=>{
      const o = document.createElement('option');
      o.value = cat.key;
      o.textContent = cat.label;
      if((item.category || '') === cat.key) o.selected = true;
      catSel.appendChild(o);
    });
    catSel.addEventListener('change', ()=>{
      psSet(item, {category: catSel.value});
      renderProductsServicesList();
    });

    // Repairs and uncategorised items usually have no unit, so the box is
    // filled in until someone deliberately chooses to add one.
    const needsUnitPrompt = (item.category || '') !== 'chemicals' && !(item.unit || '').trim();

    const unitInput = document.createElement('input');
    unitInput.value = item.unit || '';
    unitInput.style.cssText = 'flex:0 0 78px;min-width:0;';

    if((item.category || '') === 'repairs'){
      // A repair has no unit: the box can't be pressed at all (Oct 2)
      unitInput.readOnly = true;
      unitInput.disabled = true;
      unitInput.tabIndex = -1;
      unitInput.placeholder = '';
      unitInput.title = 'Repairs have no unit';
      unitInput.style.background = 'var(--surface-alt)';
      unitInput.style.cursor = 'default';
      unitInput.style.pointerEvents = 'none';
    } else if(needsUnitPrompt){
      unitInput.readOnly = true;
      unitInput.placeholder = '';
      unitInput.title = 'No unit set — tap to add one';
      unitInput.style.background = 'var(--surface-alt)';
      unitInput.style.cursor = 'pointer';
      unitInput.addEventListener('focus', (e)=> e.target.blur());
      unitInput.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Would you like to add a unit to "' +
          (item.name || 'this item') + '"?', 'Add');
        if(!ok) return;
        const u = await promptDialog('Unit for "' + (item.name || 'this item') + '"', 'gal, lb, oz, tab…');
        if(!u) return;
        psSet(item, {unit: u.trim()});
        renderProductsServicesList();
      });
    } else {
      unitInput.placeholder = 'Unit';
      unitInput.title = 'Unit of measure — gal, lb, oz, tab…';
      unitInput.addEventListener('input', ()=>{
        psSet(item, {unit: unitInput.value});
      });
    }

    // Extra charge only applies to chemicals; a fixed-width spacer keeps every
    // row's columns lined up when it isn't shown.
    const isChemical = (item.category || '') === 'chemicals';
    let extraWrap;

    if(isChemical){
      extraWrap = document.createElement('label');
      extraWrap.title = 'Bill this to the customer as an extra charge';
      // The tick and the words sit together at the left of the column, with a
      // fixed slot for the abbreviation beside them. The slot is there whether
      // or not there is an abbreviation, so nothing shifts when one is added.
      extraWrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex:0 0 168px;'
        + 'font-size:11.5px;color:var(--muted);cursor:pointer;white-space:nowrap;';
      const extraCb = document.createElement('input');
      extraCb.type = 'checkbox';
      extraCb.checked = !!item.extraCharge;
      extraCb.style.cssText = 'margin:0;';
      extraCb.addEventListener('change', async ()=>{
        if(!extraCb.checked){
          psSet(item, {extraCharge: false});
          renderProductsServicesList();
          return;
        }
        const got = await extraChargeDialog(
          'What abbreviation should "' + (item.name || 'this item') +
          '" use? Four characters at most \u2014 it has to fit the billing column.',
          item.abbr || '', item.extraColor);
        if(!got){
          // Cancelled — leave it unchecked
          extraCb.checked = false;
          return;
        }
        psSet(item, {extraCharge: true, abbr: got.abbr, extraColor: got.color});
        renderProductsServicesList();
      });
      extraWrap.appendChild(extraCb);
      const words = document.createElement('span');
      words.textContent = 'Extra charge';
      extraWrap.appendChild(words);

      // Room for four characters, always. Empty when there is nothing to show.
      const abbrSlot = document.createElement('span');
      abbrSlot.style.cssText = 'flex:0 0 46px;display:flex;justify-content:flex-start;';
      extraWrap.appendChild(abbrSlot);

      if(item.extraCharge && item.abbr){
        const abbrTag = document.createElement('span');
        abbrTag.title = 'Billing abbreviation and color — tap to change';
        abbrTag.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:700;background:" + extraColourOf(item) + ";color:#fff;padding:2px 6px;border-radius:5px;cursor:pointer;flex-shrink:0;";
        abbrTag.textContent = item.abbr;
        abbrTag.addEventListener('click', async (e)=>{
          e.preventDefault();
          e.stopPropagation();
          const next = await extraChargeDialog('Billing abbreviation for "' + (item.name || 'this item')
            + '" \u2014 four characters at most', item.abbr, item.extraColor, 'Save');
          if(!next) return;
          psSet(item, {abbr: next.abbr, extraColor: next.color});
          renderProductsServicesList();
        });
        abbrSlot.appendChild(abbrTag);
      }
    } else {
      extraWrap = document.createElement('span');
      extraWrap.style.cssText = 'flex:0 0 168px;';
    }

    row.appendChild(nameInput);
    row.appendChild(priceWrap);
    // Repairs, products and services (Nov 1): one Description line where Unit
    // and Extra charge were, grey "Description" while it's empty. Chemicals and
    // uncategorised items keep Unit and Extra charge.
    if(['repairs', 'products', 'services'].indexOf(item.category || '') !== -1){
      const descInput = document.createElement('input');
      descInput.value = item.description || '';
      descInput.placeholder = 'Description';
      descInput.title = 'A description of this item';
      descInput.style.cssText = 'flex:0 0 254px;min-width:0;';
      descInput.addEventListener('input', ()=>{ psSet(item, {description: descInput.value}); psDescTip(null); });
      // The whole description in a card on hover (Nov 1), not while typing
      descInput.addEventListener('mouseenter', ()=>{ if(document.activeElement !== descInput) psDescTip(descInput, item); });
      descInput.addEventListener('mouseleave', ()=> psDescTip(null));
      descInput.addEventListener('focus', ()=> psDescTip(null));
      row.appendChild(descInput);
    } else {
      row.appendChild(unitInput);
      row.appendChild(extraWrap);
    }
    row.appendChild(catSel);
    const spare = document.createElement('span');
    spare.className = 'ps-spare';
    spare.style.cssText = 'flex:1 1 0;min-width:0;';
    row.appendChild(spare);
    row.appendChild(removeBtn);
    container.appendChild(row);
  });

  if(psTotalPages > 1){
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);';

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.textContent = '‹';
    prev.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
    prev.disabled = psPage === 1;
    if(prev.disabled) prev.style.opacity = '0.35';
    prev.addEventListener('click', ()=>{ if(psPage > 1){ psPage--; renderProductsServicesList(); } });
    pager.appendChild(prev);

    for(let p = 1; p <= psTotalPages; p++){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      const cur = p === psPage;
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;'
        + "font-family:'JetBrains Mono',monospace;"
        + (cur ? 'background:var(--teal-deep);color:#fff;border:1px solid var(--teal-deep);'
               : 'background:#fff;color:var(--ink);border:1px solid var(--line);');
      b.addEventListener('click', ()=>{ psPage = p; renderProductsServicesList(); });
      pager.appendChild(b);
    }

    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = '›';
    next.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
    next.disabled = psPage === psTotalPages;
    if(next.disabled) next.style.opacity = '0.35';
    next.addEventListener('click', ()=>{ if(psPage < psTotalPages){ psPage++; renderProductsServicesList(); } });
    pager.appendChild(next);

    const info = document.createElement('div');
    info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info.textContent = 'Showing ' + (psStart + 1) + '–' + Math.min(psStart + PS_PER_PAGE, visible.length)
      + ' of ' + visible.length;
    pager.appendChild(info);

    container.appendChild(pager);
  }
}

function openProductServiceModal(opts){
  opts = opts || {};
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  // Category first (Nov 1): the boxes under it follow it. Repairs, products,
  // services (and uncategorised) get a price and a description; chemicals a
  // price, a unit and Extra charge chemical, with its abbreviation and colour.
  overlay.innerHTML = `
    <div class="confirm-box ps-window" style="max-width:460px;">
      <!-- Add line item (Nov 1). No browser suggestion lists on its boxes (Dec 13) -->
      <h3 style="font-size:15px;margin:0 0 4px;">Add line item</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">Pick a category, give it a name and a price, and it’s ready to drop onto any estimate or work order.</p>
      <div class="field"><label>Category</label>
        <select id="psCategoryPick">
          <option value="">Uncategorized</option>
          <option value="repairs">Repair</option>
          <option value="products">Product</option>
          <option value="services">Service</option>
          <option value="chemicals">Chemical</option>
        </select>
      </div>
      <div class="field"><label>Product or service</label><input id="psName" autocomplete="weir-ps-name" autocapitalize="sentences" spellcheck="false" placeholder="e.g. Filter replacement"></div>
      <div class="field"><label>Price ($)</label><input id="psPrice" type="number" step="0.01" autocomplete="off" placeholder="0.00"></div>
      <div class="field" data-for="other"><label>Description (optional)</label><textarea id="psDesc" autocomplete="off" rows="3" placeholder="What’s included. Shows under the line on estimates and work orders."></textarea></div>
      <div class="field" data-for="chem"><label>Unit (optional)</label><input id="psUnit" autocomplete="weir-ps-unit" placeholder="gal, lb, oz, tab…"></div>
      <!-- Only the box and its words tick it (Oct 2); the rest of the line does nothing -->
      <div class="field" data-for="chem">
        <label class="ps-tick" style="display:inline-flex;align-items:center;gap:8px;width:auto;margin:0;padding:6px 10px 6px 8px;border:1px solid transparent;border-radius:8px;cursor:pointer;text-transform:none;letter-spacing:0;font-family:'Inter',sans-serif;font-size:14px;font-weight:500;color:var(--ink);">
          <input type="checkbox" id="psExtraCharge" style="width:18px;height:18px;margin:0;cursor:pointer;"> Extra charge chemical
        </label>
      </div>
      <!-- Ticked: its billing abbreviation and color, as on the list (Nov 1) -->
      <div data-for="extra" style="display:none;">
        <div class="field"><label>Abbreviation</label><input id="psAbbr" maxlength="4" placeholder="e.g. MA">
          <div style="font-size:11.5px;color:var(--muted);margin-top:4px;">Four characters at most. It has to fit the billing column.</div></div>
        <div class="field"><label>Color</label><div id="psExtraDots" style="display:flex;gap:10px;justify-content:space-between;"></div></div>
      </div>
      <div class="btn-row">
        <button class="btn btn-primary" id="psSave" style="flex:1;">Save</button>
        <button class="btn btn-ghost" id="psCancel" style="width:auto;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const nameEl = overlay.querySelector('#psName');
  const priceEl = overlay.querySelector('#psPrice');
  const catPick = overlay.querySelector('#psCategoryPick');
  const descEl = overlay.querySelector('#psDesc');
  const extraEl = overlay.querySelector('#psExtraCharge');
  const abbrEl = overlay.querySelector('#psAbbr');
  if(catPick && psCategory !== 'all') catPick.value = psCategory;
  // From a quote or work order line (Nov 1): its name, price and description filled in
  if(opts.name !== undefined){
    nameEl.value = opts.name || '';
    if(opts.price !== undefined && opts.price !== null && opts.price !== '') priceEl.value = opts.price;
    if(opts.detail) descEl.value = String(opts.detail).trim();
    const sub = overlay.querySelector('.ps-window p');
    if(sub) sub.textContent = 'From your estimate. Check the name and price, add anything else, and it’ll be ready for every estimate and work order after this one.';
    if(catPick.value === 'chemicals') catPick.value = '';
  }
  // The colour dots for an extra charge chemical
  let colour = extraColourMatch(undefined);
  const dots = overlay.querySelector('#psExtraDots');
  const drawDots = ()=>{
    dots.innerHTML = '';
    EXTRA_COLOURS.forEach(c=>{
      const d = document.createElement('button');
      d.type = 'button';
      d.setAttribute('aria-label', 'Color');
      d.style.cssText = 'flex:0 1 34px;width:34px;max-width:34px;aspect-ratio:1/1;height:auto;min-width:0;padding:0;border-radius:50%;border:3px solid #fff;cursor:pointer;background:' + c + ';'
        + 'box-shadow:0 0 0 ' + (c === colour ? '2px var(--teal-deep)' : '1px var(--line)') + ';';
      d.addEventListener('click', ()=>{ colour = c; drawDots(); });
      dots.appendChild(d);
    });
  };
  drawDots();
  // Show the boxes for the category; anything typed stays as it is
  const showFor = ()=>{
    const chem = catPick.value === 'chemicals';
    overlay.querySelectorAll('[data-for="other"]').forEach(el => { el.style.display = chem ? 'none' : ''; });
    overlay.querySelectorAll('[data-for="chem"]').forEach(el => { el.style.display = chem ? '' : 'none'; });
    overlay.querySelector('[data-for="extra"]').style.display = chem && extraEl.checked ? '' : 'none';
  };
  catPick.addEventListener('change', showFor);
  extraEl.addEventListener('change', ()=>{ showFor(); if(extraEl.checked) setTimeout(()=> abbrEl.focus(), 30); });
  showFor();
  setTimeout(()=> nameEl.focus(), 50);

  const cleanup = ()=> document.body.removeChild(overlay);

  function commit(){
    const name = nameEl.value.trim();
    if(!name){ showToast('Give it a name first'); nameEl.focus(); return null; }
    const chem = catPick.value === 'chemicals';
    const extra = chem && extraEl.checked;
    const abbr = abbrEl.value.trim().slice(0, 4);
    if(extra && !abbr){ showToast('Give it an abbreviation for the billing column'); abbrEl.focus(); return null; }
    const key = 'ps_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
    const unitEl = overlay.querySelector('#psUnit');
    const item = {
      key, name,
      price: priceEl.value.trim(),
      unit: chem && unitEl ? unitEl.value.trim() : '',
      extraCharge: extra,
      category: catPick.value
    };
    if(extra){ item.abbr = abbr; item.extraColor = colour; }
    if(!chem && descEl.value.trim()) item.description = descEl.value.trim();
    psAdd(item);
    renderProductsServicesList();
    return item;
  }

  overlay.querySelector('#psSave').addEventListener('click', ()=>{
    const item = commit();
    if(!item) return;
    cleanup();
    showToast(item.name + ' added');
    if(typeof opts.onSaved === 'function'){ try{ opts.onSaved(item); }catch(e){} }
  });

  overlay.querySelector('#psCancel').addEventListener('click', cleanup);
  nameEl.addEventListener('keydown', (e)=>{ if(e.key === 'Enter'){ e.preventDefault(); priceEl.focus(); } });
}

// Schedule an existing product or service for a customer on a date
function openScheduleServiceModal(item){
  const active = customers.filter(c => c.active !== false && !c.oneTime);
  if(active.length === 0){ showToast('Add a customer first'); return; }

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:420px;">
      <h3 style="font-size:15px;margin:0 0 4px;">Schedule ${item.name}</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">Pick the customer and the date this should happen.</p>
      <div class="field"><label>Customer</label><select id="schCustomer"></select></div>
      <div class="field"><label>Date</label><input type="date" id="schDate"></div>
      <div class="field"><label>Notes (optional)</label><input id="schNotes" placeholder="Anything the tech should know"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="schSave" style="flex:1;">Schedule it</button>
        <button class="btn btn-ghost" id="schCancel" style="width:auto;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const sel = overlay.querySelector('#schCustomer');
  active
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)))
    .forEach(c=>{
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = displayName(c.name);
      sel.appendChild(opt);
    });

  const cleanup = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#schCancel').addEventListener('click', cleanup);

  overlay.querySelector('#schSave').addEventListener('click', ()=>{
    const custId = sel.value;
    const date = overlay.querySelector('#schDate').value;
    if(!custId){ showToast('Pick a customer'); return; }
    if(!date){ showToast('Pick a date'); return; }
    const cust = customers.find(c => c.id === custId);

    const scheduled = lsGet('scheduledServices') || [];
    scheduled.push({
      id: 'sched_' + Date.now() + '_' + Math.random().toString(36).slice(2,7),
      customerId: custId,
      itemKey: item.key,
      itemName: item.name,
      price: item.price || '',
      date,
      notes: overlay.querySelector('#schNotes').value.trim(),
      status: 'scheduled',
      createdAt: new Date().toISOString()
    });
    lsSet('scheduledServices', scheduled);

    cleanup();
    renderProductsServicesList();
    const d = new Date(date + 'T12:00:00');
    showToast(item.name + ' scheduled for ' + (cust ? cust.name : 'customer') + ' on ' +
      d.toLocaleDateString(undefined,{month:'short', day:'numeric'}));
  });
}

// Through the office's own sender, the way service reports go (Oct 3; was
// EmailJS, which sent every company's mail from one mailbox): from
// "<company> via Weir" at reports@getweir.com, replies to the company.
function plainEmailHtml(message){
  const esc2 = t => String(t).replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  const paras = String(message || '').split(/\n{2,}/).map(p => '<p style="margin:0 0 14px;">' + esc2(p).replace(/\n/g, '<br>') + '</p>').join('');
  return '<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#0B2422;max-width:560px;">' + paras + '</div>';
}

// An email that didn't go out, kept for Alerts → Emails (Oct 8). Shared with
// every office computer and phone, added to rather than replaced.
function recordEmailFailure(customer, what, to, reason){
  try{
    const list = lsGet('emailFailures');
    const all = list && typeof list === 'object' ? list : {};
    const id = 'emailfail:' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    all[id] = {t: Date.now(), customerId: customer && customer.id || '', name: customer ? displayName(customer.name) : '',
      to: to || '', what: what || 'Email', reason: reason || ''};
    // A month's worth is plenty
    const cut = Date.now() - 40 * 86400000;
    Object.keys(all).forEach(k => { if(!(all[k] && all[k].t > cut)) delete all[k]; });
    lsSet('emailFailures', all);
    try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('recordEmailFailure', e); }
    try{ updateAlertsBadge(); }catch(e){ weirProblem('recordEmailFailure', e); }
  }catch(e){ weirProblem('recordEmailFailure', e); }
}

// Bounces (Oct 8): emails Resend accepted but couldn't deliver, reported back
// to the server by the email-events function. Pulled every minute and added
// to Alerts → Emails, matched to the customer by the label on the email or,
// failing that, by the address.
function emailWhatFromSubject(subject){
  const s = String(subject || '');
  if(/service report/i.test(s)) return 'Service report';
  if(/quote|estimate/i.test(s)) return 'Estimate';
  if(/work order/i.test(s)) return 'Work order email';
  if(/filter clean/i.test(s)) return 'Filter clean email';
  if(/drain/i.test(s)) return 'Pool drain email';
  if(/on my way/i.test(s)) return 'On my way';
  return s || 'Email';
}

async function takeEmailBounces(){
  try{
    if(typeof siteUser === 'undefined' || !siteUser || !siteUser.companyId) return;
    const since = lsGet('emailEventsSince') || new Date(Date.now() - 30 * 86400000).toISOString();
    const res = await sbFetch('/rest/v1/email_events?select=*&created_at=gt.' + encodeURIComponent(since)
      + '&order=created_at.asc&limit=200', {method: 'GET'});
    if(!res || !res.ok || !Array.isArray(res.body) || !res.body.length) return;
    const list = lsGet('emailFailures');
    const all = list && typeof list === 'object' ? Object.assign({}, list) : {};
    const label = v => String(v || '').replace(/[^A-Za-z0-9_-]/g, '_');
    let added = 0, last = since;
    res.body.forEach(e=>{
      if(e.created_at > last) last = e.created_at;
      const id = 'bounce:' + e.id;
      if(all[id]) return;
      const to = String(e.to_address || '').toLowerCase();
      const c = (customers || []).find(x => x && e.customer_id && label(x.id) === e.customer_id)
        || (customers || []).find(x => x && to && String(x.email || '').trim().toLowerCase() === to);
      const t = new Date(e.happened_at || e.created_at).getTime() || Date.now();
      all[id] = {t: t, customerId: c ? c.id : '', name: c ? displayName(c.name) : (e.to_address || ''),
        to: e.to_address || '', what: emailWhatFromSubject(e.subject), event: e.event, reason: e.reason || ''};
      added++;
    });
    lsSet('emailEventsSince', last);
    if(!added) return;
    lsSet('emailFailures', all);
    try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('takeEmailBounces', e); }
    const page = document.getElementById('view-alerts');
    if(page && page.classList.contains('active') && !document.querySelector('.confirm-overlay')) renderAlerts();
    else updateAlertsBadge();
  }catch(e){ weirProblem('takeEmailBounces', e); }
}

function emailFailReason(res){
  if(!res || res.offline || !res.status) return 'No connection to the office';
  const said = res.body && (res.body.error || res.body.message);
  return said ? String(said) : 'The email service refused it (' + res.status + ')';
}

async function sendCustomerEmail(toEmail, subject, message, customer, what){
  if(!toEmail){
    showToast('This customer has no email on file');
    return false;
  }
  try{
    const res = await sbFetch('/functions/v1/send-report', {
      method: 'POST',
      body: JSON.stringify({to: cleanEmailTo(toEmail) || toEmail, subject: subject, html: plainEmailHtml(message),
                            customerId: customer && customer.id || undefined, kind: ehKindFromWhat(what)})
    });
    if(res.ok) return true;
    recordEmailFailure(customer, what, toEmail, emailFailReason(res));
    showToast('Could not send \u2014 the office could not be reached. Try again in a moment.');
    return false;
  }catch(e){
    recordEmailFailure(customer, what, toEmail, 'No connection to the office');
    showToast('Could not send \u2014 the office could not be reached. Try again in a moment.');
    return false;
  }
}

function populateWorkCenterCustomerSelect(selectEl){
  const prevValue = selectEl.value;
  selectEl.innerHTML = '';
  const activeCustomers = customers.filter(c => c.active !== false && !c.oneTime);
  if(activeCustomers.length === 0){
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = 'Add a customer first';
    selectEl.appendChild(opt);
    return;
  }
  activeCustomers
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)))
    .forEach(c=>{
      const opt = document.createElement('option');
      opt.value = c.id;
      opt.textContent = c.name;
      selectEl.appendChild(opt);
    });
  if(prevValue && activeCustomers.some(c => c.id === prevValue)){
    selectEl.value = prevValue;
  }
}

function collectAllReports(){
  const out = [];
  customers.forEach(cust=>{
    historySections(cust).forEach(section=>{
      const list = lsGet(historyStorageKey(cust.id, section.type)) || [];
      list.forEach(r=>{
        out.push({
          id: cust.id + '|' + section.type + '|' + (r.id || r.date),
          kind: 'visit',
          customer: cust,
          bodyLabel: section.label,
          cfgType: section.type === 'spa' ? 'spa' : (section.type === 'pool' ? 'pool' : 'fountain'),
          reading: r,
          sortDate: r.date || ''
        });
      });
    });
  });

  // Quotes and work orders sit in the same timeline
  (workOrders || []).forEach(w=>{
    const cust = customers.find(x => x.id === w.customerId);
    if(!cust) return;
    out.push({
      id: 'wo|' + w.id,
      kind: 'workorder',
      customer: cust,
      bodyLabel: kindLabel(w.type || 'Work Order'),
      workOrder: w,
      reading: {date: w.date || w.createdAt},
      sortDate: w.date || w.createdAt || ''
    });
  });

  return out.sort((a,b)=> (b.sortDate || '').localeCompare(a.sortDate || ''));
}

// Kept for reference — the report list has no UI at the moment
function renderGlobalHistory(){
  const container = document.getElementById('globalHistList');
  const countEl = document.getElementById('globalHistCount');
  if(!container) return;

  const term = globalHistSearch.trim().toLowerCase();
  let all = collectAllReports();

  if(term){
    all = all.filter(x => [x.customer.name, x.customer.address, x.customer.phone, x.customer.email]
      .filter(Boolean).join(' ').toLowerCase().includes(term));
  }
  if(globalHistDate){
    all = all.filter(x => (x.reading.date || '').slice(0,10) === globalHistDate);
  }

  if(countEl) countEl.textContent = all.length
    ? all.length + (all.length === 1 ? ' report' : ' reports') : '';

  if(all.length === 0){
    container.innerHTML = emptyState(term || globalHistDate
      ? 'No reports match that search.'
      : 'No service reports logged yet.');
    return;
  }

  const PER = 20;
  const totalPages = Math.max(1, Math.ceil(all.length / PER));
  if(globalHistPage > totalPages) globalHistPage = totalPages;
  if(globalHistPage < 1) globalHistPage = 1;
  const start = (globalHistPage - 1) * PER;
  const pageRows = all.slice(start, start + PER);

  container.innerHTML = '';
  pageRows.forEach(entry=>{
    const isOpen = openGlobalHistIds.has(entry.id);
    const r = entry.reading;

    const card = document.createElement('div');
    card.style.cssText = 'border:1px solid var(--line);border-radius:12px;margin-bottom:10px;background:#fff;overflow:hidden;';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 14px;cursor:pointer;';
    head.addEventListener('click', ()=>{
      if(isOpen) openGlobalHistIds.delete(entry.id); else openGlobalHistIds.add(entry.id);
      renderGlobalHistory();
    });

    const left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;gap:10px;min-width:0;';
    const chev = document.createElement('span');
    chev.style.cssText = 'color:var(--muted);font-size:15px;flex-shrink:0;';
    chev.textContent = isOpen ? '\u2039' : '\u203A';
    const info = document.createElement('div');
    info.style.minWidth = '0';
    const tag = entry.kind === 'workorder'
      ? ' <span style="background:var(--teal-mid);color:#fff;font-size:9.5px;font-weight:700;padding:2px 6px;border-radius:5px;vertical-align:middle;margin-left:6px;">' +
        (entry.workOrder.type || 'WORK ORDER').toUpperCase() + '</span>'
      : '';
    info.innerHTML = '<div style="font-weight:600;font-size:15px;">' + displayName(entry.customer.name) + tag +
      '</div><div style="font-size:11.5px;color:var(--muted);">' + entry.bodyLabel +
      (r.isFilterClean ? ' · filter clean' : '') + (r.skipped ? ' · skipped' : '') + '</div>';
    left.appendChild(chev);
    left.appendChild(info);
    head.appendChild(left);

    const dateEl = document.createElement('span');
    dateEl.style.cssText = 'font-size:12.5px;color:var(--muted);flex-shrink:0;white-space:nowrap;';
    dateEl.textContent = fmtDate(r.date);
    head.appendChild(dateEl);
    card.appendChild(head);

    if(isOpen){
      const body = document.createElement('div');
      body.style.cssText = 'padding:12px 14px 14px;border-top:1px solid var(--line);';

      if(entry.kind === 'workorder'){
        const w = entry.workOrder;
        if((w.lineItems || []).length){
          const lbl = document.createElement('div');
          lbl.className = 'report-sec';
          lbl.textContent = 'Line items';
          body.appendChild(lbl);
          const t = document.createElement('table');
          t.className = 'report-table';
          w.lineItems.forEach(li=>{
            const qty = parseFloat(li.qty) || 0;
            const price = parseFloat(li.price) || 0;
            const tr = document.createElement('tr');
            tr.innerHTML = '<td>' + li.description + (qty > 1 ? '  ×' + qty : '') +
              '</td><td>$' + (qty * price).toFixed(2) + '</td>';
            t.appendChild(tr);
          });
          body.appendChild(t);
        }
        const tot = document.createElement('div');
        tot.style.cssText = 'display:flex;justify-content:space-between;margin-top:8px;';
        tot.innerHTML = '<span style="font-size:12.5px;font-weight:600;color:var(--muted);">Total</span>' +
          '<span style="font-family:\'JetBrains Mono\',monospace;font-size:16px;font-weight:700;color:var(--ink);">$' +
          (parseFloat(w.total) || 0).toFixed(2) + '</span>';
        body.appendChild(tot);
        if(w.notes){
          const lbl2 = document.createElement('div');
          lbl2.className = 'report-sec';
          lbl2.textContent = 'Notes';
          body.appendChild(lbl2);
          const n = document.createElement('div');
          n.className = 'report-notes';
          n.textContent = w.notes;
          body.appendChild(n);
        }
        card.appendChild(body);
        container.appendChild(card);
        return;
      }

      const chemList = chemListFor(entry.cfgType);
      const doseList = dosageListFor(entry.cfgType);

      const readings = chemList.filter(ch => {
        const v = r[ch.key];
        return v !== '' && v !== undefined && v !== null;
      });
      if(readings.length){
        const lbl = document.createElement('div');
        lbl.className = 'report-sec';
        lbl.textContent = 'Chemical readings';
        body.appendChild(lbl);
        const t = document.createElement('table');
        t.className = 'report-table';
        readings.forEach(ch=>{
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + ch.label + (ch.unit ? ' (' + ch.unit + ')' : '') + '</td><td>' + r[ch.key] + '</td>';
          t.appendChild(tr);
        });
        body.appendChild(t);
      }

      const used = doseList.filter(d=>{
        const v = r[d.key];
        return v !== '' && v !== undefined && v !== null && parseFloat(v) !== 0;
      });
      if(used.length){
        const lbl = document.createElement('div');
        lbl.className = 'report-sec';
        lbl.textContent = 'Chemicals Added';
        body.appendChild(lbl);
        const t = document.createElement('table');
        t.className = 'report-table';
        used.forEach(d=>{
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + d.label + '</td><td>' + r[d.key] + (d.unit ? ' ' + d.unit : '') + '</td>';
          t.appendChild(tr);
        });
        body.appendChild(t);
      }

      // Service performed (Oct 3): backwash, salt cell, and the pool's
      // after-photos buttons, as the app's report and the email list them
      const doneHere = [['filterBackwashed', 'Filter backwashed'], ['saltCellCleaned', 'Salt cell cleaned'],
        ['skimmerBasketEmptied', 'Skimmer basket emptied'], ['pumpBasketEmptied', 'Pump basket emptied'],
        ['poolSkimmed', 'Pool skimmed'], ['wallsBrushed', 'Walls brushed']].filter(([f]) => r[f]);
      if(doneHere.length){
        const lbl = document.createElement('div');
        lbl.className = 'report-sec';
        lbl.textContent = 'Service performed';
        body.appendChild(lbl);
        const t = document.createElement('table');
        t.className = 'report-table';
        doneHere.forEach(([, label])=>{
          const tr = document.createElement('tr');
          tr.innerHTML = '<td>' + label + '</td><td>Yes</td>';
          t.appendChild(tr);
        });
        body.appendChild(t);
      }

      repairsReportDom(r, body);

      if(r.notes){
        const lbl = document.createElement('div');
        lbl.className = 'report-sec';
        lbl.textContent = 'Service notes';
        body.appendChild(lbl);
        const n = document.createElement('div');
        n.className = 'report-notes';
        n.textContent = r.notes;
        body.appendChild(n);
      }

      if(r.beforePhoto || r.photo){
        const lbl = document.createElement('div');
        lbl.className = 'report-sec';
        lbl.textContent = 'Photos';
        body.appendChild(lbl);
        const wrap = document.createElement('div');
        wrap.className = 'report-photos';
        reportPhotoPairs(r).forEach(([t, data])=>{
          if(!data) return;
          const holder = document.createElement('div');
          const cap = document.createElement('div');
          cap.style.cssText = 'font-size:11px;color:var(--muted);margin-bottom:4px;text-align:center;';
          cap.textContent = t;
          const img = document.createElement('img');
          img.src = data;
          img.alt = t + ' photo';
          img.addEventListener('click', ()=> openHistoryPhotoModal(r, fmtDate(r.date)));
          holder.appendChild(cap);
          holder.appendChild(img);
          wrap.appendChild(holder);
        });
        body.appendChild(wrap);
      }

      card.appendChild(body);
    }

    container.appendChild(card);
  });

  if(totalPages > 1){
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);';
    for(let p = 1; p <= totalPages; p++){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      const cur = p === globalHistPage;
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;'
        + "font-family:'JetBrains Mono',monospace;"
        + (cur ? 'background:var(--teal-deep);color:#fff;border:1px solid var(--teal-deep);'
               : 'background:#fff;color:var(--ink);border:1px solid var(--line);');
      b.addEventListener('click', ()=>{ globalHistPage = p; renderGlobalHistory(); });
      pager.appendChild(b);
    }
    const info2 = document.createElement('div');
    info2.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info2.textContent = 'Showing ' + (start + 1) + '\u2013' + Math.min(start + PER, all.length) + ' of ' + all.length;
    pager.appendChild(info2);
    container.appendChild(pager);
  }
}

// Match a dosage label to a priced product, e.g. "Acid" -> "Muriatic acid"
function priceForDosage(label){
  const l = (label || '').trim().toLowerCase();
  if(!l) return null;
  const chems = productsServices.filter(p => (p.category || '') === 'chemicals');
  let hit = chems.find(p => (p.name || '').trim().toLowerCase() === l);
  if(!hit) hit = chems.find(p => (p.name || '').toLowerCase().includes(l));
  if(!hit) hit = chems.find(p => l.includes((p.name || '').toLowerCase()));
  if(!hit) return null;
  const price = parseFloat(hit.price);
  return isNaN(price) ? null : {price, product: hit};
}

// Everything logged for one customer inside the chosen month
function billingForCustomer(customer, ym){
  const out = {visits: [], total: 0, extraTotal: 0, extraCounts: {}};
  historySections(customer).forEach(section=>{
    const list = lsGet(historyStorageKey(customer.id, section.type)) || [];
    list.forEach(r=>{
      if(!(r.date || '').startsWith(ym)) return;
      const cfgType = section.type === 'spa' ? 'spa' : (section.type === 'pool' ? 'pool' : 'fountain');
      const chemList = chemListFor(cfgType);
      const doseList = dosageListFor(cfgType);

      const readings = chemList
        .map(ch => ({label: ch.label || ch.key, unit: ch.unit || '', value: r[ch.key]}))
        .filter(x => x.value !== '' && x.value !== undefined && x.value !== null);

      const products = [];
      doseList.forEach(d=>{
        const amt = parseFloat(r[d.key]);
        if(isNaN(amt) || amt === 0) return;
        const match = priceForDosage(d.label);
        const line = match ? amt * match.price : 0;
        const isExtra = !!(match && match.product && match.product.extraCharge);
        out.total += line;
        if(isExtra){
          out.extraTotal += line;
          const abbr = (match.product.abbr || '').trim() || match.product.name;
          out.extraCounts[abbr] = (out.extraCounts[abbr] || 0) + 1;
        }
        products.push({
          label: d.label, unit: d.unit || '', amount: amt,
          lineTotal: match ? line : null, isExtra,
          extraColor: isExtra ? extraColourOf(match.product) : null
        });
      });

      out.visits.push({
        date: r.date,
        body: section.label,
        readings,
        products,
        notes: r.notes || ''
      });
    });
  });
  out.visits.sort((a,b)=> (a.date || '').localeCompare(b.date || ''));
  return out;
}

function renderBilling(){
  const container = document.getElementById('billingList');
  const monthEl = document.getElementById('billingMonth');
  const countEl = document.getElementById('billingCount');
  if(!container) return;

  if(!billingMonthValue){
    const now = new Date();
    billingMonthValue = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  }
  if(monthEl && monthEl.value !== billingMonthValue) monthEl.value = billingMonthValue;

  const ym = billingMonthValue;

  // Keep the technician list in step with whoever exists
  const techSel = document.getElementById('billingTech');
  if(techSel){
    const prev = techSel.value;
    techSel.innerHTML = '<option value="">All technicians</option>';
    technicians.forEach(t=>{
      const o = document.createElement('option');
      o.value = t.id; o.textContent = t.name;
      techSel.appendChild(o);
    });
    techSel.value = technicians.some(t => t.id === prev) ? prev : '';
    billingTechId = techSel.value;
  }

  const term = billingSearchTerm.trim().toLowerCase();
  const rows = customers
    .filter(c => c.active !== false)
    .filter(c => !billingTechId || c.technicianId === billingTechId)
    .filter(c => !term || [c.name, c.address, c.phone, c.email]
      .filter(Boolean).join(' ').toLowerCase().includes(term))
    .map(c => ({customer: c, data: billingForCustomer(c, ym)}))
    .sort((a,b)=> sortKeyName(a.customer.name).localeCompare(sortKeyName(b.customer.name)));

  const grand = rows.reduce((sum, r)=> sum + (billingExtraOnly ? r.data.extraTotal : r.data.total), 0);
  const servicedCount = rows.filter(r => r.data.visits.length > 0).length;
  if(countEl) countEl.textContent = rows.length
    ? servicedCount + ' of ' + rows.length + ' serviced · $' + grand.toFixed(2)
      + (billingExtraOnly ? ' extra' : '')
    : '';

  if(rows.length === 0){
    container.innerHTML = emptyState(term
      ? 'No customers match "' + billingSearchTerm.trim() + '".'
      : 'No customers yet.');
    return;
  }

  const PER = 10;
  const totalPages = Math.max(1, Math.ceil(rows.length / PER));
  if(billingPage > totalPages) billingPage = totalPages;
  if(billingPage < 1) billingPage = 1;
  const start = (billingPage - 1) * PER;
  const pageRows = rows.slice(start, start + PER);

  container.innerHTML = '';
  pageRows.forEach(({customer, data})=>{
    const isOpen = openBillingIds.has(customer.id);

    const card = document.createElement('div');

    const head = document.createElement('div');
    head.className = 'cust-row';
    head.style.cursor = 'pointer';
    head.addEventListener('click', ()=>{
      if(isOpen) openBillingIds.delete(customer.id); else openBillingIds.add(customer.id);
      renderBilling();
    });

    const metaBits = [];
    metaBits.push(data.visits.length
      ? data.visits.length + (data.visits.length === 1 ? ' visit' : ' visits')
      : 'No visits this month');
    const techName = technicianNameById(customer.technicianId);
    if(techName) metaBits.push(techName);

    head.innerHTML = '<div class="cust-left"><div class="cust-avatar">' + initialOf(customer.name) +
      '</div><div class="cust-info"><div class="cust-name">' + displayName(customer.name) +
      '</div><div class="cust-meta">' + metaBits.join(' · ') + '</div></div></div>';

    const rightWrap = document.createElement('div');
    rightWrap.style.cssText = 'display:flex;align-items:center;gap:14px;flex-shrink:0;';

    if(billingExtraOnly){
      // Every extra-charge item, including ones at zero this month
      const tallyWrap = document.createElement('div');
      tallyWrap.style.cssText = 'display:flex;align-items:center;gap:10px;flex-wrap:nowrap;justify-content:flex-start;flex:0 0 auto;margin-right:20px;';
      productsServices
        .filter(p => p.extraCharge)
        .slice()
        .sort((a,b)=> ((a.abbr || a.name) || '').localeCompare((b.abbr || b.name) || ''))
        .forEach(p=>{
          const key = (p.abbr || '').trim() || p.name;
          const n = data.extraCounts[key] || 0;
          const chip = document.createElement('span');
          chip.title = p.name;
          // A badge in the item's own colour; grey at 0 (Oct 20)
          chip.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:700;white-space:nowrap;"
            + 'flex:0 0 auto;min-width:62px;box-sizing:border-box;text-align:center;padding:3px 7px;border-radius:6px;'
            + (n > 0 ? 'background:' + extraColourOf(p) + ';color:#fff;' : 'background:var(--surface-alt);color:var(--muted);');
          chip.textContent = key + ': ' + n;
          tallyWrap.appendChild(chip);
        });
      rightWrap.appendChild(tallyWrap);
    }

    const shown = billingExtraOnly ? data.extraTotal : data.total;
    const totalEl = document.createElement('span');
    totalEl.title = billingExtraOnly ? 'Extra charge items only' : 'All priced chemicals';
    totalEl.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:16px;font-weight:700;"
      + 'flex:0 0 96px;text-align:right;color:'
      + (shown > 0 ? (billingExtraOnly ? 'var(--gold)' : 'var(--ink)') : 'var(--muted)') + ';';
    totalEl.textContent = '$' + shown.toFixed(2);
    // Extra charges: the total on pale teal, as one colour for every item (Oct 20)
    if(billingExtraOnly){
      totalEl.style.color = shown > 0 ? 'var(--ink)' : 'var(--muted)';
      const inner = document.createElement('span');
      inner.style.cssText = 'background:var(--teal-pale);padding:5px 10px;border-radius:8px;';
      inner.textContent = totalEl.textContent;
      totalEl.textContent = '';
      totalEl.style.flex = '0 0 auto';
      totalEl.style.minWidth = '96px';
      totalEl.appendChild(inner);
    }
    rightWrap.appendChild(totalEl);

    const chev = document.createElement('div');
    chev.className = 'chev';
    chev.textContent = isOpen ? '\u2039' : '\u203A';
    rightWrap.appendChild(chev);

    head.appendChild(rightWrap);
    card.appendChild(head);

    if(isOpen){
      const body = document.createElement('div');
      body.style.cssText = 'padding:0 14px 14px;';
      if(data.visits.length === 0){
        const none = document.createElement('div');
        none.style.cssText = 'font-size:12.5px;color:var(--muted);padding:10px 0 4px;';
        none.textContent = 'Nothing logged for this customer that month.';
        body.appendChild(none);
      }
      data.visits.forEach(v=>{
        const vBlock = document.createElement('div');
        vBlock.style.cssText = 'padding:12px 0;border-bottom:1px solid var(--line);';

        const vHead = document.createElement('div');
        vHead.style.cssText = "display:table;font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:600;color:var(--ink);background:var(--teal-pale);text-transform:uppercase;letter-spacing:0.06em;padding:3px 8px;border-radius:6px;margin-bottom:8px;";
        vHead.textContent = fmtDate(v.date) + ' · ' + v.body;
        vBlock.appendChild(vHead);

        if(v.readings.length){
          const rt = document.createElement('table');
          rt.className = 'report-table';
          v.readings.forEach(x=>{
            const tr = document.createElement('tr');
            tr.innerHTML = '<td>' + x.label + (x.unit ? ' (' + x.unit + ')' : '') + '</td><td>' + x.value + '</td>';
            rt.appendChild(tr);
          });
          vBlock.appendChild(rt);
        }

        if(v.products.length){
          const pLabel = document.createElement('div');
          pLabel.style.cssText = 'font-size:11.5px;font-weight:600;color:var(--muted);margin:8px 0 4px;';
          pLabel.textContent = 'Chemicals Added';
          vBlock.appendChild(pLabel);
          const pt = document.createElement('table');
          pt.className = 'report-table';
          v.products.forEach(p=>{
            const tr = document.createElement('tr');
            const cost = p.lineTotal === null
              ? '<span style="color:var(--muted);font-size:11.5px;">no price set</span>'
              : '$' + p.lineTotal.toFixed(2);
            const extraTag = p.isExtra
              ? ' <span style="background:' + (p.extraColor || 'var(--gold)') + ';color:#fff;font-size:9px;font-weight:700;padding:1px 5px;border-radius:4px;vertical-align:middle;">EXTRA</span>'
              : '';
            tr.innerHTML = '<td>' + p.label + ' — ' + p.amount + (p.unit ? ' ' + p.unit : '') + extraTag + '</td><td>' + cost + '</td>';
            pt.appendChild(tr);
          });
          vBlock.appendChild(pt);
        }

        if(v.notes){
          const n = document.createElement('div');
          n.className = 'report-notes';
          n.style.marginTop = '8px';
          n.textContent = v.notes;
          vBlock.appendChild(n);
        }

        body.appendChild(vBlock);
      });
      card.appendChild(body);
    }

    container.appendChild(card);
  });

  if(totalPages > 1){
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);';
    for(let p = 1; p <= totalPages; p++){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      const cur = p === billingPage;
      b.dataset.billingPage = String(p);
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;'
        + "font-family:'JetBrains Mono',monospace;"
        + (cur ? 'background:var(--teal-deep);color:#fff;border:1px solid var(--teal-deep);'
               : 'background:#fff;color:var(--ink);border:1px solid var(--line);');
      b.addEventListener('click', ()=>{ billingPage = p; renderBilling(); });
      pager.appendChild(b);
    }

    // An arrow each side, so the pages can be stepped through
    const arrow = (text, to, title)=>{
      const a = document.createElement('button');
      a.type = 'button';
      a.textContent = text;
      a.title = title;
      const dead = to < 1 || to > totalPages;
      a.disabled = dead;
      a.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;font-size:15px;'
        + 'background:#fff;border:1px solid var(--line);'
        + (dead ? 'color:var(--line);cursor:default;' : 'color:var(--ink);cursor:pointer;');
      if(!dead) a.addEventListener('click', ()=>{ billingPage = to; renderBilling(); });
      return a;
    };
    pager.insertBefore(arrow('\u2039', billingPage - 1, 'Previous page'), pager.firstChild);
    pager.appendChild(arrow('\u203a', billingPage + 1, 'Next page'));
    const info = document.createElement('div');
    info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info.textContent = 'Showing ' + (start + 1) + '\u2013' + Math.min(start + PER, rows.length) + ' of ' + rows.length;
    pager.appendChild(info);
    container.appendChild(pager);
  }
}

function shiftBillingMonth(delta){
  const [y, m] = (billingMonthValue || '').split('-').map(Number);
  if(!y || !m) return;
  const d = new Date(y, m - 1 + delta, 1);
  billingMonthValue = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  billingPage = 1;
  openBillingIds.clear();
  renderBilling();
}

function ehKindFromWhat(what){
  const w = String(what || '');
  if(/report/i.test(w)) return 'report';
  if(/quote|estimate/i.test(w)) return 'quote';
  if(/work order/i.test(w)) return 'workorder';
  if(/filter clean/i.test(w)) return 'clean';
  if(/drain/i.test(w)) return 'drain';
  if(/on my way/i.test(w)) return 'onmyway';
  return 'email';
}

function ehWhen(iso){
  const d = new Date(iso);
  if(isNaN(d)) return '';
  return d.toLocaleString(undefined, {month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit'});
}

function ehMonthRange(ym){
  const [y, m] = String(ym || '').split('-').map(Number);
  return {from: new Date(y, m - 1, 1), to: new Date(y, m, 1)};
}

async function loadEmailHistory(ym){
  emailHistAsked++;
  const ask = emailHistAsked;
  const r = ehMonthRange(ym);
  const res = await sbFetch('/rest/v1/email_log?select=id,customer_id,to_address,subject,kind,status,reason,sent_at,delivered_at,opened_at,problem_at'
    + '&sent_at=gte.' + encodeURIComponent(r.from.toISOString()) + '&sent_at=lt.' + encodeURIComponent(r.to.toISOString())
    + '&order=sent_at.desc&limit=3000', {method: 'GET'});
  if(ask !== emailHistAsked) return;          // a newer month was asked for meanwhile
  if(res && res.ok && Array.isArray(res.body)){
    emailHistRows = res.body;
    emailHistLoadedFor = ym;
    emailHistError = '';
  } else {
    emailHistRows = null;
    emailHistLoadedFor = '';
    emailHistError = !res || res.offline || !res.status
      ? 'Could not load the emails — no connection to the office.'
      : 'Could not load the emails right now. Try again in a moment.';
  }
  renderEmailHistory();
}

function ehShownStatus(e){
  if(EH_SHOWN.includes(e.status)) return e.status;
  return e.opened_at ? 'viewed' : e.delivered_at ? 'delivered' : 'sent';
}

function emailHistEntries(ym){
  const out = (emailHistRows || []).map(e => ({
    key: 'e:' + e.id, id: e.id, customerId: e.customer_id || '', to: e.to_address || '',
    subject: e.subject || '', kind: EH_KINDS[e.kind] ? e.kind : 'email', status: ehShownStatus(e),
    reason: e.reason || '', at: e.sent_at, deliveredAt: e.delivered_at, openedAt: e.opened_at, problemAt: e.problem_at
  }));
  const r = ehMonthRange(ym);
  const fails = lsGet('emailFailures');
  if(fails && typeof fails === 'object'){
    Object.keys(fails).forEach(k=>{
      const f = fails[k];
      // Bounces and the like are already on the server's list
      if(!f || f.event || !(f.t >= r.from.getTime() && f.t < r.to.getTime())) return;
      out.push({key: 'f:' + k, id: '', customerId: f.customerId || '', to: f.to || '', subject: f.what || 'Email',
        kind: ehKindFromWhat(f.what), status: 'unsent', reason: f.reason || '', at: new Date(f.t).toISOString(), name: f.name || ''});
    });
  }
  return out;
}

function renderEmailHistory(){
  const container = document.getElementById('emailHistList');
  const countEl = document.getElementById('emailHistCount');
  if(!container) return;
  if(!emailHistMonthValue){
    const now = new Date();
    emailHistMonthValue = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0');
  }
  const monthEl = document.getElementById('emailHistMonth');
  if(monthEl && monthEl.value !== emailHistMonthValue) monthEl.value = emailHistMonthValue;
  const ym = emailHistMonthValue;

  if(emailHistLoadedFor !== ym){
    if(countEl) countEl.textContent = '';
    if(emailHistError){ container.innerHTML = emptyState(emailHistError); return; }
    container.innerHTML = emptyState('Loading emails…');
    return;
  }

  // One group per customer; an address with no customer is its own group
  const byCust = {};
  const label = v => String(v || '').replace(/[^A-Za-z0-9_-]/g, '_');
  emailHistEntries(ym).forEach(e=>{
    const to = String(e.to || '').trim().toLowerCase();
    const c = (customers || []).find(x => x && e.customerId && (String(x.id) === String(e.customerId) || label(x.id) === e.customerId))
      || (customers || []).find(x => x && to && String(x.email || '').trim().toLowerCase() === to);
    const key = c ? 'c:' + c.id : 'a:' + (to || e.name || '?');
    if(!byCust[key]) byCust[key] = {key: key, customer: c || null, name: c ? displayName(c.name) : (e.name || e.to || 'Unknown'),
      email: c ? (c.email || e.to) : e.to, emails: []};
    byCust[key].emails.push(e);
  });

  const term = emailHistTerm.trim().toLowerCase();
  const groups = Object.values(byCust).map(g=>{
    g.shown = g.emails.filter(e => (!emailHistKindValue || e.kind === emailHistKindValue)
      && (!emailHistStatusValue || e.status === emailHistStatusValue))
      .sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return g;
  }).filter(g => g.shown.length)
    .filter(g => !term || [g.name, g.email, g.customer && g.customer.name, g.customer && g.customer.address, g.customer && g.customer.phone]
      .filter(Boolean).join(' ').toLowerCase().includes(term))
    .sort((a, b) => String(a.name).toLowerCase().localeCompare(String(b.name).toLowerCase()));

  const total = groups.reduce((n, g) => n + g.shown.length, 0);
  if(countEl) countEl.textContent = total ? total + (total === 1 ? ' email' : ' emails') : '';

  if(!groups.length){
    const filtered = term || emailHistKindValue || emailHistStatusValue;
    container.innerHTML = emptyState(term ? 'No customers match "' + escapeSyncText(emailHistTerm.trim()) + '".'
      : filtered ? 'No emails like that this month.' : 'No emails sent this month.');
    return;
  }

  const PER = 10;
  const totalPages = Math.max(1, Math.ceil(groups.length / PER));
  if(emailHistPage > totalPages) emailHistPage = totalPages;
  if(emailHistPage < 1) emailHistPage = 1;
  const start = (emailHistPage - 1) * PER;

  container.innerHTML = '';
  groups.slice(start, start + PER).forEach(g=>{
    const isOpen = openEmailHistKeys.has(g.key);
    const wrap = document.createElement('div');
    const head = document.createElement('div');
    head.className = 'cust-row';
    head.style.cursor = 'pointer';
    head.addEventListener('click', ()=>{
      // One customer open at a time (Dec 7): opening one closes whoever was open
      openEmailHistKeys.clear();
      if(!isOpen) openEmailHistKeys.add(g.key);
      renderEmailHistory();
    });
    const meta = [g.shown.length + (g.shown.length === 1 ? ' email' : ' emails'), g.email].filter(Boolean);
    head.innerHTML = '<div class="cust-left"><div class="cust-avatar"></div><div class="cust-info"><div class="cust-name"></div>'
      + '<div class="cust-meta"></div></div></div>';
    head.querySelector('.cust-avatar').textContent = initialOf(g.name);
    head.querySelector('.cust-name').textContent = g.name;
    head.querySelector('.cust-meta').textContent = meta.join(' · ');
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:14px;flex-shrink:0;';
    // A problem shows on the row, so it's seen without opening the customer
    const bad = g.shown.filter(e => EH_PROBLEM[e.status]);
    const unsent = g.shown.filter(e => e.status === 'unsent');
    if(bad.length || unsent.length){
      const note = document.createElement('span');
      note.style.cssText = 'font-size:11.5px;font-weight:700;white-space:nowrap;color:' + (bad.length ? 'var(--rust)' : 'var(--muted)') + ';';
      note.textContent = bad.length
        ? (bad.length === 1 ? '1 ' + EH_PROBLEM[bad[0].status] : bad.length + ' problems')
        : unsent.length + ' not sent';
      right.appendChild(note);
    }
    const chev = document.createElement('div');
    chev.className = 'chev';
    chev.textContent = isOpen ? '‹' : '›';
    right.appendChild(chev);
    head.appendChild(right);
    wrap.appendChild(head);

    if(isOpen){
      const body = document.createElement('div');
      body.style.cssText = 'padding:0 14px 14px;';
      g.shown.forEach(e=>{
        const row = document.createElement('div');
        row.className = 'eh-row';
        const k = EH_KINDS[e.kind] || EH_KINDS.email;
        const when = e.status === 'viewed' && e.openedAt ? 'Opened ' + ehWhen(e.openedAt)
          : e.status === 'delivered' && e.deliveredAt ? 'Delivered ' + ehWhen(e.deliveredAt)
          : EH_PROBLEM[e.status] ? (e.reason || ehWhen(e.problemAt || e.at))
          : e.status === 'unsent' ? (e.reason || 'Didn’t go out')
          : 'Sent ' + ehWhen(e.at);
        row.innerHTML = '<span class="eh-date"></span><span class="eh-kind"><span class="eh-tag"></span></span>'
          + '<span class="eh-subj"></span><span class="eh-when"></span><span class="eh-st"></span>';
        row.querySelector('.eh-date').textContent = fmtDate(e.at);
        const tag = row.querySelector('.eh-tag');
        tag.textContent = k[0];
        tag.style.background = k[1]; tag.style.color = k[2];
        row.querySelector('.eh-subj').textContent = e.subject;
        row.querySelector('.eh-subj').title = e.subject;
        row.querySelector('.eh-when').textContent = when;
        row.querySelector('.eh-when').title = when;
        const st = row.querySelector('.eh-st');
        st.textContent = EH_STATUS[e.status];
        st.classList.add(e.status);
        row.addEventListener('click', ev=>{ ev.stopPropagation(); openEmailHistItem(e, g); });
        body.appendChild(row);
      });
      wrap.appendChild(body);
    }
    container.appendChild(wrap);
  });

  if(totalPages > 1){
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);';
    const pageBtn = (text, to, cur, title)=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = text;
      if(title) b.title = title;
      const dead = to < 1 || to > totalPages;
      b.disabled = dead;
      if(typeof text === 'number') b.dataset.emailHistPage = String(to);
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;font-size:' + (typeof text === 'number' ? '13px;font-weight:600;font-family:\'JetBrains Mono\',monospace;' : '15px;')
        + (cur ? 'background:var(--teal-deep);color:#fff;border:1px solid var(--teal-deep);cursor:pointer;'
          : 'background:#fff;border:1px solid var(--line);' + (dead ? 'color:var(--line);cursor:default;' : 'color:var(--ink);cursor:pointer;'));
      // Changing page starts fresh: nothing stays open from the page you left (Dec 7)
      if(!dead) b.addEventListener('click', ()=>{ emailHistPage = to; openEmailHistKeys.clear(); renderEmailHistory(); });
      return b;
    };
    pager.appendChild(pageBtn('‹', emailHistPage - 1, false, 'Previous page'));
    for(let p = 1; p <= totalPages; p++) pager.appendChild(pageBtn(p, p, p === emailHistPage));
    pager.appendChild(pageBtn('›', emailHistPage + 1, false, 'Next page'));
    const info = document.createElement('div');
    info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info.textContent = 'Showing ' + (start + 1) + '–' + Math.min(start + PER, groups.length) + ' of ' + groups.length;
    pager.appendChild(info);
    container.appendChild(pager);
  }
}

// One email, as the customer got it. Photos point at their kept copies.
async function openEmailHistItem(e, g){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:640px;width:100%;max-height:88vh;display:flex;flex-direction:column;">'
    + '<div style="display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px;">'
    + '<div style="min-width:0;"><h3 style="font-size:16px;margin:0 0 3px;" data-subj></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0;" data-sub></p></div>'
    + '<span class="eh-st" data-st></span></div>'
    + '<div data-body style="flex:1;min-height:200px;overflow:auto;border:1px solid var(--line);border-radius:10px;background:#F4F6F5;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close style="flex:1;">Close</button></div></div>';
  document.body.appendChild(overlay);
  overlay.querySelector('[data-subj]').textContent = e.subject;
  overlay.querySelector('[data-sub]').textContent = [g.name, e.to, (e.status === 'unsent' ? '' : 'Sent ') + ehWhen(e.at)].filter(Boolean).join(' · ');
  const st = overlay.querySelector('[data-st]');
  st.textContent = EH_STATUS[e.status]; st.classList.add(e.status);
  overlay.querySelector('[data-close]').addEventListener('click', ()=> overlay.remove());
  const box = overlay.querySelector('[data-body]');
  const say = text=>{
    box.innerHTML = '<p style="font-size:13.5px;color:var(--muted);margin:0;padding:24px 18px;text-align:center;"></p>';
    box.firstChild.textContent = text;
  };
  if(!e.id){ say('This email didn’t go out' + (e.reason ? ' — ' + e.reason : '') + ', so there’s nothing to show.'); return; }
  say('Loading the email…');
  const res = await sbFetch('/rest/v1/email_log?select=html&id=eq.' + encodeURIComponent(e.id), {method: 'GET'});
  if(!overlay.isConnected) return;
  const html = res && res.ok && Array.isArray(res.body) && res.body[0] ? res.body[0].html : '';
  if(!html){ say(res && res.ok ? 'This email wasn’t kept, so it can’t be shown.' : 'Could not load the email — no connection to the office.'); return; }
  box.innerHTML = '';
  const frame = document.createElement('iframe');
  // Shown as it was, but nothing in it can run
  frame.setAttribute('sandbox', 'allow-popups allow-popups-to-escape-sandbox');
  frame.style.cssText = 'display:block;width:100%;height:62vh;border:none;background:#F4F6F5;';
  // A quote's Approve / Decline / Download only show (Oct 20)
  frame.srcdoc = quoteHtmlForLook(html).replace(/<a /gi, '<a target="_blank" ');
  box.appendChild(frame);
}

// Which section of History / Billing is showing
function setHistoryPane(which){
  historyPane = which === 'email' ? 'email' : 'service';
  document.querySelectorAll('#historyTypeControl .history-type-btn').forEach(b => b.classList.toggle('active', b.dataset.hist === historyPane));
  const svc = document.getElementById('wcBillingSection');
  const em = document.getElementById('emailHistorySection');
  if(svc) svc.style.display = historyPane === 'service' ? '' : 'none';
  if(em) em.style.display = historyPane === 'email' ? '' : 'none';
  if(historyPane === 'email'){
    renderEmailHistory();
    loadEmailHistory(emailHistMonthValue || (()=>{ const n = new Date(); return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0'); })());
  }
}

function shiftEmailHistMonth(delta){
  const [y, m] = (emailHistMonthValue || '').split('-').map(Number);
  if(!y || !m) return;
  const d = new Date(y, m - 1 + delta, 1);
  emailHistMonthValue = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  emailHistPage = 1;
  openEmailHistKeys.clear();
  renderEmailHistory();
  loadEmailHistory(emailHistMonthValue);
}

function saveFilterGroups(){
  lsSet('filterGroups', filterGroups);
  // Someone taken out of a scheduled group comes off the technician's route
  // too (Oct 10): their filter clean for it, unless it's already done
  try{
    const all = lsGet('scheduledFilterCleans') || [];
    const keep = all.filter(sc=>{
      if(!sc || sc.status === 'done' || !sc.groupId) return true;
      const g = filterGroups.find(x => x.id === sc.groupId);
      return !g || (g.customerIds || []).indexOf(sc.customerId) !== -1;
    });
    if(keep.length !== all.length) lsSet('scheduledFilterCleans', keep);
  }catch(e){ weirProblem('saveFilterGroups', e); }
  try{ fgSyncScheduled(); }catch(e){ weirProblem('saveFilterGroups', e); }
  // Customers on their own (Oct 14): once the last one is taken off, the day's
  // holder goes too, and with it any of its cleans still on the route
  const empty = filterGroups.filter(g => g && g.solo && !(g.customerIds || []).length);
  if(empty.length){
    const gone = new Set(empty.map(g => g.id));
    try{ lsSet('scheduledFilterCleans', (lsGet('scheduledFilterCleans') || []).filter(sc => !(sc && gone.has(sc.groupId) && sc.status !== 'done'))); }catch(e){ weirProblem('saveFilterGroups', e); }
    filterGroups = filterGroups.filter(g => !gone.has(g.id));
    lsSet('filterGroups', filterGroups);
  }
}

// The day's holder for customers added on their own (Oct 14), made when first needed
function fgSoloFor(iso){
  let g = filterGroups.find(x => x && x.solo && x.date === iso);
  if(!g){
    g = {id: 'fgs_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), name: 'Customers on their own', solo: true,
         date: iso, technicianId: '', customerIds: [], photoRequired: true, emailCustomer: true};
    filterGroups.push(g);
  }
  return g;
}

// Pick customers to add to a day on their own (Oct 14): search, tick, add
function fcPickCustomersForDay(iso, after){
  const nice = new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const onDay = new Set();
  filterGroups.forEach(g => { if(g && g.date === iso) (g.customerIds || []).forEach(id => onDay.add(id)); });
  const all = customers.filter(c => c && !c.deleted && !c.oneTime && c.active !== false && !onDay.has(c.id))
    .slice().sort((a, b) => String(displayName(a.name)).localeCompare(String(displayName(b.name)), undefined, {sensitivity: 'base', numeric: true}));
  if(!all.length){ showToast('Everyone is on this day already'); return; }
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:440px;width:100%;max-height:80vh;display:flex;flex-direction:column;text-align:left;';
  box.innerHTML = '<h3 style="font-size:15px;margin:0 0 4px;"></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 8px;">Tick the customers. They go on this day on their own, not in a group.</p>'
    + '<input type="text" data-search placeholder="Search customers" autocomplete="off" style="margin:0 0 6px;">'
    + '<div data-list style="flex:1;overflow-y:auto;"></div>'
    + '<div class="field" id="fcpRpHost" style="display:none;margin:10px 0 0;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-primary" data-go style="flex:1;">Add to this day</button><button type="button" class="btn btn-ghost" data-cancel style="width:auto;">Cancel</button></div>';
  box.querySelector('h3').textContent = 'Add a customer to ' + nice;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const listEl = box.querySelector('[data-list]');
  const search = box.querySelector('[data-search]');
  const go = box.querySelector('[data-go]');
  const picked = new Set();
  // Who does this one (Dec 7): their own technician to start, changeable per row
  const chosenTech = {};
  const upd = ()=>{ go.textContent = picked.size > 1 ? 'Add ' + picked.size + ' customers to this day' : 'Add to this day'; };
  // Where in the route (Nov 2): the work order and task picker, for one customer;
  // with more than one, each goes under its own customer
  const ownTech = id => chosenTech[id] !== undefined ? chosenTech[id]
    : String((customers.find(x => x && x.id === id) || {}).technicianId || '');
  const rp = makeRoutePlace({host: 'fcpRpHost', active: ()=> true, date: ()=> iso,
    techIds: ()=> Array.from(new Set(Array.from(picked).map(ownTech).filter(Boolean))),
    customerIds: ()=> Array.from(picked),
    label: ()=> 'Filter clean' + (picked.size === 1 ? ' \u00b7 ' + displayName((customers.find(x => x && x.id === Array.from(picked)[0]) || {}).name || '') : ''),
    stopsFor: (t, d)=> twRouteFor(t, d).list, techName: id => twTechName(id), nameOf: c => displayName(c.name || '')});
  function drawList(){
    const term = search.value.trim().toLowerCase();
    listEl.innerHTML = '';
    const shown = all.filter(c => !term || [c.name, c.address, c.phone, c.email].some(v => String(v || '').toLowerCase().indexOf(term) !== -1));
    if(!shown.length) listEl.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:8px 2px;">Nobody matches.</div>';
    const addR = jobNameOnlyRow(search.value, (name, keep)=>{ const c = addNameOnlyCustomer(name, keep); all.push(c); picked.add(c.id); search.value = ''; drawList(); rp.refresh(); }, 'padding:8px 2px;cursor:pointer;border-top:1px solid var(--line);font-size:13px;');
    if(addR) listEl.insertBefore(addR, listEl.firstChild);
    shown.slice(0, 200).forEach(c=>{
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 2px;border-top:1px solid var(--line);font-size:13px;cursor:pointer;margin:0;text-transform:none;letter-spacing:0;font-weight:500;color:var(--ink);';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.style.cssText = 'width:auto;margin:0;';
      cb.checked = picked.has(c.id);
      cb.addEventListener('change', ()=>{ if(cb.checked) picked.add(c.id); else picked.delete(c.id); upd(); rp.refresh(); });
      const nm = document.createElement('b'); nm.textContent = displayName(c.name);
      nm.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      // Changeable right here, starting on whoever the customer already has
      const tech = document.createElement('select');
      tech.dataset.rowTech = c.id;
      tech.style.cssText = 'margin-left:auto;flex:0 0 auto;width:auto;max-width:152px;padding:3px 22px 3px 8px;'
        + 'font-size:12px;height:auto;border-radius:7px;color:var(--ink);background-position:right 6px center;';
      const opt = (v, t)=>{ const o = document.createElement('option'); o.value = v; o.textContent = t; tech.appendChild(o); };
      opt('', 'No technician');
      technicians.slice().sort((x, y) => String(x.name || '').localeCompare(String(y.name || ''), undefined, {sensitivity: 'base'}))
        .forEach(t => { if(t && t.id) opt(String(t.id), t.name || 'Technician'); });
      const startTech = chosenTech[c.id] !== undefined ? chosenTech[c.id] : String(c.technicianId || '');
      tech.value = startTech;
      if(tech.value !== startTech) tech.value = '';
      tech.title = 'Who does this filter clean';
      tech.addEventListener('click', ev => ev.preventDefault());   // the row is a label: don't tick on a press here
      tech.addEventListener('change', ()=>{
        chosenTech[c.id] = tech.value;
        if(!picked.has(c.id)){ picked.add(c.id); cb.checked = true; upd(); }
        rp.refresh();
      });
      row.appendChild(cb); row.appendChild(nm); row.appendChild(tech);
      listEl.appendChild(row);
    });
    upd();
  }
  search.addEventListener('input', drawList);
  drawList();
  setTimeout(()=> search.focus(), 0);
  box.querySelector('[data-cancel]').addEventListener('click', ()=> overlay.remove());
  go.addEventListener('click', ()=>{
    if(!picked.size){ showToast('Tick a customer first'); return; }
    const place = rp.value();
    overlay.remove();
    const g = fgSoloFor(iso);
    // Straight to the app (Nov 2), as + Single filter clean does
    const wasSent = !!g.finalized;
    g.custPlace = g.custPlace || {};
    g.custTech = g.custTech || {};
    picked.forEach(id=>{
      if((g.customerIds || []).indexOf(id) === -1) g.customerIds.push(id);
      if(typeof place === 'string') g.custPlace[id] = place; else delete g.custPlace[id];
      if(g.custHold) delete g.custHold[id];
      // Who was chosen on the row (Dec 7). Left on their own technician, nothing
      // is recorded, so a later change to the customer still follows through.
      const want = chosenTech[id];
      const own = String((customers.find(x => x && x.id === id) || {}).technicianId || '');
      if(want !== undefined && want !== own) g.custTech[id] = want; else delete g.custTech[id];
    });
    if(!wasSent){
      // Anyone already on that day's list but not sent yet stays as they were
      g.custHold = g.custHold || {};
      (g.customerIds || []).forEach(id=>{ if(!picked.has(id)) g.custHold[id] = true; });
      scheduleFilterGroup(g);
    }
    if(after) after();   // saves, and puts each one on its technician's route
    const noTech = Array.from(picked).filter(id => !ownTech(id));
    showToast(noTech.length ? (noTech.length === 1 ? displayName((customers.find(x => x && x.id === noTech[0]) || {}).name || 'A customer') + ' has' : noTech.length + ' customers have') + ' no technician, so ' + (noTech.length === 1 ? 'it isn\u2019t' : 'they aren\u2019t') + ' in the app yet'
      : picked.size === 1 ? 'Added to the route for ' + nice : picked.size + ' customers added to the route for ' + nice);
  });
}

// Customers on their own, not in a group, straight from the Filter cleans tab:
// who, the day, the technician (each customer's own to start), Photo required
// and Email the customer. Add to route puts them on that day's "on their own"
// list, the same one the Calendar's + Filter clean customer uses, and sends
// them to the app.
function openSingleFilterClean(){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.id = 'sfcBox';
  box.style.cssText = 'max-width:440px;width:100%;max-height:88vh;overflow-y:auto;text-align:left;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 4px;">Single filter clean</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">For customers on their own, not in a group.</p>'
    + '<div class="field" style="position:relative;"><label>Customers</label><div data-chips style="display:flex;flex-wrap:wrap;gap:6px;"></div>'
    + '<input type="text" id="sfcSearch" placeholder="Start typing a name\u2026" autocomplete="off">'
    + '<div data-sug style="display:none;position:absolute;left:0;right:0;z-index:40;background:#fff;border:1px solid var(--line);border-radius:10px;margin-top:4px;box-shadow:0 4px 14px rgba(15,46,46,0.14);max-height:240px;overflow-y:auto;"></div></div>'
    + '<div style="display:flex;gap:10px;">'
    + '<div class="field" style="flex:1;min-width:0;"><label>Date</label><input type="date" id="sfcDate"></div>'
    + '<div class="field" style="flex:1;min-width:0;"><label>Technician</label><select id="sfcTech"></select></div></div>'
    + '<label style="display:flex;width:fit-content;align-items:center;gap:8px;font-size:13.5px;font-weight:500;text-transform:none;letter-spacing:0;color:var(--ink);margin:2px 0 8px;cursor:pointer;"><input type="checkbox" id="sfcPhoto" checked style="width:auto;margin:0;"> Photo required</label>'
    + '<label style="display:flex;width:fit-content;align-items:center;gap:8px;font-size:13.5px;font-weight:500;text-transform:none;letter-spacing:0;color:var(--ink);margin:0 0 16px;cursor:pointer;"><input type="checkbox" id="sfcEmail" checked style="width:auto;margin:0;"> Email the customer</label>'
    + '<div class="btn-row" style="flex-wrap:nowrap;"><button type="button" class="btn btn-primary" data-go style="flex:1 1 0;">Add to route</button>'
    + '<button type="button" class="btn btn-ghost" data-cancel style="flex:1 1 0;">Cancel</button></div>';
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  box.querySelector('[data-cancel]').addEventListener('click', close);
  const picked = [];
  const chips = box.querySelector('[data-chips]');
  const search = box.querySelector('#sfcSearch');
  const sug = box.querySelector('[data-sug]');
  const techSel = box.querySelector('#sfcTech');
  const addOpt = (v, t)=>{ const o = document.createElement('option'); o.value = v; o.textContent = t; techSel.appendChild(o); };
  addOpt('', 'Each customer\u2019s own');
  technicians.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
    .forEach(t => { if(t && t.id) addOpt(String(t.id), t.name || 'Technician'); });
  function drawChips(){
    chips.innerHTML = '';
    chips.style.marginBottom = picked.length ? '8px' : '0';
    picked.forEach(id=>{
      const c = customers.find(x => x && x.id === id);
      if(!c) return;
      const chip = document.createElement('span');
      chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;background:var(--teal-pale);color:var(--ink);font-size:12.5px;font-weight:600;padding:5px 9px;border-radius:8px;';
      chip.textContent = displayName(c.name);
      const x = document.createElement('button');
      // A bin, since this takes the customer off the clean (Dec 7)
      x.type = 'button';
      x.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true" style="width:13px;height:13px;display:block;">'
      + '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
      x.title = 'Take ' + displayName(c.name) + ' off this clean';
      x.setAttribute('aria-label', x.title);
      x.style.cssText = 'border:0;background:none;padding:0 2px;display:inline-flex;align-items:center;line-height:1;cursor:pointer;color:var(--rust);';
      x.addEventListener('click', ()=>{ picked.splice(picked.indexOf(id), 1); drawChips(); });
      chip.appendChild(x);
      chips.appendChild(chip);
    });
  }
  function drawSug(){
    const term = search.value.trim().toLowerCase();
    sug.innerHTML = '';
    if(!term){ sug.style.display = 'none'; return; }
    const list = customers.filter(c => c && !c.deleted && !c.oneTime && c.active !== false && picked.indexOf(c.id) === -1
      && [c.name, c.address, c.phone, c.email].some(v => String(v || '').toLowerCase().indexOf(term) !== -1)).slice(0, 12);
    const addRow = ()=>{
      const r = jobNameOnlyRow(search.value, (name, keep)=>{ const c = addNameOnlyCustomer(name, keep); picked.push(c.id); search.value = ''; drawSug(); drawChips(); });
      if(r) sug.appendChild(r);
    };
    if(!list.length){ sug.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:9px 12px;">Nobody matches.</div>'; addRow(); sug.style.display = 'block'; return; }
    list.forEach(c=>{
      const row = document.createElement('div');
      row.className = 'press-row';
      row.style.cssText = 'padding:8px 12px;cursor:pointer;border-top:1px solid var(--line);font-size:13px;';
      row.innerHTML = '<div style="font-weight:600;"></div><div style="font-size:11.5px;color:var(--muted);"></div>';
      row.children[0].textContent = displayName(c.name);
      row.children[1].textContent = (c.address || 'No address on file') + ' \u00b7 ' + (technicianNameById(c.technicianId) || 'No technician');
      row.addEventListener('mousedown', e=>{ e.preventDefault(); picked.push(c.id); search.value = ''; drawSug(); drawChips(); });
      sug.appendChild(row);
    });
    addRow();
    sug.style.display = 'block';
  }
  search.addEventListener('input', drawSug);
  search.addEventListener('focus', drawSug);
  search.addEventListener('blur', ()=> setTimeout(()=>{ sug.style.display = 'none'; }, 150));
  setTimeout(()=> search.focus(), 0);
  box.querySelector('[data-go]').addEventListener('click', ()=>{
    const dateEl = box.querySelector('#sfcDate');
    const iso = dateEl.value;
    const tech = techSel.value;
    const noTech = !tech ? picked.filter(id => !((customers.find(x => x && x.id === id) || {}).technicianId)) : [];
    if(!jobHasAll(box, [
      [!picked.length, search, 'Add a customer.'],
      [!iso, dateEl, 'Set a date first.'],
      [!!noTech.length, techSel, (noTech.length === 1 ? displayName((customers.find(x => x.id === noTech[0]) || {}).name || '') + ' has' : 'Some have') + ' no technician of their own. Choose one.']
    ])) return;
    // Someone typed in by name goes to the technician chosen, so their phone has them
    { let ch = false; picked.forEach(id=>{ const c = customers.find(x => x && x.id === id); if(c && c.nameOnly && !c.technicianId && tech){ c.technicianId = String(tech); ch = true; } }); if(ch) saveCustomers(); }
    const g = fgSoloFor(iso);
    const wasSent = !!g.finalized;
    g.custTech = g.custTech || {}; g.custPhoto = g.custPhoto || {}; g.custEmail = g.custEmail || {};
    const photo = box.querySelector('#sfcPhoto').checked, email = box.querySelector('#sfcEmail').checked;
    picked.forEach(id=>{
      if((g.customerIds || []).indexOf(id) === -1) g.customerIds.push(id);
      const own = String((customers.find(x => x && x.id === id) || {}).technicianId || '');
      if(tech && tech !== own) g.custTech[id] = tech; else delete g.custTech[id];
      g.custPhoto[id] = photo;
      g.custEmail[id] = email;
      if(g.custHold) delete g.custHold[id];
    });
    if(!wasSent){
      // Anyone already on that day's list but not sent yet stays as they were
      g.custHold = g.custHold || {};
      (g.customerIds || []).forEach(id=>{ if(picked.indexOf(id) === -1) g.custHold[id] = true; });
      scheduleFilterGroup(g);
    }
    saveFilterGroups();   // puts each one on its technician's route, with its own photo and email
    close();
    try{ renderFilterGroups(); }catch(e){ weirProblem('openSingleFilterClean', e); }
    try{ wcalRefresh(); }catch(e){ weirProblem('openSingleFilterClean', e); }
    const nice = new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
    showToast(picked.length === 1
      ? displayName((customers.find(x => x.id === picked[0]) || {}).name || '') + '\u2019s filter clean added to the route for ' + nice
      : picked.length + ' filter cleans added to the route for ' + nice);
  });
}

// The address the business sends from. Nothing can be emailed until it is set.
function accountEmail(){
  return (lsGet('accountEmail') || '').trim();
}

function companyName(){
  const n = (lsGet('companyName') || '').trim();
  return n || 'Your pool service';
}

function loadBroadcastTemplates(){
  // {company} is filled in here rather than baked into the templates, so a
  // company name entered later still reaches messages written before it.
  const fill = (t)=> Object.assign({}, t, {
    subject: String(t.subject || '').split('{company}').join(companyName()),
    body: String(t.body || '').split('{company}').join(companyName())
  });

  const saved = lsGet('broadcastTemplates');
  // Saved with the old spelling (before Nov 1): read as Uncategorized
  if(Array.isArray(saved)) saved.forEach(t=>{ if(t && t.category === 'Uncategorised') t.category = 'Uncategorized'; });
  if(Array.isArray(saved) && saved.length) return saved.map(t=>{
    // Every wording this one has shipped with, not just the first (Dec 7): a
    // template rewritten more than once left later copies stuck on the old text
    const olds = t ? OLD_BROADCAST_DEFAULTS.filter(o => o.id === t.id) : [];
    const now = t && DEFAULT_BROADCAST_TEMPLATES.find(o => o.id === t.id);
    // Compared after {company} is filled, so a copy saved with the name in it still matches
    const mine = t ? fill(t) : null;
    if(now && olds.some(was => mine.body === fill(was).body && mine.subject === fill(was).subject))
      return fill(Object.assign({}, t, {subject: now.subject, body: now.body}));
    return fill(t);
  });
  return DEFAULT_BROADCAST_TEMPLATES.map(fill);
}

function saveBroadcastTemplates(list){
  lsSet('broadcastTemplates', list);
}

// Categories the user made themselves. Kept separately so one can exist while
// empty — otherwise a new category would vanish until a template used it.
function loadBroadcastCategories(){
  const saved = lsGet('broadcastCategories');
  return Array.isArray(saved) ? saved.map(c => c === 'Uncategorised' ? 'Uncategorized' : c) : [];
}

function saveBroadcastCategories(list){
  lsSet('broadcastCategories', list);
}

function broadcastCategories(list){
  const out = ['All'];
  // Ones in use
  list.forEach(t=>{
    const cat = (t.category || 'Uncategorized').trim() || 'Uncategorized';
    if(out.indexOf(cat) === -1) out.push(cat);
  });
  // Ones created but not yet used
  loadBroadcastCategories().forEach(cat=>{
    if(cat && out.indexOf(cat) === -1) out.push(cat);
  });
  return out;
}

function broadcastCandidates(){
  // Inactive customers only when that filter is on (Oct 26)
  const inactive = bfOn('cust', 'inactive');
  return customers
    .filter(c => c && !c.deleted && (inactive ? c.active === false : c.active !== false) && (c.email || '').trim())
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)));
}

function broadcastRecipients(){
  return broadcastCandidates()
    .filter(c => broadcastPicked.has(c.id))
    // Each of a customer's emails on its own, even two typed on one line (Oct 20)
    .flatMap(c => customerEmailList(c))
    .filter(Boolean)
    // one address each, even if two customers share one
    .filter((e, i, arr) => arr.indexOf(e) === i);
}

// Who the list shows: the search, then the technician and day chosen (Oct 19).
// Select all ticks just these; anyone ticked already stays ticked.
function broadcastShown(){
  const q = (document.getElementById('wcRecipientSearch').value || '').trim().toLowerCase();
  const tech = (document.getElementById('wcRecipientTech') || {}).value || '';
  const day = (document.getElementById('wcRecipientDay') || {}).value || '';
  return broadcastCandidates()
    .filter(c => !q || (c.name || '').toLowerCase().includes(q) || (c.email || '').toLowerCase().includes(q))
    .filter(c => !tech || String(c.technicianId || '') === tech)
    .filter(c => !day || customerServicedOn(c, day))
    .filter(bfMatches);
}

            // cities typed in, any of them
function bfOn(sec, key){ return !!(bfPicked[sec] && bfPicked[sec].has(key)); }

function bfAny(){ return bfCities.length > 0 || Object.keys(bfPicked).some(k => bfPicked[k].size); }

function bfClear(){ Object.keys(bfPicked).forEach(k => delete bfPicked[k]); bfCities = []; }

function bfDaysAgo(n){ const d = new Date(); d.setDate(d.getDate() - n); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

function bfLocalDay(t){ const d = new Date(t); return isNaN(d) ? '' : new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

function bfHasPoolBody(c){ try{ return pdBodies(c).length > 0; }catch(e){ return c.hasPool !== false; } }

function bfLastFilterClean(c){
  let last = '';
  (lsGet('scheduledFilterCleans') || []).forEach(f=>{
    if(!f || f.customerId !== c.id || f.status !== 'done') return;
    const d = bfLocalDay(f.doneAt || f.date);
    if(d > last) last = d;
  });
  return last;
}

function bfCityOf(c){
  if(c.city) return String(c.city).trim();
  // "123 Main St, Buckeye, AZ 85326": the part after the street
  const parts = String(c.address || '').split(',').map(x => x.trim()).filter(Boolean);
  return parts.length >= 2 ? parts[1].replace(/\s+\d{5}(-\d{4})?$/, '').replace(/\s+[A-Z]{2}$/, '').trim() : '';
}

function bfInCity(c, city){
  const want = String(city || '').trim().toLowerCase();
  if(!want) return false;
  return bfCityOf(c).toLowerCase() === want
    || [c.city, c.address].some(v => String(v || '').toLowerCase().indexOf(want) !== -1);
}

// Every filter: [section, key, label, test]
function bfDefs(){
  const groups = (filterGroups || []).filter(g => g && !g.solo && (g.customerIds || []).length);
  const inGroup = c => groups.some(g => (g.customerIds || []).indexOf(c.id) !== -1);
  const today = pdToday();
  const fc6 = pdAddMonths(today, -6);
  const salt = c => (c.equipment || []).some(e => e && /salt/i.test(String(e.chlorinationChoice || e.type || '') + ' ' + String(e.model || '')));
  const gallons = c => { try{ const z = waterBodySize(c, 'pool'); const n = parseFloat(String((z && z.amount) || '').replace(/[^0-9.]/g, '')); return isNaN(n) ? 0 : n; }catch(e){ return 0; } };
  const quoteWaiting = c => (workOrders || []).some(w => w && w.customerId === c.id && w.type === 'Quote' && w.status !== 'draft' && !w.approved && !w.denied && !w.expired);
  const recentWo = c => (lsGet('scheduledWorkOrders') || []).some(j => j && j.customerId === c.id && j.date >= bfDaysAgo(30) && j.date <= today);
  const recentSkip = c => (lsGet('skippedVisits:' + c.id) || []).some(sk => sk && String(sk.date || '') >= bfDaysAgo(30));
  const added = c => { const m = String(c.createdAt || '').slice(0, 10) || ((/^cust_(\d{12,})/.exec(String(c.id)) || [])[1] ? bfLocalDay(Number(/^cust_(\d{12,})/.exec(String(c.id))[1])) : ''); return !!m && m >= bfDaysAgo(30); };
  const out = [];
  groups.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
    .forEach(g => out.push(['group', 'g:' + g.id, g.name || 'Group', c => (g.customerIds || []).indexOf(c.id) !== -1]));
  out.push(['group', 'none', 'In no group', c => !inGroup(c)]);
  out.push(['drain', 'overdue', 'Overdue', c => !c.drainsSelf && bfHasPoolBody(c) && pdBucket(c) === 'overdue']);
  out.push(['drain', 'soon', 'Due in the next 6 months', c => { if(c.drainsSelf || !bfHasPoolBody(c)) return false; const d = pdDue(c); return !!d && d >= today && d <= pdAddMonths(today, 6); }]);
  out.push(['drain', 'never', 'Never drained on record', c => !c.drainsSelf && bfHasPoolBody(c) && !pdDue(c)]);
  out.push(['drain', 'sched', 'Drain already scheduled', c => { try{ return pdIsScheduled(c); }catch(e){ return false; } }]);
  out.push(['fc', 'old', 'Not cleaned in 6+ months', c => { const l = bfLastFilterClean(c); return !l || l < fc6; }]);
  out.push(['fc', 'parts', 'Parts still needed', c => { try{ return filterReplacementsList().some(f => f && f.customerId === c.id); }catch(e){ return false; } }]);
  out.push(['equip', 'spa', 'Has a spa', c => !!c.hasSpa]);
  out.push(['equip', 'salt', 'Salt cell', salt]);
  out.push(['equip', 'big', 'Pool 20,000+ gallons', c => gallons(c) >= 20000]);
  out.push(['equip', 'dog', 'Has a dog', c => (c.dogs || []).some(d => d && (d.name || d.breed))]);
  out.push(['jobs', 'quote', 'Estimate waiting on an answer', quoteWaiting]);
  out.push(['jobs', 'wo', 'Work order in the last 30 days', recentWo]);
  out.push(['jobs', 'skip', 'Skipped a service in the last 30 days', recentSkip]);
  out.push(['cust', 'new', 'Added in the last 30 days', added]);
  out.push(['cust', 'noday', 'No service day yet', c => !c.day]);
  out.push(['cust', 'inactive', 'Inactive customers', c => c.active === false]);
  return out;
}

function bfMatches(c){
  if(!bfAny()) return true;
  const defs = bfDefs();
  for(const [sec] of BF_SECTIONS){
    const on = bfPicked[sec];
    if(!on || !on.size) continue;
    // Inactive only widens who's listed; it isn't a test of its own
    const keys = Array.from(on).filter(k => !(sec === 'cust' && k === 'inactive'));
    if(!keys.length) continue;
    if(!keys.some(k => { const d = defs.find(x => x[0] === sec && x[1] === k); return d && d[3](c); })) return false;
  }
  if(bfCities.length && !bfCities.some(city => bfInCity(c, city))) return false;
  return true;
}

// What a row says on the right while a drain filter is on
function bfRowNote(c){
  const drain = bfPicked.drain && bfPicked.drain.size;
  if(!drain) return '';
  if(c.drainsSelf) return 'Drains it themselves';
  const d = pdDue(c);
  return d ? 'Drain due ' + pdDate(d) : 'Never drained on record';
}

function bfLabel(sec, key){ const d = bfDefs().find(x => x[0] === sec && x[1] === key); return d ? d[2] : key; }

function bfShortLabel(sec, key){
  const l = bfLabel(sec, key);
  return sec === 'drain' && key !== 'sched' ? 'Drain ' + l.charAt(0).toLowerCase() + l.slice(1) : l;
}

function bfRefresh(){
  const btn = document.getElementById('wcRecipientFilter');
  const n = Object.keys(bfPicked).reduce((t, k) => t + bfPicked[k].size, 0) + bfCities.length;
  if(btn) btn.innerHTML = 'Filter' + (n ? ' <span style="background:var(--teal-deep);color:#fff;border-radius:999px;font-size:11px;padding:1px 7px;">' + n + '</span>' : '');
  const chips = document.getElementById('wcRecipientChips');
  if(chips){
    chips.innerHTML = '';
    const add = (text, remove)=>{
      const ch = document.createElement('span');
      ch.style.cssText = 'display:inline-flex;align-items:center;gap:6px;background:var(--teal-pale);color:var(--ink);font-size:12.5px;font-weight:600;padding:5px 9px;border-radius:8px;';
      ch.textContent = text;
      const x = document.createElement('button');
      x.type = 'button'; x.textContent = '\u00d7'; x.setAttribute('aria-label', 'Remove ' + text);
      x.style.cssText = 'border:none;background:none;color:var(--rust);cursor:pointer;font-size:14px;line-height:1;padding:0;width:auto;';
      x.addEventListener('click', ()=>{ remove(); bfChanged(); });
      ch.appendChild(x);
      chips.appendChild(ch);
    };
    BF_SECTIONS.forEach(([sec])=> (bfPicked[sec] ? Array.from(bfPicked[sec]) : []).forEach(k => add(bfShortLabel(sec, k), ()=> bfPicked[sec].delete(k))));
    bfCities.forEach(city => add('City: ' + city, ()=>{ bfCities = bfCities.filter(x => x !== city); }));
    if(n){
      const clr = document.createElement('span');
      clr.textContent = 'Clear all';
      clr.style.cssText = 'font-size:12px;font-weight:600;color:var(--ink);text-decoration:underline;cursor:pointer;margin-left:4px;';
      clr.addEventListener('click', ()=>{ bfClear(); bfChanged(); });
      chips.appendChild(clr);
    }
    chips.style.display = n ? 'flex' : 'none';
  }
}

function bfChanged(){
  bfRefresh();
  renderRecipientPicker();
  updateBroadcastCount();
  const p = document.getElementById('wcRecipientFilterPanel');
  if(p) bfDrawPanel(p);
}

function bfDrawPanel(panel){
  const defs = bfDefs();
  // Counts out of everyone with an email (active, or inactive for that one)
  const pool = customers.filter(c => c && !c.deleted && (c.email || '').trim());
  const active = pool.filter(c => c.active !== false);
  panel.innerHTML = '';
  const cols = document.createElement('div');
  cols.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px 22px;';
  BF_SECTIONS.forEach(([sec, title])=>{
    const list = defs.filter(d => d[0] === sec);
    if(!list.length) return;
    const box = document.createElement('div');
    box.innerHTML = '<div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin:0 0 8px;color:var(--ink);background:var(--teal-pale);display:inline-block;padding:3px 8px;border-radius:6px;"></div>';
    box.firstChild.textContent = title;
    list.forEach(([s, key, label, test])=>{
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;font-size:13.5px;padding:4px 0;cursor:pointer;font-weight:500;text-transform:none;letter-spacing:0;color:var(--ink);margin:0;';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = bfOn(s, key); cb.style.cssText = 'width:auto;margin:0;';
      cb.addEventListener('change', ()=>{
        bfPicked[s] = bfPicked[s] || new Set();
        if(cb.checked) bfPicked[s].add(key); else bfPicked[s].delete(key);
        bfChanged();
      });
      row.appendChild(cb);
      const t = document.createElement('span'); t.textContent = label; t.style.flex = '1'; row.appendChild(t);
      const n = document.createElement('span');
      n.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:11.5px;color:var(--muted);";
      n.textContent = String((key === 'inactive' ? pool : active).filter(test).length);
      row.appendChild(n);
      box.appendChild(row);
    });
    cols.appendChild(box);
  });
  // City: type any city; each one added becomes a chip
  const cityBox = document.createElement('div');
  cityBox.innerHTML = '<div style="font-size:11.5px;font-weight:700;text-transform:uppercase;letter-spacing:.06em;margin:0 0 8px;color:var(--ink);background:var(--teal-pale);display:inline-block;padding:3px 8px;border-radius:6px;">City</div>'
    + '<div style="display:flex;gap:6px;"><input type="text" list="bfCityList" placeholder="Type a city" style="flex:1;min-width:0;padding:7px 10px;font-size:13.5px;"><button type="button" class="btn btn-ghost" style="width:auto;padding:6px 12px;font-size:12.5px;">Add</button></div>'
    + '<datalist id="bfCityList"></datalist><div data-cities style="font-size:12px;color:var(--muted);margin-top:6px;"></div>';
  const cities = {};
  active.forEach(c => { const k = bfCityOf(c); if(k) cities[k] = (cities[k] || 0) + 1; });
  const dl = cityBox.querySelector('datalist');
  Object.keys(cities).sort().forEach(k => { const o = document.createElement('option'); o.value = k; dl.appendChild(o); });
  const cin = cityBox.querySelector('input');
  cin.setAttribute('autocomplete', 'weir-search');
  const addCity = ()=>{
    const v = cin.value.trim();
    if(!v) return;
    if(!bfCities.some(x => x.toLowerCase() === v.toLowerCase())) bfCities.push(v);
    cin.value = '';
    bfChanged();
  };
  cityBox.querySelector('button').addEventListener('click', addCity);
  cin.addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); addCity(); } });
  cityBox.querySelector('[data-cities]').textContent = bfCities.length
    ? bfCities.map(x => x + ' \u00b7 ' + active.filter(c => bfInCity(c, x)).length).join(', ')
    : 'Searches each customer\u2019s city and address.';
  cols.appendChild(cityBox);
  panel.appendChild(cols);
  const foot = document.createElement('div');
  foot.style.cssText = 'display:flex;align-items:center;gap:10px;border-top:1px solid var(--line);margin-top:14px;padding-top:12px;font-size:12.5px;color:var(--muted);flex-wrap:wrap;';
  const shown = broadcastShown();
  foot.innerHTML = '<span></span>';
  foot.firstChild.textContent = shown.length + (shown.length === 1 ? ' customer matches' : ' customers match');
  if(bfAny()){
    const clr = document.createElement('span');
    clr.textContent = 'Clear all';
    clr.style.cssText = 'font-size:12px;font-weight:600;color:var(--ink);text-decoration:underline;cursor:pointer;';
    clr.addEventListener('click', ()=>{ bfClear(); bfChanged(); });
    foot.appendChild(clr);
  }
  const done = document.createElement('button');
  done.type = 'button'; done.className = 'btn btn-primary'; done.textContent = 'Done';
  done.style.cssText = 'width:auto;padding:7px 16px;font-size:12.5px;margin-left:auto;';
  done.addEventListener('click', bfClosePanel);
  foot.appendChild(done);
  panel.appendChild(foot);
}

function bfClosePanel(){
  const p = document.getElementById('wcRecipientFilterPanel');
  if(p) p.remove();
  document.removeEventListener('mousedown', bfOutside, true);
}

function bfOutside(e){
  const p = document.getElementById('wcRecipientFilterPanel');
  const wrap = document.getElementById('wcRecipientFilterWrap');
  if(p && !p.contains(e.target) && !(wrap && wrap.contains(e.target))) bfClosePanel();
}

function bfOpenPanel(){
  if(document.getElementById('wcRecipientFilterPanel')){ bfClosePanel(); return; }
  const wrap = document.getElementById('wcRecipientFilterWrap');
  const panel = document.createElement('div');
  panel.id = 'wcRecipientFilterPanel';
  panel.style.cssText = 'position:absolute;top:calc(100% + 6px);right:0;width:min(760px,90vw);background:#fff;border:1px solid var(--line);border-radius:14px;box-shadow:0 12px 32px rgba(14,74,77,.18);padding:16px;z-index:60;text-align:left;max-height:70vh;overflow-y:auto;';
  wrap.appendChild(panel);
  bfDrawPanel(panel);
  // Keep it on the screen
  const r = panel.getBoundingClientRect();
  if(r.left < 8){ panel.style.right = 'auto'; panel.style.left = '0'; }
  setTimeout(()=> document.addEventListener('mousedown', bfOutside, true), 0);
}

// Select all reads Unselect all once everyone shown is ticked (Oct 20)
function syncRecipientAll(shown){
  const b = document.getElementById('wcRecipientAll');
  if(!b) return;
  shown = shown || broadcastShown();
  b.textContent = shown.length && shown.every(c => broadcastPicked.has(c.id)) ? 'Unselect all' : 'Select all';
}

function fillRecipientTechMenu(){
  const sel = document.getElementById('wcRecipientTech');
  if(!sel) return;
  const keep = sel.value;
  sel.innerHTML = '<option value="">All technicians</option>';
  technicians.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
    .forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name || 'Technician'; sel.appendChild(o); });
  sel.value = technicians.some(t => String(t.id) === keep) ? keep : '';
}

function renderRecipientPicker(){
  const box = document.getElementById('wcRecipientList');
  if(!box) return;
  fillRecipientTechMenu();
  const shown = broadcastShown();
  syncRecipientAll(shown);

  box.innerHTML = '';
  if(shown.length === 0){
    box.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:10px 0;">No matches.</div>';
    return;
  }

  shown.forEach(cust=>{
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:8px 0;'
      + 'border-bottom:1px solid var(--line);font-size:13.5px;cursor:pointer;';

    const box2 = document.createElement('input');
    box2.type = 'checkbox';
    box2.checked = broadcastPicked.has(cust.id);
    box2.style.margin = '0';
    box2.addEventListener('change', ()=>{
      if(box2.checked) broadcastPicked.add(cust.id); else broadcastPicked.delete(cust.id);
      updateBroadcastCount();
      syncRecipientAll();
    });
    row.appendChild(box2);

    const name = document.createElement('span');
    name.style.flex = '1';
    nameWithAddress(name, cust);
    row.appendChild(name);

    const em = document.createElement('span');
    em.style.cssText = 'font-size:11px;color:var(--muted);flex-shrink:0;'
      + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:180px;';
    em.textContent = cust.email;
    row.appendChild(em);
    // Why they're listed, while a drain filter is on (Oct 26)
    const why = bfRowNote(cust);
    if(why){
      const w = document.createElement('span');
      w.style.cssText = 'font-size:11.5px;color:var(--muted);flex-shrink:0;white-space:nowrap;';
      w.textContent = why;
      row.appendChild(w);
    }

    box.appendChild(row);
  });
}

function applyBroadcastAudience(){
  renderRecipientPicker();
  updateBroadcastCount();
}

function updateBroadcastCount(){
  const picked = broadcastCandidates().filter(c => broadcastPicked.has(c.id)).length;
  const total = broadcastCandidates().length;
  const withoutEmail = customers.filter(c => c.active !== false && !(c.email || '').trim()).length;
  const countEl = document.getElementById('wcBroadcastCount');
  if(!countEl) return;

  countEl.textContent = picked
    ? picked + ' of ' + total + ' selected'
      + (withoutEmail ? '  \u00b7  ' + withoutEmail + (withoutEmail === 1 ? ' has' : ' have') + ' no email on file' : '')
    : 'Nobody selected yet \u2014 tick customers below, or use Select all';
}

function loadBroadcastIntoForm(t){
  document.getElementById('wcBroadcastSubject').value = t ? t.subject : '';
  document.getElementById('wcBroadcastBody').value = t ? t.body : '';
  broadcastSelectedId = t ? t.id : null;
  document.getElementById('wcBroadcastSave').style.display = t ? 'none' : 'inline-flex';
  document.getElementById('wcBroadcastUpdate').style.display = t ? 'inline-flex' : 'none';
  document.getElementById('wcBroadcastDelete').style.display = t ? 'inline-flex' : 'none';
}

async function addBroadcastCategory(){
  const name = await promptDialog('Name the new category', 'e.g. Green Pools');
  if(!name || !name.trim()) return;
  const clean = name.trim();

  const existing = broadcastCategories(loadBroadcastTemplates());
  if(existing.indexOf(clean) !== -1){
    broadcastCategory = clean;
    renderBroadcast();
    showToast('"' + clean + '" already exists');
    return;
  }

  const own = loadBroadcastCategories();
  own.push(clean);
  saveBroadcastCategories(own);
  broadcastCategory = clean;
  renderBroadcast();
  showToast('"' + clean + '" added');
}

// Rename moves every template in that category too, so nothing is orphaned
async function manageBroadcastCategory(cat){
  const templates = loadBroadcastTemplates();
  const inUse = templates.filter(t => (t.category || 'Uncategorized') === cat).length;

  const rename = await confirmDialog(
    '"' + cat + '"' + (inUse ? ' holds ' + inUse + ' template' + (inUse === 1 ? '' : 's') + '.' : ' is empty.')
    + '\n\nRename it, or remove it? Removing leaves its templates in place under Uncategorized.',
    'Rename');

  if(rename){
    const name = await promptDialog('New name for "' + cat + '"', cat);
    if(!name || !name.trim()) return;
    const clean = name.trim();

    templates.forEach(t=>{
      if((t.category || 'Uncategorized') === cat) t.category = clean;
    });
    saveBroadcastTemplates(templates);

    const own = loadBroadcastCategories().map(x => x === cat ? clean : x);
    saveBroadcastCategories(own.filter((x,i,a)=> a.indexOf(x) === i));

    if(broadcastCategory === cat) broadcastCategory = clean;
    renderBroadcast();
    showToast('Renamed to "' + clean + '"');
    return;
  }

  const remove = await confirmDialog(
    'Remove the "' + cat + '" category?'
    + (inUse ? ' Its ' + inUse + ' template' + (inUse === 1 ? '' : 's') + ' will move to Uncategorized.' : ''),
    'Remove');
  if(!remove) return;

  templates.forEach(t=>{
    if((t.category || 'Uncategorized') === cat) t.category = 'Uncategorized';
  });
  saveBroadcastTemplates(templates);
  saveBroadcastCategories(loadBroadcastCategories().filter(x => x !== cat));

  if(broadcastCategory === cat) broadcastCategory = 'All';
  renderBroadcast();
  showToast('"' + cat + '" removed');
}

// Edit categories (Oct 10): pick a category, tick the templates that belong in
// it. Ticking moves a template in; unticking moves it to Uncategorized.
function openEditBroadcastCategories(startCat){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:480px;width:100%;max-height:86vh;display:flex;flex-direction:column;';
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=>{ overlay.remove(); renderBroadcast(); };
  let pick = startCat;
  const small = (text, extra) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn btn-ghost';
    b.style.cssText = 'width:auto;flex:0 0 auto;padding:4px 10px;font-size:11.5px;' + (extra || '');
    b.textContent = text;
    return b;
  };
  let drawn = false;
  function draw(){
    // The page under the window follows each change, so a click outside to
    // close it leaves nothing stale
    if(drawn){ try{ renderBroadcast(); }catch(e){} }
    drawn = true;
    const templates = loadBroadcastTemplates();
    const cats = broadcastCategories(templates).filter(c => c !== 'All');
    if(!pick || cats.indexOf(pick) === -1) pick = cats[0] || '';
    box.innerHTML = '<h3 style="font-size:16px;margin:0 0 4px;">Edit categories</h3>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">Pick a category, then tick the templates that belong in it.</p>';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:6px;flex-wrap:wrap;margin-bottom:12px;';
    cats.forEach(c=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn ' + (c === pick ? 'btn-primary' : 'btn-ghost');
      b.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;';
      b.textContent = c;
      b.addEventListener('click', ()=>{ pick = c; draw(); });
      row.appendChild(b);
    });
    const add = document.createElement('button');
    add.type = 'button'; add.className = 'btn btn-ghost';
    add.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;font-weight:700;';
    add.textContent = '+'; add.title = 'Add a category';
    add.addEventListener('click', async ()=>{
      const name = await promptDialog('Name the new category', 'e.g. Green Pools');
      if(!name || !name.trim()) return;
      const clean = name.trim();
      if(broadcastCategories(loadBroadcastTemplates()).indexOf(clean) === -1){
        const own = loadBroadcastCategories(); own.push(clean); saveBroadcastCategories(own);
      }
      pick = clean;
      draw();
    });
    row.appendChild(add);
    box.appendChild(row);
    if(!pick){
      box.insertAdjacentHTML('beforeend', '<div style="font-size:12.5px;color:var(--muted);margin-bottom:12px;">No categories yet \u2014 press + to add one.</div>');
    } else {
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:6px;';
      const title = document.createElement('div');
      title.style.cssText = 'font-size:13px;font-weight:700;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      title.textContent = 'Templates in ' + pick;
      head.appendChild(title);
      const ren = small('Rename', 'margin-left:auto;');
      ren.addEventListener('click', async ()=>{
        const name = await promptDialog('New name for "' + pick + '"', pick, pick, 'Save');
        if(!name || !name.trim() || name.trim() === pick) return;
        const clean = name.trim();
        const list = loadBroadcastTemplates();
        list.forEach(t => { if((t.category || 'Uncategorized') === pick) t.category = clean; });
        saveBroadcastTemplates(list);
        saveBroadcastCategories(loadBroadcastCategories().map(x => x === pick ? clean : x).filter((x, i, a) => a.indexOf(x) === i));
        if(broadcastCategory === pick) broadcastCategory = clean;
        pick = clean;
        draw();
      });
      head.appendChild(ren);
      const rm = small('Remove', 'color:var(--rust);border-color:#EFC9BC;');
      rm.addEventListener('click', async ()=>{
        const n = loadBroadcastTemplates().filter(t => (t.category || 'Uncategorized') === pick).length;
        const ok = await confirmDialog('Remove the "' + pick + '" category?' + (n ? ' Its ' + n + (n === 1 ? ' template moves' : ' templates move') + ' to Uncategorized.' : ''), 'Remove');
        if(!ok) return;
        const list = loadBroadcastTemplates();
        list.forEach(t => { if((t.category || 'Uncategorized') === pick) t.category = 'Uncategorized'; });
        saveBroadcastTemplates(list);
        saveBroadcastCategories(loadBroadcastCategories().filter(x => x !== pick));
        if(broadcastCategory === pick) broadcastCategory = 'All';
        pick = '';
        draw();
      });
      head.appendChild(rm);
      box.appendChild(head);
      const listEl = document.createElement('div');
      listEl.style.cssText = 'border:1px solid var(--line);border-radius:10px;padding:2px 10px;overflow-y:auto;flex:1;min-height:0;';
      if(!templates.length) listEl.innerHTML = '<div style="padding:10px 0;font-size:12.5px;color:var(--muted);">No templates yet.</div>';
      templates.forEach(t=>{
        const cat = t.category || 'Uncategorized';
        const lab = document.createElement('label');
        lab.className = 'pick-row';
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = cat === pick;
        cb.style.cssText = 'width:auto;margin:0;';
        cb.addEventListener('change', ()=>{
          const list = loadBroadcastTemplates();
          const it = list.find(x => x.id === t.id);
          if(!it) return;
          it.category = cb.checked ? pick : 'Uncategorized';
          saveBroadcastTemplates(list);
          draw();
        });
        lab.appendChild(cb);
        const nm = document.createElement('span');
        nm.style.flex = '1';
        nm.textContent = t.name;
        lab.appendChild(nm);
        if(cat !== pick){
          const where = document.createElement('span');
          where.style.cssText = 'font-size:11.5px;color:var(--muted);';
          where.textContent = 'in ' + cat;
          lab.appendChild(where);
        }
        listEl.appendChild(lab);
      });
      box.appendChild(listEl);
    }
    const foot = document.createElement('div');
    foot.className = 'btn-row';
    foot.style.marginTop = '14px';
    const done = document.createElement('button');
    done.type = 'button'; done.className = 'btn btn-primary';
    done.style.flex = '1';
    done.textContent = 'Done';
    done.addEventListener('click', close);
    foot.appendChild(done);
    box.appendChild(foot);
  }
  draw();
}

// One hover-to-delete treatment, used everywhere something is removable, so
// the behaviour is the same wherever it appears. The x sits on the right and
// only shows on hover, so a resting row is never cluttered with them.
function attachHoverDelete(el, title, onDelete){
  el.style.position = 'relative';
  // The words sit in the middle; on hover they slide left and the × shows in
  // the space they leave. The button's width never changes (Oct 3).
  const baseLeft = parseFloat(el.style.paddingLeft) || 13;
  const room = 13;                                   // what the × needs
  const centred = (baseLeft + baseLeft + room) / 2;
  el.style.paddingLeft = centred + 'px';
  el.style.paddingRight = centred + 'px';
  el.style.transition = (el.style.transition ? el.style.transition + ',' : '') + 'padding .12s ease';
  el.title = title;

  // A drawn ×, centred in its own 16px square, so it sits exactly in the
  // middle of the button's height (Oct 2: the typed × sat low)
  const x = document.createElement('span');
  x.innerHTML = '<svg viewBox="0 0 10 10" aria-hidden="true" style="width:9px;height:9px;display:block;">'
    + '<path d="M1.5 1.5 8.5 8.5M8.5 1.5 1.5 8.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" fill="none"/></svg>';
  x.style.cssText = 'position:absolute;right:6px;top:50%;transform:translateY(-50%);'
    + 'width:16px;height:16px;display:flex;align-items:center;justify-content:center;'
    + 'opacity:0;transition:opacity .12s ease;color:var(--rust);cursor:pointer;';
  el.appendChild(x);

  el.addEventListener('mouseenter', ()=>{
    x.style.opacity = '1';
    el.style.paddingLeft = baseLeft + 'px'; el.style.paddingRight = (baseLeft + room) + 'px';
  });
  el.addEventListener('mouseleave', ()=>{
    x.style.opacity = '0';
    el.style.paddingLeft = centred + 'px'; el.style.paddingRight = centred + 'px';
  });

  x.addEventListener('click', (e)=>{
    e.stopPropagation();
    onDelete();
  });

  return x;
}

function renderBroadcast(){
  const list = loadBroadcastTemplates();

  // Categories
  const catBox = document.getElementById('wcBroadcastCategories');
  if(catBox){
    catBox.innerHTML = '';
    broadcastCategories(list).forEach(cat=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.className = cat === broadcastCategory ? 'btn btn-primary' : 'btn btn-ghost';
      b.style.cssText = 'width:auto;padding:7px 13px;font-size:12.5px;';
      b.textContent = cat;
      b.addEventListener('click', ()=>{ broadcastCategory = cat; renderBroadcast(); });
      if(cat !== 'All'){
        attachHoverDelete(b, 'Rename or remove "' + cat + '"',
          ()=> manageBroadcastCategory(cat));
      }
      catBox.appendChild(b);
    });

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-ghost';
    addBtn.style.cssText = 'width:auto;padding:7px 13px;font-size:12.5px;';
    addBtn.textContent = '+';
    addBtn.title = 'Add a category';
    addBtn.style.fontWeight = '700';
    addBtn.addEventListener('click', addBroadcastCategory);
    catBox.appendChild(addBtn);

    // Edit, at the far right of the row (Oct 10): which templates go in which category
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-ghost';
    editBtn.style.cssText = 'width:auto;padding:7px 13px;font-size:12.5px;margin-left:auto;';
    editBtn.textContent = 'Edit';
    editBtn.title = 'Put templates into categories';
    editBtn.addEventListener('click', ()=> openEditBroadcastCategories());
    catBox.appendChild(editBtn);
  }

  // Templates in the chosen category
  const box = document.getElementById('wcBroadcastTemplates');
  if(box){
    box.innerHTML = '';
    const shown = list.filter(t => broadcastCategory === 'All'
      || (t.category || 'Uncategorized') === broadcastCategory);

    if(shown.length === 0){
      const none = document.createElement('span');
      none.style.cssText = 'font-size:12.5px;color:var(--muted);';
      none.textContent = 'No templates in this category yet.';
      box.appendChild(none);
    }

    shown.forEach(t=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.className = t.id === broadcastSelectedId ? 'btn btn-primary' : 'btn btn-ghost';
      b.style.cssText = 'width:auto;padding:7px 13px;font-size:12.5px;';
      b.textContent = t.name;
      b.addEventListener('click', ()=>{
        loadBroadcastIntoForm(t);
        renderBroadcast();
      });
      attachHoverDelete(b, 'Delete "' + t.name + '"', async ()=>{
        const ok = await confirmDialog('Delete the "' + t.name + '" template? This cannot be undone.', 'Delete');
        if(!ok) return;
        saveBroadcastTemplates(loadBroadcastTemplates().filter(x => x.id !== t.id));
        if(broadcastSelectedId === t.id) loadBroadcastIntoForm(null);
        renderBroadcast();
        showToast('"' + t.name + '" deleted');
      });
      box.appendChild(b);
    });

    // Starts a fresh message ready to be saved as a new template
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn btn-ghost';
    add.title = 'Start a new template';
    add.style.cssText = 'width:auto;padding:7px 13px;font-size:12.5px;font-weight:700;';
    add.textContent = '+';
    add.addEventListener('click', ()=>{ loadBroadcastIntoForm(null); renderBroadcast(); });
    box.appendChild(add);
  }

  // Open on the storm warning the first time
  if(!box || !box.dataset.started){
    if(box) box.dataset.started = 'true';
    const first = list.find(t => t.id === 'bt_storm') || list[0];
    if(first){
      loadBroadcastIntoForm(first);
      // Drawn again so the storm warning's button shows chosen (Oct 2)
      box.querySelectorAll('button').forEach(b=>{
        if(b.firstChild && b.firstChild.nodeType === 3 && b.firstChild.textContent === first.name){
          b.className = 'btn btn-primary';
        }
      });
    }
  }

  applyBroadcastAudience();
}

function askNewTemplateDetails(){
  return new Promise(resolve=>{
    const cats = broadcastCategories(loadBroadcastTemplates()).filter(c => c !== 'All');
    let cat = broadcastCategory && broadcastCategory !== 'All' && cats.indexOf(broadcastCategory) !== -1 ? broadcastCategory : (cats[0] || '');
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = '<div class="confirm-box" style="max-width:440px;width:100%;">'
      + '<h3 style="font-size:16px;margin:0 0 12px;">Save as a new template</h3>'
      + '<label for="ntName" style="font-size:12.5px;font-weight:600;">Name</label>'
      + '<input id="ntName" placeholder="e.g. Green pool notice" style="margin:4px 0 14px;">'
      + '<div style="font-size:12.5px;font-weight:600;margin-bottom:6px;">Category</div>'
      + '<div data-cats style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:8px;"></div>'
      + '<div data-new style="display:none;gap:8px;margin-bottom:8px;"><input data-newname placeholder="New category name" style="flex:1;min-width:0;">'
      + '<button type="button" class="btn btn-ghost" data-newadd style="width:auto;flex:0 0 auto;padding:7px 14px;">Add</button></div>'
      + '<div data-warn style="display:none;font-size:12.5px;font-weight:600;color:var(--rust);margin:4px 0 0;"></div>'
      + '<div class="btn-row" style="margin-top:14px;"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button>'
      + '<button type="button" class="btn btn-primary" data-save>Save</button></div></div>';
    document.body.appendChild(overlay);
    const nameIn = overlay.querySelector('#ntName');
    const catBox = overlay.querySelector('[data-cats]');
    const newRow = overlay.querySelector('[data-new]');
    const newIn = overlay.querySelector('[data-newname]');
    const warn = overlay.querySelector('[data-warn]');
    const say = t => { warn.textContent = t; warn.style.display = t ? 'block' : 'none'; };
    let settled = false;
    // A click outside closes it, as every window does: that's a cancel
    const watch = new MutationObserver(()=>{ if(!overlay.isConnected) finish(null); });
    const finish = v => { if(settled) return; settled = true; watch.disconnect(); overlay.remove(); resolve(v); };
    watch.observe(document.body, {childList: true});
    function drawCats(){
      catBox.innerHTML = '';
      cats.forEach(c=>{
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'btn ' + (c === cat ? 'btn-primary' : 'btn-ghost');
        b.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;';
        b.textContent = c;
        b.addEventListener('click', ()=>{ cat = c; say(''); drawCats(); });
        catBox.appendChild(b);
      });
      const plus = document.createElement('button');
      plus.type = 'button';
      plus.className = 'btn btn-ghost';
      plus.style.cssText = 'width:auto;padding:6px 12px;font-size:12.5px;font-weight:700;';
      plus.textContent = '+ New category';
      plus.addEventListener('click', ()=>{ newRow.style.display = 'flex'; newIn.focus(); });
      catBox.appendChild(plus);
    }
    const addNew = ()=>{
      const c = newIn.value.trim();
      if(!c) return;
      if(cats.indexOf(c) === -1) cats.push(c);
      cat = c;
      newIn.value = '';
      newRow.style.display = 'none';
      say('');
      drawCats();
    };
    overlay.querySelector('[data-newadd]').addEventListener('click', addNew);
    newIn.addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); addNew(); } });
    drawCats();
    overlay.querySelector('[data-cancel]').addEventListener('click', ()=> finish(null));
    overlay.querySelector('[data-save]').addEventListener('click', ()=>{
      if(!nameIn.value.trim()){ say('Give the template a name.'); nameIn.focus(); return; }
      if(newIn.value.trim()){ say('\u201c' + newIn.value.trim() + '\u201d hasn\u2019t been added yet \u2014 press Add, or clear the box.'); return; }
      if(!cat){ say('Pick a category, or make a new one.'); return; }
      // A new category is kept even before anything else uses it
      if(loadBroadcastCategories().indexOf(cat) === -1 && broadcastCategories(loadBroadcastTemplates()).indexOf(cat) === -1){
        const own = loadBroadcastCategories(); own.push(cat); saveBroadcastCategories(own);
      }
      finish({name: nameIn.value.trim(), category: cat});
    });
    nameIn.focus();
  });
}

// Splits the addresses so no single link is longer than that route will take.
// Nobody is dropped off the end, and nobody appears in two batches.
function broadcastBatches(route, addresses, subject, body){
  const room = Math.max(200, route.maxLink - route.link('', subject, body).length);
  const batches = [];
  let current = [];
  addresses.forEach(a=>{
    const next = current.concat(a);
    if(current.length && encodeURIComponent(next.join(',')).length > room){
      batches.push(current);
      current = [a];
    } else {
      current = next;
    }
  });
  if(current.length) batches.push(current);
  return batches;
}

// Hands a prepared message to whatever the person uses for email. One place,
// so it can be watched and so a different way of opening it later is a single
// change rather than four.
function openMailApp(href){
  lastMailAppLink = href;
  // A link that is clicked, rather than an address the page navigates to. A
  // browser ignores a navigation that is not tied to a press, and the press
  // here happened before the confirmation, so nothing opened.
  try{
    const link = document.createElement('a');
    link.href = href;
    // Gmail and Outlook open in a new tab. An email link stays put: in a new
    // tab, a browser with no email app left a blank page showing the link.
    if(/^https:/.test(href)){ link.target = '_blank'; link.rel = 'noopener'; }
    link.style.display = 'none';
    document.body.appendChild(link);
    link.click();
    setTimeout(()=>{ try{ document.body.removeChild(link); }catch(e){} }, 0);
  }catch(e){
    window.location.href = href;          // whatever the browser will take
  }
}

// Outlook's compose page is not documented to fill in Bcc, so the addresses are
// also put on the clipboard. If its Bcc line comes up empty, a paste fixes it,
// and nobody is ever put in the To line where everyone would see them.
async function copyBroadcastAddresses(addresses){
  try{ await navigator.clipboard.writeText(addresses.join(', ')); return true; }
  catch(e){ return false; }
}

function broadcastNoteFor(via, count, copied){
  const route = BROADCAST_ROUTES[via];
  let text = 'Opening ' + route.name + ' with ' + count + ' address'
    + (count === 1 ? '' : 'es') + ' in the Bcc line. Check it over and press send there.';
  if(via === 'app'){
    text += ' If nothing opened, this browser has no email app set up \u2014 use '
      + '"Open in Gmail", "Open in Outlook" or "Copy the addresses" instead.';
  } else if(via === 'outlook'){
    text += copied
      ? ' The addresses are also copied: if the Bcc line is empty, paste them into it.'
      : ' If the Bcc line is empty, press "Copy the addresses" and paste them into it.';
  } else {
    text += ' If it asks you to sign in, do that and press the button again.';
  }
  return text;
}

function arrangeBroadcastButtons(){
  const saved = lsGet('broadcastRoute');
  const first = BROADCAST_BUTTONS[saved] ? saved : 'app';
  const order = [first].concat(['app', 'gmail', 'outlook'].filter(v => v !== first));
  const firstBtn = document.getElementById(BROADCAST_BUTTONS.app);
  const row = firstBtn && firstBtn.parentElement;
  if(!row) return;
  order.slice().reverse().forEach(v=>{
    const b = document.getElementById(BROADCAST_BUTTONS[v]);
    if(!b) return;
    b.className = v === first ? 'btn btn-primary' : 'btn btn-ghost';
    row.insertBefore(b, row.firstChild);
  });
}

// Before anything opens (Oct 10): which address it goes from. Gmail is opened
// as that account. Outlook and the computer's email app can't be made to use
// it, so they have to be confirmed by ticking that the From line says it.
function broadcastFromCheck(via, from, n){
  return new Promise(resolve=>{
    const forced = via === 'gmail';
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = '<div class="confirm-box" style="max-width:440px;width:100%;">'
      + '<h3 style="font-size:16px;margin:0 0 4px;">Open ' + (via === 'app' ? 'your email app' : via === 'gmail' ? 'Gmail' : 'Outlook') + '</h3>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">' + n + (n === 1 ? ' customer' : ' customers') + ' in the Bcc line, so nobody sees anyone else\u2019s address. Nothing goes until you press send there.</p>'
      + '<div style="font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.04em;color:var(--muted);">Sending from</div>'
      + '<div data-from style="font-size:15px;font-weight:700;color:var(--ink);margin:0 0 10px;word-break:break-all;"></div>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-what></p>'
      + (forced ? '' : '<label class="pick-row" style="border:none;padding:4px 0;font-size:13px;font-weight:600;color:var(--rust);"><input type="checkbox" data-tick style="width:auto;margin:0;"> I\u2019ll check the From line says this address before I press send</label>')
      + '<div class="btn-row" style="margin-top:14px;"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button>'
      + '<button type="button" class="btn btn-primary" data-go>Continue</button></div></div>';
    overlay.querySelector('[data-from]').textContent = from;
    overlay.querySelector('[data-what]').textContent = forced
      ? 'Gmail opens as this account. If it isn\u2019t signed in on this computer, Google asks you to sign in to it first. The address is set on the Account page.'
        + ' If you can\u2019t see Gmail\u2019s Send button, zoom out with Ctrl + minus (Cmd + minus on a Mac), or press Ctrl + Enter (Cmd + Enter) to send.'
      : (via === 'app' ? 'Your computer\u2019s email app' : 'Outlook') + ' sends from whichever account it\u2019s signed in to, and Weir can\u2019t change that. '
        + 'If its From line shows anything else, switch it to this address or use Open in Gmail. The address is set on the Account page.';
    document.body.appendChild(overlay);
    let done = false;
    const watch = new MutationObserver(()=>{ if(!overlay.isConnected) finish(false); });
    const finish = v => { if(done) return; done = true; watch.disconnect(); overlay.remove(); resolve(v); };
    watch.observe(document.body, {childList: true});
    const go = overlay.querySelector('[data-go]');
    const tick = overlay.querySelector('[data-tick]');
    if(tick){
      go.disabled = true; go.style.opacity = '0.5';
      tick.addEventListener('change', ()=>{ go.disabled = !tick.checked; go.style.opacity = tick.checked ? '' : '0.5'; });
    }
    overlay.querySelector('[data-cancel]').addEventListener('click', ()=> finish(false));
    go.addEventListener('click', ()=>{ if(!go.disabled) finish(true); });
  });
}

async function startBroadcast(via){
  const route = BROADCAST_ROUTES[via];
  const note = document.getElementById('wcBroadcastNote');
  const more = document.getElementById('wcBroadcastMore');

  const chosen = broadcastCandidates().filter(c => broadcastPicked.has(c.id));
  if(!chosen.length){
    showToast('Choose at least one customer first');
    return;
  }

  const subject = document.getElementById('wcBroadcastSubject').value.trim();
  const body = document.getElementById('wcBroadcastBody').value;
  if(!body.trim()){ showToast('Write a message first'); return; }

  // Sent from the owner's own email account rather than by the app. A mass
  // send from the app would run on one shared sending key, which is both a
  // monthly cost and a way in for anyone who reads the page source. Going
  // through their own mail costs nothing, arrives from an address the
  // customer recognises, and puts replies where they belong.
  const addresses = chosen.flatMap(c => customerEmailList(c)).filter((a, i, arr) => arr.indexOf(a) === i);
  if(!addresses.length){
    showToast('None of those customers has an email address on file');
    return;
  }

  // Only ever from the business email on the Account page (Oct 10): a send
  // went out from a personal address without anyone noticing
  const from = accountEmail();
  if(!from || from.indexOf('@') === -1){
    await confirmDialog('Add your business email on the Account page first. Emails here only go out from that address.', 'OK');
    return;
  }
  // One window: who it goes to, and from which address
  const sure = await broadcastFromCheck(via, from, addresses.length);
  if(!sure) return;

  // Remembered, and moved to the front for next time
  lsSet('broadcastRoute', via);
  arrangeBroadcastButtons();

  const batches = broadcastBatches(route, addresses, subject, body);
  const copied = via === 'outlook' ? await copyBroadcastAddresses(batches[0]) : false;
  openMailApp(route.link(batches[0].join(','), subject, body));

  if(batches.length > 1){
    const rest = batches.slice(1);
    lastBroadcastRemaining = {via: via, batches: rest, subject: subject, body: body};
    const left = rest.reduce((n, b)=> n + b.length, 0);
    if(note){
      note.textContent = 'Too many for one email. Opening the first ' + batches[0].length
        + ' in ' + route.name + '; press "Send the rest" for the remaining ' + left + '.';
    }
    if(more) more.style.display = 'inline-flex';
  } else {
    lastBroadcastRemaining = null;
    if(note) note.textContent = broadcastNoteFor(via, addresses.length, copied);
    if(more) more.style.display = 'none';
  }
  showToast('Opening ' + route.name);
}

// Every WorkCenter mode in one place. Both the tab buttons and the reset on
// entry go through this, so a new mode can't be added to one and forgotten in
// the other — which is exactly how the Email section got left on screen while
// the Quotes tab was selected.
// Quote, Work Order and Task always open on today, whatever was picked last
// New quotes, work orders and tasks start with no date: it has to be set (Oct 21)
function resetScheduleDates(){
  ['wcDate', 'taskDate'].forEach(id=>{
    const el = document.getElementById(id);
    if(el) el.value = '';
  });
  try{ clearNeeds(document.getElementById('wcQuotesSection')); clearNeeds(document.getElementById('wcTaskSection')); }catch(e){}
}

function applyWorkCenterMode(mode){
  const cameFrom = workCenterMode;
  workCenterMode = mode;
  // Leaving the filter clean groups starts their one-minute clock
  // Another section on the left: every group closed for next time, straight
  // away (Oct 18). Schedule ↔ Groups within Filter cleans keeps them open.
  if(cameFrom === 'filters' && mode !== 'filters'){ filtersLeftAt = null; openFilterGroupIds.clear(); fgOpenFilters.clear(); wcCalResetOnLeave('filters'); }
  // Leaving the Calendar: All technicians and no day chosen, next time (Oct 18)
  if(cameFrom === 'calendar' && mode !== 'calendar') wcCalResetOnLeave('calendar');
  if(cameFrom === 'quotes' && mode !== 'quotes') leaveWcForm();
  if(mode === 'quotes' && cameFrom !== 'quotes'){ resetScheduleDates(); wcView = 'main'; }
  // Back to Quote / Work Order / Task from another WorkCenter tab, from the
  // page's strip or the sidebar: anything held from a moment ago comes back.
  // WorkCenter opens on the Calendar now (Oct 20), so this is the way back to
  // a form left part filled.
  if(mode === 'quotes' && cameFrom !== 'quotes'){
    try{ restoreWcDraft(document.getElementById('wcType').value); applyWorkOrderType(); }catch(e){}
  }
  // Leaving Drains for another WorkCenter tab: nobody stays ticked (Oct 13)
  if(cameFrom === 'drains' && mode !== 'drains') pdResetOnLeave();
  // Arriving on Drains: every list starts closed (Oct 11)
  if(mode === 'drains' && cameFrom !== 'drains'){ try{ openDrainBuckets.clear(); Object.keys(drainBucketPage).forEach(k => delete drainBucketPage[k]); }catch(e){} }
  // Coming into Email from anywhere else starts with nobody chosen, so a list
  // picked for an earlier message can't be sent a new one by mistake.
  // Pressing Email while already on it keeps the choices.
  if(mode === 'broadcast' && cameFrom !== 'broadcast'){
    broadcastPicked.clear();
    // All technicians and All days again (Oct 19)
    ['wcRecipientTech', 'wcRecipientDay', 'wcRecipientSearch'].forEach(id => { const el = document.getElementById(id); if(el) el.value = ''; });
    try{ bfClear(); bfClosePanel(); bfRefresh(); }catch(e){}   // filters too (Oct 26)
    lastBroadcastRemaining = null;
    const more = document.getElementById('wcBroadcastMore');
    if(more) more.style.display = 'none';
  }

  document.querySelectorAll('#workCenterTypeControl .history-type-btn, #wcNavSubs .nav-sub').forEach(b=>{
    b.classList.toggle('active', b.dataset.type === mode);
  });

  const sections = {
    quotes:    ['wcQuotesSection', 'wcQuotesHistoryCard'],
    calls:     ['wcCallsSection', 'wcCallsListCard'],
    // One calendar for everything, on its own tab (Oct 18)
    calendar:  ['wcCalendarCard'],
    filters:   ['wcFiltersSection', 'wcFilterStrayCard'],
    drains:    ['wcDrainsSection'],
    broadcast: ['wcBroadcastSection']
  };

  Object.keys(sections).forEach(m=>{
    sections[m].forEach(id=>{
      const el = document.getElementById(id);
      if(el) el.style.display = (m === mode) ? 'block' : 'none';
    });
  });

  // The calendar drawn the first time the tab shows, then kept up to date
  if(mode === 'calendar'){ const h = document.getElementById('wcCalendarCard'); if(h && !h._refresh) openWorkCalendar(); else wcalRefresh(); }
  if(mode === 'filters'){ applyFcTab(); renderFilterGroups(); }
  if(mode === 'drains'){ applyPdTab(); renderPoolDrains(); }
  if(mode === 'broadcast') renderBroadcast();

  // The task form lives inside the quotes mode, so its own visibility is
  // decided by the Quote / Work Order / Task toggle rather than here
  if(mode === 'quotes') applyWorkOrderType();
  else {
    // Current and History belong to Quote / Work Order / Task too: left
    // showing, they sat above Filter cleans (Oct 3)
    ['wcTaskSection','wcTaskListCard','wcCurrentCard','wcSubmittedCard'].forEach(id=>{
      const el = document.getElementById(id);
      if(el) el.style.display = 'none';
    });
  }
}

// A task opened on the Task form to change it; saving puts it back out (not done)
function openTaskForEditing(t){
  switchView('workcenter');
  applyWorkCenterMode('quotes');
  document.getElementById('wcType').value = 'Task';
  wcView = 'main';
  applyWorkOrderType();
  editingTaskId = t.id;
  document.getElementById('taskTitle').value = t.title || '';
  document.getElementById('taskDetails').value = t.details || '';
  setPickedTechIds(document.getElementById('taskTechnician'), t.technicianId ? [String(t.technicianId)] : []);
  document.getElementById('taskDate').value = t.date || '';
  document.getElementById('taskPhotoRequired').checked = !!t.photoRequired;
  document.getElementById('taskVideoRequired').checked = !!t.videoRequired;
  document.getElementById('taskEmailCustomer').checked = t.emailCustomer === true;
  taskPicked.clear();
  (t.customerIds || (t.customerId ? [t.customerId] : [])).forEach(id => taskPicked.add(id));
  renderTaskChips();
  // Editing changes this one occurrence, not the whole series
  document.getElementById('taskRepeat').value = 'none';
  applyTaskRepeat();
  document.getElementById('btnSaveTask').textContent = 'Save changes';
  routePlaceRefresh(); if(rpTask) rpTask.set(t.placeAfter);   // where it was put in the route (Oct 23)
  try{ document.getElementById('wcTaskSection').scrollIntoView({behavior: 'smooth', block: 'start'}); }catch(e){}
}

// Scheduled filter cleans that no finalized group here accounts for: its
// group isn't on this computer, or the group's date or customers have moved on
function strayFilterCleans(){
  return (lsGet('scheduledFilterCleans') || []).filter(sc=>{
    if(!sc || sc.status === 'done') return false;
    const g = filterGroups.find(x => x.id === sc.groupId);
    return !(g && g.finalized && g.date === sc.date && (g.customerIds || []).indexOf(sc.customerId) !== -1);
  });
}

// Filter cleans and Drains are one page each now (Oct 18): Groups and Records.
// Their calendars moved to the Calendar tab.
function applyFcTab(){
  const on = workCenterMode === 'filters';
  const el = document.getElementById('wcFiltersSection'); if(el) el.style.display = on ? 'block' : 'none';
  try{ renderStrayFilterCleans(); }catch(e){}
}

function applyPdTab(){
  const on = workCenterMode === 'drains';
  const el = document.getElementById('wcDrainsSection'); if(el) el.style.display = on ? 'block' : 'none';
  if(on){ try{ renderPoolDrains(); }catch(e){} }
}

function renderStrayFilterCleans(){
  const card = document.getElementById('wcFilterStrayCard');
  const box = document.getElementById('wcFilterStrayList');
  if(!card || !box) return;
  const stray = strayFilterCleans().sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  // Only shown when there's something to tidy, and only on the Filters tab
  card.style.display = (stray.length && workCenterMode === 'filters') ? '' : 'none';
  box.innerHTML = '';
  stray.forEach((sc, i)=>{
    const c = customers.find(x => x.id === sc.customerId);
    const tech = technicians.find(t => String(t.id) === String(sc.technicianId));
    const when = sc.date ? new Date(sc.date + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'}) : 'No date';
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;'
      + (i === stray.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
    const t = document.createElement('div');
    t.style.cssText = 'min-width:0;';
    t.innerHTML = '<div style="font-size:13.5px;font-weight:600;"></div><div style="font-size:12px;color:var(--muted);"></div>';
    t.children[0].textContent = c ? displayName(c.name) : 'A customer no longer on file';
    t.children[1].textContent = when + ' \u00b7 ' + (tech ? tech.name : 'no technician') + (sc.groupName ? ' \u00b7 from \u201c' + sc.groupName + '\u201d' : '');
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'btn btn-ghost fountain-remove';
    x.style.cssText = 'width:24px;height:26px;font-size:13px;border-radius:7px;';
    x.textContent = '\u00d7';
    x.title = 'Take this filter clean off the route';
    x.addEventListener('click', ()=>{
      lsSet('scheduledFilterCleans', (lsGet('scheduledFilterCleans') || []).filter(y => y.id !== sc.id));
      renderStrayFilterCleans();
      showToast('Filter clean removed');
    });
    row.appendChild(t); row.appendChild(x);
    box.appendChild(row);
  });
}

// A group's customer order, carried onto its scheduled filter cleans so the
// technician's phone lists them the same way
function setFilterCleanOrder(g){
  const sched = lsGet('scheduledFilterCleans') || [];
  let changed = false;
  sched.forEach(sc=>{
    if(!sc || sc.groupId !== g.id) return;
    const i = (g.customerIds || []).indexOf(sc.customerId);
    if(i !== -1 && sc.order !== i){ sc.order = i; changed = true; }
  });
  if(changed) lsSet('scheduledFilterCleans', sched);
}

          // a minute (back from 20 seconds, Sept 30)
function onFilterGroupsPage(){
  const page = document.getElementById('view-workcenter');
  return !!(page && page.classList.contains('active') && workCenterMode === 'filters');
}

function closeGroupsIfAway(){
  if(filtersLeftAt && Date.now() - filtersLeftAt > FILTERS_CLOSE_MS){ openFilterGroupIds.clear(); fgOpenFilters.clear(); }
  filtersLeftAt = null;
}

// Replacements, at the top of Filter cleans (Oct 3): every customer whose
// filter clean came back needing parts, under the group it was in, with what
// they need, when, and who said so
// The parts still to replace on a filter clean: what the technician said it
// needs, less what the office has ticked off as replaced (Oct 3)
function partsStillNeeded(f){
  const done = new Set((f && f.replacedItems) || []);
  return ((f && f.doneReplacements) || []).filter(x => x && !done.has(x));
}

// Which row of the Replacements window a part belongs to (Dec 6)
function replRowKey(f){
  return (f._office ? 'o' : f._wo ? 'w' : 'f') + ':' + f.id;
}

// Which heading a row sits under in the Replacements window (Dec 6): the group the
// customer is in right now, whatever the record was written with. A customer put in a
// group after their clean, and anything the office added, used to land on its own.
function replGroupKey(f){
  const cid = f && f.customerId;
  if(cid == null) return '__none';
  const g = (filterGroups || []).find(x => x && !x.solo && (x.customerIds || []).some(id => String(id) === String(cid)));
  return g ? g.id : '__none';
}

// Put back the last part ticked for this customer, and draw the window again
function replPutBack(rowKey, overlay){
  let at = -1;
  for(let i = replUndo.length - 1; i >= 0; i--){ if(replUndo[i].key === rowKey){ at = i; break; } }
  if(at === -1) return;
  const u = replUndo.splice(at, 1)[0];
  if(u.office){
    const c = customers.find(x => String(x.id) === String(u.customerId));
    if(c){
      let n = (c.neededParts || []).find(x => x && x.id === u.id);
      if(!n && u.entry){ c.neededParts = (c.neededParts || []).concat([u.entry]); n = u.entry; }
      if(n) n.replacedItems = (n.replacedItems || []).filter(x => x !== u.part);
      saveCustomers();
    }
  } else {
    const list = lsGet(u.listKey) || [];
    const rec = list.find(x => x && x.id === u.id);
    if(rec){ rec.replacedItems = (rec.replacedItems || []).filter(x => x !== u.part); lsSet(u.listKey, list); }
  }
  showToast(u.part + ' put back on the list');
  if(overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
  openFilterReplacements();
  updateFilterReplacementsButton();
  try{ if(qoCustomerId) renderCustomerWorkOrders(qoCustomerId); }catch(e){}
}

function filterReplacementsList(){
  // Work orders with a filter clean report replacements too (Oct 3)
  const wos = (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'done' && partsStillNeeded(j).length)
    .map(j => Object.assign({}, j, {_wo: true}));
  // Added by the office (Oct 10): kept on the customer as c.neededParts
  const office = [];
  customers.forEach(c=>{
    if(!c || c.deleted || !Array.isArray(c.neededParts)) return;
    c.neededParts.forEach(n=>{
      if(!n || !n.id) return;
      const e = {_office: true, id: n.id, customerId: c.id, doneReplacements: n.items || [], replacedItems: n.replacedItems || [],
        doneAt: n.addedAt || '', doneBy: 'office'};
      if(partsStillNeeded(e).length) office.push(e);
    });
  });
  return (lsGet('scheduledFilterCleans') || []).filter(f => f && f.status === 'done' && partsStillNeeded(f).length).concat(wos).concat(office)
    .sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
}

// Add replacements: a customer, and what their filter needs (Oct 10)
function openAddReplacements(onSaved){
  let picked = null;
  const ticked = new Set();
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;max-height:88vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:16px;margin:0 0 2px;">Add replacements</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">Pick the customer, then tick everything their filter needs.</p>'
    + '<label for="arSearch" style="font-size:12.5px;font-weight:600;">Customer</label>'
    + '<input id="arSearch" placeholder="Search customers" autocomplete="off" style="margin:4px 0 4px;">'
    + '<div data-results style="position:absolute;z-index:6;background:#fff;border:1px solid var(--line);border-radius:9px;box-shadow:0 8px 24px rgba(0,0,0,.22);overflow-y:auto;display:none;"></div>'
    + '<div data-list style="flex:1;overflow-y:auto;min-height:0;"></div>'
    + '<div style="display:flex;gap:8px;margin-top:10px;">'
    + '<input data-own placeholder="Something else" style="flex:1;min-width:0;">'
    + '<button type="button" class="btn btn-ghost" data-add style="width:auto;flex:0 0 auto;padding:7px 14px;">Add</button></div>'
    + '<div data-warn style="display:none;font-size:12.5px;font-weight:600;color:var(--rust);margin:6px 0 0;"></div>'
    + '<div class="btn-row" style="margin-top:14px;"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button>'
    + '<button type="button" class="btn btn-primary" data-save>Save</button></div></div>';
  const search = overlay.querySelector('#arSearch');
  const results = overlay.querySelector('[data-results]');
  const list = overlay.querySelector('[data-list]');
  const own = overlay.querySelector('[data-own]');
  const warn = overlay.querySelector('[data-warn]');
  const say = t => { warn.textContent = t; warn.style.display = t ? 'block' : 'none'; };
  const active = customers.filter(c => c && !c.deleted && !c.oneTime && c.active !== false)
    .sort((a, b) => sortKeyName(a.name).localeCompare(sortKeyName(b.name)));
  let listDismissed = false;
  const boxEl = overlay.querySelector('.confirm-box');
  boxEl.style.position = 'relative';
  function placeResults(){
    const top = search.offsetTop + search.offsetHeight + 3;
    const rowTop = overlay.querySelector('.btn-row').offsetTop;
    results.style.left = search.offsetLeft + 'px';
    results.style.width = search.offsetWidth + 'px';
    results.style.top = top + 'px';
    results.style.maxHeight = Math.max(60, rowTop - top - 12) + 'px';
  }
  overlay.addEventListener('mousedown', e=>{ if(e.target !== search && !results.contains(e.target)){ listDismissed = true; results.style.display = 'none'; } });
  search.addEventListener('focus', ()=>{ listDismissed = false; drawResults(); });
  function drawResults(){
    const q = search.value.trim().toLowerCase();
    results.innerHTML = '';
    let shown = picked ? [picked] : (q ? active.filter(c => (String(c.name || '') + ' ' + displayName(c.name) + ' ' + String(c.address || '')).toLowerCase().indexOf(q) !== -1) : []);
    shown = shown.slice(0, 30);
    // A floating list (Nov 10): over the window, ending above Cancel and Save,
    // scrolling inside. Once someone is picked, or on a click elsewhere, it goes.
    if(picked || listDismissed){ results.style.display = 'none'; return; }
    results.style.display = shown.length || q ? 'block' : 'none';
    placeResults();
    if(!shown.length && q){ results.innerHTML = '<div style="padding:8px 10px;font-size:12.5px;color:var(--muted);">No customer matches.</div>'; placeResults(); return; }
    shown.forEach(c=>{
      const r = document.createElement('div');
      r.className = 'press-row';
      r.style.cssText = 'padding:8px 10px;font-size:13.5px;font-weight:600;cursor:pointer;border-radius:8px;' + (picked === c ? 'background:var(--teal-pale);' : '');
      r.textContent = displayName(c.name);
      if(c.address){
        const a = document.createElement('span');
        a.style.cssText = 'font-weight:400;color:var(--muted);font-size:12px;';
        a.textContent = ' \u00b7 ' + c.address;
        r.appendChild(a);
      }
      r.title = picked === c ? 'Press to pick someone else' : 'Pick ' + displayName(c.name);
      r.addEventListener('click', ()=>{
        if(picked === c){ picked = null; search.value = ''; search.focus(); }
        else { picked = c; search.value = displayName(c.name); }
        say('');
        drawResults();
      });
      results.appendChild(r);
    });
  }
  search.addEventListener('input', ()=>{ picked = null; listDismissed = false; drawResults(); });
  function row(name){
    const l = document.createElement('label');
    l.style.cssText = 'display:flex;align-items:center;gap:12px;padding:9px 2px;border-bottom:1px solid var(--line);font-size:14px;font-weight:500;margin:0;cursor:pointer;';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.style.cssText = 'width:18px;height:18px;margin:0;flex-shrink:0;';
    cb.checked = ticked.has(name);
    cb.addEventListener('change', ()=>{ if(cb.checked) ticked.add(name); else ticked.delete(name); say(''); });
    l.appendChild(cb);
    l.appendChild(document.createTextNode(name));
    list.appendChild(l);
  }
  FILTER_REPLACEMENT_ITEMS.forEach(row);
  const addOwn = ()=>{
    const name = own.value.trim();
    if(!name) return;
    const labels = Array.from(list.querySelectorAll('label'));
    let hit = labels.find(l => l.textContent.trim().toLowerCase() === name.toLowerCase());
    if(!hit){ row(name); hit = list.lastChild; }
    const cb = hit.querySelector('input');
    cb.checked = true;
    ticked.add(hit.textContent.trim());
    own.value = '';
    say('');
  };
  overlay.querySelector('[data-add]').addEventListener('click', addOwn);
  own.addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); addOwn(); } });
  own.addEventListener('input', ()=> say(''));
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.querySelector('[data-save]').addEventListener('click', ()=>{
    // Something typed but not added is added now (Nov 10), as if Add was pressed
    if(own.value.trim()) addOwn();
    if(!picked){ say('Pick a customer first.'); return; }
    // In the list's order, so it reads the same each time
    const items = Array.from(list.querySelectorAll('label')).map(l => l.textContent.trim()).filter(n => ticked.has(n));
    if(!items.length){ say('Tick at least one part.'); return; }
    const c = customers.find(x => x.id === picked.id);
    if(!c) return;
    const parts = Array.isArray(c.neededParts) ? c.neededParts.slice() : [];
    parts.push({id: 'np_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), items: items, replacedItems: [], addedAt: new Date().toISOString()});
    c.neededParts = parts;
    saveCustomers();
    close();
    showToast('Replacements added for ' + displayName(c.name));
    if(onSaved) onSaved();
  });
  document.body.appendChild(overlay);
  search.focus();
}

function updateFilterReplacementsButton(){
  const btn = document.getElementById('btnFilterReplacements');
  if(!btn) return;
  const n = filterReplacementsList().length;
  btn.textContent = 'Replacements' + (n ? ' (' + n + ')' : '');
}

function openFilterReplacements(){
  const done = filterReplacementsList();
  // Someone whose every part was ticked just now has dropped off the list; they are put
  // back on it for this sitting so their Undo is where they are looking (Dec 6)
  replUndo.forEach(u=>{
    if(!u.row || done.some(f => replRowKey(f) === u.key)) return;
    done.push(u.row);
  });
  done.sort((a, b) => String(b.doneAt || '').localeCompare(String(a.doneAt || '')));
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:520px;width:100%;max-height:82vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:16px;margin:0 0 2px;">Replacements</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></p>'
    + '<button type="button" class="btn btn-ghost" data-new style="width:auto;padding:7px 12px;font-size:12.5px;align-self:flex-start;margin:0 0 4px;">+ Add replacements</button>'
    + '<div data-filters style="display:flex;gap:8px;margin:4px 0 6px;flex-wrap:wrap;">'
    + '<input type="text" data-fsearch placeholder="Filter by customer\u2026" autocomplete="off" style="flex:1 1 140px;min-width:0;">'
    + '<select data-fpart style="flex:0 1 150px;min-width:0;"></select>'
    + '<select data-fgroup style="flex:0 1 150px;min-width:0;"></select></div>'
    + '<div data-none style="display:none;font-size:12.5px;color:var(--muted);padding:8px 0;">Nothing matches that filter.</div>'
    + '<div data-list style="flex:1;overflow-y:auto;padding:0 2px;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close style="flex:1;">Close</button></div></div>';
  overlay.querySelector('[data-sub]').textContent = done.length
    ? done.length + (done.length === 1 ? ' customer needs' : ' customers need') + ' parts replaced. Tick a part once it\u2019s replaced.'
    : 'Nobody needs anything replaced.';
  const box = overlay.querySelector('[data-list]');
  // Under each group, in the order the groups are listed
  const order = filterGroups.map(g => g.id);
  const byGroup = {};
  done.forEach(f=>{ const k = replGroupKey(f); (byGroup[k] = byGroup[k] || []).push(f); });
  // The groups in their own order, and whoever is in no group last (Dec 6)
  const rank = k => k === '__none' ? 1001 : (order.indexOf(k) === -1 ? 1000 : order.indexOf(k));
  Object.keys(byGroup).sort((a, b) => rank(a) - rank(b))
    .forEach(k=>{
      const g = filterGroups.find(x => x.id === k);
      const head = document.createElement('div');
      head.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);"
        + 'text-transform:uppercase;letter-spacing:0.07em;margin:12px 0 2px;';
      head.textContent = g ? (g.name || 'Group') : 'No group';
      head.dataset.fhead = k;
      box.appendChild(head);
      byGroup[k].forEach((f, i, all)=>{
        const c = customers.find(x => String(x.id) === String(f.customerId));
        const rowKey = replRowKey(f);
        const ticked = replUndo.filter(u => u.key === rowKey).map(u => u.part);
        const row = document.createElement('div');
        row.style.cssText = 'padding:11px 0 12px;' + (i === all.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
        row.dataset.frow = k;
        row.dataset.fname = c ? (String(c.name || '') + ' ' + displayName(c.name)).toLowerCase() : '';
        // The name on the left, when and who on the right, on one line (Dec 5)
        const l1 = document.createElement('div');
        l1.style.cssText = 'display:flex;align-items:baseline;gap:10px;';
        const nm = document.createElement('span');
        nm.style.cssText = 'font-size:14px;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        nm.textContent = c ? displayName(c.name) : 'A customer no longer on file';
        l1.appendChild(nm);
        // Ticked something for this customer? Put it back from their own line (Dec 6),
        // so nobody has to go hunting at the top of the window
        if(ticked.length){
          const un = document.createElement('button');
          un.type = 'button';
          un.dataset.fundo = rowKey;
          un.textContent = ticked.length > 1 ? 'Undo (' + ticked.length + ')' : 'Undo';
          un.title = 'Put ' + ticked[ticked.length - 1] + ' back on the list';
          un.style.cssText = 'width:auto;flex:0 0 auto;padding:4px 13px;font-size:12px;font-weight:700;'
            + 'border:1px solid var(--teal-mid);background:var(--teal-pale);color:var(--ink);'
            + 'border-radius:8px;cursor:pointer;white-space:nowrap;';
          un.addEventListener('click', ()=> replPutBack(rowKey, overlay));
          l1.appendChild(un);
        }
        // Each part with a tick: ticked means replaced, and it leaves the list
        const l2 = document.createElement('div');
        l2.style.cssText = 'display:grid;grid-template-columns:repeat(auto-fill,minmax(195px,1fr));gap:1px 16px;margin-top:6px;';
        const stillNeeded = partsStillNeeded(f);
        // In the order they were written down, with anything ticked just now kept in place
        (f.doneReplacements || []).filter(part => stillNeeded.indexOf(part) !== -1 || ticked.indexOf(part) !== -1).forEach(part=>{
          const justTicked = ticked.indexOf(part) !== -1;
          // One part a line: the tick box in its own column, the part beside it, both
          // in the middle of the line (Dec 5)
          const lab = document.createElement('label');
          lab.style.cssText = 'display:grid;grid-template-columns:18px 1fr;align-items:center;column-gap:11px;'
            + 'font-size:13.5px;cursor:pointer;margin:0;min-height:30px;padding:2px 0;min-width:0;';
          const cb = document.createElement('input');
          cb.type = 'checkbox';
          cb.style.cssText = 'margin:0;width:16px;height:16px;justify-self:center;flex:0 0 auto;';
          cb.title = justTicked ? 'Replaced \u2014 Undo on this customer\u2019s line puts it back' : 'Replaced';
          if(justTicked){ cb.checked = true; cb.disabled = true; lab.style.cursor = 'default'; lab.style.color = 'var(--muted)'; }
          cb.addEventListener('change', ()=>{
            if(!cb.checked) return;
            if(f._office){
              // One the office added: ticked off on the customer, gone once every part is done
              const c = customers.find(x => String(x.id) === String(f.customerId));
              const n = c && (c.neededParts || []).find(x => x && x.id === f.id);
              if(!n) return;
              n.replacedItems = Array.from(new Set((n.replacedItems || []).concat([part])));
              const doneSet = new Set(n.replacedItems);
              const finished = (n.items || []).every(x => doneSet.has(x));
              if(finished) c.neededParts = c.neededParts.filter(x => x !== n);
              saveCustomers();
              // Remembered so this customer's own Undo can put it back (Dec 6)
              replUndo.push({key: replRowKey(f), office: true, customerId: f.customerId, id: f.id,
                part: part, row: Object.assign({}, f), entry: finished ? n : null});
              showToast(part + ' replaced');
              if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
              openFilterReplacements();
              updateFilterReplacementsButton();
              return;
            }
            const listKey = f._wo ? 'scheduledWorkOrders' : 'scheduledFilterCleans';
            const list = lsGet(listKey) || [];
            const rec = list.find(x => x && x.id === f.id);
            if(!rec) return;
            rec.replacedItems = Array.from(new Set((rec.replacedItems || []).concat([part])));
            lsSet(listKey, list);
            replUndo.push({key: replRowKey(f), listKey: listKey, id: f.id, part: part,
              customerId: f.customerId, row: Object.assign({}, f)});
            showToast(part + ' replaced');
            if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
            openFilterReplacements();
            updateFilterReplacementsButton();
            try{ if(qoCustomerId) renderCustomerWorkOrders(qoCustomerId); }catch(e){}
          });
          lab.dataset.fpart = part;
          const pn = document.createElement('span');
          pn.style.cssText = 'min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.3;';
          pn.textContent = part;
          pn.title = part;
          lab.appendChild(cb);
          lab.appendChild(pn);
          l2.appendChild(lab);
        });
        const l3 = document.createElement('span');
        l3.style.cssText = 'font-size:12px;color:var(--muted);margin-left:auto;white-space:nowrap;flex:0 0 auto;';
        l3.textContent = [f.doneAt ? new Date(f.doneAt).toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) : '',
          f.doneBy ? 'by ' + (f.doneBy === 'office' ? 'the office' : (technicianNameById(f.doneBy) || 'a technician')) : ''].filter(Boolean).join(' \u00b7 ');
        l1.appendChild(l3);
        row.appendChild(l1); row.appendChild(l2);
        box.appendChild(row);
      });
    });
  // Filter (Nov 10): by customer, by which part, by group. Kept while ticking parts off.
  const fSearch = overlay.querySelector('[data-fsearch]'), fPart = overlay.querySelector('[data-fpart]'), fGroup = overlay.querySelector('[data-fgroup]');
  const addOpt = (sel, val, txt)=>{ const o = document.createElement('option'); o.value = val; o.textContent = txt; sel.appendChild(o); };
  addOpt(fPart, '', 'All parts');
  Array.from(new Set(Array.from(box.querySelectorAll('[data-fpart]')).map(l => l.dataset.fpart))).sort((x, y) => x.localeCompare(y)).forEach(p => addOpt(fPart, p, p));
  addOpt(fGroup, '', 'All groups');
  Array.from(box.querySelectorAll('[data-fhead]')).forEach(h => addOpt(fGroup, h.dataset.fhead, h.textContent));
  const keep = window.__replFilter || {};
  fSearch.value = keep.q || ''; if(Array.from(fPart.options).some(o => o.value === keep.part)) fPart.value = keep.part; if(Array.from(fGroup.options).some(o => o.value === keep.group)) fGroup.value = keep.group;
  const applyFilter = ()=>{
    window.__replFilter = {q: fSearch.value, part: fPart.value, group: fGroup.value};
    const q = fSearch.value.trim().toLowerCase();
    let shown = 0;
    box.querySelectorAll('[data-fhead]').forEach(h => { h.style.display = 'none'; });
    box.querySelectorAll('[data-frow]').forEach(r=>{
      let ok = (!q || r.dataset.fname.indexOf(q) !== -1) && (!fGroup.value || r.dataset.frow === fGroup.value);
      let any = false;
      r.querySelectorAll('[data-fpart]').forEach(l=>{ const m = !fPart.value || l.dataset.fpart === fPart.value; l.style.display = m ? 'grid' : 'none'; if(m) any = true; });
      ok = ok && any;
      r.style.display = ok ? '' : 'none';
      if(ok){ shown++; const h = box.querySelector('[data-fhead="' + r.dataset.frow + '"]'); if(h) h.style.display = ''; }
    });
    overlay.querySelector('[data-none]').style.display = done.length && !shown ? 'block' : 'none';
  };
  fSearch.addEventListener('input', applyFilter); fPart.addEventListener('change', applyFilter); fGroup.addEventListener('change', applyFilter);
  if(!done.length) overlay.querySelector('[data-filters]').style.display = 'none';
  applyFilter();
  overlay.querySelector('[data-close]').addEventListener('click', ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); });
  overlay.querySelector('[data-new]').addEventListener('click', ()=>{
    if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
    openAddReplacements(()=>{ updateFilterReplacementsButton(); openFilterReplacements(); });
  });
  document.body.appendChild(overlay);
}

// The groups the technician menu at the top of Filter cleans is showing, and
// how many customers they hold between them, each counted once (Oct 3)
function fgShownGroups(){
  const tech = (document.getElementById('filterGroupTech') || {}).value || '';
  return filterGroups.filter(g => !g.solo && (!tech ? true : tech === 'none' ? !g.technicianId : String(g.technicianId) === String(tech)));
}

function fgCountText(groups){
  const people = new Set();
  groups.forEach(g => fgLiveIds(g).forEach(id => { if(customers.some(c => c.id === id)) people.add(id); }));
  return people.size + (people.size === 1 ? ' customer' : ' customers') + ' in '
    + groups.length + (groups.length === 1 ? ' group' : ' groups');
}

// Paused in a group (Oct 3): still listed, greyed, but left out when the
// group is scheduled or emailed. Kept per group, so the customer is otherwise
// untouched — their own route and service carry on.
function fgPaused(g, cid){ return Array.isArray(g.pausedIds) && g.pausedIds.indexOf(cid) !== -1; }

function fgLiveIds(g){ return (g.customerIds || []).filter(cid => !fgPaused(g, cid)); }

// The group as it stands in the list right now (Dec 5). A sync, or anything that redraws the
// groups, replaces these objects, so a window or button holding the old one would change a copy
// nobody saves: its day and its SCHEDULED mark were lost and its filter cleans ended up listed
// as not in a group. Everything that changes a group looks it up by id first.
function fgLiveGroup(g){
  if(!g || !g.id) return g || null;
  const live = filterGroups.find(x => x && x.id === g.id);
  return live || null;
}

// Where each customer in a scheduled group is up to: their filter clean for
// this group's date, 'done' or 'scheduled' (Oct 3)
// A customer's filters (Nov 16), each by the style chosen on it. Only a customer
// with two or more gets a choice of which to clean; one filter works as it always has.
function custFilterList(cust){
  return ((cust && cust.equipment) || [])
    .filter(i => i && baseEquipmentType(i.type) === 'Filter')
    .map(i => ({key: String(i.type), label: String(i.filterSize || '').trim() || String(i.type)}));
}

// The filters chosen for this customer in this group, or null when they have fewer
// than two. Every filter is chosen until some are unticked; never none.
function fgFilterPicks(g, cid){
  const all = custFilterList(customers.find(x => x && String(x.id) === String(cid)));
  if(all.length < 2) return null;
  const chosen = g && g.filterPick && Array.isArray(g.filterPick[cid]) ? g.filterPick[cid] : null;
  const keep = chosen ? all.filter(f => chosen.indexOf(f.key) !== -1) : all;
  return keep.length ? keep : all;
}

// Where one filter's clean is up to (Dec 5): 'done', 'app' or nothing
function fgCleanState(g, cid, key){
  const r = (lsGet('scheduledFilterCleans') || []).find(sc => sc && !sc.reopened && sc.groupId === g.id
    && String(sc.customerId) === String(cid) && sc.filterKey === key && (!g.date || sc.date === g.date));
  return r ? (r.status === 'done' ? 'done' : 'app') : '';
}

// A new clean for each chosen filter (one, untagged, for a customer with a single filter)
function fgFilterTag(rec, pick){
  if(pick){ rec.filterKey = pick.key; rec.filterLabel = pick.label; }
  return rec;
}

function fgCleanStatus(g){
  const out = {};
  const per = {};   // customers whose cleans are one per filter (Nov 16): done only when every filter is
  (lsGet('scheduledFilterCleans') || []).forEach(f=>{
    if(!f || f.reopened || f.groupId !== g.id || (g.date && f.date !== g.date)) return;   // a done one put back in the app counts no more (Oct 19)
    if(f.filterKey){
      const p = per[f.customerId] = per[f.customerId] || {n: 0, open: 0, plain: false};
      p.n++; if(f.status !== 'done') p.open++;
    } else if(per[f.customerId]) per[f.customerId].plain = true;
    if(out[f.customerId] === 'done') return;
    out[f.customerId] = f.status === 'done' ? 'done' : 'scheduled';
  });
  Object.keys(per).forEach(cid => { if(!per[cid].plain) out[cid] = per[cid].open ? 'scheduled' : 'done'; });
  return out;
}

// A name's state in its group (Oct 10): 'scheduled' while on the route for the
// group's date and not done; 'done' for one month after its last filter clean
// for this group; otherwise nothing
function fgChipState(g, cid){
  const recs = (lsGet('scheduledFilterCleans') || []).filter(f => f && f.groupId === g.id && f.customerId === cid);
  // Scheduled whatever date it's on: the group's date carries onto its cleans
  // (Oct 11), so a changed date never turns the names back to teal
  if(g.finalized && recs.some(f => f.status !== 'done')) return 'scheduled';
  const monthAgo = new Date(); monthAgo.setMonth(monthAgo.getMonth() - 1);
  const recent = recs.some(f => f.status === 'done' && new Date(f.doneAt || ((f.date || '') + 'T12:00:00')) > monthAgo);
  return recent ? 'done' : null;
}

// A scheduled group and its filter cleans on the technicians' phones always
// match (Oct 11): everyone in the group has one, on the group's date, with its
// technician, order and ticks. Not-done ones follow every change; done ones
// are left as they were. Runs on every save and whenever the page is drawn,
// so cleans left behind by older changes are put right too.
// One customer's own settings in a filter clean group (Oct 13): photo,
// technician and extra work, set in the calendar's day window. Without one,
// the group's own.
// Photo required is on to start for every customer (Tyrus, Oct 13); the
// group's own tick on the Groups tab sets all of its customers at once
function fgCustPhoto(g, cid){ return (g && g.custPhoto && typeof g.custPhoto[cid] === 'boolean') ? g.custPhoto[cid] : true; }

// Email the customer, for one customer on their own (Oct 25); otherwise the group's
function fgCustEmail(g, cid){ return (g && g.custEmail && typeof g.custEmail[cid] === 'boolean') ? g.custEmail[cid] : (!g || g.emailCustomer !== false); }

// Where in the route one customer's filter clean goes (Nov 2): the stop it comes
// straight after, '' for first; not set means under its own customer
function fgCustPlace(g, cid){ return (g && g.custPlace && typeof g.custPlace[cid] === 'string') ? g.custPlace[cid] : undefined; }

function fgCustTech(g, cid){
  const own = g && g.custTech && g.custTech[cid];
  if(own) return own;
  if(g && g.technicianId) return g.technicianId;
  // On their own (Oct 14): their own technician
  if(g && g.solo){ const c = customers.find(x => x && x.id === cid); return (c && c.technicianId) || ''; }
  return '';
}

function fgCustExtra(g, cid){
  const list = (g && g.custExtra && Array.isArray(g.custExtra[cid])) ? g.custExtra[cid] : [];
  return list.filter(li => li && String(li.description || '').trim());
}

function fgCustLineItems(g, cid){
  const out = fgCustExtra(g, cid).map(li => ({description: String(li.description).trim(), qty: Number(li.qty) || 1, price: li.price === undefined ? '' : li.price}));
  // Replacements the customer still needs ride along as extra work until
  // they're done (Oct 13)
  const have = new Set(out.map(li => li.description.toLowerCase()));
  fgNeededParts(cid).forEach(part=>{ if(!have.has(part.toLowerCase())) out.push({description: part, qty: 1, price: '', replacement: true}); });
  return out;
}

function fgNeededPartsMap(){
  if(fgPartsCache) return fgPartsCache;
  const map = {};
  try{
    filterReplacementsList().forEach(f=>{
      const cid = f && f.customerId; if(!cid) return;
      const list = map[cid] = map[cid] || [];
      partsStillNeeded(f).forEach(p => { if(list.indexOf(p) === -1) list.push(p); });
    });
  }catch(e){ weirProblem('fgNeededPartsMap', e); }
  return map;
}

function fgNeededParts(cid){ return (fgNeededPartsMap()[cid] || []).slice(); }

// A part replaced: ticked off wherever the customer's Replacements list has it
function fgMarkPartReplaced(cid, part, skipId){
  let custChanged = false;
  const lists = {scheduledFilterCleans: lsGet('scheduledFilterCleans') || [], scheduledWorkOrders: lsGet('scheduledWorkOrders') || []};
  const changed = {};
  filterReplacementsList().forEach(f=>{
    if(!f || String(f.customerId) !== String(cid) || f.id === skipId) return;
    if(partsStillNeeded(f).indexOf(part) === -1) return;
    if(f._office){
      const c = customers.find(x => String(x.id) === String(cid));
      const n = c && (c.neededParts || []).find(x => x && x.id === f.id);
      if(!n) return;
      n.replacedItems = Array.from(new Set((n.replacedItems || []).concat([part])));
      const doneSet = new Set(n.replacedItems);
      if((n.items || []).every(x => doneSet.has(x))) c.neededParts = c.neededParts.filter(x => x !== n);
      custChanged = true;
      return;
    }
    const key = f._wo ? 'scheduledWorkOrders' : 'scheduledFilterCleans';
    const rec = lists[key].find(x => x && x.id === f.id);
    if(!rec) return;
    rec.replacedItems = Array.from(new Set((rec.replacedItems || []).concat([part])));
    changed[key] = true;
  });
  Object.keys(changed).forEach(k => lsSet(k, lists[k]));
  if(custChanged) saveCustomers();
}

// Filter cleans done in the app with replacement parts ticked off as extra
// work take those parts off the Replacements list (Oct 13)
function fgReconcileReplacements(){
  const sched = lsGet('scheduledFilterCleans') || [];
  const todo = sched.filter(sc => sc && sc.status === 'done' && !sc.replacementsApplied
    && (sc.lineItems || []).some(li => li && li.replacement) && Array.isArray(sc.doneExtraWork));
  if(!todo.length) return;
  todo.forEach(sc=>{
    const parts = (sc.lineItems || []).filter(li => li && li.replacement).map(li => String(li.description || ''));
    parts.forEach(part => { if(sc.doneExtraWork.indexOf(part) !== -1) fgMarkPartReplaced(sc.customerId, part, sc.id); });
  });
  const fresh = lsGet('scheduledFilterCleans') || [];
  todo.forEach(t => { const r = fresh.find(x => x && x.id === t.id); if(r) r.replacementsApplied = true; });
  lsSet('scheduledFilterCleans', fresh);
  try{ updateFilterReplacementsButton(); }catch(e){ weirProblem('fgReconcileReplacements', e); }
}

function fgSyncScheduled(){
  try{ fgReconcileReplacements(); }catch(e){}
  fgPartsCache = null;
  try{ fgPartsCache = fgNeededPartsMap(); }catch(e){}
  try{ fgSyncScheduledInner(); } finally { fgPartsCache = null; }
}

function fgSyncScheduledInner(){
  let sched = lsGet('scheduledFilterCleans') || [];
  let changed = false;
  filterGroups.forEach(g=>{
    if(!g || !g.finalized) return;
    // Customers held off the app on their own (Oct 13) are left off it
    const live = fgLiveIds(g).filter(cid => !(g.custHold && g.custHold[cid]));
    // Paused (or taken out): off the route until they're back
    const before = sched.length;
    sched = sched.filter(sc => !(sc && sc.groupId === g.id && sc.status !== 'done' && live.indexOf(sc.customerId) === -1));
    if(sched.length !== before) changed = true;
    live.forEach((cid, i)=>{
      // This round's: still to do, or done since the group was last sent (one
      // done in an earlier round doesn't count)
      const mineAll = sched.filter(sc => sc && !sc.reopened && sc.groupId === g.id && sc.customerId === cid
        && (sc.status !== 'done' || !g.scheduledAt || String(sc.doneAt || sc.date || '') >= g.scheduledAt.slice(0, 10)));
      let mine = mineAll;
      const picks = fgFilterPicks(g, cid);   // 2+ filters: a clean for each one chosen (Nov 16)
      const newRec = pick => {
        const nsc = fgFilterTag({
          id: weirFilterCleanId(g, cid, pick && pick.key, x => sched.some(y => y && y.id === x)),
          groupId: g.id, groupName: g.name, customerId: cid, technicianId: fgCustTech(g, cid),
          date: g.date, order: i, photoRequired: fgCustPhoto(g, cid), lineItems: fgCustLineItems(g, cid),
          emailCustomer: fgCustEmail(g, cid), status: 'scheduled'
        }, pick);
        if(fgCustPlace(g, cid) !== undefined) nsc.placeAfter = fgCustPlace(g, cid);
        return nsc;
      };
      if(picks && !mineAll.some(sc => !sc.filterKey)){
        // A clean already sent for the whole customer is left alone; otherwise one per
        // chosen filter. An unticked one not yet done comes off the route; a ticked one
        // not there yet goes on. Done ones are never touched.
        const gone = mineAll.filter(sc => sc.status !== 'done' && !picks.some(p => p.key === sc.filterKey));
        if(gone.length){ sched = sched.filter(sc => gone.indexOf(sc) === -1); mine = mineAll.filter(sc => gone.indexOf(sc) === -1); changed = true; }
        if(g.date && fgCustTech(g, cid)){
          picks.forEach(p=>{
            if(mine.some(sc => sc.filterKey === p.key)) return;
            const nsc = newRec(p);
            sched.push(nsc); mine = mine.concat([nsc]); changed = true;
          });
        }
      } else if(!mine.length){
        // Added to the group after it was scheduled: onto the route too
        // (a customer on their own has their own technician, Oct 19)
        if(!g.date || !fgCustTech(g, cid)) return;
        sched.push(newRec(null));
        changed = true;
        return;
      }
      const firstKey = picks && picks.length ? picks[0].key : null;
      mine.forEach(sc=>{
        if(sc.status === 'done') return;
        const want = {groupName: g.name, order: i, photoRequired: fgCustPhoto(g, cid), emailCustomer: fgCustEmail(g, cid)};
        if(g.date) want.date = g.date;
        const tech = fgCustTech(g, cid);
        if(tech) want.technicianId = tech;
        Object.keys(want).forEach(k=>{ if(sc[k] !== want[k]){ sc[k] = want[k]; changed = true; } });
        // Their place in the route (Nov 2): the group's word, once it keeps any
        const wpl = fgCustPlace(g, cid);
        if(wpl !== undefined){ if(sc.placeAfter !== wpl){ sc.placeAfter = wpl; changed = true; } }
        else if(g.custPlace && 'placeAfter' in sc){ delete sc.placeAfter; changed = true; }
        // Extra work for this customer (Oct 13), compared as a whole. With one clean a
        // filter, it rides on the first one only, so it isn't ticked twice (Nov 16)
        const li = (sc.filterKey && firstKey && sc.filterKey !== firstKey) ? [] : fgCustLineItems(g, cid);
        if(JSON.stringify(sc.lineItems || []) !== JSON.stringify(li)){ sc.lineItems = li; changed = true; }
      });
    });
  });
  if(changed) lsSet('scheduledFilterCleans', sched);
}

// Photo required / Email customer for one group, and every filter clean of it
// already on the route, until done
function fgSetPhoto(g, on){
  g.photoRequired = on;
  // Every customer in the group follows it (Oct 13); each can still be
  // changed on its own in the calendar's day window
  g.custPhoto = {};
  (g.customerIds || []).forEach(cid => { g.custPhoto[cid] = on; });
  saveFilterGroups();
  const sched = lsGet('scheduledFilterCleans') || [];
  let changed = false;
  sched.forEach(sc=>{
    if(sc && sc.groupId === g.id && sc.status !== 'done' && (sc.photoRequired !== false) !== on){ sc.photoRequired = on; changed = true; }
  });
  if(changed) lsSet('scheduledFilterCleans', sched);
}

function fgSetEmail(g, on){
  g.emailCustomer = on;
  saveFilterGroups();
  const sched = lsGet('scheduledFilterCleans') || [];
  let changed = false;
  sched.forEach(sc=>{
    if(sc && sc.groupId === g.id && sc.status !== 'done' && (sc.emailCustomer !== false) !== on){ sc.emailCustomer = on; changed = true; }
  });
  if(changed) lsSet('scheduledFilterCleans', sched);
}

      // {col, id}
function fgTickRange(col, id, on){
  const shift = fgTickShift;
  fgTickShift = false;
  const anchor = fgTickAnchor;
  fgTickAnchor = {col: col, id: id};
  if(!shift || !anchor || anchor.col !== col || anchor.id === id) return false;
  const shown = Array.from(document.querySelectorAll('#filterGroupList > [data-reorder-key]')).map(el => el.dataset.reorderKey);
  const a = shown.indexOf(anchor.id), b = shown.indexOf(id);
  if(a === -1 || b === -1) return false;
  shown.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(gid=>{
    const g = filterGroups.find(x => x && x.id === gid);
    if(g) (col === 'photo' ? fgSetPhoto : fgSetEmail)(g, on);
  });
  renderFilterGroups();
  return true;
}

function renderFilterGroups(){
  try{ updateFilterReplacementsButton(); }catch(e){}
  try{ fgSyncScheduled(); }catch(e){}
  // The calendar follows (Oct 18)
  wcalRefresh();
  setTimeout(()=>{ try{ const el = document.getElementById('filterGroupCount'); if(el) el.textContent = filterGroups.length ? fgCountText(fgShownGroups()) : ''; }catch(e){} }, 0);
  // Back after more than a minute away: every group starts closed
  if(onFilterGroupsPage()) closeGroupsIfAway();
  // Drawn first: with no groups at all this function stops early, and the
  // leftovers were never shown
  renderStrayFilterCleans();
  const container = document.getElementById('filterGroupList');
  if(!container) return;
  // The technician menu (All, then A-Z, then No technician); keeps its choice.
  // Filled before the no-groups stop (Dec 5), so every technician is there with no groups too.
  const techMenu = document.getElementById('filterGroupTech');
  let showTech = '';
  if(techMenu){
    const keep = techMenu.value;
    techMenu.innerHTML = '';
    [['', 'All technicians']].concat(technicians.slice()
        .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
        .map(t => [String(t.id), t.name || 'Technician']), [['none', 'No technician']])
      .forEach(([v, t]) => { const o = document.createElement('option'); o.value = v; o.textContent = t; techMenu.appendChild(o); });
    techMenu.value = Array.from(techMenu.options).some(o => o.value === keep) ? keep : '';
    showTech = techMenu.value;
  }
  if(filterGroups.length === 0){
    container.innerHTML = emptyState('No groups yet — create one to start batching filter cleans.');
    const selHost = document.getElementById('filterGroupSelBar');
    if(selHost) selHost.innerHTML = '';
    return;
  }
  container.innerHTML = '';

  // Customers added to a day on their own (Oct 14) aren't a group to list here
  const shownGroup = g => !g.solo && (!showTech || (showTech === 'none' ? !g.technicianId : String(g.technicianId || '') === showTech));
  if(!filterGroups.some(shownGroup)){
    const who = techMenu ? techMenu.options[techMenu.selectedIndex].textContent : '';
    container.insertAdjacentHTML('beforeend', emptyState(showTech === 'none' ? 'Every group has a technician.' : 'No groups for ' + who + '.'));
  }
  // Ten groups to a page, paged like the customer list (Oct 10)
  const fgShown = filterGroups.filter(shownGroup);
  const fgPages = Math.max(1, Math.ceil(fgShown.length / FILTER_GROUPS_PER_PAGE));
  if(filterGroupPage === 'last' || filterGroupPage > fgPages) filterGroupPage = fgPages;
  if(filterGroupPage < 1) filterGroupPage = 1;
  const fgOnPage = new Set(fgShown.slice((filterGroupPage - 1) * FILTER_GROUPS_PER_PAGE, filterGroupPage * FILTER_GROUPS_PER_PAGE).map(g => g.id));
  // Select multiple, on the counts' line (Oct 10): Select all takes every
  // group shown, on every page
  const fgSelHost = document.getElementById('filterGroupSelBar');
  if(fgSelHost) try{
    fgSelHost.innerHTML = '';
    const selRow = selectionBar('filterGroups', fgShown.map(g => g.id), 'filter clean group', ids=>{
      const gone = new Set(ids);
      // As deleting one group: filter cleans sent to a route and not done come off it
      lsSet('scheduledFilterCleans', (lsGet('scheduledFilterCleans') || []).filter(sc => !(sc && gone.has(sc.groupId) && sc.status !== 'done')));
      filterGroups = filterGroups.filter(g => !gone.has(g.id));
      saveFilterGroups();
    }, renderFilterGroups);
    selRow.style.margin = '0';
    selRow.style.display = 'flex';
    fgSelHost.appendChild(selRow);
  }catch(e){}   // early in start-up, before the selection helpers exist
  filterGroups.forEach(g=>{
    if(!shownGroup(g) || !fgOnPage.has(g.id)) return;
    const isOpen = openFilterGroupIds.has(g.id);

    const card = document.createElement('div');
    card.dataset.reorderKey = g.id;
    card.style.cssText = 'border:1px solid var(--line);border-radius:12px;padding:14px;margin-bottom:12px;background:#fff;';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;cursor:pointer;'
      + (isOpen ? 'margin-bottom:10px;' : '');
    head.title = isOpen ? 'Tap to collapse' : 'Tap to open';
    head.className = 'fg-head';   // lights up under the pointer
    head.addEventListener('click', (e)=>{
      if(e.target.closest('button') || e.target.closest('input') || e.target.closest('select')) return;
      // The right-hand side (Photo required, Email customer, Rename, Delete)
      // never opens the row, even between them (Oct 18)
      if(headRight.contains(e.target)) return;
      if(isOpen) openFilterGroupIds.delete(g.id); else openFilterGroupIds.add(g.id);
      renderFilterGroups();
    });

    const title = document.createElement('div');
    const nameEl = document.createElement('div');
    nameEl.style.cssText = "font-family:'Space Grotesk',sans-serif;font-size:16px;font-weight:700;";
    nameEl.textContent = g.name;
    const sub = document.createElement('div');
    sub.style.cssText = 'font-size:11.5px;color:var(--muted);margin-top:2px;';
    // The day and date in a column of their own on the right, just left of
    // Photo required, the same width on every row so they line up (Oct 3)
    const dateCol = document.createElement('div');
    dateCol.style.cssText = 'flex:0 0 112px;width:112px;font-size:13px;font-weight:600;color:var(--ink);white-space:nowrap;';
    const fillSub = ()=>{
      const n = (g.customerIds || []).length;
      const tech = technicianNameById(g.technicianId) || 'No technician';
      // How many are paused, so the row says why it is scheduling fewer than it lists (Dec 7)
      const held = (g.customerIds || []).filter(cid => fgPaused(g, cid)).length;
      sub.textContent = n + (n === 1 ? ' customer' : ' customers')
        + (held ? ' \u00b7 ' + held + ' paused' : '') + ' \u00b7 ' + tech;
      dateCol.textContent = g.date ? new Date(g.date + 'T12:00:00').toLocaleDateString(undefined,{weekday:'short', month:'short', day:'numeric'}) : 'No date';
    };
    fillSub();
    title.appendChild(nameEl);
    title.appendChild(sub);

    const leftWrap = document.createElement('div');
    leftWrap.style.cssText = 'display:flex;align-items:center;gap:10px;min-width:0;';
    // Drag by the grip to put the groups in any order
    const grip = document.createElement('span');
    grip.textContent = '\u2261';
    grip.title = 'Drag to reorder';
    grip.style.cssText = 'color:var(--muted);font-size:18px;flex-shrink:0;padding:0 2px;';
    grip.addEventListener('click', e => e.stopPropagation());
    let fgTick = null;
    try{ fgTick = selectionTick('filterGroups', g.id, renderFilterGroups); }catch(e){}
    if(fgTick){ fgTick.style.margin = '0'; leftWrap.appendChild(fgTick); }
    leftWrap.appendChild(grip);
    attachTouchReorder(grip, card, container, ':scope > [data-reorder-key]', keys=>{
      const byId = {};
      filterGroups.forEach(x => { byId[x.id] = x; });
      // Only the groups on screen swap places among themselves; any hidden by
      // the technician menu keep theirs
      const moved = keys.filter((k, i) => byId[k] && keys.indexOf(k) === i);
      const onScreen = new Set(moved);
      let at = 0;
      filterGroups = filterGroups.map(x => onScreen.has(x.id) ? byId[moved[at++]] : x);
      saveFilterGroups();
      renderFilterGroups();
    });
    const chev = document.createElement('span');
    chev.style.cssText = 'color:var(--muted);font-size:15px;flex-shrink:0;';
    chev.textContent = isOpen ? '\u2039' : '\u203A';
    leftWrap.appendChild(chev);
    leftWrap.appendChild(title);

    const renameBtn = document.createElement('button');
    renameBtn.type = 'button';
    renameBtn.className = 'btn btn-ghost';
    renameBtn.style.cssText = 'width:auto;padding:5px 10px;font-size:11.5px;flex-shrink:0;';
    renameBtn.textContent = 'Rename';
    renameBtn.addEventListener('click', async (e)=>{
      e.stopPropagation();
      const nm = await promptDialog('Rename this group', g.name);
      if(!nm) return;
      g.name = nm;
      saveFilterGroups();
      renderFilterGroups();
    });

    head.appendChild(leftWrap);

    const headRight = document.createElement('div');
    headRight.style.cssText = 'display:flex;align-items:center;gap:8px;margin-left:auto;flex-shrink:0;align-self:stretch;cursor:default;';

    // Every customer finished: the group goes back to how it was before it was
    // scheduled — no SCHEDULED badge, plain names (Oct 3)
    const fcDone = fgCleanStatus(g);
    if(g.finalized && fgLiveIds(g).length && fgLiveIds(g).every(cid => fcDone[cid] === 'done')){
      g.finalized = false;
      saveFilterGroups();
    }
    if(g.finalized){
      const badge = document.createElement('span');
      badge.style.cssText = 'background:var(--green);color:#fff;font-size:10.5px;font-weight:700;padding:4px 9px;border-radius:7px;flex-shrink:0;';
      // How many are still to be cleaned, out of everyone scheduled (Oct 11)
      // Counted in filter cleans (Dec 5): a customer with three filters is three of them
      const live = fgLiveIds(g).reduce((a, cid) => a.concat((fgFilterPicks(g, cid) || [null]).map(p => [cid, p])), []);
      const left = live.filter(([cid, p]) => (p ? fgCleanState(g, cid, p.key) : fcDone[cid]) !== 'done').length;
      badge.textContent = 'SCHEDULED';
      const tally = document.createElement('span');
      tally.style.cssText = "display:inline-block;margin-left:6px;padding-left:7px;border-left:1px solid rgba(255,255,255,.45);font-family:'JetBrains Mono',monospace;";
      tally.textContent = left + '/' + live.length;
      badge.appendChild(tally);
      badge.title = left + ' of ' + live.length + (live.length === 1 ? ' filter clean' : ' filter cleans') + ' still to do';
      // An × shows on the right when the pointer is over it (Nov 9): asks, then takes the group off the schedule
      const xOff = document.createElement('span');
      xOff.textContent = '\u00d7';
      xOff.setAttribute('role', 'button'); xOff.setAttribute('aria-label', 'Remove this group from the schedule');
      xOff.style.cssText = 'display:inline-block;max-width:0;overflow:hidden;opacity:0;margin-left:0;font-size:14px;line-height:1;vertical-align:-1px;cursor:pointer;transition:max-width .12s,opacity .12s,margin-left .12s;';
      badge.addEventListener('mouseenter', ()=>{ xOff.style.maxWidth = '14px'; xOff.style.opacity = '1'; xOff.style.marginLeft = '7px'; });
      badge.addEventListener('mouseleave', ()=>{ xOff.style.maxWidth = '0'; xOff.style.opacity = '0'; xOff.style.marginLeft = '0'; });
      xOff.addEventListener('click', async e=>{
        e.stopPropagation();
        const ok = await confirmDialog('Are you sure you would like to remove \u201c' + (g.name || 'this group') + '\u201d from the schedule? It comes off the calendar and the technician\u2019s route, except any filter cleans already done.', 'Remove');
        if(!ok) return;
        // The group as it stands now (Dec 5): a sync while the question was up may have
        // replaced the list, and the old object's changes would not have been saved
        const live = fgLiveGroup(g);
        if(!live){ renderFilterGroups(); showToast('That group is no longer here'); return; }
        unscheduleFilterGroup(live);
        live.date = '';
        saveFilterGroups();
        renderFilterGroups();
        showToast((live.name || 'Group') + ' taken off the schedule');
      });
      badge.appendChild(xOff);
      headRight.appendChild(badge);
    } else {
      // Not scheduled yet (Nov 9): the button takes the badge's place
      const schBtn = document.createElement('button');
      schBtn.type = 'button';
      schBtn.className = 'btn btn-ghost';
      schBtn.style.cssText = 'width:auto;padding:5px 10px;font-size:11.5px;flex-shrink:0;';
      schBtn.textContent = 'Schedule';
      schBtn.addEventListener('click', e=>{ e.stopPropagation(); fgScheduleWindow(g); });
      headRight.appendChild(schBtn);
    }
    // Photo required, per group, on unless unticked (Oct 3). Just left of Rename.
    const photoReq = document.createElement('label');
    // The whole column is the press (Oct 18): top to bottom of the row
    photoReq.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--ink);cursor:pointer;flex-shrink:0;align-self:stretch;margin:-6px 0;padding:6px;border-radius:8px;';
    photoReq.title = 'The technician must take a photo before submitting each filter clean';
    const photoBox = document.createElement('input');
    photoBox.type = 'checkbox';
    photoBox.checked = g.photoRequired !== false;
    photoBox.style.cssText = 'margin:0;';
    photoReq.appendChild(photoBox);
    photoReq.appendChild(document.createTextNode('Photo required'));
    // Shift noted as the press starts: the label passes the click on to its box
    photoBox.dataset.ownShift = '1';   // its own Shift-click ranges
    photoReq.addEventListener('pointerdown', e=>{ fgTickShift = e.shiftKey; });
    photoReq.addEventListener('click', e => e.stopPropagation());     // not a press on the row
    photoBox.addEventListener('change', ()=>{
      if(fgTickRange('photo', g.id, photoBox.checked)) return;
      fgSetPhoto(g, photoBox.checked);
    });
    // No date on the groups list (Oct 13): days are set on the Schedules calendar
    headRight.appendChild(photoReq);
    // Email customer, per group, on unless unticked (Oct 11): off, the filter
    // clean report isn't emailed to the customer. Between Photo required and Rename.
    const emailReq = document.createElement('label');
    emailReq.style.cssText = 'display:inline-flex;align-items:center;gap:6px;font-size:12.5px;font-weight:600;color:var(--ink);cursor:pointer;flex-shrink:0;align-self:stretch;margin:-6px 0;padding:6px;border-radius:8px;';
    emailReq.title = 'Email each customer their filter clean report when it\u2019s done';
    const emailBox = document.createElement('input');
    emailBox.type = 'checkbox';
    emailBox.checked = g.emailCustomer !== false;
    emailBox.style.cssText = 'margin:0;';
    emailReq.appendChild(emailBox);
    emailReq.appendChild(document.createTextNode('Email customer'));
    // Shift noted as the press starts: the label passes the click on to its box
    emailBox.dataset.ownShift = '1';   // its own Shift-click ranges
    emailReq.addEventListener('pointerdown', e=>{ fgTickShift = e.shiftKey; });
    emailReq.addEventListener('click', e => e.stopPropagation());
    emailBox.addEventListener('change', ()=>{
      if(fgTickRange('email', g.id, emailBox.checked)) return;
      fgSetEmail(g, emailBox.checked);
    });
    headRight.appendChild(emailReq);
    // Rename sits just left of the bin (Oct 3)
    headRight.appendChild(renameBtn);

    const headDelBtn = document.createElement('button');
    headDelBtn.type = 'button';
    headDelBtn.className = 'btn btn-ghost';
    headDelBtn.style.cssText = 'width:auto;padding:5px 10px;font-size:11.5px;color:var(--rust);border-color:#EFC9BC;flex-shrink:0;';
    headDelBtn.textContent = 'Delete group';
    headDelBtn.addEventListener('click', async (e)=>{
      e.stopPropagation();
      const ok = await confirmDialog('Delete "' + g.name + '"? Any filter cleans already sent to a route will be removed too.');
      if(!ok) return;
      if(!fgLiveGroup(g)){ renderFilterGroups(); showToast('That group is no longer here'); return; }
      let sched = lsGet('scheduledFilterCleans') || [];
      sched = sched.filter(s => s.groupId !== g.id || s.status === 'done');
      lsSet('scheduledFilterCleans', sched);
      filterGroups = filterGroups.filter(x => x.id !== g.id);
      saveFilterGroups();
      renderFilterGroups();
      showToast('Group deleted');
    });
    headRight.appendChild(headDelBtn);
    head.appendChild(headRight);
    card.appendChild(head);

    if(!isOpen){
      container.appendChild(card);
      return;
    }

    // Customers, date, technician
    const controls = document.createElement('div');
    controls.style.cssText = 'display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:10px;';

    const dateInput = document.createElement('input');
    dateInput.type = 'date'; dateInput.setAttribute('data-nopast', '1');
    dateInput.value = g.date || '';
    dateInput.style.cssText = 'flex:1;min-width:150px;';
    // Saved as it changes, and the heading's date updated in place: no redraw at
    // all. Redrawing while typing replaced the box mid-year; redrawing on leaving
    // it replaced whatever was being clicked next, so the click was lost.
    dateInput.addEventListener('change', ()=>{
      g.date = dateInput.value;
      saveFilterGroups();
      // Filter cleans already sent to the route move to the new date, until
      // they're done (Oct 11). An emptied box leaves them where they are.
      if(g.date){
        const sched = lsGet('scheduledFilterCleans') || [];
        let changed = false;
        sched.forEach(sc=>{
          if(sc && sc.groupId === g.id && sc.status !== 'done' && sc.date !== g.date){
            sc.date = g.date; changed = true;
          }
        });
        if(changed) lsSet('scheduledFilterCleans', sched);
      }
      fillSub();
    });
    // No date box here (Oct 13): groups go on days from the Schedules calendar

    const techSel = document.createElement('select');
    techSel.style.cssText = 'flex:1;min-width:150px;';
    techSel.innerHTML = '<option value="">Assign technician</option>';
    technicians.forEach(t=>{
      const o = document.createElement('option');
      o.value = t.id; o.textContent = t.name;
      if(g.technicianId === t.id) o.selected = true;
      techSel.appendChild(o);
    });
    techSel.addEventListener('change', ()=>{ g.technicianId = techSel.value; saveFilterGroups(); renderFilterGroups(); });
    controls.appendChild(techSel);

    card.appendChild(controls);

    // Member list
    if((g.customerIds || []).length){
      const members = document.createElement('div');
      members.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin-bottom:10px;';
      (g.customerIds || []).forEach(cid=>{
        const cust = customers.find(x => x.id === cid);
        if(!cust) return;
        const chip = document.createElement('span');
        chip.dataset.reorderKey = cid;
        chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;background:var(--teal-pale);color:var(--ink);font-size:12px;font-weight:600;padding:4px 8px;border-radius:8px;';
        // Drag by the grip: this order is the order on the technician's phone
        const cgrip = document.createElement('span');
        cgrip.textContent = '\u2261';
        cgrip.title = 'Drag to reorder \u2014 the order the technician sees';
        cgrip.style.cssText = 'color:var(--muted);font-size:14px;line-height:1;';
        chip.appendChild(cgrip);
        // On a scheduled group, each name shows where it's up to (Oct 3):
        // a clock and a dark outline while it's waiting, a green tick once done
        // Gold with a clock while scheduled and waiting; green with a tick for a
        // month after it's done; plain teal otherwise (Oct 10)
        const state = fgChipState(g, cid);
        if(state === 'done'){
          chip.style.background = '#E3F1E8';
          chip.style.color = 'var(--green)';
          chip.title = 'Filter clean done';
          const tick = document.createElement('span');
          tick.textContent = '\u2713';
          tick.style.cssText = 'font-weight:800;font-size:13px;line-height:1;';
          chip.appendChild(tick);
        } else if(state === 'scheduled'){
          chip.style.background = '#FBF1DD';
          chip.style.color = '#8A5E0B';
          chip.title = 'Scheduled \u2014 not done yet';
          const clock = document.createElement('span');
          clock.innerHTML = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 7v5l3 2" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>';
          clock.style.cssText = 'display:inline-flex;line-height:1;';
          chip.appendChild(clock);
        }
        chip.appendChild(document.createTextNode(displayName(cust.name)));
        // Pause / resume this customer in this group (Oct 3)
        const paused = fgPaused(g, cid);
        if(paused){
          // Paused: the red style, so it stands out as left out (Oct 3)
          chip.style.background = '#FBE9E5';
          chip.style.color = 'var(--rust)';
          chip.style.boxShadow = 'inset 0 0 0 1.5px #EFC0B4';
          chip.lastChild.textContent = displayName(cust.name);
          chip.title = 'Paused in this group \u2014 not scheduled or emailed';
        }
        const pause = document.createElement('button');
        pause.type = 'button';
        pause.title = paused ? 'Resume \u2014 schedule and email them with this group again' : 'Pause \u2014 leave them out when this group is scheduled or emailed';
        pause.setAttribute('aria-label', pause.title);
        pause.innerHTML = paused
          ? '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path d="M8 5l11 7-11 7z" fill="currentColor"/></svg>'
          : '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>';
        pause.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;border-radius:6px;'
          + 'border:1px solid ' + (paused ? '#EFC0B4' : 'var(--line)') + ';background:#fff;color:' + (paused ? 'var(--rust)' : 'var(--muted)') + ';cursor:pointer;padding:0;';
        pause.addEventListener('click', e=>{
          e.stopPropagation();
          const list = Array.isArray(g.pausedIds) ? g.pausedIds.slice() : [];
          const at = list.indexOf(cid);
          if(at === -1) list.push(cid); else list.splice(at, 1);
          g.pausedIds = list;
          saveFilterGroups();
          renderFilterGroups();
          showToast(displayName(cust.name) + (at === -1 ? ' paused in ' : ' back in ') + (g.name || 'this group'));
        });
        chip.appendChild(pause);
        attachTouchReorder(cgrip, chip, members, ':scope > [data-reorder-key]', keys=>{
          const known = new Set(g.customerIds);
          const next = keys.filter(k => known.has(k));
          g.customerIds.forEach(k => { if(next.indexOf(k) === -1) next.push(k); });
          g.customerIds = next;
          saveFilterGroups();
          setFilterCleanOrder(g);
          renderFilterGroups();
        });
        if(true){
          const x = document.createElement('button');
          x.type = 'button';
          x.textContent = '×';
          x.style.cssText = 'border:none;background:none;color:var(--rust);cursor:pointer;font-size:14px;line-height:1;padding:0;';
          x.addEventListener('click', ()=>{
            g.customerIds = g.customerIds.filter(id => id !== cid);
            saveFilterGroups();
            renderFilterGroups();
          });
          chip.appendChild(x);
        }
        // Their filters (Dec 5): a customer with more than one shows how many, and opens
        // to the list when that is clicked. What is turned off stays off \u2014 it is kept on
        // the group, and its filter clean comes off the app, as on the calendar.
        {
          const picks = fgFilterPicks(g, cid);
          if(picks){
            const all = custFilterList(cust);
            const openKey = g.id + '|' + cid;
            const isOpenF = fgOpenFilters.has(openKey);
            const top = document.createElement('span');
            top.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';
            while(chip.firstChild) top.appendChild(chip.firstChild);
            chip.appendChild(top);
            chip.style.flexDirection = 'column';
            chip.style.alignItems = 'stretch';
            chip.style.gap = '3px';
            const toggle = document.createElement('button');
            toggle.type = 'button';
            toggle.style.cssText = 'display:inline-flex;align-items:center;gap:4px;border:1px solid #BFDCD8;background:#fff;'
              + 'color:var(--ink);border-radius:7px;padding:2px 7px;font-size:11px;font-weight:700;cursor:pointer;line-height:1.4;white-space:nowrap;';
            const tText = document.createElement('span');
            tText.textContent = picks.length === all.length ? all.length + ' filters' : picks.length + ' of ' + all.length + ' filters';
            const chev = document.createElement('span');
            chev.textContent = '\u203A';
            chev.style.cssText = 'display:inline-block;font-size:13px;line-height:1;transform:rotate(' + (isOpenF ? '90' : '0') + 'deg);';
            toggle.appendChild(tText); toggle.appendChild(chev);
            toggle.title = isOpenF ? 'Hide their filters' : 'Show their filters';
            toggle.setAttribute('aria-expanded', isOpenF ? 'true' : 'false');
            toggle.dataset.fgFilters = openKey;
            toggle.addEventListener('click', e=>{
              e.stopPropagation();
              if(isOpenF) fgOpenFilters.delete(openKey); else fgOpenFilters.add(openKey);
              renderFilterGroups();
            });
            top.insertBefore(toggle, top.querySelector('button'));
            if(isOpenF){
              const fl = document.createElement('span');
              fl.style.cssText = 'display:flex;flex-wrap:wrap;gap:3px 9px;padding:1px 0 1px 19px;';
              all.forEach(f=>{
                const on = picks.some(p => p.key === f.key);
                const l = document.createElement('label');
                // Left out: the name goes gray rather than being crossed through
                l.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:600;cursor:pointer;'
                  + 'color:' + (on ? 'var(--ink)' : 'var(--muted)') + ';';
                l.title = on ? f.label + ' \u2014 cleaned with this group' : f.label + ' \u2014 left out';
                const cb = document.createElement('input');
                cb.type = 'checkbox';
                cb.checked = on;
                cb.style.cssText = 'margin:0;';
                cb.dataset.fgFilter = f.key;
                cb.addEventListener('click', e => e.stopPropagation());
                cb.addEventListener('change', ()=>{
                  const cur = (fgFilterPicks(g, cid) || []).map(p => p.key);
                  const next = cb.checked ? cur.concat([f.key]) : cur.filter(k => k !== f.key);
                  if(!next.length){
                    cb.checked = true;
                    showToast('Keep at least one filter, or pause ' + displayName(cust.name) + ' in this group');
                    return;
                  }
                  // The group as it stands now, never a copy a redraw has replaced (Dec 5)
                  const live = (typeof fgLiveGroup === 'function' ? fgLiveGroup(g) : g) || g;
                  live.filterPick = live.filterPick || {};
                  if(next.length === all.length) delete live.filterPick[cid]; else live.filterPick[cid] = next;
                  saveFilterGroups();
                  renderFilterGroups();
                  showToast(displayName(cust.name) + ' \u00b7 ' + f.label + (cb.checked ? ' on' : ' off, and off the app'));
                });
                const t = document.createElement('span');
                t.textContent = f.label;
                l.appendChild(cb); l.appendChild(t);
                fl.appendChild(l);
              });
              chip.appendChild(fl);
            }
          }
        }
        members.appendChild(chip);
      });
      card.appendChild(members);
    }

    // Actions
    const actions = document.createElement('div');
    actions.className = 'btn-row';

    const addBtn = document.createElement('button');
    addBtn.className = 'btn btn-ghost';
    addBtn.style.cssText = 'width:auto;padding:7px 12px;font-size:12.5px;';
    addBtn.textContent = '+ Add customers';
    addBtn.addEventListener('click', ()=> openGroupCustomerPicker(g));
    actions.appendChild(addBtn);

    // No Save button: every change to a group (name, date, technician, its
    // customers and their order) is saved the moment it's made

    card.appendChild(actions);
    container.appendChild(card);
  });
  if(fgShown.length > FILTER_GROUPS_PER_PAGE){
    const pager = buildListPager(filterGroupPage, fgPages, fgShown.length, pg=>{
      filterGroupPage = pg;
      renderFilterGroups();
      const sec = document.getElementById('wcFiltersSection');
      if(sec) sec.scrollIntoView({block: 'start'});
    }, 'margin-top:16px;padding-top:14px;border-top:1px solid var(--line);');
    container.appendChild(pager);
  }
  renderStrayFilterCleans();
}

// Schedule a group from the Filter cleans tab (Nov 9): a month calendar in a window,
// each day showing what's already on it, one day picked, then the group goes on that
// day and onto its technician's route.
function fgScheduleWindow(g){
  if(!(g.customerIds || []).length){ showToast('Add customers to this group first'); return; }
  if(!fgLiveIds(g).length){ showToast('Everyone in this group is paused'); return; }
  if(g.solo ? fgLiveIds(g).some(cid => !fgCustTech(g, cid)) : !g.technicianId){ showToast('Assign a technician first'); return; }
  // The same window as the Drains tab's Schedule (Nov 10): a month with what's on
  // each day as coloured tags, hover a day for the jobs under each technician,
  // click a day to put the group on it.
  let month = pdToday().slice(0, 7);
  const n = fgLiveIds(g).length;
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:460px;width:100%;">'
    + '<h3 style="font-size:15px;margin:0 0 2px;"></h3>'
    + '<div style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></div>'
    + '<div data-cal></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-cancel style="flex:1;">Cancel</button></div></div>';
  document.body.appendChild(overlay);
  overlay.querySelector('h3').textContent = 'Schedule ' + (g.name || 'this group');
  overlay.querySelector('[data-sub]').textContent = n + (n === 1 ? ' customer' : ' customers') + ' · click a day to put them on it';
  const close = ()=>{ pdDayTip(null); overlay.remove(); };
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.addEventListener('click', e=>{ if(e.target === overlay) close(); });   // outside click closes
  const host = overlay.querySelector('[data-cal]');
  const niceLong = iso => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric'});
  const draw = ()=>{
    pdDayTip(null);
    const [yy, mm] = month.split('-').map(Number);
    host.innerHTML = '';
    const nav = document.createElement('div');
    nav.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;margin-bottom:10px;';
    const arrow = (text, delta, title)=>{
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'btn btn-ghost';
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
      const past = iso < today;
      const jobs = pdDayJobs(iso);
      const any = PD_DAY_KINDS.some(([k]) => jobs[k].length);
      const cell = document.createElement('div');
      cell.className = past ? '' : 'press-row';
      cell.style.cssText = 'border:1px solid var(--line);border-radius:8px;padding:4px 5px;background:#fff;min-width:0;display:flex;flex-direction:column;gap:4px;'
        + (past ? 'opacity:.45;cursor:default;' : 'cursor:pointer;');
      const num = document.createElement('div');
      num.style.cssText = 'font-size:11.5px;font-weight:700;' + (iso === today ? 'color:#fff;background:var(--teal-deep);border-radius:50%;width:20px;height:20px;display:flex;align-items:center;justify-content:center;' : '');
      num.textContent = d;
      cell.appendChild(num);
      if(any){
        const tags = document.createElement('div');
        tags.style.cssText = 'display:flex;flex-wrap:wrap;gap:2px;';
        PD_DAY_KINDS.forEach(([k])=>{
          const c = jobs[k].length; if(!c) return;
          const col = CAL_JOB_COLOURS[k];
          const t = document.createElement('b');
          t.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:9px;font-weight:700;letter-spacing:.03em;padding:2px 4px;border-radius:4px;line-height:1.1;color:" + col[1] + ';background:' + col[0] + ';';
          t.textContent = k + (c > 1 ? ' ' + c : '');
          tags.appendChild(t);
        });
        cell.appendChild(tags);
      }
      cell.title = '';
      if(past) cell.title = 'In the past';
      if(any){
        cell.addEventListener('mouseenter', ()=>{ cell.style.boxShadow = '0 0 0 2px var(--teal-mid, #1F8A8C)'; pdDayTip(cell, iso, jobs); });
        cell.addEventListener('mouseleave', ()=>{ cell.style.boxShadow = ''; pdDayTip(null); });
      } else if(!past) cell.title = 'Put ' + (g.name || 'this group') + ' on ' + pdDate(iso);
      if(!past) cell.addEventListener('click', e=>{
        e.stopPropagation();
        const live = fgLiveGroup(g);
        if(!live){ close(); renderFilterGroups(); showToast('That group is no longer here'); return; }
        live.date = iso;
        live.custHold = {};
        scheduleFilterGroup(live);
        saveFilterGroups();
        renderFilterGroups();
        close();
        showToast((live.name || 'Group') + ' scheduled for ' + niceLong(iso));
      });
      grid.appendChild(cell);
    }
    host.appendChild(grid);
  };
  draw();
}

async function finalizeFilterGroup(g){
  if(!(g.customerIds || []).length){ showToast('Add customers to this group first'); return; }
  if(!g.date){ showToast('Give this group a date first'); return; }
  if(!g.technicianId){ showToast('Assign a technician first'); return; }

  const tech = technicians.find(t => t.id === g.technicianId);
  const d = new Date(g.date + 'T12:00:00');
  const ok = await confirmDialog('Send ' + g.customerIds.length +
    (g.customerIds.length === 1 ? ' filter clean' : ' filter cleans') + ' to ' +
    (tech ? tech.name : 'this technician') + "'s route on " +
    d.toLocaleDateString(undefined,{weekday:'long', month:'long', day:'numeric'}) + '?', 'Send');
  if(!ok) return;

  // The group as it stands now (Dec 5): a sync while the question was up may have replaced it
  const live = fgLiveGroup(g);
  if(!live){ renderFilterGroups(); showToast('That group is no longer here'); return; }
  g = live;

  // The round's time first: each clean's id is worked out from it (Dec 4)
  g.scheduledAt = new Date().toISOString();
  let sched = lsGet('scheduledFilterCleans') || [];
  sched = sched.filter(s => s.groupId !== g.id || s.status === 'done');
  // Re-finalizing replaces this group's previous schedule rather than stacking
  sched = sched.filter(s => s.groupId !== g.id || s.status === 'done');
  fgLiveIds(g).forEach((cid, i)=>{
    (fgFilterPicks(g, cid) || [null]).forEach(pick=>{
      sched.push(fgFilterTag({
        id: weirFilterCleanId(g, cid, pick && pick.key, x => sched.some(y => y && y.id === x)),
        groupId: g.id,
        groupName: g.name,
        customerId: cid,
        technicianId: g.technicianId,
        date: g.date,
        order: i,            // the group's order, kept on the technician's phone
        photoRequired: g.photoRequired !== false,   // the group's Photo required (Oct 3)
        emailCustomer: g.emailCustomer !== false,   // the group's Email customer (Oct 11)
        status: 'scheduled'
      }, pick));
    });
  });
  lsSet('scheduledFilterCleans', sched);

  g.finalized = true;
  saveFilterGroups();
  renderFilterGroups();
  showToast('Filter cleans sent to ' + (tech ? tech.name : 'technician'));
}

// opts (Oct 8, for pool drain groups): save, done and hint replace the filter
// clean ones; without opts it behaves exactly as before
function openGroupCustomerPicker(g, opts){
  opts = opts || {};
  const saveGroup = opts.save || saveFilterGroups;
  const afterClose = opts.done || renderFilterGroups;
  // only (Oct 9): just some customers, e.g. one technician's
  const active = customers.filter(c => c.active !== false && !c.oneTime && (!opts.only || opts.only(c)));
  if(active.length === 0){ showToast('No customers yet'); return; }

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:440px;max-height:80vh;display:flex;flex-direction:column;">
      <div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 4px;">
        <h3 style="font-size:15px;margin:0;">Add customers to ${g.name}</h3>
        <!-- How many are ticked, kept up to date (Oct 2) -->
        <span id="gcpCount" style="flex:0 0 auto;font-family:'JetBrains Mono',monospace;font-size:12px;font-weight:600;color:var(--ink);white-space:nowrap;"></span>
      </div>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">${opts.hint || 'Tick everyone who needs a filter clean in this batch.'}</p>
      <div style="position:relative;margin-bottom:10px;">
        <input id="gcpSearch" placeholder="Search by name, address, phone, or email" autocomplete="off">
        <button type="button" id="gcpSearchClear" hidden style="display:none !important;position:absolute;right:9px;top:50%;transform:translateY(-50%);height:24px;width:24px;padding:0;border:none;background:none;color:var(--muted);font-size:16px;line-height:1;cursor:pointer;">×</button>
      </div>
      <div id="gcpList" style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:4px 8px;margin-bottom:14px;"></div>
      <div class="btn-row">
        <button class="btn btn-primary" id="gcpDone" style="flex:1;">Done</button>
        <button class="btn btn-ghost" id="gcpCancel" style="width:auto;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const listEl = overlay.querySelector('#gcpList');
  const searchEl = overlay.querySelector('#gcpSearch');
  const countEl = overlay.querySelector('#gcpCount');
  const activeIds = new Set(active.map(c => c.id));
  const drawCount = ()=>{
    const n = (g.customerIds || []).filter(id => activeIds.has(id)).length;
    countEl.textContent = n + (n === 1 ? ' customer' : ' customers');
  };
  const clearEl = overlay.querySelector('#gcpSearchClear');

  function applyGcpSearch(){
    const t = searchEl.value.trim().toLowerCase();
    clearEl.style.display = 'none';   // no × here: a click on the box empties it
    let shown = 0;
    listEl.querySelectorAll('label').forEach(row=>{
      const hay = row.dataset.search || '';
      const match = !t || hay.includes(t);
      row.style.display = match ? 'flex' : 'none';
      if(match) shown++;
    });
    const none = listEl.querySelector('.gcp-none');
    if(none) none.remove();
    if(shown === 0){
      const msg = document.createElement('div');
      msg.className = 'gcp-none';
      msg.style.cssText = 'padding:12px 4px;font-size:12.5px;color:var(--muted);';
      msg.textContent = 'No customers match that search.';
      listEl.appendChild(msg);
    }
    // Someone not on the list, by name (Nov 5)
    const oldAdd = listEl.querySelector('[data-add-name]');
    if(oldAdd) oldAdd.remove();
    const addR = jobNameOnlyRow(searchEl.value, (name, keep)=>{
      const c = addNameOnlyCustomer(name, keep);
      if(g.technicianId && !c.technicianId){ c.technicianId = String(g.technicianId); try{ saveCustomers(); }catch(e){ weirProblem('openGroupCustomerPicker', e); } }
      g.customerIds = g.customerIds || [];
      if(g.customerIds.indexOf(c.id) === -1) g.customerIds.push(c.id);
      activeIds.add(c.id);
      searchEl.value = '';
      saveGroup();
      drawCount();
      addRowFor(c);
      applyGcpSearch();
    }, 'padding:8px 4px;cursor:pointer;border-bottom:1px solid var(--line);font-size:13px;');
    if(addR){ addR.setAttribute('data-add-name', '1'); listEl.insertBefore(addR, listEl.firstChild); }
  }

  searchEl.addEventListener('input', applyGcpSearch);
  clearEl.addEventListener('click', ()=>{
    searchEl.value = '';
    applyGcpSearch();
    searchEl.focus();
  });
  // Coming back to the search box (clicking or tabbing into it from elsewhere)
  // empties it for a fresh name, and nothing comes back. While it's already
  // being typed in, it's a normal box: clicks move the cursor, drags highlight.
  const emptyForFresh = ()=>{
    if(document.activeElement === searchEl) return;   // already typing here
    if(!searchEl.value) return;
    searchEl.value = '';
    applyGcpSearch();
  };
  searchEl.addEventListener('mousedown', emptyForFresh);
  searchEl.addEventListener('touchstart', emptyForFresh, {passive: true});
  searchEl.addEventListener('focus', ()=>{
    // The focus that follows a click from elsewhere: empty it (the mousedown
    // above has usually done so already)
    if(!searchEl.value) return;
    searchEl.value = '';
    applyGcpSearch();
  });
  // Ready to type the moment the window opens (after the click that opened it
  // has finished, so nothing takes the cursor back)
  setTimeout(()=>{ try{ searchEl.focus(); }catch(e){} }, 60);

  const addRowFor = (cust)=>{
      const lbl = document.createElement('label');
      lbl.dataset.search = [cust.name, cust.address, cust.phone, cust.email]
        .filter(Boolean).join(' ').toLowerCase();
      lbl.className = 'press-row';   // lights up under the pointer
      lbl.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 6px;border-bottom:1px solid var(--line);cursor:pointer;font-size:13.5px;border-radius:6px;';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.style.width = 'auto';
      cb.checked = (g.customerIds || []).includes(cust.id);
      cb.addEventListener('change', ()=>{
        if(!Array.isArray(g.customerIds)) g.customerIds = [];
        if(cb.checked){
          if(!g.customerIds.includes(cust.id)) g.customerIds.push(cust.id);
        } else {
          g.customerIds = g.customerIds.filter(id => id !== cust.id);
        }
        saveGroup();
        drawCount();
      });
      lbl.appendChild(cb);
      const txt = document.createElement('span');
      nameWithAddress(txt, cust);
      lbl.appendChild(txt);
      listEl.appendChild(lbl);
  };
  active.slice().sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name))).forEach(addRowFor);

  drawCount();
  const cleanup = ()=>{ document.body.removeChild(overlay); afterClose(); };
  overlay.querySelector('#gcpDone').addEventListener('click', cleanup);
  overlay.querySelector('#gcpCancel').addEventListener('click', cleanup);
}
