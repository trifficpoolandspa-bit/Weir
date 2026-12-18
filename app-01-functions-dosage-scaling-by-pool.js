// app-01-functions-dosage-scaling-by-pool.js
// Part 1 of 8 of the phone app's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

// The volume for the body of water being serviced, or null when it is unknown.
// Unknown must never be treated as zero, which would silently wipe every dose.
function bodyVolumeGallons(customer, type, fountainId){
  if(!customer) return null;

  let raw = null;
  if(type === 'spa') raw = customer.spaGallons;
  else if(type === 'fountain'){
    const f = (customer.fountains || []).find(x => x.id === fountainId);
    raw = f ? f.gallons : null;
  } else raw = customer.poolGallons;

  const n = parseFloat(raw);
  return (isFinite(n) && n > 0) ? n : null;
}

// Sensible precision for the product being measured. Tabs are objects you drop
// in, so halves at best; liquids can be finer.
function roundDose(amount, doseKey, lists){
  const def = ((lists && lists.dosages) || []).find(d => d.key === doseKey) || {};
  const unit = (def.unit || '').toLowerCase();

  // Anything counted out by hand — tabs, sticks, pucks — has to be a whole
  // number. Nobody is breaking a tab in half at the side of a pool, and
  // rounding the pool size instead does not help: 3 tabs per 10,000 gallons
  // on a 15,000 gallon pool is still 4.5.
  if(unit === 'count' || /tab|stick|puck/i.test(def.label || '')){
    const whole = Math.round(amount);
    // A matching rule that works out under half a tab should still put one in,
    // rather than silently telling the technician to add nothing
    return String(amount > 0 ? Math.max(1, whole) : 0);
  }
  if(amount >= 10) return String(Math.round(amount));
  if(amount >= 1)  return String(Math.round(amount * 10) / 10);
  return String(Math.round(amount * 100) / 100);
}

// What a rule's amount becomes for this body of water
function scaledDoseAmount(rule, lists, customer, type, fountainId){
  const base = parseFloat(rule.amount);
  if(!isFinite(base)) return String(rule.amount);
  if(!rule.scaleByVolume) return String(rule.amount);

  const gallons = bodyVolumeGallons(customer, type, fountainId);
  // No volume on file — use the amount as written rather than guessing
  if(gallons === null) return String(rule.amount);

  return roundDose(base * (gallons / DOSE_REFERENCE_GALLONS), rule.doseKey, lists);
}

function loadChemConfig(){
  const stored = lsGet('chemConfig');
  const cfg = !stored
    ? JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG))
    : {
        pool: stored.pool || JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG.pool)),
        spa: stored.spa || JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG.spa)),
        fountain: stored.fountain || JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG.fountain))
      };
  let migrated = false;
  ['pool','spa','fountain'].forEach(t=>{
    (cfg[t].dosages || []).forEach(d=>{
      if(d.key === 'acid' && d.unit === 'oz'){
        d.unit = 'gal';
        migrated = true;
      }
    });
    ['chemicals','dosages'].forEach(listKey=>{
      (cfg[t][listKey] || []).forEach(item=>{
        if(!Array.isArray(item.buttons)){
          item.buttons = (DEFAULT_BUTTON_SETS[item.key] || []).slice();
          migrated = true;
        }
        // A setup saved before Free chlorine gained its 2 keeps the old six.
        // Put the missing one back, but only where nobody has rearranged them.
        if(item.key === 'chlorine' && Array.isArray(item.buttons)){
          const values = item.buttons.map(b => Number(btnValue(b)));
          const old = [0, 1, 3, 5, 7.5, 10];
          if(values.length === old.length && old.every((v, i) => values[i] === v)){
            const like = item.buttons[1];
            const two = (like && typeof like === 'object') ? {v: 2, c: like.c} : 2;
            item.buttons = item.buttons.slice(0, 2).concat([two], item.buttons.slice(2));
            migrated = true;
          }
        }
      });
    });
  });
  if(migrated) lsSet('chemConfig', cfg);
  // Only ever shown, never saved: the stored lists keep their year-round rules
  applyTodaysSeason(cfg);
  return cfg;
}

function seasonCovers(season, md){
  const a = season.start, b = season.end;
  return a <= b ? (md >= a && md <= b) : (md >= a || md <= b);   // Nov to Feb runs over New Year
}

function seasonForDate(dateStr){
  const saved = lsGet('chemSeasons');
  const seasons = Array.isArray(saved) ? saved.filter(x => x && x.start && x.end) : [];
  const md = String(dateStr || '').slice(5, 10);
  return seasons.find(s => seasonCovers(s, md)) || null;
}

function applyTodaysSeason(cfg){
  const season = seasonForDate(todayDateStr());
  if(!season || !season.lists) return cfg;
  // A season with its own whole setup (Sept 29 on): its chemicals and
  // dosages, labels, units, rules and buttons replace year-round's
  const own = ['pool', 'spa', 'fountain'].filter(t => season.lists[t] && Array.isArray(season.lists[t].chemicals));
  if(own.length){
    own.forEach(t=>{
      cfg[t] = JSON.parse(JSON.stringify(season.lists[t]));
      ['chemicals', 'dosages'].forEach(k => (cfg[t][k] || []).forEach(item=>{
        if(item && !Array.isArray(item.buttons)) item.buttons = (DEFAULT_BUTTON_SETS[item.key] || []).slice();
      }));
    });
    return cfg;
  }
  // Seasons saved earlier: year-round with their rules and buttons laid over
  ['pool', 'spa', 'fountain'].forEach(t=>{
    ['chemicals', 'dosages'].forEach(list=>{
      const own = (season.lists[t] && season.lists[t][list]) || {};
      ((cfg[t] && cfg[t][list]) || []).forEach(item=>{
        // One added since the season was made keeps the year-round ones
        if(!item || !item.key || !own[item.key]) return;
        SEASON_FIELDS.forEach(f=>{
          if(own[item.key][f] !== undefined) item[f] = JSON.parse(JSON.stringify(own[item.key][f]));
          else delete item[f];
        });
      });
    });
  });
  return cfg;
}

function fieldId(type, kind, key){
  return type + '_' + kind + '_' + key;
}

function matchesDoseRule(readingValue, rule){
  const v = parseFloat(readingValue);
  if(isNaN(v)) return false;
  const a = parseFloat(rule.value);
  const b = parseFloat(rule.value2);
  switch(rule.op){
    case 'eq':      return !isNaN(a) && v === a;
    case 'lte':     return !isNaN(a) && v <= a;
    case 'gte':     return !isNaN(a) && v >= a;
    case 'lt':      return !isNaN(a) && v < a;
    case 'gt':      return !isNaN(a) && v > a;
    case 'between': return !isNaN(a) && !isNaN(b)
                      && v >= Math.min(a, b) && v <= Math.max(a, b);
    default:        return false;
  }
}

// Which rules actually apply to a chemical, in order of precedence:
//   1. rules it holds itself
//   2. rules it has been told to follow from another list
//   3. the matching standard list's rules
// Step 3 is what makes a customer's custom setup inherit rules added to Pool
// after that setup was created. A custom list is a snapshot, so without this
// it would silently never see them.
function isCompleteRule(r){
  if(!r || !r.doseKey) return false;
  if(r.value === '' || r.value === undefined || r.value === null) return false;
  if(r.amount === '' || r.amount === undefined || r.amount === null) return false;
  if(r.op === 'between'
     && (r.value2 === '' || r.value2 === undefined || r.value2 === null)) return false;
  return true;
}

function resolveDoseRules(chem, type){
  if(chem.doseRulesFrom){
    const src = chemConfig[chem.doseRulesFrom];
    const found = ((src && src.chemicals) || []).find(x => x.key === chem.key);
    return (found && found.doseRules) || [];
  }
  if(chem.doseRules && chem.doseRules.length) return chem.doseRules;

  // Fall back to the standard list for this body of water
  const std = chemConfig[type];
  const match = ((std && std.chemicals) || []).find(x => x.key === chem.key);
  return (match && match.doseRules) || [];
}

function noteRuleProblem(msg){
  if(ruleProblemsShown[msg]) return;
  ruleProblemsShown[msg] = true;
  if(typeof showToast === 'function') showToast(msg);
  console.warn('Dosage rule: ' + msg);
}

// A salt pool makes its own chlorine, so a rule that adds tabs or liquid off a
// chlorine reading doesn't apply. Rules on other chemicals are unaffected.
function isSaltPool(){
  const cust = customers.find(x => x.id === currentVisitCustomerId);
  if(!cust) return false;
  return (cust.equipment || []).some(i =>
    baseEquipmentType(i.type) === 'Chlorination' && i.chlorinationChoice === 'Salt Cell');
}

// A salt pool makes its own chlorine, so a rule that adds a chlorine PRODUCT
// doesn't apply. Judged by the dosage being added, not the reading driving it —
// a salt pool is still shocked, and that is usually driven off chlorine.
function isChlorineProduct(doseKey, lists){
  const key = String(doseKey || '').toLowerCase();
  const item = ((lists && lists.dosages) || []).find(d => d.key === doseKey);
  const label = String((item && item.label) || '').toLowerCase();
  const text = key + ' ' + label;

  // Shock is added to salt pools as normal, so it is never exempt
  if(text.indexOf('shock') !== -1) return false;

  // Whole words only — "stabiliser" contains "tab" but is not a chlorine product
  return /\b(tab|tabs|chlorine|bleach|hypochlorite|trichlor|dichlor|cal-hypo)\b/.test(text);
}

// A dosage's name, looked up on every standard list
function doseNameAnywhere(doseKey){
  for(const t of ['pool', 'spa', 'fountain']){
    const d = (((chemConfig[t] || {}).dosages) || []).find(x => x && x.key === doseKey);
    if(d) return d.label || d.key;
  }
  return '';
}

// The key of a rule's dosage on THIS list: the same key if it's here,
// otherwise the dosage here with the same name (Oct 13)
function ruleDoseKeyHere(doseKey, chem, type, lists){
  const here = (lists && lists.dosages) || [];
  if(here.some(d => d && d.key === doseKey)) return doseKey;
  const norm = v => String(v || '').trim().toLowerCase();
  let name = '';
  const from = [chem && chem.doseRulesFrom, type, 'pool', 'spa', 'fountain'].filter(Boolean);
  for(const t of from){
    const d = (((chemConfig[t] || {}).dosages) || []).find(x => x && x.key === doseKey);
    if(d){ name = d.label; break; }
  }
  const match = name && here.find(d => d && norm(d.label) === norm(name));
  return match ? match.key : doseKey;
}

function applyDoseRules(type){
  const cid = currentVisitCustomerId;
  const lists = cid
    ? listsForBody(cid, type === 'fountain' ? currentVisitFountainId : type, type)
    : chemConfig[type];
  if(!lists) return;

  // Work out what EVERY dosage should be first, across every chemical and rule,
  // then write once. Setting and clearing per rule meant a later rule that
  // didn't match would wipe the value an earlier matching rule had just set —
  // so whether a rule worked depended on where it sat in the list.
  const intended = {};   // doseFieldId -> value a matching rule wants
  const touched = {};    // doseFieldId -> some rule targets this field
  const from = {};       // doseFieldId -> the readings whose rules fill it (Oct 21)

  const saltPool = isSaltPool();

  (lists.chemicals || []).forEach(chem=>{
    const rules = resolveDoseRules(chem, type);
    if(!rules.length) return;

    const readEl = document.getElementById(fieldId(type, 'chem', chem.key));
    if(!readEl) return;
    const reading = readEl.value;

    rules.forEach(rule0=>{
      if(!rule0 || !rule0.doseKey){
        noteRuleProblem((chem.label || chem.key) + ': a rule has no dosage chosen');
        return;
      }
      // Borrowed rules (Extra following Spa, a custom setup following the
      // standard list) name the other list's dosage. Each list gives its
      // dosages their own key, so the same product here is matched by name
      // (Oct 13: Extra's pH followed Spa's "add Sodium bicarbonate" rule, and
      // Extra's own Sodium bicarbonate has a different key).
      const rule = Object.assign({}, rule0, {doseKey: ruleDoseKeyHere(rule0.doseKey, chem, type, lists)});
      // A salt pool makes its own chlorine, so rules adding a chlorine product
      // are skipped. Turned off per reading (and per customer) where the office
      // still wants them to fire — a failing cell, or a pool that gets both.
      if(saltPool && chem.saltSkip !== false && isChlorineProduct(rule.doseKey, lists)) return;
      if(rule.value === '' || rule.value === undefined || rule.value === null){
        noteRuleProblem((chem.label || chem.key) + ': a rule has no value set');
        return;
      }
      if(rule.amount === '' || rule.amount === undefined || rule.amount === null){
        noteRuleProblem((chem.label || chem.key) + ': a rule has no amount set');
        return;
      }
      if(rule.op === 'between'
         && (rule.value2 === '' || rule.value2 === undefined || rule.value2 === null)){
        noteRuleProblem((chem.label || chem.key) + ': a range rule has no second value');
        return;
      }

      const doseId = fieldId(type, 'dose', rule.doseKey);
      if(!document.getElementById(doseId)){
        const nm = doseNameAnywhere(rule.doseKey);
        noteRuleProblem((chem.label || chem.key) + ': a rule adds '
          + (nm ? nm : 'a dosage') + ', which is not on this list');
        return;
      }

      touched[doseId] = true;
      (from[doseId] = from[doseId] || {})[readEl.id] = true;
      // A later matching rule wins, so a more specific rule can sit below a
      // general one and override it
      if(matchesDoseRule(reading, rule)){
        intended[doseId] = scaledDoseAmount(
          rule, lists,
          customers.find(c => c.id === currentVisitCustomerId),
          type, currentVisitFountainId);
      }
    });
  });

  // Which readings feed each dosage, so clearing one is undone only by a
  // change to its own readings (Oct 21)
  Object.keys(from).forEach(id => { doseSources[id] = Object.keys(from[id]); });

  // Now write each field once
  Object.keys(touched).forEach(doseId=>{
    const el = document.getElementById(doseId);
    if(!el) return;
    if(manuallyEditedDoses[doseId]) return;   // the tech's own entry wins

    // Cleared by hand and the readings haven't changed since — leave it empty
    if(clearedDoses[doseId] !== undefined){
      if(clearedDoses[doseId] === readingsFingerprint(doseId)) return;
      delete clearedDoses[doseId];          // readings moved on, rules resume
    }

    const want = intended[doseId];

    if(want !== undefined){
      if(el.value !== want){
        applyingDoseRules = true;
        el.value = want;
        el.dataset.autoFilled = 'true';
        el.dispatchEvent(new Event('input', {bubbles:true}));
        applyingDoseRules = false;
      }
    } else if(el.dataset.autoFilled === 'true'){
      // Nothing matches any more, so take back only what we put there
      applyingDoseRules = true;
      el.value = '';
      delete el.dataset.autoFilled;
      el.dispatchEvent(new Event('input', {bubbles:true}));
      applyingDoseRules = false;
    }
  });
}

function markDoseEditedByHand(el){
  if(!el) return;
  if(el.dataset.autoFilled === 'true'){ delete el.dataset.autoFilled; }

  if(String(el.value || '').trim() === ''){
    // Remember what the readings were, so a change can release it
    delete manuallyEditedDoses[el.id];
    clearedDoses[el.id] = readingsFingerprint(el.id);
    return;
  }

  delete clearedDoses[el.id];
  manuallyEditedDoses[el.id] = true;
}

// A cheap snapshot of the readings on screen, used only to notice a change.
// Given a dosage, just the readings that dosage comes from (Oct 21).
function readingsFingerprint(doseId){
  const only = doseId && doseSources[doseId] && doseSources[doseId].length ? doseSources[doseId] : null;
  if(only) return only.map(id => { const el = document.getElementById(id); return id + '=' + (el ? el.value : ''); }).join('|');
  const vals = [];
  ['pool','spa','fountain'].forEach(t=>{
    const lists = chemConfig[t];
    ((lists && lists.chemicals) || []).forEach(ch=>{
      const el = document.getElementById(fieldId(t, 'chem', ch.key));
      if(el) vals.push(t + ':' + ch.key + '=' + el.value);
    });
  });
  return vals.join('|');
}

function resetDoseRuleTracking(){
  ruleProblemsShown = {};
  Object.keys(clearedDoses).forEach(k => delete clearedDoses[k]);
  Object.keys(doseSources).forEach(k => delete doseSources[k]);
  Object.keys(manuallyEditedDoses).forEach(k => delete manuallyEditedDoses[k]);
}

function customPhotoSection(type){
  return type === 'fountain' ? 'fountain:' + (currentVisitFountainId || '') : type;
}

function customPhotosTakenFor(type){
  const key = customPhotoSection(type);
  return customPhotoData[key] || (customPhotoData[key] = {});
}

// The name the office gave an extra photo, wherever it was set up: the pool,
// spa or extra body lists, or a customer's own setup. A report is sometimes
// built long after the visit, so this can't rely on which visit is open.
function customPhotoLabelFor(id){
  if(!id) return '';
  if(id === 'saltcell') return 'Salt cell';      // taken with Salt cell cleaned (Oct 22)
  const look = list => {
    const hit = (list || []).find(p => p && p.id === id && p.label);
    return hit ? hit.label : '';
  };
  for(const t of ['pool', 'spa', 'fountain']){
    const found = look((chemConfig[t] || {}).customPhotos);
    if(found) return found;
  }
  const own = lsGet('customChemConfig') || {};
  for(const cid of Object.keys(own)){
    const setups = own[cid] || {};
    // Each body of water has its own setup; very old ones held one list
    const bodies = setups.customPhotos ? [setups] : Object.keys(setups).map(k => setups[k]);
    for(const b of bodies){
      const found = look(b && b.customPhotos);
      if(found) return found;
    }
  }
  return '';
}

function customPhotosFor(type){
  type = photoBodyType(type);
  const cid = currentVisitCustomerId;
  const lists = cid
    ? listsForBody(cid, type === 'fountain' ? currentVisitFountainId : type, type)
    : chemConfig[type];
  const own = (lists && lists.customPhotos) || [];
  const defs = own.length
    ? own
    // A custom setup is a snapshot, so fall back to the standard list
    : ((chemConfig[type] || {}).customPhotos || []);

  return defs.filter(p=>{
    if(!p || !p.label) return false;
    // Limited to some customers: only at their visits
    if(Array.isArray(p.customerIds) && p.customerIds.length && p.customerIds.indexOf(cid) === -1) return false;
    // No technicians chosen means everyone
    if(!Array.isArray(p.techIds) || p.techIds.length === 0) return true;
    return !!(currentUser && p.techIds.indexOf(currentUser.id) !== -1);
  });
}

function regularPhotoWanted(type, when){
  if(photoStepShows(when, type)) return true;
  const lists = photoListsFor(type);
  return !!(lists && (when === 'before' ? lists.requireBeforePhoto : lists.requireAfterPhoto) === true);
}

function syncRegularPhotoParts(){
  // Placed once the photo parts below are set (at the end), not a frame later
  try{ queueMicrotask(()=>{ try{ drawServiceTasks(); }catch(e){ weirProblem('syncRegularPhotoParts', e); } try{ placeVisitNotes(); }catch(e){ weirProblem('syncRegularPhotoParts', e); } }); }catch(e){ weirProblem('syncRegularPhotoParts', e); }
  Object.keys(PHOTO_PAGES).forEach(type=>{
    ['before', 'after'].forEach(when=>{
      const card = document.getElementById(PHOTO_PAGES[type][when]);
      if(!card) return;
      const off = !regularPhotoWanted(type, when);
      Array.from(card.children).forEach(el=>{
        if(el.id === 'customPhotos_' + type + '_' + when) return;   // the extra photos
        if(el.id === 'gatePhotoBlock') return;                     // the gate photo
        if(el.id === 'poolServiceTasks') return;                   // its own place (Oct 3)
        if(el.querySelector && el.querySelector('#inNotes, #inSpaNotes, #inFountainNotes')) return;   // notes (Oct 3)
        el.classList.toggle('photo-part-off', off);
      });
    });
  });
}

function renderCustomPhotoBlocks(type, when){
  const host = document.getElementById('customPhotos_' + type + '_' + when);
  if(!host) return;
  host.innerHTML = '';

  // Only what the Photo requirements tab lets show here: off is not drawn
  const wanted = customPhotosShownOf(type, when);
  if(!wanted.length){ host.style.display = 'none'; return; }
  host.style.display = 'block';

  wanted.forEach(p=>{
    const block = document.createElement('div');
    block.style.cssText = 'margin-bottom:14px;padding:13px;border:1px solid var(--line);'
      + 'border-radius:11px;background:var(--surface-alt);text-align:center;';

    const title = document.createElement('div');
    title.style.cssText = 'font-size:13.5px;font-weight:700;color:var(--teal-deep);margin-bottom:8px;';
    // Said only when this technician actually has to take it
    title.textContent = p.label + (techWantsPhoto(p.id, type) ? ' (required)' : '');
    block.appendChild(title);

    // A centred thumbnail, the same as the before and after photos: a full-size
    // preview pushed the rest of the visit off the screen. Tapping it opens
    // the whole photo.
    const imgWrap = document.createElement('div');
    imgWrap.style.cssText = 'display:none;justify-content:center;margin-bottom:8px;';
    const img = document.createElement('img');
    img.style.cssText = 'max-width:25%;min-width:96px;border-radius:10px;border:1px solid var(--line);display:block;cursor:zoom-in;';
    img.title = 'Tap to see it full size';
    img.alt = p.label + ' photo';
    img.addEventListener('click', ()=>{
      const data = customPhotosTakenFor(type)[p.id];
      if(data && typeof openPhotoFullSize === 'function') openPhotoFullSize(data, ()=> remove.click());
    });
    imgWrap.appendChild(img);
    block.appendChild(imgWrap);

    const take = document.createElement('button');
    take.type = 'button';
    take.className = 'btn';
    take.style.cssText = 'width:auto;padding:11px 20px;font-size:14px;background:var(--rust);color:#fff;border:1.5px solid var(--rust);margin:0 auto;';
    take.textContent = 'Take photo';
    block.appendChild(take);

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-ghost';
    remove.style.cssText = 'width:auto;margin-top:8px;color:var(--rust);border-color:#EFC9BC;display:none;';
    remove.textContent = 'Remove photo';
    // Removed from the full-size photo (Delete photo), not a button here

    function show(data){
      customPhotosTakenFor(type)[p.id] = data || null;
      if(data){
        img.src = data; imgWrap.style.display = 'flex';
        take.textContent = 'Retake photo';
        remove.style.display = 'inline-flex';
      } else {
        img.removeAttribute('src'); imgWrap.style.display = 'none';
        take.textContent = 'Take photo';
        remove.style.display = 'none';
      }
      if(typeof syncStepChrome === 'function') syncStepChrome();
      if(typeof refreshSaveButtons === 'function') refreshSaveButtons();
    }

    take.addEventListener('click', async ()=>{
      try{
        const data = await captureFromCamera(900, 0.5);
        if(data) show(data);
      }catch(err){
        showToast('Could not open the camera');
      }
    });
    remove.addEventListener('click', ()=> show(null));

    show(customPhotosTakenFor(type)[p.id] || null);
    host.appendChild(block);
  });
}

// Any user-defined photo still owing for this section
function missingCustomPhoto(type, when){
  const wanted = customPhotosFor(type).filter(p =>{
    if(p.required !== true) return false;
    // "When" can be either or both now
    const at = p.when && typeof p.when === 'object'
      ? !!p.when[when]
      : (p.when === 'before' ? 'before' : 'after') === when;
    if(!at) return false;
    // Asked of this technician by name on the website, for this body of water.
    // Nobody ticked means nobody is asked.
    return techWantsPhoto(p.id, type);
  });
  const taken = customPhotosTakenFor(type);
  const missing = wanted.find(p => !taken[p.id]);
  return missing ? missing.label : '';
}

function clearCustomPhotoData(){
  Object.keys(customPhotoData).forEach(k => delete customPhotoData[k]);
  Object.keys(visitRepairData).forEach(k => delete visitRepairData[k]);
}

function repairsTakenFor(type){
  const key = customPhotoSection(type);
  return visitRepairData[key] || (visitRepairData[key] = []);
}

// What goes on the saved reading: names, and photos unless photos are off
function repairsForSave(key){
  return (visitRepairData[key] || []).map(it => ({name: it.name, photo: appSettings.storePhotos === false ? null : (it.photo || null), share: it.share === true}));
}

function openRepairsWindow(type, onDone){
  const work = repairsTakenFor(type).map(it => ({name: it.name, photo: it.photo || null, share: it.share === true}));
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;max-height:86vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:17px;margin:0 0 4px;">Repairs / Replacements</h3>'
    + '<p style="font-size:13px;color:var(--muted);margin:0 0 10px;">Type what is needed, then add a photo next to it if you like.</p>'
    + '<div style="display:flex;gap:8px;">'
    + '<input data-own placeholder="What is needed" autocomplete="off" style="flex:1;min-width:0;">'
    + '<button type="button" class="btn btn-primary" data-add style="width:auto;flex-shrink:0;padding:10px 16px;">Add</button></div>'
    + '<div data-sug style="display:none;border:1px solid var(--line);border-radius:10px;margin-top:6px;overflow:hidden;background:#fff;"></div>'
    + '<div data-list style="flex:1;overflow-y:auto;margin-top:4px;"></div>'
    + '<div data-count style="font-size:12px;color:var(--muted);margin-top:8px;"></div>'
    + '<div style="display:flex;gap:8px;margin-top:12px;">'
    + '<button type="button" class="btn btn-ghost" data-cancel style="flex:1;color:var(--rust);border-color:#EFC9BC;">Cancel</button>'
    + '<button type="button" class="btn btn-primary" data-done style="flex:1;">Done</button></div></div>';
  const list = overlay.querySelector('[data-list]');
  const own = overlay.querySelector('[data-own]');
  const sug = overlay.querySelector('[data-sug]');
  const count = overlay.querySelector('[data-count]');
  const used = ()=> work.filter(w => w.photo).length;
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  const draw = ()=>{
    list.innerHTML = '';
    work.forEach((it, idx)=>{
      const card = document.createElement('div');
      card.style.cssText = 'border:1px solid var(--line);border-radius:10px;padding:8px;margin-top:8px;';
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;';
      const nm = document.createElement('div');
      nm.style.cssText = 'flex:1;min-width:0;font-size:14.5px;overflow-wrap:anywhere;';
      nm.textContent = it.name;
      row.appendChild(nm);
      const ph = document.createElement('button');
      ph.type = 'button';
      ph.style.cssText = 'width:46px;height:46px;border-radius:8px;flex-shrink:0;padding:0;cursor:pointer;display:flex;align-items:center;justify-content:center;overflow:hidden;';
      if(it.photo){
        ph.style.border = '1px solid var(--line)';
        ph.style.background = '#fff';
        const im = document.createElement('img');
        im.src = it.photo; im.alt = it.name + ' photo';
        im.style.cssText = 'width:100%;height:100%;object-fit:cover;display:block;';
        ph.appendChild(im);
        ph.title = 'Tap to see it full size';
        ph.addEventListener('click', ()=> openPhotoFullSize(it.photo, ()=>{ it.photo = null; draw(); }));
      } else {
        const full = used() >= REPAIR_PHOTOS_MAX;
        ph.style.border = '1.5px dashed #9DB5B1';
        ph.style.background = '#fff';
        ph.style.color = full ? '#B5C0BE' : 'var(--teal)';
        ph.title = full ? 'Up to ' + REPAIR_PHOTOS_MAX + ' photos' : 'Add a photo';
        ph.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/></svg>';
        ph.addEventListener('click', async ()=>{
          if(used() >= REPAIR_PHOTOS_MAX){ showToast('Up to ' + REPAIR_PHOTOS_MAX + ' photos'); return; }
          try{
            const data = await captureFromCamera(900, 0.5);
            if(data){ it.photo = data; draw(); }
          }catch(err){ showToast('Could not open the camera'); }
        });
      }
      row.appendChild(ph);
      const bin = document.createElement('button');
      bin.type = 'button';
      bin.title = 'Delete';
      bin.setAttribute('aria-label', 'Delete ' + it.name);
      bin.style.cssText = 'flex-shrink:0;';   // the shared bin button look comes from the page styles
      bin.innerHTML = REPAIR_BIN_SVG;
      bin.addEventListener('click', async ()=>{
        // Asks first (Nov 20): the item and its photos go for good
        const nm = String(it.name || '').trim();
        const ok = await confirmDialog('Delete ' + (nm ? '\u201c' + nm.replace(/&/g, '&amp;').replace(/</g, '&lt;') + '\u201d' : 'this item') + '? Its photos are deleted too.', 'Delete');
        if(!ok) return;
        const at = work.indexOf(it);
        if(at !== -1){ work.splice(at, 1); draw(); }
      });
      row.appendChild(bin);
      card.appendChild(row);
      // Include it in the email to the customer (Nov 10)
      const ck = document.createElement('label');
      ck.style.cssText = 'display:flex;align-items:center;gap:9px;margin-top:8px;padding-top:8px;border-top:1px dashed var(--line);font-size:13px;cursor:pointer;';
      const cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = it.share === true;
      cb.style.cssText = 'width:20px;height:20px;margin:0;flex-shrink:0;';
      cb.addEventListener('change', ()=>{ it.share = cb.checked; });
      ck.appendChild(cb);
      ck.appendChild(document.createTextNode('Include in the customer\u2019s report'));
      card.appendChild(ck);
      list.appendChild(card);
    });
    count.textContent = 'Photos ' + used() + ' of ' + REPAIR_PHOTOS_MAX + ' \u00b7 Ticked items go in the customer\u2019s email';
  };
  const addName = name=>{
    name = String(name || '').trim();
    if(!name) return false;
    if(!work.some(w => w.name.toLowerCase() === name.toLowerCase())) work.push({name, photo: null, share: false});
    own.value = ''; hideSug(); draw();
    list.scrollTop = list.scrollHeight;
    return true;
  };
  // Suggestions from Products & Services as it's typed
  function hideSug(){ sug.style.display = 'none'; sug.innerHTML = ''; }
  const showSug = ()=>{
    const t = own.value.trim().toLowerCase();
    if(!t){ hideSug(); return; }
    const have = new Set(work.map(w => w.name.toLowerCase()));
    const seen = new Set();
    const hits = (lsGet('productsServices') || []).map(x => x && String(x.name || '').trim()).filter(n =>{
      if(!n) return false;
      const k = n.toLowerCase();
      if(seen.has(k) || have.has(k) || k.indexOf(t) === -1) return false;
      seen.add(k); return true;
    }).sort((a, b)=> (a.toLowerCase().indexOf(t) === 0 ? 0 : 1) - (b.toLowerCase().indexOf(t) === 0 ? 0 : 1)).slice(0, 5);
    sug.innerHTML = '';
    if(!hits.length){ sug.style.display = 'none'; return; }
    hits.forEach(n=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = n;
      b.style.cssText = 'display:block;width:100%;text-align:left;background:#fff;border:0;border-bottom:1px solid var(--line);padding:10px 12px;font-size:14px;cursor:pointer;color:var(--ink);';
      b.addEventListener('click', ()=> addName(n));
      sug.appendChild(b);
    });
    sug.style.display = 'block';
  };
  own.addEventListener('input', showSug);
  own.addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); addName(own.value); } });
  overlay.querySelector('[data-add]').addEventListener('click', ()=> addName(own.value));
  const finish = ()=>{
    // Something typed but not added is added now, as if Add was pressed
    if(own.value.trim()) addName(own.value);
    visitRepairData[customPhotoSection(type)] = work.map(w => ({name: w.name, photo: w.photo || null, share: w.share === true}));
    close();
    if(onDone) onDone();
  };
  overlay.querySelector('[data-done]').addEventListener('click', finish);
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  // A tap outside the window keeps what was entered, like Done
  overlay.addEventListener('mousedown', e=>{ overlay._down = e.target === overlay; });
  overlay.addEventListener('click', e=>{ if(e.target === overlay && overlay._down) finish(); });
  draw();
  document.body.appendChild(overlay);
}

// The button and the list under it, on each body's After Photos page
function renderRepairsHost(type){
  const host = document.getElementById('repairsHost_' + type);
  if(!host) return;
  const items = repairsTakenFor(type);
  host.innerHTML = '';
  host.style.cssText = 'margin:0 0 18px;';
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'btn btn-primary';
  btn.style.cssText = 'width:100%;padding:12px 16px;font-size:15px;';
  btn.textContent = 'Repairs / Replacements' + (items.length ? ' (' + items.length + ')' : '');
  btn.addEventListener('click', ()=> openRepairsWindow(type, ()=> renderRepairsHost(type)));
  host.appendChild(btn);
  if(items.length){
    const head = document.createElement('div');
    head.style.cssText = 'font-size:13.5px;font-weight:700;color:var(--ink);margin-top:10px;';
    head.textContent = 'Needs repair or replacing:';
    host.appendChild(head);
    items.forEach(it=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;border:1px solid var(--line);border-radius:10px;padding:8px;margin-top:8px;background:#fff;';
      const nm = document.createElement('div');
      nm.style.cssText = 'flex:1;min-width:0;font-size:14px;overflow-wrap:anywhere;';
      nm.textContent = it.name;
      if(it.share === true){
        const tg = document.createElement('div');
        tg.style.cssText = 'font-size:11.5px;font-weight:600;color:var(--teal);margin-top:2px;';
        tg.textContent = 'In the customer\u2019s report';
        nm.appendChild(tg);
      }
      row.appendChild(nm);
      if(it.photo){
        const im = document.createElement('img');
        im.src = it.photo; im.alt = it.name + ' photo'; im.title = 'Tap to see it full size';
        im.style.cssText = 'width:46px;height:46px;border-radius:8px;object-fit:cover;border:1px solid var(--line);cursor:zoom-in;flex-shrink:0;';
        im.addEventListener('click', ()=> openPhotoFullSize(it.photo, ()=>{ it.photo = null; renderRepairsHost(type); }));
        row.appendChild(im);
      }
      host.appendChild(row);
    });
  }
}

function renderConfigFields(containerId, list, type, kind, onInput){
  const container = document.getElementById(containerId);
  if(!container) return;
  container.innerHTML = '';
  list.forEach(item=>{
    const wrap = document.createElement('div');
    wrap.className = 'field';
    const label = document.createElement('label');
    // Readings show just their name; dosages keep their unit (Oct 3)
    label.textContent = item.label + (kind !== 'chem' && item.unit ? ' (' + item.unit + ')' : '');
    const input = document.createElement('input');
    input.className = 'mono';
    input.type = 'number';
    input.step = 'any';
    input.id = fieldId(type, kind, item.key);

    // Tapping a filled field selects it, so typing replaces the value instead
    // of forcing the tech to clear it first
    input.addEventListener('focus', ()=>{ if(input.value) input.select(); });
    input.addEventListener('click', ()=>{ if(input.value) input.select(); });
    input.placeholder = 'Tap a button or type any amount';
    const configuredButtons = Array.isArray(item.buttons)
      ? (item.buttonsOrdered === true ? item.buttons
         : item.buttons.slice().sort((a, b)=> (parseFloat(btnValue(a)) || 0) - (parseFloat(btnValue(b)) || 0)))
      : null;
    // The company's Quick buttons setting, and this phone's own (Oct 2)
    const showSuggestions = appSettings.showDosageSuggestions !== false
      && appSettings.quickButtonsHere !== false
      && configuredButtons && configuredButtons.length > 0;
    if(onInput) input.addEventListener('input', onInput);

    if(kind === 'chem'){
      input.addEventListener('input', ()=>{
        applyDoseRules(type);
        renderWaterBalance();
      });
    } else {
      // Anything the tech enters themselves takes precedence over a rule
      input.addEventListener('input', ()=>{
        if(applyingDoseRules) return;   // the rule engine is writing, not the tech
        markDoseEditedByHand(input);
      });
    }

    // Label on the left, a narrow entry box on the right — readings are two or
    // three characters, so a full-width field wastes most of the screen.
    const inputRow = document.createElement('div');
    inputRow.style.display = 'flex';
    inputRow.style.alignItems = 'center';
    inputRow.style.gap = '8px';

    label.style.flex = '1 1 auto';
    label.style.minWidth = '0';
    label.style.margin = '0';
    label.style.overflow = 'hidden';
    label.style.textOverflow = 'ellipsis';
    label.style.whiteSpace = 'nowrap';
    inputRow.appendChild(label);

    input.style.setProperty('flex', '0 0 96px', 'important');
    input.style.setProperty('width', '96px', 'important');
    input.style.minWidth = '0';
    input.style.textAlign = 'center';
    input.placeholder = '';
    inputRow.appendChild(input);

    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = '×';
    clearBtn.setAttribute('aria-label', 'Clear ' + item.label);
    clearBtn.style.setProperty('width', '34px', 'important');
    clearBtn.style.setProperty('min-width', '34px', 'important');
    clearBtn.style.setProperty('height', '36px', 'important');
    clearBtn.style.setProperty('flex', '0 0 34px', 'important');
    clearBtn.style.display = 'flex';
    clearBtn.style.alignItems = 'center';
    clearBtn.style.justifyContent = 'center';
    clearBtn.style.padding = '0';
    clearBtn.style.fontSize = '16px';
    clearBtn.style.lineHeight = '1';
    clearBtn.style.color = 'var(--rust)';
    clearBtn.style.background = 'transparent';
    clearBtn.style.border = '1px solid #EFC9BC';
    clearBtn.style.borderRadius = '9px';
    clearBtn.style.cursor = 'pointer';
    clearBtn.style.fontFamily = "'Inter',sans-serif";
    clearBtn.addEventListener('click', ()=>{
      input.value = '';
      input.dispatchEvent(new Event('input', {bubbles:true}));
    });
    inputRow.appendChild(clearBtn);

    wrap.appendChild(inputRow);

    if(showSuggestions){
      const suggestRow = document.createElement('div');
      suggestRow.className = 'btn-row quick-row';
      suggestRow.style.gap = '10px';
      suggestRow.style.marginTop = '8px';
      // One line; more than fit are a swipe away
      suggestRow.style.flexWrap = 'nowrap';
      suggestRow.style.overflowX = 'auto';
      suggestRow.style.overflowY = 'hidden';
      suggestRow.style.webkitOverflowScrolling = 'touch';
      suggestRow.style.scrollbarWidth = 'none';
      suggestRow.style.paddingBottom = '2px';
      const suggestedAmounts = configuredButtons;
      suggestedAmounts.forEach(btnDef=>{
        const amt = btnValue(btnDef);
        const pal = btnPalette(btnDef);
        const sBtn = document.createElement('button');
        sBtn.type = 'button';
        sBtn.className = 'btn';
        // Soft red until pressed, then solid so the choice is obvious
        const restStyle = 'width:auto;padding:8px 12px;font-size:16px;font-weight:700;'
          + 'border-radius:9px;min-width:42px;'
          + "font-family:'JetBrains Mono',monospace;"
          + 'background:' + pal.fill + ';color:' + pal.text + ';border:1.5px solid ' + pal.border + ';'
          + 'transition:background-color .12s ease,color .12s ease,border-color .12s ease;';
        const pressedStyle = 'width:auto;padding:8px 12px;font-size:16px;font-weight:700;'
          + 'border-radius:9px;min-width:42px;'
          + "font-family:'JetBrains Mono',monospace;"
          + 'background:' + pal.solid + ';color:#fff;border:1.5px solid ' + pal.solid + ';'
          + 'transition:background-color .12s ease,color .12s ease,border-color .12s ease;';
        sBtn.style.cssText = String(input.value) === String(amt) ? pressedStyle : restStyle;
        sBtn.textContent = amt;
        // Each button keeps its own colours, so resetting the row can restore
        // every button to what it should be rather than to one shared style
        sBtn._restStyle = restStyle;
        sBtn._pressedStyle = pressedStyle;
        sBtn.addEventListener('click', ()=>{
          // Tapping the value that's already set clears it back out
          const alreadySet = String(input.value) === String(amt);
          input.value = alreadySet ? '' : amt;
          input.dispatchEvent(new Event('input', {bubbles:true}));
          // Only one value can be current, so clear the others in this row —
          // each back to its OWN colour, not to this button's
          suggestRow.querySelectorAll('button').forEach(b=>{
            if(b._restStyle) b.style.cssText = b._restStyle;
          });
          if(!alreadySet) sBtn.style.cssText = pressedStyle;
        });
        // Typing by hand should drop the highlight
        input.addEventListener('input', ()=>{
          if(String(input.value) !== String(amt)) sBtn.style.cssText = restStyle;
          else sBtn.style.cssText = pressedStyle;
        });
        suggestRow.appendChild(sBtn);
      });
      wrap.appendChild(suggestRow);
    }

    container.appendChild(wrap);
  });
}

// A customer's body of water can override the standard lists
// A customer assigned to a named configuration uses its lists for every body
// of water; anyone unassigned falls back to the standard Pool/Spa/Extra lists.
// A customer can have their own chemicals and dosages for a single body of
// water; anything unset falls back to the standard Pool/Spa/Extra lists.
function listsForBody(customerId, bodyKey, fallbackType){
  const custom = lsGet('customChemConfig') || {};
  const forCust = custom[customerId];
  if(forCust && forCust[bodyKey]){
    // Their quick buttons are the company's unless changed for them (Oct 15)
    const own = JSON.parse(JSON.stringify(forCust[bodyKey]));
    return followCompanyButtons(own, chemConfig[fallbackType], custom);
  }
  return chemConfig[fallbackType];
}

// The website's rule, the same here (customer-intake.html, Oct 15): a
// customer's setup is a copy of the company lists from when it was made, so
// buttons since taken off the company lists stayed on it. Each reading and
// dosage shows the company's buttons unless the office changed that
// customer's (buttonsOwn). Older setups with no mark: a set no other customer
// has is theirs; a set several share came from an old company list.
function followCompanyButtons(setup, company, everyone){
  if(!setup || !company) return setup;
  const vals = b => (Array.isArray(b) ? b : []).map(x => String(btnValue(x)));
  const same = (a, b) => vals(a).join('|') === vals(b).join('|');
  ['chemicals', 'dosages'].forEach(part=>{
    (setup[part] || []).forEach(item=>{
      if(!item || !item.key || item.buttonsOwn === true) return;
      const theirs = (company[part] || []).find(x => x && x.key === item.key);
      if(!theirs || !Array.isArray(theirs.buttons)) return;
      if(item.buttonsOwn !== false && !same(item.buttons, theirs.buttons)){
        let shared = 0;
        Object.keys(everyone || {}).forEach(cid => Object.keys(everyone[cid] || {}).forEach(body=>{
          const s = everyone[cid][body];
          ((s && s[part]) || []).forEach(x=>{
            if(x && x.key === item.key && Array.isArray(x.buttons) && same(x.buttons, item.buttons)) shared++;
          });
        }));
        if(shared <= 1) return;
      }
      item.buttons = JSON.parse(JSON.stringify(theirs.buttons));
      if(theirs.buttonsOrdered === true) item.buttonsOrdered = true; else delete item.buttonsOrdered;
    });
  });
  return setup;
}

      // 3 months (Sept 30; was 4 weeks)
// Re-measures the history table's names once its box has a width (Oct 13)
function runMarqueeFor(box){
  if(!box || !box.offsetWidth) return;
  box.querySelectorAll('.rt-nm').forEach(el => { try{ marqueeIfCut(el); }catch(e){} });
}

async function renderRecentReadings(type, chemList, doseList){
  const box = document.getElementById(type + 'RecentReadings');
  const cid = currentVisitCustomerId;
  if(!box) return;
  box.innerHTML = '';
  box.style.marginBottom = '';
  // Switched off in Settings (on unless turned off)
  if(appSettings && appSettings.showRecentReadings === false) return;
  if(!cid || !Array.isArray(chemList) || !chemList.length) return;
  // Rows the office unticked "In history" for on the website stay out (Oct 2)
  chemList = chemList.filter(ch => ch && ch.noHistory !== true);
  if(Array.isArray(doseList)) doseList = doseList.filter(d => d && d.noHistory !== true);
  const dosesWanted = appSettings && appSettings.showRecentDosages !== false && Array.isArray(doseList) && doseList.length;
  if(!chemList.length && !dosesWanted) return;
  let list = [];
  try{
    list = type === 'fountain'
      ? (currentVisitFountainId ? await loadFountainReadings(cid, currentVisitFountainId) : [])
      : (await loadReadings(cid, type)).filter(r => !(r && r.superseded));
  }catch(e){ list = []; }
  // Another visit may have opened while these were loading
  if(currentVisitCustomerId !== cid) return;
  const cutoff = new Date(); cutoff.setDate(cutoff.getDate() - RECENT_READINGS_DAYS);
  const cutISO = cutoff.toISOString();
  try{
    const whole = (await loadSkippedVisits(cid)) || [];
    const have = new Set((list || []).map(r => String(r && r.date || '').slice(0, 10)));
    whole.forEach(s=>{ if(s && s.date && !have.has(String(s.date).slice(0, 10))) list = (list || []).concat([{date: s.timestamp || s.date, skipped: true, reportKey: s.date}]); });
  }catch(e){}
  if(currentVisitCustomerId !== cid) return;
  const visits = (list || []).filter(r => r && r.date && String(r.date) >= cutISO.slice(0, 10))
    .slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  if(!visits.length) return;
  const shown = v => v !== '' && v !== undefined && v !== null;
  // The office taps a day to open that day's report (Dec 3). The key is the one the Reports list uses.
  const canOpen = isAdminUser();
  const keyOf = v => v.reportKey || (String(v.date).slice(0, 10) + (v.isRedo ? '|redo' : ''));
  const tapAttr = v => canOpen ? ' data-report-key="' + esc(keyOf(v)) + '"' : '';
  const day = d => { try{ return new Date(d).toLocaleDateString(undefined, {month:'short', day:'numeric'}); }catch(e){ return String(d).slice(0, 10); } };
  let html = '<div style="display:flex;align-items:baseline;justify-content:space-between;margin:0 0 6px;">'
    + '<span style="font-size:13px;font-weight:700;color:var(--teal-deep);">Last 3 months</span>'
    + '<span style="font-size:11px;color:var(--muted);">scroll for more</span>'
    + '</div><div class="recent-wrap fixed"><table class="recent-table"><thead><tr><th class="rt-name"><div class="rt-nm">Reading</div></th>';
  visits.forEach(v => { html += '<th' + tapAttr(v) + '>' + esc(day(v.date)) + (v.skipped ? ' <span style="font-size:10.5px;color:var(--rust);font-weight:600;">\u00b7 Skipped</span>' : '') + '</th>'; });
  html += '</tr></thead><tbody>';
  chemList.forEach(ch=>{
    html += '<tr><td class="rt-name"><div class="rt-nm">' + esc(ch.label || ch.key) + '</div></td>';
    visits.forEach(v=>{
      const val = v[ch.key];
      html += shown(val) ? '<td class="rt-val"' + tapAttr(v) + '>' + esc(String(val)) + '</td>' : '<td class="rt-none"' + tapAttr(v) + '>\u2014</td>';
    });
    html += '</tr>';
  });
  // What was put in at each of those visits, when the company has it on
  const doses = (appSettings && appSettings.showRecentDosages !== false && Array.isArray(doseList)) ? doseList : [];
  if(doses.length){
    html += '<tr class="rt-group"><td class="rt-name"><div class="rt-nm">Chemicals added</div></td>' + visits.map(()=> '<td></td>').join('') + '</tr>';
    const builtIn = key => { for(const b of ['pool', 'spa', 'fountain']){ const f = ((DEFAULT_CHEM_CONFIG[b] || {}).dosages || []).find(x => x.key === key); if(f && f.unit) return f.unit; } return ''; };
    doses.forEach(d=>{
      const unit = d.unit || builtIn(d.key);
      html += '<tr><td class="rt-name"><div class="rt-nm">' + esc(d.label || d.key) + '</div></td>';
      visits.forEach(v=>{
        const val = v[d.key];
        const has = shown(val) && parseFloat(val) !== 0;
        html += has ? '<td class="rt-val"' + tapAttr(v) + '>' + esc(String(val)) + '</td>' : '<td class="rt-none"' + tapAttr(v) + '>\u2014</td>';
      });
      html += '</tr>';
    });
  }
  html += '</tbody></table></div>';
  box.style.marginBottom = '14px';
  box.innerHTML = html;
  // One listener for the box however often the table is redrawn; a scroll is not a tap
  if(!box._rtTap){
    box._rtTap = true;
    box.addEventListener('click', e=>{
      const cell = e.target.closest && e.target.closest('[data-report-key]');
      if(cell && box.contains(cell) && currentVisitCustomerId) openHistoryDayReport(currentVisitCustomerId, cell.dataset.reportKey);
    });
  }
  // Names too long for the column scroll across (Oct 13). A body of water not
  // on screen yet has no width to measure, so it's measured again once it shows.
  setTimeout(()=> runMarqueeFor(box), 0);
  if(!box._rtWatch && typeof ResizeObserver === 'function'){
    box._rtWatch = new ResizeObserver(()=> runMarqueeFor(box));
    box._rtWatch.observe(box);
  }
}

function renderAllConfigFields(){
  const cid = currentVisitCustomerId;
  const poolL = cid ? listsForBody(cid, 'pool', 'pool') : chemConfig.pool;
  const spaL = cid ? listsForBody(cid, 'spa', 'spa') : chemConfig.spa;
  const fKey = currentVisitFountainId || 'fountain';
  const fountL = cid ? listsForBody(cid, fKey, 'fountain') : chemConfig.fountain;

  ['pool','spa','fountain'].forEach(t=>{
    renderCustomPhotoBlocks(t, 'before');
    renderCustomPhotoBlocks(t, 'after');
    try{ renderRepairsHost(t); }catch(e){ weirProblem('renderAllConfigFields', e); }
  });
  syncRegularPhotoParts();
  renderConfigFields('poolChemFields', poolL.chemicals, 'pool', 'chem', renderStripPreview);
  renderConfigFields('poolDoseFields', poolL.dosages, 'pool', 'dose');
  renderConfigFields('spaChemFields', spaL.chemicals, 'spa', 'chem', renderSpaStripPreview);
  renderConfigFields('spaDoseFields', spaL.dosages, 'spa', 'dose');
  renderConfigFields('fountainChemFields', fountL.chemicals, 'fountain', 'chem');
  renderConfigFields('fountainDoseFields', fountL.dosages, 'fountain', 'dose');
  // The last 4 weeks' readings above each body's fields
  try{
    renderRecentReadings('pool', poolL.chemicals, poolL.dosages);
    renderRecentReadings('spa', spaL.chemicals, spaL.dosages);
    renderRecentReadings('fountain', fountL.chemicals, fountL.dosages);
  }catch(e){}
  // Draw the strips straight away so every chemical pad is visible before any reading is entered
  renderStripPreview();
  renderSpaStripPreview();
}

// Legacy-shaped views derived from the shared dynamic config, so existing
// report/strip code keeps working while everything stays configurable.
function chemMeta(key){
  const META = {
    chlorine: {label:'Chlorine', full:'Free Chlorine'},
    ph: {label:'pH', full:'pH Level'},
    alkalinity: {label:'TA', full:'Total Alkalinity'},
    cya: {label:'CYA', full:'Cyanuric Acid'},
    tds: {label:'TDS', full:'Total Dissolved Solids'}
  };
  return META[key] || {};
}

// customerId is optional. Where it is given, that customer's own setup wins —
// a customer with a custom spa stores readings under their own keys, and
// looking them up against the global list left the section blank in reports.
function chemListFor(type, customerId, bodyKey){
  const lists = customerId
    ? listsForBody(customerId, bodyKey || type, type)
    : chemConfig[type];
  return (lists.chemicals || []).map(ch=>{
    const meta = chemMeta(ch.key);
    return {
      key: ch.key,
      label: ch.label || meta.label || ch.key,
      full: ch.label || meta.full || ch.key,
      unit: ch.unit || '',
      noStatus: true
    };
  });
}

function productListFor(type, customerId, bodyKey){
  const prefix = type === 'pool' ? 'pool' : (type === 'spa' ? 'spa' : 'fountain');
  const lists = customerId
    ? listsForBody(customerId, bodyKey || type, type)
    : chemConfig[type];
  return (lists.dosages || []).map(d=>({
    key: d.key,
    label: d.label || d.key,
    unit: d.unit || '',
    inputId: fieldId(prefix, 'dose', d.key)
  }));
}

// How tall the tab bar actually is, so the step bar can sit right on it
function measureBottomBar(){
  const bar = document.querySelector('.bottombar');
  if(bar){
    const h = Math.round(bar.getBoundingClientRect().height);
    if(h > 0) document.documentElement.style.setProperty('--bottombar-height', h + 'px');
  }
  // The step button sits on the tab bar; a message has to clear both, and the
  // step bar is not always there
  const step = document.getElementById('stepBar');
  const showing = step && step.style.display !== 'none' && step.offsetParent !== null;
  const sh = showing ? Math.round(step.getBoundingClientRect().height) : 0;
  document.documentElement.style.setProperty('--stepbar-height', sh + 'px');
}

function showToast(msg){
  try{ measureBottomBar(); }catch(e){}
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(()=>t.classList.remove('show'), 1800);
}

// Message-only dialog for when something simply can't proceed
function alertDialog(message, title){
  return new Promise((resolve)=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.style.zIndex = '420';
    overlay.innerHTML = `
      <div class="confirm-box" style="max-width:420px;">
        ${title ? '<h3 style="font-size:15px;margin:0 0 8px;">' + title + '</h3>' : ''}
        <p>${message}</p>
        <div class="btn-row">
          <button class="btn btn-primary" id="fieldAlertOk" style="flex:1;">OK</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const done = ()=>{ document.body.removeChild(overlay); resolve(); };
    overlay.querySelector('#fieldAlertOk').addEventListener('click', done);
    overlay.addEventListener('click', (e)=>{ if(e.target === overlay) done(); });
  });
}

function confirmDialog(message, confirmLabel){
  confirmLabel = confirmLabel || 'Delete';
  // The calendar voice's own "Delete this job?" window already asked (Dec 13)
  if(typeof acalAutoYes !== 'undefined' && acalAutoYes){ acalAutoYes = false; return Promise.resolve(true); }
  return new Promise((resolve)=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box">
        <p>${message}</p>
        <div class="btn-row">
          <button class="btn btn-ghost" id="confirmCancel">Cancel</button>
          <button class="btn btn-primary" id="confirmOk" style="background:var(--rust);">${confirmLabel}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const cleanup = (result)=>{
      document.body.removeChild(overlay);
      resolve(result);
    };
    overlay.querySelector('#confirmCancel').addEventListener('click', ()=>cleanup(false));
    overlay.querySelector('#confirmOk').addEventListener('click', ()=>cleanup(true));
    overlay.addEventListener('click', (e)=>{
      if(e.target === overlay) cleanup(false);
    });
  });
}

function hideStepBar(){
  const bar = document.getElementById('stepBar');
  if(bar) bar.style.display = 'none';
  document.body.classList.remove('has-step-bar');
  document.querySelectorAll('.step-back').forEach(b => b.remove());
}

function viewJustChanged(){
  return Date.now() - viewChangedAt < 400;
}

function refreshFromStorage(){
  if(liveRefreshPending) return;          // collapse a burst of changes into one
  liveRefreshPending = setTimeout(()=>{
    liveRefreshPending = null;
    try{
      customers = lsGet('customers') || customers;
      if(typeof renderHomeList === 'function' && currentViewName === 'home') renderHomeList();
      if(typeof renderServicedList === 'function') renderServicedList();
      if(typeof renderTechRoute === 'function'
         && document.getElementById('techRouteCard')
         && document.getElementById('techRouteCard').style.display !== 'none'){
        renderTechRoute();
      }
    }catch(e){ console.warn('Live refresh failed:', e); }
  }, 250);
}

// Shuts any customer briefing open on the route
function closeRouteBriefs(){
  document.querySelectorAll('.route-brief, .route-job-brief').forEach(p => p.remove());
  document.querySelectorAll('.chev').forEach(x => { x.textContent = '\u203A'; });
}

function homeDayHeld(){ return !!homeLeftAt && (Date.now() - homeLeftAt) < HOME_DAY_HOLD_MS; }

function backToTodayAfterAway(){
  try{
    if(document.hidden || !tabHiddenAt) return;
    const away = Date.now() - tabHiddenAt;
    if(away < AWAY_TO_TODAY_MS || currentViewName === 'home' || busyForOpenOnToday()) return;
    openOnToday();
    window.scrollTo(0, 0);
  }catch(e){}
}

// Today's list back on today whenever the app comes back to the front: from
// another app, the home screen, the phone waking, or the browser bringing the
// page back from its cache
function todayOnReturn(){
  try{
    if(document.hidden) return;
    if(currentViewName === 'home' && !busyForOpenOnToday() && !homeDayHeld()){
      const today = DAYS_OF_WEEK[new Date().getDay()];
      if(selectedHomeDay !== today || weekOffset !== 0){
        selectedHomeDay = today; weekOffset = 0;
        renderHomeList();
      }
    }
  }catch(e){}
}

function switchView(view, opts){
  opts = opts || {};
  // Leaving the Customer tab forgets a trip from the calendar (Oct 26)
  if(view !== 'customers') window.acalReturnTo = null;
  if(view !== 'technicians' && typeof techOrderPending !== 'undefined' && techOrderPending) endTechOrder();
  const cameFrom = currentViewName;
  if(cameFrom === 'home' && view !== 'home') homeLeftAt = Date.now();      // Nov 6: see homeDayHeld
  // Leaving the calendar: it comes back on the current month, nothing selected (Nov 9)
  if(cameFrom === 'home' && view !== 'home' && typeof acalMonth !== 'undefined'){ acalMonth = ''; acalSel = ''; acalJobMenu = false; }
  if(view === 'home' && cameFrom !== 'home' && typeof acalMode !== 'undefined' && acalMode === 'calendar'){
    acalMonth = ''; acalSel = ''; acalJobMenu = false;
    setTimeout(()=>{ try{ acalDraw(); }catch(e){} }, 0);
  }
  if(cameFrom && cameFrom !== view && TAB_KEEPS.indexOf(cameFrom) !== -1){
    // Left when the app went to the background, if it did while on this tab
    tabLeftAt[cameFrom] = (tabHiddenAt > viewEnteredAt) ? tabHiddenAt : Date.now();
    tabScrollAt[cameFrom] = window.scrollY;
  }
  // Back within 30 seconds: as it was left. Opening a particular report
  // (skipRefresh) still shows that report.
  const keepAsLeft = !opts.skipRefresh && TAB_KEEPS.indexOf(view) !== -1 && cameFrom !== view
    && !!tabLeftAt[view] && (Date.now() - tabLeftAt[view]) < (TAB_KEEP_MS_FOR[view] || TAB_KEEP_MS);
  if(view !== 'home' && currentViewName === 'home') closeRouteBriefs();

  // Leaving an open report to another tab — remember it so Today can bring it
  // back. Going to the route itself means they are done with it.
  if(currentViewName === 'visit' && view !== 'visit'){
    visitLeftOpenFor = (view === 'home') ? null : currentVisitCustomerId;
  }

  if(currentViewName && currentViewName !== view) rememberPlace();
  if(currentViewName !== view) viewEnteredAt = Date.now();
  currentViewName = view;
  if(view !== 'visit') lastNonVisitView = view;
  viewChangedAt = Date.now();
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-'+view).classList.add('active');
  // Land at the top, or where it was left when it's coming back as it was
  window.scrollTo(0, keepAsLeft ? (tabScrollAt[view] || 0) : 0);
  document.querySelectorAll('.tab').forEach(t=>{
    t.classList.toggle('active', t.dataset.view === view);
  });
  bottomTabMark();
  armBackButton();

  if(view !== 'visit'){
    captureVisitDraft();
    hideStepBar();
    visitVoiceController.stopListening();
    releaseVisitWakeLock();
  }
  if(view === 'technicians' && !keepAsLeft){
    selectedTechId = null;
    editingTechId = null;
    // ...and it opens on Technicians again, not Photo requirements (Oct 3),
    // as Customers opens on Customers
    const prCard = document.getElementById('photoRequireCard');
    if(prCard) prCard.style.display = 'none';
    document.getElementById('view-technicians').classList.remove('photos-mode');
    document.querySelectorAll('#techMainTabs [data-techmain]').forEach(b=>{
      b.className = 'btn ' + (b.dataset.techmain === 'list' ? 'btn-primary' : 'btn-ghost');
    });
    renderTechList();
  }
  // Back to a technician's route as it was left: drawn again from what's saved
  // (a drag left unanswered was let go on the way out)
  if(view === 'technicians' && keepAsLeft && selectedTechId && !editingTechId){
    try{ renderTechRoute(); }catch(e){}
  }
  if(view === 'customers' && !keepAsLeft){
    // A search typed before leaving doesn't stay once the minute is up
    const search = document.getElementById('adminCustomerSearch');
    if(search) search.value = '';
    adminCustomerSearchTerm = '';
    const clear = document.getElementById('btnClearAdminCustomerSearch');
    if(clear) clear.style.display = 'none';
    renderCustomerList();
    hideCustomerForm();
    // ...and it opens on Customers again, not WorkCenter (Oct 2)
    try{ if(typeof showCustomerPane === 'function') showCustomerPane('list'); }catch(e){}
  }
  if(view === 'report' && !opts.skipRefresh && !keepAsLeft){
    // Nor the customer searched for on Report
    const sel = document.getElementById('reportCustomerSelect');
    if(sel) sel.value = '';
    const search = document.getElementById('reportCustomerSearch');
    if(search) search.value = '';
    const clear = document.getElementById('btnClearReportCustomer');
    if(clear) clear.style.display = 'none';
    // ...and the page back as it starts: no dates, no report, no buttons
    const dates = document.getElementById('reportReadingSelect');
    if(dates) dates.innerHTML = '<option value="">mm/dd/yyyy</option>';
    try{ availableReportDates = []; reportDateDays = []; }catch(e){}
    const out = document.getElementById('reportOutput');
    if(out) out.innerHTML = '';
    ['reportActions', 'btnSharePhoto', 'reportDateHint'].forEach(id=>{
      const el = document.getElementById(id); if(el) el.style.display = 'none';
    });
    // ...and no rows: they belonged to the customer just cleared (Oct 3)
    try{ reportRowsCustomer = null; reportRowsList = []; reportOpenKey = null; putReportBackHome(); drawReportRows(); }catch(e){}
    refreshReportSelectors();
  }
  if(view === 'report' && !isAdminUser()) document.getElementById('reportModeReports').style.display = 'block';
  if(view === 'options') renderOfflineStatus();
  if(view === 'home'){
    // Coming back to Today starts clean: a briefing left open on a customer
    // is closed. The route itself is only redrawn when something changed, so
    // the panel has to be closed here rather than waiting for a redraw.
    closeRouteBriefs();
    // From another tab, Today opens on today, whatever day was being looked
    // at before. Coming back from a visit keeps the day that visit was on.
    if(cameFrom && cameFrom !== 'home' && cameFrom !== 'visit' && !homeDayHeld()){
      selectedHomeDay = DAYS_OF_WEEK[new Date().getDay()];
      weekOffset = 0;
    }
    renderHomeList();
  }
  if(view === 'serviced' && !keepAsLeft){
    servicedDayOffset = 0;             // always arrives on today
    renderServicedList();
  }
  if(view === 'report' && isAdminUser() && !keepAsLeft){
    // The tab always opens on Serviced today. Arriving from a customer row or
    // a technician's route goes straight to the report itself, so those pass
    // skipRefresh and pick the mode themselves.
    // skipRefresh means a specific report is being opened, so show it.
    // Tapping the tab itself always lands on Serviced today.
    setReportMode(opts.skipRefresh ? 'reports' : 'serviced');
  }
}

// Is there a report with actual work in it, waiting to be finished? Used to
// decide whether tapping Today should resume it rather than show the route.
function reportInProgress(){
  if(!viewingToday()) return false;
  if(!visitDraft || !visitDraft.customerId) return false;
  const cust = customers.find(x => x.id === visitDraft.customerId);
  if(!cust) return false;

  // A body of water already submitted counts
  if(pendingVisit && pendingVisit.customerId === visitDraft.customerId
     && Object.keys(pendingVisit.doneSections || {}).length > 0) return true;

  // So does anything typed but not yet submitted
  const vals = visitDraft.values || {};
  return Object.keys(vals).some(k => vals[k] !== '' && vals[k] !== undefined);
}

// Job rows in a dark colour get light words throughout (Nov 1)
function cbMarkRow(row, kind){
  if(!CB_ON || !row) return;
  if(CB_JOB[cbKindKey(kind)][1] === '#FFFFFF') row.classList.add('cb-dark-row');
}

function lsSet(key, value){
  try{
    localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    // Never let telling sync about a change get in the way of the save itself
    // Finishing a work order or filter clean is sent straight away too (Oct 3;
    // it used to wait for the once-a-minute sync)
    if(key === 'customers' || key === 'tasks' || key === 'rescheduledVisits'
     || key === 'scheduledWorkOrders' || key === 'scheduledFilterCleans' || key === 'scheduledPoolDrains' || key === 'jobSubmissions'
     || key.indexOf('readings:') === 0 || key.indexOf('spaReadings:') === 0
     || key.indexOf('fountainReadings:') === 0 || key.indexOf('skippedVisits:') === 0){
      try{ if(typeof fieldNoteLocalChange === 'function') fieldNoteLocalChange(); }catch(e){ weirProblem('lsSet', e); }
    }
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

function deviceGet(key){
  try{ return JSON.parse(localStorage.getItem(DEVICE_PREFIX + key)); }catch(e){ return null; }
}

// The admin extras (Technicians, Customer and Report tabs, Save report, the
// admin settings) show only for someone signed in with admin access. Where the
// technician app and the admin app used to behave differently, technicians
// keep the technician app's way and admins the admin app's.
function isAdminUser(){
  let u = null;
  try{ u = currentUser; }catch(e){}
  // A signed-in person always carries isAdmin, decided by the server
  if(u && typeof u === 'object' && 'isAdmin' in u) return !!u.isAdmin;
  // Before anyone has signed in on this load: whoever last signed in here
  const m = deviceGet('membership');
  return !!(m && m.full_access);
}

   // WorkCenter first (Nov 2)
function bottomTabPane(view, second){
  try{
    if(currentViewName !== view) return;
    if(view === 'home') showHomeTab(second ? 'calendar' : 'today');
    else if(view === 'report') setReportMode(second ? 'reports' : 'serviced');
    else if(view === 'customers'){
      // WorkCenter is the top page (Nov 2), opening on Quote as its button does
      if(!second){
        const w = document.getElementById('custPaneWork');
        const showing = w && w.style.display !== 'none';
        if(!showing && !(typeof awcEdit !== 'undefined' && awcEdit)){ awcKind = 'Quote'; awcView = 'main'; awcShown = 20; }
      }
      showCustomerPane(second ? 'list' : 'work');
    }
    else if(view === 'technicians'){
      const b = document.querySelector('#techMainTabs [data-techmain="' + (second ? 'photos' : 'list') + '"]');
      if(b){ viewChangedAt = 0; b.click(); }
    }
  }catch(e){ weirProblem('bottomTabPane', e); }
}

// Pressed again while open (Oct 30): the tab switches to its other page,
// back and forth with each press
function bottomTabOnSecond(view){
  try{
    if(view === 'home') return acalMode === 'calendar';
    if(view === 'report') return reportMode === 'reports';
    if(view === 'customers'){ const w = document.getElementById('custPaneWork'); return !(!!w && w.style.display !== 'none' && getComputedStyle(w).display !== 'none'); }   // Customers is the second page now (Nov 2)
    if(view === 'technicians') return document.getElementById('view-technicians').classList.contains('photos-mode');
  }catch(e){ weirProblem('bottomTabOnSecond', e); }
  return false;
}

function bottomTabCycle(view){ bottomTabPane(view, !bottomTabOnSecond(view)); }

// The open tab shows which of its two words is the page on screen: that word in a green chip (Dec 16)
function bottomTabMark(){
  try{
    document.querySelectorAll('.bottombar .tab').forEach(tab=>{
      const words = tab.querySelectorAll('[data-tabword]');
      if(!words.length) return;
      // Inside a customer's report or job (the visit page) the tab it was opened from keeps its mark (Dec 17)
      const open = tab.classList.contains('active') || (currentViewName === 'visit' && tab.dataset.view === lastNonVisitView);
      const second = open ? bottomTabOnSecond(tab.dataset.view) : false;
      words.forEach(w=>{
        const sel = open && (w.dataset.tabword === '1') === second;
        w.classList.toggle('tabword-on', sel);
        const want = sel ? '1' : '';
        if(w.dataset.marked !== want){ w.dataset.marked = want; }
      });
    });
  }catch(e){ weirProblem('bottomTabMark', e); }
}

function bottomTabWords(admin){
  document.querySelectorAll('.bottombar .tab').forEach(t=>{
    const words = BOTTOM_TAB_WORDS[t.dataset.view];
    if(!words) return;
    if(!t.dataset.oneWord) t.dataset.oneWord = (t.lastChild && t.lastChild.textContent || '').trim();
    const two = admin && t.dataset.view !== 'serviced';
    if(two === (t.dataset.twoWords === '1')) return;
    t.dataset.twoWords = two ? '1' : '';
    const dot = '<i>&#9679;</i>';
    if(!two){ t.innerHTML = dot + t.dataset.oneWord; return; }
    t.innerHTML = dot + '<span data-tabword="0" style="display:block;line-height:1.2;">' + words[0] + '</span>'
      + '<span style="display:block;width:60%;margin:2px auto;border-top:1px solid #CFDCD9;"></span>'
      + '<span data-tabword="1" style="display:block;line-height:1.2;">' + words[1] + '</span>';
    // (A press on either word is handled with the tab's own press: the top
    // page from another tab, the other page when it's already open.)
  });
  bottomTabMark();   // marked the moment the words are drawn, not on the next check (Dec 17)
}

function applyRoleUI(){
  const admin = isAdminUser();
  try{ bottomTabWords(admin); }catch(e){}
  const show = (id, on, how)=>{ const el = document.getElementById(id); if(el) el.style.display = on ? (how || '') : 'none'; };
  document.querySelectorAll('.tab[data-view="customers"], .tab[data-view="report"]')
    .forEach(b => { b.style.display = admin ? '' : 'none'; });
  document.querySelectorAll('.tab[data-view="serviced"]')
    .forEach(b => { b.style.display = admin ? 'none' : ''; });
  applyTechniciansTabVisibility();
  // Settings
  show('adminSettingsCards', admin, 'block');
  // Today | Calendar for admins only (Oct 25); a technician always sees Today
  show('homeTabCard', admin, 'block');
  if(!admin && typeof acalMode !== 'undefined' && acalMode === 'calendar'){ try{ showHomeTab('today'); }catch(e){} }
  show('backupRestoreCard', admin, 'block');
  show('voiceButtonCard', admin, 'block');
  show('techVoiceCard', !admin, 'block');
  // Report view: the admin's search and Serviced/Reports switch, the
  // technician's plain customer list
  show('reportModeCard', admin, 'block');
  show('recentReadingsCard', admin, 'block');
  show('servicedTechSel', admin, 'block');
  show('reportCustomerSearch', admin, 'block');
  if(!admin){ show('btnClearReportCustomer', false); show('reportCustomerSuggestions', false); }
  show('reportCustomerSelect', !admin, 'block');
  show('btnReportDatePicker', admin, 'flex');
  // Serviced: its own tab for a technician, inside Report for an admin
  const serviced = document.getElementById('reportModeServiced');
  const reports = document.getElementById('reportModeReports');
  const techHome = document.getElementById('view-serviced');
  if(serviced && reports && techHome){
    if(admin){
      if(serviced.parentElement !== reports.parentElement) reports.parentElement.insertBefore(serviced, reports.nextSibling);
      serviced.style.display = (typeof reportMode !== 'undefined' && reportMode === 'serviced') ? 'block' : 'none';
      reports.style.display = serviced.style.display === 'block' ? 'none' : 'block';
    } else {
      if(serviced.parentElement !== techHome) techHome.appendChild(serviced);
      serviced.style.display = 'block';
      reports.style.display = 'block';
    }
  }
  const changed = roleShown !== null && roleShown !== admin;
  roleShown = admin;
  // Admin access switched on or off while the app was open: leave anything
  // the other kind of user has, and redraw
  if(changed){
    const view = (typeof currentViewName === 'string') ? currentViewName : 'home';
    const adminOnly = ['technicians','customers','report'];
    if((!admin && adminOnly.includes(view)) || (admin && view === 'serviced')) switchView('home');
    else if(view === 'home'){ try{ renderHomeList(); }catch(e){} }
  }
}

// Admin access can change at the office; the phone learns it when it checks
// the account (signal back, app reopened, every sync)
function refreshSignedInRole(){
  let u = null;
  try{ u = currentUser; }catch(e){ weirProblem('refreshSignedInRole', e); }
  if(!u) return;
  const now = fieldCurrentUser();
  if(!now || now.id !== u.id) return;
  if(!!now.isAdmin === !!u.isAdmin) return;
  u.isAdmin = !!now.isAdmin;
  if(u.isAdmin) adminStartOnOwnRoute();
  applyRoleUI();
}

// Asks the office for this person's access now, and switches the tabs the
// moment the answer is back (not after a guessed wait). Run with every sync,
// when the app comes back to the front, and when signal returns.
async function checkAccessNow(){
  try{ await fieldCheckAccount(false, reason => adminLogout(fieldGoneMessage(reason))); }catch(e){ weirProblem('checkAccessNow', e); }
  refreshSignedInRole();
}

// ---- From the technician app, used by its versions above ----
function servicedForDay(c, dayISO){
  if(Array.isArray(c.servicedFor) && c.servicedFor.length){
    return servicedForCovers(c, dayISO);
  }
  return !!(c.lastServicedDate && c.lastServicedDate >= dayISO);
}

function techVersion_renderStripGeneric(chemList, type, containerId){
  const strip = document.getElementById(containerId);
  if(!strip) return;
  strip.innerHTML = '';
  chemList.forEach(chem=>{
    const el = document.getElementById(fieldId(type, 'chem', chem.key));
    const val = el ? el.value : '';
    const hasValue = val !== '' && val !== undefined;
    const pad = document.createElement('div');
    pad.className = 'pad' + (hasValue ? ' filled' : '');
    pad.innerHTML = `<span class="pad-label">${chem.label}</span>
      <span class="pad-value">${hasValue ? val : '—'}</span>`;
    strip.appendChild(pad);
  });
}

function deviceSet(key, value){
  try{
    if(value === null || value === undefined) localStorage.removeItem(DEVICE_PREFIX + key);
    else localStorage.setItem(DEVICE_PREFIX + key, JSON.stringify(value));
    return true;
  }catch(e){ return false; }
}

async function fieldFetch(path, opts, withSession){
  const o = opts || {};
  // Any headers the call adds of its own (Prefer, say) are kept (Oct 15)
  const headers = Object.assign({'apikey': FIELD_SUPABASE_KEY, 'Content-Type': 'application/json'}, o.headers || {});
  const s = deviceGet('session');
  if(withSession !== false && s && s.access_token) headers['Authorization'] = 'Bearer ' + s.access_token;
  // Nov 6: a call that gets no answer in time counts as having no signal. On a
  // weak connection a request can hang for a minute or more; the app then
  // waited that long before signing in offline or carrying on.
  const limit = o.timeoutMs || 25000;
  const ctl = (typeof AbortController !== 'undefined') ? new AbortController() : null;
  const timer = ctl ? setTimeout(()=>{ try{ ctl.abort(); }catch(e){ weirProblem('fieldFetch', e); } }, limit) : null;
  const init = Object.assign({}, o, {headers});
  delete init.timeoutMs;
  if(ctl && !init.signal) init.signal = ctl.signal;
  let res, body = null;
  try{
    res = await fetch(FIELD_SUPABASE_URL + path, init);
    try{ body = await res.json(); }catch(e){ weirProblem('fieldFetch', e); }
  }catch(e){
    if(timer) clearTimeout(timer);
    return {ok: false, status: 0, body: null, offline: true};
  }
  if(timer) clearTimeout(timer);
  // A struggling connection often answers with an error page or a server
  // error instead of failing outright. That is not the office saying no.
  if(!res.ok && (res.status === 408 || res.status === 429 || res.status >= 500)){
    return {ok: false, status: res.status, body: body, offline: true};
  }
  return {ok: res.ok, status: res.status, body};
}

function fieldCrypto(){
  return (typeof crypto !== 'undefined' && crypto.subtle) ? crypto : null;
}

function fieldBytesToHex(buf){
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

async function fieldScramble(password, saltHex){
  const c = fieldCrypto();
  if(!c) return null;
  const enc = new TextEncoder();
  const salt = new Uint8Array((saltHex.match(/../g) || []).map(h => parseInt(h, 16)));
  const key = await c.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await c.subtle.deriveBits(
    {name: 'PBKDF2', salt: salt, iterations: FIELD_PBKDF2_ROUNDS, hash: 'SHA-256'}, key, 256);
  return fieldBytesToHex(bits);
}

function fieldSavedLogins(){
  const list = deviceGet('logins');
  return Array.isArray(list) ? list : [];
}

// Remember this technician on this phone, so they can sign in again with no signal
async function fieldRememberLogin(company, username, password, membership, refreshToken){
  const c = fieldCrypto();
  if(!c) return;
  const salt = fieldBytesToHex(c.getRandomValues(new Uint8Array(16)));
  const scrambled = await fieldScramble(password, salt);
  if(!scrambled) return;
  const keep = fieldSavedLogins().filter(l => !(l.companyId === company.id
    && String(l.username).toLowerCase() === String(username).trim().toLowerCase()));
  keep.unshift({companyId: company.id, username: String(username).trim(), salt: salt,
                scrambled: scrambled, rounds: FIELD_PBKDF2_ROUNDS, membership: membership,
                refresh: refreshToken || null, savedAt: new Date().toISOString()});
  deviceSet('logins', keep.slice(0, FIELD_SAVED_LOGINS));
}

// Signing in offline reuses the way back to the server this phone was given
// last time it signed in with signal. It is swapped for a fresh one every time
// the phone reconnects, and thrown away the moment the server says no.
function fieldRememberRefresh(refreshToken){
  const m = deviceGet('membership');
  const company = deviceGet('company');
  if(!m || !company || !refreshToken) return;
  const list = fieldSavedLogins();
  let touched = false;
  list.forEach(l=>{
    if(l.companyId === company.id && String(l.username).toLowerCase() === String(m.username || '').toLowerCase()){
      l.refresh = refreshToken;
      touched = true;
    }
  });
  if(touched) deviceSet('logins', list);
}

function fieldForgetLogin(companyId, username){
  deviceSet('logins', fieldSavedLogins().filter(l => !(l.companyId === companyId
    && String(l.username).toLowerCase() === String(username || '').trim().toLowerCase())));
}

// Same-length comparison, so how much matches cannot be measured
function fieldSameSecret(a, b){
  if(typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let diff = 0;
  for(let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function fieldSignInOffline(company, username, password, needAdmin){
  const saved = fieldSavedLogins().find(l => l.companyId === company.id
    && String(l.username).toLowerCase() === String(username).trim().toLowerCase());
  if(!saved) return {ok: false, message: 'You need a connection the first time you sign in on this phone.'};
  const scrambled = await fieldScramble(password, saved.salt);
  if(!scrambled || !fieldSameSecret(scrambled, saved.scrambled)) return {ok: false, message: FIELD_NO_MATCH};
  const m = saved.membership;
  if(needAdmin && !(m && m.full_access)){
    return {ok: false, message: 'This app is for admins. Use the Weir technician app instead.'};
  }
  // No access token until there is signal: the first call once the phone is
  // back online swaps this for a fresh session, or signs them out if the
  // account has been reset or removed
  deviceSet('membership', m);
  deviceSet('session', {access_token: null, refresh_token: saved.refresh || null, offline: true});
  return {ok: true, membership: m, offline: true};
}

function fieldStoreSession(body){
  if(!body || !body.access_token) return false;
  deviceSet('session', {
    access_token: body.access_token,
    refresh_token: body.refresh_token,
    user_id: body.user && body.user.id
  });
  deviceSet('needsSignIn', null);
  fieldRememberRefresh(body.refresh_token);
  return true;
}

function fieldRefresh(){
  if(!fieldRefreshInFlight){
    fieldRefreshInFlight = fieldRefreshOnce().then(r => { fieldRefreshInFlight = null; return r; },
                                                    e => { fieldRefreshInFlight = null; throw e; });
  }
  return fieldRefreshInFlight;
}

async function fieldRefreshOnce(){
  const s = deviceGet('session');
  if(!s || !s.refresh_token) return 'revoked';
  const sent = s.refresh_token;
  const res = await fieldFetch('/auth/v1/token?grant_type=refresh_token', {
    method: 'POST', body: JSON.stringify({refresh_token: sent}), timeoutMs: 10000
  }, false);
  if(res.offline) return 'offline';
  if(res.ok && fieldStoreSession(res.body)) return true;
  // Refused. If another refresh got in first and already stored a newer token,
  // that is not a refusal at all.
  const now = deviceGet('session');
  if(now && now.access_token && now.refresh_token && now.refresh_token !== sent) return true;
  // Only a clear "no" from the server counts; anything else is a bad signal
  if(res.status === 400 || res.status === 401 || res.status === 403) return 'revoked';
  return 'offline';
}

async function fieldAuthed(path, opts){
  const s = deviceGet('session');
  if(s && !s.access_token && s.refresh_token){
    const first = await fieldRefresh();
    if(first === 'offline') return {ok: false, status: 0, body: null, offline: true};
    if(first !== true) return {ok: false, status: 401, body: null, revoked: true};
  }
  let res = await fieldFetch(path, opts);
  if(res.status === 401){
    const r = await fieldRefresh();
    if(r === true) res = await fieldFetch(path, opts);
    else if(r === 'offline') res = {ok: false, status: 0, body: null, offline: true};
    else res.revoked = true;
  }
  return res;
}

async function fieldLookupCompany(code){
  const res = await fieldFetch('/rest/v1/rpc/company_for_code', {
    method: 'POST', body: JSON.stringify({p_code: String(code || '').trim()})
  }, false);
  if(res.offline) return {ok: false, message: 'You need a connection to set up this phone.'};
  if(!res.ok || !res.body || !res.body.id) return {ok: false, message: "That company code wasn't found. Check it with your office."};
  return {ok: true, company: {id: res.body.id, name: res.body.name}};
}

async function fieldSignIn(username, password, needAdmin){
  const company = deviceGet('company');
  if(!company || !company.id) return {ok: false, message: 'Set up this phone with your company code first.'};
  const u = String(username || '').trim();
  if(!u || !password) return {ok: false, message: 'Enter your username and password.'};

  const addr = await fieldFetch('/rest/v1/rpc/sign_in_address', {
    method: 'POST', body: JSON.stringify({p_company_id: company.id, p_username: u}), timeoutMs: 6000
  }, false);
  if(addr.offline) return fieldSignInOffline(company, u, password, needAdmin);
  if(!addr.ok || typeof addr.body !== 'string' || !addr.body) return {ok: false, message: FIELD_NO_MATCH};

  const tok = await fieldFetch('/auth/v1/token?grant_type=password', {
    method: 'POST', body: JSON.stringify({email: addr.body, password: password}), timeoutMs: 8000
  }, false);
  if(tok.offline) return fieldSignInOffline(company, u, password, needAdmin);
  if(!tok.ok || !fieldStoreSession(tok.body)) return {ok: false, message: FIELD_NO_MATCH};

  const mem = await fieldAuthed('/rest/v1/rpc/my_membership', {method: 'POST', body: '{}'});
  const m = mem.ok ? mem.body : null;
  let refusal = null;
  if(!m || !m.technician_id || m.company_id !== company.id) refusal = "This account can't sign in here. Check with your office.";
  else if(m.removed) refusal = 'This sign-in has been removed. Check with your office.';
  else if(needAdmin && !m.full_access) refusal = 'This app is for admins. Use the Weir technician app instead.';
  if(refusal){
    await fieldSignOut();
    fieldForgetLogin(company.id, u);
    return {ok: false, message: refusal};
  }
  deviceSet('membership', m);
  // Remembered under the username actually signed in with, so it still works
  // with no signal next time
  await fieldRememberLogin(company, m.username || u, password, m, tok.body && tok.body.refresh_token);
  return {ok: true, membership: m};
}

async function fieldSignOut(){
  const s = deviceGet('session');
  if(s && s.access_token){
    try{ await fieldFetch('/auth/v1/logout', {method: 'POST'}); }catch(e){ weirProblem('fieldSignOut', e); }
  }
  deviceSet('session', null);
  deviceSet('membership', null);
}

// The signed-in technician, as the app uses it: their profile on this phone if
// there is one, with the server deciding their name, username and admin access
function fieldCurrentUser(){
  const s = deviceGet('session');
  const m = deviceGet('membership');
  // Signed in offline counts: there is no access token until there is signal
  const signedIn = s && (s.access_token || s.refresh_token || s.offline);
  if(!signedIn || !m || !m.technician_id || m.removed) return null;
  // Through the page's own storage helper, like every other read of profiles
  let techs = [];
  try{ techs = lsGet('technicians') || []; }catch(e){}
  const local = techs.find(t => t && t.id === m.technician_id) || {};
  const user = Object.assign({}, local, {
    id: m.technician_id,
    name: m.name || local.name || m.username,
    username: m.username,
    isAdmin: !!m.full_access
  });
  delete user.password;
  return user;
}

// Re-check the account whenever there is signal. Calls onGone(reason) when the
// phone must sign out: 'removed', 'signed-out' (password reset or account
// deleted) or 'not-admin'.
async function fieldCheckAccount(needAdmin, onGone){
  if(!deviceGet('session')) return;
  const res = await fieldAuthed('/rest/v1/rpc/my_membership', {method: 'POST', body: '{}'});
  if(res.offline) return;
  const company = deviceGet('company');
  let reason = null;
  if(res.revoked){
    // Nov 6: the phone could not renew its way back to the office. That is not
    // proof the account is gone (a refresh lost on a dropped signal looks the
    // same), so it does not sign anyone out in the middle of their work. The
    // app keeps working; the sign-in is renewed the next time it opens.
    deviceSet('needsSignIn', true);
    return;
  }
  else if(res.ok){
    const m = res.body;
    if(!m || !m.technician_id || (company && m.company_id !== company.id)) reason = 'signed-out';
    else if(m.removed) reason = 'removed';
    else if(needAdmin && !m.full_access) reason = 'not-admin';
    else deviceSet('membership', m);
  }
  if(reason){
    const m = deviceGet('membership');
    if(reason === 'removed'){
      // The customers on this phone go, but only once what it is holding has
      // reached the office. Until then it stays signed out and keeps trying.
      fieldStartWipe('removed', company ? company.id : null);
      if(onGone) onGone(reason);
      await fieldFinishWipe();
      return;
    }
    await fieldSignOut();
    // A reset or demoted account must not open this phone offline either
    if(m && company) fieldForgetLogin(company.id, m.username);
    if(onGone) onGone(reason);
  }
}

function fieldGoneMessage(reason){
  if(reason === 'removed') return 'Your sign-in was removed. Check with your office.';
  if(reason === 'not-admin') return 'Admin access was turned off for your account. Use the Weir technician app instead.';
  return 'You were signed out. Sign in again.';
}

// ---- The sign-in screen: company first, then username and password ----
function fieldLoginParts(){
  const u = document.getElementById('loginUsername');
  const p = document.getElementById('loginPassword');
  const b = document.getElementById('btnLogin');
  const wrap = el => (el && el.closest && el.closest('.field')) || el;
  return {user: wrap(u), pass: wrap(p), button: b, save: document.getElementById('loginSaveRow')};
}

// ---- Save my login ----
// The box keeps the username on this phone, so it is already typed next time. The
// password is never kept by the app: the phone's own password manager offers that,
// and the sign-in stays until Sign out. Kept on the device, never synced.
function fieldFillSavedLogin(companyId){
  try{
    const saved = deviceGet('savedLogin');
    const box = document.getElementById('loginSave');
    const u = document.getElementById('loginUsername');
    if(!saved){ if(box) box.checked = true; return; }
    if(box) box.checked = !!saved.save;
    if(saved.save && saved.username && String(saved.company || '') === String(companyId || '') && u && !u.value) u.value = saved.username;
  }catch(e){}
}

function fieldSaveLoginName(username){
  try{
    const box = document.getElementById('loginSave');
    const company = deviceGet('company');
    deviceSet('savedLogin', (!box || box.checked) ? {save: true, username: String(username || '').trim(), company: company && company.id || ''} : {save: false});
  }catch(e){}
}

function fieldShowError(msg){
  const err = document.getElementById('loginError');
  if(!err) return;
  err.textContent = msg || '';
  err.style.display = msg ? 'block' : 'none';
}

function fieldRenderLogin(){
  const parts = fieldLoginParts();
  if(!parts.user || !parts.button) return;
  let row = document.getElementById('loginCompanyRow');
  if(!row){
    const holder = document.createElement('div');
    holder.innerHTML = '<div id="loginCompanyRow" style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin:0 0 14px;padding:9px 12px;border:1px solid #D9E3E1;border-radius:10px;font-size:13px;">'
      + '<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">'
      + '<span style="color:#5E7371;">Company</span> <strong id="loginCompanyName"></strong></span>'
      + '<button type="button" id="btnLoginChangeCompany" style="border:none;background:none;color:#16585C;font-weight:600;font-size:13px;cursor:pointer;padding:4px;flex-shrink:0;">Change</button>'
      + '</div>'
      + '<div id="loginCompanyStep" style="display:none;margin:0 0 6px;">'
      + '<p style="font-size:13px;color:#5E7371;margin:0 0 10px;">Enter the company code from your office, or open the setup link they sent you.</p>'
      + '<div class="field"><label>Company code</label><input id="loginCompanyCode" autocomplete="off" autocapitalize="characters" placeholder="K7WQ2M" style="text-transform:uppercase;"></div>'
      + '<p id="loginCompanyFound" style="display:none;font-size:14px;margin:0 0 12px;"></p>'
      + '<button type="button" class="btn btn-primary" id="btnLoginCompany" style="width:100%;">Continue</button>'
      + '<button type="button" class="btn btn-ghost" id="btnLoginCompanyBack" style="width:100%;margin-top:8px;display:none;">Back</button>'
      + '</div>';
    while(holder.firstChild) parts.user.parentNode.insertBefore(holder.firstChild, parts.user);
    row = document.getElementById('loginCompanyRow');

    document.getElementById('btnLoginChangeCompany').addEventListener('click', ()=> fieldShowCompanyStep(true));
    document.getElementById('btnLoginCompanyBack').addEventListener('click', ()=>{ fieldPendingCompany = null; fieldRenderLogin(); });
    document.getElementById('btnLoginCompany').addEventListener('click', fieldCompanyContinue);
    document.getElementById('loginCompanyCode').addEventListener('keydown', e => { if(e.key === 'Enter') fieldCompanyContinue(); });
  }
  const company = deviceGet('company');
  if(company && company.id){
    document.getElementById('loginCompanyName').textContent = company.name || '';
    row.style.display = 'flex';
    document.getElementById('loginCompanyStep').style.display = 'none';
    [parts.user, parts.pass, parts.save, parts.button].forEach(el => { if(el) el.style.display = ''; });
    fieldFillSavedLogin(company.id);
  } else {
    fieldShowCompanyStep(false);
  }
}

function fieldShowCompanyStep(canGoBack){
  const parts = fieldLoginParts();
  fieldPendingCompany = null;
  document.getElementById('loginCompanyRow').style.display = 'none';
  document.getElementById('loginCompanyStep').style.display = 'block';
  document.getElementById('loginCompanyFound').style.display = 'none';
  document.getElementById('btnLoginCompany').textContent = 'Continue';
  document.getElementById('btnLoginCompanyBack').style.display = canGoBack && deviceGet('company') ? 'block' : 'none';
  document.getElementById('loginCompanyCode').value = '';
  [parts.user, parts.pass, parts.save, parts.button].forEach(el => { if(el) el.style.display = 'none'; });
  fieldShowError('');
}

async function fieldCompanyContinue(){
  const btn = document.getElementById('btnLoginCompany');
  if(fieldPendingCompany){
    await fieldUseCompany(fieldPendingCompany);
    return;
  }
  btn.disabled = true;
  const found = await fieldLookupCompany(document.getElementById('loginCompanyCode').value);
  btn.disabled = false;
  if(!found.ok){ fieldShowError(found.message); return; }
  fieldShowError('');
  fieldPendingCompany = found.company;
  const shown = document.getElementById('loginCompanyFound');
  shown.textContent = '';
  const strong = document.createElement('strong');
  strong.textContent = found.company.name;
  shown.appendChild(document.createTextNode('Company: '));
  shown.appendChild(strong);
  shown.style.display = 'block';
  btn.textContent = 'Use this company';
}

// Switching company signs out whoever was signed in. This phone's customers and
// visits are not touched here: they are not on the server yet, so wiping them
// would lose them for good.
async function fieldUseCompany(company){
  const old = deviceGet('company');
  if(old && old.id !== company.id){
    // The old company's customers go, once whatever this phone was holding for
    // them has reached their office
    if(typeof fieldPendingCount === 'function'){
      let pending = 0;
      try{ pending = fieldPendingCount(); }catch(e){}
      if(pending && typeof fieldFinishWipe === 'function'){
        fieldStartWipe('company', old.id);
        const done = await fieldFinishWipe();
        if(!done){
          const anyway = await fieldConfirm(pending + (pending === 1 ? ' change has' : ' changes have')
            + ' not reached ' + fieldEscape(old.name) + ' yet. Switching now loses '
            + (pending === 1 ? 'it' : 'them') + '. Switch anyway?');
          if(!anyway){ deviceSet('wipe', null); return; }
        }
      }
      if(typeof fieldWipeCompanyData === 'function') await fieldWipeCompanyData();
      deviceSet('wipe', null);
    }
    await fieldSignOut();
    if(typeof fieldOnSignedOut === 'function') fieldOnSignedOut();
  }
  deviceSet('company', {id: company.id, name: company.name});
  fieldPendingCompany = null;
  fieldRenderLogin();
  const u = document.getElementById('loginUsername');
  if(u) u.focus();
}

// A setup link: ?company=CODE. Taken off the address afterwards so a bookmark
// or a reload doesn't repeat it.
async function fieldHandleSetupLink(){
  let code = null;
  try{ code = new URLSearchParams(location.search).get('company'); }catch(e){ weirProblem('fieldHandleSetupLink', e); }
  if(!code) return;
  try{
    const url = new URL(location.href);
    url.searchParams.delete('company');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  }catch(e){}
  const found = await fieldLookupCompany(code);
  if(!found.ok){ fieldShowError(found.message); return; }
  const old = deviceGet('company');
  if(old && old.id === found.company.id) return;
  if(old){
    const ok = await fieldConfirm('This phone is set up for ' + fieldEscape(old.name) + '. Switch it to '
      + fieldEscape(found.company.name) + '? Whoever is signed in will be signed out.');
    if(!ok) return;
  }
  await fieldUseCompany(found.company);
}

function fieldEscape(s){
  return String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}

function fieldConfirm(message){
  if(typeof confirmDialog === 'function') return confirmDialog(message, 'Switch');
  return Promise.resolve(window.confirm(message));
}

function syncImplode(flat){
  const out = {}, lists = {};
  Object.keys(flat).forEach(key=>{
    const at = key.indexOf(SYNC_SEP);
    if(at === -1){ out[key] = flat[key]; return; }
    const field = key.slice(0, at), sub = key.slice(at + 1);
    const l = lists[field] || (lists[field] = {order: null, items: new Map()});
    if(sub === SYNC_ORDER) l.order = flat[key];
    else l.items.set(sub, flat[key]);
  });
  Object.keys(lists).forEach(field=>{
    const l = lists[field], arr = [];
    (Array.isArray(l.order) ? l.order : []).forEach(id=>{
      id = String(id);
      if(l.items.has(id)){ arr.push(l.items.get(id)); l.items.delete(id); }
    });
    l.items.forEach(it => arr.push(it));
    out[field] = arr;
  });
  return out;
}

function syncFieldHashes(c){
  const flat = syncExplode(c), f = {};
  Object.keys(flat).forEach(k=>{ f[k] = syncHash(flat[k]); });
  return f;
}

function syncMergeLocal(serverData, localRec, pending){
  const flat = syncExplode(serverData);
  const mine = syncExplode(localRec || {});
  Object.keys(pending || {}).forEach(key=>{
    if(key === '_deleted') return;
    if(key in mine) flat[key] = mine[key];
    else delete flat[key];
  });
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

// ---- What this phone knows about the server ----
// Kept per company and per technician, so a shared phone keeps them apart, and
// under the device prefix so it never lands in a backup.
function syncStateKey(){
  const c = deviceGet('company'), m = deviceGet('membership');
  if(!c || !m) return null;
  return 'sync:' + c.id + ':' + (m.technician_id || 'unknown');
}

function loadFieldSyncState(){
  const key = syncStateKey();
  const s = key ? deviceGet(key) : null;
  const base = (s && typeof s === 'object') ? s : {};
  return {
    pulledOnce: base.pulledOnce === true,
    backupAt: base.backupAt || null,
    lastSyncedAt: base.lastSyncedAt || null,
    // When the phone last reached the office at all, and what went wrong on the
    // way, if anything. Kept apart so the card can never say "up to date" while
    // something quietly failed.
    lastReachedAt: base.lastReachedAt || null,
    lastTrouble: base.lastTrouble || null,
    unknownHere: base.unknownHere || {},
    lastRefusedAt: base.lastRefusedAt || null,
    lastRefusedName: base.lastRefusedName || null,
    lastRefusedWhy: base.lastRefusedWhy || null,
    customers: base.customers || {cursor: null, known: {}, seen: {}, edits: {}},
    records: base.records || {cursor: null, known: {}, seen: {}},
    work: base.work || {known: {}, seen: {}, edits: {}, refused: {}},
    visits: base.visits || {sent: {}},
    photos: base.photos || {sent: {}}
  };
}

function saveFieldSyncState(state){
  const key = syncStateKey();
  if(!key) return false;
  return deviceSet(key, state);
}

function fieldBackupDb(){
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

function fieldCollectBackup(){
  const data = {};
  for(let i = 0; i < localStorage.length; i++){
    const k = localStorage.key(i);
    if(k && k.indexOf(STORAGE_PREFIX) === 0) data[k.slice(STORAGE_PREFIX.length)] = localStorage.getItem(k);
  }
  return {app: 'Weir', createdAt: new Date().toISOString(), data: data};
}

async function fieldFirstSyncBackup(companyId){
  const db = await fieldBackupDb();
  const key = 'before-first-sync:' + companyId;
  const existing = await new Promise((resolve, reject)=>{
    const r = db.transaction('backups', 'readonly').objectStore('backups').get(key);
    r.onsuccess = ()=> resolve(r.result || null);
    r.onerror = ()=> reject(r.error);
  });
  if(existing) return existing.payload.createdAt;
  const payload = fieldCollectBackup();
  await new Promise((resolve, reject)=>{
    const tx = db.transaction('backups', 'readwrite');
    tx.objectStore('backups').put({key, payload});
    tx.oncomplete = ()=> resolve();
    tx.onerror = ()=> reject(tx.error);
    tx.onabort = ()=> reject(tx.error);
  });
  return payload.createdAt;
}

function syncVisitInProgress(){
  try{ return typeof currentVisitCustomerId !== 'undefined' && !!currentVisitCustomerId; }catch(e){ return false; }
}

function syncApplySettings(company){
  const settings = lsGet('settings') || {};
  SYNC_COMPANY_SETTINGS.forEach(key=>{ if(key in company) settings[key] = company[key]; });
  if(!lsSet('settings', settings)) return false;
  if(typeof appSettings === 'object' && appSettings) Object.assign(appSettings, settings);
  return true;
}

// Called when a visit ends, so anything held is applied then
function syncApplyHeldSettings(){
  if(!syncHeldSettings) return;
  const held = syncHeldSettings;
  syncHeldSettings = null;
  syncApplySettings(held);
}

function syncApplyRecord(kind, id, data, deleted, agreed){
  const workList = (typeof SYNC_WORK_LISTS !== 'undefined')
    ? SYNC_WORK_LISTS.find(([, k]) => k === kind) : null;
  if(workList){
    const key = workList[0];
    const list = lsGet(key) || [];
    const i = list.findIndex(x => x && String(x.id) === String(id));
    if(deleted){ if(i === -1) return true; list.splice(i, 1); }
    else if(i === -1) list.push(Object.assign({}, data));
    else {
      // Anything ticked off or moved here that has not gone up yet stays as it
      // is — including a change made while this very download was in flight,
      // which is why each field is compared with what the server last agreed.
      const merged = Object.assign({}, data);
      const was = agreed || {};
      // Every field this phone holds, and every field the server last agreed
      const fields = new Set(Object.keys(list[i]).concat(Object.keys(was)));
      fields.forEach(field=>{
        const mineNow = list[i][field];
        if(was[field] !== undefined && syncHash(mineNow) === was[field]) return;  // nothing unsent
        if(was[field] === undefined && mineNow === undefined) return;
        if(mineNow !== undefined) merged[field] = mineNow;
        else delete merged[field];
      });
      list[i] = merged;
    }
    const wasList = syncStableString(lsGet(key) || []);
    if(syncStableString(list) === wasList) return true;      // nothing new here
    syncApplyingRemote = true;
    const wrote = lsSet(key, list);
    syncApplyingRemote = false;
    if(!wrote) return false;
    if(key === 'scheduledFilterCleans' || key === 'scheduledPoolDrains'){ try{ refreshNcLastDone(); }catch(e){ weirProblem('syncApplyRecord', e); } }
    try{ if(typeof renderRouteTasks === 'function') renderRouteTasks(); }catch(e){ weirProblem('syncApplyRecord', e); }
    try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){ weirProblem('syncApplyRecord', e); }
    if(key === 'scheduledWorkOrders'){
      try{ const el = document.getElementById('awcWoNumber'); if(el) el.textContent = '#' + String(awcNextWorkOrderNumber()).padStart(4, '0'); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    return true;
  }
  if(kind === 'technician'){
    const list = lsGet('technicians') || [];
    const i = list.findIndex(t => t && String(t.id) === String(id));
    if(deleted){
      if(i === -1) return true;
      list.splice(i, 1);
    } else if(i === -1){
      list.push(Object.assign({}, data));
    } else {
      list[i] = Object.assign({}, data);
    }
    if(!lsSet('technicians', list)) return false;
    try{ if(typeof technicians !== 'undefined') technicians = list; }catch(e){ weirProblem('syncApplyRecord', e); }
    // Whoever is signed in keeps their own settings up to date
    try{
      const m = deviceGet('membership');
      if(m && String(m.technician_id) === String(id) && typeof currentUser !== 'undefined' && currentUser){
        currentUser = fieldCurrentUser();
      }
    }catch(e){ weirProblem('syncApplyRecord', e); }
    return true;
  }
  if(kind === 'company'){
    if(deleted) return true;
    let ok = true;
    SYNC_COMPANY_DETAIL_KEYS.forEach(key=>{ if(key in data && !lsSet(key, data[key])) ok = false; });
    return ok;
  }
  if(kind === 'setup'){
    if(deleted || !('value' in data)) return true;
    // The office's own lists (Oct 14): the website's filter clean groups, drain
    // calendar, quotes sent and email wording. The phones get the jobs made from
    // them, so these aren't kept here, which saves the phone's room.
    if(OFFICE_ONLY_SETUP.indexOf(id) !== -1) return true;
    // Emails that didn't go out: added to, never swapped, so a failure noted
    // here and not yet sent isn't lost (Oct 8)
    if(id === 'emailFailures'){
      const here = lsGet('emailFailures') || {};
      return lsSet('emailFailures', Object.assign({}, here, (data.value && typeof data.value === 'object') ? data.value : {}));
    }
    if(id === 'routeOrders') officeRouteOrderArrived(lsGet('routeOrders'), data.value);
    if(id === 'routeOrdersOnce') officeOnceOrderArrived(lsGet('routeOrdersOnce'), data.value);
    const saved = lsSet(id, data.value);
    // The WorkCenter ticks changed on the website (Oct 20): a new work order or
    // task here shows them, unless one is being changed right now
    if(saved && id === 'workCenterTicks'){
      try{ if(typeof awcEdit !== 'undefined' && !awcEdit && typeof awcApplyTicks === 'function') awcApplyTicks(); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    // The app holds its own copy of the setup from when it started. Writing to
    // storage alone changed nothing on screen until the app was restarted,
    // which is why quick buttons set at the office never appeared out here.
    // A new order from the website shows straight away on the Technicians list
    if(saved && id === 'technicianOrder'){
      try{ if(currentViewName === 'technicians' && !selectedTechId && !editingTechId) renderTechList(); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    // A work order numbered at the office: the WorkCenter shows the next one
    if(saved && id === 'workOrderCounter'){
      try{ const el = document.getElementById('awcWoNumber'); if(el) el.textContent = '#' + String(awcNextWorkOrderNumber()).padStart(4, '0'); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    if(saved && (id === 'chemConfig' || id === 'chemSeasons')){
      // Only the copy in memory is refreshed. Redrawing the route here would
      // close a customer panel the technician had open.
      try{ chemConfig = loadChemConfig(); }catch(e){ weirProblem('syncApplyRecord', e); }
    }
    return saved;
  }
  if(kind === 'setting'){
    if(deleted) return true;
    if(syncVisitInProgress()){
      // Held until the visit ends: the rules must not change mid-pool
      syncHeldSettings = Object.assign({}, syncHeldSettings || {}, data);
      return true;
    }
    return syncApplySettings(data);
  }
  return true;
}

async function syncPullRecords(state){
  const r = state.records;
  const rows = [];
  const since = r.cursor ? new Date(new Date(r.cursor).getTime() - SYNC_OVERLAP_MS).toISOString() : null;
  for(let offset = 0; ; offset += SYNC_PAGE){
    let path = '/rest/v1/company_records?select=kind,id,data,deleted,updated_at'
      + '&order=updated_at.asc,kind.asc,id.asc&limit=' + SYNC_PAGE + '&offset=' + offset;
    if(since) path += '&updated_at=gte.' + encodeURIComponent(since);
    const res = await fieldAuthed(path);
    if(!res.ok || !Array.isArray(res.body)) return {ok: false, offline: !!res.offline, revoked: !!res.revoked};
    rows.push(...res.body);
    if(res.body.length < SYNC_PAGE) break;
  }
  let applied = 0;
  rows.forEach(row=>{
    const key = row.kind + '\u0002' + row.id;
    const hashes = syncFieldHashes(row.data);
    // A move cleared here and still on its way to being removed: not put back
    const clearing = state.work && state.work.edits && state.work.edits[key] && state.work.edits[key]._deleted;
    if((clearing || (typeof officeWorkDeleting === 'function' && officeWorkDeleting(key))) && !row.deleted){
      if(!r.cursor || row.updated_at > r.cursor) r.cursor = row.updated_at;
      return;
    }
    // What the server last agreed for this record, so unsent changes survive
    const agreed = state.work && state.work.known && state.work.known[key] ? state.work.known[key].f : null;
    if(!syncApplyRecord(row.kind, row.id, row.data, row.deleted, agreed)) return;
    r.known[key] = {u: row.updated_at, d: !!row.deleted, f: hashes};
    if(!r.cursor || row.updated_at > r.cursor) r.cursor = row.updated_at;
    applied++;
  });
  return {ok: true, applied: applied};
}

// ---- Customers ----
// What this phone may see is decided by the server: a technician gets the
// customers assigned to them, an admin gets all of them. A customer that is no
// longer theirs simply stops coming down, and is taken off this phone.
async function syncPullCustomers(state){
  const c = state.customers;
  const listed = [];
  for(let offset = 0; ; offset += SYNC_PAGE){
    const res = await fieldAuthed('/rest/v1/customers?select=id,updated_at,deleted'
      + '&order=id.asc&limit=' + SYNC_PAGE + '&offset=' + offset);
    if(!res.ok || !Array.isArray(res.body)) return {ok: false, offline: !!res.offline, revoked: !!res.revoked};
    listed.push(...res.body);
    if(res.body.length < SYNC_PAGE) break;
  }
  const mine = new Map(listed.map(row => [String(row.id), row]));
  const wanted = listed.filter(row=>{
    if(row.deleted) return false;
    const k = c.known[String(row.id)];
    return !k || k.u !== row.updated_at || c.edits[String(row.id)];
  }).map(row => String(row.id));

  const fetched = [];
  for(let i = 0; i < wanted.length; i += 50){
    const chunk = wanted.slice(i, i + 50).map(id => '"' + id.replace(/"/g, '\\"') + '"').join(',');
    const res = await fieldAuthed('/rest/v1/customers?select=id,data,deleted,updated_at&id=in.('
      + encodeURIComponent(chunk) + ')');
    if(!res.ok || !Array.isArray(res.body)) return {ok: false, offline: !!res.offline, revoked: !!res.revoked};
    fetched.push(...res.body);
  }

  // Anything changed on this phone while the server was answering (Dec 4) is noticed now,
  // so it is merged in and not written over. Before, a photo deleted during a sync came
  // back when the sync finished, because the round had looked for changes before the wait.
  syncScanCustomers(state);
  let list = lsGet('customers') || [];
  const byId = new Map(list.map((x, i) => [String(x.id), i]));
  fetched.forEach(row=>{
    const id = String(row.id);
    const pending = c.edits[id];
    const hashes = syncFieldHashes(row.data);
    const local = byId.has(id) ? list[byId.get(id)] : null;
    if(pending){
      const merged = syncMergeLocal(row.data, local, pending);
      if(local) list[byId.get(id)] = merged;
      else { list.push(merged); byId.set(id, list.length - 1); }
      const k = c.known[id] || {u: null, d: false, f: {}};
      Object.keys(hashes).forEach(f => { if(!pending[f]) k.f[f] = hashes[f]; });
      c.known[id] = k;
      c.seen[id] = syncFieldHashes(merged);
      return;
    }
    if(local) list[byId.get(id)] = row.data;
    else { list.push(row.data); byId.set(id, list.length - 1); }
    c.known[id] = {u: row.updated_at, d: !!row.deleted, f: hashes};
    c.seen[id] = hashes;
  });

  // Anything the server no longer shows this phone: deleted, or given to
  // someone else. Their visits and readings stay on the phone.
  const drop = list.filter(x => !mine.has(String(x.id)) || mine.get(String(x.id)).deleted)
                   .filter(x => !c.edits[String(x.id)])
                   .map(x => String(x.id));
  if(drop.length){
    const goneIds = new Set(drop);
    list = list.filter(x => !goneIds.has(String(x.id)));
    drop.forEach(id=>{ c.seen[id] = SYNC_GONE; if(c.known[id]) c.known[id].d = true; });
  }
  // Writing an unchanged list is what started the loop: every write scheduled
  // another sync, which wrote again, and the route redrew endlessly
  const beforeSave = syncStableString(lsGet('customers') || []);
  const afterSave = syncStableString(list);
  if(beforeSave !== afterSave){
    syncApplyingRemote = true;
    const saved = lsSet('customers', list);
    syncApplyingRemote = false;
    if(!saved) return {ok: false, storage: true};
  }
  try{ if(typeof customers !== 'undefined') customers = list; }catch(e){ weirProblem('syncPullCustomers', e); }
  try{ if(beforeSave !== afterSave && typeof refreshOpenEquipment === 'function') refreshOpenEquipment(); }catch(e){ weirProblem('syncPullCustomers', e); }
  try{ if(beforeSave !== afterSave) refreshNcLastDone(); }catch(e){ weirProblem('syncPullCustomers', e); }
  return {ok: true, count: list.length, changed: beforeSave !== afterSave};
}

// What changed on this phone since the server last agreed
function syncScanCustomers(state, now){
  const c = state.customers;
  const stamp = now || new Date().toISOString();
  const list = lsGet('customers') || [];
  const present = new Set();
  list.forEach(rec=>{
    if(!rec || rec.id === undefined || rec.id === null) return;
    const id = String(rec.id);
    present.add(id);
    const f = syncFieldHashes(rec);
    const k = c.known[id];
    const prev = c.seen[id];
    const e = Object.assign({}, c.edits[id] || {});
    const fields = new Set(Object.keys(f).concat(k ? Object.keys(k.f || {}) : []));
    fields.forEach(field=>{
      if(k && k.f && k.f[field] === f[field]){ delete e[field]; return; }
      const noticed = prev && prev !== SYNC_GONE && prev[field] === f[field];
      if(!noticed || !e[field]) e[field] = stamp;
    });
    delete e._deleted;                        // phones never delete customers
    c.seen[id] = f;
    if(Object.keys(e).length) c.edits[id] = e; else delete c.edits[id];
  });
  Object.keys(c.edits).forEach(id=>{ if(!present.has(id)) delete c.edits[id]; });
}

async function syncPushCustomers(state){
  const c = state.customers;
  let pushed = 0, refused = 0;
  for(const id of Object.keys(c.edits)){
    const list = lsGet('customers') || [];
    const rec = list.find(x => String(x.id) === id);
    if(!rec){ delete c.edits[id]; continue; }
    const pending = Object.assign({}, c.edits[id]);
    const mine = syncExplode(rec);
    const changes = {};
    const sentHash = {};
    const listed = new Set();
    Object.keys(pending).forEach(key=>{
      if(key === '_deleted') return;
      sentHash[key] = key in mine ? syncHash(mine[key]) : undefined;
      const at = key.indexOf(SYNC_SEP);
      if(at === -1){
        if(listed.has(key)) return;
        changes[key] = key in mine ? {t: pending[key], v: mine[key]} : {t: pending[key], gone: true};
        return;
      }
      const field = key.slice(0, at), sub = key.slice(at + 1);
      if(!listed.has(field)){ listed.add(field); changes[field] = {items: {}}; }
      if(sub === SYNC_ORDER){ if(key in mine) changes[field].order = {t: pending[key], v: mine[key]}; }
      else changes[field].items[sub] = key in mine ? {t: pending[key], v: mine[key]} : {t: pending[key], gone: true};
    });
    if(!Object.keys(changes).length){ delete c.edits[id]; continue; }

    const k = c.known[id];
    const res = await fieldAuthed('/rest/v1/rpc/push_customer_fields', {
      method: 'POST',
      body: JSON.stringify({p_id: id, p_changes: changes, p_base: k && k.u ? k.u : null})
    });
    if(res.offline || res.revoked || res.status === 0) return {ok: false, offline: !!res.offline, revoked: !!res.revoked, pushed};
    if(!res.ok || !res.body || !res.body.result){
      // The server refused this one — a customer no longer theirs, for
      // instance. The office's version wins: the change is dropped and this
      // phone forgets what it thought it knew, so the next pull brings the
      // office's copy down whole. Keeping it would leave this phone quietly
      // showing something the office has already changed.
      refused++;
      delete c.edits[id];
      // Take the office's copy now, whole, so this phone stops showing
      // something the office has already decided otherwise
      const theirs = await fieldAuthed('/rest/v1/customers?select=id,data,deleted,updated_at&id=eq.'
        + encodeURIComponent(id));
      if(theirs.ok && Array.isArray(theirs.body) && !theirs.body.length){
        // The office has no such customer and will not take this one. It stays
        // on this phone — deleting someone's customers because the office has
        // not got them would be far worse — but it is counted and shown, since
        // a customer the office cannot see is a problem somebody must sort out.
        state.unknownHere = state.unknownHere || {};
        state.unknownHere[id] = (rec && rec.name) || id;
      } else if(theirs.ok && Array.isArray(theirs.body) && theirs.body.length){
        if(state.unknownHere) delete state.unknownHere[id];
        const row = theirs.body[0];
        const cur = lsGet('customers') || [];
        const at = cur.findIndex(x => String(x.id) === id);
        if(row.deleted){
          if(at !== -1) cur.splice(at, 1);
          c.seen[id] = SYNC_GONE;
        } else {
          if(at === -1) cur.push(row.data); else cur[at] = row.data;
          c.seen[id] = syncFieldHashes(row.data);
        }
        c.known[id] = {u: row.updated_at, d: !!row.deleted, f: syncFieldHashes(row.data)};
        if(lsSet('customers', cur)){
          try{ customers = cur; }catch(e){ weirProblem('syncPushCustomers', e); }
          try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){ weirProblem('syncPushCustomers', e); }
        }
      }
      state.lastRefusedAt = new Date().toISOString();
      state.lastRefusedName = (rec && rec.name) || id;
      state.lastRefusedWhy = (res.body && (res.body.message || res.body.msg)) || 'the office refused it';
      saveFieldSyncState(state);
      continue;
    }
    // Anything changed here while this was in flight stays waiting
    const after = (lsGet('customers') || []).find(x => String(x.id) === id);
    const nowFlat = after ? syncExplode(after) : null;
    const still = Object.assign({}, c.edits[id] || {});
    Object.keys(pending).forEach(field=>{
      if(still[field] !== pending[field]) return;
      const h = nowFlat && field in nowFlat ? syncHash(nowFlat[field]) : undefined;
      if(after && h === sentHash[field]) delete still[field];
    });
    c.known[id] = {u: res.body.updated_at, d: !!res.body.deleted, f: syncFieldHashes(res.body.data)};
    if(!Object.keys(still).length){
      delete c.edits[id];
      const merged = syncMergeLocal(res.body.data, after, {});
      const cur = lsGet('customers') || [];
      const at = cur.findIndex(x => String(x.id) === id);
      if(at !== -1){ cur[at] = merged; if(lsSet('customers', cur)){ try{ customers = cur; }catch(e){ weirProblem('syncPushCustomers', e); } } }
      c.seen[id] = syncFieldHashes(merged);
    } else {
      c.edits[id] = still;
    }
    pushed++;
    saveFieldSyncState(state);
  }
  return {ok: true, pushed: pushed, refused: refused};
}

function syncVisitWithoutPhotos(reading){
  const out = {};
  let photos = false;
  Object.keys(reading || {}).forEach(key=>{
    if(SYNC_VISIT_PHOTO_FIELDS.indexOf(key) !== -1){
      const v = reading[key];
      if(v && (typeof v === 'string' || Object.keys(v).length)) photos = true;
      return;
    }
    out[key] = reading[key];
  });
  if(photos) out.photosOnPhone = true;
  return out;
}

// The local date a visit belongs to. Times are stored as an instant, and
// slicing the text would put an evening visit in Arizona on the next day.
function syncVisitServiceDate(stamp){
  const d = new Date(stamp);
  if(isNaN(d)) return String(stamp || '').slice(0, 10);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Everything recorded on this phone, as one list
function syncVisitsHere(){
  const out = [];
  (lsGet('customers') || []).forEach(c=>{
    if(!c || !c.id) return;
    const id = String(c.id);
    (lsGet(readingsStorageKey(id, 'pool')) || []).forEach(r=>{
      if(r && r.id) out.push({customerId: id, kind: 'reading', body: 'pool', reading: r});
    });
    (lsGet(readingsStorageKey(id, 'spa')) || []).forEach(r=>{
      if(r && r.id) out.push({customerId: id, kind: 'reading', body: 'spa', reading: r});
    });
    (c.fountains || []).forEach(f=>{
      if(!f || !f.id) return;
      (lsGet(fountainReadingsStorageKey(id, f.id)) || []).forEach(r=>{
        if(r && r.id) out.push({customerId: id, kind: 'reading', body: 'fountain:' + f.id, reading: r});
      });
    });
    (lsGet(skippedVisitsStorageKey(id)) || []).forEach(sk=>{
      if(sk && sk.id) out.push({customerId: id, kind: 'skip', body: 'pool', reading: sk});
    });
  });
  return out;
}

function syncVisitKey(v){ return v.customerId + '\u0002' + v.kind + '\u0002' + v.body + '\u0002' + v.reading.id; }

// Sends what has not gone up yet, newest first, a batch at a time so a phone
// with years of history does not sit uploading on one connection.
async function syncPushVisits(state){
  const sent = state.visits.sent || (state.visits.sent = {});
  const here = syncVisitsHere().filter(v => !sent[syncVisitKey(v)]);
  here.sort((a, b)=> String(b.reading.date || '').localeCompare(String(a.reading.date || '')));
  let pushed = 0, refused = 0;
  for(const v of here.slice(0, SYNC_VISITS_PER_RUN)){
    const when = v.reading.date || v.reading.timestamp || new Date().toISOString();
    const res = await fieldAuthed('/rest/v1/rpc/push_visit', {
      method: 'POST',
      body: JSON.stringify({
        p_customer_id: v.customerId,
        p_kind: v.kind,
        p_body: v.body,
        p_id: String(v.reading.id),
        p_data: syncVisitWithoutPhotos(v.reading),
        p_occurred_at: when,
        p_service_date: v.kind === 'skip' && v.reading.date && v.reading.date.length === 10
          ? v.reading.date : syncVisitServiceDate(when)
      })
    });
    if(res.offline || res.revoked || res.status === 0){
      return {ok: false, offline: !!res.offline, pushed: pushed, refused: refused, more: true};
    }
    if(res.status === 400 || res.status === 403){
      // The office does not accept this one — a customer it does not have, for
      // instance. Keeping it at the front would block everything behind it.
      sent[syncVisitKey(v)] = 'refused';
      refused++;
      saveFieldSyncState(state);
      continue;
    }
    if(!res.ok || !res.body || !res.body.result) return {ok: false, pushed: pushed, refused: refused, more: true};
    sent[syncVisitKey(v)] = true;
    pushed++;
    saveFieldSyncState(state);          // per visit, so a dropped signal resumes
  }
  return {ok: true, pushed: pushed, refused: refused, more: here.length > SYNC_VISITS_PER_RUN};
}

// A work order submitted before its photo and video went to the office (Oct 3)
// kept them only in this phone's submissions: hang them on the visit now, so
// they go with the next sync
function workOrderMediaFromSubmissions(){
  const subs = (lsGet('jobSubmissions') || []).filter(x => x && x.kind === 'work order' && x.sourceId && (isPhotoRef(x.photo) || isPhotoRef(x.video)));
  if(!subs.length) return;
  const jobs = lsGet('scheduledWorkOrders') || [];
  let changed = false;
  subs.forEach(sub=>{
    const j = jobs.find(x => x && String(x.id) === String(sub.sourceId));
    if(!j || j.status !== 'done') return;
    if(isPhotoRef(sub.photo) && !j.donePhoto){ j.donePhoto = sub.photo; changed = true; }
    if(isPhotoRef(sub.video) && !j.doneVideo){ j.doneVideo = sub.video; changed = true; }
  });
  if(changed) lsSet('scheduledWorkOrders', jobs);
}

// A task or Clean & refill submitted before its photos went on the task (Nov 30) kept them only in
// this phone's submissions: hang them on the finished task now, so they go with the next sync
function taskMediaFromSubmissions(){
  const subs = (lsGet('jobSubmissions') || []).filter(x => x && x.kind === 'task' && x.sourceId && (isPhotoRef(x.photo) || (x.photoMore || []).some(isPhotoRef)));
  if(!subs.length) return;
  const all = lsGet('tasks') || [];
  let changed = false;
  all.forEach(t=>{
    if(!t || !t.done || isPhotoRef(t.donePhoto)) return;
    const refs = [];
    subs.filter(x => String(x.sourceId) === String(t.id)).forEach(x => [x.photo].concat(x.photoMore || []).forEach(r => { if(isPhotoRef(r) && refs.indexOf(r) === -1) refs.push(r); }));
    if(!refs.length) return;
    t.donePhoto = refs[0];
    if(refs.length > 1) t.donePhotoMore = refs.slice(1);
    changed = true;
  });
  if(changed) lsSet('tasks', all);
}

function syncWorkLocal(){
  const out = {};
  SYNC_WORK_LISTS.forEach(([key, kind])=>{
    if(SYNC_WORK_SENDABLE.indexOf(kind) === -1) return;
    (lsGet(key) || []).forEach(item=>{
      if(item && item.id) out[kind + '\u0002' + String(item.id)] = Object.assign({}, item);
    });
  });
  return out;
}

// Notice what was ticked off or moved on this phone
function syncScanWork(state, now){
  try{ workOrderMediaFromSubmissions(); }catch(e){ weirProblem('syncScanWork', e); }
  try{ taskMediaFromSubmissions(); }catch(e){ weirProblem('syncScanWork', e); }
  try{ sendJobEmails(); }catch(e){ weirProblem('syncScanWork', e); }
  try{ sendHeldReportEmails(); }catch(e){ weirProblem('syncScanWork', e); }       // held service reports (Oct 3)
  const wk = state.work;
  const stamp = now || new Date().toISOString();
  const local = syncWorkLocal();
  Object.keys(local).forEach(key=>{
    // Made or removed by the office on this phone: sent whole by pushOfficeWork
    if(typeof officeWorkQueued === 'function' && officeWorkQueued(key)) return;
    const f = syncFieldHashes(local[key]);
    // Set aside after the office refused it, until it changes here again
    if(wk.refused && wk.refused[key]){
      if(syncStableString(wk.refused[key]) === syncStableString(f)) return;
      delete wk.refused[key];
    }
    // What the server last agreed: from this phone's own push, or else from
    // the pull (Oct 3). Comparing only with this phone's pushes made every job
    // the office sent look changed here, so each was sent back — and refused —
    // one request at a time, holding up the real changes behind them.
    const pulledK = state.records && state.records.known && state.records.known[key];
    const k = wk.known[key] || (pulledK && !pulledK.d ? pulledK : null), prev = wk.seen[key];
    const e = Object.assign({}, wk.edits[key] || {});
    const fields = new Set(Object.keys(f).concat(k ? Object.keys(k.f || {}) : []));
    fields.forEach(field=>{
      if(k && k.f && k.f[field] === f[field]){ delete e[field]; return; }
      // Only the fields the server will accept are ever sent
      if(key.indexOf('task\u0002') === 0 && SYNC_TASK_FIELDS.indexOf(field) === -1) return;
      if(key.indexOf('work_order\u0002') === 0 && SYNC_WORK_ORDER_FIELDS.indexOf(field) === -1) return;
      if(key.indexOf('filter_clean\u0002') === 0 && SYNC_FILTER_CLEAN_FIELDS.indexOf(field) === -1) return;
      if(key.indexOf('pool_drain\u0002') === 0 && SYNC_FILTER_CLEAN_FIELDS.indexOf(field) === -1) return;
      const noticed = prev && prev[field] === f[field];
      if(!noticed || !e[field]) e[field] = stamp;
    });
    wk.seen[key] = f;
    if(Object.keys(e).length) wk.edits[key] = e; else delete wk.edits[key];
  });
  // Nothing on this phone is sent as a deletion, except a move (reschedule):
  // phones make and clear those themselves (Reschedule, Change their regular
  // day). A cleared move that was never removed on the server came straight
  // back at the next sync, and the customer showed on both days.
  const pulled = (state.records && state.records.known) || {};
  const moveKeys = new Set(Object.keys(wk.known).concat(Object.keys(pulled))
    .filter(key => key.indexOf('reschedule\u0002') === 0));
  moveKeys.forEach(key=>{
    if(local[key]) return;
    const k = wk.known[key] || pulled[key];
    if(!k || k.d) return;                       // never on the server, or already gone
    const was = wk.edits[key] && wk.edits[key]._deleted;
    wk.edits[key] = {_deleted: was || stamp};
  });
  Object.keys(wk.edits).forEach(key=>{
    if(local[key]) return;
    if(key.indexOf('reschedule\u0002') === 0 && wk.edits[key]._deleted) return;
    delete wk.edits[key];
  });
}

async function syncPushWork(state){
  const wk = state.work;
  syncScanWork(state);
  const local = syncWorkLocal();
  let pushed = 0, refused = 0;
  for(const key of Object.keys(wk.edits)){
    const at = key.indexOf('\u0002');
    const kind = key.slice(0, at), id = key.slice(at + 1);
    const pending = Object.assign({}, wk.edits[key]);
    const mine = local[key];
    if(!mine && kind === 'reschedule' && pending._deleted){
      // A move cleared on this phone: removed on the server too
      const base = (wk.known[key] || (state.records && state.records.known && state.records.known[key]) || {}).u || null;
      const gone = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
        method: 'POST',
        body: JSON.stringify({p_kind: kind, p_id: id, p_changes: {_deleted: {t: pending._deleted, v: true}}, p_base: base})
      });
      if(gone.offline || gone.revoked || gone.status === 0) return {ok: false, offline: !!gone.offline, pushed: pushed, refused: refused};
      if(gone.ok && gone.body){
        wk.known[key] = {u: gone.body.updated_at, d: true, f: {}};
        if(state.records && state.records.known) state.records.known[key] = {u: gone.body.updated_at, d: true, f: {}};
        pushed++;
      }
      delete wk.edits[key];
      saveFieldSyncState(state);
      continue;
    }
    if(!mine){ delete wk.edits[key]; continue; }
    const changes = {}, sentHash = {};
    Object.keys(pending).forEach(field=>{
      if(mine[field] === undefined) return;
      sentHash[field] = syncHash(mine[field]);
      changes[field] = {t: pending[field], v: mine[field]};
    });
    if(!Object.keys(changes).length){ delete wk.edits[key]; continue; }
    const k = wk.known[key] || (state.records && state.records.known && state.records.known[key]);
    let res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
      method: 'POST',
      body: JSON.stringify({p_kind: kind, p_id: id, p_changes: changes, p_base: k && k.u ? k.u : null})
    });
    // An office that doesn't take a job's time yet (before snippet 32): the
    // job still goes, without its time, rather than being set aside (Oct 10)
    if((res.status === 400 || res.status === 403) && changes.doneDurationMs){
      delete changes.doneDurationMs;
      if(Object.keys(changes).length){
        res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
          method: 'POST',
          body: JSON.stringify({p_kind: kind, p_id: id, p_changes: changes, p_base: k && k.u ? k.u : null})
        });
      }
    }
    if(res.offline || res.revoked || res.status === 0) return {ok: false, offline: !!res.offline, pushed: pushed, refused: refused};
    if(res.status === 400 || res.status === 403){
      // The office does not allow this one. Keeping it would block the rest, and
      // sending it again every minute would be pointless, so it is set aside
      // until it changes here again.
      delete wk.edits[key];
      wk.refused = wk.refused || {};
      wk.refused[key] = syncFieldHashes(mine);
      refused++;
      saveFieldSyncState(state);
      continue;
    }
    if(!res.ok || !res.body || !res.body.result) return {ok: false, pushed: pushed, refused: refused};
    wk.known[key] = {u: res.body.updated_at, f: syncFieldHashes(res.body.data)};
    if(!res.body.deleted) syncApplyRecord(kind, id, res.body.data, false);
    wk.seen[key] = syncFieldHashes(syncWorkLocal()[key] || res.body.data);
    delete wk.edits[key];
    pushed++;
    saveFieldSyncState(state);
  }
  return {ok: true, pushed: pushed, refused: refused};
}

// ---- Work the office makes on this phone (owners and admins, Oct 2) ----
// Tasks and work orders made in the Customer tab's WorkCenter, and ones taken
// off a route there, are sent whole — every field, as the website sends them.
// Held here while there's no signal, in the order they were made. The server
// accepts these from full access only (snippet 16); a technician's phone never
// has anything in this queue.
function officeWorkQueue(){ return lsGet('officeWorkToSend') || []; }

function queueOfficeWork(kind, id, del){
  const q = officeWorkQueue().filter(x => !(x.kind === kind && x.id === String(id)));
  q.push({kind: kind, id: String(id), del: !!del, at: new Date().toISOString()});
  lsSet('officeWorkToSend', q);
}

function officeWorkQueued(key){
  return officeWorkQueue().some(x => x.kind + '\u0002' + x.id === key);
}

function officeWorkDeleting(key){
  return officeWorkQueue().some(x => x.del && x.kind + '\u0002' + x.id === key);
}

function officeWorkDone(item){
  // Off the queue, unless it changed again while this was on its way
  lsSet('officeWorkToSend', officeWorkQueue().filter(x => !(x.kind === item.kind && x.id === item.id && x.at === item.at)));
}

async function pushOfficeWork(state){
  const q = officeWorkQueue();
  let pushed = 0;
  for(const item of q){
    const key = item.kind + '\u0002' + item.id;
    const listFor = SYNC_WORK_LISTS.find(([, k]) => k === item.kind);
    const rec = listFor ? (lsGet(listFor[0]) || []).find(x => x && String(x.id) === item.id) : null;
    let changes;
    if(item.del){
      changes = {_deleted: {t: item.at, v: true}};
    } else {
      if(!rec){ officeWorkDone(item); continue; }       // gone again before it was sent
      const flat = syncExplode(rec);
      changes = {};
      Object.keys(flat).forEach(f=>{ changes[f] = {t: item.at, v: flat[f]}; });
    }
    const pulled = (state.records && state.records.known) || {};
    const base = ((state.work.known && state.work.known[key]) || pulled[key] || {}).u || null;
    const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
      method: 'POST',
      body: JSON.stringify({p_kind: item.kind, p_id: item.id, p_changes: changes, p_base: base})
    });
    if(res.offline || res.revoked || res.status === 0) return {ok: false, offline: !!res.offline, pushed: pushed};
    if(res.status === 400 || res.status === 403){
      // Refused (no longer an admin?): kept off the queue so the rest still go
      officeWorkDone(item);
      state.lastTrouble = 'a task or work order made here was refused by the office';
      saveFieldSyncState(state);
      continue;
    }
    if(!res.ok || !res.body || !res.body.result) return {ok: false, pushed: pushed};
    if(item.del){
      state.work.known[key] = {u: res.body.updated_at, d: true, f: {}};
      if(state.records && state.records.known) state.records.known[key] = {u: res.body.updated_at, d: true, f: {}};
    } else {
      state.work.known[key] = {u: res.body.updated_at, f: syncFieldHashes(res.body.data)};
      state.work.seen[key] = syncFieldHashes(rec);
    }
    delete state.work.edits[key];
    officeWorkDone(item);
    pushed++;
    saveFieldSyncState(state);
  }
  return {ok: true, pushed: pushed};
}

// Company setup changed here by an owner or admin (saved tasks, the work order
// number): sent with the next sync, newest wins, as on the website
function queueSetupSend(key){
  const q = lsGet('setupToSend') || {};
  q[key] = Date.now();
  lsSet('setupToSend', q);
}

async function pushSetupQueue(){
  const q = lsGet('setupToSend') || {};
  for(const key of Object.keys(q)){
    const at = q[key];
    try{
      const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
        method: 'POST',
        body: JSON.stringify({p_kind: 'setup', p_id: key,
          p_changes: {value: {t: new Date(at).toISOString(), v: lsGet(key)}}, p_base: null})
      });
      if(res.offline || res.revoked || res.status === 0) return false;
      if((res.ok && res.body && res.body.result) || res.status === 400 || res.status === 403){
        const now = lsGet('setupToSend') || {};
        if(now[key] === at){ delete now[key]; lsSet('setupToSend', now); }
      }
    }catch(e){ return false; }
  }
  return true;
}

// How much this phone is still holding that the office has not got
function fieldPendingCount(state){
  const s = state || loadFieldSyncState();
  let n = Object.keys(s.customers.edits || {}).length + Object.keys(s.work.edits || {}).length;
  try{ n += officeWorkQueue().length + Object.keys(lsGet('setupToSend') || {}).length; }catch(e){}
  const sent = (s.visits && s.visits.sent) || {};
  try{ n += syncVisitsHere().filter(v => !sent[syncVisitKey(v)]).length; }catch(e){ weirProblem('fieldPendingCount', e); }
  return n;
}

function fieldClearDatabase(name){
  return new Promise(resolve=>{
    try{
      const req = indexedDB.deleteDatabase(name);
      req.onsuccess = req.onerror = req.onblocked = ()=> resolve();
    }catch(e){ resolve(); }
  });
}

// Everything belonging to the company goes; how this phone itself is set up stays
async function fieldWipeCompanyData(){
  const keep = {};
  const settings = lsGet('settings') || {};
  FIELD_DEVICE_SETTINGS.forEach(k=>{ if(settings[k] !== undefined) keep[k] = settings[k]; });
  const mine = [];
  for(let i = 0; i < localStorage.length; i++){
    const k = localStorage.key(i);
    if(k && k.indexOf(STORAGE_PREFIX) === 0) mine.push(k);
  }
  mine.forEach(k=>{ try{ localStorage.removeItem(k); }catch(e){ weirProblem('fieldWipeCompanyData', e); } });
  lsSet('settings', keep);
  try{ customers = []; }catch(e){ weirProblem('fieldWipeCompanyData', e); }
  await fieldClearDatabase(PHOTO_DB);
  await fieldClearDatabase(SYNC_BACKUP_DB);   // it holds the same customers
  const key = syncStateKey();
  if(key) deviceSet(key, null);
  try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){ weirProblem('fieldWipeCompanyData', e); }
}

// Asked for when the office removes someone, or the phone switches company.
// The wipe waits for the upload; both are remembered so closing the app does
// not lose the intention.
function fieldStartWipe(reason, companyId){
  const m = deviceGet('membership');
  // Who this was is written down now: signing out clears it, and the phone may
  // not finish clearing until days later
  let techId = m && m.technician_id ? m.technician_id : null;
  try{ if(!techId && typeof currentUser !== 'undefined' && currentUser && currentUser.id) techId = currentUser.id; }catch(e){}
  // Started again later (after signing out, say): keep who it was for
  const cid = companyId || (deviceGet('company') || {}).id;
  const prev = deviceGet('wipe');
  const same = prev && prev.companyId === cid ? prev : null;
  deviceSet('wipe', {reason: reason, companyId: cid,
                     username: (m && m.username) || (same && same.username) || null,
                     technicianId: techId || (same && same.technicianId) || null,
                     since: (same && same.since) || new Date().toISOString()});
}

// While a phone is waiting to finish sending, the message belongs on the
// sign-in screen, which is where whoever holds it will be looking
function fieldSyncStatus(text){
  if(!text) return;
  const el = document.getElementById('fieldSyncStatus');
  if(el) el.textContent = text;
  // While a phone is waiting to clear itself, whoever holds it is looking at
  // the sign-in screen
  if(deviceGet('wipe')){ try{ fieldShowError(text); }catch(e){} }
}

// What the Settings tab shows: when it last reached the office, and what is
// still waiting
function fieldSyncSummary(){
  if(!fieldCurrentUser()) return 'Not signed in.';
  const state = loadFieldSyncState();
  let pending = 0;
  try{ pending = fieldPendingCount(state); }catch(e){}
  const last = (state.lastReachedAt || state.lastSyncedAt)
    ? new Date(state.lastReachedAt && state.lastReachedAt > (state.lastSyncedAt || '')
               ? state.lastReachedAt : state.lastSyncedAt || state.lastReachedAt) : null;
  const when = last && !isNaN(last)
    ? last.toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'}) : null;
  if(typeof navigator !== 'undefined' && navigator.onLine === false){
    return 'Offline' + (pending ? ' — ' + pending + (pending === 1 ? ' change' : ' changes')
      + ' waiting to send.' : ' — everything here has been sent.');
  }
  if(!when) return pending ? pending + (pending === 1 ? ' change' : ' changes') + ' to send.'
    : 'Waiting for the first sync\u2026';
  const trouble = state.lastTrouble ? ' ' + state.lastTrouble.charAt(0).toUpperCase()
    + state.lastTrouble.slice(1) + ' — it will try again.' : '';
  const lastReport = deviceGet('lastReport');
  const reportNote = lastReport
    ? ' Last report ' + (lastReport.by === 'office'
        ? 'went out from the office'
          + (lastReport.sent !== undefined ? ' with ' + lastReport.sent
              + (lastReport.gathered && lastReport.gathered !== lastReport.sent
                  ? ' of ' + lastReport.gathered : '')
              + (lastReport.sent === 1 ? ' photo' : ' photos')
              + (lastReport.linked ? ' (' + lastReport.linked + ' as links)' : '')
              + (lastReport.taken && lastReport.taken !== lastReport.gathered
                  ? ' \u2014 the visit had ' + lastReport.taken : '')
              + (lastReport.unreadable ? ' \u2014 ' + lastReport.unreadable
                  + ' could not be read from this phone' : '') : '')
          + '.'
          + ((lastReport.missing && lastReport.missing.length)
              ? ' Missing: ' + lastReport.missing.join(', ') + '.' : '')
        : 'went the old way (' + (lastReport.why || 'the office could not send it') + ').')
    : '';
  const unknown = Object.values(state.unknownHere || {});
  const unknownNote = unknown.length
    ? ' ' + unknown.length + (unknown.length === 1 ? ' customer on this phone is' : ' customers on this phone are')
      + ' not known to the office (' + unknown.slice(0, 3).join(', ') + (unknown.length > 3 ? ', …' : '')
      + '), so nothing done to them there can reach this phone.'
    : '';
  const refused = state.lastRefusedAt
    ? ' The office did not accept a change to ' + (state.lastRefusedName || 'a customer')
      + ' (' + (state.lastRefusedWhy || 'refused') + '), so its version is being used.'
    : '';
  const headline = pending
    ? 'Last synced ' + when + ' — ' + pending + (pending === 1 ? ' change' : ' changes') + ' still to send.'
    : (state.lastTrouble ? 'Last reached the office ' + when + '.'
       : 'Up to date with the office. Last synced ' + when + '.');
  return headline + trouble + reportNote + refused + unknownNote;
}

function fieldRenderSyncCard(){
  const el = document.getElementById('fieldSyncStatus');
  if(el) el.textContent = fieldSyncSummary();
}

function fieldWipeMessage(pending, reason){
  const who = reason === 'company' ? 'This phone is being set up for another company.'
    : 'Your sign-in was removed.';
  return pending
    ? who + ' ' + pending + (pending === 1 ? ' change is' : ' changes are')
      + ' still to reach the office — this phone will finish sending when it has signal.'
    : who + ' This phone has been cleared.';
}

// Runs on every sync, and whenever the app opens
async function fieldFinishWipe(){
  const wipe = deviceGet('wipe');
  if(!wipe) return false;
  const state = loadFieldSyncState();
  let pending = fieldPendingCount(state);

  if(pending && deviceGet('session')){
    // Still signed in enough to upload: send what is left. A removed technician
    // has seven days for exactly this (snippet 06).
    try{
      const work = await syncPushWork(state);
      const visits = await syncPushVisits(state);
      const customers = await syncPushCustomers(state);
      saveFieldSyncState(state);
      if(!work.ok || !visits.ok || !customers.ok){
        fieldSyncStatus(fieldWipeMessage(fieldPendingCount(), wipe.reason));
        return false;
      }
    }catch(e){
      return false;
    }
    pending = fieldPendingCount();
  }
  if(pending && deviceGet('session')){
    fieldSyncStatus(fieldWipeMessage(pending, wipe.reason));
    return false;
  }

  const membership = deviceGet('membership');
  const username = wipe.username || (membership && membership.username);
  await fieldWipeCompanyData();
  await fieldSignOut();
  if(wipe.companyId && username) fieldForgetLogin(wipe.companyId, username);
  if(wipe.companyId && wipe.technicianId){
    deviceSet('logins', fieldSavedLogins().filter(l => !(l.companyId === wipe.companyId
      && l.membership && l.membership.technician_id === wipe.technicianId)));
  }
  deviceSet('wipe', null);
  if(typeof fieldOnSignedOut === 'function') fieldOnSignedOut();
  fieldShowError(fieldWipeMessage(0, wipe.reason));
  return true;
}

function syncPhotoState(state){
  if(!state.photos || typeof state.photos !== 'object') state.photos = {sent: {}};
  if(!state.photos.sent) state.photos.sent = {};
  return state.photos;
}

// Every photo on this phone, with what it belongs to
function syncPhotosHere(){
  const out = [];
  const add = (ref, info)=>{
    if(!isPhotoRef(ref)) return;
    out.push(Object.assign({id: ref.slice(PHOTO_REF.length)}, info));
  };
  (lsGet('customers') || []).forEach(c=>{
    if(!c || !c.id) return;
    const customerId = String(c.id);
    (c.equipment || []).forEach(item=>{
      (item && item.photos || []).forEach(ph=>{
        if(!ph) return;
        // A photo kept inline (the photo database was unavailable when it was
        // taken) has no stored flag; it still goes up, from the picture it carries.
        const ref = ph.ref || (ph.id && (ph.stored || ph.dataUrl) ? PHOTO_REF + ph.id : null);
        if(ref) add(ref, {customerId, kind: 'equipment', equipmentId: item.id,
                          inline: (!ph.stored && !ph.ref && ph.dataUrl) ? ph.dataUrl : null,
                          takenAt: ph.takenAt || c.updatedAt || new Date().toISOString()});
      });
    });
    const fromVisit = (r, body)=>{
      if(!r || !r.id) return;
      const when = r.date || r.timestamp || new Date().toISOString();
      add(r.beforePhoto, {customerId, kind: 'before', body, visitId: String(r.id), takenAt: when});
      add(r.photo, {customerId, kind: 'after', body, visitId: String(r.id), takenAt: when});
      add(r.afterPhoto, {customerId, kind: 'after', body, visitId: String(r.id), takenAt: when});
      add(r.gatePhoto, {customerId, kind: 'gate', body, visitId: String(r.id), takenAt: when});
      add(r.video, {customerId, kind: 'video', body, visitId: String(r.id), takenAt: when});
      // Photos 2 and 3 of a step: the same kind, a second and two after the first
      const later = (n)=>{ const t = new Date(when).getTime(); return isNaN(t) ? when : new Date(t + n * 1000).toISOString(); };
      [['photoMore', 'after'], ['beforePhotoMore', 'before'], ['gatePhotoMore', 'gate'], ['videoMore', 'video']].forEach(([f, kind])=>{
        (Array.isArray(r[f]) ? r[f] : []).forEach((ref, i)=> add(ref, {customerId, kind, body, visitId: String(r.id), takenAt: later(i + 1)}));
      });
      Object.keys(r.customPhotos || {}).forEach(k=>{
        add(r.customPhotos[k], {customerId, kind: 'custom', body, visitId: String(r.id), takenAt: when});
      });
      // Photos beside repairs and replacements (Nov 10)
      (Array.isArray(r.repairs) ? r.repairs : []).forEach(it=>{
        if(it && it.photo) add(it.photo, {customerId, kind: 'custom', body, visitId: String(r.id), takenAt: when});
      });
    };
    (lsGet(readingsStorageKey(customerId, 'pool')) || []).forEach(r => fromVisit(r, 'pool'));
    (lsGet(readingsStorageKey(customerId, 'spa')) || []).forEach(r => fromVisit(r, 'spa'));
    (c.fountains || []).forEach(f=>{
      if(!f || !f.id) return;
      (lsGet(fountainReadingsStorageKey(customerId, f.id)) || []).forEach(r => fromVisit(r, 'fountain:' + f.id));
    });
    (lsGet(skippedVisitsStorageKey(customerId)) || []).forEach(sk => fromVisit(sk, 'pool'));
  });
  // A work order's photo and video, taken on this phone (Oct 3). Filed under
  // the work order visit, so the office shows them in Service reports; the
  // video is office only and kept 7 days, like a visit's.
  (lsGet('jobSubmissions') || []).forEach(sub=>{
    if(!sub || (sub.kind !== 'work order' && sub.kind !== 'filter clean' && sub.kind !== 'pool drain' && sub.kind !== 'task') || !sub.customerId || !sub.sourceId) return;
    const when = sub.submittedAt || new Date().toISOString();
    add(sub.photo, {customerId: String(sub.customerId), kind: 'custom', visitId: String(sub.sourceId), takenAt: when});
    add(sub.video, {customerId: String(sub.customerId), kind: 'video', visitId: String(sub.sourceId), takenAt: when});
    (sub.photoMore || []).forEach(r => add(r, {customerId: String(sub.customerId), kind: 'custom', visitId: String(sub.sourceId), takenAt: when}));
    (sub.videoMore || []).forEach(r => add(r, {customerId: String(sub.customerId), kind: 'video', visitId: String(sub.sourceId), takenAt: when}));
  });
  return out;
}

function syncDataUrlToBlob(dataUrl){
  const at = String(dataUrl).indexOf(',');
  const head = String(dataUrl).slice(0, at);
  const type = (head.match(/data:([^;]+)/) || [])[1] || 'image/jpeg';
  const raw = atob(String(dataUrl).slice(at + 1));
  const bytes = new Uint8Array(raw.length);
  for(let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return {blob: new Blob([bytes], {type}), type, size: bytes.length};
}

async function syncPushPhotos(state){
  const ph = syncPhotoState(state);
  const company = deviceGet('company');
  if(!company) return {ok: true, pushed: 0};
  // A photo marked "gone" (its picture not found here) or "refused" is tried
  // again once a day instead of being given up on for good: the picture can turn
  // up later, and the customer can reach the office after the photo was refused.
  // Ones marked before this change have no time on them, so they get one more go now.
  const retryable = rec => !!(rec && (rec.gone || rec.refused) && Date.now() - new Date(rec.at || 0).getTime() > 20 * 3600000);
  const waiting = syncPhotosHere().filter(p => !ph.sent[p.id] || retryable(ph.sent[p.id]));
  let pushed = 0, refused = 0;
  for(const item of waiting.slice(0, SYNC_PHOTOS_PER_RUN)){
    const data = (await loadPhotoData(item.id)) || item.inline;
    if(!data){ ph.sent[item.id] = {gone: true, at: new Date().toISOString()}; saveFieldSyncState(state); continue; }
    const path = company.id + '/' + item.customerId + '/' + item.id;
    let file;
    try{ file = syncDataUrlToBlob(data); }catch(e){ ph.sent[item.id] = {gone: true, at: new Date().toISOString()}; continue; }

    const s = deviceGet('session');
    let res;
    try{
      const r = await fetch(FIELD_SUPABASE_URL + '/storage/v1/object/' + SYNC_PHOTO_BUCKET + '/' + path, {
        method: 'POST',
        // No overwrite flag: that turns the upload into an update, which the
        // bucket rules do not allow, and every photo was refused because of it.
        // A photo sent twice comes back as "already there", which is fine.
        headers: {'apikey': FIELD_SUPABASE_KEY,
                  'Authorization': 'Bearer ' + (s && s.access_token),
                  'Content-Type': file.type},
        body: file.blob
      });
      let why = '', already = r.status === 409;
      if(!r.ok && !already){
        try{
          const b = await r.json();
          why = b.message || b.error || '';
          // Storage reports a file that is already there as a plain 400 with
          // this message, which is not a failure: the photo is where it belongs
          if(String(b.statusCode) === '409' || /already exists/i.test(why)) already = true;
        }catch(e){ weirProblem('syncPushPhotos', e); }
      }
      res = {ok: r.ok, status: r.status, why: why, already: already};
    }catch(e){
      return {ok: false, offline: true, pushed: pushed};
    }
    if(res.status === 401){
      // The session needed refreshing; the next run picks this up
      const again = await fieldRefresh();
      return {ok: again === true, offline: again === 'offline', pushed: pushed};
    }
    if(!res.ok && !res.already){
      return {ok: false, pushed: pushed,
              why: 'the office refused the file (' + res.status + (res.why ? ': ' + res.why : '') + ')'};
    }

    const noted = await fieldAuthed('/rest/v1/rpc/push_photo', {
      method: 'POST',
      body: JSON.stringify({
        p_id: item.id, p_customer_id: item.customerId, p_kind: item.kind,
        p_body: item.body || null, p_visit_id: item.visitId || null,
        p_equipment_id: item.equipmentId || null, p_path: path,
        p_bytes: file.size, p_taken_at: item.takenAt,
        p_service_date: syncVisitServiceDate(item.takenAt)
      })
    });
    if(noted.offline) return {ok: false, offline: true, pushed: pushed};
    if(noted.status === 400 || noted.status === 403){
      // The office will not have it — a customer it does not know, say
      ph.sent[item.id] = {refused: true, at: new Date().toISOString()};
      refused++;
      saveFieldSyncState(state);
      continue;
    }
    if(!noted.ok || !noted.body || !noted.body.result){
      const msg = noted.body && (noted.body.message || noted.body.msg);
      return {ok: false, pushed: pushed,
              why: 'the office would not record it (' + (noted.status || '?') + (msg ? ': ' + msg : '') + ')'};
    }
    ph.sent[item.id] = {path: path, at: new Date().toISOString()};
    if(item.kind === 'video') ph.sent[item.id].video = true;     // let go after 7 days, not 30
    pushed++;
    saveFieldSyncState(state);      // one at a time, so a dropped signal resumes
  }
  return {ok: true, pushed: pushed, refused: refused, more: waiting.length > SYNC_PHOTOS_PER_RUN};
}

// After 30 days the phone lets its own copy go. The office has it, and it can
// be fetched back if a report needs it.
async function syncCleanUploadedPhotos(state){
  const ph = syncPhotoState(state);
  const cutoff = Date.now() - SYNC_PHOTO_KEEP_DAYS * 86400000;
  let freed = 0;
  for(const id of Object.keys(ph.sent)){
    const rec = ph.sent[id];
    if(!rec || !rec.path || rec.local === false) continue;
    const keepUntil = rec.video ? Date.now() - VISIT_VIDEO_KEEP_DAYS * 86400000 : cutoff;
    if(new Date(rec.at).getTime() > keepUntil) continue;
    await deletePhotoData(id);
    rec.local = false;
    freed++;
  }
  if(freed) saveFieldSyncState(state);
  return freed;
}

// Fetch one back from the office, for a report or to look at
async function syncFetchPhoto(id){
  const state = loadFieldSyncState();
  let rec = syncPhotoState(state).sent[id];
  const s = deviceGet('session');

  // A photo this phone did not upload itself has no record here — one taken on
  // another phone, or one that arrived with a reading from the office. Ask the
  // office where the file is rather than giving up on it.
  if(!rec || !rec.path){
    try{
      const look = await fetch(FIELD_SUPABASE_URL + '/rest/v1/photos?select=path&id=eq.'
        + encodeURIComponent(id) + '&limit=1', {
        headers: {'apikey': FIELD_SUPABASE_KEY, 'Authorization': 'Bearer ' + (s && s.access_token)}
      });
      if(look.ok){
        const rows = await look.json();
        if(Array.isArray(rows) && rows[0] && rows[0].path) rec = {path: rows[0].path};
      }
    }catch(e){ weirProblem('syncFetchPhoto', e); }
  }
  if(!rec || !rec.path) return null;
  try{
    const r = await fetch(FIELD_SUPABASE_URL + '/storage/v1/object/' + SYNC_PHOTO_BUCKET + '/' + rec.path, {
      headers: {'apikey': FIELD_SUPABASE_KEY, 'Authorization': 'Bearer ' + (s && s.access_token)}
    });
    if(!r.ok) return null;
    const blob = await r.blob();
    return await new Promise((resolve)=>{
      const reader = new FileReader();
      reader.onload = ()=> resolve(reader.result);
      reader.onerror = ()=> resolve(null);
      reader.readAsDataURL(blob);
    });
  }catch(e){ return null; }
}

async function fieldSync(){
  const company = deviceGet('company');
  const membership = deviceGet('membership');
  if(!company || !membership || !deviceGet('session') || !fieldCurrentUser()) return {ok: false, reason: 'signed-out'};
  if(syncRunning){ syncAgain = true; return {ok: false, reason: 'busy'}; }
  syncRunning = true;
  const result = {ok: false, records: 0, customers: 0, pushed: 0};
  try{
    if(deviceGet('wipe')){
      await fieldFinishWipe();
      return {ok: true, reason: 'clearing'};
    }
    const state = loadFieldSyncState();

    // Safeguard: a copy of everything on this phone before its first sync
    if(!state.pulledOnce && !state.backupAt){
      try{
        state.backupAt = await fieldFirstSyncBackup(company.id);
        saveFieldSyncState(state);
      }catch(e){ result.reason = 'backup-failed'; return result; }
    }

    syncScanCustomers(state);
    syncScanWork(state);          // notice ticks and moves before anything is pulled
    saveFieldSyncState(state);

    const records = await syncPullRecords(state);
    if(!records.ok){ result.reason = records.offline ? 'offline' : 'pull-failed'; saveFieldSyncState(state); return result; }
    result.records = records.applied;

    const pulled = await syncPullCustomers(state);
    if(!pulled.ok){ result.reason = pulled.offline ? 'offline' : 'pull-failed'; saveFieldSyncState(state); return result; }
    // It reached the office: whatever happens next, that much is true
    state.lastReachedAt = new Date().toISOString();
    saveFieldSyncState(state);
    result.customers = pulled.count;

    // Nothing goes up until a full pull has finished on this phone
    state.pulledOnce = true;
    saveFieldSyncState(state);
    // Only when something actually arrived: redrawing on every sync closed
    // whatever panel was open under the person using it
    if(pulled.changed) syncRedrawRoute();

    syncScanCustomers(state);
    const pushedResult = await syncPushCustomers(state);
    result.pushed = pushedResult.pushed || 0;
    if(!pushedResult.ok){ result.reason = pushedResult.offline ? 'offline' : 'push-failed'; saveFieldSyncState(state); return result; }

    // A route order made permanent here, if it hasn't gone yet
    await pushCompanyRouteOrder();
    await pushOnceRouteOrders();
    // Admin access turned on or off at the office shows with every sync
    await checkAccessNow();

    // Tasks and work orders made or removed here by the office, and the setup
    // that goes with them (saved tasks, the work order number)
    await pushSetupQueue();
    try{ if(typeof acalFlushQueuedRecords === 'function') await acalFlushQueuedRecords(); }catch(e){ weirProblem('acalFlushQueuedRecords', e); }
    const office = await pushOfficeWork(state);
    saveFieldSyncState(state);
    if(!office.ok){ result.reason = office.offline ? 'offline' : 'push-failed'; state.lastTrouble = 'a task or work order made here could not be sent'; saveFieldSyncState(state); setTimeout(fieldRenderSyncCard, 0); return result; }

    // Tasks ticked off and visits moved here
    const work = await syncPushWork(state);
    result.work = work.pushed || 0;
    saveFieldSyncState(state);
    if(!work.ok){ result.reason = work.offline ? 'offline' : 'push-failed'; state.lastTrouble = 'a change made here could not be sent'; saveFieldSyncState(state); setTimeout(fieldRenderSyncCard, 0); return result; }

    // Readings and skips recorded here
    const visits = await syncPushVisits(state);
    result.visits = visits.pushed || 0;
    result.visitsRefused = visits.refused || 0;
    saveFieldSyncState(state);
    if(!visits.ok){ result.reason = visits.offline ? 'offline' : 'push-failed'; state.lastTrouble = 'a visit could not be sent'; saveFieldSyncState(state); setTimeout(fieldRenderSyncCard, 0); return result; }
    if(visits.more) setTimeout(()=> fieldSync(), 1500);   // more to send, a batch at a time

    // Photos, after the visits they belong to
    const photos = await syncPushPhotos(state);
    result.photos = photos.pushed || 0;
    saveFieldSyncState(state);
    if(!photos.ok){
      result.reason = photos.offline ? 'offline' : 'push-failed';
      state.lastTrouble = 'a photo could not be sent' + (photos.why ? ' — ' + photos.why : '');
      saveFieldSyncState(state);
      setTimeout(fieldRenderSyncCard, 0);
      return result;
    }
    if(photos.more) setTimeout(()=> fieldSync(), 2500);
    try{ await syncCleanUploadedPhotos(state); }catch(e){ weirProblem('fieldSync', e); }

    state.lastSyncedAt = new Date().toISOString();
    state.lastTrouble = null;                 // everything went up and came down
    setTimeout(fieldRenderSyncCard, 0);
    saveFieldSyncState(state);
    result.ok = true;
    return result;
  }catch(e){
    result.reason = 'error';
    return result;
  }finally{
    syncRunning = false;
    if(syncAgain){ syncAgain = false; setTimeout(()=> fieldSync(), 0); }
  }
}

function syncSomethingIsOpen(){
  const el = document.activeElement;
  if(el && ['SELECT', 'INPUT', 'TEXTAREA'].indexOf(el.tagName) !== -1) return true;
  if(document.querySelector('.route-brief')) return true;
  if(document.querySelector('.confirm-overlay')) return true;
  return false;
}

function syncRedrawRoute(){
  if(syncSomethingIsOpen()){ syncRouteRedrawWanted = true; return; }
  try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){ weirProblem('syncRedrawRoute', e); }
}

function fieldNoteLocalChange(){
  if(syncApplyingRemote) return;
  if(!deviceGet('session')) return;
  try{
    const state = loadFieldSyncState();
    syncScanCustomers(state);
    saveFieldSyncState(state);
  }catch(e){ weirProblem('fieldNoteLocalChange', e); }
  clearTimeout(syncTimer);
  syncTimer = setTimeout(()=> fieldSync(), 2000);
}

function startFieldSync(){
  fieldSync();
  fieldRenderSyncCard();
  if(!startFieldSync.wired){
    startFieldSync.wired = true;
    setInterval(fieldRenderSyncCard, 20000);
    const btn = document.getElementById('btnSyncNow');
    if(btn) btn.addEventListener('click', async ()=>{
      btn.disabled = true;
      fieldSyncStatus('Syncing\u2026');
      await fieldSync();
      fieldRenderSyncCard();
      btn.disabled = false;
    });
  }
  if(!startFieldSync.started){
    startFieldSync.started = true;
    setInterval(()=>{ if(!document.hidden) fieldSync(); }, SYNC_INTERVAL_MS);
    window.addEventListener('online', ()=> fieldSync());
    document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) fieldSync(); });
  }
}

// Check the account now and whenever signal returns or the app comes back to
// the front. onGone(reason) runs after the phone has been signed out.
function fieldWatchAccount(needAdmin, onGone){
  const run = ()=> fieldCheckAccount(needAdmin, onGone);
  run();
  if(!fieldWatchAccount.started){
    fieldWatchAccount.started = true;
    window.addEventListener('online', run);
    document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) run(); });
  }
}

function lsListKeys(prefix){
  const keys = [];
  const fullPrefix = STORAGE_PREFIX + prefix;
  for(let i = 0; i < localStorage.length; i++){
    const key = localStorage.key(i);
    if(key && key.indexOf(fullPrefix) === 0){
      keys.push(key.slice(STORAGE_PREFIX.length));
    }
  }
  return keys;
}

async function loadCustomers(){
  const stored = lsGet('customers');
  customers = stored || [];
}

async function saveCustomers(){
  const ok = lsSet('customers', customers);
  if(!ok){
    showToast('Could not save — your browser storage may be full');
  }
}
