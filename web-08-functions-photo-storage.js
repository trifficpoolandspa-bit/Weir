// web-08-functions-photo-storage.js
// Part 8 of 9 of the website's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function photoDbDo(mode, fn){
  return openPhotoDb().then(db => new Promise((resolve, reject)=>{
    const tx = db.transaction(PHOTO_STORE, mode);
    const store = tx.objectStore(PHOTO_STORE);
    let req;
    try{ req = fn(store); }
    catch(e){ reject(e); return; }
    // A missing key resolves with undefined rather than the request object,
    // which would otherwise look like a value and be handed back to callers.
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
    // Taken on a phone: the image lives in the office's storage
    if(typeof syncFetchPhoto === 'function') return await syncFetchPhoto(id);
    return null;
  }
  return v;                                  // an older reading, still inline
}

// Every equipment photo the phones have sent up, fetched once and kept here,
// a few at a time, without holding anything else up
async function prefetchEquipmentPhotos(companyId, state){
  if(photoPrefetching) return;
  photoPrefetching = true;
  try{
    const known = syncPhotoIndex(state || loadSyncState(companyId)).known || {};
    const ids = Object.keys(known).filter(id => known[id] && known[id].kind === 'equipment' && !known[id].deleted && known[id].path);
    for(const id of ids){
      if(photoMemory.has(id)) continue;
      let data = await loadPhotoData(id);
      if(!data && typeof syncFetchPhoto === 'function') data = await syncFetchPhoto(id);
      if(data) photoMemory.set(id, data);
      await new Promise(r => setTimeout(r, 30));      // give the page room to breathe
    }
  }catch(e){ weirProblem('prefetchEquipmentPhotos', e); }
  photoPrefetching = false;
}

async function photoDataUrl(photo){
  if(!photo) return null;
  if(photo.dataUrl) return photo.dataUrl;          // not migrated yet
  if(photo.stored){
    if(photoMemory.has(photo.id)) return photoMemory.get(photo.id);
    const here = await loadPhotoData(photo.id);
    if(here){ photoMemory.set(photo.id, here); return here; }
    // Taken on a phone (Oct 27): the image is in the office's storage, so it's
    // fetched from there once and kept here
    if(typeof syncFetchPhoto === 'function'){
      const got = await syncFetchPhoto(photo.id);
      if(got) photoMemory.set(photo.id, got);
      return got;
    }
  }
  return null;
}

// Moves any inline equipment photos into the database, once. Runs quietly in
// the background so a big library doesn't hold up the page.
// Moves equipment photos into the database. Reports what it found so a failure
// is visible rather than silent, and never marks itself done unless it either
// moved something or genuinely found nothing left to move.
async function migrateEquipmentPhotos(opts){
  opts = opts || {};
  if(!opts.force && lsGet('equipmentPhotosMigrated')) return {skipped: true};

  let found = 0, moved = 0, failed = 0, lastError = '';

  // Any image held on a photo record, whatever the property is called
  const imageFieldOf = (photo)=>{
    if(!photo || typeof photo !== 'object') return null;
    for(const k of Object.keys(photo)){
      const v = photo[k];
      if(typeof v === 'string' && v.indexOf('data:image') === 0) return k;
    }
    return null;
  };

  for(const cust of (customers || [])){
    for(const item of (cust.equipment || [])){
      for(const photo of (item.photos || [])){
        const field = imageFieldOf(photo);
        if(!field) continue;
        found++;
        try{
          const id = photo.id || ('eqphoto_' + Date.now() + '_' + Math.random().toString(36).slice(2,7));
          await savePhotoData(id, photo[field]);
          delete photo[field];
          photo.id = id;
          photo.stored = true;
          moved++;
        }catch(e){
          failed++;
          lastError = (e && e.message) || String(e);
        }
      }
    }
  }

  if(moved) saveCustomers();

  // Only consider it done when nothing failed. On failure the flag is cleared
  // so the next load tries again rather than giving up permanently.
  if(failed === 0) lsSet('equipmentPhotosMigrated', true);
  else lsSet('equipmentPhotosMigrated', false);

  return {found, moved, failed, lastError};
}

function renderEquipmentTypeList(){
  const container = document.getElementById('icEquipmentList');
  container.innerHTML = '';
  // A row with a Backwashed / Cleaned button keeps it in a slot every row
  // has, so the Type boxes, Notes and cameras line up down the list (Oct 27)
  const anyService = currentEquipmentTypeOptions.some(t=>{ try{ return !!equipmentServiceFor(t, currentEquipmentItems.find(i => i.type === t)); }catch(e){ return false; } });
  // The whole equipment pad: a pinned first row (Nov 6), kept as an item of its
  // own named System, so its photos and notes sync like any other's. It cannot
  // be moved or deleted.
  {
    const sys = currentEquipmentItems.find(i => i.type === 'System');
    const row = document.createElement('div');
    row.className = 'cust-row';
    row.style.gap = '12px';
    row.style.background = 'var(--teal-pale)';
    row.dataset.systemRow = '1';
    const lab = document.createElement('div');
    lab.style.cssText = 'flex:1;min-width:0;font-size:16px;font-weight:700;padding-left:8px;';
    lab.innerHTML = 'System <span style="font-weight:500;font-size:12px;color:var(--muted);">whole equipment pad</span>';
    row.appendChild(lab);
    if(anyService){ const gap = document.createElement('div'); gap.style.cssText = 'flex:0 0 280px;width:280px;'; row.appendChild(gap); }
    const nb = document.createElement('button');
    nb.type = 'button'; nb.className = 'btn btn-ghost';
    nb.style.cssText = 'width:72px;padding:6px 10px;font-size:12px;flex-shrink:0;';
    nb.textContent = 'Notes' + (sys && sys.notes ? ' •' : '');
    nb.addEventListener('click', (e)=>{ e.stopPropagation(); openEquipmentNotesModal(ensureEquipmentItem('System')); });
    row.appendChild(nb);
    const pb = document.createElement('button');
    pb.type = 'button';
    pb.style.cssText = 'background:none;border:none;cursor:pointer;font-size:17px;flex-shrink:0;display:flex;align-items:center;gap:4px;width:52px;padding:0;justify-content:flex-start;';
    const n = sys && sys.photos ? sys.photos.length : 0;
    pb.title = 'View or add photos';
    pb.innerHTML = '📷' + (n ? `<span style="font-size:11px;color:var(--muted);font-weight:600;">${n}</span>` : '');
    pb.addEventListener('click', (e)=>{ e.stopPropagation(); openEquipmentPhotoModal(ensureEquipmentItem('System')); });
    row.appendChild(pb);
    const end = document.createElement('div'); end.style.cssText = 'flex:0 0 27.2px;width:27.2px;'; row.appendChild(end);
    container.appendChild(row);
  }
  currentEquipmentTypeOptions.forEach(type=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    row.style.gap = '12px';
    row.dataset.reorderKey = type;

    // Drag to reorder, using the same handle style as every other list
    const grip = document.createElement('div');
    grip.textContent = '\u2261';
    grip.title = 'Drag to reorder';
    grip.style.cssText = 'flex-shrink:0;font-size:18px;color:var(--muted);padding:0 4px;cursor:grab;';
    attachTouchReorder(grip, row, container, '[data-reorder-key]', (keys)=>{
      currentEquipmentTypeOptions = keys.slice();
      persistCurrentEquipmentTypeOptions();
      renderEquipmentTypeList();
      showToast('Equipment order saved');
    });
    row.appendChild(grip);

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-ghost fountain-remove';
    deleteBtn.style.setProperty('width', '27.2px', 'important');
    deleteBtn.style.setProperty('min-width', '27.2px', 'important');
    deleteBtn.style.setProperty('height', '30.4px', 'important');
    deleteBtn.style.setProperty('flex', '0 0 27.2px', 'important');
    deleteBtn.style.fontSize = '12.8px';
    deleteBtn.textContent = '×';
    deleteBtn.setAttribute('aria-label', 'Delete ' + type);
    deleteBtn.style.marginLeft = 'auto';
    deleteBtn.addEventListener('click', async (e)=>{
      e.stopPropagation();
      const choice = await openDeleteEquipmentModal(type);
      if(!choice) return;

      currentEquipmentTypeOptions = currentEquipmentTypeOptions.filter(t => t !== type);
      currentEquipmentItems = currentEquipmentItems.filter(i => i.type !== type);
      persistCurrentEquipmentTypeOptions();
      persistCurrentEquipmentItems();

      let alsoRemoved = 0;
      if(choice.scope === 'some'){
        alsoRemoved = removeEquipmentTypeFromCustomers(type, choice.ids);
      }

      renderEquipmentTypeList();
      showToast(alsoRemoved
        ? type + ' deleted from ' + (alsoRemoved + 1) + ' customers'
        : type + ' deleted');
    });

    // Only the original carries the plus. A numbered copy like "Filter 2"
    // doesn't, so there's one place to add from rather than several.
    const isCopy = /\s+\d+$/.test(type);
    if(!isCopy){
      const addBtn = document.createElement('button');
      addBtn.type = 'button';
      addBtn.title = 'Add another ' + type;
      addBtn.setAttribute('aria-label', 'Add another ' + type);
      addBtn.textContent = '+';
      addBtn.style.cssText = 'flex:0 0 26px;width:26px;height:26px;padding:0;line-height:1;'
        + 'border:1.5px solid var(--teal-mid);border-radius:7px;background:var(--teal-pale);'
        + 'color:var(--ink);font-size:16px;font-weight:700;cursor:pointer;';
      addBtn.addEventListener('click', (e)=>{
        e.stopPropagation();
        // Next free number for this kind
        let n = 2;
        while(currentEquipmentTypeOptions.includes(type + ' ' + n)) n++;
        const newName = type + ' ' + n;

        // Slot it directly below the last one of its kind, not at the end
        let insertAt = currentEquipmentTypeOptions.length;
        for(let i = 0; i < currentEquipmentTypeOptions.length; i++){
          const t = currentEquipmentTypeOptions[i];
          if(t === type || t.indexOf(type + ' ') === 0) insertAt = i + 1;
        }
        currentEquipmentTypeOptions.splice(insertAt, 0, newName);

        persistCurrentEquipmentTypeOptions();
        renderEquipmentTypeList();
        showToast(newName + ' added');
      });
      row.appendChild(addBtn);
    } else {
      // A copy has no plus, so hold the same width to keep every row's
      // controls lined up down the column
      const spacer = document.createElement('span');
      spacer.style.cssText = 'flex:0 0 26px;width:26px;';
      spacer.setAttribute('aria-hidden', 'true');
      row.appendChild(spacer);
    }

    const label = document.createElement('div');
    label.style.fontSize = '16px';
    label.style.fontWeight = '600';
    label.style.flexShrink = '0';
    label.style.width = '150px';
    label.textContent = type;
    row.appendChild(label);

    const middleArea = document.createElement('div');
    // Its width is whatever is left between the name and the fixed columns on
    // the right; what it holds wraps inside it instead of pushing them along
    // (a size chosen no longer moves the Type box, Notes or the camera)
    middleArea.style.flex = '1 1 0';
    middleArea.style.minWidth = '0';
    // The choice on top, and the Style button (or the chosen style) underneath it
    middleArea.style.display = 'flex';
    middleArea.style.flexDirection = 'column';
    middleArea.style.alignItems = 'flex-start';
    middleArea.style.gap = '6px';
    row.appendChild(middleArea);
    const pickArea = document.createElement('div');
    pickArea.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;gap:6px;min-width:0;max-width:100%;';
    middleArea.appendChild(pickArea);

    if(baseEquipmentType(type) === 'Filter'){
      renderChoicePicker(pickArea, type, ['Cartridge', 'Sand', 'DE', 'Other'], 'filterTypeChoice', 'filterTypeCustom', ()=> renderEquipmentTypeList());
      addStyleControl(middleArea, type, 'filterTypeChoice');
    } else if(baseEquipmentType(type) === 'Pump'){
      renderChoicePicker(pickArea, type, ['Variable Speed', 'Single Speed', 'Other'], 'pumpSpeedChoice', 'pumpSpeedCustom', ()=> renderEquipmentTypeList());
      addStyleControl(middleArea, type, 'pumpSpeedChoice');
    } else if(baseEquipmentType(type) === 'Cleaning System'){
      renderChoicePicker(pickArea, type, ['Pop Ups', 'Vacuum', 'Other'], 'cleaningSystemChoice', 'cleaningSystemCustom', ()=> renderEquipmentTypeList());
      addStyleControl(middleArea, type, 'cleaningSystemChoice');
    } else if(baseEquipmentType(type) === 'Chlorination'){
      renderChoicePicker(pickArea, type, ['Tabs', 'Salt Cell', 'Liquid', 'Other'], 'chlorinationChoice', 'chlorinationCustom', ()=> renderEquipmentTypeList());
      addStyleControl(middleArea, type, 'chlorinationChoice');
    } else if(baseEquipmentType(type) === 'Heater'){
      renderChoicePicker(pickArea, type, ['Solar', 'Heat Pump', 'Gas', 'Other'], 'heaterChoice', 'heaterCustom', ()=> renderEquipmentTypeList());
      addStyleControl(middleArea, type, 'heaterChoice');
    } else {
      // An equipment type the user created — its buttons come from the saved
      // list, which renderChoicePicker merges in
      renderChoicePicker(pickArea, type, ['Other'],
        'customChoice', 'customChoiceOther', ()=> renderEquipmentTypeList());
      addStyleControl(middleArea, type, 'customChoice');
    }

    // Every type, built-in or not, can have buttons added. They are stored
    // against the type name, so adding one here adds it for every customer
    // who has that same equipment.
    const setupBtn = document.createElement('button');
    setupBtn.type = 'button';
    setupBtn.className = 'btn btn-ghost';
    setupBtn.style.cssText = 'width:auto;flex:0 0 auto;padding:5px 10px;font-size:11.5px;margin-left:6px;';
    const extraCount = customEquipmentOptions(type).length;
    setupBtn.textContent = extraCount ? 'Edit buttons' : '+ Quick buttons';
    setupBtn.title = 'Add choices for ' + baseEquipmentType(type)
      + ' \u2014 they appear for every customer with this equipment';
    setupBtn.addEventListener('click', (e)=>{
      e.stopPropagation();
      openEquipmentOptionsModal(type, ()=> renderEquipmentTypeList());
    });
    // No "+ Quick buttons" bubble on a row with none (Tyrus, Oct 2): they're
    // set up in the Add equipment window. A row that has some keeps "Edit buttons".
    if(extraCount) pickArea.appendChild(setupBtn);

    const existingItem = currentEquipmentItems.find(i => i.type === type);

    // A sand or DE filter can be marked backwashed, and a salt cell cleaned,
    // on a chosen day: left of the Type box. The phones' "last done" counts
    // from whichever is later, this date or a technician's tick on a visit.
    const service = equipmentServiceFor(type, existingItem);
    if(anyService){
      const slot = document.createElement('div');
      slot.style.cssText = 'flex:0 0 280px;width:280px;display:flex;';
      if(service){
        // The date button with the frequency button below it (Dec 26)
        slot.style.cssText = 'flex:0 0 280px;width:280px;display:flex;flex-direction:column;gap:6px;';
        const sb = equipmentServiceButton(type, service);
        sb.style.width = '100%'; sb.style.overflow = 'hidden'; sb.style.textOverflow = 'ellipsis';
        slot.appendChild(sb);
        const kind = cleaningKindOf(existingItem);
        if(kind) slot.appendChild(equipmentFrequencyButton(type, kind));
      }
      row.appendChild(slot);
    }


    const notesBtn = document.createElement('button');
    notesBtn.type = 'button';
    notesBtn.className = 'btn btn-ghost';
    notesBtn.style.width = '72px';   // the same with or without its dot (Oct 27)
    notesBtn.style.padding = '6px 10px';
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
    photoBtn.style.gap = '4px';
    // Room for the count always, so nothing moves when there is one (Oct 27)
    photoBtn.style.width = '52px';
    photoBtn.style.padding = '0';
    photoBtn.style.justifyContent = 'flex-start';
    // An item saved before photos were kept on equipment has no list at all (Dec 6)
    const photoCount = existingItem && existingItem.photos ? existingItem.photos.length : 0;
    photoBtn.title = 'View or add photos';
    photoBtn.innerHTML = '📷' + (photoCount ? `<span style="font-size:11px;color:var(--muted);font-weight:600;">${photoCount}</span>` : '');
    photoBtn.addEventListener('click', (e)=>{
      e.stopPropagation();
      openEquipmentPhotoModal(ensureEquipmentItem(type));
    });
    row.appendChild(photoBtn);

    // Delete sits at the far right, clear of everything else
    row.appendChild(deleteBtn);

    container.appendChild(row);
  });
}

function persistCurrentEquipmentTypeOptions(){
  if(!editingId) return;
  const existing = customers.find(c => c.id === editingId);
  if(existing){
    existing.equipmentTypeOptions = currentEquipmentTypeOptions;
    saveCustomers();
  }
}

function persistCurrentEquipmentItems(){
  if(!editingId) return;
  const existing = customers.find(c => c.id === editingId);
  if(existing){
    existing.equipment = currentEquipmentItems;
    saveCustomers();
  }
}

// After naming a new piece of equipment: just this customer, or this customer
// and a chosen set of others. The same window as deleting one (Oct 2).
// Resolves null for Cancel (nothing is added), [] for just this customer, or
// the other customers' ids.
function openAddToCustomersModal(typeName){
  return new Promise((resolve)=>{
    const others = customers
      .filter(x => x.active !== false && x.id !== editingId)
      .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)));

    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box" style="max-width:460px;max-height:82vh;display:flex;flex-direction:column;">
        <h3 style="font-size:15px;margin:0 0 10px;">Add equipment</h3>
        <!-- Its name, in the same window (Oct 2; was a separate box first) -->
        <input id="addEqName" placeholder="Equipment name, e.g. Salt System" autocomplete="off" style="margin-bottom:8px;">
        <p id="addEqNameErr" style="display:none;font-size:12px;color:var(--rust);margin:-4px 0 8px;">Name the equipment first</p>
        <p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">Add it to this customer, or to them and others who have the same.</p>

        <!-- Quick buttons for this kind of equipment, set up while adding it (Oct 2) -->
        <div style="border-top:1px solid var(--line);border-bottom:1px solid var(--line);padding:12px 0;margin:0 0 14px;">
          <div style="display:table;font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:600;color:var(--ink);background:var(--teal-pale);text-transform:uppercase;letter-spacing:0.06em;padding:3px 8px;border-radius:6px;margin:0 0 6px;">Quick buttons (optional)</div>
          <p style="font-size:11.5px;color:var(--muted);margin:0 0 8px;">Choices to tap on this equipment. They show for every customer who has it.</p>
          <div id="addEqBtnRows"></div>
          <button type="button" class="btn btn-ghost" id="addEqBtnAdd" style="width:100%;padding:8px 12px;font-size:13px;margin-top:8px;">+ Add a button</button>
          <div id="addEqBtnLine" style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap;"></div>
        </div>

        <div class="btn-row" style="flex-direction:column;gap:8px;">
          <button class="btn btn-primary" id="addEqOne" style="width:100%;">Just this customer</button>
          ${others.length
            ? '<button class="btn btn-ghost" id="addEqPick" style="width:100%;">Add to multiple customers</button>'
            : ''}
        </div>

        <div id="addEqPickArea" style="display:none;margin-top:12px;flex:1;overflow-y:auto;">
          <!-- Search half the row, then Select all and Back a quarter each (Oct 2) -->
          <div style="display:grid;grid-template-columns:minmax(0,2fr) minmax(0,1fr) minmax(0,1fr);gap:8px;margin-bottom:8px;align-items:center;">
            <input id="addEqSearch" autocomplete="off" placeholder="Search customers" style="width:100%;min-width:0;box-sizing:border-box;font-size:13px;padding:7px 9px;">
            <button type="button" class="btn btn-ghost" id="addEqAll" style="width:100%;flex:none;min-width:0;padding:7px 6px;font-size:12px;white-space:nowrap;">Select all</button>
            <button type="button" class="btn btn-ghost" id="addEqBack" style="width:100%;flex:none;min-width:0;padding:7px 6px;font-size:12px;white-space:nowrap;">Back</button>
          </div>
          <div id="addEqList" style="border:1px solid var(--line);border-radius:10px;padding:4px 10px;max-height:230px;overflow-y:auto;"></div>
        </div>

        <div class="btn-row" style="margin-top:12px;">
          <button class="btn btn-ghost" id="addEqCancel" style="flex:1;">Cancel</button>
          <button class="btn btn-ghost" id="addEqGo" style="flex:1;display:none;">Add to selected</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);

    const nameEl = overlay.querySelector('#addEqName');
    nameEl.value = typeName || '';
    const nameNow = ()=> nameEl.value.trim();
    // The quick buttons: once a name is typed, whatever that kind of equipment
    // already has is brought in to edit (only while nothing has been typed here)
    let quick = typeName ? customEquipmentOptions(typeName) : [];
    nameEl.addEventListener('input', ()=>{ overlay.querySelector('#addEqNameErr').style.display = 'none'; });
    setTimeout(()=> nameEl.focus(), 50);
    nameEl.addEventListener('change', ()=>{
      if(quick.some(o => String(o || '').trim())) return;
      quick = nameNow() ? customEquipmentOptions(nameNow()) : [];
      drawQuick();
    });
    const qRows = overlay.querySelector('#addEqBtnRows');
    const qLine = overlay.querySelector('#addEqBtnLine');
    function drawQuickLine(){
      const list = quick.map(o => String(o || '').trim()).filter(Boolean);
      qLine.innerHTML = '';
      if(!list.length) return;
      const lead = document.createElement('span');
      lead.textContent = 'On the equipment row:';
      lead.style.cssText = 'font-size:11.5px;color:var(--muted);width:100%;';
      qLine.appendChild(lead);
      list.concat(['Other']).forEach(o=>{
        const chip = document.createElement('span');
        chip.textContent = o;
        chip.style.cssText = 'display:inline-flex;padding:6px 12px;border:1px solid var(--line);border-radius:9px;font-size:13px;color:var(--ink);background:#fff;';
        qLine.appendChild(chip);
      });
    }
    function drawQuick(){
      qRows.innerHTML = '';
      quick.forEach((opt, idx)=>{
        const row = document.createElement('div');
        row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--line);';
        const input = document.createElement('input');
        input.value = opt;
        input.placeholder = 'Button name';
        input.style.cssText = 'flex:1;min-width:0;font-size:13px;padding:6px 8px;';
        input.addEventListener('input', ()=>{ quick[idx] = input.value; drawQuickLine(); });
        row.appendChild(input);
        const del = document.createElement('button');
        del.type = 'button';
        del.innerHTML = WEIR_BIN_SVG;   // the square bin here (Tyrus, Oct 2)
        del.title = 'Remove this button';
        del.style.cssText = 'flex:0 0 30px;width:30px;height:30px;padding:0;border:1px solid #EFC9BC;'
          + 'border-radius:8px;background:#fff;color:var(--rust);font-size:16px;cursor:pointer;';
        del.addEventListener('click', ()=>{ quick.splice(idx, 1); drawQuick(); });
        row.appendChild(del);
        qRows.appendChild(row);
      });
      drawQuickLine();
    }
    overlay.querySelector('#addEqBtnAdd').addEventListener('click', ()=>{
      quick.push('');
      drawQuick();
      const inputs = qRows.querySelectorAll('input');
      if(inputs.length) inputs[inputs.length - 1].focus();
    });
    drawQuick();

    const picked = new Set();
    const pickArea = overlay.querySelector('#addEqPickArea');
    const listBox = overlay.querySelector('#addEqList');
    const searchEl = overlay.querySelector('#addEqSearch');
    const goBtn = overlay.querySelector('#addEqGo');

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
        // Say so if they already have it, rather than adding a duplicate
        const has = nameNow() && (cust.equipmentTypeOptions || []).some(t =>
          baseEquipmentType(t) === baseEquipmentType(nameNow()));
        if(has){
          const tag = document.createElement('span');
          tag.textContent = 'has one';
          tag.style.cssText = 'font-size:10.5px;color:var(--muted);flex-shrink:0;';
          row.appendChild(tag);
        }
        listBox.appendChild(row);
      });
    }

    function updateGo(){
      goBtn.textContent = picked.size
        ? 'Add to ' + (picked.size + 1) + ' customers'
        : 'Add to selected';
      goBtn.disabled = picked.size === 0;
      goBtn.style.opacity = picked.size ? '' : '0.45';
      // Select all, or Unselect all once everyone shown is ticked (Oct 20)
      const q0 = searchEl.value.trim().toLowerCase();
      const shown0 = others.filter(x => !q0 || (x.name || '').toLowerCase().includes(q0));
      const allBtn = overlay.querySelector('#addEqAll');
      if(allBtn) allBtn.textContent = shown0.length && shown0.every(x => picked.has(x.id)) ? 'Unselect all' : 'Select all';
    }

    const finish = (choice)=>{
      if(choice !== null){
        // A name first
        if(!nameNow()){ overlay.querySelector('#addEqNameErr').style.display = 'block'; nameEl.focus(); return; }
        // The quick buttons are kept for this kind of equipment, for every
        // customer who has it
        const list = quick.map(o => String(o || '').trim()).filter(Boolean);
        const before = customEquipmentOptions(nameNow());
        if(JSON.stringify(list) !== JSON.stringify(before)) saveCustomEquipmentOptions(nameNow(), list);
      }
      document.body.removeChild(overlay);
      resolve(choice === null ? null : {name: nameNow(), ids: choice});
    };

    overlay.querySelector('#addEqOne').addEventListener('click', ()=> finish([]));

    const pickBtn = overlay.querySelector('#addEqPick');
    if(pickBtn){
      pickBtn.addEventListener('click', ()=>{
        pickArea.style.display = 'block';
        pickBtn.style.display = 'none';
        overlay.querySelector('#addEqOne').style.display = 'none';
        goBtn.style.display = 'inline-flex';
        updateGo();
        draw();
      });
    }

    // Back out of choosing customers, to Just this customer / Add to multiple
    overlay.querySelector('#addEqBack').addEventListener('click', ()=>{
      pickArea.style.display = 'none';
      if(pickBtn) pickBtn.style.display = '';
      overlay.querySelector('#addEqOne').style.display = '';
      goBtn.style.display = 'none';
    });
    searchEl.addEventListener('input', draw);
    searchEl.addEventListener('input', ()=> updateGo());
    overlay.querySelector('#addEqAll').addEventListener('click', ()=>{
      const q = searchEl.value.trim().toLowerCase();
      const shown = others.filter(x => !q || (x.name || '').toLowerCase().includes(q));
      const allOn = shown.length && shown.every(x => picked.has(x.id));
      shown.forEach(x => { if(allOn) picked.delete(x.id); else picked.add(x.id); });
      draw(); updateGo();
    });

    goBtn.addEventListener('click', ()=>{
      if(picked.size === 0) return;
      finish(Array.from(picked));
    });

    overlay.querySelector('#addEqCancel').addEventListener('click', ()=> finish(null));
  });
}

// Puts an equipment type on a set of customers, skipping anyone who has it
function addEquipmentTypeToCustomers(typeName, ids){
  let added = 0;
  ids.forEach(id=>{
    const cust = customers.find(x => x.id === id);
    if(!cust) return;

    // A customer who has never had their equipment edited has no saved list —
    // they show the defaults instead. Starting from an empty array would
    // replace that implicit default and wipe their standard equipment.
    const list = Array.isArray(cust.equipmentTypeOptions)
      ? cust.equipmentTypeOptions.slice()
      : [...DEFAULT_EQUIPMENT_TYPES];

    if(list.includes(typeName)) return;
    list.push(typeName);
    cust.equipmentTypeOptions = list;
    added++;
  });
  if(added) saveCustomers();
  return added;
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
      // The image may live in the database, so fill it in when it arrives
      photoDataUrl(photo).then(src => { if(src) img.src = src; });
      img.style.width = '100%';
      img.style.height = '140px';
      img.style.objectFit = 'cover';
      img.style.display = 'block';
      img.style.cursor = 'zoom-in';
      img.title = 'Tap to view full size';
      img.addEventListener('click', async ()=>{
        const src = await photoDataUrl(photo);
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
      document.getElementById('icEquipmentPhotoInput').click();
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
}

function resetForm(){
  editingId = null;
  // A new customer isn't anyone's profile: the last one opened doesn't show (Oct 2)
  try{ profileCustomerId = null; }catch(e){}
  document.getElementById('icName').value = '';
  document.getElementById('icAddress').value = '';
  document.getElementById('icCity').value = '';
  document.getElementById('icState').value = '';
  document.getElementById('icZip').value = '';
  selectedAddressCoords = null;
  hideAddressSuggestions();
  document.getElementById('icEmail').value = '';
  document.getElementById('icPhone').value = '';
  document.getElementById('icDay').value = '';
  document.getElementById('icHasPool').checked = true;
  document.getElementById('icHasSpa').checked = false;
  document.getElementById('icPoolGallons').value = '';
  document.getElementById('icTechnician').value = '';
  document.getElementById('icGateCode').value = '';
  document.getElementById('icAccessNotes').value = '';
  currentFountains = [];
  renderFountainFields();
  currentDogs = [];
  renderDogFields();
  currentEquipmentTypeOptions = [...DEFAULT_EQUIPMENT_TYPES];
  currentEquipmentItems = [];
  renderEquipmentTypeList();
  document.getElementById('formHeading').textContent = 'Add a customer';
  document.getElementById('btnSave').textContent = 'Save customer';
}

// Alerts taken off the list on this computer (Oct 3); the reports stay
function alertsGone(){
  const g = lsGet('alertsDismissed');
  return g && typeof g === 'object' ? g : {};
}

function dismissAlerts(ids){
  const g = alertsGone();
  ids.forEach(id => { g[id] = Date.now(); });
  // Older than any alert can be: let go
  const cut = Date.now() - 60 * 86400000;
  Object.keys(g).forEach(k => { if(g[k] < cut) delete g[k]; });
  lsSet('alertsDismissed', g);
  // To the other computers and phones straight away (Oct 3)
  try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('dismissAlerts', e); }
}

function alertsSeen(){
  const seen = lsGet('alertsSeen');
  return seen && typeof seen === 'object' ? seen : {};
}

// Starred alerts (Nov 1): id -> time starred, or minus the time unstarred, so
// the latest press wins when two computers meet. A starred note stays on the
// list past its 30 days until it's unstarred or deleted.
function alertsFavMap(){
  const f = lsGet('alertsFavs');
  return f && typeof f === 'object' ? f : {};
}

function alertIsFav(id){ return alertsFavMap()[id] > 0; }

function setAlertFav(id, on){
  const f = alertsFavMap();
  f[id] = on ? Date.now() : -Date.now();
  // Unstarred long ago: let go
  const cut = Date.now() - 60 * 86400000;
  Object.keys(f).forEach(k=>{ if(f[k] < 0 && -f[k] < cut) delete f[k]; });
  lsSet('alertsFavs', f);
  try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('setAlertFav', e); }
}

function saveAlertsSeen(seen){
  // Anything marked seen more than 40 days ago can no longer show: let it go
  // (a starred one can, so it keeps its seen mark)
  const cut = Date.now() - 40 * 86400000;
  const favs = alertsFavMap();
  Object.keys(seen).forEach(id=>{ if(!(seen[id] > cut) && !(favs[id] > 0)) delete seen[id]; });
  lsSet('alertsSeen', seen);
  // To the other computers and phones straight away (Oct 3)
  try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('saveAlertsSeen', e); }
}

function collectAlerts(){
  const out = [];
  const now = Date.now();
  // A note shows for 30 days, or for as long as it's starred (Nov 1)
  const favMap = alertsFavMap();
  const noteOk = (id, t) => now - t <= ALERT_NOTE_DAYS * 86400000 || favMap[id] > 0;
  const techs = lsGet('technicians') || [];
  const techName = id => { const t = techs.find(x => x && String(x.id) === String(id)); return t ? (t.name || '') : ''; };
  (customers || []).forEach(c=>{
    if(!c || !c.id || c.deleted) return;
    historySections(c).forEach(sec=>{
      (lsGet(historyStorageKey(c.id, sec.type)) || []).forEach(r=>{
        if(!r || !r.id || r.skipped) return;
        const t = new Date(r.date || 0).getTime();
        if(!t || isNaN(t)) return;
        const base = {customerId: c.id, name: displayName(c.name), body: sec.label, t: t,
          readingId: r.id, tech: techName(r.technicianId)};
        if(r.video && now - t <= ALERT_VIDEO_DAYS * 86400000){
          const refs = [r.video].concat(r.videoMore || []).filter(Boolean);
          out.push(Object.assign({id: 'video:' + r.id, kind: 'video', refs: refs}, base));
        }
        const notes = String(r.notes || '').trim();
        if(notes && noteOk('note:' + r.id, t)){
          out.push(Object.assign({id: 'note:' + r.id, kind: 'note', notes: notes}, base));
        }
        // Repairs / Replacements the technician entered on the after photos page (Nov 10)
        const reps = (Array.isArray(r.repairs) ? r.repairs : []).map(x => String((x && x.name) || '').trim()).filter(Boolean);
        if(reps.length){
          out.push(Object.assign({id: 'visitrepair:' + r.id, kind: 'repair', notes: 'Needs repair or replacing: ' + reps.join(', ')}, base));
        }
      });
    });
  });
  // Filter cleans finished in the field (Oct 3): their notes, and anything the
  // technician said needs replacing (Repairs)
  (lsGet('scheduledFilterCleans') || []).forEach(f=>{
    if(!f || f.status !== 'done' || !f.id) return;
    const c = (customers || []).find(x => x && String(x.id) === String(f.customerId));
    if(!c || c.deleted) return;
    const t = new Date(f.doneAt || ((f.date || '') + 'T12:00:00')).getTime();
    if(!t || isNaN(t)) return;
    const base = {customerId: c.id, name: displayName(c.name), body: 'Filter clean', t: t,
      jobKey: 'fc:' + f.id, tech: f.doneBy === 'office' ? 'the office' : techName(f.doneBy || f.technicianId)};
    const notes = String(f.doneNotes || '').trim();
    if(notes && noteOk('fcnote:' + f.id, t)){
      out.push(Object.assign({id: 'fcnote:' + f.id, kind: 'note', notes: notes}, base));
    }
    const items = partsStillNeeded(f);
    if(items.length){
      out.push(Object.assign({id: 'repair:' + f.id, kind: 'repair', notes: 'Replacement needed: ' + items.join(', ')}, base));
    }
  });
  // Work orders and pool drains finished in the field with notes from the
  // technician (Oct 21), and anything a drain said needs replacing
  [['scheduledWorkOrders', 'wo', 'wonote'], ['scheduledPoolDrains', 'pd', 'pdnote']].forEach(([key, pre, idp])=>{
    (lsGet(key) || []).forEach(j=>{
      if(!j || j.status !== 'done' || !j.id) return;
      const c = (customers || []).find(x => x && String(x.id) === String(j.customerId));
      if(!c || c.deleted) return;
      const tm = new Date(j.doneAt || ((j.date || '') + 'T12:00:00')).getTime();
      if(!tm || isNaN(tm)) return;
      const label = pre === 'wo' ? 'Work order' + (j.title ? ': ' + j.title : '')
        : (j.bodyName ? j.bodyName + ' drain' : ({spa: 'Spa drain', fountain: 'Fountain drain', extra: 'Extra body drain'}[j.bodyKind] || 'Pool drain'));
      const base = {customerId: c.id, name: displayName(c.name), body: label, t: tm, jobKey: pre + ':' + j.id,
        tech: j.doneBy === 'office' ? 'the office' : techName(j.doneBy || j.technicianId)};
      const notes = String(j.doneNotes || '').trim();
      if(notes && noteOk(idp + ':' + j.id, tm)) out.push(Object.assign({id: idp + ':' + j.id, kind: 'note', notes: notes}, base));
      if(pre === 'pd'){
        const items = partsStillNeeded(j);
        if(items.length) out.push(Object.assign({id: 'pdrepair:' + j.id, kind: 'repair', notes: 'Replacement needed: ' + items.join(', ')}, base));
      }
    });
  });
  // Work orders with a filter clean that need parts (Oct 3)
  (lsGet('scheduledWorkOrders') || []).forEach(j=>{
    if(!j || j.status !== 'done' || !j.id) return;
    const items = partsStillNeeded(j);
    if(!items.length) return;
    const c = (customers || []).find(x => x && String(x.id) === String(j.customerId));
    if(!c || c.deleted) return;
    const tm = new Date(j.doneAt || ((j.date || '') + 'T12:00:00')).getTime();
    if(!tm || isNaN(tm)) return;
    out.push({id: 'worepair:' + j.id, kind: 'repair', notes: 'Replacement needed: ' + items.join(', '),
      customerId: c.id, name: displayName(c.name), body: 'Work order' + (j.title ? ': ' + j.title : ''), t: tm,
      jobKey: 'wo:' + j.id, tech: j.doneBy === 'office' ? 'the office' : techName(j.doneBy || j.technicianId)});
  });
  // Tasks finished in the field (Oct 3): their notes and videos
  (lsGet('tasks') || []).forEach(t=>{
    if(!t || !t.done || !t.id) return;
    const tm = new Date(t.doneAt || ((t.date || '') + 'T12:00:00')).getTime();
    if(!tm || isNaN(tm)) return;
    const cid = (t.customerIds || [])[0] || '';
    const c = cid ? (customers || []).find(x => x && String(x.id) === String(cid)) : null;
    const base = {customerId: c ? c.id : '', name: c ? displayName(c.name) : (t.title || 'Task'),
      body: calIsRefill(t) ? 'Clean & refill' : 'Task' + (c && t.title ? ': ' + t.title : ''), t: tm, jobKey: c ? 'tk:' + t.id : '',
      tech: t.doneBy === 'office' ? 'the office' : techName(t.doneBy || t.technicianId)};
    const notes = String(t.doneNotes || '').trim();
    if(notes && noteOk('tknote:' + t.id, tm)) out.push(Object.assign({id: 'tknote:' + t.id, kind: 'note', notes: notes}, base));
    const vids = [t.doneVideo].concat(t.doneVideoMore || []).filter(Boolean);
    if(vids.length && now - tm <= ALERT_VIDEO_DAYS * 86400000) out.push(Object.assign({id: 'tkvideo:' + t.id, kind: 'video', refs: vids}, base));
  });
  // Quotes the customer approved or declined from the email (Oct 15), on the
  // Repairs tab. Pressing one opens it in the customer's Quotes & Orders.
  (typeof workOrders !== 'undefined' ? workOrders : []).forEach(w=>{
    if(!w || !w.id || !w.answeredByCustomer || !(w.approved || w.denied)) return;
    if((w.type || 'Quote') !== 'Quote') return;
    const c = (customers || []).find(x => x && String(x.id) === String(w.customerId));
    if(!c || c.deleted) return;
    const at = w.approved ? w.approvedAt : w.deniedAt;
    const tm = new Date(at || w.createdAt || 0).getTime();
    // A changed answer on any line comes up new again (Nov 1)
    const qid = 'quote:' + w.id + ':' + (w.approved ? 'a' : 'd') + (Array.isArray(w.lineAnswers) && quoteLineTally(w).mixed ? ':' + w.lineAnswers.map(x => x === 'approved' ? 'a' : x === 'denied' ? 'd' : '-').join('') : '');
    if(!tm || isNaN(tm) || !noteOk(qid, tm)) return;   // answered in the last 30 days
    const what = (w.lineItems || []).map(li => li && li.description).filter(Boolean).join(', ') || w.name || '';
    out.push({id: qid, kind: 'repair', tagText: 'Estimate', answer: w.approved ? 'approved' : 'denied',
      customerId: c.id, name: displayName(c.name),
      body: 'Estimate' + (w.number ? ' #' + quoteNumberText(w.number) : ''), t: tm, jobKey: 'q:' + w.id, tech: '',
      notes: (()=>{
        // Some lines approved and some not (Nov 1): which is which
        const lt = quoteLineTally(w);
        if(w.approved && lt.mixed){
          const pick = want => (w.lineItems || []).filter((li, i) => li && w.lineAnswers[i] === want).map(li => li.description).filter(Boolean).join(', ');
          const ok = pick('approved'), no = pick('denied');
          return 'Approved ' + lt.yes + ' of ' + lt.of + ' lines by the customer' + (ok ? '\nApproved: ' + ok : '') + (no ? '\nDeclined: ' + no : '');
        }
        return (w.approved ? 'Approved' : 'Declined') + ' by the customer'
          + (w.total ? ' — ' + qoMoney(w.total) : '') + (what ? '\n' + what : '');
      })()});
  });
  // Messages customers sent about a quote (Oct 22), on the Repairs tab with
  // the answers; pressing one opens the quote in their Jobs tab
  (typeof workOrders !== 'undefined' ? workOrders : []).forEach(w=>{
    if(!w || !w.id || !(w.customerMessages || []).length) return;
    const c = (customers || []).find(x => x && String(x.id) === String(w.customerId));
    if(!c || c.deleted) return;
    w.customerMessages.forEach(m=>{
      const tm = new Date(m.at || 0).getTime();
      if(!tm || isNaN(tm) || !noteOk('qmsg:' + w.id + ':' + m.at, tm)) return;
      out.push({id: 'qmsg:' + w.id + ':' + m.at, kind: 'repair', tagText: 'Message',
        customerId: c.id, name: displayName(c.name),
        body: 'Message about estimate' + (w.number ? ' #' + quoteNumberText(w.number) : ''), t: tm, jobKey: 'q:' + w.id, tech: '',
        notes: m.text});
    });
  });
  // Emails that didn't go out (Oct 8)
  const fails = lsGet('emailFailures');
  if(fails && typeof fails === 'object') Object.keys(fails).forEach(id=>{
    const f = fails[id];
    if(!f || !f.t) return;
    const c = f.customerId ? (customers || []).find(x => x && String(x.id) === String(f.customerId)) : null;
    out.push({id: id, kind: 'email', customerId: c ? c.id : '', name: c ? displayName(c.name) : (f.name || 'Customer'),
      body: f.what || 'Email', t: f.t, tech: f.by || '',
      notes: (f.event === 'bounced' ? 'Bounced' : f.event === 'complained' ? 'Marked as spam' : 'Not sent')
        + (f.to ? (f.event === 'complained' ? ' by ' : ' to ') + f.to : '') + (f.reason ? ' \u2014 ' + f.reason : '')});
  });
  // Someone added from the app while adding a job (Dec 16): their details are still to fill in
  (customers || []).forEach(c=>{
    if(!c || !c.id || c.deleted || c.oneTime || c.needsInfo !== true) return;
    out.push({id: 'newcust:' + c.id, kind: 'newcust', tagText: 'New customer', customerId: c.id, name: displayName(c.name), body: 'Added from the app',
      notes: 'Added from the app while adding a job. Fill out the rest of the customer\u2019s information.', t: new Date(c.addedFromApp || c.createdAt || Date.now()).getTime() || Date.now()});
  });
  // Reminders (Oct 10): drains now due, and filter clean groups coming up
  try{ collectReminders().forEach(r => out.push(r)); }catch(e){ weirProblem('collectAlerts', e); }
  const gone = alertsGone();
  const kept = out.filter(a => !gone[a.id]);
  // Newest to arrive at the top (Oct 10): each alert's place is when it first
  // showed up here, not the visit's or due date, so a new one always lands on
  // top until a newer one comes. Kept for every office computer.
  const arrived = lsGet('alertsArrived') || {};
  const stamp = Date.now();
  let changed = false;
  kept.forEach(a=>{
    if(!arrived[a.id]){ arrived[a.id] = stamp; changed = true; }
    a.arrived = arrived[a.id];
  });
  // Forget ones long gone, so the list doesn't grow for ever
  const live = new Set(kept.map(a => a.id));
  Object.keys(arrived).forEach(id=>{
    if(!live.has(id) && stamp - arrived[id] > 180 * 86400000){ delete arrived[id]; changed = true; }
  });
  if(changed) lsSet('alertsArrived', arrived);
  kept.sort((a, b) => (b.arrived - a.arrived) || (b.t - a.t));
  return kept;
}

function collectReminders(){
  const out = [];
  if(typeof pdBodies !== 'function') return out;
  const today = pdToday();
  (customers || []).forEach(c=>{
    if(!c || !c.id || c.deleted || c.active === false || c.drainsSelf) return;
    pdBodies(c).forEach(b=>{
      const due = pdDue(c, b.key);
      if(!due || due > today) return;
      const isSpa = b.key === 'spa';
      out.push({id: 'remdrain:' + c.id + ':' + b.key + ':' + due, kind: 'reminder', remind: 'drain', body: b.key,
        customerId: c.id, name: displayName(c.name), t: new Date(due + 'T08:00:00').getTime(),
        tech: '', notes: (isSpa ? 'Spa drain' : b.key === 'pool' ? 'Pool drain' : b.label + ' drain') + ' due '
          + pdDate(due) + ' \u2014 last drained ' + pdDate(pdLast(c, b.key)),
        bodyLabel: isSpa ? 'Spa drain' : b.key === 'pool' ? 'Pool drain' : b.label + ' drain'});
    });
  });
  const soon = pdAddDays(today, REMINDER_GROUP_DAYS), back = pdAddDays(today, -30);
  (typeof filterGroups !== 'undefined' ? filterGroups : []).forEach(g=>{
    if(!g || !g.date || !(g.customerIds || []).length) return;
    if(g.date > soon || g.date < back) return;
    const n = (g.customerIds || []).length;
    // Where each customer is up to for this date (Nov 9). A group whose every
    // customer is done isn't "not scheduled yet"; it was, and it's finished.
    const st = fgCleanStatus(g), live = fgLiveIds(g);
    const allDone = live.length > 0 && live.every(cid => st[cid] === 'done');
    // The day after: anyone on the route for that day who wasn't cleaned, or whose
    // clean was skipped, comes up on its own
    if(g.date < today){
      const recs = (lsGet('scheduledFilterCleans') || []).filter(f => f && !f.reopened && f.groupId === g.id && f.date === g.date);
      const nameOf = cid => { const c = (customers || []).find(x => x && x.id === cid); return c ? displayName(c.name) : 'A customer'; };
      const missed = [], skipped = [];
      live.forEach(cid=>{
        const mine = recs.filter(f => f.customerId === cid);
        if(!mine.length) return;                                   // never put on the route: the "not scheduled" one covers it
        if(mine.some(f => f.status === 'done' && !f.doneSkipped)) return;
        if(mine.some(f => f.status === 'done')) skipped.push(nameOf(cid));
        else missed.push(nameOf(cid));
      });
      if(missed.length || skipped.length){
        const parts = [];
        if(missed.length) parts.push('Not done: ' + missed.join(', '));
        if(skipped.length) parts.push('Skipped: ' + skipped.join(', '));
        out.push({id: 'remfcmiss:' + g.id + ':' + g.date, kind: 'reminder', remind: 'filters', groupId: g.id,
          customerId: '', name: g.name || 'Filter clean group', t: new Date(pdAddDays(g.date, 1) + 'T08:00:00').getTime(), tech: '',
          notes: 'Filter cleans on ' + pdDate(g.date, true) + '\n' + parts.join('\n'),
          bodyLabel: 'Filter cleans'});
      }
    }
    if(allDone || g.finalized) return;
    // "Not scheduled yet" means exactly that (Dec 7): a group that was put on a
    // day has clean records for it, so it is not unscheduled whatever became of
    // those cleans. Without this, pausing or reviving a customer made a finished
    // group look unfinished and an old due date came back as a fresh alert.
    const anyRecord = (lsGet('scheduledFilterCleans') || [])
      .some(f => f && !f.reopened && f.groupId === g.id && f.date === g.date);
    if(anyRecord) return;
    out.push({id: 'remfc:' + g.id + ':' + g.date, kind: 'reminder', remind: 'filters', groupId: g.id,
      customerId: '', name: g.name || 'Filter clean group', t: new Date(g.date + 'T08:00:00').getTime(), tech: '',
      notes: 'Filter cleans ' + (g.date < today ? 'were due ' : 'due ') + pdDate(g.date, true) + ' for ' + n + (n === 1 ? ' customer' : ' customers') + ' \u2014 not scheduled yet',
      bodyLabel: 'Filter cleans'});
    // One reminder, then one more a week on if it is still not on the calendar,
    // and nothing after that
    if(g.date <= pdAddDays(today, -REMINDER_GROUP_DAYS)){
      out.push({id: 'remfcwk:' + g.id + ':' + g.date, kind: 'reminder', remind: 'filters', groupId: g.id,
        customerId: '', name: g.name || 'Filter clean group',
        t: new Date(pdAddDays(g.date, REMINDER_GROUP_DAYS) + 'T08:00:00').getTime(), tech: '',
        notes: 'Still not scheduled \u2014 filter cleans were due ' + pdDate(g.date, true) + ' for ' + n
          + (n === 1 ? ' customer' : ' customers') + '. This is the last reminder for that date.',
        bodyLabel: 'Filter cleans'});
    }
  });
  return out;
}

function pdAddDays(iso, n){
  const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

// Pressing a reminder: the Drains page with the customer in their list, or the
// filter clean group opened, lit up for a moment
function openReminder(a){
  const land = el=>{
    if(!el) return;
    el.scrollIntoView({block: 'center'});
    el.classList.remove('alert-landed'); void el.offsetWidth; el.classList.add('alert-landed');
  };
  switchView('workcenter');
  if(a.remind === 'drain'){
    const c = (customers || []).find(x => x && String(x.id) === String(a.customerId));
    if(!c){ showToast('This customer is no longer on file'); return; }
    applyWorkCenterMode('drains');
    const tech = document.getElementById('drainTech');
    if(tech && tech.value && (tech.value === 'none' ? c.technicianId : String(c.technicianId || '') !== tech.value)) tech.value = '';
    openDrainBuckets.clear();            // one list open at a time (Nov 1)
    openDrainBuckets.add(pdBucket(c));
    renderPoolDrains();
    setTimeout(()=> land(document.querySelector('#drainStatusList [data-pd-customer="' + CSS.escape(String(c.id)) + '"]')), 60);
    return;
  }
  if(a.remind === 'filters'){
    const g = filterGroups.find(x => x.id === a.groupId);
    if(!g){ showToast('This group is no longer here'); return; }
    applyWorkCenterMode('filters');
    const tech = document.getElementById('filterGroupTech');
    if(tech) tech.value = '';
    openFilterGroupIds.add(g.id);
    // The page the group is on
    const at = filterGroups.indexOf(g);
    filterGroupPage = at === -1 ? 1 : Math.floor(at / FILTER_GROUPS_PER_PAGE) + 1;
    renderFilterGroups();
    setTimeout(()=> land(document.querySelector('#filterGroupList > [data-reorder-key="' + CSS.escape(String(g.id)) + '"]')), 60);
  }
}

function alertWhen(t){
  const d = new Date(t);
  const time = d.toLocaleTimeString(undefined, {hour: 'numeric', minute: '2-digit'});
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const day = new Date(d); day.setHours(0, 0, 0, 0);
  const diff = Math.round((today - day) / 86400000);
  if(diff === 0) return 'Today, ' + time;
  if(diff === 1) return 'Yesterday, ' + time;
  return d.toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) + ', ' + time;
}

function updateAlertsBadge(list){
  const badge = document.getElementById('alertsBadge');
  if(!badge) return 0;
  const seen = alertsSeen();
  const n = (list || collectAlerts()).filter(a => !seen[a.id]).length;
  badge.textContent = String(n);
  badge.style.display = n ? 'inline-flex' : 'none';
  try{ localStorage.setItem('weirAlertsCount', String(n)); }catch(e){ weirProblem('updateAlertsBadge', e); }
  return n;
}

function renderAlerts(){
  const box = document.getElementById('alertsList');
  if(!box) return;
  const all = collectAlerts();
  const seen = alertsSeen();
  const n = updateAlertsBadge(all);
  const newBtn = document.querySelector('#alertsSeenControl [data-alerts="new"]');
  if(newBtn) newBtn.textContent = 'New' + (n ? ' (' + n + ')' : '');
  document.querySelectorAll('#alertsSeenControl [data-alerts]').forEach(b => b.classList.toggle('active', b.dataset.alerts === alertsView));
  document.querySelectorAll('#alertsKindControl [data-kind]').forEach(b => b.classList.toggle('active', b.dataset.kind === alertsKind));
  // How many new on each tab (Oct 8)
  // and in blue how many are starred (Nov 1)
  const favs = alertsFavMap();
  const isFav = a => favs[a.id] > 0;
  document.querySelectorAll('#alertsKindControl [data-kind]').forEach(b=>{
    if(!b.dataset.label) b.dataset.label = b.textContent;
    const k = b.dataset.kind;
    const c = k === 'fav' ? 0 : all.filter(a => !seen[a.id] && (k === 'all' || a.kind === k)).length;
    const fc = k === 'all' ? 0 : all.filter(a => isFav(a) && (k === 'fav' || a.kind === k)).length;
    b.textContent = '';
    if(k === 'fav') b.insertAdjacentHTML('beforeend', '<svg width="13" height="13" viewBox="0 0 24 24" aria-hidden="true" style="vertical-align:-2px;margin-right:5px;"><path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.6 6.8 19.4l1-5.9L3.5 9.4l5.9-.8z" fill="#2F7BD8"/></svg>');
    b.appendChild(document.createTextNode(b.dataset.label));
    if(c){
      const pill = document.createElement('span');
      pill.className = 'alerts-tab-count';
      pill.textContent = String(c);
      b.appendChild(pill);
    }
    if(fc){
      const pill = document.createElement('span');
      pill.className = 'alerts-tab-count fav';
      pill.title = fc === 1 ? '1 starred' : fc + ' starred';
      pill.textContent = String(fc);
      b.appendChild(pill);
    }
  });
  const allSeen = document.getElementById('btnAlertsAllSeen');
  if(allSeen) allSeen.style.display = n ? '' : 'none';

  // One list, new and seen together; new ones carry a NEW badge (Oct 3)
  const rowsAll = all.filter(a => alertsKind === 'all' || (alertsKind === 'fav' ? isFav(a) : a.kind === alertsKind));
  // On All, the starred ones first (they sit in the Favorites box at the top)
  if(alertsKind === 'all') rowsAll.sort((x, y) => (isFav(y) ? 1 : 0) - (isFav(x) ? 1 : 0));
  // Anything marked NEW sits at the top of whichever tab it's on (Nov 16); the
  // rest keep their order
  { const nw = a => seen[a.id] ? 0 : 1;
    const fv = a => alertsKind === 'all' && isFav(a) ? 1 : 0;
    rowsAll.sort((x, y) => (fv(y) - fv(x)) || (nw(y) - nw(x))); }
  // Ten a page, on every tab, each tab keeping its own page (Nov 1)
  const pageCount = Math.max(1, Math.ceil(rowsAll.length / ALERTS_PER_PAGE));
  const page = Math.min(Math.max(1, alertsPages[alertsKind] || 1), pageCount);
  alertsPages[alertsKind] = page;
  const rows = rowsAll.slice((page - 1) * ALERTS_PER_PAGE, page * ALERTS_PER_PAGE);
  // Only redrawn when what it shows has changed. A sync saves visits and
  // customers often, and rebuilding the same list each time flashed the row
  // under the pointer white (Oct 2).
  // (today's date is part of it, so "Today" turns to "Yesterday" overnight)
  // Select multiple, at the top right (Oct 3)
  const selKey = 'alerts';
  const selSt = listSel(selKey);
  const redrawSel = ()=>{ box.dataset.shape = ''; renderAlerts(); };
  const slot = document.getElementById('alertsSelectSlot');
  if(slot){
    slot.innerHTML = '';
    if(rows.length){
      const bar = selectionBar(selKey, rows.map(a => a.id), 'alert', ids=>{ dismissAlerts(ids); }, redrawSel, null, false,
        [{label: 'Mark seen', run: ids=>{
          const s0 = alertsSeen(); ids.forEach(id => { s0[id] = Date.now(); }); saveAlertsSeen(s0);
          showToast('Marked ' + ids.length + ' seen');
        }}]);
      bar.style.margin = '0';
      bar.style.display = 'flex';            // just the buttons, beside Mark all seen
      bar.style.gap = '8px';
      slot.appendChild(bar);
    }
  }
  if(allSeen && selSt.on) allSeen.style.display = 'none';
  const shape = new Date().toDateString() + '|' + alertsKind + '|p' + page + '/' + rowsAll.length + '|' + rows.filter(isFav).map(a => a.id).join(',') + '|' + (selSt.on ? 'sel:' + Array.from(selSt.ids).join(',') : '') + '|' + rows.map(a => a.id + ':' + (seen[a.id] ? 's' : 'n') + ':' + (a.tech || '') + ':'
    + (a.kind === 'video' ? a.refs.length : a.notes) + ':' + a.name + ':' + a.body).join('|');
  if(box.dataset.shape === shape && box.childNodes.length) return;
  box.dataset.shape = shape;
  box.innerHTML = '';
  if(!rows.length){
    box.innerHTML = emptyState(alertsKind === 'fav' ? 'No favorites yet. Press the star on an alert to keep it here.' : 'No alerts yet.');
    return;
  }
  // On All, the starred ones sit in their own box at the top (Nov 1)
  let favBox = null;
  if(alertsKind === 'all' && rows.some(isFav)){
    favBox = document.createElement('div');
    favBox.className = 'alerts-fav-box';
    favBox.innerHTML = '<div class="alerts-fav-head"><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.6 6.8 19.4l1-5.9L3.5 9.4l5.9-.8z" fill="#2F7BD8"/></svg>Favorites</div>';
    box.appendChild(favBox);
  }
  rows.forEach(a=>{
    const row = document.createElement('div');
    row.className = 'alert-row';
    const tick = selectionTick(selKey, a.id, redrawSel);
    if(tick){ tick.style.marginTop = '4px'; row.appendChild(tick); }
    const tag = document.createElement('span');
    tag.className = 'alert-tag ' + a.kind;
    tag.textContent = a.tagText ? a.tagText : a.kind === 'video' ? 'Video' : (a.kind === 'repair' ? 'Repair' : (a.kind === 'email' ? 'Email' : a.kind === 'reminder' ? 'Reminder' : 'Note'));
    const body = document.createElement('div');
    body.style.cssText = 'flex:1;min-width:0;';
    const t1 = document.createElement('div');
    t1.style.cssText = 'font-size:14px;font-weight:600;';
    t1.textContent = a.name + ' \u2013 ' + (a.kind === 'reminder' ? a.bodyLabel : a.body);
    // NEW until it's opened, watched or marked seen
    // A quote's answer (Nov 1): a green Approved or red Declined badge, with
    // its tag and a stripe down the row's left edge in the same colour
    if(a.answer){
      const ok = a.answer === 'approved';
      const pill = document.createElement('span');
      pill.textContent = ok ? '\u2713 Approved' : '\u2715 Declined';
      pill.style.cssText = 'display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;padding:2px 9px;border-radius:999px;vertical-align:middle;margin-left:8px;'
        + (ok ? 'background:#E3F2E8;color:#2E6B47;' : 'background:#FBEAE4;color:var(--rust);');
      t1.appendChild(pill);
      tag.style.background = ok ? '#E3F2E8' : '#FBEAE4';
      tag.style.color = ok ? '#2E6B47' : 'var(--rust)';
      row.style.boxShadow = 'inset 4px 0 0 ' + (ok ? '#2E8B57' : '#B8492E');
    }
    if(!seen[a.id]){
      const isNew = document.createElement('span');
      isNew.textContent = 'NEW';
      isNew.style.cssText = 'background:var(--gold);color:#fff;font-size:10px;font-weight:700;padding:2px 7px;'
        + 'border-radius:6px;vertical-align:middle;margin-left:8px;letter-spacing:.04em;';
      t1.appendChild(isNew);
    }
    const t2 = document.createElement('div');
    t2.style.cssText = 'font-size:12.5px;color:var(--muted);margin-top:2px;';
    // When the alert came in (Oct 10), not when the visit or due date was
    const bits = [alertWhen(a.arrived || a.t)];
    if(a.tech) bits.push('by ' + a.tech);
    if(a.kind === 'video'){
      bits.push('Deleted after ' + new Date(a.t + ALERT_VIDEO_DAYS * 86400000)
        .toLocaleDateString(undefined, {month: 'short', day: 'numeric'}));
    }
    t2.textContent = bits.join(' \u00b7 ');
    const t3 = document.createElement('div');
    t3.style.cssText = 'font-size:13.5px;margin-top:6px;white-space:pre-line;';
    t3.textContent = a.kind === 'video' ? a.refs.length + (a.refs.length === 1 ? ' video' : ' videos') : a.notes;
    body.appendChild(t1); body.appendChild(t2); body.appendChild(t3);

    const acts = document.createElement('div');
    acts.style.cssText = 'display:flex;gap:8px;flex-shrink:0;align-items:center;';
    // Each button has its own column of one width, kept even when a row has no
    // such button, so Watch video, Open report and Mark seen line up (Oct 3)
    const small = (text, w) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'btn btn-ghost';
      b.style.cssText = 'width:' + w + 'px;flex:0 0 ' + w + 'px;padding:5px 0;font-size:12px;text-align:center;justify-content:center;';
      b.textContent = text;
      return b;
    };
    const spacer = w => { const d = document.createElement('span'); d.style.cssText = 'flex:0 0 ' + w + 'px;'; return d; };
    if(a.kind !== 'video') acts.appendChild(spacer(128));
    if(a.kind === 'video'){
      const watch = small('\u25b6 Watch video' + (a.refs.length > 1 ? 's' : ''), 128);
      watch.addEventListener('click', e=>{
        e.stopPropagation();
        // Watched: no longer new
        if(!seen[a.id]){ const s = alertsSeen(); s[a.id] = Date.now(); saveAlertsSeen(s); }
        openVisitVideos(a.refs);
        try{ renderAlerts(); }catch(err){ weirProblem('renderAlerts', err); }
      });
      acts.appendChild(watch);
    }
    // Opening the report marks the alert seen (Oct 3). A filter clean opens in
    // Quotes & Orders, a visit in Service reports.
    const openAndSee = ()=>{
      if(!seen[a.id]){
        const s = alertsSeen();
        s[a.id] = Date.now();
        saveAlertsSeen(s);
      }
      if(a.kind === 'reminder'){ openReminder(a); return; }
      if(!a.customerId){ try{ renderAlerts(); }catch(e){ weirProblem('renderAlerts', e); } return; }   // a task with no customer
      if(a.kind === 'email' || a.kind === 'newcust'){
        // An email that didn't go out: the customer, to check their address
        const c = (customers || []).find(x => x && String(x.id) === String(a.customerId));
        if(c){ switchView('customers'); viewCustomer(c); }
      } else if(a.jobKey) openJobReport(a.customerId, a.jobKey); else openAlertReport(a);
      try{ renderAlerts(); }catch(e){}
    };
    // Pressing the row opens the report (Open report and Mark seen buttons
    // gone, Oct 3); while selecting, it ticks the row instead
    row.style.cursor = 'pointer';
    row.title = selSt.on ? 'Tick this alert' : (a.kind === 'email' ? 'Open the customer' : a.kind === 'reminder' ? (a.remind === 'filters' ? 'Open the group' : 'Open Drains') : 'Open the report');
    row.addEventListener('click', e=>{
      if(e.target.closest('button, a, input')) return;
      if(selSt.on){ toggleSelected(selKey, a.id, redrawSel); return; }
      openAndSee();
    });
    // The bin at the far right: off the list, after asking
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-ghost';
    del.textContent = 'Delete';
    del.title = 'Take this alert off the list';
    del.style.cssText = 'width:auto;padding:4px 10px;font-size:11.5px;color:var(--rust);border-color:#EFC0B4;';
    del.addEventListener('click', async e=>{
      e.stopPropagation();
      const ok = await confirmDialog('Delete this alert? It comes off this list on this computer; the report itself stays.', 'Delete');
      if(!ok) return;
      dismissAlerts([a.id]);
      if(isFav(a)) setAlertFav(a.id, false);
      redrawSel();
    });
    // Mark seen, on new ones only (its room kept on the rest so the columns
    // line up), then the star, then the bin (Nov 1)
    const markSeen = small('Mark seen', 84);
    // A bigger press than the other buttons (Nov 9)
    markSeen.style.cssText = 'width:104px;flex:0 0 104px;padding:11px 0;font-size:13px;text-align:center;justify-content:center;';
    if(seen[a.id]) markSeen.style.visibility = 'hidden';
    markSeen.title = 'Mark this alert seen';
    markSeen.addEventListener('click', e=>{
      e.stopPropagation();
      const s = alertsSeen(); s[a.id] = Date.now(); saveAlertsSeen(s);
      renderAlerts();
    });
    acts.appendChild(markSeen);
    const fav = isFav(a);
    const star = document.createElement('button');
    star.type = 'button';
    star.className = 'btn btn-ghost alert-star' + (fav ? ' on' : '');
    star.title = fav ? 'Take out of Favorites' : 'Add to Favorites';
    star.setAttribute('aria-label', star.title);
    star.setAttribute('aria-pressed', fav ? 'true' : 'false');
    star.innerHTML = '<svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.2l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.6 6.8 19.4l1-5.9L3.5 9.4l5.9-.8z" fill="' + (fav ? '#2F7BD8' : 'none') + '" stroke="' + (fav ? '#2F7BD8' : '#7C918E') + '" stroke-width="1.8" stroke-linejoin="round"/></svg>';
    star.addEventListener('click', e=>{
      e.stopPropagation();
      setAlertFav(a.id, !fav);
      renderAlerts();
    });
    acts.appendChild(star);
    acts.appendChild(del);
    row.appendChild(tag); row.appendChild(body); row.appendChild(acts);
    (favBox && fav ? favBox : box).appendChild(row);
  });
  if(pageCount > 1){
    const pager = buildListPager(page, pageCount, rowsAll.length, p=>{
      alertsPages[alertsKind] = p;
      renderAlerts();
      const top = document.getElementById('view-alerts');
      if(top) top.scrollIntoView({block: 'start'});
    }, 'margin-top:16px;padding-top:14px;border-top:1px solid var(--line);');
    box.appendChild(pager);
  }
}

// The customer's Service reports, with that visit's report opened
function openAlertReport(a){
  const c = (customers || []).find(x => x && String(x.id) === String(a.customerId));
  if(!c){ showToast('This customer is no longer on file'); return; }
  switchView('customers');
  viewCustomer(c);
  const tab = document.querySelector('#profileTabControl .history-type-btn[data-tab="history"]');
  if(tab) tab.click();
  historyDateFilter = '';
  const box = document.getElementById('historyDateFilter');
  if(box) box.value = '';
  let match = null, at = 0;
  try{
    const visits = reportVisitsFor(c);
    at = visits.findIndex(v => v.parts.some(p => p.r && String(p.r.id) === String(a.readingId)));
    match = at >= 0 ? visits[at] : null;
  }catch(e){}
  historyOpenId = match ? match.id : null;
  historyOpenBody = null;
  historyPageKey = c.id + '|visits|';
  historyPage = match ? Math.floor(at / HISTORY_PER_PAGE) + 1 : 1;
  try{ showHistory(c.id, c.name); }catch(e){}
  if(!match) showToast('That report is no longer here \u2014 showing all their reports');
}

function alertsNoteSave(key){
  if(!(key === 'customers' || key.indexOf('readings:') === 0 || key.indexOf('spaReadings:') === 0
       || key.indexOf('fountainReadings:') === 0)) return;
  clearTimeout(alertsTimer);
  alertsTimer = setTimeout(()=>{
    try{
      const page = document.getElementById('view-alerts');
      if(page && page.classList.contains('active')) renderAlerts();
      else updateAlertsBadge();
    }catch(e){}
  }, 1500);
}

function switchView(view){
  try{ if(window.releaseTabHold) window.releaseTabHold(); }catch(e){}
  // Anything being typed on a profile is kept on the way out
  try{ if(typeof saveOpenProfileEdits === 'function') saveOpenProfileEdits(); }catch(e){ weirProblem('switchView', e); }
  const keep = false;
  // Readings and dosages always opens on year-round; a season stays chosen
  // only while the page is open
  if(selectedSeasonId){
    selectedSeasonId = null;
    chemConfig = loadChemConfig();
  }
  // Leaving the filter clean groups for another page starts their minute
  // Another tab on the left: every filter clean group closed for next time (Oct 18)
  if(view !== 'workcenter' && typeof onFilterGroupsPage === 'function' && onFilterGroupsPage()){ filtersLeftAt = null; openFilterGroupIds.clear(); }
  // Customers' answers to quotes, fresh on opening the WorkCenter
  if(view === 'workcenter' && typeof takeQuoteAnswers === 'function') setTimeout(takeQuoteAnswers, 0);
  // Leaving the WorkCenter's Quote / Work Order / Task form for another page
  // holds what was typed for a minute, like switching tabs does
  const wcPage = document.getElementById('view-workcenter');
  // Leaving Drains for another page: ticks cleared and lists closed for next
  // time (Oct 13). The drain calendar is never touched.
  if(view !== 'workcenter' && wcPage && wcPage.classList.contains('active')
     && typeof workCenterMode !== 'undefined' && workCenterMode === 'drains'
     && typeof pdResetOnLeave === 'function') pdResetOnLeave();
  // Leaving Filter cleans for another page: All technicians,
  // no day chosen, next time (Oct 13)
  if(view !== 'workcenter' && wcPage && wcPage.classList.contains('active')
     && typeof workCenterMode !== 'undefined' && workCenterMode === 'filters'
     && typeof wcCalResetOnLeave === 'function') wcCalResetOnLeave('filters');
  // Leaving the Calendar for another page (Oct 18): the same
  if(view !== 'workcenter' && wcPage && wcPage.classList.contains('active')
     && typeof workCenterMode !== 'undefined' && workCenterMode === 'calendar'
     && typeof wcCalResetOnLeave === 'function') wcCalResetOnLeave('calendar');
  if(view !== 'workcenter' && wcPage && wcPage.classList.contains('active')
     && typeof workCenterMode !== 'undefined' && workCenterMode === 'quotes'
     && typeof leaveWcForm === 'function'){
    leaveWcForm();
  }
  // Coming to Account from anywhere else always starts on Business. Only
  // staying on the Account page keeps whichever tab was chosen.
  const acctView = document.getElementById('view-account');
  if(view === 'account' && !keep && !(acctView && acctView.classList.contains('active'))){
    accountTab = 'business';
  }
  // Every tab opens as it did the first time (Oct 18): coming from another tab,
  // nothing left open, no search typed, no filter or month chosen
  {
    const fromTab = document.querySelector('nav .tab.active');
    if(!fromTab || fromTab.dataset.view !== view){ try{ freshTabOnArrival(view); }catch(e){} }
  }
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));

  // Customer Customization is its own tab but reuses the Readings and Dosages
  // screen, so there is no separate element to show for it.
  const el = document.getElementById('view-' + view);
  if(el) el.classList.add('active');
  // Back as it was: a technician's own page, if that was what was showing
  if(keep && webLeftEl[view] && webLeftEl[view] !== 'view-' + view){
    const was = document.getElementById(webLeftEl[view]);
    if(was){ if(el) el.classList.remove('active'); was.classList.add('active'); }
  }
  if(keep && view === 'customerconfig') document.getElementById('view-chemconfig').classList.add('active');

  document.querySelectorAll('.tab').forEach(t=>{
    t.classList.toggle('active', t.dataset.view === view);
  });
  if(view === 'alerts') renderAlerts();
  if(view === 'settings') renderStorageMeter();
  if(view === 'settings') renderOfflineStatus();
  if(view === 'account') renderAccount();
  if(view === 'chemconfig' && keep && webLeftSeason[view]){
    // The season that was showing
    const btn = document.querySelector('#seasonControl .history-type-btn[data-season="' + webLeftSeason[view] + '"]');
    if(btn) btn.click();
  }
  if(view === 'chemconfig' && !keep){
    selectedChemConfigType = 'pool';
    document.querySelectorAll('#chemConfigTypeControl .history-type-btn').forEach(b=>{
      b.classList.toggle('active', b.dataset.type === 'pool');
    });
    applyChemConfigMode(false);
    renderChemConfigLists();
  }
  if(view === 'customerconfig' && !keep){
    // Same editing screen, fixed to one customer. Sharing it avoids a second
    // set of list containers with duplicate ids.
    document.getElementById('view-chemconfig').classList.add('active');
    selectedChemConfigType = 'custom';
    // Start blank each time — coming back to a customer still loaded is a good
    // way to edit the wrong person's setup without noticing.
    closeCustomSetup();
    applyChemConfigMode(true);
    renderChemConfigLists();
    // Groups are drawn on arrival, from the saved list, which a sync may have
    // changed since the page loaded
    customerGroups = lsGet('customerGroups') || [];
    renderGroupList();
  }
  if(view === 'productsservices' && !keep) renderProductsServicesList();
  if(view === 'customers' && !keep){
    customerPage = 1;
    hideCustomerForm();
  }
  if(view === 'technicians' && !keep){
    resetTechForm();
    hideTechForm();
    renderCompanySignIn();
    loadTechAccounts();
    // Always arrives on Today's Route (Nov 10), for today, whichever tab was open last time
    photoStepOpen = null;
    try{ twDateISO = twLocalISO(new Date()); }catch(e){ weirProblem('switchView', e); }
    const routeTab = document.querySelector('#techMainTabs .history-type-btn[data-techmain="route"]');
    if(routeTab) routeTab.click();
  }
  if(view === 'map' && keep){
    setTimeout(()=>{ if(routeMapInstance) routeMapInstance.invalidateSize(); }, 50);
  }
  if(view === 'map' && !keep){
    selectedMapDay = DAYS_OF_WEEK[new Date().getDay()];
    selectedRoute = null;
    renderRoutesList();
    renderMapDayFilter();
    renderRouteFilter();
    renderMapLegend();
    renderRouteOrderList();
    initRouteMap();
    setTimeout(()=>{
      if(routeMapInstance) routeMapInstance.invalidateSize();
      renderRouteMapPins();
    }, 50);
  }
  if(view === 'history' && !keep){
    billingPage = 1;
    openBillingIds.clear();
    renderBilling();
    // Opens on Service history, as WorkCenter opens on its first section (Oct 18)
    try{ setHistoryPane('service'); }catch(e){}
  }
  // Back on WorkCenter's Drains from another page: every list closed again (Oct 11)
  if(view === 'workcenter' && keep && workCenterMode === 'drains'){
    try{ openDrainBuckets.clear(); Object.keys(drainBucketPage).forEach(k => delete drainBucketPage[k]); renderPoolDrains(); }catch(e){}
  }
  if(view === 'workcenter' && keep){
    // As it was: what was typed on the form comes back (it was held on the way out)
    try{ restoreWcDraft(document.getElementById('wcType').value); applyWorkOrderType(); }catch(e){}
  }
  // WorkCenter always opens on the Calendar (Oct 20)
  if(view === 'workcenter' && keep) applyWorkCenterMode('calendar');
  if(view === 'workcenter' && !keep){
    // What was held on the way out stays held while the Calendar shows: the
    // empty form isn't a reason to drop it (Oct 20)
    const heldDrafts = Object.assign({}, wcDrafts);
    applyWorkCenterMode('calendar');
    resetWorkOrderForm(true);
    document.getElementById('wcCustomer').value = '';
    document.getElementById('scCustomer').value = '';
    populateWorkCenterCustomerSelect(document.getElementById('scCustomer'));
    renderLineItems();
    recalcWorkOrderTotal();
    renderWorkOrderHistory();
    renderServiceCallsList();
    // Anything held from leaving a minute ago stays held, and comes back on
    // Work orders and quotes (applyWorkCenterMode puts it back, Oct 20)
    Object.keys(heldDrafts).forEach(k => { if(!wcDrafts[k]) wcDrafts[k] = heldDrafts[k]; });
    applyWorkOrderType();
  }
  // Where it was scrolled to, when it's coming back as it was
  if(keep) window.scrollTo(0, webLeftScroll[view] || 0);
  else window.scrollTo({top: 0, behavior: 'smooth'});
}

// What each tab forgets when it's left (Oct 18), so coming back is like the
// first time it was opened. The rest of each tab's reset is in switchView.
function freshTabOnArrival(view){
  const setVal = (id, v)=>{ const el = document.getElementById(id); if(el) el.value = v; };
  const hide = id=>{ const el = document.getElementById(id); if(el) el.style.display = 'none'; };
  if(view === 'history'){
    billingMonthValue = ''; billingTechId = ''; billingSearchTerm = ''; billingExtraOnly = false;
    setVal('billingTech', ''); setVal('billingSearch', ''); hide('billingSearchClear');
    const ex = document.getElementById('billingExtraOnly'); if(ex) ex.checked = false;
    emailHistMonthValue = ''; emailHistKindValue = ''; emailHistStatusValue = ''; emailHistTerm = '';
    emailHistPage = 1; openEmailHistKeys.clear();
    setVal('emailHistKind', ''); setVal('emailHistStatus', ''); setVal('emailHistorySearch', ''); hide('emailHistorySearchClear');
    try{ setHistoryPane('service'); }catch(e){ weirProblem('freshTabOnArrival', e); }   // back on Service history (Oct 18)
  }
  if(view === 'productsservices'){
    psCategory = 'all'; psSearchTerm = ''; psPage = 1;
    setVal('psSearch', ''); hide('psSearchClear');
    document.querySelectorAll('#psCategoryControl .history-type-btn').forEach(b => b.classList.toggle('active', b.dataset.pscat === 'all'));
    // Inventory forgets its filters too, and the page opens on Products and Services (Dec 8)
    invType = 'all'; invSearchTerm = ''; invBrandValue = ''; invStockValue = 'all'; invPage = 1;
    setVal('invSearch', ''); setVal('invStockFilter', 'all'); hide('invSearchClear');
    document.querySelectorAll('#invTypeControl .history-type-btn').forEach(b => b.classList.toggle('active', b.dataset.invtype === 'all'));
    try{ setProductsPane('products'); }catch(e){ weirProblem('freshTabOnArrival', e); }
  }
  if(view === 'alerts'){ alertsView = 'new'; alertsKind = 'all'; alertsPages = {}; }
  if(view === 'workcenter'){
    openFilterGroupIds.clear();
    fgOpenFilters.clear();
    try{ wcCalResetOnLeave('calendar'); }catch(e){}   // the Calendar back on this month (Oct 18)
    globalHistPage = 1; globalHistSearch = ''; globalHistDate = ''; openGlobalHistIds.clear();
  }
}

function sitePlace(){
  const activeView = document.querySelector('.view.active');
  const navTab = document.querySelector('nav .tab.active');
  const place = {v: activeView && activeView.id === 'view-tech-detail' ? 'tech-detail'
                   : (navTab ? navTab.dataset.view : (activeView ? activeView.id.replace(/^view-/, '') : 'customers'))};
  const shown = id => { const el = document.getElementById(id); return !!el && el.style.display !== 'none'; };
  if(place.v === 'customers' && profileCustomerId && shown('backToListCard')){
    place.c = profileCustomerId;
    const tab = document.querySelector('#profileTabControl .history-type-btn.active');
    place.ct = tab ? tab.dataset.tab : 'profile';
  }
  if(place.v === 'tech-detail'){
    place.t = currentTechDetailId;
    const tab = document.querySelector('#techTabControl .history-type-btn.active');
    place.tt = tab ? tab.dataset.techtab : 'profile';
  }
  if(place.v === 'technicians'){
    const tab = document.querySelector('#techMainTabs .history-type-btn.active');
    place.tm = tab ? tab.dataset.techmain : 'route';
  }
  if(place.v === 'chemconfig'){
    place.b = selectedChemConfigType;
    place.s = selectedSeasonId || null;
  }
  if(place.v === 'workcenter') place.w = workCenterMode;
  if(place.v === 'history') place.h = historyPane;
  return place;
}

function placeKey(p){ return JSON.stringify(p); }

function pressIfThere(selector){
  const el = document.querySelector(selector);
  if(el && !el.classList.contains('active')) el.click();
}

function goToPlace(p){
  if(!p || !p.v) return;
  restoringPlace = true;
  try{
    if(p.v === 'tech-detail'){
      const t = technicians.find(x => x && String(x.id) === String(p.t));
      switchView('technicians');
      if(t){
        openTechDetail(t);
        if(p.tt && p.tt !== 'profile') pressIfThere('#techTabControl .history-type-btn[data-techtab="' + p.tt + '"]');
      }
    } else {
      switchView(p.v);
      if(p.v === 'customers' && p.c){
        const c = customers.find(x => x && String(x.id) === String(p.c));
        if(c){
          viewCustomer(c);
          if(p.ct && p.ct !== 'profile') pressIfThere('#profileTabControl .history-type-btn[data-tab="' + p.ct + '"]');
        }
      }
      if(p.v === 'technicians' && p.tm) pressIfThere('#techMainTabs .history-type-btn[data-techmain="' + p.tm + '"]');
      if(p.v === 'chemconfig'){
        if(p.b && p.b !== 'custom') pressIfThere('#chemConfigTypeControl .history-type-btn[data-type="' + p.b + '"]');
        if(p.s) pressIfThere('#seasonControl .history-type-btn[data-season="' + p.s + '"]');
      }
      if(p.v === 'workcenter' && p.w) pressIfThere('#workCenterTypeControl .history-type-btn[data-type="' + p.w + '"]');
      if(p.v === 'history' && p.h) pressIfThere('#historyTypeControl .history-type-btn[data-hist="' + p.h + '"]');
    }
  }catch(e){}
  finally{
    restoringPlace = false;
    lastPlaceKey = placeKey(sitePlace());
  }
}

// After each press or key, if the place changed, it goes into the history
function notePlace(){
  if(restoringPlace) return;
  let p; try{ p = sitePlace(); }catch(e){ return; }
  const key = placeKey(p);
  if(key === lastPlaceKey) return;
  if(lastPlaceKey === null){ history.replaceState({weirPlace: p}, ''); }
  else history.pushState({weirPlace: p}, '');
  lastPlaceKey = key;
}

function saveCustomerField(){
  saveCustomers();
  renderList();
}

// Renders one labelled row that turns into an editor when tapped
function profileRow(container, opts){
  const {label, value, placeholder, editor} = opts;
  const row = document.createElement('div');
  row.className = 'profile-meta-row' + (editor ? ' editable' : '');

  const labelEl = document.createElement('span');
  labelEl.className = 'profile-meta-label';
  labelEl.textContent = label;
  row.appendChild(labelEl);

  const valueEl = document.createElement('span');
  valueEl.className = 'profile-meta-value' + (value ? '' : ' placeholder');
  valueEl.textContent = value || placeholder || '—';
  // More than one line (a customer's emails): each on its own line
  if(value && String(value).indexOf('\n') !== -1) valueEl.style.whiteSpace = 'pre-line';
  row.appendChild(valueEl);

  if(editor){
    const open = ()=>{
      if(row.dataset.editing === 'true') return;
      // One row open at a time. Anything else open is saved and closed first
      // (its Done, or leaving its box, which saves), and this row opens with
      // the one click: saving redraws the profile, and the redrawn copy of
      // this row opens itself.
      const others = Array.from(document.querySelectorAll('#profileMeta .profile-meta-row[data-editing="true"]'))
        .filter(r => r !== row);
      if(others.length){
        profileRowWanted = label;
        others.forEach(r=>{
          const doneBtn = Array.from(r.querySelectorAll('button')).find(b => b.textContent.trim() === 'Done');
          if(doneBtn){ doneBtn.click(); return; }
          const box = r.querySelector('input, textarea, select');
          if(box && document.activeElement === box) box.blur();
        });
        if(!row.isConnected) return;          // redrawn: the new copy opens itself
        // Still open with nothing to save it by: redraw, which closes it
        if(document.querySelector('#profileMeta .profile-meta-row[data-editing="true"]')){
          const cust = customers.find(x => x.id === editingId);
          if(cust){ viewCustomerInPlace(cust); return; }
        }
      }
      // The press has done its job: without clearing it, closing this row
      // rebuilt the profile and the rebuilt row opened itself straight away,
      // so Done needed pressing twice
      if(profileRowWanted === label) profileRowWanted = null;
      row.dataset.editing = 'true';
      row.classList.remove('editable');
      valueEl.style.display = 'none';
      const done = ()=>{
        row.dataset.editing = 'false';
        if(profileRowWanted === label) profileRowWanted = null;
        const cust = customers.find(x => x.id === editingId);
        if(cust) viewCustomerInPlace(cust);
      };
      editor(row, done);
    };
    // Noted before the open row saves and the profile is rebuilt
    const want = ()=>{ if(row.dataset.editing !== 'true'){ profileRowWanted = label; profileRowWantedAt = Date.now(); } };
    row.addEventListener('mousedown', want);
    row.addEventListener('touchstart', want, {passive: true});
    row.addEventListener('click', open);
  }
  container.appendChild(row);

  // The row that was pressed a moment ago, now rebuilt: open it. Only straight
  // after the press — a press that never opened its row (pressed, then Back)
  // used to open it by itself on the next profile (Oct 2)
  if(editor && profileRowWanted === label && Date.now() - profileRowWantedAt > 1500) profileRowWanted = null;
  if(editor && profileRowWanted === label){
    profileRowWanted = null;
    setTimeout(()=>{ try{ row.click(); }catch(e){} }, 0);
  }
  return row;
}

function inlineText(cust, field, type){
  return (row, done)=>{
    const input = document.createElement('input');
    input.className = 'profile-inline-input';
    if(type) input.type = type;
    input.value = cust[field] || '';
    row.appendChild(input);
    input.focus();
    input.select();
    const commit = ()=>{
      cust[field] = input.value.trim();
      saveCustomerField();
      done();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e)=>{
      if(e.key === 'Enter'){ e.preventDefault(); input.blur(); }
      if(e.key === 'Escape'){ input.value = cust[field] || ''; input.blur(); }
    });
  };
}

// The Email row opened: a box per email, + Add email until there are three
// (the limit isn't shown), a bin beside each added one, and Done
function inlineEmails(cust){
  return (row, done)=>{
    const wrap = document.createElement('div');
    wrap.style.marginTop = '4px';
    const list = document.createElement('div');
    wrap.appendChild(list);
    const start = [String(cust.email || '').trim()].concat(Array.isArray(cust.extraEmails) ? cust.extraEmails.map(e => String(e || '').trim()) : [])
      .filter((e, i) => i === 0 || e).slice(0, MAX_CUSTOMER_EMAILS);
    const boxes = [];
    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;gap:8px;margin-top:10px;';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-primary';
    save.style.cssText = 'width:auto;padding:6px 14px;font-size:12px;';
    save.textContent = 'Done';
    const add = document.createElement('button');
    add.type = 'button';
    add.className = 'btn btn-ghost';
    add.style.cssText = 'width:auto;padding:6px 14px;font-size:12px;';
    add.textContent = '+ Add email';
    btns.appendChild(save); btns.appendChild(add);
    wrap.appendChild(btns);

    const syncAdd = ()=>{ add.style.display = boxes.length >= MAX_CUSTOMER_EMAILS ? 'none' : ''; };
    function addBox(value, first){
      const line = document.createElement('div');
      line.style.cssText = 'display:flex;gap:8px;align-items:center;margin-bottom:8px;';
      const input = document.createElement('input');
      input.className = 'profile-inline-input';
      input.type = 'email';
      input.value = value || '';
      if(!first) input.placeholder = 'Another email';
      input.addEventListener('keydown', e=>{
        if(e.key === 'Enter'){ e.preventDefault(); commit(); }
        if(e.key === 'Escape'){ done(); }
      });
      line.appendChild(input);
      // The first is the main email: no bin
      if(!first){
        const bin = document.createElement('button');
        bin.type = 'button';
        bin.innerHTML = WEIR_BIN_SVG;
        bin.title = 'Remove this email';
        bin.setAttribute('aria-label', bin.title);
        bin.addEventListener('mousedown', e => e.preventDefault());
        bin.addEventListener('click', e=>{
          e.stopPropagation();
          const at = boxes.indexOf(input);
          if(at !== -1) boxes.splice(at, 1);
          line.remove();
          syncAdd();
        });
        line.appendChild(bin);
      }
      list.appendChild(line);
      boxes.push(input);
      syncAdd();
      return input;
    }
    function commit(){
      const vals = boxes.map(b => b.value.trim());
      cust.email = vals[0] || '';
      const more = vals.slice(1).filter(Boolean);
      if(more.length || Array.isArray(cust.extraEmails)) cust.extraEmails = more;
      saveCustomerField();
      done();
    }
    start.forEach((v, i) => addBox(v, i === 0));
    add.addEventListener('mousedown', e => e.preventDefault());
    add.addEventListener('click', e=>{ e.stopPropagation(); addBox('', false).focus(); });
    save.addEventListener('click', e=>{ e.stopPropagation(); commit(); });
    row.appendChild(wrap);
    boxes[0].focus();
    boxes[0].select();
  };
}

// Every body of water this customer has, for the sizes row
function bodiesForSizes(cust){
  const out = [];
  if(cust.hasPool !== false) out.push({key:'pool', label:'Pool'});
  if(cust.hasSpa) out.push({key:'spa', label:'Spa'});
  (cust.fountains || []).forEach(f=>{
    if(f && f.id) out.push({key: f.id, label: f.name || 'Extra'});
  });
  return out;
}

// Shown in American spelling (Nov 1); saved as before, so older entries still match
function sizeUnitWord(u){ return u === 'litres' ? 'liters' : u; }

function waterBodySize(cust, key){
  const all = cust.waterSizes || {};
  if(all[key]) return all[key];
  if(key === 'pool' && cust.poolGallons){
    return {amount: String(cust.poolGallons), unit: 'gallons'};
  }
  return null;
}

function inlineWaterBodySizes(cust){
  return (row, done)=>{
    const wrap = document.createElement('div');
    wrap.style.marginTop = '4px';

    const bodies = bodiesForSizes(cust);
    if(bodies.length === 0){
      const none = document.createElement('p');
      none.style.cssText = 'font-size:12.5px;color:var(--muted);margin:0;';
      none.textContent = 'No bodies of water on this customer yet.';
      wrap.appendChild(none);
    }

    const fields = [];
    bodies.forEach(b=>{
      const line = document.createElement('div');
      line.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:8px;';

      const label = document.createElement('span');
      label.style.cssText = 'flex:0 0 130px;font-size:13px;font-weight:600;'
        + 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
      label.textContent = b.label;
      line.appendChild(label);

      const existing = waterBodySize(cust, b.key) || {};

      const amount = document.createElement('input');
      amount.type = 'number';
      amount.step = 'any';
      amount.className = 'profile-inline-input';
      amount.placeholder = 'Volume';
      amount.value = existing.amount || '';
      amount.style.cssText = 'flex:1;min-width:0;';
      line.appendChild(amount);

      const unit = document.createElement('select');
      unit.className = 'profile-inline-input';
      unit.style.cssText = 'flex:0 0 auto;width:auto;font-size:13px;padding:6px 8px;';
      SIZE_UNITS.forEach(u=>{
        const o = document.createElement('option');
        o.value = u; o.textContent = sizeUnitWord(u);
        if((existing.unit || 'gallons') === u) o.selected = true;
        unit.appendChild(o);
      });
      line.appendChild(unit);

      fields.push({key: b.key, amount, unit});
      wrap.appendChild(line);
    });

    const hint = document.createElement('p');
    hint.style.cssText = 'font-size:11.5px;color:var(--muted);margin:2px 0 0;';
    hint.textContent = 'Leave a volume blank if you don\u2019t know it.';
    wrap.appendChild(hint);

    const btns = document.createElement('div');
    btns.style.cssText = 'margin-top:10px;';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-primary';
    save.style.cssText = 'width:auto;padding:6px 14px;font-size:12px;';
    save.textContent = 'Done';
    save.addEventListener('click', commit);
    btns.appendChild(save);
    wrap.appendChild(btns);

    function commit(){
      const sizes = {};
      fields.forEach(f=>{
        const v = padLeadingZero(f.amount.value).trim();
        if(v) sizes[f.key] = {amount: v, unit: f.unit.value};
      });
      cust.waterSizes = sizes;
      // The old single field is kept in step so nothing else breaks
      cust.poolGallons = sizes.pool ? sizes.pool.amount : '';
      saveCustomerField();
      done();
    }

    fields.forEach(f=>{
      f.amount.addEventListener('keydown', (e)=>{
        if(e.key === 'Enter'){ e.preventDefault(); commit(); }
        if(e.key === 'Escape'){ done(); }
      });
    });

    row.appendChild(wrap);
    if(fields.length) { fields[0].amount.focus(); fields[0].amount.select(); }
  };
}

function inlineNotifyContact(cust){
  return (row, done)=>{
    const wrap = document.createElement('div');
    wrap.style.marginTop = '4px';

    function box(field, ph){
      const input = document.createElement('input');
      input.className = 'profile-inline-input';
      input.placeholder = ph;
      input.value = cust[field] || '';
      return input;
    }

    const nameEl = box('notifyName', 'Name (e.g. property manager)');
    nameEl.style.marginBottom = '8px';
    wrap.appendChild(nameEl);

    const line = document.createElement('div');
    line.style.cssText = 'display:flex;gap:8px;';
    const phoneEl = box('notifyPhone', 'Phone');
    phoneEl.type = 'tel';
    phoneEl.style.flex = '1';
    // (623) 555-0142 as it's typed, like the customer's own phone
    phoneEl.value = formatPhoneNumber(phoneEl.value);
    attachPhoneFormatting(phoneEl);
    const emailEl = box('notifyEmail', 'Email');
    emailEl.type = 'email';
    emailEl.style.flex = '1';
    line.appendChild(phoneEl);
    line.appendChild(emailEl);
    wrap.appendChild(line);

    // How they are told. A text comes from the technician's own phone; an
    // email is sent by the office, so it arrives whether or not the phone has
    // signal a moment later.
    const howLine = document.createElement('div');
    howLine.style.cssText = 'display:flex;align-items:center;gap:14px;margin-top:10px;flex-wrap:wrap;';
    const howLabel = document.createElement('span');
    howLabel.style.cssText = 'font-size:12.5px;color:var(--muted);';
    howLabel.textContent = 'Tell them by';
    howLine.appendChild(howLabel);

    const howPick = document.createElement('select');
    howPick.style.cssText = 'width:auto;';
    [['', 'Whatever is on file'], ['text', 'Text message'], ['email', 'Email']].forEach(([v, shown])=>{
      const o = document.createElement('option');
      o.value = v;
      o.textContent = shown;
      howPick.appendChild(o);
    });
    howPick.value = cust.notifyBy || '';
    howLine.appendChild(howPick);

    // Automatic on my way message (moved here from Customer Customization):
    // a switch on the same line, and how many stops before once it's on
    const autoWrap = document.createElement('span');
    // Just after Tell them by, with a small gap (Oct 1; was at the far right)
    autoWrap.style.cssText = 'display:inline-flex;align-items:center;gap:8px;margin-left:22px;flex-wrap:wrap;';
    const autoLabel = document.createElement('span');
    autoLabel.style.cssText = 'font-size:12.5px;color:var(--muted);';
    autoLabel.textContent = 'Automatic on my way message';
    const autoSwitch = document.createElement('label');
    autoSwitch.className = 'toggle-switch';
    const autoBox = document.createElement('input');
    autoBox.type = 'checkbox';
    autoBox.checked = cust.autoNotify === true;
    const slider = document.createElement('span');
    slider.className = 'toggle-slider';
    autoSwitch.appendChild(autoBox);
    autoSwitch.appendChild(slider);
    const leadPick = document.createElement('select');
    leadPick.style.cssText = 'width:auto;';
    leadPick.title = 'How many stops before them?';
    [1, 2, 3, 4, 5].forEach(n=>{
      const o = document.createElement('option');
      o.value = String(n);
      o.textContent = n + (n === 1 ? ' stop before' : ' stops before');
      leadPick.appendChild(o);
    });
    leadPick.value = String(cust.autoNotifyLead || 2);
    const showLead = ()=>{ leadPick.style.display = autoBox.checked ? '' : 'none'; };
    autoBox.addEventListener('change', showLead);
    showLead();
    // The switch, the number of stops and Tell them by save as soon as they're
    // changed, so leaving without Done (or with Back) keeps them (Oct 2)
    const saveNow = ()=>{
      cust.notifyBy = howPick.value;
      cust.autoNotify = autoBox.checked;
      if(cust.autoNotify) cust.autoNotifyLead = parseInt(leadPick.value, 10) || 2;
      saveCustomerField();
    };
    autoBox.addEventListener('change', saveNow);
    leadPick.addEventListener('change', saveNow);
    howPick.addEventListener('change', saveNow);
    autoWrap.appendChild(autoLabel);
    autoWrap.appendChild(autoSwitch);
    autoWrap.appendChild(leadPick);
    howLine.appendChild(autoWrap);
    wrap.appendChild(howLine);

    const hint = document.createElement('p');
    hint.style.cssText = 'font-size:11.5px;color:var(--muted);margin:8px 0 0;';
    hint.textContent = 'Leave the name and contact blank to use the customer\u2019s own details. '
      + 'A text opens on the technician\u2019s phone for them to send; an email goes from the office.';
    wrap.appendChild(hint);

    const btns = document.createElement('div');
    btns.style.cssText = 'margin-top:10px;';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-primary';
    save.style.cssText = 'width:auto;padding:6px 14px;font-size:12px;';
    save.textContent = 'Done';
    save.addEventListener('click', commit);
    btns.appendChild(save);
    wrap.appendChild(btns);

    function commit(){
      cust.notifyName = nameEl.value.trim();
      cust.notifyPhone = formatPhoneNumber(phoneEl.value.trim());
      cust.notifyEmail = emailEl.value.trim();
      cust.notifyBy = howPick.value;
      cust.autoNotify = autoBox.checked;
      if(cust.autoNotify) cust.autoNotifyLead = parseInt(leadPick.value, 10) || 2;
      saveCustomerField();
      done();
    }

    [nameEl, phoneEl, emailEl].forEach(inp=>{
      inp.addEventListener('keydown', (e)=>{
        if(e.key === 'Enter'){ e.preventDefault(); commit(); }
        if(e.key === 'Escape'){ done(); }
      });
    });

    row.appendChild(wrap);
    nameEl.focus();
    nameEl.select();
  };
}

function inlineAddress(cust){
  return (row, done)=>{
    const wrap = document.createElement('div');
    wrap.style.marginTop = '4px';

    function box(field, ph, styleExtra){
      const input = document.createElement('input');
      input.className = 'profile-inline-input';
      input.placeholder = ph;
      // The browser's own address suggestions can't tell these boxes apart and
      // filled nothing; Weir's list below fills all four
      input.autocomplete = 'off';
      input.value = cust[field] || '';
      if(styleExtra) input.style.cssText += styleExtra;
      return input;
    }

    const street = box('address', 'Street address');
    street.style.marginBottom = '8px';
    // The same suggestions as the Add customer form, in the same list style
    const streetWrap = document.createElement('div');
    streetWrap.style.position = 'relative';
    streetWrap.appendChild(street);
    const suggest = document.createElement('div');
    suggest.style.cssText = 'display:none;position:absolute;top:100%;left:0;right:0;z-index:20;'
      + 'background:var(--card);border:1px solid var(--line);border-radius:9px;margin-top:-4px;'
      + 'box-shadow:0 4px 14px rgba(11,36,34,0.12);max-height:220px;overflow-y:auto;';
    streetWrap.appendChild(suggest);
    wrap.appendChild(streetWrap);

    const line = document.createElement('div');
    line.style.cssText = 'display:flex;gap:8px;';
    const city = box('city', 'City');
    city.style.flex = '2';
    const state = box('state', 'State');
    state.style.flex = '1';
    const zip = box('zip', 'ZIP');
    zip.style.flex = '1';
    line.appendChild(city);
    line.appendChild(state);
    line.appendChild(zip);
    wrap.appendChild(line);

    const btns = document.createElement('div');
    btns.style.cssText = 'margin-top:10px;';
    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-primary';
    save.style.cssText = 'width:auto;padding:6px 14px;font-size:12px;';
    save.textContent = 'Done';
    save.addEventListener('click', commit);
    btns.appendChild(save);
    wrap.appendChild(btns);

    function commit(){
      cust.address = street.value.trim();
      cust.city = city.value.trim();
      cust.state = state.value.trim();
      cust.zip = zip.value.trim();
      saveCustomerField();
      done();
    }

    [street, city, state, zip].forEach(inp=>{
      inp.addEventListener('keydown', (e)=>{
        if(e.key === 'Enter'){ e.preventDefault(); commit(); }
        if(e.key === 'Escape'){ done(); }
      });
    });

    // Typing in the street looks addresses up; choosing one fills all four
    // boxes. Chosen on the press itself, before the street box loses focus.
    let lookup = null;
    const hideSuggest = ()=>{ suggest.style.display = 'none'; suggest.innerHTML = ''; };
    street.addEventListener('input', ()=>{
      const query = street.value.trim();
      clearTimeout(lookup);
      if(query.length < 4){ hideSuggest(); return; }
      lookup = setTimeout(async ()=>{
        const results = await searchAddressSuggestions(query);
        if(street.value.trim() !== query) return;      // typed on since
        suggest.innerHTML = '';
        if(!results || !results.length){ hideSuggest(); return; }
        results.forEach(r=>{
          const item = document.createElement('div');
          item.className = 'press-row';
          item.textContent = r.display_name;
          item.style.cssText = 'padding:10px 12px;font-size:13px;cursor:pointer;border-bottom:1px solid var(--line);';
          const choose = (e)=>{
            e.preventDefault();
            e.stopPropagation();
            const addr = r.address || {};
            street.value = streetFromResult(r);
            city.value = addr.city || addr.town || addr.village || addr.hamlet || addr.suburb || '';
            state.value = addr.state || '';
            zip.value = addr.postcode || '';
            hideSuggest();
            street.focus();
          };
          item.addEventListener('mousedown', choose);
          item.addEventListener('touchstart', choose, {passive: false});
          suggest.appendChild(item);
        });
        suggest.style.display = 'block';
      }, 550);
    });
    street.addEventListener('blur', ()=> setTimeout(hideSuggest, 150));

    row.appendChild(wrap);
    street.focus();
    street.select();
  };
}

function inlineTextarea(cust, field){
  return (row, done)=>{
    const ta = document.createElement('textarea');
    ta.className = 'profile-inline-input';
    ta.rows = 3;
    ta.style.resize = 'vertical';
    ta.value = cust[field] || '';
    row.appendChild(ta);
    ta.focus();
    const commit = ()=>{
      cust[field] = ta.value.trim();
      saveCustomerField();
      done();
    };
    ta.addEventListener('blur', commit);
    ta.addEventListener('keydown', (e)=>{
      if(e.key === 'Escape'){ ta.value = cust[field] || ''; ta.blur(); }
    });
  };
}

// Opens a dropdown's list immediately. Focusing alone leaves it shut, so
// changing anything took two taps: one to reveal the dropdown, one to open it.
function openSelectNow(sel){
  if(!sel) return;
  try{
    if(typeof sel.showPicker === 'function'){
      sel.showPicker();
      return;
    }
  }catch(e){
    // Refused in this context — it is still focused and tappable
    return;
  }
  // Older browsers honour a synthesised press while the element has focus
  try{ sel.dispatchEvent(new MouseEvent('mousedown', {bubbles: true})); }catch(e){}
}

function inlineSelect(cust, field, options){
  return (row, done)=>{
    const sel = document.createElement('select');
    sel.className = 'profile-inline-input';
    options.forEach(o=>{
      const opt = document.createElement('option');
      opt.value = o.value;
      opt.textContent = o.label;
      if((cust[field] || '') === o.value) opt.selected = true;
      sel.appendChild(opt);
    });
    row.appendChild(sel);
    sel.focus();
    openSelectNow(sel);
    const commit = ()=>{
      cust[field] = sel.value;
      saveCustomerField();
      done();
    };
    sel.addEventListener('change', commit);
    sel.addEventListener('blur', commit);
  };
}

// Editor for the simple name-list fields (dogs, extra bodies of water)
function inlineNameList(cust, field, prefix, placeholder){
  return (row, done)=>{
    if(!Array.isArray(cust[field])) cust[field] = [];
    const wrap = document.createElement('div');
    wrap.style.marginTop = '4px';

    function draw(){
      wrap.innerHTML = '';
      cust[field].forEach((entry, i)=>{
        const line = document.createElement('div');
        line.style.cssText = 'display:flex;gap:8px;margin-bottom:6px;';
        const input = document.createElement('input');
        input.className = 'profile-inline-input';
        input.value = entry.name || '';
        input.placeholder = placeholder;
        input.addEventListener('input', ()=>{ cust[field][i].name = input.value; });
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = '×';
        rm.style.cssText = 'flex:0 0 34px;border:1px solid #EFC9BC;background:none;color:var(--rust);border-radius:8px;cursor:pointer;font-size:15px;';
        rm.addEventListener('click', ()=>{ cust[field].splice(i,1); draw(); });
        line.appendChild(input);
        line.appendChild(rm);
        wrap.appendChild(line);
      });

      const btns = document.createElement('div');
      btns.style.cssText = 'display:flex;gap:8px;margin-top:2px;';
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'btn btn-ghost';
      add.style.cssText = 'width:auto;padding:6px 10px;font-size:12px;';
      add.textContent = '+ Add';
      add.addEventListener('click', ()=>{
        cust[field].push({id: prefix + '_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), name:''});
        draw();
      });
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn btn-primary';
      save.style.cssText = 'width:auto;padding:6px 12px;font-size:12px;';
      save.textContent = 'Done';
      save.addEventListener('click', ()=>{
        cust[field] = cust[field]
          .map((e,i)=> ({id:e.id, name:(e.name||'').trim() || (prefix === 'dog' ? 'Dog ' + (i+1) : 'Water ' + (i+1))}))
          .filter(e => e.name);
        saveCustomerField();
        done();
      });
      btns.appendChild(add);
      btns.appendChild(save);
      wrap.appendChild(btns);
    }
    draw();
    row.appendChild(wrap);
  };
}

// Pool / Spa toggles
function inlineServices(cust){
  return (row, done)=>{
    if(!Array.isArray(cust.fountains)) cust.fountains = [];

    const wrap = document.createElement('div');
    wrap.style.marginTop = '6px';

    // Pool / Spa checkboxes
    const checks = document.createElement('div');
    checks.style.cssText = 'display:flex;gap:18px;align-items:center;flex-wrap:wrap;margin-bottom:12px;';
    [['hasPool','Pool'],['hasSpa','Spa']].forEach(([field, lbl])=>{
      const l = document.createElement('label');
      l.style.cssText = 'display:flex;align-items:center;gap:7px;font-size:14px;cursor:pointer;';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.style.width = 'auto';
      cb.checked = field === 'hasPool' ? cust.hasPool !== false : !!cust.hasSpa;
      cb.addEventListener('change', ()=>{ cust[field] = cb.checked; });
      l.appendChild(cb);
      l.appendChild(document.createTextNode(lbl));
      checks.appendChild(l);
    });
    wrap.appendChild(checks);

    // Extra bodies of water, added by name
    const waterLabel = document.createElement('div');
    waterLabel.style.cssText = "display:table;font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:600;color:var(--ink);background:var(--teal-pale);text-transform:uppercase;letter-spacing:0.06em;padding:3px 8px;border-radius:6px;margin-bottom:6px;";
    waterLabel.textContent = 'Extra bodies of water';
    wrap.appendChild(waterLabel);

    const waterList = document.createElement('div');
    wrap.appendChild(waterList);

    function drawWater(){
      waterList.innerHTML = '';
      cust.fountains.forEach((f, i)=>{
        const line = document.createElement('div');
        line.style.cssText = 'display:flex;gap:8px;margin-bottom:6px;';
        const input = document.createElement('input');
        input.className = 'profile-inline-input';
        input.value = f.name || '';
        input.placeholder = 'e.g. Front fountain';
        input.addEventListener('input', ()=>{ cust.fountains[i].name = input.value; });
        const rm = document.createElement('button');
        rm.type = 'button';
        rm.textContent = '×';
        rm.style.cssText = 'flex:0 0 34px;border:1px solid #EFC9BC;background:none;color:var(--rust);border-radius:8px;cursor:pointer;font-size:15px;';
        rm.addEventListener('click', ()=>{ cust.fountains.splice(i,1); drawWater(); });
        line.appendChild(input);
        line.appendChild(rm);
        waterList.appendChild(line);
      });

      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'btn btn-ghost';
      add.style.cssText = 'width:auto;padding:6px 10px;font-size:12px;margin-top:2px;';
      add.textContent = '+ Add body of water';
      add.addEventListener('click', ()=>{
        cust.fountains.push({id:'fountain_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), name:''});
        drawWater();
      });
      waterList.appendChild(add);
    }
    drawWater();

    const save = document.createElement('button');
    save.type = 'button';
    save.className = 'btn btn-primary';
    save.style.cssText = 'width:auto;padding:6px 14px;font-size:12px;margin-top:12px;';
    save.textContent = 'Done';
    save.addEventListener('click', ()=>{
      cust.fountains = cust.fountains
        .map((f,i)=> ({id:f.id, name:(f.name||'').trim() || ('Fountain ' + (i+1))}))
        .filter(f => f.name);
      saveCustomerField();
      done();
    });
    wrap.appendChild(save);

    row.appendChild(wrap);
  };
}

function customerListInOrder(){
  // The customer filter (Dec 26) holds while stepping through Profile, Equipment,
  // Service Reports and Jobs. The one on screen always stays in the line, so
  // stepping still works from a customer the filter leaves out.
  return customers
    .filter(x => x.active !== false && (customerMatchesFilter(x) || x.id === profileCustomerId))
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)));
}

// ---------- Customer filter (Dec 26) ----------
// Choices inside one heading are "any of"; the headings together are "all of".

function customerFilterSections(){
  const techs = technicians.filter(t => t && t.id && t.name).slice()
    .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, {sensitivity: 'base'}));
  const groups = customerGroups.filter(g => g && g.id && g.name);
  const freq = Object.keys(FREQ_LABELS).map(k => [k === '' ? 'weekly' : k, FREQ_LABELS[k]]);
  return [
    {key: 'filter', title: 'Filter type', options: [['Sand', 'Sand'], ['Cartridge', 'Cartridge'], ['DE', 'DE'], ['Other', 'Other'], ['none', 'No filter listed']]},
    {key: 'chlor', title: 'Chlorination', options: [['Salt Cell', 'Salt pool'], ['Tabs', 'Tabs'], ['Liquid', 'Liquid'], ['Other', 'Other'], ['none', 'None listed']]},
    {key: 'day', title: 'Service day', options: CUST_FILTER_WEEK.map(d => [d, d]).concat([['none', 'No day']])},
    {key: 'tech', title: 'Technician', options: techs.map(t => [t.id, t.name]).concat([['none', 'No technician']])},
    {key: 'property', title: 'Property', options: CUST_FILTER_PROPERTY},
    {key: 'freq', title: 'How often', options: freq},
    {key: 'group', title: 'Group', options: groups.map(g => [g.id, g.name]).concat([['none', 'Not in a group']])}
  ].filter(s => s.options.length > 1 || s.key !== 'group' && s.key !== 'tech');
}

// The one value (or several, for days) a customer has under a heading
function customerFilterValues(c, key){
  const eq = Array.isArray(c.equipment) ? c.equipment : [];
  if(key === 'filter'){
    const it = eq.find(i => baseEquipmentType(i.type) === 'Filter');
    return [it ? (['Cartridge', 'Sand', 'DE'].indexOf(it.filterTypeChoice) !== -1 ? it.filterTypeChoice : 'Other') : 'none'];
  }
  if(key === 'chlor'){
    const it = eq.find(i => baseEquipmentType(i.type) === 'Chlorination');
    return [it ? (['Tabs', 'Salt Cell', 'Liquid'].indexOf(it.chlorinationChoice) !== -1 ? it.chlorinationChoice : 'Other') : 'none'];
  }
  if(key === 'day'){
    const days = [c.day].concat(Array.isArray(c.extraDays) ? c.extraDays : []).filter(Boolean);
    return days.length ? days : ['none'];
  }
  if(key === 'tech') return [c.technicianId || 'none'];
  if(key === 'property') return [c.propertyType || 'none'];
  if(key === 'freq') return [c.frequency || 'weekly'];
  if(key === 'group'){ const g = groupFor(c.id); return [g ? g.id : 'none']; }
  return [];
}

function customerMatchesFilter(c){
  return Object.keys(customerFilter).every(key=>{
    const chosen = customerFilter[key];
    if(!chosen || !chosen.length) return true;
    return customerFilterValues(c, key).some(v => chosen.indexOf(v) !== -1);
  });
}

function customerFilterCount(){
  return Object.keys(customerFilter).filter(k => customerFilter[k] && customerFilter[k].length).length;
}

function customerFilterDrawButtons(){
  const n = customerFilterCount();
  document.querySelectorAll('.cust-filter-btn').forEach(b=>{
    b.textContent = n ? 'Filter (' + n + ')' : 'Filter';
    b.style.background = n ? '#1F5F4F' : '';
    b.style.color = n ? '#fff' : '';
    b.style.borderColor = n ? '#1F5F4F' : '';
  });
}

// Something about the filter changed: redraw whatever shows customers
function customerFilterChanged(){
  customerPage = 1;
  customerFilterDrawButtons();
  renderList();
  try{ refreshCustomerStepButtons(); }catch(e){ weirProblem('customerFilterChanged', e); }
}

function openCustomerFilterWindow(){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:560px;width:100%;max-height:86vh;display:flex;flex-direction:column;overflow:hidden;">'
    + '<div style="display:flex;align-items:baseline;justify-content:space-between;gap:12px;margin:0 0 4px;"><h3 style="font-size:15px;margin:0;">Filter customers</h3>'
    + '<span id="cfMatch" style="font-size:12.5px;color:var(--muted);"></span></div>'
    + '<p style="font-size:11.5px;color:var(--muted);margin:0 0 10px;">Pick any of the choices under a heading, and across headings a customer has to fit all of them. It stays on while you move between customers and tabs.</p>'
    + '<div id="cfBody" style="flex:1;overflow-y:auto;min-height:0;"></div>'
    + '<div class="btn-row" style="margin-top:12px;padding-top:12px;border-top:1px solid var(--line);">'
    + '<button type="button" class="btn btn-ghost" id="cfClear">Clear all</button>'
    + '<button type="button" class="btn btn-primary" id="cfDone">Done</button></div></div>';
  document.body.appendChild(overlay);
  const body = overlay.querySelector('#cfBody'), match = overlay.querySelector('#cfMatch');
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.addEventListener('click', e=>{ if(e.target === overlay) shut(); });
  overlay.querySelector('#cfDone').addEventListener('click', shut);
  overlay.querySelector('#cfClear').addEventListener('click', ()=>{
    Object.keys(customerFilter).forEach(k => { customerFilter[k] = []; });
    draw(); customerFilterChanged();
  });
  const draw = ()=>{
    const total = customers.filter(c => !c.oneTime).length;
    const shown = customers.filter(c => !c.oneTime && customerMatchesFilter(c)).length;
    match.textContent = shown + ' of ' + total + (total === 1 ? ' customer' : ' customers');
    body.innerHTML = '';
    customerFilterSections().forEach(sec=>{
      const head = document.createElement('div');
      head.textContent = sec.title;
      head.style.cssText = 'font-size:12px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:0.06em;margin:12px 0 6px;';
      body.appendChild(head);
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;';
      sec.options.forEach(([val, label])=>{
        const on = (customerFilter[sec.key] || []).indexOf(val) !== -1;
        const b = document.createElement('button');
        b.type = 'button'; b.textContent = label;
        b.dataset.key = sec.key; b.dataset.val = val;
        b.setAttribute('aria-pressed', on ? 'true' : 'false');
        b.style.cssText = 'font:inherit;font-size:13px;border-radius:999px;padding:6px 13px;cursor:pointer;border:1px solid ' + (on ? '#1F5F4F' : 'var(--line)') + ';background:' + (on ? '#1F5F4F' : 'var(--card)') + ';color:' + (on ? '#fff' : 'var(--ink)') + ';';
        b.addEventListener('click', ()=>{
          const cur = customerFilter[sec.key] || (customerFilter[sec.key] = []);
          const at = cur.indexOf(val);
          if(at === -1) cur.push(val); else cur.splice(at, 1);
          draw(); customerFilterChanged();
        });
        row.appendChild(b);
      });
      body.appendChild(row);
    });
  };
  draw();
}

function stepToCustomer(delta){
  const list = customerListInOrder();
  const i = list.findIndex(x => x.id === profileCustomerId);
  if(i === -1 || list.length < 2) return;
  // A loop (Oct 3): before the first is the last, after the last is the first
  const target = list[(i + delta + list.length) % list.length];
  if(!target) return;

  // Stay on whichever tab is open — stepping through Equipment should keep
  // showing Equipment rather than dropping back to Profile each time
  keepProfileTab = true;
  try{ viewCustomer(target); }
  finally{ keepProfileTab = false; }
  // The page stays where it was scrolled to, rather than going back to the top
}

function refreshCustomerStepButtons(){
  const prev = document.getElementById('btnPrevCustomer');
  const next = document.getElementById('btnNextCustomer');
  if(!prev || !next) return;
  const list = customerListInOrder();
  const i = list.findIndex(x => x.id === profileCustomerId);

  // A loop (Oct 3): never stuck at either end; only greyed with one customer
  const alone = i === -1 || list.length < 2;
  const before = alone ? null : list[(i - 1 + list.length) % list.length];
  const after = alone ? null : list[(i + 1) % list.length];
  [[prev, before], [next, after]].forEach(([btn, to])=>{
    btn.disabled = alone;
    btn.style.opacity = alone ? '0.35' : '';
    btn.style.cursor = alone ? 'not-allowed' : '';
    btn.title = alone ? 'Only customer' : 'Go to ' + displayName(to.name);
  });
}

// Extra service days, beside the main day in the profile, each with an × to
// take it off, then "+ Add a day"
function renderProfileExtraDays(c){
  const box = document.getElementById('profileExtraDays');
  if(!box) return;
  box.innerHTML = '';
  const order = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const extras = (Array.isArray(c.extraDays) ? c.extraDays : []).filter(d => d && d !== c.day)
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));
  // Each added day in the same style as the service day; pressing one opens
  // the days window, where it can be unticked (Oct 2)
  extras.forEach((d, i)=>{
    const pill = document.createElement('span');
    pill.className = 'profile-field-col';
    pill.title = 'Tap to change the service days';
    pill.innerHTML = '<span class="pf-label"></span><span class="pf-value"></span>';
    pill.children[0].textContent = 'Day ' + (i + 2);
    pill.children[1].textContent = d;
    pill.addEventListener('click', ()=> openServiceDaysWindow(c));
    box.appendChild(pill);
  });
}

// The service days, ticked in one window: any number, at least one. The day it
// already had stays the main one while it's still ticked; otherwise the first
// ticked in the week is. The rest are its added days. (Oct 2)
function openServiceDaysWindow(c){
  const order = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const had = new Set([c.day].concat(Array.isArray(c.extraDays) ? c.extraDays : []).filter(Boolean));
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:340px;width:100%;">'
    + '<h3 style="font-size:16px;margin:0 0 4px;">Service days</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">Tick every day ' + escapeSyncText(displayName(c.name)) + ' is serviced.</p>'
    + '<div data-days style="border:1px solid var(--line);border-radius:10px;padding:0 10px;"></div>'
    + '<div class="btn-row" style="margin-top:14px;"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button>'
    + '<button type="button" class="btn btn-primary" data-save>Save</button></div></div>';
  const list = overlay.querySelector('[data-days]');
  // Unassigned first: no service day (Oct 2). It and the days rule each other out.
  const unRow = document.createElement('label');
  unRow.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 2px;font-size:14px;cursor:pointer;border-bottom:1px solid var(--line);';
  const unBox = document.createElement('input');
  unBox.type = 'checkbox';
  unBox.checked = had.size === 0;
  unBox.style.cssText = 'margin:0;width:18px;height:18px;cursor:pointer;';
  unBox.addEventListener('change', ()=>{
    if(unBox.checked) list.querySelectorAll('input[data-day]').forEach(b => { b.checked = false; });
    else if(!list.querySelector('input[data-day]:checked')) unBox.checked = true;
  });
  unRow.appendChild(unBox);
  unRow.appendChild(document.createTextNode('Unassigned'));
  list.appendChild(unRow);
  order.forEach((d, i)=>{
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 2px;font-size:14px;cursor:pointer;'
      + (i === order.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.value = d;
    box.dataset.day = '1';
    box.checked = had.has(d);
    box.style.cssText = 'margin:0;width:18px;height:18px;cursor:pointer;';
    box.addEventListener('change', ()=>{
      unBox.checked = !list.querySelector('input[data-day]:checked');
    });
    row.appendChild(box);
    row.appendChild(document.createTextNode(d));
    list.appendChild(row);
  });
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.querySelector('[data-save]').addEventListener('click', ()=>{
    const ticked = Array.from(list.querySelectorAll('input[data-day]:checked')).map(b => b.value);
    // Nothing ticked is Unassigned: no service day
    const main = !ticked.length ? '' : (ticked.indexOf(c.day) !== -1 ? c.day : ticked[0]);
    const extras = ticked.filter(d => d !== main);
    const changed = main !== c.day || JSON.stringify(extras) !== JSON.stringify((c.extraDays || []).filter(d => d !== c.day).slice().sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    close();
    if(!changed) return;
    c.day = main;
    c.extraDays = extras;
    saveCustomerField();
    viewCustomerInPlace(c);
    showToast(displayName(c.name) + ' \u2014 ' + (ticked.length ? ticked.join(', ') : 'no service day'));
  });
  document.body.appendChild(overlay);
}

// Redrawing the open profile after a field is saved or another one opened:
// the page stays exactly where it's scrolled to and on the same tab. Opening a
// customer from the list still brings their profile into view.
// "Every other week", "2nd Tuesday of the month"
function frequencyText(c){
  const f = (c && c.frequency) || '';
  if(f === 'monthly'){
    const w = c.freqMonthWeek || 1;
    const nth = w === 'last' ? 'Last' : ({1: '1st', 2: '2nd', 3: '3rd', 4: '4th'})[w] || '1st';
    return nth + ' ' + (c.day ? c.day.slice(0, 3) : 'week') + ' of the month';
  }
  return FREQ_LABELS[f] || FREQ_LABELS[''];
}

// Every 2, 3 or 4 weeks: which week they're serviced. Once a month: which
// week of the month. Resolves with the fields to set, or null if cancelled.
function askFrequencyDetail(c, f){
  return new Promise(resolve=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    const day = c.day || 'Monday';
    let field = '';
    if(f === 'monthly'){
      const cur = c.frequency === 'monthly' ? String(c.freqMonthWeek || 1) : '1';
      field = '<select data-fq>' + [['1', '1st'], ['2', '2nd'], ['3', '3rd'], ['4', '4th'], ['last', 'Last']]
        .map(([v, t]) => '<option value="' + v + '"' + (v === cur ? ' selected' : '') + '>' + t + ' ' + day + ' of the month</option>').join('') + '</select>';
    } else {
      const n = {every2: 2, every3: 3, every4: 4}[f];
      // Their next service day in each of those weeks, starting from the next
      // one still to come
      const offset = (['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].indexOf(day) + 7) % 7;
      const today = owLocalISO(new Date());
      let mon0 = owMonday(today);
      if(owLocalISO(new Date(new Date(mon0 + 'T12:00:00').getTime() + offset * 86400000)) < today)
        mon0 = owLocalISO(new Date(new Date(mon0 + 'T12:00:00').getTime() + 7 * 86400000));
      const opts = Array.from({length: n}, (_, i) => owLocalISO(new Date(new Date(mon0 + 'T12:00:00').getTime() + i * 7 * 86400000)));
      const cur = c.frequency === f && c.freqStart ? owMonday(c.freqStart) : '';
      field = '<select data-fq>' + opts.map(m=>{
        const d = owLocalISO(new Date(new Date(m + 'T12:00:00').getTime() + offset * 86400000));
        // Weeks of the same cycle as the one saved count as that one
        const same = cur && Math.round((new Date(m + 'T12:00:00') - new Date(cur + 'T12:00:00')) / (7 * 86400000)) % n === 0;
        return '<option value="' + m + '"' + (same ? ' selected' : '') + '>' + new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}) + '</option>';
      }).join('') + '</select>';
    }
    overlay.innerHTML = '<div class="confirm-box" style="max-width:360px;">'
      + '<h3 style="font-size:15px;margin:0 0 4px;">' + FREQ_LABELS[f] + '</h3>'
      + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">' + (f === 'monthly'
          ? 'Which ' + esc(day) + ' of the month is ' + esc(displayName(c.name)) + ' serviced?'
          : 'When is ' + esc(displayName(c.name)) + '\u2019s next service? It repeats from there.') + '</p>'
      + field
      + '<div class="btn-row" style="margin-top:14px;"><button class="btn btn-ghost" data-cancel>Cancel</button><button class="btn btn-primary" data-ok>Save</button></div></div>';
    document.body.appendChild(overlay);
    const done = v => { overlay.remove(); resolve(v); };
    overlay.querySelector('[data-cancel]').addEventListener('click', ()=> done(null));
    overlay.querySelector('[data-ok]').addEventListener('click', ()=>{
      const v = overlay.querySelector("[data-fq]").value;
      done(f === 'monthly' ? {freqMonthWeek: v === 'last' ? 'last' : Number(v)} : {freqStart: v});
    });
  });
}

function viewCustomerInPlace(c){
  const y = window.scrollY;
  const keep = keepProfileTab;
  keepProfileTab = true;
  try{ viewCustomer(c); }
  finally{ keepProfileTab = keep; }
  if(window.scrollY !== y) window.scrollTo(0, y);
}

// Every field on a customer's or technician's profile keeps what was typed
// when it's left any way at all: a click elsewhere, Back, another tab,
// another customer or technician, or the browser put away. Fields that
// waited for Done get their Done pressed; a box being typed in is let go of
// first so its own save runs. Escape still cancels.
function saveOpenProfileEdits(keepRow){
  try{
    const active = document.activeElement;
    if(active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)
       && active.closest('#view-customers, #view-tech-detail, #view-technicians')
       && !(keepRow && keepRow.contains(active))
       && !active.closest('.confirm-overlay')){
      active.blur();
    }
    document.querySelectorAll('.profile-meta-row[data-editing="true"]').forEach(row=>{
      if(keepRow && (row === keepRow || row.contains(keepRow))) return;
      const done = Array.from(row.querySelectorAll('button'))
        .find(b => (b.textContent || '').trim() === 'Done');
      if(done) done.click();
    });
  }catch(e){ weirProblem('saveOpenProfileEdits', e); }
}

// Under the name line (Oct 19), as under Edit customer in the app: the last
// drain of each body of water they have, extra bodies by their own names, then
// the last filter clean done on a route
function renderProfileLastDone(c){
  const box = document.getElementById('profileLastDone');
  if(!box) return;
  box.innerHTML = '';
  const nice = iso => new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric', year: 'numeric'});
  // Drains finished on the routes count straight away (Oct 19), as well as
  // those already logged on the customer
  const first = pdFirstBody(c);
  const doneDrains = (lsGet('scheduledPoolDrains') || []).filter(r => r && String(r.customerId) === String(c.id) && r.status === 'done')
    .map(r => { const t = r.doneAt ? new Date(r.doneAt) : null; return {body: (r.bodyKey && pdBodies(c).some(b => b.key === r.bodyKey)) ? r.bodyKey : (r.bodyKind === 'spa' ? 'spa' : first), date: t && !isNaN(t) ? owLocalISO(t) : (r.date || '')}; })
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d.date));
  const items = pdBodies(c).map(b => ['Last ' + (b.key === 'pool' ? 'pool' : b.key === 'spa' ? 'spa' : b.label) + ' drain',
    [pdLast(c, b.key)].concat(doneDrains.filter(d => d.body === b.key).map(d => d.date)).filter(Boolean).sort().pop() || '']);
  const cleans = (lsGet('scheduledFilterCleans') || []).filter(r => r && String(r.customerId) === String(c.id) && r.status === 'done')
    .map(r => { const t = r.doneAt ? new Date(r.doneAt) : null; return t && !isNaN(t) ? owLocalISO(t) : (r.date || ''); })
    .filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  items.push(['Last filter clean', cleans.length ? cleans[cleans.length - 1] : '']);
  items.forEach(([k, iso])=>{
    const tile = document.createElement('div');
    tile.style.cssText = 'flex:1 1 150px;min-width:150px;background:var(--surface-alt);border-radius:10px;padding:9px 12px;';
    const h = document.createElement('div');
    h.style.cssText = 'font-size:12.5px;font-weight:600;color:var(--ink);opacity:.72;';
    h.textContent = k;
    const v = document.createElement('div');
    v.style.cssText = 'font-size:15.5px;font-weight:700;margin-top:2px;color:' + (iso ? 'var(--ink)' : 'var(--muted)') + ';';
    v.textContent = iso ? nice(iso) : 'Not yet';
    tile.appendChild(h); tile.appendChild(v);
    box.appendChild(tile);
  });
  box.style.display = 'flex';
}

// A profile list whose picker couldn't open by itself: shown as it was
function pickAgain(sel, value){ try{ sel.value = value; }catch(e){} }

function viewCustomer(c){
  saveOpenProfileEdits();
  // A profile opened afresh (from the list, Previous / Next) never opens a
  // field by itself
  if(!keepProfileTab) profileRowWanted = null;
  profileCustomerId = c.id;
  editingId = c.id;

  // Opening a customer from the list starts on Profile. Stepping between
  // customers with Next/Previous keeps whichever tab is already open.
  if(!keepProfileTab){
    document.querySelectorAll('#profileTabControl .history-type-btn').forEach(b=>{
      b.classList.toggle('active', b.dataset.tab === 'profile');
    });
  }

  // Name — click to edit
  const nameEl = document.getElementById('profileName');
  nameEl.textContent = c.name;
  try{ renderProfileLastDone(c); }catch(e){}
  nameEl.className = 'editable-name';
  nameEl.title = 'Tap to rename';
  nameEl.onclick = ()=>{
    if(nameEl.dataset.editing === 'true') return;
    nameEl.dataset.editing = 'true';
    const input = document.createElement('input');
    input.className = 'profile-inline-input';
    input.style.fontSize = '24px';
    input.value = c.name || '';
    nameEl.style.display = 'none';
    nameEl.after(input);
    input.focus();
    input.select();
    let committed = false;
    const commit = ()=>{
      if(committed) return;
      committed = true;
      const v = input.value.trim();
      if(v){ c.name = v; saveCustomerField(); }
      input.remove();
      nameEl.style.display = '';
      nameEl.dataset.editing = 'false';
      viewCustomerInPlace(c);
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e)=>{ if(e.key === 'Enter'){ e.preventDefault(); input.blur(); } });
  };

  // Service day pill — press it to change. The pill always stays on show: an
  // unseen menu lies over it and opens at once, so choosing the day it already
  // says (or nothing) simply leaves the pill as it was, instead of leaving a
  // bare menu behind
  const dayPill = document.getElementById('profileDayPill');
  dayPill.innerHTML = '<span class="pf-label">Day</span><span class="pf-value"></span>';
  dayPill.querySelector('.pf-value').textContent = c.day || 'Unassigned';
  dayPill.title = 'Tap to choose the service days';
  dayPill.style.cursor = 'pointer';
  // Every day is chosen in one window, with ticks (Oct 2)
  dayPill.onclick = ()=> openServiceDaysWindow(c);
  renderProfileExtraDays(c);

  // Technician — sits on the name line, tap to reassign
  const techEl = document.getElementById('profileTechName');
  techEl.textContent = technicianNameById(c.technicianId) || 'Unassigned';
  // A marker on the line the letters stand on, for the bin to sit on
  const baseMark = document.createElement('span');
  baseMark.className = 'base-mark';
  baseMark.style.cssText = 'display:inline-block;width:0;height:0;';
  techEl.appendChild(baseMark);
  requestAnimationFrame(()=> requestAnimationFrame(placeProfileBin));
  const techWrap = document.getElementById('profileTechWrap');
  techWrap.title = 'Tap to change technician';
  techWrap.onclick = ()=>{
    if(techWrap.dataset.editing === 'true') return;
    techWrap.dataset.editing = 'true';
    const sel = document.createElement('select');
    sel.className = 'profile-inline-input';
    sel.style.cssText = 'width:auto;font-size:13px;padding:4px 8px;';
    [{value:'', label:'Unassigned'}].concat(technicians.map(t => ({value:t.id, label:t.name})))
      .forEach(o=>{
        const opt = document.createElement('option');
        opt.value = o.value; opt.textContent = o.label;
        if((c.technicianId || '') === o.value) opt.selected = true;
        sel.appendChild(opt);
      });
    techWrap.style.display = 'none';
    techWrap.after(sel);
    sel.focus();

    // Open the list straight away, so changing technician is one tap rather
    // than tapping the name and then the closed dropdown.
    if(typeof sel.showPicker === 'function'){
      // Nothing chosen while the list is open (Oct 19), so picking the one it
      // already is still counts as a choice and closes back to the name
      try{ sel.selectedIndex = -1; sel.showPicker(); }
      catch(e){ /* not allowed in this context — the select is still focused */ pickAgain(sel, c.technicianId || ''); }
    } else {
      // Older browsers: a synthesised mouse press opens the list
      try{
        sel.dispatchEvent(new MouseEvent('mousedown', {bubbles:true}));
      }catch(e){}
    }
    let committed = false;
    const commit = ()=>{
      if(committed) return;
      committed = true;
      if(sel.selectedIndex !== -1 && sel.value !== (c.technicianId || '')){ c.technicianId = sel.value; saveCustomerField(); }
      sel.remove();
      techWrap.style.display = 'inline-flex';
      techWrap.dataset.editing = 'false';
      viewCustomerInPlace(c);
    };
    sel.addEventListener('change', commit);
    sel.addEventListener('blur', commit);
    sel.addEventListener('cancel', commit);   // closed without a pick: back as it was (Oct 19)
    sel.addEventListener('keydown', e => { if(e.key === 'Escape') commit(); });
  };

  // Frequency (Oct 9): Every week to start. Tapped like Property; every 2, 3
  // or 4 weeks then asks which week they're serviced, once a month which week
  // of the month.
  const freqEl = document.getElementById('profileFrequencyName');
  const freqWrap = document.getElementById('profileFrequencyWrap');
  if(freqEl && freqWrap){
    freqEl.textContent = frequencyText(c);
    freqWrap.title = 'Tap to change how often they\u2019re serviced';
    freqWrap.dataset.editing = 'false';
    freqWrap.onclick = ()=>{
      if(freqWrap.dataset.editing === 'true') return;
      freqWrap.dataset.editing = 'true';
      const sel = document.createElement('select');
      sel.className = 'profile-inline-input';
      sel.style.cssText = 'width:auto;font-size:13px;padding:4px 8px;';
      Object.keys(FREQ_LABELS).forEach(k=>{
        const opt = document.createElement('option');
        opt.value = k; opt.textContent = FREQ_LABELS[k];
        if((c.frequency || '') === k) opt.selected = true;
        sel.appendChild(opt);
      });
      freqWrap.style.display = 'none';
      freqWrap.after(sel);
      sel.focus();
      // Nothing chosen while the list is open (Oct 19): the one it already is
      // still counts as a choice, and it closes back to how it looked
      if(typeof sel.showPicker === 'function'){ const was = sel.value; try{ sel.selectedIndex = -1; sel.showPicker(); }catch(e){ pickAgain(sel, was); } }
      else { try{ sel.dispatchEvent(new MouseEvent('mousedown', {bubbles:true})); }catch(e){} }
      let committed = false;
      const finish = ()=>{
        sel.remove();
        freqWrap.style.display = 'inline-flex';
        freqWrap.dataset.editing = 'false';
        viewCustomerInPlace(c);
      };
      const commit = async ()=>{
        if(committed) return;
        committed = true;
        if(sel.selectedIndex === -1){ finish(); return; }   // closed without a pick
        const f = sel.value;
        if(f === (c.frequency || '') && f !== 'monthly' && !/^every/.test(f)){ finish(); return; }
        if(/^every/.test(f) || f === 'monthly'){
          const more = await askFrequencyDetail(c, f);
          if(!more){ finish(); return; }          // changed their mind: as it was
          Object.assign(c, more);
        }
        if(f) c.frequency = f; else delete c.frequency;
        if(!/^every/.test(f)) delete c.freqStart;
        if(f !== 'monthly') delete c.freqMonthWeek;
        saveCustomerField();
        finish();
        showToast(displayName(c.name) + ': ' + frequencyText(c));
      };
      sel.addEventListener('change', commit);
      sel.addEventListener('blur', commit);
      sel.addEventListener('cancel', commit);   // closed without a pick: back as it was (Oct 19)
      sel.addEventListener('keydown', e => { if(e.key === 'Escape') commit(); });
    };
  }

  // Property: Unassigned to start, or Residential, Commercial, Rental (Oct 2).
  // The same tap-to-choose as Technician.
  const PROPERTY_TYPES = [{value:'', label:'Unassigned'}, {value:'residential', label:'Residential'},
    {value:'commercial', label:'Commercial'}, {value:'rental', label:'Rental'}];
  const propEl = document.getElementById('profilePropertyName');
  const propWrap = document.getElementById('profilePropertyWrap');
  if(propEl && propWrap){
    propEl.textContent = (PROPERTY_TYPES.find(o => o.value === (c.propertyType || '')) || PROPERTY_TYPES[0]).label;
    propWrap.title = 'Tap to change the kind of property';
    propWrap.dataset.editing = 'false';
    propWrap.onclick = ()=>{
      if(propWrap.dataset.editing === 'true') return;
      propWrap.dataset.editing = 'true';
      const sel = document.createElement('select');
      sel.className = 'profile-inline-input';
      sel.style.cssText = 'width:auto;font-size:13px;padding:4px 8px;';
      PROPERTY_TYPES.forEach(o=>{
        const opt = document.createElement('option');
        opt.value = o.value; opt.textContent = o.label;
        if((c.propertyType || '') === o.value) opt.selected = true;
        sel.appendChild(opt);
      });
      propWrap.style.display = 'none';
      propWrap.after(sel);
      sel.focus();
      // Nothing chosen while the list is open (Oct 19): the one it already is
      // still counts as a choice, and it closes back to how it looked
      if(typeof sel.showPicker === 'function'){ const was = sel.value; try{ sel.selectedIndex = -1; sel.showPicker(); }catch(e){ pickAgain(sel, was); } }
      else { try{ sel.dispatchEvent(new MouseEvent('mousedown', {bubbles:true})); }catch(e){} }
      let committed = false;
      const commit = ()=>{
        if(committed) return;
        committed = true;
        if(sel.selectedIndex !== -1 && sel.value !== (c.propertyType || '')){ c.propertyType = sel.value; saveCustomerField(); }
        sel.remove();
        propWrap.style.display = 'inline-flex';
        propWrap.dataset.editing = 'false';
        viewCustomerInPlace(c);
      };
      sel.addEventListener('change', commit);
      sel.addEventListener('blur', commit);
      sel.addEventListener('cancel', commit);   // closed without a pick: back as it was (Oct 19)
      sel.addEventListener('keydown', e => { if(e.key === 'Escape') commit(); });
    };
  }

  const meta = document.getElementById('profileMeta');
  meta.innerHTML = '';

  const fullAddress = [c.address, [c.city, c.state].filter(Boolean).join(', '), c.zip]
    .filter(Boolean).join(' · ');
  profileRow(meta, {label:'Address', value: fullAddress, placeholder:'Add an address',
    editor: inlineAddress(c)});
  profileRow(meta, {label:'Phone', value:c.phone, placeholder:'Add a phone number', editor: inlineText(c,'phone','tel')});
  profileRow(meta, {label:'Email', value: customerEmailList(c).join('\n') || c.email, placeholder:'Add an email', editor: inlineEmails(c)});

  // Who the "On my way" message goes to, and whether as a text or an email.
  // Decided the same way the app decides when it sends: the choice made here,
  // otherwise an email when there is only an address, a text when there is
  // only a phone, and the technician asked each time when there are both.
  const notifyPhoneTo = (c.notifyPhone || '').trim() || (c.phone || '').trim();
  const notifyEmailTo = (c.notifyEmail || '').trim() || (c.email || '').trim();
  const notifyHasEmail = notifyEmailTo.indexOf('@') !== -1;
  const notifyChosen = (c.notifyBy || '').trim();
  const notifyHow = (notifyChosen === 'text' || notifyChosen === 'email') ? notifyChosen
    : (notifyHasEmail && notifyPhoneTo) ? 'ask'
    : notifyHasEmail ? 'email'
    : notifyPhoneTo ? 'text' : '';
  const notifyHowShown = {text: 'Text message', email: 'Email', ask: 'Text or email, asked each time'}[notifyHow] || '';
  const notifyOwn = !(c.notifyName || c.notifyPhone || c.notifyEmail);
  // The phone shown the same way as the customer's own, (623) 555-0142
  const notifyPhoneShown = formatPhoneNumber(c.notifyPhone || '');
  const notifyContact = notifyOwn ? 'The customer'
    : [c.notifyName, notifyHow === 'email' ? c.notifyEmail : notifyHow === 'text' ? notifyPhoneShown
        : [notifyPhoneShown, c.notifyEmail].filter(Boolean).join(' \u00b7 ')].filter(Boolean).join(' \u00b7 ');
  const notifyAuto = c.autoNotify === true
    ? 'Automatic, ' + (c.autoNotifyLead || 2) + ((c.autoNotifyLead || 2) === 1 ? ' stop' : ' stops') + ' before'
    : '';
  const notifyLabel = [notifyHowShown
    ? notifyHowShown + ' \u2014 ' + notifyContact
    : (notifyOwn ? '' : notifyContact), notifyAuto].filter(Boolean).join(' \u00b7 ');
  profileRow(meta, {
    label: 'On my way message',
    value: notifyLabel,
    placeholder: 'The customer (tap to send it to someone else)',
    editor: inlineNotifyContact(c)
  });

  const svcParts = [];
  if(c.hasPool !== false) svcParts.push('Pool');
  if(c.hasSpa) svcParts.push('Spa');
  (c.fountains || []).forEach(f => { if(f && f.name) svcParts.push(f.name); });
  profileRow(meta, {label:'Bodies of water', value: svcParts.join(' · '),
    placeholder:'Nothing set yet', editor: inlineServices(c)});

  if(appSettings.showPoolSizeInProfile){
    const sizeParts = [];
    bodiesForSizes(c).forEach(b=>{
      const v = waterBodySize(c, b.key);
      if(v && v.amount) sizeParts.push(b.label + ': ' + v.amount + ' ' + sizeUnitWord(v.unit || 'gallons'));
    });
    profileRow(meta, {label:'Water body sizes', value: sizeParts.join(' \u00b7 '),
      placeholder:'Add volumes', editor: inlineWaterBodySizes(c)});
  }

  const dogNames = (c.dogs || []).map(d => d.name).filter(Boolean);
  profileRow(meta, {label: dogNames.length === 1 ? 'Dog' : 'Dogs', value: dogNames.join(', '),
    placeholder:'None on file', editor: inlineNameList(c,'dogs','dog','e.g. Buddy — friendly')});

  profileRow(meta, {label:'Neighborhood gate code', value:c.neighborhoodGateCode,
    placeholder:'Add a neighborhood gate code', editor: inlineText(c,'neighborhoodGateCode')});
  profileRow(meta, {label:'Yard gate code', value:c.gateCode, placeholder:'Add a yard gate code', editor: inlineText(c,'gateCode')});
  profileRow(meta, {label:'Access notes', value:c.accessNotes, placeholder:'Add access notes', editor: inlineTextarea(c,'accessNotes')});

  currentFountains = (c.fountains || []).map(f =>
    typeof f === 'string'
      ? {id: 'fountain_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), name: f}
      : {id: f.id, name: f.name}
  );
  currentEquipmentTypeOptions = Array.isArray(c.equipmentTypeOptions)
    ? [...c.equipmentTypeOptions]
    : [...DEFAULT_EQUIPMENT_TYPES];
  currentEquipmentTypeOptions = currentEquipmentTypeOptions.map(t => t === 'Chlorinator' ? 'Chlorination' : t);
  if(Array.isArray(c.equipment)){
    currentEquipmentItems = c.equipment.map(item => ({
      ...item,
      type: item.type === 'Chlorinator' ? 'Chlorination' : item.type,
      photos: (item.photos || []).map(p => ({...p}))
    }));
  } else {
    // Migrate from the older boolean-toggle format
    currentEquipmentItems = [];
    const legacyMap = [
      ['hasCartridgePump', 'Cartridge Pump'],
      ['hasCleaningSystem', 'Cleaning System'],
      ['hasChlorinator', 'Chlorination'],
      ['hasHeater', 'Heater']
    ];
    legacyMap.forEach(([flag, label])=>{
      if(c[flag]){
        currentEquipmentItems.push({id: 'equip_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), type: label, photos: []});
      }
    });
  }
  renderEquipmentTypeList();

  showCustomerProfileView();

  const sections = historySections(c);
  selectedHistoryType = sections.length ? sections[0].type : null;
  historyDateFilter = '';
  const hdf = document.getElementById('historyDateFilter');
  if(hdf) hdf.value = '';
  renderHistorySegControl(c);
  showHistory(c.id, c.name);
}

function openEditForm(){
  const c = customers.find(x => x.id === editingId);
  if(!c) return;
  document.getElementById('icName').value = c.name || '';
  document.getElementById('icAddress').value = c.address || '';
  document.getElementById('icCity').value = c.city || '';
  document.getElementById('icState').value = c.state || '';
  document.getElementById('icZip').value = c.zip || '';
  selectedAddressCoords = null;
  hideAddressSuggestions();
  document.getElementById('icEmail').value = c.email || '';
  document.getElementById('icPhone').value = c.phone || '';
  document.getElementById('icDay').value = c.day || '';
  document.getElementById('icHasPool').checked = c.hasPool !== false;
  document.getElementById('icHasSpa').checked = !!c.hasSpa;
  document.getElementById('icPoolGallons').value = c.poolGallons || '';
  document.getElementById('icTechnician').value = c.technicianId || '';
  document.getElementById('icGateCode').value = c.gateCode || '';
  const nGate = document.getElementById('icNeighborhoodGateCode');
  if(nGate) nGate.value = c.neighborhoodGateCode || '';
  document.getElementById('icAccessNotes').value = c.accessNotes || '';
  renderFountainFields();
  currentDogs = (c.dogs || []).map(d => ({...d}));
  renderDogFields();
  document.getElementById('formHeading').textContent = 'Edit customer';
  document.getElementById('btnSave').textContent = 'Save changes';
  showCustomerForm();
}

// Leaving a customer that's being added and not yet saved: asked first (Oct 2).
// "Leave" throws away what was typed; "Cancel" stays on the form. Covers Back
// to Customer List, Previous / Next, every sidebar tab and closing the page.
// Once saved (Save customer, or going to another of its tabs, which saves),
// it's a customer like any other and nothing is asked.
function newCustomerUnsaved(){
  if(!isEditingCustomerForm || editingId) return false;
  const form = document.getElementById('formCard');
  if(!form || form.style.display === 'none') return false;
  return ['icName','icAddress','icCity','icZip','icEmail','icPhone','icGateCode','icAccessNotes']
    .some(id => { const el = document.getElementById(id); return el && el.value.trim(); });
}

// The profile's bin sits with its bottom on the line the technician's name
// stands on (where letters without a tail end), measured, not guessed (Oct 2)
function placeProfileBin(){
  const bin = document.getElementById('btnDeleteProfileCustomer');
  const mark = document.querySelector('#profileTechName .base-mark');
  if(!bin || !mark || !bin.offsetParent) return;
  bin.style.top = '0px';
  const base = mark.getBoundingClientRect().bottom;
  const bottom = bin.getBoundingClientRect().bottom;
  bin.style.top = Math.round(base - bottom) + 'px';
}

// A job that belonged to someone who's been deleted (Nov 17). A task with no
// customers at all is a real task; one whose customers are all gone is not.
function jobCustomerGone(j){
  if(!j) return false;
  const ids = (Array.isArray(j.customerIds) && j.customerIds.length) ? j.customerIds : (j.customerId ? [j.customerId] : []);
  if(!ids.length) return false;
  return !ids.some(id => customers.some(c => c && String(c.id) === String(id)));
}

// Deleting a customer takes their unfinished jobs, group places and moves with
// them, so nothing of theirs is left on a route, calendar or list (Nov 17).
// Finished work stays as the record of what was done.
function removeCustomerTraces(id){
  const mine = x => x && String(x.customerId) === String(id);
  const drop = (key, keep) => { const all = lsGet(key) || []; const kept = all.filter(keep); if(kept.length !== all.length) lsSet(key, kept); };
  drop('scheduledWorkOrders', x => !(mine(x) && x.status !== 'done'));
  drop('scheduledFilterCleans', x => !(mine(x) && x.status !== 'done'));
  drop('scheduledPoolDrains', x => !(mine(x) && x.status !== 'done'));
  drop('rescheduledVisits', x => !mine(x));
  let tChanged = false;
  tasks = tasks.filter(t=>{
    if(!t) return true;
    const had = Array.isArray(t.customerIds) && t.customerIds.some(v => String(v) === String(id));
    if(!had && !mine(t)) return true;
    if(had) t.customerIds = t.customerIds.filter(v => String(v) !== String(id));
    tChanged = true;
    const left = (t.customerIds || []).length || (t.customerId && String(t.customerId) !== String(id));
    return !!left || !!t.done;
  });
  if(tChanged) saveTasks();
  let gChanged = false;
  filterGroups.forEach(g=>{
    if(g && Array.isArray(g.customerIds) && g.customerIds.some(v => String(v) === String(id))){
      g.customerIds = g.customerIds.filter(v => String(v) !== String(id)); gChanged = true;
    }
  });
  if(gChanged){ try{ saveFilterGroups(); }catch(e){ weirProblem('removeCustomerTraces', e); } }
}

async function deleteCustomer(c){
  const confirmed = await confirmDialog(`Delete ${c.name}? This won't delete their past readings, but they'll disappear from customer lists, routes and the calendar, with their unfinished jobs.`);
  if(!confirmed) return false;
  customers = customers.filter(x => x.id !== c.id);
  try{ removeCustomerTraces(c.id); }catch(e){ console.error(e); }
  saveCustomers();
  renderList();
  showToast('Customer deleted');
  return true;
}

function updateStats(){
  const activeCustomers = customers.filter(c => c.active !== false && !c.oneTime);
  const total = activeCustomers.length;
  const poolCount = activeCustomers.filter(c => c.hasPool !== false).length;
  const spaCount = activeCustomers.filter(c => c.hasSpa).length;
  document.getElementById('statTotal').textContent = total;
  document.getElementById('statPool').textContent = poolCount;
  document.getElementById('statSpa').textContent = spaCount;
}

function matchesSearch(c, term){
  if(!term) return true;
  const haystack = [c.name, c.address, c.phone, c.email].filter(Boolean).join(' ').toLowerCase();
  return haystack.includes(term);
}

// Handles quoted fields and commas inside quotes, which plain splitting doesn't.
function parseCsv(text){
  const rows = [];
  let row = [], field = '', inQuotes = false;
  for(let i = 0; i < text.length; i++){
    const ch = text[i];
    if(inQuotes){
      if(ch === '"'){
        if(text[i+1] === '"'){ field += '"'; i++; }
        else inQuotes = false;
      } else field += ch;
    } else if(ch === '"'){
      inQuotes = true;
    } else if(ch === ','){
      row.push(field); field = '';
    } else if(ch === '\n'){
      row.push(field); field = '';
      if(row.some(f => f.trim() !== '')) rows.push(row);
      row = [];
    } else if(ch !== '\r'){
      field += ch;
    }
  }
  row.push(field);
  if(row.some(f => f.trim() !== '')) rows.push(row);
  return rows;
}

// Splits "123 Main St, Goodyear, AZ 85338" into its parts, tolerating
// missing commas like "123 Main St Goodyear, AZ 85338"
function splitAddress(raw){
  let a = (raw || '').trim().replace(/,\s*$/, '');
  let state = '', zip = '';
  const m = a.match(/\b([A-Za-z]{2})\.?\s+(\d{5})(?:-\d{4})?\s*$/);
  if(m){
    state = m[1].toUpperCase();
    zip = m[2];
    a = a.slice(0, m.index).trim().replace(/,\s*$/, '').trim();
  }
  let city = '';
  if(a.includes(',')){
    const parts = a.split(',');
    city = parts.pop().trim();
    a = parts.join(',').trim();
  }
  return {address: a, city, state, zip};
}

function guessColumn(headers, field){
  const lower = headers.map(h => (h || '').trim().toLowerCase());
  for(const hint of field.hints){
    const exact = lower.indexOf(hint);
    if(exact !== -1) return exact;
  }
  for(const hint of field.hints){
    const partial = lower.findIndex(h => h && h.includes(hint));
    if(partial !== -1) return partial;
  }
  return -1;
}

// Export customers: one row per customer, every detail in its own column, as a
// .csv file that Excel, Numbers and Google Sheets open as a spreadsheet
function exportCustomersCsv(){
  const list = (customers || []).filter(c => c && !c._deleted && !c.oneTime);
  if(!list.length){ showToast('No customers to export yet'); return; }
  const techName = id => { const t = (technicians || []).find(x => x && String(x.id) === String(id)); return t ? (t.name || '') : ''; };
  const size = (c, key) => {
    const w = c.waterSizes && c.waterSizes[key];
    if(w && w.amount) return w.amount + (w.unit ? ' ' + w.unit : '');
    return key === 'pool' && c.poolGallons ? String(c.poolGallons) + ' gallons' : '';
  };
  const extras = c => (Array.isArray(c.fountains) ? c.fountains : []).filter(Boolean)
    .map(f => (f.name || 'Extra body of water') + (size(c, f.id) ? ' (' + size(c, f.id) + ')' : '')).join('; ');
  const dogs = c => (Array.isArray(c.dogs) ? c.dogs : []).filter(Boolean)
    .map(d => typeof d === 'string' ? d : (d.name || '')).filter(Boolean).join('; ');
  const notifyTo = c => {
    if(!c.notifyName && !c.notifyPhone && !c.notifyEmail) return 'The customer';
    return [c.notifyName, c.notifyPhone, c.notifyEmail].filter(Boolean).join(' / ');
  };
  const cols = [
    ['Name', c => c.name],
    ['Address', c => c.address],
    ['City', c => c.city],
    ['State', c => c.state],
    ['ZIP', c => c.zip],
    ['Phone', c => c.phone],
    ['Email', c => c.email],
    ['Service day', c => c.day],
    ['Extra days', c => (Array.isArray(c.extraDays) ? c.extraDays : []).join('; ')],
    ['Technician', c => techName(c.technicianId)],
    ['Active', c => c.active === false ? 'No' : 'Yes'],
    ['Pool', c => c.hasPool === false ? 'No' : 'Yes'],
    ['Pool size', c => size(c, 'pool')],
    ['Spa', c => c.hasSpa ? 'Yes' : 'No'],
    ['Spa size', c => size(c, 'spa')],
    ['Other bodies of water', c => extras(c)],
    ['Dogs', c => dogs(c)],
    ['Yard gate code', c => c.gateCode],
    ['Neighborhood gate code', c => c.neighborhoodGateCode],
    ['Access notes', c => c.accessNotes],
    ['On my way goes to', c => notifyTo(c)],
    ['On my way by', c => c.notifyBy === 'email' ? 'Email' : c.notifyBy === 'text' ? 'Text' : 'Asked each time'],
    ['Automatic on my way', c => c.autoNotify ? 'Yes' + (c.autoNotifyLead ? ' (' + c.autoNotifyLead + ' stops ahead)' : '') : 'No']
  ];
  const cell = v => {
    const t = v === undefined || v === null ? '' : String(v);
    return /[",\n\r]/.test(t) ? '"' + t.replace(/"/g, '""') + '"' : t;
  };
  const sorted = list.slice().sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}));
  const lines = [cols.map(c => cell(c[0])).join(',')]
    .concat(sorted.map(c => cols.map(col => cell(col[1](c))).join(',')));
  // The mark at the start tells Excel the file is UTF-8 (so accents and — show right)
  const blob = new Blob(['\ufeff' + lines.join('\r\n')], {type: 'text/csv;charset=utf-8'});
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const d = new Date();
  const stamp = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  a.download = 'weir-customers-' + stamp + '.csv';
  a.click();
  setTimeout(()=> URL.revokeObjectURL(a.href), 1000);
  showToast(sorted.length + (sorted.length === 1 ? ' customer' : ' customers') + ' exported');
}

function openImportMapper(rows){
  const headers = rows[0];
  const dataRows = rows.slice(1);

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:560px;max-height:86vh;display:flex;flex-direction:column;">
      <h3 style="font-size:16px;margin:0 0 4px;">Import customers</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 14px;">Found ${dataRows.length} row${dataRows.length === 1 ? '' : 's'}. Match your spreadsheet columns to Weir fields — anything left as "Skip" is ignored. These are added to your existing customers, nothing is replaced.</p>
      <div id="importMapBody" style="flex:1;overflow-y:auto;"></div>
      <div id="importPreview" style="font-size:12px;color:var(--muted);border-top:1px solid var(--line);padding-top:10px;margin-top:10px;"></div>
      <div class="btn-row" style="margin-top:12px;">
        <button class="btn btn-primary" id="importGo" style="flex:1;">Import</button>
        <button class="btn btn-ghost" id="importCancel" style="width:auto;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const body = overlay.querySelector('#importMapBody');
  const mapping = {};

  IMPORT_FIELDS.forEach(field=>{
    const guess = guessColumn(headers, field);
    mapping[field.key] = guess;

    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;margin-bottom:8px;';
    const lbl = document.createElement('span');
    lbl.style.cssText = 'flex:0 0 120px;font-size:13px;font-weight:600;';
    lbl.textContent = field.label;
    const sel = document.createElement('select');
    sel.style.cssText = 'flex:1;min-width:0;';
    const skip = document.createElement('option');
    skip.value = '-1';
    skip.textContent = 'Skip';
    sel.appendChild(skip);
    headers.forEach((hdr, i)=>{
      const o = document.createElement('option');
      o.value = String(i);
      o.textContent = (hdr || '').trim() || ('Column ' + (i + 1));
      sel.appendChild(o);
    });
    sel.value = String(guess);
    sel.addEventListener('change', ()=>{
      mapping[field.key] = parseInt(sel.value, 10);
      updatePreview();
    });
    row.appendChild(lbl);
    row.appendChild(sel);
    body.appendChild(row);
  });

  const previewEl = overlay.querySelector('#importPreview');
  function updatePreview(){
    if(mapping.name === -1){
      previewEl.innerHTML = '<span style="color:var(--rust);font-weight:600;">Pick which column holds the customer name.</span>';
      return;
    }
    const first = dataRows[0] || [];
    const nm = (first[mapping.name] || '').trim();
    previewEl.textContent = 'First row will import as: ' + (nm || '(no name — that row will be skipped)');
  }
  updatePreview();

  const close = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#importCancel').addEventListener('click', close);

  overlay.querySelector('#importGo').addEventListener('click', async ()=>{
    if(mapping.name === -1){
      showToast('Pick which column holds the name');
      return;
    }

    const val = (row, key)=>{
      const i = mapping[key];
      return i === -1 ? '' : (row[i] || '').trim();
    };

    const incoming = [];
    let skipped = 0;
    dataRows.forEach((row, n)=>{
      const name = val(row, 'name');
      if(!name){ skipped++; return; }

      // Use split-out columns when given, otherwise parse the single address
      let addr = val(row, 'address');
      let city = val(row, 'city');
      let state = val(row, 'state');
      let zip = val(row, 'zip');
      if(!city && !state && !zip && addr){
        const parts = splitAddress(addr);
        addr = parts.address; city = parts.city; state = parts.state; zip = parts.zip;
      }

      const rawDay = val(row, 'day');
      const day = DAYS_OF_WEEK.find(d => d.toLowerCase() === rawDay.toLowerCase()) || '';
      const impEmails = customerEmailList({email: val(row, 'email')});

      incoming.push({
        id: 'cust_imp_' + Date.now() + '_' + n,
        name,
        address: addr, city, state, zip,
        phone: val(row, 'phone'),
        // Several emails in the one cell: the first is their main email, the
        // rest go in as more emails (Oct 20)
        email: impEmails[0] || '',
        extraEmails: impEmails.slice(1),
        day: day || 'Monday',
        hasPool: true, hasSpa: false,
        poolGallons: val(row, 'poolGallons'),
        technicianId: '',
        gateCode: val(row, 'gateCode'),
        neighborhoodGateCode: val(row, 'neighborhoodGateCode'),
        accessNotes: val(row, 'accessNotes'),
        fountains: [], dogs: [], active: true
      });
    });

    if(incoming.length === 0){
      await alertDialog('No rows had a name in the column you picked, so nothing was imported.', 'Nothing imported');
      return;
    }

    // Flag anyone who looks like they are already on file
    const existingNames = new Set(customers.map(x => (x.name || '').trim().toLowerCase()));
    const dupes = incoming.filter(x => existingNames.has(x.name.trim().toLowerCase()));

    const ok = await confirmDialog(
      'Add ' + incoming.length + (incoming.length === 1 ? ' customer' : ' customers') + '?' +
      (skipped ? ' ' + skipped + ' row' + (skipped === 1 ? '' : 's') + ' had no name and will be skipped.' : '') +
      (dupes.length ? ' ' + dupes.length + ' already appear to be on file and will be added again as duplicates.' : ''),
      'Import');
    if(!ok) return;

    customers = customers.concat(incoming);
    saveCustomers();
    renderList();
    close();
    showToast('Imported ' + incoming.length + (incoming.length === 1 ? ' customer' : ' customers'));
  });
}

function renderList(){
  const container = document.getElementById('customerList');
  updateStats();
  const term = customerSearchTerm.trim().toLowerCase();
  const filtered = customers
    .filter(c => !c.oneTime && matchesSearch(c, term) && customerMatchesFilter(c))
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)));

  const countEl = document.getElementById('listCount');
  if(countEl){
    if(term || customerFilterCount()){
      countEl.textContent = filtered.length + ' of ' + customers.filter(c => !c.oneTime).length + (customers.filter(c => !c.oneTime).length === 1 ? ' customer' : ' customers');
    } else {
      countEl.textContent = customers.filter(c => !c.oneTime).length ? customers.filter(c => !c.oneTime).length + (customers.filter(c => !c.oneTime).length === 1 ? ' customer' : ' customers') : '';
    }
  }

  if(customers.filter(c => !c.oneTime).length === 0){
    container.innerHTML = emptyState('No customers yet — add your first one above.');
    return;
  }
  if(filtered.length === 0){
    container.innerHTML = emptyState(term ? 'No customers match "' + customerSearchTerm.trim() + '".' : 'No customers fit the filter.');
    return;
  }
  // Paginate: 10 per page
  const PER_PAGE = 10;
  const totalPages = Math.max(1, Math.ceil(filtered.length / PER_PAGE));
  if(customerPage > totalPages) customerPage = totalPages;
  if(customerPage < 1) customerPage = 1;
  const pageStart = (customerPage - 1) * PER_PAGE;
  const pageItems = filtered.slice(pageStart, pageStart + PER_PAGE);

  container.innerHTML = '';
  pageItems
    .forEach(c=>{
      const row = document.createElement('div');
      row.className = 'cust-row';
      const techName = technicianNameById(c.technicianId);
      row.innerHTML = `<div class="cust-left"><div class="cust-avatar">${initialOf(c.name)}</div><div class="cust-info"><div class="cust-name">${displayName(c.name)}</div><div class="cust-meta">${c.address || 'No address on file'}</div></div></div>`;
      row.style.cursor = 'pointer';
      row.addEventListener('click', ()=>viewCustomer(c));
      const rightWrap = document.createElement('div');
      rightWrap.style.display = 'flex';
      rightWrap.style.alignItems = 'center';
      rightWrap.style.gap = '10px';
      rightWrap.style.flexShrink = '0';

      // Day and Technician, each changed right here: pressing one opens its
      // menu without opening the customer
      const pickBlock = (eyebrowText, valueText, set, options, current, onPick)=>{
        const block = document.createElement('div');
        block.style.cssText = 'position:relative;display:flex;flex-direction:column;align-items:flex-end;'
          + 'flex-shrink:0;line-height:1.25;margin-right:2px;cursor:pointer;';
        block.title = 'Change ' + eyebrowText.toLowerCase();
        const eyebrow = document.createElement('span');
        eyebrow.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:600;color:var(--ink);background:var(--teal-pale);text-transform:uppercase;letter-spacing:0.06em;padding:3px 8px;border-radius:6px;margin-bottom:2px;";
        eyebrow.textContent = eyebrowText;
        const value = document.createElement('span');
        value.style.cssText = 'font-size:13px;font-weight:600;color:' + (set ? 'var(--ink)' : 'var(--muted)') + ';white-space:nowrap;';
        value.textContent = valueText + ' \u25be';
        // The real menu lies over the block, unseen, so a press opens it at once
        const pick = document.createElement('select');
        pick.setAttribute('aria-label', eyebrowText + ' for ' + displayName(c.name));
        pick.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;margin:0;padding:0;border:0;';
        options.forEach(([v, t])=>{
          const o = document.createElement('option');
          o.value = v; o.textContent = t;
          pick.appendChild(o);
        });
        pick.value = current;
        ['click', 'mousedown', 'touchstart'].forEach(ev => pick.addEventListener(ev, e => e.stopPropagation(), {passive: true}));
        pick.addEventListener('change', ()=> onPick(pick.value));
        block.appendChild(eyebrow);
        block.appendChild(value);
        block.appendChild(pick);
        block.addEventListener('click', e => e.stopPropagation());
        return block;
      };
      // Day: each of the customer's days is its own part, changed on its own
      const WEEK_ORDER = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
      const extras = (Array.isArray(c.extraDays) ? c.extraDays : []).filter(d => d && d !== c.day)
        .sort((x, y) => WEEK_ORDER.indexOf(x) - WEEK_ORDER.indexOf(y));
      const dayBlock = document.createElement('div');
      dayBlock.style.cssText = 'display:flex;flex-direction:column;align-items:flex-end;flex-shrink:0;line-height:1.25;';
      dayBlock.addEventListener('click', e => e.stopPropagation());
      const dayEyebrow = document.createElement('span');
      dayEyebrow.style.cssText = "font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:600;color:var(--ink);background:var(--teal-pale);text-transform:uppercase;letter-spacing:0.06em;padding:3px 8px;border-radius:6px;margin-bottom:2px;";
      dayEyebrow.textContent = 'Day';
      const dayLine = document.createElement('div');
      dayLine.style.cssText = 'display:flex;align-items:center;gap:4px;white-space:nowrap;';
      const saveDays = msg => { saveCustomers(); renderList(); showToast(msg); };
      const dayPart = (current, isMain)=>{
        const part = document.createElement('span');
        part.style.cssText = 'position:relative;font-size:13px;font-weight:600;cursor:pointer;color:'
          + (current ? 'var(--ink)' : 'var(--muted)') + ';';
        part.textContent = (current || 'Not scheduled') + ' \u25be';
        part.title = isMain ? 'Change the service day' : 'Change or remove this extra day';
        const pick = document.createElement('select');
        pick.setAttribute('aria-label', (isMain ? 'Service day' : 'Extra day ' + current) + ' for ' + displayName(c.name));
        pick.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;opacity:0;cursor:pointer;margin:0;padding:0;border:0;';
        // The other days, leaving out any this customer already has
        const taken = [c.day].concat(extras).filter(d => d && d !== current);
        const opts = WEEK_ORDER.filter(d => taken.indexOf(d) === -1).map(d => [d, d]);
        (isMain ? [['', 'Not scheduled']] : [['__remove', 'Remove this day']]).concat(opts).forEach(([v, t])=>{
          const o = document.createElement('option');
          o.value = v; o.textContent = t;
          pick.appendChild(o);
        });
        pick.value = current || '';
        ['click', 'mousedown', 'touchstart'].forEach(ev => pick.addEventListener(ev, e => e.stopPropagation(), {passive: true}));
        pick.addEventListener('change', ()=>{
          const v = pick.value;
          if(isMain){
            c.day = v;
            saveDays(displayName(c.name) + (v ? ' now on ' + v : ' is not scheduled'));
          } else if(v === '__remove'){
            c.extraDays = extras.filter(d => d !== current);
            saveDays(current + ' taken off');
          } else {
            c.extraDays = extras.map(d => d === current ? v : d);
            saveDays(displayName(c.name) + ': ' + current + ' changed to ' + v);
          }
        });
        part.appendChild(pick);
        return part;
      };
      dayLine.appendChild(dayPart(c.day || '', true));
      extras.forEach(d=>{
        const plus = document.createElement('span');
        plus.style.cssText = 'font-size:12px;color:var(--muted);';
        plus.textContent = '+';
        dayLine.appendChild(plus);
        dayLine.appendChild(dayPart(d, false));
      });
      dayBlock.appendChild(dayEyebrow);
      dayBlock.appendChild(dayLine);
      dayBlock.style.marginRight = '12px';     // 10px further left of Technician
      rightWrap.appendChild(dayBlock);
      rightWrap.appendChild(pickBlock('Technician', techName || 'Unassigned', !!techName,
        [['', 'Unassigned']].concat(technicians.map(t => [String(t.id), t.name || 'Technician'])),
        c.technicianId ? String(c.technicianId) : '', v=>{
          // The technician's own id, as everywhere else stores it
          const t = technicians.find(x => String(x.id) === v);
          c.technicianId = t ? t.id : '';
          saveCustomers();
          renderList();
          showToast(displayName(c.name) + ' \u2192 ' + (v ? technicianNameById(v) : 'Unassigned'));
        }));

      const activeLabel = document.createElement('label');
      activeLabel.className = 'toggle-switch';
      activeLabel.style.flexShrink = '0';
      activeLabel.addEventListener('click', (e)=> e.stopPropagation());
      const activeCheckbox = document.createElement('input');
      activeCheckbox.type = 'checkbox';
      activeCheckbox.checked = c.active !== false;
      activeCheckbox.addEventListener('change', ()=>{
        c.active = activeCheckbox.checked;
        saveCustomers();
        showToast(c.name + ' marked ' + (c.active ? 'active' : 'inactive'));
      });
      const activeSlider = document.createElement('span');
      activeSlider.className = 'toggle-slider';
      activeLabel.appendChild(activeCheckbox);
      activeLabel.appendChild(activeSlider);
      rightWrap.appendChild(activeLabel);

      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-ghost';
      delBtn.style.padding = '6px 10px';
      delBtn.style.fontSize = '12px';
      delBtn.style.color = 'var(--rust)';
      delBtn.style.borderColor = '#EFC9BC';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', (e)=>{
        e.stopPropagation();
        deleteCustomer(c);
      });
      rightWrap.appendChild(delBtn);
      row.appendChild(rightWrap);
      container.appendChild(row);
    });

  // Page numbers, only once there's more than one page
  if(totalPages > 1){
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);';

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.textContent = '‹';
    prev.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
    prev.disabled = customerPage === 1;
    if(prev.disabled) prev.style.opacity = '0.35';
    prev.addEventListener('click', ()=>{ if(customerPage > 1){ customerPage--; renderList(); } });
    pager.appendChild(prev);

    for(let p = 1; p <= totalPages; p++){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      const isCurrent = p === customerPage;
      b.dataset.customerPage = String(p);
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;font-family:\'JetBrains Mono\',monospace;'
        + (isCurrent
          ? 'background:var(--teal-deep);color:#fff;border:1px solid var(--teal-deep);'
          : 'background:#fff;color:var(--ink);border:1px solid var(--line);');
      b.addEventListener('click', ()=>{ customerPage = p; renderList(); });
      pager.appendChild(b);
    }

    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = '›';
    next.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);background:#fff;color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
    next.disabled = customerPage === totalPages;
    if(next.disabled) next.style.opacity = '0.35';
    next.addEventListener('click', ()=>{ if(customerPage < totalPages){ customerPage++; renderList(); } });
    pager.appendChild(next);

    const info = document.createElement('div');
    info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info.textContent = 'Showing ' + (pageStart + 1) + '–' + Math.min(pageStart + PER_PAGE, filtered.length)
      + ' of ' + filtered.length;
    pager.appendChild(info);

    container.appendChild(pager);
  }
}

function hideCustomerSearchSuggestions(){
  const box = document.getElementById('customerSearchSuggestions');
  box.style.display = 'none';
  box.innerHTML = '';
}

function clearCustomerSearchField(){
  document.getElementById('customerSearch').value = '';
  document.getElementById('btnClearCustomerSearch').style.display = 'none';
}

function renderCustomerSearchSuggestions(term){
  const box = document.getElementById('customerSearchSuggestions');
  // Spaces alone are not a search — trim before deciding
  if(!term || !term.trim()){
    hideCustomerSearchSuggestions();
    return;
  }
  const matches = customers
    // Inactive customers too (Oct 20), marked as inactive
    .filter(c => matchesSearch(c, term.toLowerCase()))
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)))
    .slice(0, 8);
  if(matches.length === 0){
    box.innerHTML = `<div style="padding:10px 12px;font-size:13px;color:var(--muted);">No customers match "${term}".</div>`;
    box.style.display = 'block';
    return;
  }
  box.innerHTML = '';
  matches.forEach(c=>{
    const item = document.createElement('div');
    item.style.padding = '10px 12px';
    item.style.fontSize = '13px';
    item.style.cursor = 'pointer';
    item.style.borderBottom = '1px solid var(--line)';
    item.innerHTML = `<div style="font-weight:600;">${displayName(c.name)}</div><div style="font-size:11.5px;color:var(--muted);">${c.address || 'No address on file'}${c.active === false ? ' \u00b7 Inactive' : ''}</div>`;
    item.addEventListener('mouseenter', ()=>{ item.style.background = 'var(--surface-alt)'; });
    item.addEventListener('mouseleave', ()=>{ item.style.background = '#fff'; });
    item.addEventListener('mousedown', (e)=>{
      e.preventDefault();
      hideCustomerSearchSuggestions();
      clearCustomerSearchField();
      viewCustomer(c);
    });
    box.appendChild(item);
  });
  box.style.display = 'block';
}
