// web-04-functions-customer-sync.js
// Part 4 of 9 of the website's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function syncStateKey(companyId){ return SYNC_PREFIX + 'state:' + companyId; }

function loadSyncState(companyId){
  let s = null;
  try{ s = JSON.parse(localStorage.getItem(syncStateKey(companyId)) || 'null'); }catch(e){ weirProblem('loadSyncState', e); }
  if(!s || typeof s !== 'object') s = {};
  // State from the first, whole-record version of sync is not reused: the
  // device starts again with a full pull. But any customer it still had
  // waiting to send must not be overwritten by that pull, so those carry over.
  let carried = {};
  if(s.v !== 2){
    if(s.edits && typeof s.edits === 'object'){
      Object.keys(s.edits).forEach(id=>{ if(typeof s.edits[id] === 'string') carried[id] = s.edits[id]; });
    }
    s = {backupAt: s.backupAt || null};
  }
  return {
    v: 2,
    carried: Object.assign({}, s.carried || {}, carried),   // id -> edit time from the old version
    pulledOnce: s.pulledOnce === true,   // safeguard 1
    cursor: s.cursor || null,            // newest server updated_at seen
    known: s.known || {},                // id -> {u: server updated_at, d: deleted, f: {field: hash}}
    seen: s.seen || {},                  // id -> {field: hash} last noticed here, or SYNC_GONE
    edits: s.edits || {},                // id -> {field: ISO edit time, _deleted: ISO time}
    // Technician profiles, company details, setup and settings keep their own
    // record of the same three things
    records: (s.records && typeof s.records === 'object') ? s.records : {cursor: null, known: {}, seen: {}, edits: {}},
    // Readings and skips recorded in the field
    visits: (s.visits && typeof s.visits === 'object') ? s.visits : {cursor: null},
    // Photos taken in the field: where each one lives, so it can be shown
    photoIndex: (s.photoIndex && typeof s.photoIndex === 'object') ? s.photoIndex : {cursor: null, known: {}},
    lastSyncedAt: s.lastSyncedAt || null,
    backupAt: s.backupAt || null,
    // Set by Restore from backup until everything restored has gone up
    restoredAt: s.restoredAt || null
  };
}

function saveSyncState(companyId, state){
  try{
    localStorage.setItem(syncStateKey(companyId), JSON.stringify(state));
    return true;
  }catch(e){
    console.error('Could not save sync state', e);
    return false;
  }
}

function syncImplode(flat){
  const out = {};
  const lists = {};
  Object.keys(flat).forEach(key=>{
    const at = key.indexOf(SYNC_SEP);
    if(at === -1){ out[key] = flat[key]; return; }
    const field = key.slice(0, at), sub = key.slice(at + 1);
    const l = lists[field] || (lists[field] = {order: null, items: new Map()});
    if(sub === SYNC_ORDER) l.order = flat[key];
    else l.items.set(sub, flat[key]);
  });
  Object.keys(lists).forEach(field=>{
    const l = lists[field];
    const arr = [];
    (Array.isArray(l.order) ? l.order : []).forEach(id=>{
      id = String(id);
      if(l.items.has(id)){ arr.push(l.items.get(id)); l.items.delete(id); }
    });
    l.items.forEach(it => arr.push(it));
    out[field] = arr;
  });
  return out;
}

// A customer as {field or item: hash}
function syncFieldHashes(c){
  const flat = syncExplode(c);
  const f = {};
  Object.keys(flat).forEach(k=>{ f[k] = syncHash(flat[k]); });
  return f;
}

// Notice what changed on this device since the server last agreed, field by
// field, and when. saveCustomers runs this straight away, so edits made here
// are dated when they are made; changes made by a field app on this same
// device are dated when the office site next looks.
function syncScanLocal(state, list, now){
  const stamp = now || new Date().toISOString();
  // Just restored from a backup: everything restored is a change made at the
  // moment of the restore, so it wins everywhere (see restoreWins)
  const restoredAt = state.restoredAt || null;
  const present = new Set();
  (list || []).forEach(c=>{
    if(!c || c.id === undefined || c.id === null) return;
    const id = String(c.id);
    present.add(id);
    const f = syncFieldHashes(c);
    const k = state.known[id];
    const prev = state.seen[id];
    const e = Object.assign({}, state.edits[id] || {});
    const keys = new Set(Object.keys(f).concat(k ? Object.keys(k.f || {}) : []));
    keys.forEach(key=>{
      if(restoredAt && f[key] !== undefined){ if(!e[key] || e[key] < restoredAt) e[key] = restoredAt; return; }
      if(k && k.f && k.f[key] === f[key]){ delete e[key]; return; }
      const noticed = prev && prev !== SYNC_GONE && prev[key] === f[key];
      if(!noticed || !e[key]) e[key] = stamp;
    });
    // Present here but deleted on the server: keeping it is an undelete
    if(k && k.d){ if(prev === SYNC_GONE || !e._deleted) e._deleted = stamp; }
    else delete e._deleted;
    state.seen[id] = f;
    if(Object.keys(e).length) state.edits[id] = e; else delete state.edits[id];
  });
  Object.keys(state.known).forEach(id=>{
    if(present.has(id)) return;
    const k = state.known[id];
    if(k.d){ delete state.edits[id]; state.seen[id] = SYNC_GONE; return; }
    const was = state.edits[id] && state.edits[id]._deleted;
    state.edits[id] = {_deleted: (state.seen[id] === SYNC_GONE && was) ? was : stamp};
    state.seen[id] = SYNC_GONE;
  });
  Object.keys(state.edits).forEach(id=>{
    if(!present.has(id) && !state.known[id]) delete state.edits[id];
  });
}

// Every server call goes through here: one token refresh on an expired session
async function syncCall(path, opts){
  let res = await sbFetch(path, opts);
  if(res.status === 401 && typeof sbRefresh === 'function' && await sbRefresh()){
    res = await sbFetch(path, opts);
  }
  return res;
}

function syncBackupDb(){
  return new Promise((resolve, reject)=>{
    let req;
    try{ req = indexedDB.open(SYNC_BACKUP_DB, 1); }catch(e){ reject(e); return; }
    req.onupgradeneeded = ()=>{
      const db = req.result;
      if(!db.objectStoreNames.contains('backups')) db.createObjectStore('backups', {keyPath: 'key'});
    };
    req.onsuccess = ()=> resolve(req.result);
    req.onerror = ()=> reject(req.error);
  });
}

async function saveFirstSyncBackup(companyId){
  const db = await syncBackupDb();
  const key = 'before-first-sync:' + companyId;
  const existing = await new Promise((resolve, reject)=>{
    const r = db.transaction('backups', 'readonly').objectStore('backups').get(key);
    r.onsuccess = ()=> resolve(r.result || null);
    r.onerror = ()=> reject(r.error);
  });
  if(existing) return existing.payload.createdAt;
  const payload = collectBackup();
  await new Promise((resolve, reject)=>{
    const tx = db.transaction('backups', 'readwrite');
    tx.objectStore('backups').put({key, payload});
    tx.oncomplete = ()=> resolve();
    tx.onerror = ()=> reject(tx.error);
    tx.onabort = ()=> reject(tx.error);
  });
  return payload.createdAt;
}

async function loadFirstSyncBackup(companyId){
  const db = await syncBackupDb();
  return new Promise((resolve, reject)=>{
    const r = db.transaction('backups', 'readonly').objectStore('backups').get('before-first-sync:' + companyId);
    r.onsuccess = ()=> resolve(r.result ? r.result.payload : null);
    r.onerror = ()=> reject(r.error);
  });
}

// Build the local copy of one customer from the server's version, keeping any
// field still edited here and not yet sent.
function syncMergeLocal(serverData, localRec, pending){
  const flat = syncExplode(serverData);
  const mine = syncExplode(localRec || {});
  Object.keys(pending || {}).forEach(key=>{
    if(key === '_deleted') return;
    if(key in mine) flat[key] = mine[key];
    else delete flat[key];
  });
  // A list must not exist both whole and as items: whichever form was edited
  // here wins, otherwise the item form
  Object.keys(flat).forEach(key=>{
    const at = key.indexOf(SYNC_SEP);
    if(at === -1) return;
    const field = key.slice(0, at);
    if(!(field in flat)) return;
    if(pending && pending[field]) delete flat[key];
    else delete flat[field];
  });
  return syncImplode(flat);
}

// Apply pulled rows to the local list
function syncApplyRows(state, list, rows, keepIds, firstPull){
  const byId = new Map(list.map((c, i)=> [String(c.id), i]));
  const removed = new Set();
  rows.forEach(row=>{
    const id = String(row.id);
    // A device that has never synced does not know whether its copy is current,
    // so for any customer the server already has, the server wins. The device's
    // own copy is still in the pre-sync backup.
    if(firstPull){
      if(state.carried[id] && byId.has(id)){
        // Waiting to send under the old version: every field counts as edited then
        const t = state.carried[id];
        const e = {};
        Object.keys(syncExplode(list[byId.get(id)])).forEach(key=>{ e[key] = t; });
        state.edits[id] = e;
      } else if(state.carried[id] && !row.deleted){
        // Deleted here under the old version and not yet sent: do not bring it
        // back. Recorded as known, so it goes up as a delete below.
        state.known[id] = {u: row.updated_at, d: false, f: syncFieldHashes(row.data)};
        return;
      } else {
        delete state.edits[id];
      }
    }
    const pending = state.edits[id];
    const hashes = syncFieldHashes(row.data);
    const local = byId.has(id) ? list[byId.get(id)] : null;

    if(pending){
      // Take the server's other fields now; the push settles the rest. The
      // server's updated_at is deliberately not recorded yet, so the push still
      // compares against the version this device last agreed with.
      const k = state.known[id] || {u: null, d: false, f: {}};
      Object.keys(hashes).forEach(key=>{ if(!pending[key]) k.f[key] = hashes[key]; });
      Object.keys(k.f).forEach(key=>{ if(!pending[key] && !(key in hashes)) delete k.f[key]; });
      state.known[id] = k;
      if(local){
        const merged = syncMergeLocal(row.data, local, pending);
        list[byId.get(id)] = merged;
        state.seen[id] = syncFieldHashes(merged);
      }
      return;
    }

    if(row.deleted){
      state.known[id] = {u: row.updated_at, d: true, f: hashes};
      if(keepIds && keepIds.has(id)) return;   // the scan turns it into an undelete
      if(local) removed.add(id);
      state.seen[id] = SYNC_GONE;
      return;
    }
    if(local) list[byId.get(id)] = row.data;
    else { list.push(row.data); byId.set(id, list.length - 1); }
    state.known[id] = {u: row.updated_at, d: false, f: hashes};
    state.seen[id] = hashes;
  });
  return removed.size ? list.filter(c => !removed.has(String(c.id))) : list;
}

function syncStatus(text){
  const el = document.getElementById('syncStatus');
  if(el) el.textContent = text;
}

function syncSomethingIsOpen(){
  const el = document.activeElement;
  if(el && ['SELECT', 'INPUT', 'TEXTAREA'].indexOf(el.tagName) !== -1) return true;
  if(document.querySelector('.confirm-overlay')) return true;
  return false;
}

function refreshOpenEquipment(){
  try{
    if(!editingId) return;
    const c = customers.find(x => x && x.id === editingId);
    if(!c) return;
    const card = document.getElementById('equipmentPhotosCard');
    const el = document.activeElement;
    if(document.querySelector('.confirm-overlay') || (card && el && card.contains(el) && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))){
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

function syncShowList(list){
  customers = list;
  refreshOpenEquipment();
  if(syncSomethingIsOpen()){
    syncRedrawWanted = true;
    return;
  }
  try{ if(typeof renderList === 'function') renderList(); }catch(e){ weirProblem('syncShowList', e); }
}

async function waitForSyncToFinish(maxMs){
  const until = Date.now() + (maxMs || 20000);
  while(syncRunning && Date.now() < until) await new Promise(r => setTimeout(r, 100));
}

async function syncCustomers(){
  if(!siteUser || !siteUser.companyId || !sbSession()) return {ok: false, reason: 'signed-out'};
  // A restore is putting a backup back: nothing syncs until the page reloads
  if(restoringBackup) return {ok: false, reason: 'restoring'};
  if(syncRunning){ syncAgain = true; return {ok: false, reason: 'busy'}; }
  syncRunning = true;
  const companyId = siteUser.companyId;
  const result = {ok: false, pulled: 0, pushed: 0, keptTheirs: 0, failed: 0};
  try{
    const state = loadSyncState(companyId);

    // Safeguard 6, before anything else happens on a new device
    if(!state.pulledOnce && !state.backupAt){
      try{
        state.backupAt = await saveFirstSyncBackup(companyId);
        saveSyncState(companyId, state);
      }catch(e){
        syncStatus('Sync is waiting: could not save the safety backup first.');
        result.reason = 'backup-failed';
        return result;
      }
    }

    syncScanLocal(state, lsGet('customers') || []);
    syncStatus('Syncing\u2026');

    // ---- Pull ----
    const rows = [];
    const since = state.cursor
      ? new Date(new Date(state.cursor).getTime() - SYNC_OVERLAP_MS).toISOString()
      : null;
    for(let offset = 0; ; offset += SYNC_PAGE){
      let path = '/rest/v1/customers?select=id,data,deleted,updated_at'
        + '&order=updated_at.asc,id.asc&limit=' + SYNC_PAGE + '&offset=' + offset;
      if(since) path += '&updated_at=gte.' + encodeURIComponent(since);
      const res = await syncCall(path);
      if(!res.ok || !Array.isArray(res.body)){
        syncStatus(res.offline ? 'Offline \u2014 changes are saved here and will sync later.'
                               : 'Sync could not reach the server. Changes are saved here.');
        saveSyncState(companyId, state);
        result.reason = res.offline ? 'offline' : 'pull-failed';
        return result;
      }
      rows.push(...res.body);
      if(res.body.length < SYNC_PAGE) break;
    }
    const firstPull = !state.pulledOnce;

    // Safeguard 3, incoming
    let list = lsGet('customers') || [];
    const localIds = new Set(list.map(c => String(c.id)));
    const incomingDeletes = rows.filter(r => r.deleted && localIds.has(String(r.id))
      && (firstPull || !state.edits[String(r.id)]));
    let keepIds = null;
    if(incomingDeletes.length > SYNC_MASS_DELETE){
      const names = incomingDeletes.slice(0, 5).map(r => escapeSyncText((r.data && r.data.name) || 'Unnamed')).join(', ');
      const remove = await confirmDialog(
        'The server says ' + incomingDeletes.length + ' customers were deleted on another device (' + names
        + (incomingDeletes.length > 5 ? ', \u2026' : '') + '). That is unusual. Remove them from this device too? '
        + 'Choosing Keep leaves them here and puts them back on the server.', 'Remove');
      if(!remove) keepIds = new Set(incomingDeletes.map(r => String(r.id)));
      // Anything saved while the question was open must not be overwritten
      list = lsGet('customers') || [];
      syncScanLocal(state, list);
    }

    // Just restored: a customer this device doesn't have, last changed before the
    // restore, came after the backup, so it's removed on the server rather than
    // added here. Anything changed since the restore is new work, and is kept.
    const pulledAll = rows.slice();
    if(state.restoredAt){
      const hereNow = new Set(list.map(c => String(c.id)));
      for(let i = rows.length - 1; i >= 0; i--){
        const r = rows[i];
        const id = String(r.id);
        if(r.deleted || hereNow.has(id) || state.edits[id]) continue;
        if(r.updated_at && r.updated_at < state.restoredAt){
          state.known[id] = {u: r.updated_at, d: false, f: syncFieldHashes(r.data || {})};
          state.seen[id] = SYNC_GONE;
          state.edits[id] = {_deleted: state.restoredAt};
          rows.splice(i, 1);
        }
      }
    }
    const before = syncStableString(list);
    list = syncApplyRows(state, list, rows, keepIds, firstPull);
    pulledAll.forEach(r=>{ if(!state.cursor || r.updated_at > state.cursor) state.cursor = r.updated_at; });
    result.pulled = rows.length;
    if(syncStableString(list) !== before){
      if(!lsSet('customers', list)){
        syncStatus('Sync paused: this device is out of storage.');
        result.reason = 'storage';
        return result;
      }
      syncShowList(list);
    }
    // Carried edits for customers deleted here under the old version go up as deletes
    if(firstPull){
      Object.keys(state.carried).forEach(id=>{
        if(!list.some(c => String(c.id) === id) && state.known[id] && !state.known[id].d){
          state.edits[id] = {_deleted: state.carried[id]};
          state.seen[id] = SYNC_GONE;
        }
      });
    }
    state.carried = {};
    state.pulledOnce = true;          // safeguard 1: pushing is now allowed
    if(!saveSyncState(companyId, state)){ result.reason = 'state'; return result; }

    // ---- Push ----
    syncScanLocal(state, list);
    let present = new Set(list.map(c => String(c.id)));

    // Safeguard 3, outgoing
    const outgoingDeletes = Object.keys(state.edits).filter(id => !present.has(id) && state.edits[id]._deleted);
    if(outgoingDeletes.length > SYNC_MASS_DELETE){
      const remove = await confirmDialog(
        outgoingDeletes.length + ' customers are missing from this device since the last sync. '
        + 'That is unusual. Delete them for every device? Choosing Keep brings them back from the server.',
        'Delete');
      if(!remove){
        const back = await syncRestoreFromServer(state, outgoingDeletes);
        if(back === null){
          syncStatus('Sync could not reach the server. Changes are saved here.');
          saveSyncState(companyId, state);
          result.reason = 'restore-failed';
          return result;
        }
        list = (lsGet('customers') || []).concat(back);
        if(!lsSet('customers', list)){ result.reason = 'storage'; return result; }
        syncShowList(list);
        saveSyncState(companyId, state);
        present = new Set(list.map(c => String(c.id)));
      }
    }

    for(const id of Object.keys(state.edits)){
      const pending = Object.assign({}, state.edits[id]);
      const localRec = (lsGet('customers') || []).find(c => String(c.id) === id) || null;
      const changes = {};
      const sentHash = {};
      if(!localRec){
        if(!pending._deleted) continue;
        changes._deleted = {t: pending._deleted, v: true};
      } else {
        const mine = syncExplode(localRec);
        const listed = new Set();
        Object.keys(pending).forEach(key=>{
          if(key === '_deleted'){ changes._deleted = {t: pending._deleted, v: false}; return; }
          sentHash[key] = key in mine ? syncHash(mine[key]) : undefined;
          const at = key.indexOf(SYNC_SEP);
          if(at === -1){
            if(listed.has(key)) return;   // the item-by-item change for this list wins
            changes[key] = key in mine ? {t: pending[key], v: mine[key]} : {t: pending[key], gone: true};
            return;
          }
          const field = key.slice(0, at), sub = key.slice(at + 1);
          if(!listed.has(field)){ listed.add(field); changes[field] = {items: {}}; }
          if(sub === SYNC_ORDER){
            if(key in mine) changes[field].order = {t: pending[key], v: mine[key]};
          } else {
            changes[field].items[sub] = key in mine ? {t: pending[key], v: mine[key]} : {t: pending[key], gone: true};
          }
        });
      }
      if(!Object.keys(changes).length){ delete state.edits[id]; continue; }

      const k = state.known[id];
      const res = await syncCall('/rest/v1/rpc/push_customer_fields', {
        method: 'POST',
        body: JSON.stringify({p_id: id, p_changes: changes, p_base: k && k.u ? k.u : null})
      });
      if(!res.ok || !res.body || !res.body.result){
        // Safeguard 5: stop here; everything not yet sent waits for next time
        result.failed++;
        break;
      }
      if(res.body.result === 'missing'){
        // Deleted here, never reached the server: nothing to do
        delete state.edits[id];
        saveSyncState(companyId, state);
        continue;
      }

      // Clear only what went up unchanged; anything edited while this was in
      // flight stays waiting.
      let cur = lsGet('customers') || [];
      const idx = cur.findIndex(c => String(c.id) === id);
      const now = idx === -1 ? null : cur[idx];
      const still = Object.assign({}, state.edits[id] || {});
      Object.keys(pending).forEach(key=>{
        if(still[key] !== pending[key]) return;               // re-edited since
        if(key === '_deleted'){
          if(!!now === !!localRec) delete still._deleted;
          return;
        }
        const nowFlat = now ? syncExplode(now) : null;
        const h = nowFlat && key in nowFlat ? syncHash(nowFlat[key]) : undefined;
        if(now && h === sentHash[key]) delete still[key];
      });

      state.known[id] = {u: res.body.updated_at, d: !!res.body.deleted, f: syncFieldHashes(res.body.data)};
      const keepHere = still._deleted ? !!now : !res.body.deleted;
      let next = null;
      if(keepHere) next = syncMergeLocal(res.body.data, now, still);
      if(next){
        if(idx === -1) cur.push(next); else cur[idx] = next;
        state.seen[id] = syncFieldHashes(next);
      } else if(idx !== -1){
        cur = cur.filter(c => String(c.id) !== id);
        state.seen[id] = SYNC_GONE;
      } else {
        state.seen[id] = SYNC_GONE;
      }
      if(Object.keys(still).length) state.edits[id] = still; else delete state.edits[id];
      if(syncStableString(cur) !== syncStableString(lsGet('customers') || [])){
        if(lsSet('customers', cur)) syncShowList(cur);
      }
      result.pushed++;
      if(Array.isArray(res.body.kept_theirs) && res.body.kept_theirs.length) result.keptTheirs++;
      saveSyncState(companyId, state);   // per record, so progress survives a drop
    }

    // Everything else the phones need: technician profiles, company details,
    // setup and the company-wide settings
    // Any report deleted here goes to the server first
    await sendVisitDeletes();
    const visits = await syncPullVisits(state, companyId);
    result.visits = visits.applied || 0;
    if(!visits.ok && !visits.offline) result.failed++;

    const fieldPhotos = await syncPullPhotos(state, companyId);
    result.photos = fieldPhotos.count || 0;
    if(!fieldPhotos.ok && !fieldPhotos.offline) result.failed++;
    // Equipment photos are brought in behind the scenes so they are already
    // here when a window is opened (Nov 6)
    try{ setTimeout(()=>{ prefetchEquipmentPhotos(companyId, state); }, 0); }catch(e){ weirProblem('syncCustomers', e); }

    try{
      const purged = await syncPurgeOldPhotos(companyId);
      if(purged && purged.removed) result.photosRemoved = purged.removed;
    }catch(e){ weirProblem('syncCustomers', e); }

    const records = await syncRecords(state, companyId);
    // With the company's own settings now here, the After photo defaults
    // can be given — once, ever (Oct 3)
    if(!records.pullFailed){ try{ seedAfterPhotoDefaults(state); }catch(e){ weirProblem('syncCustomers', e); } }
    result.recordsPulled = records.pulled;
    result.recordsPushed = records.pushed;
    if(records.failed) result.failed += records.failed;
    // Kept so the reason can be shown rather than guessed at: a technician
    // change that will not go up is invisible otherwise.
    lastRecordTrouble = records.failed
      ? {at: new Date().toISOString(), failed: records.failed,
         pullFailed: !!records.pullFailed, why: records.why || ''}
      : null;

    const waiting = Object.keys(state.edits).length;
    state.lastSyncedAt = new Date().toISOString();
    // A restore is done once everything it put back has gone up
    if(state.restoredAt && !records.failed && !waiting && !Object.keys(syncRecordState(state).edits).length){
      delete state.restoredAt;
    }
    saveSyncState(companyId, state);
    if(lastRecordTrouble){
      syncStatus('Last synced ' + new Date(state.lastSyncedAt).toLocaleTimeString()
        + ' \u2014 ' + (lastRecordTrouble.pullFailed
            ? 'could not read the office copy'
            : lastRecordTrouble.failed + (lastRecordTrouble.failed === 1 ? ' change' : ' changes')
              + ' could not be sent')
        + (lastRecordTrouble.why ? ': ' + lastRecordTrouble.why : '') + '.');
      return result;
    }
    syncStatus(waiting
      ? 'Last synced ' + new Date(state.lastSyncedAt).toLocaleTimeString() + ' \u2014 ' + waiting
        + (waiting === 1 ? ' customer' : ' customers') + ' still waiting to send.'
      : 'Synced ' + new Date(state.lastSyncedAt).toLocaleTimeString() + '.');
    result.ok = result.failed === 0;
    return result;
  }catch(e){
    console.error('Sync failed', e);
    syncStatus('Sync hit a problem. Changes are saved here.');
    result.reason = 'error';
    return result;
  }finally{
    syncRunning = false;
    if(syncAgain){ syncAgain = false; setTimeout(()=> syncCustomers(), 0); }
  }
}

// Bring back customers from the server copy, for the "keep them" answer
async function syncRestoreFromServer(state, ids){
  const back = [];
  for(let i = 0; i < ids.length; i += 50){
    const chunk = ids.slice(i, i + 50).map(id => '"' + String(id).replace(/"/g, '\\"') + '"').join(',');
    const res = await syncCall('/rest/v1/customers?select=id,data,deleted,updated_at&id=in.(' + encodeURIComponent(chunk) + ')');
    if(!res.ok || !Array.isArray(res.body)) return null;
    res.body.forEach(row=>{
      const id = String(row.id);
      const f = syncFieldHashes(row.data);
      state.known[id] = {u: row.updated_at, d: !!row.deleted, f};
      delete state.edits[id];
      if(row.deleted){ state.seen[id] = SYNC_GONE; }
      else { state.seen[id] = f; back.push(row.data); }
    });
  }
  return back;
}

function escapeSyncText(s){
  return String(s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

// Called by saveCustomers: date the edit now, send it shortly
function syncNoteLocalChange(){
  if(typeof siteUser === 'undefined' || !siteUser || !siteUser.companyId) return;
  try{
    const state = loadSyncState(siteUser.companyId);
    syncScanLocal(state, lsGet('customers') || []);
    // Technicians, setup and settings are noticed here too. Marking a change
    // the moment it is made is what stops the next pull overwriting it.
    if(typeof syncScanRecords === 'function') syncScanRecords(state);
    saveSyncState(siteUser.companyId, state);
  }catch(e){ weirProblem('syncNoteLocalChange', e); }
  clearTimeout(syncTimer);
  syncTimer = setTimeout(()=> syncCustomers(), 2000);
}

function siteOtherCompaniesHere(companyId){
  const ids = [];
  for(let i = 0; i < localStorage.length; i++){
    const k = localStorage.key(i);
    if(k && k.indexOf(SYNC_PREFIX + 'state:') === 0){
      const id = k.slice((SYNC_PREFIX + 'state:').length);
      if(id && id !== String(companyId)) ids.push(id);
    }
  }
  return ids;
}

function siteHasUnsent(companyId){
  const st = loadSyncState(companyId);
  const recs = (st.records && st.records.edits) || {};
  // Changes waiting from the older version of sync count too
  return Object.keys(st.edits || {}).length + Object.keys(recs).length + Object.keys(st.carried || {}).length > 0;
}

// Returns 'ok' to carry on, 'reload' when the page is being reloaded fresh,
// or 'blocked' when another company's changes are still waiting to go up
function siteMatchCompany(companyId){
  const mark = lsGet(SITE_DATA_COMPANY_KEY);
  if(mark === String(companyId)) return 'ok';
  const others = siteOtherCompaniesHere(companyId);
  // No mark yet and nobody else's data here: this browser's copy is this company's
  if(!mark && !others.length){ lsSet(SITE_DATA_COMPANY_KEY, String(companyId)); return 'ok'; }
  // Another company's copy is here. Anything of theirs not yet sent stops it.
  const theirs = mark ? [mark].concat(others.filter(o => o !== mark)) : others;
  if(theirs.some(siteHasUnsent)) return 'blocked';
  const drop = [];
  for(let i = 0; i < localStorage.length; i++){
    const k = localStorage.key(i);
    if(!k) continue;
    if(k.indexOf(SYNC_PREFIX) === 0){ drop.push(k); continue; }
    if(k.indexOf(STORAGE_PREFIX) === 0 && SITE_KEEP_KEYS.indexOf(k.slice(STORAGE_PREFIX.length)) === -1) drop.push(k);
  }
  drop.forEach(k => { try{ localStorage.removeItem(k); }catch(e){ weirProblem('siteMatchCompany', e); } });
  lsSet(SITE_DATA_COMPANY_KEY, String(companyId));
  // Start again from the top: every list on the page was loaded from the old copy
  try{ location.reload(); }catch(e){ weirProblem('siteMatchCompany', e); }
  return 'reload';
}

async function siteBlockedByOtherCompany(){
  await sbSignOut();
  lsSet('ownerSession', false);
  siteUser = null;
  showSiteLogin();
  const err = document.getElementById('siteLoginError');
  const msg = 'This computer still has changes for another company that haven\u2019t reached the office yet. '
    + 'Sign in as that company first so they can go up, then sign in here.';
  if(err){ err.textContent = msg; err.style.display = 'block'; }
  else showToast(msg);
}

function startCustomerSync(){
  syncCustomers();
  if(!startCustomerSync.started){
    startCustomerSync.started = true;
    setInterval(()=>{ if(!document.hidden) syncCustomers(); }, SYNC_INTERVAL_MS);
    window.addEventListener('online', ()=> syncCustomers());
    document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) syncCustomers(); });
    // A field app open in another tab on this device saved customers
    window.addEventListener('storage', (e)=>{
      if(e.key === STORAGE_PREFIX + 'customers') syncNoteLocalChange();
    });
  }
}

function techErrorMessage(res, fallback){
  if(res && res.offline) return 'You are offline. Sign-in changes need a connection \u2014 nothing was saved.';
  const b = res && res.body;
  const msg = b && (b.message || b.msg || b.error_description || b.error);
  return msg ? String(msg) : fallback;
}

async function techRpc(name, params){
  let res = await sbFetch('/rest/v1/rpc/' + name, {method: 'POST', body: JSON.stringify(params || {})});
  if(res.status === 401 && await sbRefresh()){
    res = await sbFetch('/rest/v1/rpc/' + name, {method: 'POST', body: JSON.stringify(params || {})});
  }
  return res;
}

async function loadTechAccounts(){
  let res = await sbFetch('/rest/v1/members?select=technician_id,username,is_admin'
    + '&technician_id=not.is.null&removed_at=is.null');
  if(res.status === 401 && await sbRefresh()){
    res = await sbFetch('/rest/v1/members?select=technician_id,username,is_admin'
      + '&technician_id=not.is.null&removed_at=is.null');
  }
  if(!res.ok || !Array.isArray(res.body)){
    techAccounts = null;
    const st = document.getElementById('techSignInStatus');
    if(st) st.textContent = res.offline ? 'Offline \u2014 sign-in details will show when you are back online.' : '';
    return false;
  }
  const map = {};
  res.body.forEach(m => { map[m.technician_id] = {username: m.username, is_admin: !!m.is_admin}; });
  techAccounts = map;
  const st = document.getElementById('techSignInStatus');
  if(st) st.textContent = '';
  try{ renderTechnicianList(); }catch(e){}
  return true;
}

// Create, change or leave alone the sign-in for one technician
async function saveTechnicianSignIn(o){
  const username = String(o.username || '').trim();
  const password = String(o.password || '');
  if(techAccounts === null) await loadTechAccounts();
  if(techAccounts === null){
    // Without knowing whether they have a sign-in, only a save that changes
    // nothing about it may go ahead: same username, same admin access, no password
    const prev = o.prev || {};
    const same = !password
      && username.toLowerCase() === String(prev.username || '').trim().toLowerCase()
      && !!o.isAdmin === !!prev.isAdmin;
    if(same) return {ok: true};
    return {ok: false, message: 'You are offline. Sign-in changes need a connection \u2014 nothing was saved.'};
  }
  const acct = techAccounts[o.techId];

  if(!acct){
    if(!password) return {ok: true};   // a profile without a sign-in, as before
    if(!username) return {ok: false, message: 'Enter a username to go with the password.'};
    if(!/^[A-Za-z0-9][A-Za-z0-9._-]{2,39}$/.test(username)){
      return {ok: false, message: 'Usernames are 3 to 40 letters, numbers, dots, dashes or underscores.'};
    }
    if(password.length < 8) return {ok: false, message: 'Passwords need at least 8 characters.'};
    const avail = await techRpc('username_available', {p_username: username});
    if(!avail.ok) return {ok: false, message: techErrorMessage(avail, 'Could not check that username.')};
    if(avail.body === false) return {ok: false, message: 'That username is already taken in your company.'};

    const rand = (window.crypto && crypto.randomUUID) ? crypto.randomUUID().replace(/-/g, '')
      : (Date.now().toString(36) + Math.random().toString(36).slice(2));
    const hidden = 'tech-' + rand.slice(0, 24) + '@' + TECH_ACCOUNT_DOMAIN;
    // Its own request, not sbFetch: this must not carry the owner's session in
    // or replace it with the new account's
    let signup;
    try{
      const r = await fetch(SUPABASE_URL + '/auth/v1/signup', {
        method: 'POST',
        headers: {'apikey': SUPABASE_KEY, 'Content-Type': 'application/json'},
        body: JSON.stringify({email: hidden, password: password})
      });
      let body = null; try{ body = await r.json(); }catch(e){ weirProblem('saveTechnicianSignIn', e); }
      signup = {ok: r.ok, status: r.status, body};
    }catch(e){
      signup = {ok: false, offline: true};
    }
    const newId = signup.ok && signup.body && ((signup.body.user && signup.body.user.id) || signup.body.id);
    if(!newId) return {ok: false, message: techErrorMessage(signup, 'Could not create their sign-in.')};

    const att = await techRpc('attach_technician', {p_user_id: newId, p_username: username,
      p_technician_id: o.techId, p_name: o.name, p_is_admin: !!o.isAdmin});
    if(!att.ok) return {ok: false, message: techErrorMessage(att, 'Could not finish creating their sign-in.')};
    techAccounts[o.techId] = {username: att.body.username, is_admin: !!att.body.is_admin};
    return {ok: true, created: true, username: att.body.username};
  }

  if(!username) return {ok: false, message: 'A technician with a sign-in needs a username.'};
  if(password && password.length < 8) return {ok: false, message: 'Passwords need at least 8 characters.'};
  const changed = username.toLowerCase() !== String(acct.username).toLowerCase()
    || !!o.isAdmin !== !!acct.is_admin;
  if(changed || o.name){
    const up = await techRpc('update_technician_account', {p_technician_id: o.techId,
      p_username: username, p_name: o.name, p_is_admin: !!o.isAdmin});
    if(!up.ok) return {ok: false, message: techErrorMessage(up, 'Could not update their sign-in.')};
    techAccounts[o.techId] = {username: up.body.username, is_admin: !!up.body.is_admin};
  }
  if(password){
    const pw = await techRpc('set_technician_password', {p_technician_id: o.techId, p_password: password});
    if(!pw.ok) return {ok: false, message: techErrorMessage(pw, 'Could not set the new password.')};
    return {ok: true, passwordSet: true, username: techAccounts[o.techId].username};
  }
  return {ok: true, username: techAccounts[o.techId].username};
}

async function removeTechnicianSignIn(techId){
  const res = await techRpc('remove_technician_account', {p_technician_id: techId});
  if(!res.ok) return {ok: false, message: res.offline
    ? 'You are offline. Removing a technician needs a connection so their sign-in can be stopped.'
    : techErrorMessage(res, 'Could not stop their sign-in.')};
  if(techAccounts) delete techAccounts[techId];
  return {ok: true};
}

function companySetupLink(code){
  return new URL('index.html?company=' + encodeURIComponent(code), location.href).href;
}

function renderCompanySignIn(){
  const code = siteUser && siteUser.companyCode;
  const codeEl = document.getElementById('techCompanyCode');
  const linkEl = document.getElementById('techSetupLink');
  if(codeEl) codeEl.textContent = code || '\u2014';
  if(linkEl) linkEl.textContent = code ? companySetupLink(code) : 'Available once you are online';
}

function syncRecordKey(kind, id){ return kind + '\u0002' + id; }

// Everything on this device that belongs on the server, as {kind\u0002id: data}
function syncLocalRecords(){
  const out = {};
  (lsGet('technicians') || []).forEach(t=>{
    if(!t || !t.id) return;
    const copy = Object.assign({}, t);
    delete copy.password;          // a password never leaves the website
    out[syncRecordKey('technician', String(t.id))] = copy;
  });
  const details = {};
  ACCOUNT_FIELDS.forEach(([, key])=>{ const v = lsGet(key); if(v !== null && v !== undefined) details[key] = v; });
  if(Object.keys(details).length) out[syncRecordKey('company', 'details')] = details;
  SYNC_SETUP_KEYS.forEach(key=>{
    const v = lsGet(key);
    if(v !== null && v !== undefined) out[syncRecordKey('setup', key)] = {value: v};
  });
  const settings = lsGet('settings') || {};
  const company = {};
  SYNC_COMPANY_SETTINGS.forEach(key=>{ if(settings[key] !== undefined) company[key] = settings[key]; });
  if(Object.keys(company).length) out[syncRecordKey('setting', 'company')] = company;
  SYNC_RECORD_LISTS.forEach(([key, kind])=>{
    (lsGet(key) || []).forEach(item=>{
      if(item && item.id) out[syncRecordKey(kind, String(item.id))] = Object.assign({}, item);
    });
  });
  return out;
}

// What arrived while the window was open is folded in, not dropped: any reading
// or dosage (or customer setup) the other device added that this one lacks is
// added, and the edits made in the window are kept
function foldInArrivedCopy(id){
  const arrived = syncCopiesArrived[id];
  delete syncCopiesArrived[id];
  if(!arrived || typeof arrived !== 'object') return;
  // A season on screen is its own lists; what arrived is year-round's
  if(id === 'chemConfig' && activeSeason()) return;
  if(id === 'chemConfig'){
    ['pool', 'spa', 'fountain'].forEach(t=>{
      if(!arrived[t]) return;
      chemConfig[t] = chemConfig[t] || {chemicals: [], dosages: []};
      ['chemicals', 'dosages'].forEach(list=>{
        const mine = chemConfig[t][list] = chemConfig[t][list] || [];
        (arrived[t][list] || []).forEach(item=>{
          if(item && !mine.some(x => x && x.key === item.key)) mine.push(item);
        });
      });
    });
    saveChemConfig();
  } else if(id === 'productsServices' && Array.isArray(arrived)){
    arrived.forEach(item=>{
      if(item && item.key && !productsServices.some(x => x && x.key === item.key)) productsServices.push(item);
    });
    saveProductsServices();
  } else if(id === 'customChemConfig'){
    Object.keys(arrived).forEach(cid=>{
      customConfig[cid] = customConfig[cid] || {};
      Object.keys(arrived[cid] || {}).forEach(body=>{
        if(!customConfig[cid][body]) customConfig[cid][body] = arrived[cid][body];
      });
    });
    saveCustomConfig();
  }
}

// Working in a field on the pages that edit these lists counts as busy too: a
// fresh copy swapped in under the typing lost what was typed, and the redraw
// that followed ate the click on the next field
function editingSyncedLists(){
  if(document.querySelector('.confirm-overlay')) return true;
  // A row being dragged: redrawing now would leave the drag holding an old row
  if(reorderInProgress) return true;
  const el = document.activeElement;
  if(!el || !/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return false;
  // A field on a page that isn't on screen can't be typed in
  if(el.offsetParent === null) return false;
  // Readings & dosages and Customer Customization share one page
  return !!el.closest('#view-chemconfig, #view-productsservices');
}

function takeWaitingSyncedCopies(){
  if(editingSyncedLists()) return;
  clearInterval(syncCopiesTimer); syncCopiesTimer = null;
  const ids = Array.from(syncCopiesWaiting);
  syncCopiesWaiting.clear();
  ids.forEach(id=>{ foldInArrivedCopy(id); refreshSyncedWorkingCopy(id); });
}

function refreshSyncedWorkingCopy(id){
  if((id === 'chemConfig' || id === 'chemSeasons' || id === 'customChemConfig' || id === 'productsServices') && editingSyncedLists()){
    syncCopiesWaiting.add(id);
    syncCopiesArrived[id] = JSON.parse(JSON.stringify(lsGet(id) || (id === 'productsServices' ? [] : {})));
    if(!syncCopiesTimer) syncCopiesTimer = setInterval(takeWaitingSyncedCopies, 500);
    return;
  }
  if(id === 'chemConfig') chemConfig = loadChemConfig();
  if(id === 'chemSeasons'){
    // Seasons added, changed or removed on another computer
    chemSeasons = loadChemSeasons();
    if(selectedSeasonId && !activeSeason()) selectedSeasonId = null;
    chemConfig = loadChemConfig();
    try{ renderSeasonStrip(); }catch(e){}
  }
  if(id === 'customChemConfig') customConfig = lsGet('customChemConfig') || {};
  if(id === 'routeOrders'){
    routeOrders = lsGet('routeOrders') || {};
    // An order set on a phone shows here straight away, unless a route is
    // being dragged at this moment
    const dragging = document.querySelector('.dragging, .is-dragging');
    if(!dragging && typeof renderRoutesList === 'function') renderRoutesList();
    return;
  }
  if(id === 'productsServices'){
    productsServices = lsGet('productsServices') || [];
    const box = document.getElementById('productsServicesList');
    const active = document.activeElement;
    // Redrawn when not being typed in; otherwise once the box is left
    if(box && active && box.contains(active)){
      active.addEventListener('blur', ()=> setTimeout(renderProductsServicesList, 0), {once: true});
    } else if(typeof renderProductsServicesList === 'function'){
      renderProductsServicesList();
    }
    return;
  }
  const lists = ['chemConfigChemicalsList', 'chemConfigDosagesList', 'customExistingList']
    .map(x => document.getElementById(x)).filter(Boolean);
  const active = document.activeElement;
  const typingHere = active && lists.some(el => el.contains(active));
  const redraw = ()=>{
    syncRedrawWaiting = false;
    if(typeof renderChemConfigLists === 'function') renderChemConfigLists();
    if(typeof renderExistingCustomSetups === 'function') renderExistingCustomSetups();
  };
  if(!typingHere){ redraw(); return; }
  if(syncRedrawWaiting) return;
  syncRedrawWaiting = true;
  active.addEventListener('blur', ()=> setTimeout(redraw, 0), {once: true});
}

function midPress(){ return pressDown || Date.now() - pressDownAt < 400; }

function syncOfficeListArrived(kind){
  if(kind === 'filter_group'){
    const before = JSON.stringify(filterGroups);
    filterGroups = lsGet('filterGroups') || [];
    // Only this computer's own save coming back: nothing to redraw
    if(JSON.stringify(filterGroups) === before) return;
  }
  if(kind === 'quote') workOrders = lsGet('workOrders') || [];
  if(kind === 'service_call') serviceCalls = lsGet('serviceCalls') || [];
  syncOfficeRedraw.add(kind);
  if(syncOfficeRedrawTimer) return;
  syncOfficeRedrawTimer = setInterval(()=>{
    // After the window in front closes, the press ends, and the pointer leaves the groups
    // (Dec 5): rebuilding the list under the pointer made the row's highlight blink
    if(document.querySelector('.confirm-overlay') || reorderInProgress || midPress()) return;
    if(document.querySelector('#filterGroupList:hover, #filterGroupList *:hover')) return;
    clearInterval(syncOfficeRedrawTimer); syncOfficeRedrawTimer = null;
    const kinds = Array.from(syncOfficeRedraw); syncOfficeRedraw.clear();
    try{
      if(kinds.indexOf('filter_group') !== -1){
        renderFilterGroups();
        wcalRefresh();
      }
      if(kinds.indexOf('drain_entry') !== -1){
        wcalRefresh();
        if(typeof renderPoolDrains === 'function') renderPoolDrains();
      }
      if(kinds.indexOf('quote') !== -1){
        if(typeof renderWorkOrderHistory === 'function') renderWorkOrderHistory();
        if(typeof qoCustomerId !== 'undefined' && qoCustomerId) renderCustomerWorkOrders(qoCustomerId, true);
      }
      if(kinds.indexOf('service_call') !== -1 && typeof renderServiceCallsList === 'function') renderServiceCallsList();
      if(kinds.indexOf('job') !== -1){
        try{ pdReconcileDone(); }catch(e){ weirProblem('syncOfficeListArrived', e); }
        try{
          const card = document.getElementById('customerProfileCard');
          const c = profileCustomerId && customers.find(x => x && String(x.id) === String(profileCustomerId));
          if(c && card && card.style.display !== 'none') renderProfileLastDone(c);
        }catch(e){ weirProblem('syncOfficeListArrived', e); }
        try{ if(typeof qoCustomerId !== 'undefined' && qoCustomerId) renderCustomerWorkOrders(qoCustomerId, true); }catch(e){ weirProblem('syncOfficeListArrived', e); }
        try{ wcalRefresh(); }catch(e){ weirProblem('syncOfficeListArrived', e); }
        try{ if(workCenterMode === 'filters') renderFilterGroups(); }catch(e){ weirProblem('syncOfficeListArrived', e); }
        try{ if(workCenterMode === 'drains' && typeof renderPoolDrains === 'function') renderPoolDrains(); }catch(e){ weirProblem('syncOfficeListArrived', e); }
        try{ if(workCenterMode === 'quotes' && wcView === 'current' && !wcCurOpen) renderCurrentList(document.getElementById('wcType').value); }catch(e){ weirProblem('syncOfficeListArrived', e); }   // not while one is open to change
      }
    }catch(e){ weirProblem('syncOfficeListArrived', e); }
  }, 300);
}

function syncApplyRecord(kind, id, data, deleted){
  if(kind === 'technician'){
    const list = lsGet('technicians') || [];
    const i = list.findIndex(t => t && String(t.id) === String(id));
    if(deleted){
      if(i === -1) return true;
      list.splice(i, 1);
    } else if(i === -1){
      list.push(Object.assign({}, data));
    } else {
      // The password stays on the device that set it; everything else follows the server
      const password = list[i].password;
      list[i] = Object.assign({}, data);
      if(password !== undefined) list[i].password = password;
    }
    if(!lsSet('technicians', list)) return false;
    // Updated in place rather than swapped for new copies: a technician's
    // profile left open holds on to its technician, and edits made there after a
    // sync went to a copy the list no longer had, so they didn't stick
    const byId = {};
    technicians.forEach(t => { if(t) byId[String(t.id)] = t; });
    technicians = list.map(fresh=>{
      const held = byId[String(fresh.id)];
      if(!held) return fresh;
      Object.keys(held).forEach(k => { if(!(k in fresh)) delete held[k]; });
      return Object.assign(held, fresh);
    });
    technicians = techniciansAlphabetical(technicians);
    try{ if(typeof renderTechnicianList === 'function') renderTechnicianList(); }catch(e){ weirProblem('syncApplyRecord', e); }
    try{ if(typeof populateTechnicianSelect === 'function') populateTechnicianSelect(); }catch(e){ weirProblem('syncApplyRecord', e); }
    return true;
  }
  if(kind === 'company'){
    if(deleted) return true;
    let ok = true;
    ACCOUNT_FIELDS.forEach(([, key])=>{ if(key in data && !lsSet(key, data[key])) ok = false; });
    try{ if(typeof renderAccount === 'function' && document.getElementById('view-account').classList.contains('active')) renderAccount(); }catch(e){ weirProblem('syncApplyRecord', e); }
    return ok;
  }
  if(kind === 'setup'){
    if(deleted || !('value' in data)) return true;
    // Alerts seen or deleted: what arrives is added to what's here, never
    // swapped for it, so two computers clearing at once both stick (Oct 3)
    if(id === 'alertsSeen' || id === 'alertsDismissed' || id === 'emailFailures' || id === 'alertsArrived' || id === 'alertsFavs'){
      const here = lsGet(id) || {}, there = (data.value && typeof data.value === 'object') ? data.value : {};
      const merged = Object.assign({}, there);
      let ownExtra = false;
      // When an alert arrived: the earliest any computer saw it
      // A star: the latest press wins, starred (+time) or unstarred (-time) (Nov 1)
      const better = id === 'alertsArrived' ? (a, b) => a < b : id === 'alertsFavs' ? (a, b) => Math.abs(a) > Math.abs(b) : (a, b) => a > b;
      Object.keys(here).forEach(k=>{
        if(!(k in merged) || better(here[k], merged[k])){ merged[k] = here[k]; if(!(k in there) || better(here[k], there[k])) ownExtra = true; }
      });
      if(!lsSet(id, merged)) return false;
      // Anything only this computer had goes back up, so the others get it too
      if(ownExtra){ try{ setTimeout(()=>{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }, 0); }catch(e){ weirProblem('syncApplyRecord', e); } }
      try{ setTimeout(()=>{
        const page = document.getElementById('view-alerts');
        if(page && page.classList.contains('active') && !document.querySelector('.confirm-overlay')) renderAlerts();
        else updateAlertsBadge();
      }, 0); }catch(e){ weirProblem('syncApplyRecord', e); }
      return true;
    }
    if(!lsSet(id, data.value)) return false;
    // The page works from its own copy of the groups. Left alone it goes on
    // showing the old list, and the next save writes it back over this one.
    // The Technicians list reordered on another computer: this one follows
    if(id === 'technicianOrder' && Array.isArray(data.value)){
      try{
        // Always alphabetical now, whatever order arrives
        technicians = techniciansAlphabetical(technicians);
        if(typeof renderTechnicianList === 'function') renderTechnicianList();
      }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    if(id === 'customerGroups'){
      try{
        customerGroups = lsGet('customerGroups') || [];
        renderGroupList();
      }catch(e){ weirProblem('syncApplyRecord', e); }
    }

    // Equipment quick buttons from another computer: an open profile shows
    // them straight away (Oct 2), unless a window is open over it
    if(id === 'equipmentChoices'){
      try{
        if(editingId && !document.querySelector('.confirm-overlay') && typeof renderEquipmentTypeList === 'function') renderEquipmentTypeList();
      }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    // The shopping list from another computer (Dec 23)
    if(id === 'shoppingList'){
      try{ shopRefreshFromSync(); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    // Inventory counts from another computer (Dec 8)
    if(id === 'inventory'){
      try{ invRefreshFromSync(); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    // The same for the other settings the page keeps a working copy of. A
    // dosage added on another device was saved here but never reached the
    // copy the page edits, so the next save on this computer deleted it.
    if(id === 'chemConfig' || id === 'chemSeasons' || id === 'customChemConfig' || id === 'routeOrders' || id === 'productsServices'){
      try{ refreshSyncedWorkingCopy(id); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    return true;
  }
  const listFor = SYNC_RECORD_LISTS.find(([, k]) => k === kind);
  if(listFor){
    const key = listFor[0];
    const list = lsGet(key) || [];
    const i = list.findIndex(x => x && String(x.id) === String(id));
    if(deleted){ if(i === -1) return true; list.splice(i, 1); }
    else if(i === -1) list.push(Object.assign({}, data));
    else list[i] = Object.assign({}, data);
    if(!lsSet(key, list)) return false;
    // Oct 14: filter clean groups, the drain calendar, quotes sent and service
    // calls from another computer show here straight away (redrawn once the
    // window in front is closed)
    if(kind === 'filter_group' || kind === 'drain_entry' || kind === 'quote' || kind === 'service_call'){
      try{ syncOfficeListArrived(kind); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    // A job finished (or changed) in the app (Oct 19): the open customer's
    // last dates and Jobs, the calendar and the lists follow
    if(kind === 'filter_clean' || kind === 'pool_drain' || kind === 'work_order' || kind === 'task'){
      try{ syncOfficeListArrived('job'); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    if(kind === 'task'){
      try{ if(typeof tasks !== 'undefined') tasks = lsGet('tasks') || []; }catch(e){ weirProblem('syncApplyRecord', e); }
      try{ if(typeof renderTaskList === 'function') renderTaskList(); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    // A pool drain finished in the app: logged on the customer once the pull
    // is through, so they move to the right list (Oct 10)
    if(kind === 'pool_drain' && !deleted && data && data.status === 'done'){
      setTimeout(()=>{ try{ if(pdReconcileDone()) renderPoolDrains(); }catch(e){ weirProblem('syncApplyRecord', e); } }, 0);
    }
    return true;
  }
  if(kind === 'setting'){
    if(deleted) return true;
    const settings = lsGet('settings') || {};
    SYNC_COMPANY_SETTINGS.forEach(key=>{ if(key in data) settings[key] = data[key]; });
    if(!lsSet('settings', settings)) return false;
    if(typeof appSettings === 'object' && appSettings) Object.assign(appSettings, settings);
    return true;
  }
  return true;
}

function syncRecordState(state){
  if(!state.records || typeof state.records !== 'object'){
    state.records = {cursor: null, known: {}, seen: {}, edits: {}};
  }
  return state.records;
}

// Notice what changed here since the server last agreed, field by field
function syncScanRecords(state, now){
  const r = syncRecordState(state);
  const stamp = now || new Date().toISOString();
  const restoredAt = state.restoredAt || null;   // just restored: see syncScanLocal
  const local = syncLocalRecords();
  Object.keys(local).forEach(key=>{
    const f = syncFieldHashes(local[key]);
    const k = r.known[key];
    const prev = r.seen[key];
    const e = Object.assign({}, r.edits[key] || {});
    const fields = new Set(Object.keys(f).concat(k ? Object.keys(k.f || {}) : []));
    fields.forEach(field=>{
      if(restoredAt && f[field] !== undefined){ if(!e[field] || e[field] < restoredAt) e[field] = restoredAt; return; }
      if(k && k.f && k.f[field] === f[field]){ delete e[field]; return; }
      const noticed = prev && prev !== SYNC_GONE && prev[field] === f[field];
      if(!noticed || !e[field]) e[field] = stamp;
    });
    if(k && k.d){ if(prev === SYNC_GONE || !e._deleted) e._deleted = stamp; }
    else delete e._deleted;
    r.seen[key] = f;
    if(Object.keys(e).length) r.edits[key] = e; else delete r.edits[key];
  });
  Object.keys(r.known).forEach(key=>{
    if(local[key]) return;
    const k = r.known[key];
    // Profiles and work records can disappear from this device; company
    // details, setup and settings always exist. Oct 19: filter clean groups,
    // drain calendar days, quotes and service calls too — left off this list,
    // one taken off here was never deleted on the server, and the next pull
    // put it straight back.
    const removable = SYNC_REMOVABLE_KINDS
      .some(kind => key.indexOf(kind + '\u0002') === 0);
    if(k.d || !removable){ delete r.edits[key]; r.seen[key] = SYNC_GONE; return; }
    const was = r.edits[key] && r.edits[key]._deleted;
    r.edits[key] = {_deleted: (r.seen[key] === SYNC_GONE && was) ? was : stamp};
    r.seen[key] = SYNC_GONE;
  });
  Object.keys(r.edits).forEach(key=>{ if(!local[key] && !r.known[key]) delete r.edits[key]; });
}

async function syncRecords(state, companyId){
  const r = syncRecordState(state);
  const result = {pulled: 0, pushed: 0, failed: 0};
  syncScanRecords(state);

  // ---- Pull ----
  const rows = [];
  const since = r.cursor ? new Date(new Date(r.cursor).getTime() - SYNC_OVERLAP_MS).toISOString() : null;
  for(let offset = 0; ; offset += SYNC_PAGE){
    let path = '/rest/v1/company_records?select=kind,id,data,deleted,updated_at'
      + '&order=updated_at.asc,kind.asc,id.asc&limit=' + SYNC_PAGE + '&offset=' + offset;
    if(since) path += '&updated_at=gte.' + encodeURIComponent(since);
    const res = await syncCall(path);
    if(!res.ok || !Array.isArray(res.body)){
      // A pull that fails must not stop the push. Returning here meant one bad
      // read kept every local change on this machine for good, and the office
      // copy won every time it came back down.
      result.failed++;
      result.pullFailed = true;
      break;
    }
    rows.push(...res.body);
    if(res.body.length < SYNC_PAGE) break;
  }

  const firstPull = !result.pullFailed && !r.cursor && !Object.keys(r.known).length;
  // Just restored: as for customers, a removable record this device doesn't
  // have, last changed before the restore, came after the backup: removed on
  // the server rather than added here
  const restoredAt = state.restoredAt || null;
  const removableKind = kind => SYNC_REMOVABLE_KINDS.some(k => k === kind);
  const hereRecords = restoredAt ? syncLocalRecords() : null;
  // Anything removed or changed here while the server was answering (Dec 5) is noticed now,
  // so the rows about to be applied don't put it back. Before, a filter clean taken off the
  // schedule during a sync came back when the sync finished.
  syncScanRecords(state);
  rows.forEach(row=>{
    const key = syncRecordKey(row.kind, row.id);
    if(restoredAt && !row.deleted && removableKind(row.kind) && !hereRecords[key] && !r.edits[key]
       && row.updated_at && row.updated_at < restoredAt){
      r.known[key] = {u: row.updated_at, d: false, f: syncFieldHashes(row.data || {})};
      r.seen[key] = SYNC_GONE;
      r.edits[key] = {_deleted: restoredAt};
      return;
    }
    if(firstPull) delete r.edits[key];
    const pending = r.edits[key];
    const hashes = syncFieldHashes(row.data);
    if(pending){
      // Take the fields nobody here is holding, values and all, and leave the
      // held ones to the push. Recording the server's value without taking it
      // would make the next scan push the old one back over their change.
      const mineNow = syncLocalRecords()[key];
      if(!mineNow && pending._deleted){
        // Deleted here and not sent yet: do not put it back
        const k0 = r.known[key] || {u: null, d: false, f: {}};
        r.known[key] = k0;
        return;
      }
      const merged = syncMergeLocal(row.data, mineNow, pending);
      if(!syncApplyRecord(row.kind, row.id, merged, false)){ result.failed++; return; }
      const k = r.known[key] || {u: null, d: false, f: {}};
      Object.keys(hashes).forEach(field=>{ if(!pending[field]) k.f[field] = hashes[field]; });
      // The server's updated_at is deliberately not recorded yet, so the push
      // still compares against what this device last agreed with
      r.known[key] = k;
      r.seen[key] = syncFieldHashes(syncLocalRecords()[key] || merged);
      return;
    }
    if(!syncApplyRecord(row.kind, row.id, row.data, row.deleted)) { result.failed++; return; }
    r.known[key] = {u: row.updated_at, d: !!row.deleted, f: hashes};
    r.seen[key] = row.deleted ? SYNC_GONE : hashes;
    if(!r.cursor || row.updated_at > r.cursor) r.cursor = row.updated_at;
    result.pulled++;
  });
  rows.forEach(row=>{ if(!r.cursor || row.updated_at > r.cursor) r.cursor = row.updated_at; });
  saveSyncState(companyId, state);

  // ---- Push ----
  syncScanRecords(state);
  const local = syncLocalRecords();
  for(const key of Object.keys(r.edits)){
    const at = key.indexOf('\u0002');
    const kind = key.slice(0, at), id = key.slice(at + 1);
    const pending = Object.assign({}, r.edits[key]);
    const mine = local[key] ? syncExplode(local[key]) : null;
    const changes = {};
    const sentHash = {};
    if(!mine){
      if(!pending._deleted) continue;
      changes._deleted = {t: pending._deleted, v: true};
    } else {
      Object.keys(pending).forEach(field=>{
        if(field === '_deleted'){ changes._deleted = {t: pending._deleted, v: false}; return; }
        sentHash[field] = field in mine ? syncHash(mine[field]) : undefined;
        changes[field] = field in mine ? {t: pending[field], v: mine[field]} : {t: pending[field], gone: true};
      });
    }
    if(!Object.keys(changes).length){ delete r.edits[key]; continue; }

    const k = r.known[key];
    const res = await syncCall('/rest/v1/rpc/push_record_fields', {
      method: 'POST',
      body: JSON.stringify({p_kind: kind, p_id: id, p_changes: changes, p_base: k && k.u ? k.u : null})
    });
    if(!res.ok || !res.body || !res.body.result){
      // One record the office will not take must not block the rest. It used
      // to stop here, so everything queued behind it never went up at all —
      // and it was always first in the queue, so it never would.
      result.failed++;
      if(!result.why){
        result.why = (res.body && (res.body.message || res.body.error || res.body.hint))
          || ('the office said ' + (res.status || 'nothing'));
      }
      if(res.offline) break;          // no connection: stop, nothing will go
      continue;
    }
    if(res.body.result === 'missing'){ delete r.edits[key]; saveSyncState(companyId, state); continue; }

    // Anything edited here while this was in flight stays waiting
    const after = syncLocalRecords()[key];
    const nowFlat = after ? syncExplode(after) : null;
    const still = Object.assign({}, r.edits[key] || {});
    Object.keys(pending).forEach(field=>{
      if(still[field] !== pending[field]) return;
      if(field === '_deleted'){ if(!!after === !!local[key]) delete still._deleted; return; }
      const h = nowFlat && field in nowFlat ? syncHash(nowFlat[field]) : undefined;
      if(after && h === sentHash[field]) delete still[field];
    });
    r.known[key] = {u: res.body.updated_at, d: !!res.body.deleted, f: syncFieldHashes(res.body.data)};
    if(!Object.keys(still).length){
      delete r.edits[key];
      // Take the merged version, keeping anything still waiting to go up
      if(!res.body.deleted) syncApplyRecord(kind, id, syncMergeLocal(res.body.data, after, {}), false);
      else syncApplyRecord(kind, id, res.body.data, true);
      r.seen[key] = res.body.deleted ? SYNC_GONE : syncFieldHashes(res.body.data);
    } else {
      r.edits[key] = still;
    }
    result.pushed++;
    saveSyncState(companyId, state);
  }
  saveSyncState(companyId, state);
  return result;
}

// Called when the website changes anything that belongs on the server
function syncNoteRecordChange(){
  if(typeof siteUser === 'undefined' || !siteUser || !siteUser.companyId) return;
  try{
    const state = loadSyncState(siteUser.companyId);
    syncScanRecords(state);
    saveSyncState(siteUser.companyId, state);
  }catch(e){ weirProblem('syncNoteRecordChange', e); }
  clearTimeout(syncTimer);
  syncTimer = setTimeout(()=> syncCustomers(), 2000);
}

// ---- Visits from the phones ----
// Readings and skips recorded in the field arrive here so the service history
// on the website shows them. Photos stay on the phone for now, so a visit that
// came from a phone has none; a visit recorded here keeps the photos it has.
function syncApplyVisit(row){
  const key = row.kind === 'skip' ? 'skippedVisits:' + row.customer_id
    : (row.body === 'pool' ? 'readings:' + row.customer_id
       : row.body === 'spa' ? 'spaReadings:' + row.customer_id
       : 'fountainReadings:' + row.customer_id + ':' + String(row.body).slice('fountain:'.length));
  const list = lsGet(key) || [];
  const i = list.findIndex(x => x && String(x.id) === String(row.id));
  // Deleted here and not yet confirmed by the server: it stays deleted
  if(!row.deleted && row.kind !== 'skip' && typeof visitDeleteWaiting === 'function'
     && visitDeleteWaiting(row.customer_id, row.body, row.id)) return true;
  if(row.deleted){
    if(i === -1) return true;
    list.splice(i, 1);
    return lsSet(key, list);
  }
  const incoming = Object.assign({}, row.data, {id: row.id});
  // Which technician sent it, for Alerts (Oct 2)
  if(row.technician_id && !incoming.technicianId) incoming.technicianId = String(row.technician_id);
  if(i === -1){
    list.unshift(incoming);
  } else {
    // Photos held here are not on the server, so they are kept
    const kept = {};
    ['photo', 'beforePhoto', 'gatePhoto', 'afterPhoto', 'customPhotos', 'video',
     'photoMore', 'beforePhotoMore', 'gatePhotoMore', 'videoMore'].forEach(f=>{
      if(list[i][f] !== undefined) kept[f] = list[i][f];
    });
    list[i] = Object.assign(incoming, kept);
  }
  list.sort((a, b)=> String(b.date || '').localeCompare(String(a.date || '')));
  return lsSet(key, list);
}

async function syncPullVisits(state, companyId){
  const v = state.visits || (state.visits = {cursor: null});
  const since = v.cursor ? new Date(new Date(v.cursor).getTime() - SYNC_OVERLAP_MS).toISOString() : null;
  const rows = [];
  for(let offset = 0; ; offset += SYNC_PAGE){
    let path = '/rest/v1/visits?select=customer_id,kind,body,id,data,deleted,updated_at,technician_id'
      + '&order=updated_at.asc,id.asc&limit=' + SYNC_PAGE + '&offset=' + offset;
    if(since) path += '&updated_at=gte.' + encodeURIComponent(since);
    const res = await syncCall(path);
    if(!res.ok || !Array.isArray(res.body)) return {ok: false, offline: !!res.offline};
    rows.push(...res.body);
    if(res.body.length < SYNC_PAGE) break;
  }
  let applied = 0;
  rows.forEach(row=>{
    if(syncApplyVisit(row)) applied++;
    if(!v.cursor || row.updated_at > v.cursor) v.cursor = row.updated_at;
  });
  saveSyncState(companyId, state);
  return {ok: true, applied: applied};
}

function syncPhotoIndex(state){
  if(!state.photoIndex || typeof state.photoIndex !== 'object'){
    state.photoIndex = {cursor: null, known: {}};
  }
  return state.photoIndex;
}

// Hang a photo on the reading or skip it was taken during, so the history and
// reports show it exactly as they would for one taken here.
function syncAttachPhoto(row, knownNow){
  const key = row.kind === 'gate' || row.body === 'pool' || !row.body
    ? 'readings:' + row.customer_id
    : (row.body === 'spa' ? 'spaReadings:' + row.customer_id
       : 'fountainReadings:' + row.customer_id + ':' + String(row.body).slice('fountain:'.length));
  const lists = [key, 'skippedVisits:' + row.customer_id];
  // Before, after and the gate: up to three of each, kept in the order taken.
  // The first in its usual field, the rest in "<field>More".
  if(row.kind === 'before' || row.kind === 'after' || row.kind === 'gate' || row.kind === 'video'){
    const field = row.kind === 'before' ? 'beforePhoto' : row.kind === 'gate' ? 'gatePhoto'
      : row.kind === 'video' ? 'video' : 'photo';
    // The index as it stands mid-download (it is only saved once the pull ends)
    const st = !knownNow && siteUser && siteUser.companyId ? loadSyncState(siteUser.companyId) : null;
    const known = knownNow || (st ? syncPhotoIndex(st).known : {});
    // Every photo of this kind on this visit: those already known, plus this
    // one (it may not be in the index yet), less it if it was removed
    const taken = {};
    Object.keys(known).forEach(id=>{ const k = known[id];
      if(k && !k.deleted && k.kind === row.kind && String(k.visitId) === String(row.visit_id)
         && String(k.customerId) === String(row.customer_id)) taken[id] = String(k.takenAt || ''); });
    if(row.deleted) delete taken[row.id];
    else taken[row.id] = String(row.taken_at || taken[row.id] || '');
    const refs = Object.keys(taken)
      .sort((a, b)=> taken[a].localeCompare(taken[b]) || a.localeCompare(b))
      .map(id => PHOTO_REF + id);
    for(const k of lists){
      const list = lsGet(k) || [];
      const i = list.findIndex(x => x && String(x.id) === String(row.visit_id));
      if(i === -1) continue;
      // Anything taken here (not from a phone) stays first; a phone's photo,
      // including one just removed, is never mistaken for one
      const cur = list[i][field];
      const fromPhone = cur && isPhotoRef(cur) && (known[cur.slice(PHOTO_REF.length)] || cur === PHOTO_REF + row.id);
      const own = cur && !refs.includes(cur) && !fromPhone ? [cur] : [];
      const all = own.concat(refs).slice(0, 3);
      if(all.length) list[i][field] = all[0]; else delete list[i][field];
      if(all.length > 1) list[i][field + 'More'] = all.slice(1); else delete list[i][field + 'More'];
      return lsSet(k, list);
    }
    return true;
  }
  for(const k of lists){
    const list = lsGet(k) || [];
    const i = list.findIndex(x => x && String(x.id) === String(row.visit_id));
    if(i === -1) continue;
    const field = row.kind === 'before' ? 'beforePhoto'
      : row.kind === 'gate' ? 'gatePhoto'
      : row.kind === 'video' ? 'video'
      : row.kind === 'custom' ? null : 'photo';
    const ref = PHOTO_REF + row.id;
    if(row.deleted){
      if(field && list[i][field] === ref) delete list[i][field];
      if(list[i].customPhotos) Object.keys(list[i].customPhotos).forEach(x=>{
        if(list[i].customPhotos[x] === ref) delete list[i].customPhotos[x];
      });
    } else if(field){
      if(list[i][field] === ref) return true;     // already there
      list[i][field] = ref;
    } else {
      list[i].customPhotos = list[i].customPhotos || {};
      if(list[i].customPhotos[row.id] === ref) return true;
      list[i].customPhotos[row.id] = ref;
    }
    return lsSet(k, list);
  }
  return true;                                   // its visit is not here (yet)
}

async function syncPullPhotos(state, companyId){
  const idx = syncPhotoIndex(state);
  const since = idx.cursor ? new Date(new Date(idx.cursor).getTime() - SYNC_OVERLAP_MS).toISOString() : null;
  const rows = [];
  for(let offset = 0; ; offset += SYNC_PAGE){
    let path = '/rest/v1/photos?select=id,customer_id,kind,body,visit_id,equipment_id,path,taken_at,deleted,updated_at'
      + '&order=updated_at.asc,id.asc&limit=' + SYNC_PAGE + '&offset=' + offset;
    if(since) path += '&updated_at=gte.' + encodeURIComponent(since);
    const res = await syncCall(path);
    if(!res.ok || !Array.isArray(res.body)) return {ok: false, offline: !!res.offline};
    rows.push(...res.body);
    if(res.body.length < SYNC_PAGE) break;
  }
  rows.forEach(row=>{
    idx.known[row.id] = {path: row.path, customerId: row.customer_id, kind: row.kind,
                         visitId: row.visit_id, equipmentId: row.equipment_id, deleted: !!row.deleted,
                         takenAt: row.taken_at || ''};
    try{ syncAttachPhoto(row, idx.known); }catch(e){ weirProblem('syncPullPhotos', e); }
    if(!idx.cursor || row.updated_at > idx.cursor) idx.cursor = row.updated_at;
  });
  saveSyncState(companyId, state);
  return {ok: true, count: rows.length};
}

async function syncPurgeOldPhotos(companyId){
  const last = lsGet('lastPhotoPurge');
  if(last && Date.now() - new Date(last).getTime() < 20 * 3600000) return {skipped: true};
  const res = await syncCall('/rest/v1/rpc/photos_past_keeping', {method: 'POST', body: '{}'});
  if(!res.ok || !Array.isArray(res.body)) return {ok: false, offline: !!res.offline};
  const old = res.body.filter(r => r && !r.deleted).slice(0, SYNC_PHOTO_PURGE_BATCH);
  let removed = 0;
  const session = sbSession();
  for(const row of old){
    try{
      await fetch(SUPABASE_URL + '/storage/v1/object/' + SYNC_PHOTO_BUCKET + '/' + row.path, {
        method: 'DELETE',
        headers: {'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + (session && session.access_token)}
      });
    }catch(e){
      return {ok: false, offline: true, removed: removed};
    }
    // The record is marked either way, so every device stops expecting it
    const marked = await syncCall('/rest/v1/rpc/remove_photo', {
      method: 'POST', body: JSON.stringify({p_id: row.id})
    });
    if(!marked.ok) break;
    try{ await deletePhotoData(row.id); }catch(e){ weirProblem('syncPurgeOldPhotos', e); }
    removed++;
  }
  if(old.length < SYNC_PHOTO_PURGE_BATCH) lsSet('lastPhotoPurge', new Date().toISOString());
  return {ok: true, removed: removed};
}

// Fetch the image itself, once, and keep it here so it is instant next time
async function syncFetchPhoto(id){
  if(!siteUser || !siteUser.companyId) return null;
  const state = loadSyncState(siteUser.companyId);
  const rec = syncPhotoIndex(state).known[id];
  if(!rec || !rec.path || rec.deleted) return null;
  const session = sbSession();
  try{
    const r = await fetch(SUPABASE_URL + '/storage/v1/object/' + SYNC_PHOTO_BUCKET + '/' + rec.path, {
      headers: {'apikey': SUPABASE_KEY, 'Authorization': 'Bearer ' + (session && session.access_token)}
    });
    if(!r.ok) return null;
    const blob = await r.blob();
    const dataUrl = await new Promise(resolve=>{
      const reader = new FileReader();
      reader.onload = ()=> resolve(reader.result);
      reader.onerror = ()=> resolve(null);
      reader.readAsDataURL(blob);
    });
    if(dataUrl){ try{ await savePhotoData(id, dataUrl); }catch(e){ weirProblem('syncFetchPhoto', e); } }
    return dataUrl;
  }catch(e){ return null; }
}

async function syncWaitIdle(){
  for(let i = 0; i < 600 && syncRunning; i++) await new Promise(r => setTimeout(r, 50));
  return !syncRunning;
}

async function fetchDeletedCustomers(){
  const out = [];
  for(let offset = 0; ; offset += SYNC_PAGE){
    const res = await syncCall('/rest/v1/customers?select=id,data,updated_at,field_times'
      + '&deleted=eq.true&order=updated_at.desc,id.asc&limit=' + SYNC_PAGE + '&offset=' + offset);
    if(!res.ok || !Array.isArray(res.body)) return {ok: false, offline: !!res.offline};
    out.push(...res.body);
    if(res.body.length < SYNC_PAGE) break;
  }
  // Ones deleted permanently are empty markers now: not listed (Oct 19)
  return {ok: true, rows: out.filter(r => r && r.data && Object.keys(r.data).length)};
}

// Deleted for good (Oct 19): the server empties their row and drops every
// earlier version (snippet 36). The empty row stays, marked deleted, so an
// offline phone still drops its copy.
async function purgeDeletedCustomer(row){
  if(!siteUser || !siteUser.companyId) return {ok: false, message: 'Sign in first.'};
  const res = await syncCall('/rest/v1/rpc/purge_deleted_customer', {method: 'POST', body: JSON.stringify({p_id: String(row.id)})});
  if(res.offline) return {ok: false, message: 'You are offline. Deleting needs a connection.'};
  if(!res.ok || !res.body || !res.body.purged) return {ok: false, message: 'Could not delete. ' + ((res.body && res.body.message) || '')};
  return {ok: true};
}

function deletedAtOf(row){
  const t = row.field_times && typeof row.field_times._deleted === 'string' ? row.field_times._deleted : row.updated_at;
  const d = new Date(t);
  return isNaN(d) ? null : d;
}

async function restoreDeletedCustomer(row){
  if(!siteUser || !siteUser.companyId) return {ok: false, message: 'Sign in first.'};
  await syncWaitIdle();
  if(syncRunning) return {ok: false, message: 'Sync is busy. Try again in a moment.'};
  syncRunning = true;   // hold sync off so it cannot overwrite what this records
  const companyId = siteUser.companyId;
  try{
    const state = loadSyncState(companyId);
    const id = String(row.id);
    const k = state.known[id];
    const res = await syncCall('/rest/v1/rpc/push_customer_fields', {
      method: 'POST',
      body: JSON.stringify({p_id: id, p_changes: {_deleted: {t: new Date().toISOString(), v: false}},
                            p_base: k && k.u ? k.u : null})
    });
    if(res.offline) return {ok: false, message: 'You are offline. Restoring needs a connection.'};
    if(!res.ok || !res.body || res.body.result !== 'saved'){
      return {ok: false, message: 'Could not restore. ' + ((res.body && res.body.message) || '')};
    }
    if(res.body.deleted) return {ok: false, message: 'The server kept it deleted.'};

    let list = lsGet('customers') || [];
    const idx = list.findIndex(c => String(c.id) === id);
    if(idx === -1) list.push(res.body.data); else list[idx] = res.body.data;
    if(!lsSet('customers', list)) return {ok: false, message: 'This device is out of storage.'};
    const f = syncFieldHashes(res.body.data);
    state.known[id] = {u: res.body.updated_at, d: false, f};
    state.seen[id] = f;
    delete state.edits[id];
    saveSyncState(companyId, state);
    syncShowList(list);
    return {ok: true};
  }catch(e){
    return {ok: false, message: 'Could not restore.'};
  }finally{
    syncRunning = false;
  }
}

async function openDeletedCustomers(){
  if(!siteUser || !siteUser.companyId){ showToast('Sign in first'); return; }
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.id = 'deletedCustomersOverlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:520px;max-height:85vh;display:flex;flex-direction:column;">
      <h2 style="margin:0 0 6px;font-size:17px;">Deleted customers</h2>
      <p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">Everyone deleted since customer sync was turned on, newest first. Restoring brings them back on every device. Customers deleted before sync are only in your backups.</p>
      <input id="deletedSearch" autocomplete="off" placeholder="Search by name or address" style="margin-bottom:10px;">
      <div id="deletedList" style="overflow-y:auto;flex:1;min-height:80px;">Loading\u2026</div>
      <div class="btn-row" style="margin-top:12px;">
        <button class="btn btn-ghost" id="deletedClose">Close</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.querySelector('#deletedClose').addEventListener('click', close);

  const box = overlay.querySelector('#deletedList');
  const search = overlay.querySelector('#deletedSearch');
  const got = await fetchDeletedCustomers();
  if(!got.ok){
    box.textContent = got.offline ? 'You are offline. The deleted list needs a connection.'
                                  : 'Could not load deleted customers. Try again in a moment.';
    return;
  }
  let rows = got.rows;

  let render = ()=>{
    const term = search.value.trim().toLowerCase();
    const shown = rows.filter(r=>{
      if(!term) return true;
      const d = r.data || {};
      return [d.name, d.address, d.city].some(v => String(v || '').toLowerCase().indexOf(term) !== -1);
    });
    box.innerHTML = '';
    if(!rows.length){ box.textContent = 'No deleted customers.'; return; }
    if(!shown.length){ box.textContent = 'No deleted customers match that search.'; return; }
    shown.forEach(r=>{
      const d = r.data || {};
      const when = deletedAtOf(r);
      const item = document.createElement('div');
      item.className = 'deleted-customer';
      item.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid var(--line);';
      const info = document.createElement('div');
      info.style.cssText = 'flex:1;min-width:0;';
      // Too long for the line: it slides across to show the rest (Oct 19)
      const name = document.createElement('div');
      name.className = 'deleted-scroll';
      name.style.cssText = 'font-weight:600;font-size:14px;overflow:hidden;white-space:nowrap;';
      name.textContent = d.name || 'Unnamed customer';
      const sub = document.createElement('div');
      sub.className = 'deleted-scroll';
      sub.style.cssText = 'font-size:12px;color:var(--muted);overflow:hidden;white-space:nowrap;';
      sub.textContent = [d.address, when ? 'Deleted ' + when.toLocaleDateString() + ' ' + when.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : '']
        .filter(Boolean).join(' \u00b7 ');
      info.appendChild(name); info.appendChild(sub);
      // Every Restore the same width, at the far right (Oct 19)
      const btn = document.createElement('button');
      btn.className = 'btn btn-primary';
      btn.style.cssText = 'width:104px;flex:0 0 104px;padding-left:0;padding-right:0;';
      btn.textContent = 'Restore';
      btn.addEventListener('click', async ()=>{
        const yes = await confirmDialog('Restore ' + escapeSyncText(d.name || 'this customer') + '? They will come back on every device.', 'Restore');
        if(!yes) return;
        btn.disabled = true; btn.textContent = 'Restoring\u2026';
        const r2 = await restoreDeletedCustomer(r);
        if(!r2.ok){
          btn.disabled = false; btn.textContent = 'Restore';
          showToast(r2.message);
          return;
        }
        rows = rows.filter(x => x !== r);
        render();
        showToast('Restored ' + (d.name || 'customer'));
      });
      // A bin after it: deleted for good (Oct 19)
      const bin = document.createElement('button');
      bin.type = 'button';
      bin.innerHTML = WEIR_BIN_SVG;
      bin.dataset.xDrawn = 'bin';
      bin.title = 'Delete permanently';
      bin.setAttribute('aria-label', bin.title);
      bin.addEventListener('click', async ()=>{
        const yes = await confirmDialog('Delete ' + escapeSyncText(d.name || 'this customer') + ' permanently? They can\u2019t be restored after this.', 'Delete');
        if(!yes) return;
        bin.disabled = true; btn.disabled = true;
        const r2 = await purgeDeletedCustomer(r);
        if(!r2.ok){ bin.disabled = false; btn.disabled = false; showToast(r2.message); return; }
        rows = rows.filter(x => x !== r);
        render();
        showToast((d.name || 'Customer') + ' deleted permanently');
      });
      item.appendChild(info); item.appendChild(btn); item.appendChild(bin);
      box.appendChild(item);
    });
  };
  search.addEventListener('input', ()=> render());
  // Names and addresses cut off slide across (Oct 19)
  const scrollLong = ()=> setTimeout(()=> box.querySelectorAll('.deleted-scroll').forEach(webMarqueeIfCut), 0);
  const draw0 = render;
  render = ()=>{ draw0(); scrollLong(); };
  render();
}

// Changing your own password. You are already signed in, so the server knows
// who is asking — no old password needed, and none is asked for.
async function changeOwnPassword(){
  const note = document.getElementById('acctPasswordNote');
  const btn = document.getElementById('btnChangePassword');
  const say = (msg, ok)=>{
    if(!note) return;
    note.textContent = msg;
    note.style.color = ok ? 'var(--ink)' : 'var(--rust)';
    note.style.display = 'block';
  };

  const a = document.getElementById('acctNewPassword').value;
  const b = document.getElementById('acctNewPassword2').value;

  if(!a){ say('Enter a new password.', false); return; }
  // Supabase refuses anything under six; eight is a more useful floor and the
  // message is clearer coming from here than from the server.
  if(a.length < 8){ say('Use at least 8 characters.', false); return; }
  if(a !== b){ say('Those two do not match.', false); return; }

  if(btn){ btn.disabled = true; btn.textContent = 'Changing\u2026'; }
  const done = ()=>{ if(btn){ btn.disabled = false; btn.textContent = 'Change password'; } };

  let res = await sbFetch('/auth/v1/user', {
    method: 'PUT',
    body: JSON.stringify({password: a})
  });

  // An hour-old session will be refused; refresh and try once more rather than
  // telling someone their password change failed when it simply timed out.
  if(res.status === 401 && await sbRefresh()){
    res = await sbFetch('/auth/v1/user', {
      method: 'PUT',
      body: JSON.stringify({password: a})
    });
  }

  done();

  if(res.offline){ say('Could not reach the server. Check your connection.', false); return; }
  if(!res.ok){
    const msg = (res.body && (res.body.msg || res.body.message || res.body.error_description)) || '';
    say(msg || 'Could not change your password.', false);
    return;
  }

  document.getElementById('acctNewPassword').value = '';
  document.getElementById('acctNewPassword2').value = '';
  say('Changed. Use the new one next time you sign in.', true);
}

// Read-only now. The account lives on the server, so the app shows it rather
// than pretending it can be edited here.
function renderSignInFields(){
  const box = document.getElementById('acctSignInWho');
  if(!box) return;
  if(!siteUser){
    box.textContent = 'Not signed in.';
    return;
  }
  const rows = [];
  if(siteUser.name) rows.push('<strong>' + esc(siteUser.name) + '</strong>');
  if(siteUser.email) rows.push(esc(siteUser.email));
  if(siteUser.companyName) rows.push(esc(siteUser.companyName));
  if(siteUser.role) rows.push('Signed in as ' + esc(siteUser.role));
  box.innerHTML = rows.join('<br>');
}

function renderAccountPlan(){
  renderSignInFields();
  const box = document.getElementById('acctPlanSummary');
  const note = document.getElementById('acctPlanNote');
  if(!box) return;

  const active = customers.filter(c => c.active !== false).length;
  const bodies = customers.filter(c => c.active !== false).reduce((n, c)=>{
    let count = 0;
    if(c.hasPool) count++;
    if(c.hasSpa) count++;
    count += (c.fountains || []).length;
    return n + count;
  }, 0);
  const techs = technicians.length;

  box.innerHTML = '';
  [['Customers', active], ['Bodies of water', bodies], ['Technicians', techs]].forEach(([k, v])=>{
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:space-between;padding:8px 0;'
      + 'border-bottom:1px solid var(--line);font-size:13.5px;';
    row.innerHTML = '<span style="color:var(--muted);">' + k + '</span>'
      + '<span style="font-weight:600;">' + v + '</span>';
    box.appendChild(row);
  });

  if(note){
    note.textContent = 'Weir runs entirely in this browser at the moment \u2014 there is no '
      + 'subscription, no server and nothing to pay for. Billing and per-account sign-in arrive '
      + 'with the hosted version.';
  }
}

function renderAccountData(){
  const box = document.getElementById('acctDataSummary');
  if(!box) return;

  const readingCount = ()=>{
    let n = 0;
    try{
      for(let i = 0; i < localStorage.length; i++){
        const k = localStorage.key(i) || '';
        if(k.indexOf(STORAGE_PREFIX + 'readings:') === 0
           || k.indexOf(STORAGE_PREFIX + 'spaReadings:') === 0
           || k.indexOf(STORAGE_PREFIX + 'fountainReadings:') === 0){
          const list = lsGet(k.slice(STORAGE_PREFIX.length));
          if(Array.isArray(list)) n += list.length;
        }
      }
    }catch(e){}
    return n;
  };

  box.innerHTML = '';
  [['Customers on file', customers.length],
   ['Service reports kept', readingCount()],
   ['Storage used', (storageUsage() / 1024 / 1024).toFixed(2) + ' MB']
  ].forEach(([k, v])=>{
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;justify-content:space-between;padding:8px 0;'
      + 'border-bottom:1px solid var(--line);font-size:13.5px;';
    row.innerHTML = '<span style="color:var(--muted);">' + k + '</span>'
      + '<span style="font-weight:600;">' + v + '</span>';
    box.appendChild(row);
  });
}

function applyAccountTab(tab){
  accountTab = tab;
  document.querySelectorAll('#accountTabControl .history-type-btn').forEach(b=>{
    b.classList.toggle('active', b.dataset.acct === tab);
  });
  const panels = {business:'acctBusiness', contact:'acctContact', plan:'acctPlan',
                 email:'acctEmailPanel', data:'acctData'};
  Object.keys(panels).forEach(k=>{
    const el = document.getElementById(panels[k]);
    if(el) el.style.display = (k === tab) ? 'block' : 'none';
  });
  if(tab === 'plan') renderAccountPlan();
  if(tab === 'data') renderAccountData();
  if(tab === 'email') renderAccountEmail();
}

function renderAccount(){
  ACCOUNT_FIELDS.forEach(([elId, key])=>{
    const el = document.getElementById(elId);
    if(!el) return;
    // Never write over the box being typed in. A sync landing mid-word used to
    // put the stored value back, which looked like the typing being deleted.
    if(document.activeElement === el) return;
    const stored = lsGet(key) || '';
    if(el.value === stored) return;          // nothing to do, and no cursor jump
    el.value = stored;
  });
  applyAccountTab(accountTab);
  renderAccountButton();
}

function saveTasks(){ lsSet('tasks', tasks); }

function loadTaskTemplates(){ return lsGet('taskTemplates') || []; }

function saveTaskTemplates(list){ lsSet('taskTemplates', list); }

function renderTaskChips(){
  const box = document.getElementById('taskCustomerChips');
  if(!box) return;
  if(typeof routePlaceRefresh === 'function') setTimeout(routePlaceRefresh, 0);
  box.innerHTML = '';

  Array.from(taskPicked).forEach(id=>{
    const cust = customers.find(c => c.id === id);
    if(!cust) return;

    const chip = document.createElement('span');
    chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;padding:5px 10px;'
      + 'border-radius:999px;background:var(--surface-alt);border:1px solid var(--line);'
      + 'font-size:12.5px;';
    chip.textContent = displayName(cust.name);

    const x = document.createElement('button');
    x.type = 'button';
    // A bin, since this takes the customer off the task (Dec 7)
    x.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true" style="width:13px;height:13px;display:block;">'
      + '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
    x.title = 'Take ' + displayName(cust.name) + ' off this task';
    x.setAttribute('aria-label', x.title);
    x.style.cssText = 'border:none;background:none;color:var(--rust);display:inline-flex;align-items:center;'
      + 'line-height:1;cursor:pointer;padding:0;';
    x.addEventListener('click', ()=>{
      taskPicked.delete(id);
      renderTaskChips();
    });
    chip.appendChild(x);

    box.appendChild(chip);
  });
}

function renderTaskSuggest(term){
  const box = document.getElementById('taskCustomerSuggest');
  if(!box) return;
  const t = (term || '').trim().toLowerCase();

  // No list until something is typed, as everywhere else
  if(!t){
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  const matches = customers
    .filter(c => c.active !== false && !c.oneTime)
    .filter(c => !taskPicked.has(c.id))
    .filter(c => [c.name, c.address, c.phone, c.email]
      .filter(Boolean).join(' ').toLowerCase().includes(t))
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)))
    .slice(0, 10);

  box.innerHTML = '';
  // Someone not on file, for a task or Clean & refill (Nov 16): the name as typed
  const addRow = ()=>{
    const r = jobNameOnlyRow(term, (name, keep)=>{
      const c = addNameOnlyCustomer(name, keep);
      taskPicked.add(c.id);
      renderTaskChips();
      const inp = document.getElementById('taskCustomerSearch');
      inp.value = '';
      renderTaskSuggest('');
      inp.focus();
    }, 'padding:10px 12px;font-size:13.5px;cursor:pointer;border-bottom:1px solid var(--line);');
    if(r) box.appendChild(r);
  };
  if(!matches.length){
    box.innerHTML = '<div style="padding:10px 12px;font-size:13px;color:var(--muted);">No customers match that search.</div>';
    addRow();
    box.style.display = 'block';
    return;
  }

  matches.forEach(cust=>{
    const row = document.createElement('button');
    row.type = 'button';
    row.style.cssText = 'display:block;width:100%;text-align:left;padding:9px 12px;'
      + 'border:none;background:none;font-size:13px;cursor:pointer;'
      + 'border-bottom:1px solid var(--line);';
    nameWithAddress(row, cust);
    row.addEventListener('click', ()=>{
      taskPicked.add(cust.id);
      document.getElementById('taskCustomerSearch').value = '';
      renderTaskChips();
      renderTaskSuggest('');
    });
    box.appendChild(row);
  });
  addRow();
  box.style.display = 'block';
}

function applyTaskRepeat(){
  const mode = document.getElementById('taskRepeat').value;
  document.getElementById('taskRepeatCustom').style.display = mode === 'custom' ? 'flex' : 'none';
  document.getElementById('taskRepeatUntilWrap').style.display = mode === 'none' ? 'none' : 'block';
}

// How many days apart, or 0 for a one-off. Every… (choose) can be in weeks
// or in days (Oct 2).
function taskRepeatDays(){
  const mode = document.getElementById('taskRepeat').value;
  if(mode === 'none') return 0;
  if(mode === 'custom'){
    const n = parseInt(document.getElementById('taskRepeatWeeks').value, 10);
    const unit = (document.getElementById('taskRepeatUnit') || {}).value || 'weeks';
    if(unit === 'days') return (n > 0 && n <= 365) ? n : 1;
    return ((n > 0 && n <= 52) ? n : 1) * 7;
  }
  return (parseInt(mode, 10) || 1) * 7;
}

// "every week", "every 3 weeks", "every day", "every 10 days"
function repeatWords(days){
  if(days % 7 === 0){ const w = days / 7; return w === 1 ? 'week' : w + ' weeks'; }
  return days === 1 ? 'day' : days + ' days';
}

// Several can be ticked. Each one gets their own copy of the task or job, with
// only their name on it, so each ticks off their own and the phones and the
// server go on working with one technician per record.
// The choice lives on the button itself, and the button shows who is chosen
function pickedTechIds(btn){
  if(!btn) return [];
  try{ return JSON.parse(btn.dataset.ids || '[]'); }catch(e){ return []; }
}

function setPickedTechIds(btn, ids){
  if(!btn) return;
  btn.dataset.ids = JSON.stringify((ids || []).map(String).filter(Boolean));
  labelTechPickButton(btn);
}

function labelTechPickButton(btn){
  const ids = pickedTechIds(btn);
  const text = ids.length ? techNamesFor(ids)
    : (btn.dataset.unassigned === '1' ? 'Unassigned' : 'Choose technicians');
  btn.innerHTML = '';
  const span = document.createElement('span');
  span.textContent = text;
  span.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
  const arrow = document.createElement('span');
  arrow.textContent = '\u203a';
  arrow.style.cssText = 'color:var(--muted);flex-shrink:0;';
  btn.appendChild(span); btn.appendChild(arrow);
  if(typeof routePlaceRefresh === 'function') setTimeout(routePlaceRefresh, 0);   // the route picker follows (Oct 23)
}

// Called when the technician list may have changed: drops anyone no longer on
// it and relabels. withUnassigned offers "Unassigned" as a choice.
function renderTechPicker(btn, withUnassigned){
  if(!btn) return;
  btn.dataset.unassigned = withUnassigned ? '1' : '';
  const known = technicians.map(t => String(t.id));
  btn.dataset.ids = JSON.stringify(pickedTechIds(btn).filter(id => known.indexOf(id) !== -1));
  labelTechPickButton(btn);
  if(!btn.dataset.wired){
    btn.dataset.wired = '1';
    btn.addEventListener('click', ()=> openTechPickWindow(btn));
  }
}

function openTechPickWindow(btn){
  techPickFor = btn;
  const list = document.getElementById('techPickList');
  const picked = pickedTechIds(btn);
  const withUnassigned = btn.dataset.unassigned === '1';
  list.innerHTML = '';
  const rowFor = (value, text, checked)=>{
    const row = document.createElement('label');
    row.className = 'pick-row press-row';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.style.margin = '0';
    box.value = value;
    box.checked = checked;
    row.appendChild(box);
    const name = document.createElement('span');
    name.textContent = text;
    row.appendChild(name);
    list.appendChild(row);
  };
  if(withUnassigned) rowFor('', 'Unassigned', !picked.length);
  if(!technicians.length){
    list.insertAdjacentHTML('beforeend',
      '<div style="font-size:12.5px;color:var(--muted);padding:11px 8px;">Add a technician first.</div>');
  }
  // A to Z by name (Unassigned, when offered, stays at the top)
  technicians.slice()
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
    .forEach(t => rowFor(String(t.id), t.name, picked.indexOf(String(t.id)) !== -1));
  document.getElementById('techPickOverlay').style.display = 'flex';
}

function closeTechPickWindow(){
  document.getElementById('techPickOverlay').style.display = 'none';
  techPickFor = null;
}

function techNamesFor(ids){
  const names = ids.map(id => technicianNameById(id) || 'technician');
  if(names.length <= 1) return names.join('');
  return names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1];
}

function renderTaskForm(){
  const techSel = document.getElementById('taskTechnician');
  if(!techSel) return;
  renderTechPicker(techSel);

  renderTaskChips();
  applyTaskRepeat();

}

// ---- The ticks remembered (Oct 3; on every computer and the app, Oct 20) ----
// Photo required, Video required and Email customer stay as last chosen for
// every new work order or task, until changed again
function wcTicks(){
  const t = lsGet('workCenterTicks') || {};
  return {woPhoto: t.woPhoto !== false, woVideo: !!t.woVideo, woEmail: t.woEmail !== false, woPrices: t.woPrices !== false,
          taskPhoto: !!t.taskPhoto, taskVideo: !!t.taskVideo, taskEmail: !!t.taskEmail};
}

function applyWcTicks(which){
  const t = wcTicks();
  const set = (id, v)=>{ const el = document.getElementById(id); if(el) el.checked = v; };
  if(which !== 'task'){ set('wcPhotoRequired', t.woPhoto); set('wcVideoRequired', t.woVideo); set('wcEmailCustomer', t.woEmail); set('wcEmailPrices', t.woPrices); }
  if(which !== 'wo'){ set('taskPhotoRequired', t.taskPhoto); set('taskVideoRequired', t.taskVideo); set('taskEmailCustomer', t.taskEmail); }
}

function clearTaskForm(){
  editingTaskId = null;
  if(typeof wcEditSeries !== 'undefined' && wcEditSeries && wcEditSeries.kind === 'task') wcEditSeries = null;
  try{ if(typeof renderEditDates === 'function') renderEditDates(); }catch(e){}
  setPickedTechIds(document.getElementById('taskTechnician'), []);
  document.getElementById('taskTitle').value = '';
  document.getElementById('taskDetails').value = '';
  document.getElementById('taskDate').value = '';   // set by hand each time (Oct 21)
  try{ clearNeeds(document.getElementById('wcTaskSection')); }catch(e){}
  applyWcTicks('task');      // as last chosen (Oct 3)
  document.getElementById('taskRepeat').value = 'none';
  document.getElementById('taskRepeatUntil').value = '';
  const unitBox = document.getElementById('taskRepeatUnit');
  if(unitBox){ unitBox.value = 'weeks'; document.getElementById('taskRepeatWeeks').max = '52'; }
  document.getElementById('taskCustomerSearch').value = '';
  taskPicked.clear();
  renderTaskChips();
  renderTaskSuggest('');
  if(rpTask) rpTask.reset();
  applyTaskRepeat();
  const heading = document.getElementById('wcTaskHeading');
  heading.textContent = '';
  heading.style.display = 'none';
  document.getElementById('btnSaveTask').textContent = 'Add to route';
}

function renderTaskList(){
  const box = document.getElementById('wcTaskList');
  if(!box) return;

  const upcoming = tasks
    .filter(t => !t.done)
    .slice()
    .sort((a,b)=> (a.date || '').localeCompare(b.date || ''));

  if(!upcoming.length){
    box.innerHTML = emptyState('No tasks scheduled.');
    return;
  }

  box.innerHTML = '';
  upcoming.forEach(t=>{
    const tech = technicians.find(x => x.id === t.technicianId);
    const ids = t.customerIds || (t.customerId ? [t.customerId] : []);
    const named = ids.map(id => customers.find(x => x.id === id))
                     .filter(Boolean).map(x => displayName(x.name));

    const row = document.createElement('div');
    row.style.cssText = 'border:1px solid var(--line);border-radius:10px;padding:12px;'
      + 'margin-bottom:8px;background:#fff;';

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:flex-start;gap:10px;';

    const text = document.createElement('div');
    text.style.flex = '1';
    const when = t.date ? new Date(t.date + 'T12:00:00')
      .toLocaleDateString(undefined,{weekday:'short', month:'short', day:'numeric'}) : 'no day set';
    text.innerHTML = '<div style="font-weight:600;font-size:13.5px;">' + t.title + '</div>'
      + '<div style="font-size:11.5px;color:var(--muted);margin-top:3px;">'
      + when + '  \u00b7  ' + (tech ? tech.name : 'Unassigned')
      + (named.length ? '  \u00b7  ' + (named.length <= 2 ? named.join(', ')
          : named.length + ' customers') : '')
      + (t.everyDays || t.everyWeeks ? '  \u00b7  every '
          + repeatWords(t.everyDays || t.everyWeeks * 7) : '')
      + '</div>'
      + (t.details ? '<div style="font-size:12px;color:var(--muted);margin-top:6px;white-space:pre-line;">'
          + t.details + '</div>' : '');
    head.appendChild(text);

    const editBtn = document.createElement('button');
    editBtn.className = 'btn btn-ghost';
    editBtn.style.cssText = 'width:auto;padding:5px 10px;font-size:11.5px;flex-shrink:0;';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', ()=> openTaskForEditing(t));
    if(false) (()=>{
      editingTaskId = t.id;
      document.getElementById('taskTitle').value = t.title;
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
      // No "Editing …" heading (it only took up space); Save changes says it
      document.getElementById('btnSaveTask').textContent = 'Save changes';
      document.getElementById('wcTaskSection').scrollIntoView({behavior:'smooth', block:'start'});
    })();
    head.appendChild(editBtn);

    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-ghost';
    delBtn.style.cssText = 'width:auto;padding:5px 10px;font-size:11.5px;flex-shrink:0;'
      + 'color:var(--rust);border-color:#EFC9BC;';
    delBtn.textContent = 'Delete';
    delBtn.addEventListener('click', async ()=>{
      const sameSeries = t.seriesId
        ? tasks.filter(x => x.seriesId === t.seriesId && !x.done).length : 1;

      if(sameSeries > 1){
        const all = await confirmDialog(
          '"' + t.title + '" repeats \u2014 there are ' + sameSeries + ' still to come.\n\n'
          + 'Delete every one of them, or just this date?',
          'Delete all ' + sameSeries);
        if(all){
          tasks = tasks.filter(x => x.seriesId !== t.seriesId);
          saveTasks(); renderTaskList();
          showToast('Deleted ' + sameSeries + ' repeats');
          return;
        }
        const one = await confirmDialog('Delete just this one?', 'Delete this date');
        if(!one) return;
      } else {
        const ok = await confirmDialog('Delete "' + t.title + '"?', 'Delete');
        if(!ok) return;
      }

      tasks = tasks.filter(x => x.id !== t.id);
      saveTasks();
      renderTaskList();
      showToast(calIsRefill(t) ? 'Clean & refill deleted' : 'Task deleted');
    });
    head.appendChild(delBtn);

    row.appendChild(head);
    box.appendChild(row);
  });
}

// One place to put groups on a route or take them off again. Ticking a group
// schedules it; unticking one that was scheduled pulls it back off.
function filterGroupBlockers(g){
  const out = [];
  if(!(g.customerIds || []).length) out.push('no customers');
  // Everyone paused: nothing to schedule (Oct 8)
  else if(!fgLiveIds(g).length) out.push('a customer who isn\u2019t paused');
  if(!g.date) out.push('no date');
  // Customers on their own (Oct 14): each goes to their own technician
  if(g.solo){ if(fgLiveIds(g).some(cid => !fgCustTech(g, cid))) out.push('a technician for everyone'); }
  else if(!g.technicianId) out.push('no technician');
  return out;
}

function scheduleFilterGroup(g){
  // Always the group as it stands in the list (Dec 5), never a replaced copy
  g = (typeof fgLiveGroup === 'function' ? fgLiveGroup(g) : g) || g;
  // The round's time first: each clean's id is worked out from it (Dec 4)
  g.scheduledAt = new Date().toISOString();
  let sched = lsGet('scheduledFilterCleans') || [];
  // Re-scheduling replaces this group's previous entries rather than stacking
  sched = sched.filter(s => s.groupId !== g.id || s.status === 'done');
  fgLiveIds(g).forEach((cid, i)=>{
    (fgFilterPicks(g, cid) || [null]).forEach(pick=>{
      const nsc = fgFilterTag({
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
      }, pick);
      if(fgCustPlace(g, cid) !== undefined) nsc.placeAfter = fgCustPlace(g, cid);   // where in the route (Nov 2)
      sched.push(nsc);
    });
  });
  lsSet('scheduledFilterCleans', sched);
  g.finalized = true;

}

function unscheduleFilterGroup(g){
  g = (typeof fgLiveGroup === 'function' ? fgLiveGroup(g) : g) || g;   // the live one (Dec 5)
  const sched = (lsGet('scheduledFilterCleans') || []).filter(s => s.groupId !== g.id || s.status === 'done');
  lsSet('scheduledFilterCleans', sched);
  g.finalized = false;
  g.custHold = {};
}

async function openFilterGroupScheduler(){
  if(!filterGroups.length){
    showToast('Create a group first');
    return;
  }

  // Starts reflecting what is already scheduled, so unticking removes
  const picked = new Set(filterGroups.filter(g => g.finalized).map(g => g.id));

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,46,0.45);'
    + 'display:flex;align-items:center;justify-content:center;z-index:200;padding:18px;';

  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;border-radius:14px;padding:20px;max-width:520px;'
    + 'width:100%;max-height:82vh;overflow-y:auto;';

  card.innerHTML = '<h2 style="margin:0 0 6px;">Schedule filter cleans</h2>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">'
    + 'Ticked groups go onto their technician\u2019s route. Unticking one that is already '
    + 'scheduled pulls it back off \u2014 the group itself stays here either way.</p>';

  filterGroups.forEach(g=>{
    const blockers = filterGroupBlockers(g);
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 0;'
      + 'border-bottom:1px solid var(--line);font-size:13.5px;'
      + (blockers.length ? 'opacity:0.55;' : 'cursor:pointer;');

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.style.margin = '0';
    cb.checked = picked.has(g.id);
    cb.disabled = blockers.length > 0;
    cb.addEventListener('change', ()=>{
      if(cb.checked) picked.add(g.id); else picked.delete(g.id);
    });
    row.appendChild(cb);

    const tech = technicians.find(t => t.id === g.technicianId);
    const label = document.createElement('span');
    label.style.flex = '1';
    label.innerHTML = '<strong>' + (g.name || 'Untitled group') + '</strong>'
      + (g.finalized ? ' <span style="font-size:10.5px;color:var(--green);font-weight:700;">ON ROUTE</span>' : '')
      + '<br><span style="font-size:11.5px;color:var(--muted);">'
      + (blockers.length
          ? 'Needs ' + blockers.join(', ')
          // Paused customers aren't scheduled, so they aren't counted (Oct 8)
          : fgLiveIds(g).length + ' customer'
            + (fgLiveIds(g).length === 1 ? '' : 's')
            + ((g.customerIds || []).length > fgLiveIds(g).length ? ' (' + ((g.customerIds || []).length - fgLiveIds(g).length) + ' paused, left out)' : '')
            + '  \u00b7  '
            + filterGroupDateText(g)
            + (tech ? '  \u00b7  ' + tech.name : ''))
      + '</span>';
    row.appendChild(label);

    card.appendChild(row);
  });

  const btnRow = document.createElement('div');
  btnRow.className = 'btn-row';
  btnRow.style.marginTop = '16px';

  const go = document.createElement('button');
  go.className = 'btn btn-primary';
  go.style.width = 'auto';
  go.textContent = 'Apply';

  const cancel = document.createElement('button');
  cancel.className = 'btn btn-ghost';
  cancel.style.width = 'auto';
  cancel.textContent = 'Cancel';

  btnRow.appendChild(go);
  btnRow.appendChild(cancel);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const close = ()=>{ if(overlay.parentNode) document.body.removeChild(overlay); };
  cancel.addEventListener('click', close);

  go.addEventListener('click', async ()=>{
    const toAdd = filterGroups.filter(g => picked.has(g.id) && !g.finalized
                                        && !filterGroupBlockers(g).length);
    const toRemove = filterGroups.filter(g => !picked.has(g.id) && g.finalized);

    if(!toAdd.length && !toRemove.length){
      showToast('Nothing changed');
      close();
      return;
    }

    if(toRemove.length){
      const ok = await confirmDialog(
        'Take ' + toRemove.map(g => '"' + g.name + '"').join(', ')
        + ' off the route? The group stays here so you can schedule it again.',
        'Take off route');
      if(!ok) return;
    }

    toAdd.forEach(scheduleFilterGroup);
    toRemove.forEach(unscheduleFilterGroup);
    saveFilterGroups();
    renderFilterGroups();
    close();

    const bits = [];
    if(toAdd.length) bits.push(toAdd.length + ' scheduled');
    if(toRemove.length) bits.push(toRemove.length + ' taken off');
    showToast(bits.join('  \u00b7  '));
  });
}

function calMoveDialog(opts){
  const from = opts.fromIso || pdToday();
  const nice = iso => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const short = iso => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'});
  const techs = (technicians || []).slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}));
  const curTech = String(opts.techId || '');
  const curName = curTech ? (technicianNameById(curTech) || 'their technician') : '';
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:400px;width:100%;text-align:left;';
  box.innerHTML = '<h3 style="font-size:16px;margin:0 0 4px;">Move to another day</h3>'
    + '<p data-sub style="font-size:12.5px;color:var(--muted);margin:0 0 12px;"></p>'
    + '<div data-chips style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px;"></div>'
    + '<div style="font-size:12px;font-weight:600;color:var(--muted);margin-bottom:4px;">Or pick a date</div>'
    + '<input type="date" data-date data-nopast style="margin:0 0 12px;">'
    + '<label data-keepwrap style="display:flex;align-items:center;gap:8px;font-size:13px;font-weight:600;margin:0 0 8px;cursor:pointer;text-transform:none;letter-spacing:0;color:var(--ink);"><input type="checkbox" data-keep checked style="width:18px;height:18px;margin:0;"> <span data-keepword></span></label>'
    + '<select data-tech style="display:none;margin:0 0 8px;"></select>'
    + '<div class="btn-row" style="margin-top:12px;gap:8px;"><button type="button" class="btn btn-ghost" data-cancel style="flex:1;">Cancel</button><button type="button" class="btn btn-primary" data-go style="flex:1;">Move</button></div>';
  box.querySelector('[data-sub]').textContent = (opts.name || '') + ' \u00b7 ' + (opts.what || 'Job') + ' on ' + nice(from) + (opts.note ? '. ' + opts.note : '');
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const dateEl = box.querySelector('[data-date]');
  const go = box.querySelector('[data-go]');
  const keep = box.querySelector('[data-keep]');
  const techSel = box.querySelector('[data-tech]');
  dateEl.value = pdAddDays(from, 1);
  // A drain with a Clean & refill also asks which day that should be (Dec 2)
  const rq = opts.refill ? weirRefillQuestion(box, box.querySelector('[data-keepwrap]'), opts.refill, from) : null;
  const chipsEl = box.querySelector('[data-chips]');
  const chips = [];
  // Counted from today: today, tomorrow, and a week from today
  [['Today', 0], ['Tomorrow', 1], ['Next week', 7]].forEach(([w, n])=>{
    const ch = document.createElement('button');
    ch.type = 'button';
    ch.className = 'btn btn-ghost';
    ch.style.cssText = 'width:auto;padding:5px 12px;font-size:12.5px;border-radius:999px;';
    ch.dataset.iso = pdAddDays(pdToday(), n);
    // each button shows its day (Dec 2)
    const lab = document.createElement('div'); lab.textContent = w;
    const dd = document.createElement('div'); dd.textContent = short(ch.dataset.iso); dd.style.cssText = 'font-size:11px;font-weight:500;opacity:.75;';
    ch.style.lineHeight = '1.2'; ch.appendChild(lab); ch.appendChild(dd);
    ch.addEventListener('click', ()=>{ dateEl.value = ch.dataset.iso; upd(); });
    chipsEl.appendChild(ch);
    chips.push(ch);
  });
  // The same technician, or pick another
  if(curTech){
    box.querySelector('[data-keepword]').textContent = 'Keep the same technician (' + curName + ')';
  } else {
    box.querySelector('[data-keepwrap]').style.display = 'none';
    keep.checked = false;
  }
  const none = document.createElement('option'); none.value = ''; none.textContent = curTech ? 'Pick a technician' : 'No technician';
  techSel.appendChild(none);
  techs.forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name; techSel.appendChild(o); });
  techSel.value = curTech;
  const upd = ()=>{
    const v = dateEl.value;
    if(rq) rq.sync(v);
    go.textContent = v ? (v === from ? 'Same day' : 'Move to ' + short(v)) : 'Move';
    go.disabled = !v || v === from || !!(rq && !rq.valid());
    go.style.opacity = go.disabled ? '0.5' : '';
    chips.forEach(ch=>{ const on = ch.dataset.iso === v; ch.style.background = on ? 'var(--teal-pale)' : ''; ch.style.borderColor = on ? '#9CC5BF' : ''; });
    techSel.style.display = keep.checked ? 'none' : 'block';
  };
  dateEl.addEventListener('input', upd); dateEl.addEventListener('change', upd);
  box.addEventListener('weir-refill-change', upd);
  keep.addEventListener('change', ()=>{ if(!keep.checked && !techSel.value) techSel.value = curTech; upd(); });
  upd();
  box.querySelector('[data-cancel]').addEventListener('click', ()=> overlay.remove());
  go.addEventListener('click', ()=>{
    const iso = dateEl.value;
    if(!iso || iso === from) return;
    if(rq && !rq.valid()) return;
    const refillTo = rq ? rq.value() : undefined;
    const tech = keep.checked ? curTech : techSel.value;
    let moved = false;
    try{ moved = opts.onMove(iso, tech, refillTo) !== false; }catch(e){ console.warn('move failed', e); }
    overlay.remove();
    if(!moved){ showToast('Couldn\u2019t move that \u2014 try again'); return; }
    try{ if(opts.after) opts.after(); }catch(e){}
    showToast((opts.name || 'Moved') + ' moved to ' + nice(iso) + (refillTo ? ', Clean & refill ' + short(refillTo) : ''));
  });
}

// The names in a group, in a small card by the mouse (Nov 1). null hides it.
function groupNamesTip(anchor, g){
  let tip = document.getElementById('groupNamesTip');
  if(!anchor){ if(tip) tip.remove(); return; }
  if(!tip){ tip = document.createElement('div'); tip.id = 'groupNamesTip'; document.body.appendChild(tip); }
  const names = fgLiveIds(g).map(id => customers.find(c => c && c.id === id)).filter(Boolean)
    .map(c => displayName(c.name)).sort((a, b) => a.localeCompare(b, undefined, {sensitivity: 'base', numeric: true}));
  const MAX = 15;
  tip.style.cssText = 'position:fixed;z-index:100000;width:230px;background:#fff;border:1px solid var(--line);border-radius:12px;'
    + 'box-shadow:0 12px 30px rgba(14,74,77,.2);padding:10px 12px;font-size:13px;pointer-events:none;';
  tip.innerHTML = '';
  const head = document.createElement('div');
  head.style.cssText = 'font-size:11px;font-weight:700;letter-spacing:.05em;text-transform:uppercase;color:var(--muted);margin-bottom:6px;';
  head.textContent = (g.name || 'Group') + ' \u00b7 ' + names.length + (names.length === 1 ? ' customer' : ' customers');
  tip.appendChild(head);
  names.slice(0, MAX).forEach(nm=>{
    const d = document.createElement('div');
    d.style.cssText = 'padding:3px 0;border-top:1px solid #EEF3F2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;';
    d.textContent = nm;
    tip.appendChild(d);
  });
  if(names.length > MAX){
    const more = document.createElement('div');
    more.style.cssText = 'padding:4px 0 0;border-top:1px solid #EEF3F2;color:var(--muted);font-weight:600;';
    more.textContent = '+ ' + (names.length - MAX) + ' more';
    tip.appendChild(more);
  }
  // Under the count, kept on screen
  const r = anchor.getBoundingClientRect();
  const w = 230, h = tip.offsetHeight;
  let left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
  let top = r.bottom + 8;
  if(top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 8);
  tip.style.left = left + 'px'; tip.style.top = top + 'px';
}

function fcPickGroupForDay(iso, after){
  // Several at once, with a technician menu, in even columns (Oct 13)
  const nice = new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const all = filterGroups.filter(g => g && !g.solo && g.date !== iso)
    .slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base', numeric: true}));
  if(!all.length){ showToast(filterGroups.length ? 'Every group is on this day already' : 'Make a group first, on the Groups tab'); return; }
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:480px;width:100%;max-height:80vh;display:flex;flex-direction:column;text-align:left;';
  box.innerHTML = '<h3 style="font-size:15px;margin:0 0 4px;"></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px;">Tick the groups. Their customers go on this day with their technicians.</p>'
    + '<div data-techslot></div>'
    + '<div data-head></div>'
    + '<div data-list style="flex:1;overflow-y:auto;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-primary" data-go style="flex:1;">Add to this day</button><button type="button" class="btn btn-ghost" data-cancel style="width:auto;">Cancel</button></div>';
  box.querySelector('h3').textContent = 'Add groups to ' + nice;
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const COLS = 'display:grid;grid-template-columns:22px minmax(0,1fr) 110px 90px;gap:10px;align-items:center;';
  const head = box.querySelector('[data-head]');
  head.style.cssText = COLS + 'font-size:10.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;padding:10px 0 4px;';
  head.innerHTML = '<span></span><span>Group</span><span>Technician</span><span>Customers</span>';
  const listEl = box.querySelector('[data-list]');
  const go = box.querySelector('[data-go]');
  const picked = new Set();
  let tech = '';
  const techMenu = calTechMenu('', v => { tech = v; drawList(); });
  techMenu.style.cssText = 'width:100%;';
  box.querySelector('[data-techslot]').appendChild(techMenu);
  const updGo = ()=>{ go.textContent = picked.size > 1 ? 'Add ' + picked.size + ' groups to this day' : 'Add to this day'; };
  function drawList(){
    listEl.innerHTML = '';
    const shown = all.filter(g => !tech || String(g.technicianId || '') === String(tech));
    if(!shown.length) listEl.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:8px 2px;">No groups for this technician.</div>';
    shown.forEach(g=>{
      const row = document.createElement('label');
      row.style.cssText = COLS + 'padding:9px 2px;border-top:1px solid var(--line);font-size:13px;cursor:pointer;margin:0;text-transform:none;letter-spacing:0;font-weight:500;color:var(--ink);';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.style.cssText = 'width:auto;margin:0;';
      cb.checked = picked.has(g.id);
      cb.addEventListener('change', ()=>{ if(cb.checked) picked.add(g.id); else picked.delete(g.id); updGo(); });
      const cell = (text, css) => { const el = document.createElement('span'); el.className = 'pd-scroll-name'; el.style.cssText = 'min-width:0;overflow:hidden;white-space:nowrap;' + css; el.textContent = text; el.title = text; return el; };
      const n = fgLiveIds(g).length;
      row.appendChild(cb);
      row.appendChild(cell(g.name || 'Untitled group', 'font-weight:700;'));
      row.appendChild(cell(technicianNameById(g.technicianId) || 'No technician', 'font-size:12px;color:var(--muted);'));
      const countCell = cell(n + (n === 1 ? ' customer' : ' customers'), 'font-size:12px;color:var(--muted);');
      // Hover for who's in it (Nov 1): a small card with their names
      if(n){
        countCell.classList.remove('pd-scroll-name');
        countCell.title = '';
        countCell.style.cssText += 'justify-self:start;max-width:100%;text-decoration:underline dotted;text-underline-offset:3px;cursor:help;';
        countCell.addEventListener('mouseenter', ()=> groupNamesTip(countCell, g));
        countCell.addEventListener('mouseleave', ()=> groupNamesTip(null));
      }
      row.appendChild(countCell);
      listEl.appendChild(row);
    });
    setTimeout(()=> listEl.querySelectorAll('.pd-scroll-name').forEach(webMarqueeIfCut), 0);
    updGo();
  }
  drawList();
  box.querySelector('[data-cancel]').addEventListener('click', ()=> overlay.remove());
  go.addEventListener('click', ()=>{
    if(!picked.size){ showToast('Tick a group first'); return; }
    const chosen = filterGroups.filter(x => x && picked.has(x.id));
    overlay.remove();
    chosen.forEach(g => { g.date = iso; });
    // Their filter cleans already on the route go with them (Nov 2), until done
    const sched = lsGet('scheduledFilterCleans') || [];
    let moved = false;
    sched.forEach(sc=>{ if(sc && chosen.some(g => g.id === sc.groupId) && sc.status !== 'done' && sc.date !== iso){ sc.date = iso; moved = true; } });
    if(moved) lsSet('scheduledFilterCleans', sched);
    // Straight to the app (Nov 2): a group not sent yet goes with its technician
    let blocked = 0;
    chosen.forEach(g=>{
      if(g.finalized) return;
      if(filterGroupBlockers(g).length){ blocked++; return; }
      g.custHold = {};
      scheduleFilterGroup(g);
    });
    if(after) after();
    showToast((chosen.length === 1 ? (chosen[0].name || 'Group') + ' put on ' + nice : chosen.length + ' groups put on ' + nice)
      + (blocked ? ' \u2014 ' + blocked + (blocked === 1 ? ' needs' : ' need') + ' a technician before ' + (blocked === 1 ? 'it goes' : 'they go') + ' to the app' : ''));
  });
}

async function openFilterGroupEmail(){
  // The groups for the technician chosen at the top of the page (Oct 3)
  const usable = fgShownGroups().filter(g => (g.customerIds || []).length);
  if(!usable.length){
    showToast('No filter clean groups have customers in them yet');
    return;
  }

  const picked = new Set();

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,46,0.45);'
    + 'display:flex;align-items:center;justify-content:center;z-index:200;padding:18px;';

  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;border-radius:14px;padding:20px;max-width:520px;'
    + 'width:100%;max-height:82vh;overflow-y:auto;';

  const h2 = document.createElement('h2');
  h2.style.margin = '0 0 6px';
  h2.textContent = 'Email a filter clean group';
  card.appendChild(h2);

  const sub = document.createElement('p');
  sub.style.cssText = 'font-size:12.5px;color:var(--muted);margin:0 0 14px;';
  sub.textContent = 'Each customer gets one email with their own scheduled date. Anyone in '
    + 'several groups is told about all of their dates in a single message.';
  card.appendChild(sub);
  // Every customer across these groups, and whose groups they are
  const techSel = document.getElementById('filterGroupTech');
  const techName = techSel && techSel.value ? (techSel.options[techSel.selectedIndex] || {}).textContent : '';
  const total = document.createElement('div');
  total.style.cssText = 'font-size:13.5px;font-weight:700;color:var(--ink);margin:0 0 4px;';
  total.textContent = fgCountText(usable) + (techName ? ' \u00b7 ' + techName : '');
  card.appendChild(total);

  const count = document.createElement('div');
  count.style.cssText = 'font-size:12.5px;color:var(--muted);margin-bottom:10px;';
  card.appendChild(count);

  const updateCount = ()=>{
    const chosen = usable.filter(g => picked.has(g.id));
    const people = filterEmailRecipients(chosen);
    const multi = people.filter(p => p.dates.length > 1).length;
    count.textContent = people.length
      ? people.length + ' email' + (people.length === 1 ? '' : 's') + ' will go out'
        + (multi ? '  \u00b7  ' + multi + ' covering more than one date' : '')
      : 'No groups chosen yet';
  };
  updateCount();

  usable.forEach(g=>{
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 0;'
      + 'border-bottom:1px solid var(--line);font-size:13.5px;cursor:pointer;';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.style.margin = '0';
    cb.addEventListener('change', ()=>{
      if(cb.checked) picked.add(g.id); else picked.delete(g.id);
      updateCount();
    });
    row.appendChild(cb);

    const label = document.createElement('span');
    label.style.flex = '1';
    // Who will actually get one (Oct 3): has an email, and isn't paused
    const willGet = fgLiveIds(g)
      .map(id => customers.find(c => c.id === id))
      .filter(c => c && (c.email || '').trim()).length;
    label.innerHTML = '<strong>' + (g.name || 'Untitled group') + '</strong>'
      + '<br><span style="font-size:11.5px;color:var(--muted);">'
      + willGet + ' of ' + (g.customerIds || []).length
      + ' will be sent an email  \u00b7  '
      + filterGroupDateText(g) + '</span>';
    row.appendChild(label);

    card.appendChild(row);
  });

  const btnRow = document.createElement('div');
  btnRow.className = 'btn-row';
  btnRow.style.marginTop = '16px';

  const go = document.createElement('button');
  go.className = 'btn btn-primary';
  go.style.width = 'auto';
  go.textContent = 'Send emails';

  const edit = document.createElement('button');
  edit.className = 'btn btn-ghost';
  edit.style.width = 'auto';
  edit.textContent = 'Edit email';

  // What a filter clean costs, by filter style (Nov 6)
  const prices = document.createElement('button');
  prices.className = 'btn btn-ghost';
  prices.style.width = 'auto';
  prices.textContent = 'Filter prices';
  prices.title = 'Set what a filter clean costs. Choose a price, then pick the filter styles it covers. '
    + 'The price goes in each customer\u2019s filter clean email.';

  const cancel = document.createElement('button');
  cancel.className = 'btn btn-ghost';
  cancel.style.width = 'auto';
  cancel.textContent = 'Cancel';

  btnRow.appendChild(go);
  btnRow.appendChild(edit);
  btnRow.appendChild(prices);
  btnRow.appendChild(cancel);
  card.appendChild(btnRow);
  overlay.appendChild(card);
  document.body.appendChild(overlay);

  const close = ()=>{ if(overlay.parentNode) document.body.removeChild(overlay); };
  cancel.addEventListener('click', close);
  edit.addEventListener('click', ()=> openFilterEmailEditor());
  prices.addEventListener('click', ()=> openFilterPrices());

  go.addEventListener('click', async ()=>{
    const chosen = usable.filter(g => picked.has(g.id));
    if(!chosen.length){ showToast('Choose at least one group first'); return; }

    const people = filterEmailRecipients(chosen);
    if(!people.length){ showToast('Nobody in those groups has an email on file'); return; }

    go.disabled = true;
    go.textContent = 'Sending\u2026';

    const t = loadFilterEmail();
    const prices = loadFilterPrices();
    let sent = 0, failed = 0;

    for(const p of people){
      const price = filterPriceFor(p.customer, prices);
      const subject = fillFilterEmail(t.subject, p.dates, price);
      const body = fillFilterEmail(t.body, p.dates, price);
      const ok = await sendCustomerEmail(customerEmailTo(p.customer), subject, body, p.customer, 'Filter clean email');
      if(ok) sent++; else failed++;
    }

    close();
    showToast(sent + ' email' + (sent === 1 ? '' : 's') + ' sent'
      + (failed ? '  \u00b7  ' + failed + ' failed' : ''));
  });
}

function saveWorkOrders(){
  lsSet('workOrders', workOrders);
}

function recalcWorkOrderTotal(){
  const total = currentLineItems.reduce((sum, item)=>{
    const qty = parseFloat(item.qty) || 0;
    const price = parseFloat(item.price) || 0;
    return sum + (qty * price);
  }, 0);
  document.getElementById('wcTotal').textContent = '$' + total.toFixed(2);
  return total;
}

function renderLineItems(){
  const container = document.getElementById('wcLineItems');
  container.innerHTML = '';
  currentLineItems.forEach((item, i)=>{
    const row = document.createElement('div');
    row.className = 'fountain-row';
    // The product's description, under the line (Nov 1)
    // Editable on this quote or work order only (Nov 1): click it to change
    // the wording; Products & Services keeps its own. Emptied: no description.
    const detailLine = document.createElement('div');
    detailLine.className = 'line-detail';
    detailLine.style.cssText = 'display:' + (item.detail ? 'block' : 'none') + ';position:relative;margin:-4px 44px 10px 0;';
    const detailBox = document.createElement('textarea');
    detailBox.rows = 1;
    detailBox.value = item.detail || '';
    detailBox.title = 'Click to edit this line\u2019s description';
    detailBox.style.cssText = 'display:block;width:100%;box-sizing:border-box;resize:none;overflow:hidden;font:inherit;font-size:14px;line-height:1.45;'
      + 'color:var(--muted);background:transparent;border:1px solid transparent;border-radius:8px;padding:5px 30px 5px 6px;margin:0;min-height:0;cursor:text;transition:border-color .15s,background .15s;';
    const detailPen = document.createElement('span');
    detailPen.innerHTML = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
    detailPen.style.cssText = 'position:absolute;right:8px;top:7px;color:#9AB0AD;pointer-events:none;';
    detailLine.appendChild(detailBox);
    detailLine.appendChild(detailPen);
    const fitDetail = ()=>{ detailBox.style.height = 'auto'; detailBox.style.height = detailBox.scrollHeight + 2 + 'px'; };
    const detailLook = on=>{
      detailBox.style.background = on ? '#fff' : 'transparent';
      detailBox.style.borderColor = on ? 'var(--teal-deep)' : 'transparent';
      detailBox.style.color = on ? 'var(--ink)' : 'var(--muted)';
      detailBox.style.boxShadow = on ? '0 0 0 3px rgba(15,118,110,.12)' : 'none';
      detailPen.style.color = on ? 'var(--teal-deep)' : '#9AB0AD';
    };
    detailBox.addEventListener('mouseenter', ()=>{ if(document.activeElement !== detailBox) detailBox.style.borderColor = 'var(--line)'; });
    detailBox.addEventListener('mouseleave', ()=>{ if(document.activeElement !== detailBox) detailBox.style.borderColor = 'transparent'; });
    detailBox.addEventListener('focus', ()=> detailLook(true));
    detailBox.addEventListener('input', ()=>{
      const v = detailBox.value;
      if(v.trim()) item.detail = v; else delete item.detail;
      fitDetail();
    });
    detailBox.addEventListener('blur', ()=>{
      detailLook(false);
      if(!String(item.detail || '').trim()){ delete item.detail; detailLine.style.display = 'none'; }
    });
    setTimeout(fitDetail, 0);

    const descInput = document.createElement('input');
    descInput.value = item.description;
    descInput.placeholder = 'Item';   // was "Description" (Nov 1)
    descInput.style.cssText = 'width:100%;min-width:0;';
    descInput.setAttribute('autocomplete', 'weir-line-item');   // not the browser's saved entries
    // Our own list of matches under the box (Oct 15): the browser's own list
    // (a datalist) shows nothing on phones, so typing there suggested nothing
    const descWrap = document.createElement('div');
    descWrap.style.cssText = 'position:relative;flex:1 1 auto;min-width:0;display:flex;';   // all the room Qty and Price leave (Nov 1)
    const suggest = document.createElement('div');
    suggest.style.cssText = 'display:none;position:absolute;left:0;right:0;top:100%;z-index:45;background:#fff;'
      + 'border:1px solid var(--line);border-radius:10px;margin-top:4px;box-shadow:0 4px 14px rgba(15,46,46,0.14);'
      + 'max-height:240px;overflow-y:auto;';
    descWrap.appendChild(descInput);
    descWrap.appendChild(suggest);
    // Not in Products & Services (Nov 1): a button on the right of the box
    // opens Add line item with the line's name and price filled in
    const addPs = document.createElement('button');
    addPs.type = 'button';
    addPs.className = 'line-add-ps';
    addPs.innerHTML = '<span style="font-size:14px;line-height:1;margin-right:4px;">+</span>Add to Products &amp; Services';
    // Under the line rather than inside the box (Dec 7): sitting on top of the
    // description hid the name being typed and the quantity beside it
    addPs.style.cssText = 'display:none;align-items:center;padding:5px 10px;border-radius:999px;'
      + 'border:1.5px solid #9CC5BF;background:var(--teal-pale);color:var(--teal-deep);font-size:12px;font-weight:700;cursor:pointer;white-space:nowrap;width:auto;margin:0;';
    const psLine = document.createElement('div');
    psLine.style.cssText = 'display:none;margin:-4px 44px 8px 0;';
    psLine.appendChild(addPs);
    const psHas = v => (productsServices || []).some(p => p && String(p.name || '').trim().toLowerCase() === v);
    const drawAddPs = ()=>{
      const v = descInput.value.trim().toLowerCase();
      const show = !!v && !psHas(v);
      addPs.style.display = show ? 'inline-flex' : 'none';
      psLine.style.display = show ? 'block' : 'none';
    };
    addPs.addEventListener('mousedown', e => e.preventDefault());
    addPs.addEventListener('click', e=>{
      e.preventDefault(); e.stopPropagation();
      openProductServiceModal({name: descInput.value.trim(), price: item.price, detail: item.detail, onSaved: saved=>{
        // What was typed in the window lands on the line (Dec 7): the name, and
        // the price, since a price put in there was meant for this line. A price
        // left empty leaves whatever the line already had.
        if(saved.name !== descInput.value){
          const keepPrice = item.price, keepDetail = item.detail;
          descInput.value = saved.name;
          descInput.dispatchEvent(new Event('input', {bubbles: true}));
          if(keepPrice !== '' && keepPrice !== undefined){ item.price = keepPrice; priceInput.value = keepPrice; }
          if(keepDetail){ item.detail = keepDetail; detailBox.value = keepDetail; detailLine.style.display = 'block'; fitDetail(); }
        }
        const given = String(saved.price === undefined || saved.price === null ? '' : saved.price).trim();
        if(given !== ''){
          item.price = given;
          priceInput.value = given;
        }
        if(saved.detail && !String(item.detail || '').trim()){
          item.detail = saved.detail;
          detailBox.value = saved.detail;
          detailLine.style.display = 'block';
          fitDetail();
        }
        recalcWorkOrderTotal();
        drawAddPs();
      }});
    });
    descInput.addEventListener('input', drawAddPs);
    setTimeout(drawAddPs, 0);
    const hideSuggest = ()=>{ suggest.style.display = 'none'; suggest.innerHTML = ''; };
    const showSuggest = ()=>{
      const t = descInput.value.trim().toLowerCase();
      if(!t){ hideSuggest(); return; }
      const named = (productsServices || []).filter(p => p && p.name && String(p.name).toLowerCase().includes(t));
      // Ones starting with what's typed first, then the rest, each A to Z
      named.sort((a, b)=>{
        const as = String(a.name).toLowerCase().startsWith(t) ? 0 : 1, bs = String(b.name).toLowerCase().startsWith(t) ? 0 : 1;
        return as - bs || String(a.name).localeCompare(String(b.name));
      });
      const matches = named.filter(p => String(p.name) !== descInput.value).slice(0, 8);
      suggest.innerHTML = '';
      if(!matches.length){ hideSuggest(); return; }
      matches.forEach(p=>{
        const opt = document.createElement('div');
        opt.style.cssText = 'display:flex;align-items:center;gap:10px;padding:10px 12px;font-size:13.5px;cursor:pointer;border-bottom:1px solid var(--line);';
        const nm = document.createElement('span');
        nm.style.cssText = 'flex:1;min-width:0;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
        nm.textContent = p.name;
        opt.appendChild(nm);
        if(p.price !== undefined && p.price !== null && p.price !== ''){
          const pr = document.createElement('span');
          pr.style.cssText = "flex-shrink:0;font-size:12.5px;color:var(--muted);font-family:'JetBrains Mono',monospace;";
          pr.textContent = '$' + (Number(p.price) || 0).toFixed(2);
          opt.appendChild(pr);
        }
        opt.addEventListener('mouseenter', ()=>{ opt.style.background = 'var(--teal-pale)'; });
        opt.addEventListener('mouseleave', ()=>{ opt.style.background = ''; });
        opt.addEventListener('mousedown', e=>{
          e.preventDefault();
          descInput.value = p.name;
          descInput.dispatchEvent(new Event('input', {bubbles: true}));
          hideSuggest();
        });
        suggest.appendChild(opt);
      });
      suggest.style.display = 'block';
    };
    descInput.addEventListener('focus', showSuggest);
    descInput.addEventListener('input', showSuggest);
    descInput.addEventListener('blur', ()=> setTimeout(hideSuggest, 150));
    descInput.addEventListener('input', ()=>{
      item.description = descInput.value;
      // Anything entered starts with a quantity of one
      if(descInput.value.trim() && (item.qty === '' || item.qty === undefined || item.qty === null
         || parseFloat(item.qty) === 0)){
        item.qty = 1;
        qtyInput.value = 1;
      }
      // Choosing a product or service puts its price in, replacing whatever the
      // previous item left there
      const match = productsServices.find(p => p.name === descInput.value);
      if(match){
        item.price = match.price === undefined || match.price === null ? '' : match.price;
        priceInput.value = item.price;
      }
      // Its description from Products & Services goes with the line (Nov 1):
      // on the form, the quote or work order, and what the customer gets
      const det = match && String(match.description || '').trim();
      if(det) item.detail = det; else delete item.detail;
      detailBox.value = item.detail || '';
      detailLine.style.display = item.detail ? 'block' : 'none';
      fitDetail();
      recalcWorkOrderTotal();
    });

    const qtyInput = document.createElement('input');
    qtyInput.type = 'number';
    qtyInput.step = 'any';
    qtyInput.value = item.qty;
    qtyInput.placeholder = 'Qty';
    // Qty and Price the same narrow width (Nov 1)
    qtyInput.style.cssText = 'flex:0 0 96px;width:96px;min-width:0;';
    qtyInput.addEventListener('input', ()=>{
      item.qty = qtyInput.value;
      recalcWorkOrderTotal();
    });

    // The price box shows a $ in front; the box itself still holds just the
    // number, so totals work as before
    const priceWrap = document.createElement('div');
    priceWrap.style.cssText = 'position:relative;flex:0 0 96px;width:96px;min-width:0;display:flex;';
    const dollar = document.createElement('span');
    dollar.textContent = '$';
    dollar.style.cssText = 'position:absolute;left:11px;top:50%;transform:translateY(-50%);'
      + 'color:var(--muted);font-size:14px;pointer-events:none;';
    const priceInput = document.createElement('input');
    priceInput.type = 'number';
    priceInput.step = 'any';
    priceInput.value = item.price;
    priceInput.placeholder = 'Price';
    priceInput.style.cssText = 'flex:1;width:100%;min-width:0;padding-left:24px;';
    priceWrap.appendChild(dollar);
    priceWrap.appendChild(priceInput);
    priceInput.addEventListener('input', ()=>{
      item.price = priceInput.value;
      recalcWorkOrderTotal();
    });

    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-ghost fountain-remove';
    // The same bin as everywhere else, since this takes the line away (Dec 7)
    removeBtn.title = 'Remove this line';
    removeBtn.setAttribute('aria-label', 'Remove this line');
    removeBtn.innerHTML = WEIR_BIN_SVG;
    removeBtn.addEventListener('click', ()=>{
      currentLineItems.splice(i, 1);
      renderLineItems();
      recalcWorkOrderTotal();
    });

    row.appendChild(descWrap);
    row.appendChild(qtyInput);
    row.appendChild(priceWrap);
    row.appendChild(removeBtn);
    container.appendChild(row);
    container.appendChild(psLine);
    container.appendChild(detailLine);
  });

  if(!document.getElementById('wcProductSuggestions')){
    const datalist = document.createElement('datalist');
    datalist.id = 'wcProductSuggestions';
    document.body.appendChild(datalist);
  }
  const datalist = document.getElementById('wcProductSuggestions');
  datalist.innerHTML = '';
  productsServices.forEach(p=>{
    if(p.name){
      const opt = document.createElement('option');
      opt.value = p.name;
      datalist.appendChild(opt);
    }
  });
}

// + Filter clean (Oct 3): a "Filter clean" line item, priced from Products and
// Services when it's there. On the phone, a work order with one gets the
// Replacements button, as a filter clean does.
function isFilterCleanItem(li){ return !!li && (li.filterClean === true || /^\s*filter clean\s*$/i.test(String(li.description || ''))); }

// Every filter clean in Products and Services ("520 Filter clean", "Filter clean
// 420"…): with more than one, a window to choose how many of each (Oct 3)
function filterCleanProducts(){
  return (productsServices || []).filter(x => x && /filter\s*clean/i.test(String(x.name || '')));
}

function addFilterCleanLines(picks){
  picks.forEach(({product, count})=>{
    for(let i = 0; i < count; i++){
      const item = {description: product ? product.name : 'Filter clean', qty: 1,
        price: product && product.price != null && product.price !== '' ? String(product.price) : '', filterClean: true};
      const blank = currentLineItems.findIndex(li => !String(li.description || '').trim() && !String(li.price || '').trim());
      if(blank !== -1) currentLineItems[blank] = item; else currentLineItems.push(item);
    }
  });
  renderLineItems();
}

// Emptying the form leaves the kind of record alone by default. Finishing a
// work order used to put it back to Quote, which threw you onto the quote tab
// when you were most likely to be writing another work order.
function resetWorkOrderForm(backToQuote){
  if(typeof wcEditSeries !== 'undefined' && wcEditSeries && wcEditSeries.kind === 'wo') wcEditSeries = null;
  try{ if(typeof renderEditDates === 'function') renderEditDates(); }catch(e){}
  const qn = document.getElementById('wcQuoteName');
  if(qn) qn.value = '';
  const qx = document.getElementById('wcExpiresDays');
  if(qx) qx.value = String(QUOTE_ANSWER_DAYS || 30);
  // A new work order starts with the ticks as last chosen (Oct 3)
  applyWcTicks('wo');
  const heading = document.getElementById('wcFormHeading');
  if(heading){
    heading.textContent = '';
    heading.style.display = 'none';
  }
  wcSelectedCustomerIds = [];
  renderWcCustomerChips();
  const cs = document.getElementById('wcCustomerSearch');
  if(cs) cs.value = '';
  currentLineItems = [];
  renderLineItems();
  document.getElementById('wcNotes').value = '';
  if(backToQuote === true) document.getElementById('wcType').value = 'Quote';
  const d = document.getElementById('wcDate');
  if(d) d.value = '';        // set by hand each time (Oct 21)
  try{ clearNeeds(document.getElementById('wcQuotesSection')); }catch(e){}
  if(rpWo) rpWo.reset();
  setPickedTechIds(document.getElementById('wcTechnician'), []);
  const r = document.getElementById('wcRepeat');
  if(r) r.value = 'none';
  const cr = document.getElementById('wcCustomRepeat');
  if(cr) cr.style.display = 'none';
  const uw = document.getElementById('wcRepeatUntilWrap');
  if(uw) uw.style.display = 'none';
  const cu = document.getElementById('wcCustomUnit'), ce = document.getElementById('wcCustomEvery');
  if(cu && ce){ cu.value = 'weeks'; ce.value = '6'; ce.max = '52'; }
  const ue = document.getElementById('wcRepeatUntil');
  if(ue) ue.value = '';
  populateWorkOrderTechnicians();
  applyWorkOrderType();
  recalcWorkOrderTotal();
}

function renderWorkOrderHistory(){
  // Anything past its 30 days moves here as Expired first
  if(typeof expireOldQuotes === 'function') expireOldQuotes();
  const container = document.getElementById('wcHistoryList');
  const countEl = document.getElementById('wcHistoryCount');

  if(workOrders.length === 0){
    countEl.textContent = '';
    container.innerHTML = emptyState('Nothing sent yet — estimates and work orders you send will show up here.');
    return;
  }

  // Only the kind being looked at: quotes on the Quote history, work orders on
  // the Work Order history
  const kindNow = document.getElementById('wcType').value === 'Work Order' ? 'Work Order' : 'Quote';
  // Narrow to one customer's records when searching
  const term = wcHistorySearchTerm.trim().toLowerCase();
  // The date box: only that day (the date on it, or when it was made)
  const onDay = (document.getElementById('wcHistoryDate') || {}).value || '';
  const visible = workOrders.filter(wo => (wo.type === 'Work Order' ? 'Work Order' : 'Quote') === kindNow)
    // Open quotes are in Current; History holds the approved (closed) ones
    .filter(wo => kindNow !== 'Quote' || wo.closed)
    // The Approved / Denied menu (closed before either existed counts as approved)
    .filter(wo=>{
      const want = (document.getElementById('wcHistoryOutcome') || {}).value || '';
      if(!want) return true;
      if(want === 'expired') return !!wo.expired;
      if(want === 'denied') return !!wo.denied && !wo.expired;
      return !wo.denied && !wo.expired;
    })
    .filter(wo=>{
    if(onDay){
      const made = wo.createdAt ? new Date(new Date(wo.createdAt).getTime() - new Date(wo.createdAt).getTimezoneOffset() * 60000).toISOString().slice(0, 10) : '';
      if(wo.date !== onDay && made !== onDay) return false;
    }
    if(!term) return true;
    const cust = customers.find(c => c.id === wo.customerId);
    if(!cust) return false;
    return [cust.name, cust.address, cust.phone, cust.email]
      .filter(Boolean).join(' ').toLowerCase().includes(term);
  });

  countEl.textContent = term
    ? visible.length + ' of ' + workOrders.length
    : workOrders.length + ' sent';

  if(visible.length === 0){
    container.innerHTML = emptyState('No records match "' + wcHistorySearchTerm.trim() + '".');
    return;
  }

  container.innerHTML = '';
  const histKey = 'history:' + kindNow;
  const allHist = visible.slice().sort((a,b)=> b.createdAt.localeCompare(a.createdAt));
  // Ten a page
  const histPages = Math.max(1, Math.ceil(allHist.length / CUSTOM_PER_PAGE));
  wcHistoryPage = Math.min(histPages, Math.max(1, wcHistoryPage));
  const sortedHist = allHist.slice((wcHistoryPage - 1) * CUSTOM_PER_PAGE, wcHistoryPage * CUSTOM_PER_PAGE);
  container.appendChild(selectionBar(histKey, sortedHist.map(w => w.id), kindNow === 'Quote' ? 'estimate' : 'work order', ids=>{
    const set = new Set(ids);
    workOrders = workOrders.filter(x => !set.has(x.id));
    saveWorkOrders();
    // Their scheduled visits go too
    lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !set.has(j.workOrderId)));
    if(editingId) renderCustomerWorkOrders(editingId);
  }, renderWorkOrderHistory, histPages > 1 ? buildListPager(wcHistoryPage, histPages, allHist.length, pg => { wcHistoryPage = pg; renderWorkOrderHistory(); }, '') : null, true));
  sortedHist
    .forEach(wo=>{
      const customer = customers.find(c => c.id === wo.customerId);
      const row = document.createElement('div');
      row.className = 'cust-row wc-row';
      const dateStr = new Date(wo.createdAt).toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'});
      row.innerHTML = `<div><div class="cust-name">${kindLabel(wo.type)} — ${customer ? displayName(customer.name) : 'Unknown customer'}</div><div class="cust-meta">${dateStr} · $${wo.total.toFixed(2)}</div></div>`;
      addQuoteMessagePill(row.querySelector('.cust-meta'), wo);
      if((wo.type || 'Quote') === 'Quote'){
        // A quote: the customer and the quote's name (no "Quote —"), then a
        // bold APPROVED (green) or DECLINED (red) tag, the height of the buttons
        const nameLine = row.querySelector('.cust-name');
        nameLine.textContent = (customer ? displayName(customer.name) : 'Unknown customer') + (wo.name ? ' \u2014 ' + wo.name : '');
        const line = document.createElement('div');
        line.style.cssText = 'display:flex;align-items:center;gap:12px;min-width:0;';
        nameLine.parentNode.insertBefore(line, nameLine);
        line.appendChild(nameLine);
        const declined = !!wo.denied;
        const expired = !!wo.expired;
        const tag = document.createElement('span');
        tag.textContent = expired ? 'EXPIRED' : (declined ? 'DECLINED' : 'APPROVED');
        // One fixed width for both, the word centred in it
        tag.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;height:28px;width:100px;padding:0;border-radius:7px;'
          + 'font-size:12px;font-weight:800;letter-spacing:.06em;color:#fff;flex-shrink:0;'
          + 'background:' + (expired ? '#8A9795' : (declined ? '#B8492E' : '#2E8B57')) + ';';
        // Placed with the buttons (below), so it doesn't move with the name's length
        row._statusTag = tag;
      }
      const histTick = selectionTick(histKey, wo.id, renderWorkOrderHistory);
      if(!histTick && (wo.type || 'Quote') === 'Quote'){
        // A quote's row shows the email the customer got
        row.style.cursor = 'pointer';
        row.addEventListener('click', e=>{ if(e.target.closest('button')) return; showSentQuoteEmail(wo); });
      }
      if(histTick){
        const wrap = document.createElement('div');
        wrap.style.cssText = 'display:flex;align-items:center;min-width:0;';
        wrap.appendChild(histTick);
        wrap.appendChild(row.firstElementChild);
        row.insertBefore(wrap, row.firstChild);
        row.style.cursor = 'pointer';
        row.addEventListener('click', e=>{ if(e.target.closest('button')) return; toggleSelected(histKey, wo.id, renderWorkOrderHistory); });
      }

      const rightWrap = document.createElement('div');
      rightWrap.style.cssText = 'display:flex;align-items:center;gap:8px;flex-shrink:0;';
      // APPROVED / DECLINED, just left of Convert to work order
      if(row._statusTag) rightWrap.appendChild(row._statusTag);

      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'btn btn-ghost';
      editBtn.style.cssText = 'width:auto;padding:6px 10px;font-size:12px;';
      editBtn.textContent = 'Edit & resend';
      editBtn.addEventListener('click', ()=> loadWorkOrderIntoForm(wo));
      if((wo.type || 'Quote') === 'Quote'){
        const toWO = document.createElement('button');
        toWO.type = 'button';
        toWO.className = 'btn btn-ghost';
        toWO.style.cssText = editBtn.style.cssText;
        toWO.textContent = 'Convert to work order';
        toWO.title = 'Start a work order with this estimate\u2019s customer and items';
        toWO.addEventListener('click', e=>{ e.stopPropagation(); convertQuoteToWorkOrder(wo); });
        rightWrap.appendChild(toWO);
      }
      rightWrap.appendChild(editBtn);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-ghost';
      delBtn.style.cssText = 'width:auto;padding:6px 10px;font-size:12px;color:var(--rust);border-color:#EFC9BC;';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Delete this ' + kindLabel(wo.type || 'record').toLowerCase() +
          ' for ' + (customer ? customer.name : 'this customer') + '? This cannot be undone.');
        if(!ok) return;
        workOrders = workOrders.filter(x => x.id !== wo.id);
        saveWorkOrders();
        // Its scheduled visits always go too, whatever it's marked as; a work
        // order saved without "finalized" used to leave them on the routes
        lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => j.workOrderId !== wo.id));
        renderWorkOrderHistory();
        if(editingId) renderCustomerWorkOrders(editingId);
        showToast('Record deleted');
      });
      rightWrap.appendChild(delBtn);

      row.appendChild(rightWrap);
      container.appendChild(row);
    });
}

function listSel(key){ return listSelections[key] || (listSelections[key] = {on: false, ids: new Set()}); }

function selectionBar(key, visibleIds, noun, onDelete, redraw, pager, onLeft, extras){
  const st = listSel(key);
  st.order = visibleIds.slice();     // the rows in order, for Shift-click ranges
  // Anything no longer on the list isn't selected any more
  st.ids.forEach(id => { if(visibleIds.indexOf(id) === -1) st.ids.delete(id); });
  // Three parts on one row: nothing on the left, the page arrows in the middle
  // (when there's more than one page), Select and the rest on the right
  const row = document.createElement('div');
  row.style.cssText = 'display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:8px;margin:0 0 6px;';
  // Select and the rest go far right everywhere, the WorkCenter's lists too
  // (Tyrus, Oct 2; they used to sit far left there)
  onLeft = false;
  const bar = document.createElement('div');
  bar.style.cssText = 'display:flex;align-items:center;justify-content:' + (onLeft ? 'flex-start' : 'flex-end') + ';gap:8px;flex-wrap:wrap;';
  const mid = document.createElement('div');
  if(pager){ pager.style.padding = '0'; mid.appendChild(pager); }
  row.appendChild(onLeft ? bar : document.createElement('div'));
  row.appendChild(mid);
  row.appendChild(onLeft ? document.createElement('div') : bar);
  const b = (text, extra) => {
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'btn btn-ghost';
    x.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;' + (extra || '');
    x.textContent = text;
    return x;
  };
  if(!st.on){
    const sel = b('Select multiple');
    sel.title = 'Choose several to delete at once';
    sel.addEventListener('click', ()=>{ st.on = true; redraw(); });
    bar.appendChild(sel);
    return row;
  }
  // Select all, or Unselect all once everything shown is ticked (Oct 20)
  const allOn = visibleIds.length && visibleIds.every(id => st.ids.has(id));
  const all = b(allOn ? 'Unselect all' : 'Select all');
  all.addEventListener('click', ()=>{ visibleIds.forEach(id => { if(allOn) st.ids.delete(id); else st.ids.add(id); }); redraw(); });
  // Words, not the bin (Oct 3): this one deletes everything ticked
  const del = b('Delete selected' + (st.ids.size ? ' (' + st.ids.size + ')' : ''), 'color:var(--rust);border-color:#EFC9BC;');
  del.disabled = !st.ids.size;
  if(!st.ids.size) del.style.opacity = '0.5';
  del.addEventListener('click', async ()=>{
    const ids = Array.from(st.ids);
    if(!ids.length) return;
    const ok = await confirmDialog('Delete ' + ids.length + ' ' + noun + (ids.length === 1 ? '' : 's') + '? This cannot be undone.',
      'Delete ' + ids.length);
    if(!ok) return;
    await onDelete(ids);
    st.ids.clear(); st.on = false;
    redraw();
    showToast('Deleted ' + ids.length);
  });
  const done = b('Done');
  done.addEventListener('click', ()=>{ st.on = false; st.ids.clear(); redraw(); });
  bar.appendChild(all);
  // Anything else a list does with what's ticked, before Delete (Oct 3)
  (extras || []).forEach(x=>{
    const e = b(x.label + (st.ids.size ? ' (' + st.ids.size + ')' : ''));
    e.disabled = !st.ids.size;
    if(!st.ids.size) e.style.opacity = '0.5';
    e.addEventListener('click', async ()=>{
      const ids = Array.from(st.ids);
      if(!ids.length) return;
      await x.run(ids);
      st.ids.clear(); st.on = false;
      redraw();
    });
    bar.appendChild(e);
  });
  bar.appendChild(del); bar.appendChild(done);
  return row;
}

// The tick at the start of a row while selecting (null when not selecting)
function selectionTick(key, id, redraw){
  const st = listSel(key);
  if(!st.on) return null;
  const tick = document.createElement('input');
  tick.type = 'checkbox';
  tick.dataset.selTick = '1';      // ranges handled by Select multiple itself
  tick.checked = st.ids.has(id);
  tick.style.cssText = 'margin:0 10px 0 0;flex-shrink:0;width:18px;height:18px;cursor:pointer;';
  tick.addEventListener('click', e=>{
    e.stopPropagation();
    if(!pickRange(st, id)){ if(tick.checked) st.ids.add(id); else st.ids.delete(id); }
    st.anchor = id;
    redraw();
  });
  return tick;
}

function toggleSelected(key, id, redraw){
  const st = listSel(key);
  if(!pickRange(st, id)){
    if(st.ids.has(id)) st.ids.delete(id); else st.ids.add(id);
  }
  st.anchor = id;
  redraw();
}

function pickRange(st, id){
  if(!selShiftHeld || st.anchor == null || !Array.isArray(st.order)) return false;
  const a = st.order.indexOf(st.anchor), b = st.order.indexOf(id);
  if(a === -1 || b === -1) return false;
  st.order.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x => st.ids.add(x));
  return true;
}
