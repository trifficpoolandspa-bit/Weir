// app-02-functions-photo-storage.js
// Part 2 of 8 of the phone app's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function photoDbDo(mode, fn){
  return openPhotoDb().then(db => new Promise((resolve, reject)=>{
    const tx = db.transaction(PHOTO_STORE, mode);
    const store = tx.objectStore(PHOTO_STORE);
    let req;
    try{ req = fn(store); }
    catch(e){ reject(e); return; }
    tx.oncomplete = ()=> resolve(req && 'result' in req ? req.result : undefined);
    tx.onerror = ()=> reject(tx.error || new Error('transaction failed'));
  }));
}

async function resolvePhoto(v){
  if(!v) return null;
  if(isPhotoRef(v)){
    const id = v.slice(PHOTO_REF.length);
    const here = await loadPhotoData(id);
    if(here) return here;
    // Let go after 30 days: fetch it back from the office
    if(typeof syncFetchPhoto === 'function'){
      const fromOffice = await syncFetchPhoto(id);
      if(fromOffice){
        try{ await savePhotoData(id, fromOffice); }catch(e){ weirProblem('resolvePhoto', e); }
        return fromOffice;
      }
    }
    return null;
  }
  return v;                                  // still held inline
}

// Writes an image to the database and hands back the reference to store
async function storePhoto(dataUrl, hint){
  if(!dataUrl) return null;
  if(isPhotoRef(dataUrl)) return dataUrl;    // already stored
  const id = (hint || 'photo') + '_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
  try{
    await savePhotoData(id, dataUrl);
    return PHOTO_REF + id;
  }catch(e){
    weirProblem('photo save', e, 'kept inside the record instead');
    return dataUrl;                          // database unavailable — keep it inline
  }
}

// Moves every photo on a reading into the database, returning the reading
async function storeReadingPhotos(reading, hint){
  if(!reading) return reading;
  for(const field of ['photo','beforePhoto','gatePhoto']){
    if(reading[field]) reading[field] = await storePhoto(reading[field], hint + '_' + field);
  }
  for(const field of ['photoMore','beforePhotoMore','gatePhotoMore']){
    if(!Array.isArray(reading[field])) continue;
    for(let i = 0; i < reading[field].length; i++){
      if(reading[field][i]) reading[field][i] = await storePhoto(reading[field][i], hint + '_' + field + (i + 2));
    }
  }
  if(reading.customPhotos){
    for(const id of Object.keys(reading.customPhotos)){
      if(reading.customPhotos[id]){
        reading.customPhotos[id] = await storePhoto(reading.customPhotos[id], hint + '_' + id);
      }
    }
  }
  if(Array.isArray(reading.repairs)){
    for(let i = 0; i < reading.repairs.length; i++){
      const it = reading.repairs[i];
      if(it && it.photo) it.photo = await storePhoto(it.photo, hint + '_repair' + (i + 1));
    }
  }
  return reading;
}

function readingsStorageKey(customerId, type){
  return (type === 'spa' ? 'spaReadings:' : 'readings:') + customerId;
}

function readingsCacheKey(customerId, type){
  return (type === 'spa' ? 'spa:' : 'pool:') + customerId;
}

async function loadReadings(customerId, type='pool'){
  const cacheKey = readingsCacheKey(customerId, type);
  if(readingsCache[cacheKey]) return readingsCache[cacheKey];
  const stored = lsGet(readingsStorageKey(customerId, type));
  const list = stored || [];
  readingsCache[cacheKey] = list;
  return list;
}

// Walks the stored readings and reports what is old, without changing anything
function surveyOldPhotos(){
  const cutoff = photoCutoffDate().getTime();
  const warnFrom = cutoff + PHOTO_WARN_DAYS * 86400000;

  let expiring = 0, expired = 0, oldest = null;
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
        if(oldest === null || t < oldest) oldest = t;
        if(t < cutoff) expired += n;
        else if(t < warnFrom) expiring += n;
      });
    }
  }catch(e){ return {expiring:0, expired:0, oldest:null}; }

  return {expiring, expired, oldest};
}

// Removes photos from visits older than the keep window. The readings stay —
// only the images go, so the chemistry history is never lost.
async function removeExpiredPhotos(){
  const cutoff = photoCutoffDate().getTime();
  let removed = 0;

  try{
    for(let i = 0; i < localStorage.length; i++){
      const full = localStorage.key(i);
      if(!full || full.indexOf(STORAGE_PREFIX) !== 0) continue;
      const key = full.slice(STORAGE_PREFIX.length);
      if(!(key.indexOf('readings:') === 0 || key.indexOf('spaReadings:') === 0
           || key.indexOf('fountainReadings:') === 0)) continue;

      const list = lsGet(key);
      if(!Array.isArray(list)) continue;

      let changed = false;
      for(const r of list){
        if(!r || !r.date) continue;
        const t = new Date(r.date).getTime();
        if(isNaN(t) || t >= cutoff) continue;

        for(const f of ['photo','beforePhoto','gatePhoto']){
          if(r[f]){
            if(isPhotoRef(r[f])) await deletePhotoData(r[f].slice(PHOTO_REF.length));
            r[f] = null;
            removed++; changed = true;
          }
        }
        if(r.customPhotos){
          for(const id of Object.keys(r.customPhotos)){
            if(r.customPhotos[id]){
              if(isPhotoRef(r.customPhotos[id])) await deletePhotoData(r.customPhotos[id].slice(PHOTO_REF.length));
              r.customPhotos[id] = null;
              removed++; changed = true;
            }
          }
        }
      }
      if(changed) lsSet(key, list);
    }
    readingsCache = {};
    lsSet('lastPhotoCleanup', new Date().toISOString());
  }catch(e){
    console.warn('Photo cleanup stopped early:', e);
  }
  return removed;
}

async function migrateVisitPhotos(){
  if(lsGet('visitPhotosMigrated')) return;
  let moved = 0;
  try{
    for(let i = 0; i < localStorage.length; i++){
      const full = localStorage.key(i);
      if(!full || full.indexOf(STORAGE_PREFIX) !== 0) continue;
      const key = full.slice(STORAGE_PREFIX.length);
      if(!(key.indexOf('readings:') === 0 || key.indexOf('spaReadings:') === 0
           || key.indexOf('fountainReadings:') === 0)) continue;

      const list = lsGet(key);
      if(!Array.isArray(list) || !list.length) continue;

      let changed = false;
      for(const r of list){
        for(const field of ['photo','beforePhoto','gatePhoto']){
          if(r[field] && !isPhotoRef(r[field])){
            r[field] = await storePhoto(r[field], key + '_' + field);
            moved++; changed = true;
          }
        }
        if(r.customPhotos){
          for(const id of Object.keys(r.customPhotos)){
            if(r.customPhotos[id] && !isPhotoRef(r.customPhotos[id])){
              r.customPhotos[id] = await storePhoto(r.customPhotos[id], key + '_' + id);
              moved++; changed = true;
            }
          }
        }
      }
      if(changed) lsSet(key, list);
    }
    readingsCache = {};                      // cached copies now hold references
    lsSet('visitPhotosMigrated', true);
    if(moved) showToast('Moved ' + moved + ' report photo' + (moved === 1 ? '' : 's') + ' to larger storage');
  }catch(e){
    console.warn('Visit photo migration stopped early:', e);
  }
}

async function saveReadings(customerId, list, type='pool'){
  // Images go to the database first; only short references are written here,
  // which is what keeps a route's worth of photos under the storage limit.
  for(const r of (list || [])){
    await storeReadingPhotos(r, type + '_' + customerId);
  }

  const cacheKey = readingsCacheKey(customerId, type);
  readingsCache[cacheKey] = list;
  const ok = lsSet(readingsStorageKey(customerId, type), list);
  if(!ok){
    showToast('Could not save reading — your browser storage may be full');
  }
}

function skippedVisitsStorageKey(customerId){
  return 'skippedVisits:' + customerId;
}

async function loadSkippedVisits(customerId){
  return lsGet(skippedVisitsStorageKey(customerId)) || [];
}

async function saveSkippedVisits(customerId, list){
  const ok = lsSet(skippedVisitsStorageKey(customerId), list);
  if(!ok){
    showToast('Could not save — your browser storage may be full');
  }
}

function fountainReadingsStorageKey(customerId, fountainId){
  return 'fountainReadings:' + customerId + ':' + fountainId;
}

function fountainReadingsCacheKey(customerId, fountainId){
  return 'fountain:' + customerId + ':' + fountainId;
}

async function loadFountainReadings(customerId, fountainId){
  const cacheKey = fountainReadingsCacheKey(customerId, fountainId);
  if(readingsCache[cacheKey]) return readingsCache[cacheKey];
  const stored = lsGet(fountainReadingsStorageKey(customerId, fountainId));
  const list = stored || [];
  readingsCache[cacheKey] = list;
  return list;
}

async function saveFountainReadings(customerId, fountainId, list){
  for(const r of (list || [])){
    await storeReadingPhotos(r, 'fountain_' + customerId + '_' + fountainId);
  }
  const cacheKey = fountainReadingsCacheKey(customerId, fountainId);
  readingsCache[cacheKey] = list;
  const ok = lsSet(fountainReadingsStorageKey(customerId, fountainId), list);
  if(!ok){
    showToast('Could not save reading — your browser storage may be full');
  }
}

function populateCustomerSelect(selectEl, placeholder, filterFn){
  selectEl.innerHTML = '';
  const list = customers.filter(c => c.active !== false && !c.oneTime && (!filterFn || filterFn(c)));
  if(list.length === 0){
    const opt = document.createElement('option');
    opt.textContent = placeholder || 'No customers yet';
    opt.value = '';
    selectEl.appendChild(opt);
    return;
  }
  list.forEach(c=>{
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    selectEl.appendChild(opt);
  });
}

function renderWaterBalance(){
  ['pool','spa','fountain'].forEach(type=>{
    const host = document.getElementById(type + '_waterBalance');
    if(!host) return;

    if(!waterBalanceOn()){ host.style.display = 'none'; return; }

    const lists = (typeof activeListsFor === 'function')
      ? activeListsFor(type)
      : (chemConfig ? chemConfig[type] : null);
    const chemList = (lists && lists.chemicals) || [];
    if(!chemList.length){ host.style.display = 'none'; return; }

    // Read straight off the fields, so it updates as the tech types
    const reading = {};
    chemList.forEach(chem=>{
      const el = document.getElementById(fieldId(type, 'chem', chem.key));
      if(el) reading[chem.key] = el.value;
    });

    const r = lsiFor(reading, chemList);
    host.style.display = 'block';

    if(r.value === null){
      host.style.background = 'var(--surface-alt)';
      host.style.borderColor = 'var(--line)';
      host.innerHTML = '<div style="font-size:11.5px;color:var(--muted);">Water balance '
        + 'needs ' + r.missing.join(' and ') + '</div>';
      return;
    }

    const colour = lsiColour(r.balance);
    host.style.background = '#fff';
    host.style.borderColor = colour;
    host.innerHTML =
      '<div style="display:flex;align-items:baseline;justify-content:space-between;gap:10px;">'
      + '<span style="font-size:11.5px;font-weight:700;color:' + colour
      + ';text-transform:uppercase;letter-spacing:0.06em;">Water balance</span>'
      + '<span style="font-size:18px;font-weight:700;color:' + colour + ';">'
      + (r.value > 0 ? '+' : '') + r.value.toFixed(2) + '</span></div>'
      + '<div style="font-size:12px;color:var(--muted);margin-top:3px;">'
      + lsiWording(r.balance) + '</div>';
  });
}

function renderStripGeneric(chemList, fieldIds, containerId){
  const strip = document.getElementById(containerId);
  if(!strip) return;
  const values = {};
  chemList.forEach((chem, i)=>{
    const el = document.getElementById(fieldIds[i]);
    values[chem.key] = el ? el.value : '';
  });
  strip.innerHTML = '';
  chemList.forEach(chem=>{
    const val = values[chem.key];
    const hasValue = val !== '' && val !== undefined;
    const st = chem.noStatus ? null : statusOf(chem, val);
    const pad = document.createElement('div');
    pad.className = 'pad' + (st ? ' filled '+st : (hasValue ? ' filled' : ''));
    pad.innerHTML = `<span class="pad-label">${chem.label}</span>
      <span class="pad-value">${hasValue ? val : '—'}</span>
      <span class="pad-status">${st ? (st==='ideal'?'ideal':st) : ''}</span>`;
    strip.appendChild(pad);
  });
}

function renderStripPreview(...args){
  return isAdminUser() ? adminVersion_renderStripPreview.apply(this, args) : techVersion_renderStripPreview.apply(this, args);
}

function adminVersion_renderStripPreview(){
  const list = chemListFor('pool');
  renderStripGeneric(list, list.map(ch => fieldId('pool','chem',ch.key)), 'stripPreview');
}

function techVersion_renderStripPreview(){
  techVersion_renderStripGeneric(chemConfig.pool.chemicals, 'pool', 'stripPreview');
}

function renderSpaStripPreview(...args){
  return isAdminUser() ? adminVersion_renderSpaStripPreview.apply(this, args) : techVersion_renderSpaStripPreview.apply(this, args);
}

function adminVersion_renderSpaStripPreview(){
  const list = chemListFor('spa');
  renderStripGeneric(list, list.map(ch => fieldId('spa','chem',ch.key)), 'spaStripPreview');
}

function techVersion_renderSpaStripPreview(){
  techVersion_renderStripGeneric(chemConfig.spa.chemicals, 'spa', 'spaStripPreview');
}

function buildVoiceFieldsForType(type){
  const fields = [];
  chemConfig[type].chemicals.forEach(item=>{
    const fid = fieldId(type, 'chem', item.key);
    if(item.label) fields.push({phrases: [item.label.toLowerCase()], field: fid});
    dynamicFieldLabels[fid] = item.label || item.key;
  });
  chemConfig[type].dosages.forEach(item=>{
    const fid = fieldId(type, 'dose', item.key);
    if(item.label) fields.push({phrases: [item.label.toLowerCase()], field: fid});
    dynamicFieldLabels[fid] = item.label || item.key;
  });
  return fields;
}

// Proof the property was left secure. Only shown when the setting is on.
// Should the gate photo block appear on this visit at all
// A technician can be held to a stricter rule than the app-wide setting
function techRequires(flag){
  return !!(currentUser && currentUser[flag] === true);
}

// Set for this technician on the website: before or after photos, for each
// body of water. The body of water is 'pool', 'spa' or 'fountain'.
// What a photo is for everyone here, before exceptions: off, optional or
// required. Set on the Photo requirements tab at the office.
function photoStepState(step){
  const all = lsGet('photoDefaults') || {};
  const state = all[step];
  return (state === 'optional' || state === 'required') ? state : 'off';
}

// Everyone, set at the office: covers every technician, including new ones.
// Until the company sets anything, the after photo is required on pools.
function photoEveryoneOn(step, key){
  const saved = lsGet('photoEveryone');
  const all = saved && typeof saved === 'object' ? saved : {after: {pool: true}};
  // Skipping a service or job needs a photo and note unless the office turned it off
  if(step === 'skipjob') return !(all.skipjob && all.skipjob.skipjob === false);
  return !!(all[step] && all[step][key] === true);
}

// Does this technician have to take it?
// One body of water at this visit's customer?
function singleBodyVisit(){
  const c = currentVisitCustomerId ? customers.find(x => x && x.id === currentVisitCustomerId) : null;
  if(!c) return false;
  const n = (c.hasPool !== false ? 1 : 0) + (c.hasSpa ? 1 : 0) + getValidFountains(c).length;
  return n === 1;
}

// The body of water whose photo requirements apply: the pool's, when it's the only one
function photoBodyType(type){
  return singleBodyVisit() ? 'pool' : type;
}

// The signed-in technician's profile as it is now: their photo ticks can be
// changed on the website at any time, and the copy made at sign-in kept the
// old ones until the app was restarted (Oct 13)
function liveMe(){
  if(!currentUser) return null;
  try{
    const t = (lsGet('technicians') || []).find(x => x && String(x.id) === String(currentUser.id));
    if(t) return t;
  }catch(e){}
  return currentUser;
}

function techWantsPhoto(step, type){
  type = photoBodyType(type);
  const key = type === 'spa' ? 'spa' : (type === 'pool' ? 'pool' : 'fountain');
  const me = liveMe();
  const rules = me && me.photoRules !== undefined ? me.photoRules : (currentUser && currentUser.photoRules);
  // Asked of them by name, or of everyone
  if(rules && rules[step] && rules[step][key] === true) return true;
  if(photoEveryoneOn(step, key)) return true;
  // Otherwise they follow the row (only set by older versions of the website)
  return photoStepState(step) === 'required';
}

// Set for this technician on the website: they see the photo and may walk
// past it. A tick on a body of water still makes it required there.
function techOptionalPhoto(step){
  // The after photo is always on a service report's last page, optional
  // unless a tick makes it required for that body of water (Oct 3)
  if(step === 'after') return true;
  const me = liveMe();
  const opt = me && me.photoOptional !== undefined ? me.photoOptional : (currentUser && currentUser.photoOptional);
  return !!(opt && opt[step] === true) || photoEveryoneOn(step, 'optional');
}

// Does the step appear at all? Required means yes; optional means yes but it
// can be walked past; off means it is not there.
function photoStepShows(step, type){
  if(techWantsPhoto(step, type)) return true;
  if(techOptionalPhoto(step)) return true;
  return photoStepState(step) === 'optional';
}

// Is this photo taken before the readings, after, or both? The website saves
// a tick for each; older setups saved a single word.
function customPhotoAt(p, when){
  return p.when && typeof p.when === 'object'
    ? !!p.when[when]
    : (p.when === 'before' ? 'before' : 'after') === when;
}

// Which of the company's own photos this technician must take here
function customPhotosRequiredOf(type, when){
  return customPhotosFor(type).filter(p =>{
    if(p.required !== true) return false;
    return customPhotoAt(p, when) && techWantsPhoto(p.id, type);
  });
}

// Which of them appear here at all: required or optional, never off
function customPhotosShownOf(type, when){
  return customPhotosFor(type).filter(p => customPhotoAt(p, when) && photoStepShows(p.id, type));
}

// A customer configured to need a gate photo still needs one when the
// app-wide setting is switched off.
function customerWantsGatePhoto(){
  const cid = currentVisitCustomerId;
  if(!cid) return false;
  const custom = lsGet('customChemConfig') || {};
  const forCust = custom[cid];
  if(!forCust) return false;
  // Any body of water asking for it means the visit needs one
  return Object.keys(forCust).some(k => forCust[k] && forCust[k].requireGatePhoto === true);
}

// Salt cell cleaned needs a photo of the cell (Oct 22), set on the Photo
// requirements tab for this technician or everyone
function saltCellPhotoRequired(){
  const me = liveMe();
  return !!(me && me.requireSaltCellPhoto === true) || photoEveryoneOn('saltcell', 'saltcell');
}

function gatePhotoApplies(){
  // Set per technician or per body of water — there is no app-wide tick to
  // fall back on now that Settings only turns the step on and off.
  const required = techRequires('requireGatePhoto') || photoEveryoneOn('gate', 'gate')
    || customerWantsGatePhoto();
  if(!required) return false;
  if(typeof isFilterCleanVisit !== 'undefined' && isFilterCleanVisit) return false;
  return true;
}

// Does a missing gate photo block THIS section's submit?
// The capture button lives on the pool's after-photos card, so only the pool
// section can be held up by it — otherwise spa and fountain would lock with no
// way to take the photo.
function gatePhotoRequired(){
  if(!gatePhotoApplies()) return false;
  return isLastSectionOfVisit();
}

// The gate is locked on the way out, so the photo belongs on the last body of
// water being serviced — not always the pool.
function isLastSectionOfVisit(){
  if(!pendingVisit || !currentVisibleSection) return false;
  if(currentVisibleSection === 'equipment') return false;

  // Every fountain is its own section with its own id, while
  // currentVisibleSection just says 'fountain' — so use the fountain id.
  const here = currentVisibleSection === 'fountain'
    ? currentVisitFountainId
    : currentVisibleSection;
  if(!here) return false;

  const needed = pendingVisit.neededSections || [];
  if(needed.indexOf(here) === -1) return false;

  // Last if every other needed section has already been saved
  return needed.every(s => s === here || pendingVisit.doneSections[s] !== undefined);
}

                              // what the previews are playing
function visitVideoAllowed(){
  if(typeof isFilterCleanVisit !== 'undefined' && isFilterCleanVisit) return false;
  return techRequires('allowVideo') || photoEveryoneOn('video', 'video');
}

// The visit's videos as small numbered thumbnails side by side, the same size
// as the photo thumbnails. A tap opens one full screen, where it can be
// watched or deleted.
async function drawVisitVideos(){
  const wrap = document.getElementById('visitVideoWrap');
  const rec = document.getElementById('btnRecordVisitVideo');
  visitVideoUrls = [];
  if(wrap){
    wrap.innerHTML = '';
    wrap.style.cssText = 'display:none;margin-top:12px;margin-bottom:10px;justify-content:center;align-items:flex-start;flex-wrap:wrap;gap:10px;';
  }
  for(let i = 0; i < visitVideoRefs.length; i++){
    const ref = visitVideoRefs[i];
    const data = await loadPhotoData(ref.slice(PHOTO_REF.length));
    if(!wrap || !data) continue;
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
    if(visitVideoRefs.length > 1){
      const num = document.createElement('span');
      num.textContent = String(i + 1);
      num.style.cssText = 'position:absolute;left:6px;top:6px;min-width:22px;height:22px;border-radius:11px;'
        + 'background:rgba(9,32,34,0.75);color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 6px;pointer-events:none;';
      cell.appendChild(num);
    }
    cell.addEventListener('click', ()=> openVideoFullScreen(data, async ()=>{
      const at = visitVideoRefs.indexOf(ref);
      if(at !== -1) visitVideoRefs.splice(at, 1);
      try{ await deletePhotoData(ref.slice(PHOTO_REF.length)); }catch(e){ weirProblem('drawVisitVideos', e); }
      drawVisitVideos();
    }));
    wrap.appendChild(cell);
  }
  if(wrap) wrap.style.display = visitVideoRefs.length ? 'flex' : 'none';
  if(rec){
    rec.style.display = visitVideoRefs.length >= VISIT_VIDEOS_MAX ? 'none' : '';
    rec.textContent = (visitVideoRefs.length ? 'Record another' : 'Record video') + ' (Max ' + VISIT_VIDEOS_MAX + ')';
  }
}

// A video full screen, playing, with Delete video above a "tap outside" note.
// Tapping the video plays and pauses it; tapping around it closes.
function openVideoFullScreen(src, onDelete){
  if(!src) return;
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:600;background:rgba(8,20,19,0.94);'
    + 'display:flex;flex-direction:column;align-items:center;';
  const holder = document.createElement('div');
  holder.style.cssText = 'flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;';
  const v = document.createElement('video');
  v.controls = true; v.setAttribute('controlsList', 'nofullscreen noremoteplayback'); v.disablePictureInPicture = true; v.playsInline = true; v.autoplay = true; v.src = src;
  v.style.cssText = 'max-width:100%;max-height:100%;width:auto;height:auto;border-radius:10px;background:#000;';
  v.addEventListener('click', e => e.stopPropagation());
  holder.appendChild(v);
  overlay.appendChild(holder);
  const bar = document.createElement('div');
  bar.style.cssText = 'flex:0 0 auto;padding:14px 20px calc(18px + env(safe-area-inset-bottom));'
    + 'display:flex;flex-direction:column;align-items:center;gap:12px;';
  const font = "font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;";
  let closed = false;
  const close = ()=>{
    if(closed) return;
    closed = true;
    try{ v.pause(); }catch(e){}
    photoViewerOpen = false;
    if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
  };
  if(typeof onDelete === 'function'){
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = 'Delete video';
    del.style.cssText = 'padding:12px 22px;font-size:15px;font-weight:600;border:none;border-radius:10px;'
      + 'background:#B8492E;color:#fff;cursor:pointer;' + font;
    del.addEventListener('click', e=>{ e.stopPropagation(); close(); try{ onDelete(); }catch(err){ weirProblem('openVideoFullScreen', err); } showToast('Video deleted'); });
    bar.appendChild(del);
  }
  const hint = document.createElement('div');
  hint.textContent = 'Tap outside the video to close';
  hint.style.cssText = 'padding:12px 18px;font-size:15px;border-radius:10px;background:#3E4746;color:#fff;pointer-events:none;' + font;
  bar.appendChild(hint);
  overlay.appendChild(bar);
  overlay.addEventListener('click', close);
  // The phone's own Back closes it, like a photo
  photoViewerOpen = true;
  closePhotoViewer = close;
  document.body.appendChild(overlay);
}

function clearVisitVideo(){
  visitVideoRefs = [];
  drawVisitVideos();
}

function syncVideoBlock(){
  const block = document.getElementById('visitVideoBlock');
  if(!block) return;
  const show = visitVideoAllowed() && isLastSectionOfVisit() && canRecordClips();
  block.style.display = show ? 'block' : 'none';
  if(!show) return;
  const cardId = currentVisibleSection === 'pool' ? 'visitPoolPhotoSection'
    : (currentVisibleSection === 'spa' ? 'visitSpaPhotoSection' : 'visitFountainPhotoSection');
  const card = document.getElementById(cardId);
  // At the foot of the card: under the after photos
  if(card && block.parentNode !== card) card.appendChild(block);
}

async function recordVisitVideo(){
  if(visitVideoRefs.length >= VISIT_VIDEOS_MAX) return;
  const file = await recordClip({small: true});
  if(!file) return;
  if(file.size > VISIT_VIDEO_MAX_BYTES){
    showToast('That video is too big to keep \u2014 try a shorter one');
    return;
  }
  const dataUrl = await new Promise(resolve=>{
    const reader = new FileReader();
    reader.onload = ()=> resolve(reader.result);
    reader.onerror = ()=> resolve(null);
    reader.readAsDataURL(file);
  });
  if(!dataUrl){ showToast('Could not keep that video'); return; }
  const id = 'vid_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
  try{ await savePhotoData(id, dataUrl); }catch(e){ showToast('Not enough room on this phone for the video'); return; }
  visitVideoRefs.push(PHOTO_REF + id);
  drawVisitVideos();
  showToast('Video ' + visitVideoRefs.length + ' added');
}

// Back to a saved visit (to change it): its videos come back too, those still kept
async function restoreVisitVideos(refs){
  const kept = [];
  for(const ref of (refs || [])){
    if(!ref || !isPhotoRef(ref)) continue;
    if(await loadPhotoData(ref.slice(PHOTO_REF.length))) kept.push(ref);
  }
  visitVideoRefs = kept.slice(0, VISIT_VIDEOS_MAX);
  drawVisitVideos();
}

function syncGatePhotoBlock(){
  try{ syncVideoBlock(); }catch(e){ weirProblem('syncGatePhotoBlock', e); }
  const block = document.getElementById('gatePhotoBlock');
  if(!block) return;

  // The whole step can be switched off in Settings, in which case it never
  // appears regardless of any requirement set elsewhere.
  // Off, optional or required, with anyone asked by name counting as required
  // Shown to anyone who must take it, or may. It used to wait on the row's
  // own switch at the office, which no longer exists.
  const optionalHere = techOptionalPhoto('gate') || photoStepState('gate') === 'optional';
  const notFilterClean = !(typeof isFilterCleanVisit !== 'undefined' && isFilterCleanVisit);
  const show = (gatePhotoApplies() || (optionalHere && notFilterClean)) && isLastSectionOfVisit();
  block.style.display = show ? 'block' : 'none';
  if(!show) return;

  // Move it into whichever section's after-photos card is showing, so it sits
  // with the last report rather than staying on the pool
  const cardId = currentVisibleSection === 'pool' ? 'visitPoolPhotoSection'
    : (currentVisibleSection === 'spa' ? 'visitSpaPhotoSection' : 'visitFountainPhotoSection');
  const card = document.getElementById(cardId);
  if(card && block.parentNode !== card){
    // Sit just under the card's heading and hint text
    const hint = card.querySelector('.voice-hint');
    if(hint && hint.nextSibling) card.insertBefore(block, hint.nextSibling);
    else card.insertBefore(block, card.firstChild);
  }
}

// Is an after photo actually required for this body of water? Only if the
// global setting, this section's own tick, or the technician says so —
// never just because the section exists.
function afterPhotoRequiredFor(type){
  if(typeof isFilterCleanVisit !== 'undefined' && isFilterCleanVisit) return false;
  // With the After photos step switched off there is nowhere to take one, so
  // nothing can be required — otherwise the submit would be blocked forever.
  if(!showsAfterPhotoStep(type)) return false;

  // This body of water's own setting has the final say. Ticking or unticking
  // it on Readings and Dosages beats the app-wide setting, so a spa or
  // fountain can be exempt while the pool still requires one.
  // (The only body of water at a customer reads the pool's.)
  const cid = currentVisitCustomerId;
  const rt = photoBodyType(type);
  const lists = cid
    ? listsForBody(cid, rt === 'fountain' ? currentVisitFountainId : rt, rt)
    : chemConfig[rt];
  // Asked of this technician on the website: that stands whatever the body of
  // water says, because it was set for them by name
  if(techWantsPhoto('after', type)) return true;

  if(lists && typeof lists.requireAfterPhoto === 'boolean') return lists.requireAfterPhoto;

  // Not set for this body of water means not required. There is no app-wide
  // fallback any more: the Settings toggle is gone, so a stored `true` could
  // never be switched off and would silently demand a photo everywhere.
  return false;
}

function refreshSaveButtons(){
  [['btnSaveReading', poolPhotoController, 'pool'],
   ['btnSaveSpaReading', spaPhotoController, 'spa'],
   ['btnSaveFountainReading', fountainPhotoController, 'fountain']].forEach(([btnId, ctrl, type])=>{
    const btn = document.getElementById(btnId);
    if(!btn || !ctrl) return;

    const needsAfter = afterPhotoRequiredFor(type);
    const afterOk = !needsAfter || !!ctrl.getData();
    const gateOk = !gatePhotoRequired()
      || (typeof gatePhotoController !== 'undefined' && !!gatePhotoController.getData());

    const ready = afterOk && gateOk;
    btn.disabled = !ready;
    btn.style.opacity = ready ? '' : '0.4';
    btn.style.cursor = ready ? '' : 'not-allowed';
    btn.style.pointerEvents = ready ? '' : 'none';   // a press goes to the page, which blinks what's missing (Nov 16)
    btn.title = ready
      ? ''
      : (!afterOk ? 'Take an after photo first' : 'Take a closed gate photo first');
  });
  // The visible control is the fixed bar, so refresh it too — otherwise it
  // stays greyed out until something else redraws it.
  if(typeof syncStepChrome === 'function') syncStepChrome();
}

function refreshDynamicFieldLabels(){
  dynamicFieldLabels = {};
  buildVoiceFieldsForType('pool');
  buildVoiceFieldsForType('spa');
  buildVoiceFieldsForType('fountain');
}

function wordToNumber(token){
  if(/^\d+(?:\.\d+)?$/.test(token)) return parseFloat(token);
  const lower = token.toLowerCase();
  return NUMBER_WORDS.hasOwnProperty(lower) ? NUMBER_WORDS[lower] : null;
}

function parseVoiceText(text, fieldSet){
  let workingText = ' ' + text.toLowerCase() + ' ';
  const updates = {};
  fieldSet.forEach(entry=>{
    const escaped = entry.phrases.map(p=>p.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'));
    const phraseAlt = escaped.join('|');
    // Matches "2 pounds of shock" / "two tabs" (number first) OR "chlorine 2.5" / "ph is 7.4" (number after)
    const pattern = new RegExp(
      '(?:(?<num1>'+NUMBER_TOKEN+')\\s*(?:pounds?|lbs?|ounces?|oz|tabs?|of)*\\s*(?:'+phraseAlt+')\\b)' +
      '|' +
      '(?:\\b(?:'+phraseAlt+')\\b\\s*(?:is|of|at|to|reads?)?\\s*(?<num2>'+NUMBER_TOKEN+'))',
      'gi'
    );
    let match; let lastMatch = null;
    while((match = pattern.exec(workingText)) !== null){
      lastMatch = match;
      if(pattern.lastIndex === match.index) pattern.lastIndex++;
    }
    if(lastMatch){
      const raw = lastMatch.groups.num1 || lastMatch.groups.num2;
      const value = wordToNumber(raw);
      if(value !== null){
        updates[entry.field] = value;
        const start = lastMatch.index;
        const len = lastMatch[0].length;
        workingText = workingText.slice(0,start) + ' '.repeat(len) + workingText.slice(start+len);
      }
    }
  });
  return updates;
}

// Both kinds of voice entry exist; each call goes to the one for whoever is signed in
function makeVisitVoiceController(){
  const forTech = techVersion_makeVisitVoiceController();
  const forAdmin = adminVersion_makeVisitVoiceController();
  const pick = ()=> isAdminUser() ? forAdmin : forTech;
  return {
    setTarget: (...a)=>{ forTech.setTarget(...a); forAdmin.setTarget(...a); },
    startListening: (...a)=> pick().startListening(...a),
    stopListening: (...a)=>{ forTech.stopListening(...a); forAdmin.stopListening(...a); },
    isListening: ()=> forTech.isListening() || forAdmin.isListening()
  };
}

function adminVersion_makeVisitVoiceController(){
  let recognition = null;
  let listening = false;
  let finalTranscript = '';
  let activeFieldSet = [];
  let activeOnUpdate = function(){};

  function setTarget(fieldSet, onUpdate){
    activeFieldSet = fieldSet;
    activeOnUpdate = onUpdate || function(){};
  }

  function setStatus(text){
    const el = document.getElementById('visitVoiceStatus');
    if(el) el.textContent = text;
  }

  function setTranscript(text){
    const el = document.getElementById('visitVoiceTranscript');
    if(el) el.textContent = text;
  }

  function applyUpdates(updates){
    const labels = [];
    Object.keys(updates).forEach(fieldId=>{
      const el = document.getElementById(fieldId);
      if(el){
        el.value = updates[fieldId];
        // Let the quick buttons mark themselves, same as a tap
        el.dispatchEvent(new Event('input', {bubbles:true}));
        labels.push(dynamicFieldLabels[fieldId] || fieldId);
      }
    });
    if(labels.length){
      activeOnUpdate();
      showToast('Updated: ' + labels.join(', '));
    }
  }

  function startListening(){
    if(!SpeechRecognitionCtor){
      setStatus('Voice entry isn\'t supported in this browser — try Chrome or Safari.');
      return;
    }
    if(!recognition){
      recognition = new SpeechRecognitionCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onresult = (event)=>{
        let interim = '';
        for(let i = event.resultIndex; i < event.results.length; i++){
          const transcriptPiece = event.results[i][0].transcript;
          if(event.results[i].isFinal){
            finalTranscript += transcriptPiece + ' ';
            const updates = parseVoiceText(transcriptPiece, activeFieldSet);
            applyUpdates(updates);
          } else {
            interim += transcriptPiece;
          }
        }
        setTranscript((finalTranscript + interim).trim() || 'Listening...');
      };

      recognition.onerror = (event)=>{
        if(event.error === 'not-allowed' || event.error === 'service-not-allowed'){
          setStatus('Microphone access was blocked. Allow it in your browser\'s site settings to use voice entry.');
          listening = false;
        } else if(event.error === 'no-speech' || event.error === 'aborted'){
          // Brief pause or an intentional stop — let it keep running for the whole visit.
        } else {
          setStatus('Voice entry hit a snag (' + event.error + ') — trying to keep listening...');
        }
      };

      recognition.onend = ()=>{
        if(!listening) return;
        // Each restart makes the phone chime — that sound is played by the OS and
        // can't be muted from here, so restart as rarely as we can get away with.
        setTimeout(()=>{
          if(!listening) return;
          try{ recognition.start(); }catch(e){ listening = false; }
        }, 1200);
      };
    }

    try{
      finalTranscript = '';
      setTranscript('Listening...');
      setStatus('Listening for this whole visit — say readings as you go.');
      recognition.start();
      listening = true;
    }catch(e){
      setStatus('Could not start listening.');
      listening = false;
    }
  }

  function stopListening(){
    if(listening){
      listening = false;
      recognition && recognition.stop();
      setStatus('');
    }
  }

  // Screen off or app backgrounded: stop cleanly rather than chiming in a pocket
  document.addEventListener('visibilitychange', ()=>{
    if(document.hidden){
      if(listening && recognition){
        try{ recognition.stop(); }catch(e){}
      }
    } else if(listening && recognition){
      try{ recognition.start(); }catch(e){}
    }
  });

  // Screen off or app backgrounded: stop cleanly rather than chiming in a pocket
  document.addEventListener('visibilitychange', ()=>{
    if(document.hidden){
      if(listening && recognition){
        try{ recognition.stop(); }catch(e){}
      }
    } else if(listening && recognition){
      try{ recognition.start(); }catch(e){}
    }
  });

  return {setTarget, startListening, stopListening, isListening: ()=>listening};
}

function techVersion_makeVisitVoiceController(){
  let recognition = null;
  let listening = false;
  let finalTranscript = '';
  let activeFieldSet = [];
  let activeOnUpdate = function(){};
  let restartTimestamps = [];

  function setTarget(fieldSet, onUpdate){
    activeFieldSet = fieldSet;
    activeOnUpdate = onUpdate || function(){};
  }

  function setStatus(text){
    const el = document.getElementById('visitVoiceStatus');
    if(el) el.textContent = text;
  }

  function setTranscript(text){
    const el = document.getElementById('visitVoiceTranscript');
    if(el) el.textContent = text;
  }

  function applyUpdates(updates){
    const labels = [];
    Object.keys(updates).forEach(fieldId=>{
      const el = document.getElementById(fieldId);
      if(el){
        el.value = updates[fieldId];
        // Let the quick buttons mark themselves, same as a tap
        el.dispatchEvent(new Event('input', {bubbles:true}));
        labels.push(dynamicFieldLabels[fieldId] || fieldId);
      }
    });
    if(labels.length){
      activeOnUpdate();
      showToast('Updated: ' + labels.join(', '));
    }
  }

  function tooManyRestarts(){
    const now = Date.now();
    restartTimestamps.push(now);
    restartTimestamps = restartTimestamps.filter(t => now - t < 5000);
    return restartTimestamps.length > 4;
  }

  function startListening(){
    if(!SpeechRecognitionCtor){
      setStatus('Voice entry isn\'t supported in this browser — try Chrome or Safari.');
      return;
    }
    if(!recognition){
      recognition = new SpeechRecognitionCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = 'en-US';

      recognition.onresult = (event)=>{
        let interim = '';
        for(let i = event.resultIndex; i < event.results.length; i++){
          const transcriptPiece = event.results[i][0].transcript;
          if(event.results[i].isFinal){
            finalTranscript += transcriptPiece + ' ';
            const updates = parseVoiceText(transcriptPiece, activeFieldSet);
            applyUpdates(updates);
          } else {
            interim += transcriptPiece;
          }
        }
        setTranscript((finalTranscript + interim).trim() || 'Listening...');
      };

      recognition.onerror = (event)=>{
        if(event.error === 'no-speech' || event.error === 'aborted'){
          // Brief pause or an intentional stop — let it keep running for the whole visit.
          return;
        }
        if(event.error === 'not-allowed' || event.error === 'service-not-allowed'){
          setStatus('Microphone access was blocked. Allow it in your browser\'s site settings to use voice entry.');
        } else if(event.error === 'audio-capture'){
          setStatus('No microphone was found. Voice entry has been turned off for this visit.');
        } else {
          setStatus('Voice entry stopped due to an error (' + event.error + ').');
        }
        listening = false;
      };

      recognition.onend = ()=>{
        if(!listening) return;
        if(tooManyRestarts()){
          listening = false;
          setStatus('Voice entry kept failing to restart, so it has been turned off for this visit.');
          return;
        }
        // Recognition stops itself after a few seconds of quiet, so staying on
        // for a whole visit means restarting — and the phone chimes each time.
        // Restart straight away so the gap is short, but never while the screen
        // is off or the app is in the background.
        if(document.hidden) return;
        try{ recognition.start(); }
        catch(e){
          setTimeout(()=>{
            if(!listening || document.hidden) return;
            try{ recognition.start(); }catch(e2){ listening = false; }
          }, 400);
        }
      };
    }

    try{
      finalTranscript = '';
      restartTimestamps = [];
      setTranscript('Listening...');
      setStatus('Listening for this whole visit — say readings as you go.');
      recognition.start();
      listening = true;
    }catch(e){
      setStatus('Could not start listening.');
      listening = false;
    }
  }

  function stopListening(){
    if(listening){
      listening = false;
      recognition && recognition.stop();
      setStatus('');
    }
  }

  // Screen off or app backgrounded: stop cleanly rather than chiming in a pocket
  document.addEventListener('visibilitychange', ()=>{
    if(document.hidden){
      if(listening && recognition){
        try{ recognition.stop(); }catch(e){}
      }
    } else if(listening && recognition){
      try{ recognition.start(); }catch(e){}
    }
  });

  return {setTarget, startListening, stopListening, isListening: ()=>listening};
}

function promptDialog(message, placeholder){
  return new Promise((resolve)=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box">
        <p>${message}</p>
        <input id="promptInput" placeholder="${placeholder || ''}" style="margin-bottom:14px;">
        <div class="btn-row">
          <button class="btn btn-ghost" id="promptCancel">Cancel</button>
          <button class="btn btn-primary" id="promptOk">Add</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('#promptInput');
    const cleanup = (result)=>{
      document.body.removeChild(overlay);
      resolve(result);
    };
    overlay.querySelector('#promptCancel').addEventListener('click', ()=>cleanup(null));
    overlay.querySelector('#promptOk').addEventListener('click', ()=>cleanup(input.value.trim() || null));
    input.addEventListener('keydown', (e)=>{
      if(e.key === 'Enter') cleanup(input.value.trim() || null);
      if(e.key === 'Escape') cleanup(null);
    });
    overlay.addEventListener('click', (e)=>{ if(e.target === overlay) cleanup(null); });
    setTimeout(()=> input.focus(), 50);
  });
}

function renderEquipmentTypeList(){
  const container = document.getElementById('icEquipmentList');
  container.innerHTML = '';
  // The whole equipment pad: a pinned first row (Nov 6), kept as an item of its
  // own named System, so its photos and notes sync like any other's
  {
    const sys = currentEquipmentItems.find(i => i.type === 'System');
    const row = document.createElement('div');
    row.className = 'cust-row';
    row.style.gap = '12px';
    row.style.background = 'var(--teal-pale)';
    const lab = document.createElement('div');
    lab.style.cssText = 'flex:1;min-width:0;font-size:16px;font-weight:700;';
    lab.innerHTML = 'System <span style="font-weight:500;font-size:12px;color:var(--muted);">whole equipment pad</span>';
    row.appendChild(lab);
    const nb = document.createElement('button');
    nb.type = 'button'; nb.className = 'btn btn-ghost';
    nb.style.cssText = 'width:68px;box-sizing:border-box;padding:6px 0;font-size:12px;flex-shrink:0;';
    nb.textContent = 'Notes' + (sys && sys.notes ? ' •' : '');
    nb.addEventListener('click', (e)=>{ e.stopPropagation(); openEquipmentNotesModal(ensureEquipmentItem('System')); });
    row.appendChild(nb);
    const pb = document.createElement('button');
    pb.type = 'button';
    pb.style.cssText = 'background:none;border:none;cursor:pointer;font-size:17px;flex-shrink:0;display:flex;align-items:center;justify-content:flex-start;width:50px;padding:0;gap:4px;';
    const n = sys && sys.photos ? sys.photos.length : 0;
    pb.title = 'View or add photos';
    pb.innerHTML = '📷' + (n ? `<span style="font-size:11px;color:var(--muted);font-weight:600;">${n}</span>` : '');
    pb.addEventListener('click', (e)=>{ e.stopPropagation(); openEquipmentPhotoModal(ensureEquipmentItem('System')); });
    row.appendChild(pb);
    container.appendChild(row);
  }
  currentEquipmentTypeOptions.forEach(type=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    row.style.gap = '12px';

    const existingItem = currentEquipmentItems.find(i => i.type === type);

    const label = document.createElement('div');
    label.style.fontSize = '16px';
    label.style.fontWeight = '600';
    label.style.flex = '1';
    label.style.minWidth = '0';
    label.textContent = type;
    row.appendChild(label);

    const notesBtn = document.createElement('button');
    notesBtn.type = 'button';
    notesBtn.className = 'btn btn-ghost';
    // Fixed widths so the Notes buttons and cameras line up in one column on
    // every row, whatever the row holds (a photo count, a note dot)
    notesBtn.style.width = '68px';
    notesBtn.style.boxSizing = 'border-box';
    notesBtn.style.padding = '6px 0';
    notesBtn.style.fontSize = '12px';
    notesBtn.style.flexShrink = '0';
    notesBtn.textContent = 'Notes' + (existingItem && existingItem.notes ? ' •' : '');
    notesBtn.addEventListener('click', (e)=>{
      e.stopPropagation();
      openEquipmentNotesModal(ensureEquipmentItem(type));
    });
    row.appendChild(notesBtn);

    const photoBtn = document.createElement('button');
    photoBtn.type = 'button';
    photoBtn.style.background = 'none';
    photoBtn.style.border = 'none';
    photoBtn.style.cursor = 'pointer';
    photoBtn.style.fontSize = '17px';
    photoBtn.style.flexShrink = '0';
    photoBtn.style.display = 'flex';
    photoBtn.style.alignItems = 'center';
    photoBtn.style.justifyContent = 'flex-start';
    photoBtn.style.width = '50px';
    photoBtn.style.padding = '0';
    photoBtn.style.gap = '4px';
    const photoCount = existingItem ? existingItem.photos.length : 0;
    photoBtn.title = 'View or add photos';
    photoBtn.innerHTML = '📷' + (photoCount ? `<span style="font-size:11px;color:var(--muted);font-weight:600;">${photoCount}</span>` : '');
    photoBtn.addEventListener('click', (e)=>{
      e.stopPropagation();
      openEquipmentPhotoModal(ensureEquipmentItem(type));
    });
    row.appendChild(photoBtn);

    container.appendChild(row);
  });
  renderEquipmentTypeOrderList();
}

function openReorderEquipmentModal(){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box">
      <h3 style="font-size:15px;margin:0 0 4px;">Reorder Equipment</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">Drag to change the order equipment appears in the list, or delete a type entirely.</p>
      <div id="icEquipmentTypeOrderList"></div>
      <div class="btn-row" style="margin-top:14px;">
        <button class="btn btn-primary" id="reorderEquipmentDone">Done</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  renderEquipmentTypeOrderList();
  const cleanup = ()=>{
    document.body.removeChild(overlay);
    renderEquipmentTypeList();
  };
  overlay.querySelector('#reorderEquipmentDone').addEventListener('click', cleanup);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) cleanup(); });
}

// The dragged row is lifted out of the flow and follows the finger exactly,
// while a placeholder holds its gap and the other rows glide out of the way.
// Reordering only happens when the finger passes a neighbour's midpoint, so
// nothing jitters back and forth.
function attachTouchReorder(handle, item, container, itemSelector, onReorder, opts){
  const DRAG_THRESHOLD = 8;   // pixels of travel before it counts as a drag
  // opts.holdMs (Oct 3): the grip must be held still this long before it can be
  // moved, so a swipe across it scrolls instead of grabbing it (the service
  // report's tabs). Without it, everything works as it always has.
  const HOLD_MS = opts && opts.holdMs ? opts.holdMs : 0;
  let holdTimer = null, held = false;
  const cancelHold = ()=>{ clearTimeout(holdTimer); holdTimer = null; held = false; item.style.transform = ''; };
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
    if(!dragging) return;
    dragging = false;
    if(frame !== null){ cancelAnimationFrame(frame); frame = null; }
    if(edgeTimer){ clearInterval(edgeTimer); edgeTimer = null; }

    // Put the row back where the placeholder ended up
    if(placeholder && placeholder.parentNode){
      placeholder.parentNode.insertBefore(item, placeholder);
      placeholder.parentNode.removeChild(placeholder);
    }
    placeholder = null;

    ['position','left','top','width','margin','zIndex','pointerEvents',
     'transition','boxShadow','transform'].forEach(p => { item.style[p] = ''; });
    siblings().forEach(el => { el.style.transition = ''; });

    const keys = Array.from(container.querySelectorAll(itemSelector))
      .map(el => el.dataset.reorderKey).filter(k => k !== undefined);
    // Only report a change if the order actually differs
    if(keys.length && onReorder && keys.join('\u0000') !== orderAtLift.join('\u0000')){
      onReorder(keys, item);
    }
  }

  // With a hold, the page can still scroll from the grip until it's been held
  handle.style.touchAction = HOLD_MS ? 'pan-x pan-y' : 'none';
  handle.style.webkitUserSelect = 'none';
  handle.style.userSelect = 'none';
  handle.style.cursor = 'grab';

  handle.addEventListener('touchstart', (e)=>{
    if(e.touches.length !== 1) return;
    armed = true;
    armX = e.touches[0].clientX;
    armY = e.touches[0].clientY;
    if(HOLD_MS){
      // Held still for the time: picked up, with a small lift and buzz to say so
      cancelHold();
      holdTimer = setTimeout(()=>{
        holdTimer = null;
        if(!armed) return;
        held = true;
        item.style.transition = 'transform .12s ease';
        item.style.transform = 'scale(1.06)';
        try{ if(navigator.vibrate) navigator.vibrate(15); }catch(err){}
        handle.style.touchAction = 'none';
      }, HOLD_MS);
      return;                 // the page may still scroll until then
    }
    e.preventDefault();
  }, {passive:false});

  handle.addEventListener('touchmove', (e)=>{
    const t = e.touches[0];
    if(HOLD_MS && armed && !dragging && !held){
      // Moved before the hold was up: it's a swipe — let the page have it
      if(Math.abs(t.clientX - armX) >= DRAG_THRESHOLD || Math.abs(t.clientY - armY) >= DRAG_THRESHOLD){
        armed = false; cancelHold();
      }
      return;
    }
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
      if(HOLD_MS){ const wasHeld = held; cancelHold(); handle.style.touchAction = 'pan-x pan-y'; if(wasHeld && !dragging) return; }
      if(!dragging) return;   // a tap that never became a drag changes nothing
      e.preventDefault();
      drop();
    }, {passive:false});
  });

  handle.addEventListener('mousedown', (e)=>{
    e.preventDefault();
    armed = true; armX = e.clientX; armY = e.clientY;
    if(HOLD_MS){
      cancelHold();
      holdTimer = setTimeout(()=>{ holdTimer = null; if(!armed) return; held = true;
        item.style.transition = 'transform .12s ease'; item.style.transform = 'scale(1.06)'; }, HOLD_MS);
    }
    const onMove = (ev)=>{
      if(HOLD_MS && armed && !dragging && !held){
        if(Math.abs(ev.clientX - armX) >= DRAG_THRESHOLD || Math.abs(ev.clientY - armY) >= DRAG_THRESHOLD){ armed = false; cancelHold(); }
        return;
      }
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
      if(HOLD_MS) cancelHold();
      if(dragging) drop();
    };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  });
}

function renderEquipmentTypeOrderList(){
  const container = document.getElementById('icEquipmentTypeOrderList');
  if(!container) return;
  container.innerHTML = '';
  if(currentEquipmentTypeOptions.length === 0){
    container.innerHTML = emptyState('No equipment types yet.');
    return;
  }
  currentEquipmentTypeOptions.forEach(type=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    row.style.gap = '8px';
    row.dataset.reorderKey = type;

    const handle = document.createElement('div');
    handle.textContent = '\u2261';
    handle.title = 'Drag to reorder';
    handle.style.color = 'var(--muted)';
    handle.style.fontSize = '19px';
    handle.style.flexShrink = '0';
    handle.style.padding = '0 8px 0 2px';
    attachTouchReorder(handle, row, container, '[data-reorder-key]', (keys)=>{
      currentEquipmentTypeOptions = keys.slice();
      persistCurrentEquipmentTypeOptions();
      renderEquipmentTypeOrderList();
      renderEquipmentTypeList();
    });

    const label = document.createElement('div');
    label.style.flex = '1';
    label.style.fontSize = '13.5px';
    label.style.fontWeight = '600';
    label.textContent = type;

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-ghost fountain-remove';
    deleteBtn.style.setProperty('width', '34.2px', 'important');
    deleteBtn.style.setProperty('min-width', '34.2px', 'important');
    deleteBtn.style.setProperty('max-width', '34.2px', 'important');
    deleteBtn.style.setProperty('height', '34.2px', 'important');
    deleteBtn.style.setProperty('min-height', '34.2px', 'important');
    deleteBtn.style.setProperty('max-height', '34.2px', 'important');
    deleteBtn.style.setProperty('flex', '0 0 34.2px', 'important');
    deleteBtn.style.setProperty('box-sizing', 'border-box', 'important');
    deleteBtn.style.marginLeft = 'auto';
    deleteBtn.style.fontSize = '16px';
    deleteBtn.style.color = 'var(--rust)';
    deleteBtn.style.borderColor = '#EFC9BC';
    deleteBtn.textContent = '×';
    deleteBtn.setAttribute('aria-label', 'Remove ' + type);
    deleteBtn.addEventListener('click', async (e)=>{
      e.stopPropagation();
      const confirmed = await confirmDialog('Permanently remove "' + type + '" from this customer\'s equipment list? This can\'t be undone.');
      if(!confirmed) return;
      currentEquipmentTypeOptions = currentEquipmentTypeOptions.filter(t => t !== type);
      renderEquipmentTypeList();
      persistCurrentEquipmentTypeOptions();
      showToast('"' + type + '" removed from this customer\'s equipment list');
    });

    row.appendChild(handle);
    row.appendChild(label);
    row.appendChild(deleteBtn);

    row.addEventListener('dragstart', ()=>{
      draggedEquipmentType = type;
      row.style.opacity = '0.4';
    });
    row.addEventListener('dragend', ()=>{
      row.style.opacity = '1';
      draggedEquipmentType = null;
      container.querySelectorAll('.cust-row').forEach(r => r.style.borderTop = '');
    });
    row.addEventListener('dragover', (e)=>{
      e.preventDefault();
      if(draggedEquipmentType && draggedEquipmentType !== type){
        row.style.borderTop = '2px solid var(--gold)';
      }
    });
    row.addEventListener('dragleave', ()=>{
      row.style.borderTop = '';
    });
    row.addEventListener('drop', (e)=>{
      e.preventDefault();
      row.style.borderTop = '';
      if(draggedEquipmentType && draggedEquipmentType !== type){
        reorderEquipmentType(draggedEquipmentType, type);
      }
    });

    container.appendChild(row);
  });
}

function refreshOpenEquipment(){
  try{
    if(!currentVisitCustomerId) return;
    const c = customers.find(x => x && x.id === currentVisitCustomerId);
    if(!c) return;
    const el = document.activeElement;
    if(document.querySelector('.confirm-overlay')
       || (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) && el.closest('#equipmentTypeList, #equipmentPhotosCard, [id^="equipment"]'))){
      equipmentRefreshWanted = true;
      return;
    }
    equipmentRefreshWanted = false;
    const types = (Array.isArray(c.equipmentTypeOptions) ? [...c.equipmentTypeOptions] : [...DEFAULT_EQUIPMENT_TYPES])
      .map(t => t === 'Chlorinator' ? 'Chlorination' : t);
    const items = Array.isArray(c.equipment) ? c.equipment.map(item => ({...item,
      type: item.type === 'Chlorinator' ? 'Chlorination' : item.type,
      photos: (item.photos || []).map(p => ({...p}))})) : currentEquipmentItems;
    if(syncStableString(types) === syncStableString(currentEquipmentTypeOptions)
       && syncStableString(items) === syncStableString(currentEquipmentItems)) return;
    currentEquipmentTypeOptions = types;
    currentEquipmentItems = items;
    if(typeof renderEquipmentTypeList === 'function') renderEquipmentTypeList();
  }catch(e){}
}

function persistCurrentEquipmentTypeOptions(){
  if(!currentVisitCustomerId) return;
  const existing = customers.find(c => c.id === currentVisitCustomerId);
  if(existing){
    existing.equipmentTypeOptions = currentEquipmentTypeOptions;
    saveCustomers();
  }
}

function persistCurrentEquipmentItems(){
  if(!currentVisitCustomerId) return;
  const existing = customers.find(c => c.id === currentVisitCustomerId);
  if(existing){
    existing.equipment = currentEquipmentItems;
    saveCustomers();
  }
}

function openEquipmentNotesModal(item){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:420px;">
      <h3 style="font-size:15px;margin:0 0 12px;">${item.type} notes</h3>
      <textarea id="equipmentNotesTextarea" rows="5" style="width:100%;border:1px solid var(--line);border-radius:9px;padding:10px 12px;font-family:'Inter',sans-serif;font-size:14px;resize:vertical;"></textarea>
      <div class="btn-row" style="margin-top:14px;">
        <button class="btn btn-primary" id="equipmentNotesSave">Save</button>
        <button class="btn btn-ghost" id="equipmentNotesCancel">Cancel</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);
  const textarea = overlay.querySelector('#equipmentNotesTextarea');
  textarea.value = item.notes || '';
  textarea.focus();

  const cleanup = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#equipmentNotesSave').addEventListener('click', ()=>{
    item.notes = textarea.value;
    persistCurrentEquipmentItems();
    cleanup();
    renderEquipmentTypeList();
    showToast('Note saved');
  });
  overlay.querySelector('#equipmentNotesCancel').addEventListener('click', cleanup);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) cleanup(); });
}

// Full-size photo viewer, used when tapping an equipment thumbnail
function openHistoryPhotoModal(dataUrl, caption){
  if(!dataUrl) return;
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.zIndex = '400';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:92vw;max-height:90vh;display:flex;flex-direction:column;gap:10px;">
      ${caption ? '<div style="font-size:13px;font-weight:600;">' + caption + '</div>' : ''}
      <img src="${dataUrl}" alt="Photo" style="max-width:100%;max-height:70vh;object-fit:contain;border-radius:10px;border:1px solid var(--line);display:block;">
      <button class="btn btn-primary" id="histPhotoClose" style="width:100%;">Close</button>
    </div>`;
  document.body.appendChild(overlay);
  const done = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#histPhotoClose').addEventListener('click', done);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) done(); });
}

function openEquipmentPhotoModal(item){
  activeEquipmentPhotoItemId = item.id;
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:480px;">
      <h3 style="font-size:15px;margin:0 0 12px;">${item.type} photos</h3>
      <div id="equipmentPhotoModalBody"></div>
      <div class="btn-row" style="margin-top:14px;">
        <button class="btn btn-primary" id="equipmentPhotoModalDone">Done</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  function renderModalBody(){
    const body = document.getElementById('equipmentPhotoModalBody');
    if(!body) return;
    body.innerHTML = '';

    const photosWrap = document.createElement('div');
    photosWrap.style.display = 'flex';
    photosWrap.style.flexWrap = 'wrap';
    photosWrap.style.gap = '10px';
    photosWrap.style.marginBottom = '10px';
    item.photos.forEach((photo, i)=>{
      const card = document.createElement('div');
      card.style.width = '160px';
      card.style.border = '1px solid var(--line)';
      card.style.borderRadius = '9px';
      card.style.overflow = 'hidden';
      card.style.background = '#fff';

      const img = document.createElement('img');
      // May be inline or a reference — resolve either
      (photo.dataUrl ? Promise.resolve(photo.dataUrl) : loadPhotoData(photo.id))
        .then(src => { if(src) img.src = src; });
      img.style.width = '100%';
      img.style.height = '140px';
      img.style.objectFit = 'cover';
      img.style.display = 'block';
      img.style.cursor = 'zoom-in';
      img.title = 'Tap to view full size';
      img.addEventListener('click', async ()=>{
        const src = photo.dataUrl || await loadPhotoData(photo.id);
        if(src) openHistoryPhotoModal(src, item.type + (item.photos.length > 1 ? ' — photo ' + (i + 1) : ''));
      });

      const captionInput = document.createElement('input');
      captionInput.value = photo.caption || '';
      captionInput.placeholder = 'Note (optional)';
      captionInput.style.border = 'none';
      captionInput.style.borderTop = '1px solid var(--line)';
      captionInput.style.borderRadius = '0';
      captionInput.style.fontSize = '11px';
      captionInput.style.padding = '6px 8px';
      captionInput.addEventListener('input', ()=>{
        photo.caption = captionInput.value;
      });
      captionInput.addEventListener('change', ()=>{
        persistCurrentEquipmentItems();
      });

      const removePhotoBtn = document.createElement('button');
      removePhotoBtn.type = 'button';
      removePhotoBtn.textContent = 'Remove';
      removePhotoBtn.className = 'btn btn-ghost';
      removePhotoBtn.style.width = '100%';
      removePhotoBtn.style.borderRadius = '0';
      removePhotoBtn.style.border = 'none';
      removePhotoBtn.style.borderTop = '1px solid var(--line)';
      removePhotoBtn.style.padding = '5px';
      removePhotoBtn.style.fontSize = '11px';
      removePhotoBtn.style.color = 'var(--rust)';
      removePhotoBtn.addEventListener('click', async ()=>{
        const confirmed = await confirmDialog('Delete this photo? This can\'t be undone.');
        if(!confirmed) return;
        item.photos.splice(i, 1);
        persistCurrentEquipmentItems();
        renderModalBody();
        renderEquipmentTypeList();
      });

      card.appendChild(img);
      card.appendChild(captionInput);
      card.appendChild(removePhotoBtn);
      photosWrap.appendChild(card);
    });
    body.appendChild(photosWrap);

    const addPhotoBtn = document.createElement('button');
    addPhotoBtn.type = 'button';
    addPhotoBtn.className = 'btn btn-ghost';
    addPhotoBtn.style.width = 'auto';
    addPhotoBtn.textContent = '+ Add photo';
    addPhotoBtn.addEventListener('click', ()=>{
      openCameraFor(document.getElementById('icEquipmentPhotoInput'));
    });
    body.appendChild(addPhotoBtn);
  }

  overlay.dataset.refresh = 'equipment-photo-modal';
  window.__renderEquipmentPhotoModalBody = renderModalBody;
  renderModalBody();

  const cleanup = ()=>{
    document.body.removeChild(overlay);
    activeEquipmentPhotoItemId = null;
    renderEquipmentTypeList();
  };
  overlay.querySelector('#equipmentPhotoModalDone').addEventListener('click', cleanup);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) cleanup(); });
}

function loadEquipmentForCustomer(c){
  if(!c) return;
  currentEquipmentTypeOptions = Array.isArray(c.equipmentTypeOptions)
    ? [...c.equipmentTypeOptions]
    : [...DEFAULT_EQUIPMENT_TYPES];
  currentEquipmentTypeOptions = currentEquipmentTypeOptions.map(t => t === 'Chlorinator' ? 'Chlorination' : t);
  currentEquipmentItems = Array.isArray(c.equipment)
    ? c.equipment.map(item => ({...item,
        type: item.type === 'Chlorinator' ? 'Chlorination' : item.type,
        photos: (item.photos || []).map(p => ({...p}))}))
    : [];
  renderEquipmentTypeList();
}

function renderNcFountainFields(){
  const container = document.getElementById('ncFountainList');
  container.innerHTML = '';
  ncFountains.forEach((f, i)=>{
    const row = document.createElement('div');
    row.className = 'fountain-row';
    const input = document.createElement('input');
    input.value = f.name;
    input.placeholder = 'e.g. Front fountain';
    input.addEventListener('input', ()=>{ ncFountains[i].name = input.value; });
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-ghost fountain-remove';
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', ()=>{ ncFountains.splice(i,1); renderNcFountainFields(); });
    row.appendChild(input); row.appendChild(removeBtn);
    container.appendChild(row);
  });
}

function renderNcDogFields(){
  const container = document.getElementById('ncDogList');
  container.innerHTML = '';
  ncDogs.forEach((d, i)=>{
    const row = document.createElement('div');
    row.className = 'fountain-row';
    const input = document.createElement('input');
    input.value = d.name;
    input.placeholder = 'e.g. Buddy — friendly';
    input.addEventListener('input', ()=>{ ncDogs[i].name = input.value; });
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-ghost fountain-remove';
    removeBtn.textContent = '×';
    removeBtn.addEventListener('click', ()=>{ ncDogs.splice(i,1); renderNcDogFields(); });
    row.appendChild(input); row.appendChild(removeBtn);
    container.appendChild(row);
  });
}

function populateNcTechnicianSelect(){
  const sel = document.getElementById('ncTechnician');
  const prev = sel.value;
  sel.innerHTML = '<option value="">Unassigned</option>';
  techniciansInOrder().forEach(t=>{
    const opt = document.createElement('option');
    opt.value = t.id; opt.textContent = t.name;
    sel.appendChild(opt);
  });
  sel.value = prev;
}

// Under Edit customer (Oct 19): the last drain of each body of water they have,
// extra bodies by their own names, then the last filter clean. Drains are the
// ones on the customer's record (the website's Drains page keeps it); filter
// cleans are the ones done on the routes.
function renderNcLastDone(customer){
  const box = document.getElementById('ncLastDone');
  if(!box) return;
  box.innerHTML = '';
  if(!customer){ box.style.display = 'none'; return; }
  let bodies = [];
  if(customer.hasPool !== false) bodies.push({key: 'pool', label: 'pool'});
  if(customer.hasSpa) bodies.push({key: 'spa', label: 'spa'});
  (customer.fountains || []).forEach(f => { if(f && f.id && f.name) bodies.push({key: f.id, label: f.name}); });
  // In the customer's own order, as on the website
  try{
    const saved = (lsGet('customBodyOrder') || {})[customer.id];
    if(Array.isArray(saved) && saved.length){
      const out = [];
      saved.forEach(k => { const b = bodies.find(x => x.key === k); if(b) out.push(b); });
      bodies.forEach(b => { if(out.indexOf(b) === -1) out.push(b); });
      bodies = out;
    }
  }catch(e){ weirProblem('renderNcLastDone', e); }
  const first = bodies.length ? bodies[0].key : 'pool';
  const nice = iso => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
  const dayOf = r => { const t = r.doneAt ? new Date(r.doneAt) : null; return t && !isNaN(t) ? new Date(t.getTime() - t.getTimezoneOffset() * 60000).toISOString().slice(0, 10) : (r.date || ''); };
  const drains = (Array.isArray(customer.drains) ? customer.drains : []).filter(d => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date || ''));
  // Drains finished on the routes count straight away (Oct 19), before the
  // website has logged them on the customer
  const doneJobs = (lsGet('scheduledPoolDrains') || []).filter(r => r && String(r.customerId) === String(customer.id) && r.status === 'done')
    .map(r => ({body: r.bodyKey || (r.bodyKind === 'spa' ? 'spa' : first), date: dayOf(r)})).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d.date));
  const lines = bodies.map(b=>{
    const last = drains.filter(d => (d.body || first) === b.key).map(d => d.date)
      .concat(doneJobs.filter(d => d.body === b.key).map(d => d.date)).sort().pop();
    return ['Last ' + b.label + ' drain', last ? nice(last) : 'Not yet'];
  });
  const cleans = (lsGet('scheduledFilterCleans') || []).filter(r => r && String(r.customerId) === String(customer.id) && r.status === 'done')
    .map(dayOf).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  lines.push(['Last filter clean', cleans.length ? nice(cleans.pop()) : 'Not yet']);
  lines.forEach(([k, v], i)=>{
    if(i) box.appendChild(document.createElement('br'));
    box.appendChild(document.createTextNode(k + ' '));
    const b = document.createElement('b');
    b.style.cssText = 'color:var(--ink);font-weight:600;';
    b.textContent = v;
    box.appendChild(b);
  });
  box.style.display = '';
}

// The customer open under Edit customer: its last dates redrawn when a drain or
// filter clean is finished, here or on another phone (Oct 19)
function refreshNcLastDone(){
  const card = document.getElementById('newCustomerCard');
  if(!card || card.style.display === 'none' || !editingCustomerId) return;
  const c = (lsGet('customers') || []).find(x => x && String(x.id) === String(editingCustomerId));
  if(c) renderNcLastDone(c);
}

function resetCustomerForm(){
  editingCustomerId = null;
  { const ld = document.getElementById('ncLastDone'); if(ld){ ld.style.display = 'none'; ld.innerHTML = ''; } }
  ['ncName','ncAddress','ncCity','ncState','ncZip','ncEmail','ncPhone','ncPoolGallons','ncNeighborhoodGateCode','ncGateCode','ncAccessNotes']
    .forEach(id => { const el = document.getElementById(id); if(el) el.value = ''; });
  document.getElementById('ncDay').value = '';
  ncExtraDays = [];
  renderNcDayButtons();
  document.getElementById('ncHasPool').checked = true;
  document.getElementById('ncHasSpa').checked = false;
  populateNcTechnicianSelect();
  document.getElementById('ncTechnician').value = '';
  ncFountains = []; renderNcFountainFields();
  ncDogs = []; renderNcDogFields();
  document.getElementById('newCustomerHeading').textContent = 'New customer';
  { const sb = document.getElementById('ncShareBtn'); if(sb) sb.style.display = 'none'; }
  document.getElementById('btnSaveCustomer').textContent = 'Save customer';
}

// The other six days under Extra days; tapping one adds or takes it off
function renderNcExtraDayButtons(){
  const wrap = document.getElementById('ncExtraDayButtons');
  const field = document.getElementById('ncDay');
  if(!wrap || !field) return;
  const main = field.value || '';
  // No extra days without a service day (Oct 2)
  if(!main){ ncExtraDays = []; wrap.innerHTML = '<span style="font-size:12.5px;color:var(--muted);">Choose a service day first.</span>'; return; }
  ncExtraDays = ncExtraDays.filter(d => d !== main);
  wrap.innerHTML = '';
  DAYS_OF_WEEK.forEach(day=>{
    if(day === main) return;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost';
    btn.dataset.day = day;
    btn.textContent = day.slice(0, 3);
    const on = ncExtraDays.indexOf(day) !== -1;
    btn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;flex:0 0 auto;'
      + (on ? 'background:var(--teal-deep);color:#fff;border-color:var(--teal-deep);' : '');
    btn.addEventListener('click', ()=>{
      ncExtraDays = on ? ncExtraDays.filter(d => d !== day) : ncExtraDays.concat(day);
      renderNcExtraDayButtons();
    });
    wrap.appendChild(btn);
  });
}

// The day buttons under Service day, with the chosen one filled in
function renderNcDayButtons(){
  const wrap = document.getElementById('ncDayButtons');
  const field = document.getElementById('ncDay');
  if(!wrap || !field) return;
  wrap.innerHTML = '';
  // Unassigned first, and to start (Oct 2)
  [''].concat(DAYS_OF_WEEK).forEach(day=>{
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost';
    btn.dataset.day = day;
    btn.textContent = day ? day.slice(0, 3) : 'Unassigned';
    const on = (field.value || '') === day;
    btn.style.cssText = 'width:auto;padding:8px 12px;font-size:13px;flex:0 0 auto;'
      + (on ? 'background:var(--teal-deep);color:#fff;border-color:var(--teal-deep);' : '');
    btn.addEventListener('click', ()=>{
      field.value = day;
      renderNcDayButtons();
    });
    wrap.appendChild(btn);
  });
  renderNcExtraDayButtons();
}

function showCustomerForm(){
  document.getElementById('newCustomerCard').style.display = 'block';
  const list = document.getElementById('yourCustomersCard');
  if(list) list.style.display = 'none';
  document.getElementById('newCustomerCard').scrollIntoView({behavior:'smooth'});
}

function hideCustomerForm(){
  document.getElementById('newCustomerCard').style.display = 'none';
  const list = document.getElementById('yourCustomersCard');
  if(list) list.style.display = 'block';
}

function renderClipSection(){
  const el = document.getElementById('visitClipSection');
  if(!el) return;
  el.style.display = canRecordClips() ? 'block' : 'none';
}

function clipMimeType(){
  // Safari wants mp4, Chrome wants webm. Ask for what each supports rather
  // than assuming, or MediaRecorder throws on construction.
  const wanted = ['video/mp4;codecs=avc1', 'video/mp4',
                  'video/webm;codecs=vp8', 'video/webm'];
  if(typeof MediaRecorder === 'undefined') return null;
  for(const t of wanted){
    try{ if(MediaRecorder.isTypeSupported(t)) return t; }catch(e){ weirProblem('clipMimeType', e); }
  }
  return '';
}

function canRecordClips(){
  return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia
            && typeof MediaRecorder !== 'undefined');
}

async function showCamFlipIfTwo(btn){
  // Shown at once when this phone had two cameras last time (Oct 28), then
  // checked again
  try{ if(deviceGet('camCount') > 1) btn.style.display = 'flex'; }catch(e){ weirProblem('showCamFlipIfTwo', e); }
  try{
    const devices = await navigator.mediaDevices.enumerateDevices();
    const n = devices.filter(d => d.kind === 'videoinput').length;
    if(n > 1) btn.style.display = 'flex';
    // Labels and counts can be hidden before permission: only a real answer is kept
    if(n > 0) try{ deviceSet('camCount', n); }catch(e){ weirProblem('showCamFlipIfTwo', e); }
  }catch(e){}
}

async function recordClip(opts){
  opts = opts || {};
  if(!canRecordClips()){
    await alertDialog('This browser cannot record video. You can still record on your '
      + 'phone and send it the usual way.', 'Not supported');
    return null;
  }
  // Filming sideways, like photos (Oct 1): no full screen (so no Chrome
  // bubble). The phone's tilt when Record is pressed decides; held on its
  // side, each frame is turned as it's recorded, so the video is landscape.
  let turned = false;
  let tilt = {x: 0, y: 9.8};
  const onMotion = (e)=>{
    const g = e && e.accelerationIncludingGravity;
    if(g && typeof g.x === 'number' && typeof g.y === 'number') tilt = {x: g.x, y: g.y};
  };
  try{ window.addEventListener('devicemotion', onMotion); }catch(e){}
  const uprightAgain = async ()=>{
    try{ window.removeEventListener('devicemotion', onMotion); }catch(e){ weirProblem('recordClip', e); }
  };

  let stream;
  let clipFacing = 'environment';
  try{
    stream = await navigator.mediaDevices.getUserMedia({
      video: {facingMode: {ideal: clipFacing}, width: {ideal: 1280}, height: {ideal: 720}},
      audio: true            // a noise is often the whole point
    });
  }catch(e){
    await uprightAgain();
    await alertDialog('The camera could not be opened. Check Weir is allowed to use '
      + 'the camera and microphone.', 'No camera');
    return null;
  }

  return new Promise((resolve)=>{
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:500;background:#000;'
      + 'display:flex;flex-direction:column;';
    overlay.innerHTML = `
      <div style="flex:1;min-height:0;position:relative;display:flex;">
      <video id="clipPreview" autoplay playsinline muted
        style="flex:1;width:100%;min-height:0;object-fit:contain;background:#000;"></video>
      ${CAM_FLIP_HTML}</div>
      <div style="flex:0 0 auto;padding:18px 20px calc(18px + env(safe-area-inset-bottom));
                  display:flex;align-items:center;justify-content:space-between;gap:16px;background:#000;">
        <button type="button" id="clipCancel"
          style="flex:0 0 auto;padding:12px 18px;font-size:15px;border:none;border-radius:10px;
                 background:#2A2A2A;color:#fff;cursor:pointer;">Cancel</button>
        <div id="clipTimer" style="flex:1;text-align:center;color:#fff;font-size:15px;
             font-weight:600;font-variant-numeric:tabular-nums;">Up to ${CLIP_MAX_SECONDS}s</div>
        <button type="button" id="clipGo"
          style="flex:0 0 auto;width:64px;height:64px;border-radius:50%;border:4px solid #fff;
                 background:#C0392B;cursor:pointer;"></button>
      </div>`;
    document.body.appendChild(overlay);

    const video = overlay.querySelector('#clipPreview');
    const timer = overlay.querySelector('#clipTimer');
    const goBtn = overlay.querySelector('#clipGo');
    video.srcObject = stream;

    let recorder = null, chunks = [], countdown = null, done = false;
    let turnTimer = null;

    const cleanup = ()=>{
      if(countdown) clearInterval(countdown);
      if(turnTimer) cancelAnimationFrame(turnTimer);
      try{ stream.getTracks().forEach(t => t.stop()); }catch(e){}
      if(overlay.parentNode) document.body.removeChild(overlay);
      uprightAgain();
    };

    const finish = (file)=>{
      if(done) return;
      done = true;
      cleanup();
      resolve(file);
    };

    overlay.querySelector('#clipCancel').addEventListener('click', ()=> finish(null));

    // Back camera / selfie (Oct 22), before recording starts
    const clipFlip = overlay.querySelector('[data-camflip]');
    showCamFlipIfTwo(clipFlip);
    clipFlip.addEventListener('click', async ()=>{
      if(done || (recorder && recorder.state === 'recording')) return;
      const want = clipFacing === 'environment' ? 'user' : 'environment';
      try{
        const next = await navigator.mediaDevices.getUserMedia({
          video: {facingMode: {ideal: want}, width: {ideal: 1280}, height: {ideal: 720}}, audio: true
        });
        try{ stream.getTracks().forEach(t => t.stop()); }catch(e){ weirProblem('recordClip', e); }
        stream = next; clipFacing = want;
        video.srcObject = stream;
      }catch(e){ showToast('That camera could not be opened'); }
    });

    goBtn.addEventListener('click', ()=>{
      if(recorder && recorder.state === 'recording'){
        recorder.stop();
        return;
      }

      const type = clipMimeType();
      // Which way up, from the tilt when Record is pressed (iPhone turns by itself)
      const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent || '');
      const screenUpright = window.innerHeight >= window.innerWidth;
      let turn = 0;
      if(!isIOS && screenUpright && Math.abs(tilt.x) > 6.5 && Math.abs(tilt.x) > Math.abs(tilt.y)){
        turn = tilt.x > 0 ? -90 : 90;
      }
      let recordFrom = stream;
      if(turn && video.videoWidth && HTMLCanvasElement.prototype.captureStream){
        const vw = video.videoWidth, vh = video.videoHeight;
        const cv = document.createElement('canvas');
        cv.width = vh; cv.height = vw;
        const cx = cv.getContext('2d');
        const draw = ()=>{
          if(done) return;
          cx.setTransform(1, 0, 0, 1, 0, 0);
          cx.translate(cv.width / 2, cv.height / 2);
          cx.rotate(turn * Math.PI / 180);
          cx.drawImage(video, -vw / 2, -vh / 2, vw, vh);
          turnTimer = requestAnimationFrame(draw);
        };
        draw();
        const cs = cv.captureStream(30);
        recordFrom = new MediaStream(cs.getVideoTracks().concat(stream.getAudioTracks()));
      }
      try{
        const rates = opts.small ? {videoBitsPerSecond: 1200000, audioBitsPerSecond: 64000} : {};
        recorder = type ? new MediaRecorder(recordFrom, Object.assign({mimeType: type}, rates))
                        : new MediaRecorder(recordFrom, rates);
      }catch(e){
        finish(null);
        return;
      }

      chunks = [];
      recorder.ondataavailable = (e)=>{ if(e.data && e.data.size) chunks.push(e.data); };
      recorder.onstop = ()=>{
        const blobType = (recorder.mimeType || type || 'video/mp4').split(';')[0];
        const ext = blobType.indexOf('mp4') !== -1 ? 'mp4' : 'webm';
        const blob = new Blob(chunks, {type: blobType});
        if(!blob.size){ finish(null); return; }
        const stamp = new Date().toISOString().slice(0,16).replace(/[:T]/g,'-');
        finish(new File([blob], 'weir-' + stamp + '.' + ext, {type: blobType}));
      };

      recorder.start();
      goBtn.style.borderRadius = '10px';
      goBtn.style.width = '52px';
      goBtn.style.height = '52px';

      let left = CLIP_MAX_SECONDS;
      timer.textContent = left + 's';
      countdown = setInterval(()=>{
        left--;
        timer.textContent = left + 's';
        // A hard stop, so a clip can never run away and become unsendable
        if(left <= 0){
          clearInterval(countdown);
          if(recorder && recorder.state === 'recording') recorder.stop();
        }
      }, 1000);
    });
  });
}

// Hands the clip to the phone's own share sheet — messages, email, anywhere.
// Falls back to a download where sharing files is not supported.
async function shareClip(file, customer){
  if(!file) return;

  const who = customer ? (customer.name || '') : '';
  const title = who ? 'Weir \u2014 ' + who : 'Weir clip';
  const text = who
    ? who + (customer && customer.address ? ' \u2014 ' + customer.address : '')
    : 'Clip from Weir';

  try{
    if(navigator.canShare && navigator.canShare({files: [file]})){
      await navigator.share({files: [file], title, text});
      return;
    }
  }catch(e){
    // Cancelled, or sharing refused — fall through to saving it
    if(e && e.name === 'AbortError') return;
  }

  try{
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(()=> URL.revokeObjectURL(url), 10000);
    showToast('Saved to your downloads \u2014 send it from there');
  }catch(e){
    showToast('Could not share that clip');
  }
}

async function recordAndShareClip(){
  const customer = customers.find(c => c.id === currentVisitCustomerId);
  const file = await recordClip();
  if(!file) return;
  await shareClip(file, customer);
}

// A file input hands off to the phone's camera app, which always makes you
// confirm with "Use Photo". Showing the preview in-app means one tap: shutter
// captures the frame and closes. Falls back to the file input if the camera
// can't be opened.
// Every photo button uses the same in-app camera as the Before and After photos
// (Nov 6). The picture goes to the button's own file box as if it had been chosen
// there, so each place keeps handling it the way it always has. Where the camera
// can't open (no camera, permission refused), the phone's own camera app is used.
async function openCameraFor(fileInput){
  try{
    const data = await captureFromCamera(900, 0.5);
    if(!data) return;                 // cancelled
    const blob = await (await fetch(data)).blob();
    const file = new File([blob], 'photo.jpg', {type: blob.type || 'image/jpeg'});
    const dt = new DataTransfer();
    dt.items.add(file);
    fileInput.files = dt.files;
    fileInput.dispatchEvent(new Event('change', {bubbles: true}));
  }catch(err){
    fileInput.click();
  }
}

function captureFromCamera(maxDim, quality){
  return new Promise((resolve, reject)=>{
    if(!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia){
      reject(new Error('no camera'));
      return;
    }

    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:fixed;inset:0;z-index:500;background:#000;'
      + 'display:flex;flex-direction:column;touch-action:none;';
    overlay.innerHTML = `
      <div style="flex:1;min-height:0;position:relative;display:flex;overflow:hidden;">
      <video id="camPreview" autoplay playsinline muted
        style="flex:1;width:100%;min-height:0;object-fit:contain;background:#000;"></video>
      <div id="camZoomLbl" style="display:none;position:absolute;top:12px;left:50%;transform:translateX(-50%);padding:4px 12px;border-radius:14px;background:rgba(0,0,0,0.55);color:#fff;font-size:14px;font-weight:600;pointer-events:none;"></div>
      ${CAM_FLIP_HTML}</div>
      <div style="flex:0 0 auto;padding:18px 20px calc(18px + env(safe-area-inset-bottom));
                  display:flex;align-items:center;justify-content:space-between;gap:16px;background:#000;">
        <button type="button" id="camCancel"
          style="flex:0 0 auto;padding:12px 18px;font-size:15px;border:none;border-radius:10px;
                 background:rgba(255,255,255,0.15);color:#fff;cursor:pointer;">Cancel</button>
        <button type="button" id="camShutter" aria-label="Take photo"
          style="flex:0 0 auto;width:74px;height:74px;border-radius:50%;border:5px solid rgba(255,255,255,0.35);
                 background:#fff;cursor:pointer;"></button>
        <button type="button" id="camFlash"
          style="flex:0 0 auto;padding:12px 18px;font-size:15px;border:none;border-radius:10px;
                 background:rgba(255,255,255,0.15);color:#fff;cursor:pointer;">Flash off</button>
      </div>`;

    const flashBtn = overlay.querySelector('#camFlash');
    // There at once (Oct 28), not after the camera starts: hidden straight
    // away only on a phone whose camera had no flash last time
    try{ if(deviceGet('camTorch') === false) flashBtn.style.visibility = 'hidden'; }catch(e){}
    document.body.appendChild(overlay);

    const video = overlay.querySelector('#camPreview');
    let stream = null;
    let facing = 'environment';
    let done = false;
    let flashOn = false;

    // The torch is a track capability, not a camera setting, so it is turned on
    // and off live rather than reopening the stream.
    async function applyFlash(){
      const track = stream && stream.getVideoTracks()[0];
      if(!track || !track.getCapabilities) return false;
      let caps = {};
      try{ caps = track.getCapabilities() || {}; }catch(e){ return false; }
      if(!caps.torch) return false;
      try{
        await track.applyConstraints({advanced: [{torch: flashOn}]});
        return true;
      }catch(e){ return false; }
    }

    function showFlashButton(supported){
      // Kept in the layout even when unsupported, so the shutter stays centred
      flashBtn.style.visibility = supported ? 'visible' : 'hidden';
      flashBtn.textContent = flashOn ? 'Flash on' : 'Flash off';
      flashBtn.style.background = flashOn ? 'rgba(255,214,102,0.9)' : 'rgba(255,255,255,0.15)';
      flashBtn.style.color = flashOn ? '#231a08' : '#fff';
    }

    flashBtn.addEventListener('click', async ()=>{
      flashOn = !flashOn;
      // Pressed before the camera is up: kept, and turned on when it is
      if(!stream){ showFlashButton(true); return; }
      const worked = await applyFlash();
      if(!worked){
        flashOn = false;
        flashBtn.textContent = 'No flash';
        setTimeout(()=> showFlashButton(true), 1200);
        return;
      }
      showFlashButton(true);
    });

    // Which way up the phone is held, from its tilt sensor (no permission on Android)
    let tilt = {x: 0, y: 9.8};
    const onMotion = (e)=>{
      const g = e && e.accelerationIncludingGravity;
      if(g && typeof g.x === 'number' && typeof g.y === 'number') tilt = {x: g.x, y: g.y};
    };
    try{ window.addEventListener('devicemotion', onMotion); }catch(e){}
    function stop(){
      try{ window.removeEventListener('devicemotion', onMotion); }catch(e){}
      // Turn the torch off before releasing the camera, or it can stay lit.
      // applyConstraints returns a promise, so the try/catch around it caught
      // nothing — on some Android devices it rejects with "setPhotoOptions
      // failed" and surfaced as an unhandled error in front of the technician.
      // The torch going out is best-effort; a failure here is not worth a word.
      try{
        const track = stream && stream.getVideoTracks()[0];
        if(track && track.getCapabilities && (track.getCapabilities() || {}).torch){
          const p = track.applyConstraints({advanced: [{torch: false}]});
          if(p && typeof p.catch === 'function') p.catch(()=>{});
        }
      }catch(e){}
      if(stream) stream.getTracks().forEach(t => t.stop());
      if(overlay.parentNode) document.body.removeChild(overlay);
    }

    // Phones with more than one rear camera label the ultra-wide as such.
    // Picking it gets the whole pool in frame without walking backwards.
    async function widestRearCameraId(){
      try{
        const devices = await navigator.mediaDevices.enumerateDevices();
        const cams = devices.filter(d => d.kind === 'videoinput');
        // Only a back lens (Oct 22): some phones call the selfie camera
        // "ultra wide" too, and it was being picked
        const wide = cams.find(d=>{
          const l = (d.label || '').toLowerCase();
          if(/front|user|selfie|facetime/.test(l)) return false;
          return l.includes('ultra') || l.includes('0.5') || l.includes('wide angle');
        });
        return wide ? wide.deviceId : null;
      }catch(e){ return null; }
    }

    // Zoom all the way out if the camera exposes a zoom range
    async function zoomOut(track){
      try{
        if(!track.getCapabilities) return;
        const caps = track.getCapabilities();
        if(caps.zoom && typeof caps.zoom.min === 'number'){
          await track.applyConstraints({advanced: [{zoom: caps.zoom.min}]});
        }
      }catch(e){ /* not supported — the default view is what we get */ }
      finally{ readZoomRange(track); }
    }

    // Pinch to zoom the camera itself (Nov 20), not the page. The camera's own zoom is used
    // where the phone offers it; otherwise the picture is enlarged and cropped to match.
    let zoomF = 1, hwRange = null, zoomTrack = null, zoomBusy = false, zoomWant = null;
    const zoomLbl = overlay.querySelector('#camZoomLbl');
    function readZoomRange(track){
      hwRange = null; zoomTrack = track || null;
      try{
        const c = track && track.getCapabilities ? track.getCapabilities() : null;
        if(c && c.zoom && typeof c.zoom.max === 'number' && typeof c.zoom.min === 'number' && c.zoom.max > c.zoom.min) hwRange = {min: c.zoom.min, max: c.zoom.max};
      }catch(e){ hwRange = null; }
      zoomF = 1; video.style.transform = ''; zoomLbl.style.display = 'none';
    }
    async function pushHwZoom(){
      if(zoomBusy || zoomWant === null || !zoomTrack) return;
      zoomBusy = true;
      const want = zoomWant; zoomWant = null;
      try{ await zoomTrack.applyConstraints({advanced: [{zoom: want}]}); }catch(e){}
      zoomBusy = false;
      if(zoomWant !== null) pushHwZoom();
    }
    function setZoom(f){
      const top = hwRange ? Math.min(8, hwRange.max / hwRange.min) : 4;
      zoomF = Math.max(1, Math.min(top, f));
      if(hwRange){ zoomWant = hwRange.min * zoomF; pushHwZoom(); }
      else video.style.transform = zoomF > 1 ? 'scale(' + zoomF + ')' : '';
      zoomLbl.textContent = (Math.round(zoomF * 10) / 10) + '\u00d7';
      zoomLbl.style.display = zoomF > 1.04 ? 'block' : 'none';
    }
    let pinch = null;
    const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
    overlay.addEventListener('touchstart', e=>{
      if(e.touches.length === 2) pinch = {d: dist(e.touches), f: zoomF};
    }, {passive: true});
    overlay.addEventListener('touchmove', e=>{
      if(e.touches.length >= 2){
        e.preventDefault();   // never the page's own zoom
        if(!pinch) pinch = {d: dist(e.touches), f: zoomF};
        if(pinch.d > 0) setZoom(pinch.f * dist(e.touches) / pinch.d);
      }
    }, {passive: false});
    const pinchEnd = e=>{ if(!e.touches || e.touches.length < 2) pinch = null; };
    overlay.addEventListener('touchend', pinchEnd, {passive: true});
    overlay.addEventListener('touchcancel', pinchEnd, {passive: true});
    ['gesturestart', 'gesturechange', 'gestureend'].forEach(n => overlay.addEventListener(n, e => e.preventDefault()));

    async function open(flipping){
      try{
        if(stream) stream.getTracks().forEach(t => t.stop());

        // Labels are only readable once permission has been granted, so the
        // first open uses facingMode and later ones can name the wide lens.
        let wideId = facing === 'environment' ? await widestRearCameraId() : null;

        const base = {width:{ideal:1920}, height:{ideal:1440}};
        stream = await navigator.mediaDevices.getUserMedia({
          video: wideId
            ? Object.assign({deviceId: {exact: wideId}}, base)
            : Object.assign({facingMode: facing}, base),
          audio: false
        });

        const track = stream.getVideoTracks()[0];
        if(track) await zoomOut(track);

        // Only the rear camera usually has a torch, and only on some devices
        let torchAvailable = false;
        try{
          const caps = track && track.getCapabilities ? track.getCapabilities() : {};
          torchAvailable = !!(caps && caps.torch);
        }catch(e){ torchAvailable = false; }
        if(!torchAvailable) flashOn = false;
        // Remembered for next time, for the back camera only (a selfie has none)
        if(facing === 'environment') try{ deviceSet('camTorch', torchAvailable); }catch(e){}
        showFlashButton(torchAvailable);
        if(flashOn) await applyFlash();

        // If this was the first open, the wide lens may only now be nameable
        if(!wideId && facing === 'environment'){
          const found = await widestRearCameraId();
          const current = track && track.getSettings ? track.getSettings().deviceId : null;
          if(found && found !== current){
            stream.getTracks().forEach(t => t.stop());
            stream = await navigator.mediaDevices.getUserMedia({
              video: Object.assign({deviceId: {exact: found}}, base), audio: false
            });
            const t2 = stream.getVideoTracks()[0];
            if(t2) await zoomOut(t2);
          }
        }

        video.srcObject = stream;
      }catch(err){
        // A named lens can be refused — fall back to the plain rear camera
        try{
          stream = await navigator.mediaDevices.getUserMedia({
            video: {facingMode: facing}, audio: false
          });
          video.srcObject = stream;
          const t = stream.getVideoTracks()[0];
          if(t) await zoomOut(t);
        }catch(err2){
          // A flip that fails goes back to the camera it was on
          if(flipping){
            facing = facing === 'environment' ? 'user' : 'environment';
            showToast('That camera could not be opened');
            return open(false);
          }
          stop();
          if(!done){ done = true; reject(err2); }
        }
      }
    }

    // Back camera / selfie (Oct 22)
    const camFlip = overlay.querySelector('[data-camflip]');
    showCamFlipIfTwo(camFlip);
    let flipBusy = false;
    camFlip.addEventListener('click', async ()=>{
      if(done || flipBusy) return;
      flipBusy = true;
      facing = facing === 'environment' ? 'user' : 'environment';
      try{ await open(true); }finally{ flipBusy = false; }
    });

    overlay.querySelector('#camCancel').addEventListener('click', ()=>{
      if(done) return;
      done = true;
      stop();
      resolve(null);          // cancelled, not an error
    });

    overlay.querySelector('#camShutter').addEventListener('click', ()=>{
      if(done || !video.videoWidth) return;
      done = true;
      const scale = Math.min(1, maxDim / Math.max(video.videoWidth, video.videoHeight));
      const w = Math.round(video.videoWidth * scale), h = Math.round(video.videoHeight * scale);
      // Held on its side while the screen stays upright: turn the photo to match
      const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent || '');
      const screenUpright = window.innerHeight >= window.innerWidth;
      let turn = 0;
      if(!isIOS && screenUpright && Math.abs(tilt.x) > 6.5 && Math.abs(tilt.x) > Math.abs(tilt.y)){
        turn = tilt.x > 0 ? -90 : 90;      // top of the phone to the left : to the right
      }
      const canvas = document.createElement('canvas');
      canvas.width = turn ? h : w;
      canvas.height = turn ? w : h;
      const ctx = canvas.getContext('2d');
      // Zoomed in by enlarging (no camera zoom on this phone): the middle part is what was seen
      const dz = (!hwRange && zoomF > 1) ? zoomF : 1;
      const sw = video.videoWidth / dz, sh = video.videoHeight / dz;
      const sx = (video.videoWidth - sw) / 2, sy = (video.videoHeight - sh) / 2;
      if(turn){
        ctx.translate(canvas.width / 2, canvas.height / 2);
        ctx.rotate(turn * Math.PI / 180);
        ctx.drawImage(video, sx, sy, sw, sh, -w / 2, -h / 2, w, h);
      } else {
        ctx.drawImage(video, sx, sy, sw, sh, 0, 0, w, h);
      }
      const data = canvas.toDataURL('image/jpeg', quality);
      stop();
      resolve(data);
    });

    open();
  });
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
        canvas.getContext('2d').drawImage(img, 0, 0, width, height);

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

// Shows one photo at full size over everything else. Tap anywhere to close.
function openPhotoFullSize(dataUrl, onDelete){
  if(!dataUrl) return;

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;z-index:600;background:rgba(8,20,19,0.92);'
    + 'display:flex;flex-direction:column;cursor:zoom-out;';

  const img = document.createElement('img');
  img.src = dataUrl;
  img.alt = 'Photo';
  img.className = 'no-mat';   // the full-size view stays edge to edge (Oct 23)
  img.style.cssText = 'flex:1;width:100%;min-height:0;object-fit:contain;padding:16px;'
    + 'box-sizing:border-box;display:block;';
  overlay.appendChild(img);

  // No button. The whole overlay closes on a tap, so the only thing needed is
  // to say so clearly — at a size that is actually noticed against a
  // full-screen photo.
  // Styled exactly like the camera's Cancel and Flash buttons, so the two
  // full-screen views read as the same app rather than two different ones.
  const bar = document.createElement('div');
  // No band of its own: the bubble sits on the dimmed screen (Sept 29; it had
  // a thick black band round it)
  bar.style.cssText = 'flex:0 0 auto;padding:18px 20px calc(18px + env(safe-area-inset-bottom));'
    + 'display:flex;flex-direction:column;align-items:center;justify-content:center;gap:12px;background:transparent;';
  // Removing a photo happens here: the photo is open, so it's clear which one
  if(typeof onDelete === 'function'){
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = 'Delete photo';
    del.style.cssText = 'flex:0 0 auto;padding:12px 22px;font-size:15px;font-weight:600;border:none;'
      + "border-radius:10px;background:#B8492E;color:#fff;cursor:pointer;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;";
    del.addEventListener('click', (e)=>{
      e.stopPropagation();
      if(typeof close === 'function') close();
      try{ onDelete(); }catch(err){ weirProblem('openPhotoFullSize', err); }
      showToast('Photo deleted');
    });
    bar.appendChild(del);
  }

  // Downloading a photo happens here too (Dec 6): the photo is open, so it's clear
  // which one is being saved. It used to be a button on the report's own row.
  const save = document.createElement('button');
  save.type = 'button';
  save.textContent = 'Download photo';
  save.style.cssText = 'flex:0 0 auto;padding:12px 22px;font-size:15px;font-weight:600;border:none;'
    + "border-radius:10px;background:#3E4746;color:#fff;cursor:pointer;font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;";
  save.addEventListener('click', (e)=>{
    e.stopPropagation();                 // not a tap on the photo: the viewer stays open
    try{
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download = 'weir-photo-' + new Date().toISOString().slice(0, 10) + '.jpg';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      showToast('Photo downloaded');
    }catch(err){ weirProblem('openPhotoFullSize', err); showToast('Could not download that photo'); }
  });
  bar.appendChild(save);

  const hint = document.createElement('div');
  hint.textContent = 'Tap the photo to close';
  // Solid: the same grey it looked before, with nothing showing through
  hint.style.cssText = 'flex:0 0 auto;padding:12px 18px;font-size:15px;border:none;'
    + 'border-radius:10px;background:#3E4746;color:#fff;'
    + "font-family:-apple-system,BlinkMacSystemFont,'Inter',sans-serif;pointer-events:none;";
  bar.appendChild(hint);

  overlay.appendChild(bar);

  let closed = false;
  const close = ()=>{
    if(closed) return;
    closed = true;
    photoViewerOpen = false;
    if(overlay.parentNode) document.body.removeChild(overlay);
  };

  overlay.addEventListener('click', close);

  // The phone's own Back must close this, not fall through to the visit — where
  // it was reaching the "cancel this report" prompt and losing the whole visit.
  photoViewerOpen = true;
  closePhotoViewer = close;

  document.body.appendChild(overlay);
}

function makePhotoController(ids){
  // How many photos: three, unless the screen says otherwise (Oct 3: a work
  // order with several line items takes more)
  const MAX_SHOTS = ids.max || PHOTOS_PER_STEP;
  let shots = [];                                 // data URLs, in the order taken
  const takeBtn = document.getElementById(ids.takeBtn);
  const fileInput = document.getElementById(ids.fileInput);
  const previewWrap = document.getElementById(ids.previewWrap);
  const previewImg = document.getElementById(ids.previewImg);
  const removeBtn = document.getElementById(ids.removeBtn);
  const takeWords = takeBtn ? takeBtn.textContent : 'Take photo';
  // One remove per photo now, on the photo itself
  if(removeBtn) removeBtn.style.display = 'none';
  if(previewImg) previewImg.style.display = 'none';

  function draw(){
    previewWrap.querySelectorAll('[data-shot]').forEach(n => n.remove());
    previewWrap.style.display = shots.length ? 'flex' : 'none';
    previewWrap.style.justifyContent = 'center';
    previewWrap.style.alignItems = 'flex-start';
    previewWrap.style.flexWrap = 'wrap';
    previewWrap.style.gap = '10px';
    shots.forEach((data, i)=>{
      const cell = document.createElement('div');
      cell.dataset.shot = String(i);
      cell.style.cssText = 'position:relative;width:27%;min-width:96px;';
      const img = document.createElement('img');
      img.src = data;
      img.alt = 'Photo ' + (i + 1);
      img.title = 'Tap to see it full size';
      img.style.cssText = 'width:100%;border-radius:10px;border:1px solid var(--line);display:block;cursor:zoom-in;';
      img.addEventListener('click', ()=> openPhotoFullSize(data, ()=>{
        const at = shots.indexOf(data);
        if(at !== -1) shots.splice(at, 1);
        draw();
        if(ids.onChange) ids.onChange();
      }));
      cell.appendChild(img);
      if(shots.length > 1){
        const num = document.createElement('span');
        num.textContent = String(i + 1);
        num.style.cssText = 'position:absolute;left:6px;top:6px;min-width:22px;height:22px;border-radius:11px;'
          + 'background:rgba(9,32,34,0.75);color:#fff;font-size:12px;font-weight:700;display:flex;align-items:center;justify-content:center;padding:0 6px;';
        cell.appendChild(num);
      }
      previewWrap.appendChild(cell);
    });
    if(takeBtn){
      takeBtn.style.display = shots.length >= MAX_SHOTS ? 'none' : '';
      // The most it takes, rather than a count (Oct 2)
      takeBtn.textContent = (shots.length ? 'Take another' : takeWords) + ' (Max ' + MAX_SHOTS + ')';
    }
  }
  function add(data){
    if(!data || shots.length >= MAX_SHOTS) return;
    shots.push(data);
    draw();
    if(ids.onChange) ids.onChange();
    // Kept the moment it is taken, not on the next two-second tick (Nov 6)
    try{ if(typeof saveVisitInProgress === 'function') setTimeout(saveVisitInProgress, 0); }catch(e){ weirProblem('makePhotoController', e); }
  }
  function clear(){
    shots = [];
    fileInput.value = '';
    draw();
    if(ids.onChange) ids.onChange();
    try{ if(typeof saveVisitInProgress === 'function') setTimeout(saveVisitInProgress, 0); }catch(e){ weirProblem('makePhotoController', e); }
  }

  takeBtn.addEventListener('click', async ()=>{
    if(shots.length >= MAX_SHOTS) return;
    try{
      const data = await captureFromCamera(900, 0.5);
      if(data) add(data);              // null means they cancelled
    }catch(err){
      // No camera, permission refused, or an older browser: use the file input
      fileInput.click();
    }
  });

  fileInput.addEventListener('change', async (e)=>{
    const file = e.target.files[0];
    if(!file) return;
    try{
      add(await resizeImageFile(file, 1200, 0.7));
    }catch(err){
      showToast('Could not load that photo \u2014 try again');
    }
    fileInput.value = '';
  });

  // The button says (Max 3) before the first photo too
  try{ draw(); }catch(e){ weirProblem('makePhotoController', e); }

  return {
    getData: ()=> shots[0] || null,
    getAll: ()=> shots.slice(),
    setData: (dataUrl)=>{ shots = dataUrl ? [dataUrl] : []; draw(); if(ids.onChange) ids.onChange(); },
    setAll: (list)=>{ shots = (list || []).filter(Boolean).slice(0, MAX_SHOTS); draw(); if(ids.onChange) ids.onChange();
      try{ if(typeof saveVisitInProgress === 'function') setTimeout(saveVisitInProgress, 0); }catch(e){ weirProblem('makePhotoController', e); } },
    clear
  };
}

function beforeControllerFor(type){
  return type === 'pool' ? poolBeforePhotoController
    : type === 'spa' ? spaBeforePhotoController
    : fountainBeforePhotoController;
}

// Date and time together, for the report header
function fmtDateTime(iso){
  const d = new Date(iso);
  return d.toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'})
    + ' at ' + d.toLocaleTimeString(undefined, {hour:'numeric', minute:'2-digit'});
}

function visitHistorySections(customer){
  const out = [];
  if(customer.hasPool !== false) out.push({type:'pool', label:'Pool'});
  if(customer.hasSpa) out.push({type:'spa', label:'Spa'});
  getValidFountains(customer).forEach(f=>{
    out.push({type:'fountain', fountainId:f.id, label:f.name});
  });
  return out;
}

function renderVisitHistorySeg(){
  const customer = customers.find(c => c.id === currentVisitCustomerId);
  const container = document.getElementById('visitHistorySeg');
  if(!customer || !container) return;
  const sections = visitHistorySections(customer);
  if(!sections.some(s => s.type === visitHistoryType &&
      (s.type !== 'fountain' || s.fountainId === visitHistoryFountainId))){
    visitHistoryType = sections.length ? sections[0].type : 'pool';
    visitHistoryFountainId = sections.length ? sections[0].fountainId : null;
  }
  container.innerHTML = '';
  sections.forEach(s=>{
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost';
    btn.style.width = 'auto';
    btn.style.padding = '7px 12px';
    btn.style.fontSize = '12.5px';
    btn.textContent = s.label;
    const active = s.type === visitHistoryType &&
      (s.type !== 'fountain' || s.fountainId === visitHistoryFountainId);
    if(active){
      btn.style.background = 'var(--teal-deep)';
      btn.style.color = '#fff';
      btn.style.borderColor = 'var(--teal-deep)';
    }
    btn.addEventListener('click', ()=>{
      visitHistoryType = s.type;
      visitHistoryFountainId = s.fountainId || null;
      renderVisitHistorySeg();
      renderVisitHistory();
    });
    container.appendChild(btn);
  });
}

async function renderVisitHistory(){
  const customer = customers.find(c => c.id === currentVisitCustomerId);
  const listEl = document.getElementById('visitHistoryList');
  const headEl = document.getElementById('visitHistoryHead');
  const titleEl = document.getElementById('visitHistoryTitle');
  if(!customer || !listEl) return;

  let list = [];
  let label = 'Pool';
  if(visitHistoryType === 'fountain' && visitHistoryFountainId){
    list = await loadFountainReadings(customer.id, visitHistoryFountainId);
    const f = getValidFountains(customer).find(x => x.id === visitHistoryFountainId);
    label = f ? f.name : 'Fountain';
  } else {
    list = (await loadReadings(customer.id, visitHistoryType)).filter(r => !(r && r.superseded));
    label = visitHistoryType === 'spa' ? 'Spa' : 'Pool';
  }

  if(titleEl) titleEl.textContent = label + ' reading history';
  // Whole visits skipped belong in every body of water's history too
  try{
    const whole = (await loadSkippedVisits(customer.id)) || [];
    const have = new Set(list.map(r => String(r.date || '').slice(0, 10)));
    whole.forEach(s=>{
      if(!s || !s.date || have.has(String(s.date).slice(0, 10))) return;
      list = list.concat([{id: s.id, date: s.timestamp || s.date, skipped: true, wholeVisit: true, notes: s.reason || ''}]);
    });
    list = list.slice().sort((a, b)=> String(b.date || '').localeCompare(String(a.date || '')));
  }catch(e){}

  if(visitHistoryDateFilter){
    list = list.filter(r => (r.date || '').slice(0,10) === visitHistoryDateFilter);
  }

  const chemList = chemListFor(visitHistoryType === 'spa' ? 'spa'
    : (visitHistoryType === 'fountain' ? 'fountain' : 'pool'));
  const SHORT = {chlorine:'Cl', ph:'pH', alkalinity:'TA', cya:'CYA', tds:'TDS'};
  const cols = '110px ' + chemList.map(()=> '1fr').join(' ') + ' 34px';

  if(list.length === 0){
    if(headEl) headEl.style.display = 'none';
    listEl.innerHTML = '<div class="empty">' +
      (visitHistoryDateFilter ? 'No readings on that date.' : 'No readings logged yet.') + '</div>';
    return;
  }

  if(headEl){
    headEl.style.display = 'grid';
    headEl.style.gridTemplateColumns = cols;
    headEl.innerHTML = '<div>Date</div>'
      + chemList.map(ch => `<div style="text-align:center;">${SHORT[ch.key] || ch.label}</div>`).join('')
      + '<div></div>';
  }

  listEl.innerHTML = '';
  list.forEach(r=>{
    const row = document.createElement('div');
    row.className = 'hist-row';
    row.style.gridTemplateColumns = cols;
    let cells = `<div>${fmtDate(r.date)}</div>`;
    if(r.skipped){
      cells += `<div class="hist-val" style="grid-column:span ${chemList.length};color:var(--rust);font-weight:600;">${r.wholeVisit ? 'Service skipped' : 'Skipped'}</div>`;
      row.innerHTML = cells + '<div></div>';
      listEl.appendChild(row);
      return;
    }
    chemList.forEach(chem=>{
      const val = r[chem.key];
      cells += `<div class="hist-val">${val !== '' && val !== undefined ? val : '—'}</div>`;
    });
    row.innerHTML = cells;

    const photoCell = document.createElement('div');
    photoCell.style.display = 'flex';
    photoCell.style.justifyContent = 'center';
    const hasPhotos = !!(r.photo || r.beforePhoto);
    const pBtn = document.createElement('button');
    pBtn.type = 'button';
    pBtn.textContent = '📷';
    pBtn.style.background = 'none';
    pBtn.style.border = 'none';
    pBtn.style.padding = '0';
    pBtn.style.fontSize = '14px';
    pBtn.style.lineHeight = '1';
    pBtn.style.cursor = hasPhotos ? 'pointer' : 'default';
    pBtn.style.opacity = hasPhotos ? '1' : '0.25';
    pBtn.title = hasPhotos ? 'View photos from this visit' : 'No photo on this visit';
    if(hasPhotos){
      pBtn.addEventListener('click', ()=> openVisitHistoryPhotos(r, fmtDate(r.date)));
    }
    photoCell.appendChild(pBtn);
    row.appendChild(photoCell);

    listEl.appendChild(row);
  });
}

function openVisitHistoryPhotos(r, dateLabel){
  const shot = (lbl, data)=> data ? `
    <div style="margin-bottom:14px;">
      <div style="font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:600;color:var(--teal-mid);text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">${lbl}</div>
      <img src="${data}" style="width:100%;border-radius:10px;border:1px solid var(--line);display:block;" alt="${lbl} photo">
    </div>` : '';
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:520px;max-height:86vh;overflow-y:auto;">
      <h3 style="font-size:15px;margin:0 0 12px;">Photos — ${dateLabel}</h3>
      ${shot('Before', r.beforePhoto)}${shot('After', r.photo)}
      <div class="btn-row"><button class="btn btn-primary" id="vhPhotoClose">Close</button></div>
    </div>`;
  document.body.appendChild(overlay);
  const cleanup = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#vhPhotoClose').addEventListener('click', cleanup);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) cleanup(); });
}

// The technicians as the website orders them (anyone not in that order yet
// goes at the end, as they were)
function techniciansInOrder(){
  // Always alphabetical, the same as the website (Sept 29)
  return (lsGet('technicians') || []).slice().sort((a, b) =>
    String((a && a.name) || '').localeCompare(String((b && b.name) || ''), undefined, {sensitivity: 'base'}));
}

function loadAdminTechnicians(){
  adminTechnicians = techniciansInOrder();
}

function saveAdminTechnicians(){
  lsSet('technicians', adminTechnicians);
}

function techCustomerCount(techId){
  return customers.filter(c => c.technicianId === techId && c.active !== false).length;
}

function renderTechList(){
  rememberPlace();
  loadAdminTechnicians();
  const container = document.getElementById('techList');
  document.getElementById('techListCard').style.display = 'block';
  document.getElementById('techFormCard').style.display = 'none';
  document.getElementById('techRouteCard').style.display = 'none';

  if(adminTechnicians.length === 0){
    container.innerHTML = '<div class="empty">No technicians yet — add them on the website first.</div>';
    return;
  }
  container.innerHTML = '';
  adminTechnicians
    .slice()
    .sort((a,b)=> (a.name||'').localeCompare(b.name||''))
    .forEach(t=>{
      const row = document.createElement('div');
      row.className = 'cust-row';
      const count = techCustomerCount(t.id);
      // Customers moved to them just once, today or later (someone else's customer)
      const todayISO = todayDateStr();
      const temp = new Set(loadReschedules().filter(r => r && r.technicianId && String(r.technicianId) === String(t.id)
        && (r.toDate || '') >= todayISO
        && customers.some(c => c && c.id === r.customerId && String(c.technicianId || '') !== String(t.id)))
        .map(r => r.customerId)).size;
      const tempBit = temp ? temp + ' temporary ' + (temp === 1 ? 'customer' : 'customers') + ' \u00b7 ' : '';
      row.innerHTML = `<div><div class="cust-name">${t.name}</div><div class="cust-meta">${tempBit}${count} ${count === 1 ? 'customer' : 'customers'}</div></div>`;
      const right = document.createElement('div');
      right.style.display = 'flex';
      right.style.gap = '8px';
      right.style.flexShrink = '0';

      const routeBtn = document.createElement('button');
      routeBtn.className = 'btn btn-ghost';
      routeBtn.style.width = 'auto';
      routeBtn.style.padding = '6px 10px';
      routeBtn.style.fontSize = '12px';
      routeBtn.textContent = 'Route';
      routeBtn.addEventListener('click', (e)=>{ e.stopPropagation(); openTechRoute(t); });

      const editBtn = document.createElement('button');
      editBtn.className = 'btn btn-ghost';
      editBtn.style.width = 'auto';
      editBtn.style.padding = '6px 10px';
      editBtn.style.fontSize = '12px';
      editBtn.textContent = 'Edit';
      editBtn.addEventListener('click', (e)=>{ e.stopPropagation(); openTechEditor(t); });

      right.appendChild(routeBtn);
      right.appendChild(editBtn);
      row.appendChild(right);
      row.addEventListener('click', ()=> openTechRoute(t));
      container.appendChild(row);
    });
}

function openTechRoute(t){
  rememberPlace();
  selectedTechId = t.id;
  // Always today when a route is opened (it used to keep the last day looked at)
  techRouteDay = DAYS_OF_WEEK[new Date().getDay()];
  techRouteWeekOffset = 0;
  document.getElementById('techListCard').style.display = 'none';
  document.getElementById('techFormCard').style.display = 'none';
  document.getElementById('techRouteCard').style.display = 'block';
  const bits = [];
  if(t.phone) bits.push(t.phone);
  if(t.email) bits.push(t.email);
  document.getElementById('techRouteName').textContent =
    t.name + (bits.length ? '  \u00b7  ' + bits.join(' \u00b7 ') : '');
  renderTechDayFilter();
  renderTechRoute();
  window.scrollTo({top: 0, behavior: 'smooth'});
}

// Replaced by the day stepper above; kept as a no-op so existing calls are safe
function renderTechDayFilter(){
  return;
  const container = document.getElementById('techDayFilter');
  container.innerHTML = '';
  DAYS_OF_WEEK.forEach(day=>{
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost';
    btn.style.width = 'auto';
    btn.style.padding = '7px 12px';
    btn.style.fontSize = '12.5px';
    btn.textContent = day.slice(0,3);
    if(day === techRouteDay){
      btn.style.background = 'var(--teal-deep)';
      btn.style.color = '#fff';
      btn.style.borderColor = 'var(--teal-deep)';
    }
    btn.addEventListener('click', ()=>{
      techRouteDay = day;
      renderTechDayFilter();
      renderTechRoute();
    });
    container.appendChild(btn);
  });
}

function techRouteDate(){
  const idx = DAYS_OF_WEEK.indexOf(techRouteDay);
  if(idx === -1) return null;
  const today = new Date();
  const start = new Date(today);
  start.setHours(0,0,0,0);
  start.setDate(today.getDate() - today.getDay() + (techRouteWeekOffset * 7));
  const d = new Date(start);
  d.setDate(start.getDate() + idx);
  return d;
}

function techRouteDateISO(){
  const d = techRouteDate();
  if(!d) return '';
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10);
}

function renderTechDayLabel(){
  const el = document.getElementById('techDayLabel');
  if(!el) return;
  const d = techRouteDate();
  if(!d){ el.textContent = techRouteDay || ''; return; }
  const today = new Date();
  const same = (a,b)=> a.toDateString() === b.toDateString();
  const tom = new Date(today); tom.setDate(today.getDate() + 1);
  const yest = new Date(today); yest.setDate(today.getDate() - 1);
  let prefix = '';
  if(same(d, today)) prefix = 'Today \u00b7 ';
  else if(same(d, tom)) prefix = 'Tomorrow \u00b7 ';
  else if(same(d, yest)) prefix = 'Yesterday \u00b7 ';
  el.textContent = prefix + d.toLocaleDateString(undefined,
    {weekday:'long', month:'short', day:'numeric'});
}

// Day navigation for a technician's route, matching the route page
function techStepDay(delta){
  let i = DAYS_OF_WEEK.indexOf(techRouteDay);
  if(i === -1) i = new Date().getDay();
  let next = i + delta;
  if(next > 6){ next = 0; techRouteWeekOffset += 1; }
  else if(next < 0){ next = 6; techRouteWeekOffset -= 1; }
  techRouteDay = DAYS_OF_WEEK[next];
  renderTechRoute();
}

function renderTechRoute(){
  if(techOrderPending && (techOrderPending.techId !== selectedTechId || techOrderPending.iso !== techRouteDateISO())) endTechOrder();
  renderTechDayLabel();
  const container = document.getElementById('techRouteList');
  if(!container) return;

  const iso = techRouteDateISO();

  // One-off moves apply here the same as they do on the route page
  const reschedules = lsGet('rescheduledVisits') || [];
  const movedAway = new Set(reschedules.filter(r => r.fromDate === iso).map(r => r.customerId));
  const movedHere = new Set(reschedules.filter(r => r.toDate === iso).map(r => r.customerId));

  const base = customers.filter(cst =>
    cst.technicianId === selectedTechId
    && customerServicedOn(cst, techRouteDay)
    && cst.active !== false
    && !skipsThisDay(cst, iso)
    && !movedAway.has(cst.id));

  const movedWho = movedOntoDate(reschedules, iso);
  const movedIn = customers.filter(cst =>
    movedHereFor(movedWho, cst, selectedTechId)
    && cst.active !== false
    && !base.some(b => b.id === cst.id));

  const all = base.concat(movedIn);

  // The same order the technician sees on their own route: the one-off order
  // for this exact date first, then the weekly one, then whatever the office
  // set. This list used to read a key of its own, so it showed a different
  // order from the route it is meant to be showing.
  const ids = all.map(x => x.id);
  const routeIso = techRouteDateISO();
  // Exactly the order Today shows for this technician and date (Oct 22),
  // unless a drag here is waiting on Just today / Every week
  const pendingHere = techOrderPending && techOrderPending.techId === selectedTechId && techOrderPending.iso === routeIso;
  let order = pendingHere ? (techOrderPending.ids || []).filter(id => ids.includes(id)) : [];
  if(order.length){ ids.forEach(id => { if(!order.includes(id)) order.push(id); }); }
  else order = adminRouteOrderIds(techRouteDay, routeIso, ids, selectedTechId);
  const list = order.map(id => all.find(x => x.id === id)).filter(Boolean);
  // As shown, for Remove changes to put back
  techOrderShown = list.map(x => x.id);

  const dayNameEl = document.getElementById('techRouteDayName');
  if(dayNameEl){
    const d = techRouteDate();
    dayNameEl.textContent = d
      ? d.toLocaleDateString(undefined, {weekday:'long'})
      : (techRouteDay || '');
  }

  const doneCount = list.filter(x => x.lastServicedDate === iso).length;
  const leftCount = list.length - doneCount;

  // Jobs = this technician's work orders, filter cleans and tasks on this date
  // (Oct 3), listed under their customers and counted on their own
  const jobs = techRouteJobsFor(selectedTechId, iso);
  const jobList = jobs;
  const jobsDone = jobs.filter(j => j.done).length;
  const jobsLeft = jobs.length - jobsDone;

  // Both counts always show, even at zero
  const leftEl = document.getElementById('techRouteLeft');
  if(leftEl){
    leftEl.textContent = leftCount + '/' + list.length;
    leftEl.title = leftCount + ' of ' + list.length + ' stops left';
  }
  const jobsEl = document.getElementById('techRouteJobs');
  if(jobsEl){
    jobsEl.textContent = jobsLeft + '/' + jobList.length;
    jobsEl.title = jobsLeft + ' of ' + jobList.length
      + ' work orders, filter cleans and tasks left';
  }

  if(list.length === 0 && jobs.length === 0){
    container.innerHTML = '<div class="empty">No customers on this day.</div>';
    return;
  }

  container.innerHTML = '';
  // Dragging a stop or a job: shown straight away, then the question — just
  // today, every week, or put it back (the same bar as on Today)
  const onReorderTech = (keys)=>{
    techOrderPending = {techId: selectedTechId, day: techRouteDay, iso: techRouteDateISO(),
      ids: keys.slice(), before: (techOrderPending && techOrderPending.techId === selectedTechId
        && techOrderPending.iso === techRouteDateISO()) ? techOrderPending.before : techOrderShown.slice()};
    renderTechRoute();
    showTechOrderBanner();
  };
  list.forEach(cst=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    row.dataset.reorderKey = cst.id;
    row.style.gap = '8px';

    const grip = document.createElement('div');
    grip.textContent = '\u2261';
    grip.title = 'Drag to reorder';
    grip.style.cssText = 'flex-shrink:0;font-size:19px;color:var(--muted);padding:0 8px 0 2px;';
    attachTouchReorder(grip, row, container, '[data-reorder-key]', onReorderTech);
    row.appendChild(grip);

    const left = document.createElement('div');
    left.style.minWidth = '0';
    left.style.flex = '1 1 auto';
    const moved = movedHere.has(cst.id);

    // A visit counts as done when it was serviced on the date being viewed
    const done = cst.lastServicedDate === iso;
    if(done){
      row.style.background = 'var(--surface-alt)';
      row.style.opacity = '0.85';
      // A completed stop opens its report
      row.style.cursor = 'pointer';
      row.title = 'Open this service report';
      row.addEventListener('click', async (ev)=>{
        if(ev.target.closest('button')) return;   // leave Move and the grip alone
        if(viewJustChanged()) return;
        // Remember where this came from, so Back returns to the route rather
        // than dumping the admin on the home list
        reportOpenedFrom = {view:'technicians', techId: selectedTechId, day: techRouteDay,
                            weekOffset: techRouteWeekOffset};
        const sel = document.getElementById('reportCustomerSelect');
        if(sel){
          populateCustomerSelect(sel, 'Add a customer first');
          sel.value = cst.id;
        }
        if(typeof syncReportCustomerSearchField === 'function') syncReportCustomerSearchField();
        await refreshDateSelector(cst.id);

        // Open the report for the date being viewed, not just the newest one
        const dateSel = document.getElementById('reportReadingSelect');
        if(dateSel && Array.from(dateSel.options).some(o => o.value === iso)){
          dateSel.value = iso;
          await renderDateReport(cst.id, iso);
        }

        switchView('report', {skipRefresh: true});
      });
    }

    const tag = (bg, text) => ' <span style="background:' + bg
      + ';color:#fff;font-size:9px;font-weight:700;padding:2px 6px;border-radius:5px;vertical-align:middle;">'
      + text + '</span>';

    left.innerHTML = '<div class="cust-name"'
      + (done ? ' style="color:var(--muted);"' : '') + '>' + cst.name
      + (done ? tag('var(--green)', 'DONE \u203a') : '')
      + (moved ? (reservicedOn(cst, iso) ? tag('#B8492E', 'RESERVICE') : tag('var(--gold)', 'JUST TODAY')) : '')
      + '</div><div class="cust-meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'
      + (done && cst.lastServicedAt
          ? 'Completed ' + new Date(cst.lastServicedAt).toLocaleTimeString(undefined,
              {hour:'numeric', minute:'2-digit'})
            + (cst.lastServiceDurationMs ? ' \u00b7 ' + formatDuration(cst.lastServiceDurationMs) : '')
          : (cst.address || 'No address on file'))
      + '</div>';
    row.appendChild(left);

    const moveBtn = document.createElement('button');
    moveBtn.className = 'btn btn-ghost';
    // Pressable whether or not they've been serviced: they can still be moved
    // to another day or technician
    moveBtn.style.cssText = 'flex:0 0 auto;width:auto;padding:7px 11px;font-size:12px;';
    moveBtn.textContent = 'Reschedule';
    moveBtn.addEventListener('click', (e)=>{
      e.stopPropagation();
      openTechRescheduleModal(cst);
    });
    // The press area: the whole height of the row (its 15px top and bottom
    // padding included), out to its right edge and 10px left of the button
    const moveCell = document.createElement('div');
    moveCell.style.cssText = 'flex:0 0 auto;align-self:stretch;display:flex;align-items:center;'
      + 'margin:-15px -4px -15px 0;padding:0 4px 0 10px;cursor:pointer;';
    moveCell.addEventListener('click', (e)=>{
      e.stopPropagation();
      if(e.target === moveBtn) return;          // the button handles its own
      openTechRescheduleModal(cst);
    });
    moveCell.appendChild(moveBtn);
    row.appendChild(moveCell);

    container.appendChild(row);
    // Their jobs that day, just under them
    jobs.filter(j => String(j.customerId) === String(cst.id)).forEach(j => container.appendChild(techRouteJobRow(j, iso, onReorderTech)));
  });
  // Jobs at customers who aren't on the route that day, and tasks with no customer
  const onRoute = new Set(list.map(x => String(x.id)));
  jobs.filter(j => !onRoute.has(String(j.customerId))).forEach(j => container.appendChild(techRouteJobRow(j, iso, onReorderTech)));
  placeChosenJobs(container);
  // A job that was dragged sits where it was left, as on Today (Oct 3)
  const onceHere = ((lsGet('routeOrdersOnce') || {})[routeIso] || {})[selectedTechId];
  const dayOrder = (lsGet('routeOrders') || {})[techRouteDay];
  const localDay = fieldRouteOrder['date:' + routeIso + '|' + selectedTechId];   // as Today reads first (Oct 22)
  const rawSaved = pendingHere ? techOrderPending.ids : (Array.isArray(localDay) && localDay.length ? localDay
    : Array.isArray(onceHere) && onceHere.length ? onceHere
    : (Array.isArray(dayOrder) ? dayOrder : (dayOrder && typeof dayOrder === 'object' ? dayOrder[selectedTechId] : null)));
  if(Array.isArray(rawSaved) && rawSaved.some(k => String(k).indexOf('job:') === 0)){
    const rowFor = key => container.querySelector('[data-reorder-key="' + String(key).replace(/"/g, '\\"') + '"]');
    rawSaved.forEach((key, i)=>{
      if(String(key).indexOf('job:') !== 0) return;
      const row = rowFor(key);
      if(!row) return;
      let before = null;
      for(let j = i - 1; j >= 0 && !before; j--) before = rowFor(rawSaved[j]);
      if(before) before.after(row); else container.insertBefore(row, container.firstChild);
    });
  }
}

// A technician's work orders, filter cleans and tasks on a date, done ones too
function techRouteJobsFor(techId, iso){
  const mine = x => String(x.technicianId || '') === String(techId)
    || (Array.isArray(x.technicianIds) && x.technicianIds.map(String).indexOf(String(techId)) !== -1);
  const out = [];
  // One set to Not in app on the website's calendar stays off the routes (Oct 19).
  // A done one put back in the app from the website keeps its record (reopened)
  // and a fresh copy goes out in its place: only the copy is listed here.
  (lsGet('scheduledWorkOrders') || []).filter(j => j && j.date === iso && mine(j) && !j.held && !j.reopened).forEach(j=>{
    out.push({kind: 'work order', id: j.id, key: 'work order:' + j.id, report: 'wo:' + j.id, title: j.title || 'Work order', customerId: j.customerId, lineItems: j.lineItems || [],
      done: j.status === 'done', doneAt: j.doneAt, date: j.date, technicianId: j.technicianId, placeAfter: j.placeAfter});
  });
  (lsGet('scheduledFilterCleans') || []).filter(f => f && f.date === iso && mine(f) && !f.reopened && !fcPausedHere(f)).forEach(f=>{
    out.push({kind: 'filter clean', id: f.id, key: 'filter clean:' + f.id, report: 'fc:' + f.id, title: fcTitle(f), filterLabel: f.filterLabel, customerId: f.customerId,
      done: f.status === 'done', doneAt: f.doneAt, date: f.date, technicianId: f.technicianId, placeAfter: f.placeAfter});
  });
  (lsGet('scheduledPoolDrains') || []).filter(f => f && f.date === iso && mine(f) && !f.reopened).forEach(f=>{
    out.push({kind: 'pool drain', id: f.id, key: 'pool drain:' + f.id, report: 'pd:' + f.id, title: drainTitle(f), customerId: f.customerId,
      done: f.status === 'done', doneAt: f.doneAt, date: f.date, technicianId: f.technicianId, placeAfter: f.placeAfter});
  });
  (lsGet('tasks') || []).filter(t => t && t.date === iso && mine(t) && !t.held && !t.reopened).forEach(t=>{
    const ids = (t.customerIds || []).length ? t.customerIds : [''];
    ids.forEach(cid => out.push({kind: 'task', id: t.id, key: 'task:' + t.id + ':' + cid, report: '', title: t.title || 'Task', customerId: cid,
      done: !!t.done, doneAt: t.doneAt, date: t.date, technicianId: t.technicianId, placeAfter: t.placeAfter}));
  });
  return out.filter(j => jobCustomerLive(j.customerId));
}

// A job's row: gold, "Customer – title" as on Today, a DONE tag once finished.
// A finished work order or filter clean opens its report, as a finished stop does.
function techRouteJobRow(job, iso, onReorder){
  const customer = job.customerId ? customers.find(c => String(c.id) === String(job.customerId)) : null;
  const row = document.createElement('div');
  row.className = 'cust-row';
  row.style.gap = '8px';
  row.style.background = jobKindColours(shownJobKind(job))[0];
  cbMarkRow(row, shownJobKind(job));
  if(job.done) row.style.opacity = '0.85';
  // Its own place in the route, dragged like a stop (Oct 3)
  row.dataset.reorderKey = 'job:' + job.key;
  markJobPlace(row, job, job.customerId);
  const grip = document.createElement('div');
  grip.textContent = '\u2261';
  grip.title = 'Drag to reorder';
  grip.style.cssText = 'flex-shrink:0;font-size:19px;color:var(--muted);padding:0 8px 0 2px;';
  const list = document.getElementById('techRouteList');
  if(list && onReorder) attachTouchReorder(grip, row, list, '[data-reorder-key]', onReorder);
  row.appendChild(grip);
  const left = document.createElement('div');
  left.style.cssText = 'min-width:0;flex:1 1 auto;';
  const name = document.createElement('div');
  name.className = 'cust-name';
  name.style.cssText = "font-family:'Space Grotesk',sans-serif;font-weight:700;color:" + jobKindColours(shownJobKind(job))[1] + ';'
    + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  setJobNameLine(name, shownJobKind(job), (customer ? customer.name + ' \u2013 ' : '') + job.title);
  if(jobIsReservice(job)) name.appendChild(reserviceTagEl());
  if(job.done){
    const tag = document.createElement('span');
    tag.style.cssText = 'background:var(--green);color:#fff;font-size:9px;font-weight:700;padding:2px 6px;border-radius:5px;vertical-align:middle;margin-left:6px;';
    tag.textContent = job.report ? 'DONE \u203a' : 'DONE';
    name.appendChild(tag);
  }
  left.appendChild(name);
  const meta = document.createElement('div');
  meta.className = 'cust-meta';
  meta.style.cssText = 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
  meta.textContent = job.done && job.doneAt
    ? 'Completed ' + new Date(job.doneAt).toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'})
    : (customer ? (customer.address || 'No address on file') : '');
  left.appendChild(meta);
  row.appendChild(left);
  // Reschedule, as a stop has: another date, another technician, or both
  if(!job.done){
    const moveBtn = document.createElement('button');
    moveBtn.className = 'btn btn-ghost';
    moveBtn.style.cssText = 'flex:0 0 auto;width:auto;padding:7px 11px;font-size:12px;';
    moveBtn.textContent = 'Reschedule';
    moveBtn.addEventListener('click', e=>{ e.stopPropagation(); openJobRescheduleModal(job); });
    const moveCell = document.createElement('div');
    moveCell.style.cssText = 'flex:0 0 auto;align-self:stretch;display:flex;align-items:center;'
      + 'margin:-15px -4px -15px 0;padding:0 4px 0 10px;cursor:pointer;';
    moveCell.addEventListener('click', e=>{ e.stopPropagation(); if(e.target === moveBtn) return; openJobRescheduleModal(job); });
    moveCell.appendChild(moveBtn);
    row.appendChild(moveCell);
  }
  // Send report to customer (Dec 1): tap a job that is not finished yet and a small drop-down opens under it with the
  // same tick, worded the same, as on the job's report page. It sets the same thing on the job's record, which goes to
  // the office like a reschedule does, and the report page starts from it.
  if(!job.done && customer && isAdminUser()){
    const listKey = job.kind === 'task' ? 'tasks' : job.kind === 'filter clean' ? 'scheduledFilterCleans' : job.kind === 'pool drain' ? 'scheduledPoolDrains' : 'scheduledWorkOrders';
    const syncKind = job.kind === 'task' ? 'task' : job.kind === 'filter clean' ? 'filter_clean' : job.kind === 'pool drain' ? 'pool_drain' : 'work_order';
    const recNow = () => (lsGet(listKey) || []).find(x => x && String(x.id) === String(job.id));
    const startRec = recNow();
    if(startRec){
      row.style.flexWrap = 'wrap';
      left.style.flex = '1 1 0';   // so a long name never pushes Reschedule onto a line of its own
      row.style.cursor = 'pointer';
      const panel = document.createElement('div');
      panel.className = 'job-send-panel';
      panel.style.cssText = 'flex:0 0 100%;box-sizing:border-box;margin:13px 0 -2px;padding:12px 4px 0 30px;border-top:1px solid rgba(0,0,0,.1);display:' + (techJobSendOpen.has(job.key) ? 'block' : 'none') + ';';
      const sendRow = document.createElement('label');
      sendRow.style.cssText = 'display:flex;align-items:center;gap:9px;margin:0;font-size:13.5px;font-weight:600;color:var(--ink);cursor:pointer;text-transform:none;letter-spacing:0;';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = jobEmailStart(job.kind, startRec, job.customerId) === true;
      box.style.cssText = 'width:20px;height:20px;margin:0;flex-shrink:0;';
      sendRow.appendChild(box);
      sendRow.appendChild(document.createTextNode('Send report to customer'));
      panel.appendChild(sendRow);
      box.addEventListener('change', ()=>{
        const list = lsGet(listKey) || [];
        const rec = list.find(x => x && String(x.id) === String(job.id));
        if(!rec){ box.checked = !box.checked; showToast('This ' + jobKindLabel(shownJobKind(job)).toLowerCase() + ' is no longer here'); return; }
        rec.emailCustomer = box.checked;
        lsSet(listKey, list);
        queueOfficeWork(syncKind, rec.id, false);
        try{ fieldNoteLocalChange(); }catch(e){ weirProblem('send report tick', e); }
      });
      panel.addEventListener('click', e => e.stopPropagation());
      row.appendChild(panel);
      row.addEventListener('click', e=>{
        if(e.target.closest('button') || e.target === grip || panel.contains(e.target)) return;
        if(viewJustChanged()) return;
        const open = panel.style.display === 'none';
        panel.style.display = open ? 'block' : 'none';
        if(open) techJobSendOpen.add(job.key); else techJobSendOpen.delete(job.key);
      });
    }
  }
  if(job.done && job.report && customer){
    row.style.cursor = 'pointer';
    row.title = 'Open this report';
    row.addEventListener('click', async ()=>{
      if(viewJustChanged()) return;
      reportOpenedFrom = {view: 'technicians', techId: selectedTechId, day: techRouteDay, weekOffset: techRouteWeekOffset};
      const sel = document.getElementById('reportCustomerSelect');
      if(sel){ populateCustomerSelect(sel, 'Add a customer first'); sel.value = customer.id; }
      if(typeof syncReportCustomerSearchField === 'function') syncReportCustomerSearchField();
      await refreshDateSelector(customer.id);
      const dateSel = document.getElementById('reportReadingSelect');
      if(dateSel && Array.from(dateSel.options).some(o => o.value === job.report)){
        dateSel.value = job.report;
        await renderDateReport(customer.id, job.report);
      }
      switchView('report', {skipRefresh: true});
    });
  }
  return row;
}

// Reschedule a work order visit, filter clean or task (Oct 3): the same window
// as a stop's, a new date and/or another technician. The change goes to the
// office's record, so the website and the technician's phone follow it.
function openJobRescheduleModal(job){
  const label = jobKindLabel(shownJobKind(job)).toLowerCase();
  const customer = job.customerId ? customers.find(c => String(c.id) === String(job.customerId)) : null;
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;">'
    + '<h3 style="font-size:15px;margin:0 0 4px;"></h3>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;"></p>'
    + '<div class="field"><label>New date</label><input type="date" data-date data-nopast></div>'
    + '<div class="field"><label>Technician</label><select data-tech></select></div>'
    + '<div class="btn-row" style="flex-direction:column;gap:8px;">'
    + '<button class="btn btn-primary" data-save style="width:100%;">Reschedule</button>'
    + '<button class="btn btn-ghost" data-cancel style="width:100%;">Cancel</button></div></div>';
  overlay.querySelector('h3').textContent = 'Reschedule ' + (customer ? customer.name + ' \u2013 ' : '') + job.title;
  overlay.querySelector('p').textContent = 'Currently on ' + (job.date ? fmtDate(job.date + 'T12:00:00') : 'no date')
    + ' with ' + techNameFor(job.technicianId) + '. Pick a new date, another technician, or both.';
  const dateEl = overlay.querySelector('[data-date]');
  const techEl = overlay.querySelector('[data-tech]');
  const techs = (adminTechnicians && adminTechnicians.length ? adminTechnicians : techniciansInOrder()).filter(t => t && t.id);
  const ownId = String(job.technicianId || '');
  const addOpt = (id, text)=>{ const o = document.createElement('option'); o.value = id; o.textContent = text; techEl.appendChild(o); };
  addOpt(ownId, ownId ? techNameFor(ownId) + ' (assigned)' : 'Unassigned');
  techs.forEach(t => { if(String(t.id) !== ownId) addOpt(String(t.id), t.name || 'Technician'); });
  dateEl.value = '';
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.querySelector('[data-save]').addEventListener('click', ()=>{
    const toISO = dateEl.value;
    const tech = techEl.value !== ownId ? techEl.value : null;
    if(!toISO && !tech){ showToast('Pick a date or another technician first'); return; }
    const listKey = job.kind === 'task' ? 'tasks' : job.kind === 'filter clean' ? 'scheduledFilterCleans' : job.kind === 'pool drain' ? 'scheduledPoolDrains' : 'scheduledWorkOrders';
    const syncKind = job.kind === 'task' ? 'task' : job.kind === 'filter clean' ? 'filter_clean' : job.kind === 'pool drain' ? 'pool_drain' : 'work_order';
    const list = lsGet(listKey) || [];
    const rec = list.find(x => x && String(x.id) === String(job.id));
    if(!rec){ close(); showToast('This ' + label + ' is no longer here'); return; }
    if(toISO) rec.date = toISO;
    if(tech){
      rec.technicianId = tech;
      if(Array.isArray(rec.technicianIds)) rec.technicianIds = [tech];
    }
    lsSet(listKey, list);
    queueOfficeWork(syncKind, rec.id, false);
    try{ fieldNoteLocalChange(); }catch(e){ weirProblem('openJobRescheduleModal', e); }
    close();
    renderTechRoute();
    const when = toISO ? new Date(toISO + 'T12:00:00').toLocaleDateString(undefined, {weekday:'long', month:'short', day:'numeric'}) : '';
    showToast(jobKindLabel(shownJobKind(job)) + ' moved' + (when ? ' to ' + when : '') + (tech ? ' with ' + techNameFor(tech) : ''));
  });
  document.body.appendChild(overlay);
}

// A technician's name from their id, for the Move window
function techNameFor(id){
  if(!id) return 'no technician';
  const list = (adminTechnicians && adminTechnicians.length) ? adminTechnicians : (lsGet('technicians') || []);
  const t = list.find(x => x && String(x.id) === String(id));
  return (t && t.name) || 'another technician';
}

// Move one customer off this day — to another date, another technician, or
// both — once, or for good
function openTechRescheduleModal(customer, opts){
  // opts, from Reschedule on Today: the day on screen, what to redraw after,
  // the window's title, and whether the calendar opens straight away
  opts = opts || {};
  const redraw = ()=> (opts.after || renderTechRoute)();
  // Always the customer as they are in the list right now. A sync replaces the
  // whole list with fresh objects, so the one captured when this opened can be
  // an orphan: changing its day changed nothing that gets saved, and the old
  // day kept showing them.
  const liveCustomer = () => customers.find(c => c && c.id === customer.id) || customer;
  const fromISO = opts.fromISO || techRouteDateISO();
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:420px;">
      <h3 style="font-size:15px;margin:0 0 4px;">${opts.title || 'Reschedule'} ${customer.name}</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">Currently on ${customer.day || 'no day'} with ${techNameFor(customer.technicianId)}. Pick a new date, another technician, or both, then choose whether this is a one-off or for good.</p>
      <div class="field"><label>New date</label><input type="date" id="trDate"></div>
      <div class="field"><label>Technician</label><select id="trTech"></select></div>
      <div class="btn-row" style="flex-direction:column;gap:8px;">
        <button class="btn btn-primary" id="trOnce" style="width:100%;">Just this once</button>
        <button class="btn btn-ghost" id="trAlways" style="width:100%;">Change their regular day</button>
        <button class="btn btn-ghost" id="trCancel" style="width:100%;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const dateEl = overlay.querySelector('#trDate');
  // Everyone who can take a route; the customer's own technician first
  const techEl = overlay.querySelector('#trTech');
  const techs = (adminTechnicians && adminTechnicians.length ? adminTechnicians : techniciansInOrder())
    .filter(t => t && t.id);
  const ownId = String(customer.technicianId || '');
  const addOpt = (id, text)=>{ const o = document.createElement('option'); o.value = id; o.textContent = text; techEl.appendChild(o); };
  addOpt(ownId, ownId ? techNameFor(ownId) + ' (assigned)' : 'Unassigned');
  techs.forEach(t => { if(String(t.id) !== ownId) addOpt(String(t.id), t.name || 'Technician'); });
  const newTech = ()=> techEl.value !== ownId ? techEl.value : null;
  // Starts empty, waiting for a date: choosing only another technician then
  // plainly keeps the day they're on (Sept 29; it used to start on today)
  dateEl.value = '';
  // From Reschedule the calendar is the first thing up (inside the press)
  if(opts.openCalendar){
    try{ if(typeof dateEl.showPicker === 'function') dateEl.showPicker(); else dateEl.focus(); }
    catch(e){ try{ dateEl.focus(); }catch(e2){} }
  }
  let dateTouched = false;
  ['input', 'change'].forEach(ev => dateEl.addEventListener(ev, ()=>{ dateTouched = true; }));
  // The date counts once it's been changed, or when no other technician is
  // chosen (then today is the move). Another technician with the date left
  // alone keeps the day they're on.
  const pickedDate = ()=> (dateTouched || !newTech()) ? dateEl.value : '';
  const close = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#trCancel').addEventListener('click', close);
  overlay.addEventListener('click', (e)=>{ if(e.target === overlay) close(); });

  overlay.querySelector('#trOnce').addEventListener('click', ()=>{
    // Another technician with no new date: same day, their route instead
    const toISO = pickedDate() || (newTech() ? fromISO : '');
    if(!toISO){ showToast('Pick a date or another technician first'); return; }
    if(toISO === fromISO && !newTech()){ showToast('That\u2019s the day they\u2019re already on'); return; }
    // Replaces any earlier move, starting from their usual day (see saveMoveJustOnce)
    const home = saveMoveJustOnce(customer.id, fromISO, toISO, newTech());
    close();
    redraw();
    if(home){ showToast(customer.name + ' back on their usual day'); return; }
    const d = new Date(toISO + 'T12:00:00');
    const when = d.toLocaleDateString(undefined, {weekday:'long', month:'short', day:'numeric'});
    showToast(customer.name + ' moved to ' + when + (newTech() ? ' with ' + techNameFor(newTech()) : ''));
  });

  overlay.querySelector('#trAlways').addEventListener('click', async ()=>{
    const toISO = pickedDate();
    const tech = newTech();
    if(!toISO && !tech){ showToast('Pick a date or another technician first'); return; }
    // A date changes their regular day; a technician, who has them from now on
    const newDay = toISO ? DAYS_OF_WEEK[new Date(toISO + 'T12:00:00').getDay()] : null;
    const parts = [];
    if(newDay) parts.push('to ' + newDay + ' every week');
    if(tech) parts.push('to ' + techNameFor(tech) + '\u2019s route');
    const ok = await confirmDialog('Move ' + customer.name + ' ' + parts.join(' and ') + ' from now on?',
      tech && !newDay ? 'Change technician' : (tech ? 'Change day and technician' : 'Change day'));
    if(!ok) return;
    const live = liveCustomer();
    if(live){
      if(newDay) live.day = newDay;
      if(tech) live.technicianId = tech;
      clearMovesFor(live.id);
      saveCustomers();
    }
    close();
    redraw();
    showToast(customer.name + (newDay ? ' now serviced on ' + newDay + 's' : '')
      + (newDay && tech ? ',' : '') + (tech ? ' now on ' + techNameFor(tech) + '\u2019s route' : ''));
  });
}

function openTechEditor(t){
  editingTechId = t.id;
  document.getElementById('techListCard').style.display = 'none';
  document.getElementById('techRouteCard').style.display = 'none';
  document.getElementById('techFormCard').style.display = 'block';
  document.getElementById('techFormHeading').textContent = 'Edit ' + t.name;
  document.getElementById('tcName').value = t.name || '';
  document.getElementById('tcEmail').value = t.email || '';
  document.getElementById('tcPhone').value = t.phone || '';
  renderTechCustomerCount();
  window.scrollTo({top: 0, behavior: 'smooth'});
}

// ---- Edit: add or remove this technician's customers ----
function renderTechCustomerCount(){
  const el = document.getElementById('tcCustomerCount');
  if(!el || !editingTechId) return;
  const n = techCustomerCount(editingTechId);
  el.textContent = n ? n + (n === 1 ? ' customer' : ' customers') + ' on their route' : 'No customers yet';
}

// Every customer, ticked if they're this technician's. A tick gives them to this
// technician (from whoever had them); unticking leaves them unassigned. Each
// tick saves straight away. Closes only from Done.
function openTechCustomerPicker(){
  const techId = editingTechId;
  const tech = adminTechnicians.find(x => x && x.id === techId);
  if(!tech) return;
  const techName = id => { const t = adminTechnicians.find(x => x && String(x.id) === String(id)); return (t && t.name) || 'another technician'; };
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:460px;width:100%;">
      <h3 style="font-size:15px;margin:0 0 4px;">Customers for ${esc(tech.name || 'this technician')}</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 10px;">Tick a customer to put them on this route; untick to take them off. Each change is saved as you go.</p>
      <input id="tcPickSearch" placeholder="Search by name or address" autocomplete="off" style="margin-bottom:8px;">
      <div id="tcPickList" style="max-height:55vh;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:0 8px;"></div>
      <button class="btn btn-primary" id="tcPickDone" type="button" style="width:100%;margin-top:12px;">Done</button>
    </div>`;
  document.body.appendChild(overlay);
  const list = overlay.querySelector('#tcPickList');
  const search = overlay.querySelector('#tcPickSearch');
  const draw = ()=>{
    const q = search.value.trim().toLowerCase();
    const all = customers.filter(c => c && c.active !== false && !c.oneTime)
      .filter(c => !q || (c.name || '').toLowerCase().includes(q) || (c.address || '').toLowerCase().includes(q))
      .sort((a, b) => ((a.technicianId === techId ? 0 : 1) - (b.technicianId === techId ? 0 : 1))
        || String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}));
    list.innerHTML = '';
    if(!all.length){ list.innerHTML = '<p style="font-size:12.5px;color:var(--muted);padding:12px 0;margin:0;">No customers match.</p>'; return; }
    all.forEach(c=>{
      const row = document.createElement('label');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 2px;border-bottom:1px solid var(--line);cursor:pointer;';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = c.technicianId === techId;
      const other = c.technicianId && c.technicianId !== techId ? ' \u00b7 now ' + techName(c.technicianId) + '\u2019s' : '';
      const text = document.createElement('span');
      text.style.cssText = 'min-width:0;flex:1;';
      text.innerHTML = '<span style="font-size:14px;font-weight:600;">' + esc(c.name || '') + '</span>'
        + '<span style="display:block;font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">'
        + esc((c.day || 'No day') + other + (c.address ? ' \u00b7 ' + c.address : '')) + '</span>';
      box.addEventListener('change', async ()=>{
        const live = customers.find(x => x && x.id === c.id);
        if(!live) return;
        live.technicianId = box.checked ? techId : '';
        await saveCustomers();
        renderTechCustomerCount();
        showToast(box.checked ? (live.name + ' added to ' + (tech.name || 'their') + '\u2019s route') : (live.name + ' taken off the route'));
      });
      row.appendChild(box);
      row.appendChild(text);
      list.appendChild(row);
    });
  };
  search.addEventListener('input', draw);
  overlay.querySelector('#tcPickDone').addEventListener('click', ()=>{
    if(overlay.parentNode) document.body.removeChild(overlay);
    renderTechCustomerCount();
  });
  draw();
}

function applyTechniciansTabVisibility(){
  const show = isAdminUser() && appSettings.showTechniciansTab !== false;
  ['navTechniciansTop','navTechniciansBottom'].forEach(id=>{
    const el = document.getElementById(id);
    if(el) el.style.display = show ? '' : 'none';
  });
}

function renderDayTabs(){
  const container = document.getElementById('dayTabs');
  container.innerHTML = '';
  HOME_TABS.forEach(day=>{
    const btn = document.createElement('button');
    btn.className = 'btn btn-ghost day-tab' + (day === selectedHomeDay ? ' active' : '');
    btn.textContent = day.slice(0,3);
    btn.addEventListener('click', ()=>{
      selectedHomeDay = day;
      renderHomeList();
    });
    container.appendChild(btn);
  });
}

function poolSpaBadgeText(c){
  const hasPool = c.hasPool !== false;
  const hasSpa = !!c.hasSpa;
  const parts = [];
  if(hasPool) parts.push('Pool');
  if(hasSpa) parts.push('Spa');
  return parts.length ? parts.join(' + ') : 'No pool/spa set';
}

function dateForWeekday(dayName){
  const dayIndex = DAYS_OF_WEEK.indexOf(dayName);
  if(dayIndex === -1) return null;
  const today = new Date();
  const diff = dayIndex - today.getDay() + (weekOffset * 7);
  const result = new Date(today);
  result.setDate(today.getDate() + diff);
  return result;
}

function weekRangeStr(){
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - today.getDay() + (weekOffset * 7));
  const end = new Date(start);
  end.setDate(start.getDate() + 6);

  const startMonth = start.toLocaleDateString(undefined, {month:'short'});
  const endMonth = end.toLocaleDateString(undefined, {month:'short'});
  if(startMonth === endMonth){
    return `${startMonth} ${start.getDate()}–${end.getDate()}`;
  }
  return `${startMonth} ${start.getDate()} – ${endMonth} ${end.getDate()}`;
}

function renderWeekLabel(){
  const label = document.getElementById('weekLabel');
  const heading = document.getElementById('homeDayHeading');
  const d = dateForWeekday(selectedHomeDay);

  // Heading is just the weekday; the date sits quietly beneath it
  if(heading) heading.textContent = d
    ? d.toLocaleDateString(undefined, {weekday:'long'})
    : selectedHomeDay;

  if(!label) return;
  if(!d){ label.textContent = ''; return; }

  const today = new Date();
  const sameDay = (a,b)=> a.toDateString() === b.toDateString();
  const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1);

  let prefix = '';
  if(sameDay(d, today)) prefix = 'Today · ';
  else if(sameDay(d, tomorrow)) prefix = 'Tomorrow · ';
  else if(sameDay(d, yesterday)) prefix = 'Yesterday · ';

  label.textContent = prefix + d.toLocaleDateString(undefined,
    {month:'short', day:'numeric'});
}

// Arrows move a single day, rolling over into the next or previous week
function stepDay(delta){
  let i = DAYS_OF_WEEK.indexOf(selectedHomeDay);
  if(i === -1) i = new Date().getDay();
  let next = i + delta;
  if(next > 6){ next = 0; weekOffset += 1; }
  else if(next < 0){ next = 6; weekOffset -= 1; }
  selectedHomeDay = DAYS_OF_WEEK[next];
  renderHomeList();
  // A new day starts at the top of its list, not wherever the last one was
  window.scrollTo({top: 0, behavior: 'smooth'});
}

function todayDateStr(){
  // Must be the LOCAL date. toISOString() is UTC, so anything finished after
  // 5pm in Arizona was being stamped with tomorrow's date — the visit then
  // looked incomplete today and reappeared on tomorrow's route.
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0,10);
}

function saveFieldRouteOrder(){
  lsSet('fieldRouteOrder', fieldRouteOrder);
}

// The website saves route order under 'routeOrders', keyed by day then route.
// Flatten that into a plain id list so the field apps inherit the same order.
// Which keys of a day's saved order are technicians' routes (or Unassigned),
// as opposed to the named routes used before routes became technicians
function technicianRouteKeys(){
  const keys = new Set(['unassigned']);
  customers.forEach(c => { if(c && c.technicianId) keys.add(String(c.technicianId)); });
  return keys;
}

function websiteOrderForDay(day){
  const ro = lsGet('routeOrders') || {};
  const forDay = ro[day];
  if(!forDay) return [];
  let all;
  if(Array.isArray(forDay)){
    all = forDay;                                      // older flat shape
  } else {
    // Once a day has technicians' routes, only those count: an older
    // named-route order left beside them listed every customer twice
    const techKeys = technicianRouteKeys();
    const keys = Object.keys(forDay);
    const use = keys.some(k => techKeys.has(k)) ? keys.filter(k => techKeys.has(k)) : keys;
    all = use.reduce((acc, k) => Array.isArray(forDay[k]) ? acc.concat(forDay[k]) : acc, []);
  }
  // Never the same customer twice, whatever is saved
  const seen = new Set();
  return all.filter(id => { if(seen.has(id)) return false; seen.add(id); return true; });
}

// The route list uses the same smooth reordering as everything else, so the
// feel is identical wherever a list can be rearranged.
// True when the row dragged is a job (work order, task, filter clean, drain) that isn't part of a repeating series
function routeMovedJobIsOneOff(row){
  const key = row && row.dataset ? String(row.dataset.reorderKey || '') : '';
  if(key.indexOf('job:') !== 0) return false;
  const job = (window.__mselJobs || {})[key.slice(4)];
  if(job && job.kind === 'task'){
    const t = (lsGet('tasks') || []).find(x => x && String(x.id) === String(job.id));
    if(t && (t.seriesId || t.everyWeeks > 0 || t.everyDays > 0)) return false;
  }
  return true;
}

function attachTouchDrag(handle, row, container){
  attachTouchReorder(handle, row, container, '.cust-row, .route-job', (ids, moved)=>{
    if(!ids.length) return;
    // Shown for today straight away; the bar then asks: Just today keeps it on
    // this phone for today, Every week makes it the company's route order (the
    // website's route scheduling), and the undo puts it back
    fieldRouteOrder[orderKey(selectedHomeDay, isoForDay(selectedHomeDay))] = ids;
    saveFieldRouteOrder();
    // Moving a job that doesn't repeat is only ever for that day: no question (Dec 15)
    if(routeMovedJobIsOneOff(moved)) hideOrderBanner(); else showOrderBanner(ids);
    // A customer's task and work order rows follow them to their new place
    if(document.querySelector('#homeCustomerList .route-job')) renderHomeList();
  });
}
