// web-06-functions-service-calls.js
// Part 6 of 9 of the website's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function saveServiceCalls(){
  lsSet('serviceCalls', serviceCalls);
}

function renderServiceCallsList(){
  const container = document.getElementById('serviceCallsList');
  const countEl = document.getElementById('scListCount');
  countEl.textContent = serviceCalls.length ? serviceCalls.length + (serviceCalls.length === 1 ? ' call' : ' calls') : '';
  if(serviceCalls.length === 0){
    container.innerHTML = emptyState('No service calls scheduled yet.');
    return;
  }
  container.innerHTML = '';
  serviceCalls
    .slice()
    .sort((a,b)=> (a.date + (a.time||'')).localeCompare(b.date + (b.time||'')))
    .forEach(call=>{
      const customer = customers.find(c => c.id === call.customerId);
      const row = document.createElement('div');
      row.className = 'cust-row';
      const dateStr = call.date ? new Date(call.date + 'T00:00:00').toLocaleDateString(undefined, {month:'short', day:'numeric', year:'numeric'}) : 'No date';
      const timeStr = call.time ? ' at ' + call.time : '';
      const info = document.createElement('div');
      info.style.flex = '1';
      info.innerHTML = `<div class="cust-name" style="${call.status === 'completed' ? 'text-decoration:line-through;color:var(--muted);' : ''}">${customer ? customer.name : 'Unknown customer'}</div><div class="cust-meta">${dateStr}${timeStr}${call.reason ? ' · ' + call.reason : ''}</div>`;
      const rightWrap = document.createElement('div');
      rightWrap.style.display = 'flex';
      rightWrap.style.gap = '8px';
      rightWrap.style.flexShrink = '0';
      const completeBtn = document.createElement('button');
      completeBtn.className = 'btn btn-ghost';
      completeBtn.style.padding = '6px 10px';
      completeBtn.style.fontSize = '12px';
      completeBtn.textContent = call.status === 'completed' ? 'Reopen' : 'Mark done';
      completeBtn.addEventListener('click', ()=>{
        call.status = call.status === 'completed' ? 'scheduled' : 'completed';
        saveServiceCalls();
        renderServiceCallsList();
      });
      const deleteBtn = document.createElement('button');
      deleteBtn.className = 'btn btn-ghost';
      deleteBtn.style.padding = '6px 10px';
      deleteBtn.style.fontSize = '12px';
      deleteBtn.style.color = 'var(--rust)';
      deleteBtn.style.borderColor = '#EFC9BC';
      deleteBtn.textContent = 'Delete';
      deleteBtn.addEventListener('click', async ()=>{
        const confirmed = await confirmDialog('Delete this service call?');
        if(!confirmed) return;
        serviceCalls = serviceCalls.filter(x => x.id !== call.id);
        saveServiceCalls();
        renderServiceCallsList();
      });
      rightWrap.appendChild(completeBtn);
      rightWrap.appendChild(deleteBtn);
      row.appendChild(info);
      row.appendChild(rightWrap);
      container.appendChild(row);
    });
}

function renderChemConfigTypeControl(){
  document.querySelectorAll('#chemConfigTypeControl .history-type-btn').forEach(btn=>{
    btn.classList.toggle('active', btn.dataset.type === selectedChemConfigType);
  });
}

function makeButtonsEditor(item){
  const wrap = document.createElement('div');
  wrap.style.marginTop = '8px';
  wrap.style.paddingLeft = '2px';

  wrap.className = 'access-row';
  wrap.style.display = 'inline-block';

  const tip = document.createElement('span');
  tip.className = 'access-tip';
  tip.textContent = 'Tap to edit your quick buttons for service visits.';
  wrap.appendChild(tip);

  const openBtn = document.createElement('button');
  openBtn.type = 'button';
  openBtn.className = 'btn btn-primary';
  openBtn.style.width = 'auto';
  openBtn.style.padding = '6px 12px';
  openBtn.style.fontSize = '12px';
  const count = (item.buttons || []).length;
  openBtn.textContent = 'Quick buttons' + (count ? ' · ' + count : ' · none');
  openBtn.addEventListener('click', ()=> openQuickButtonsModal(item));

  wrap.appendChild(openBtn);

  return wrap;
}

// A dosage's name, looked up in the list a rule comes from first, then in the
// list being edited, then in every list, so a borrowed rule never shows a code
function doseNameFor(doseKey, fromType, ownDoses){
  const find = list => ((list || []).find(d => d && d.key === doseKey) || {}).label;
  return (fromType && find((chemConfig[fromType] || {}).dosages))
    || find(ownDoses)
    || find((chemConfig.pool || {}).dosages) || find((chemConfig.spa || {}).dosages)
    || find((chemConfig.fountain || {}).dosages)
    || doseKey;
}

// The rules actually in force for a chemical: its own, or another list's if
// it has been set to follow one.
function rulesFromSource(sourceType, chemKey){
  const src = chemConfig[sourceType];
  if(!src) return [];
  const chem = (src.chemicals || []).find(x => x.key === chemKey);
  return (chem && chem.doseRules) || [];
}

function effectiveDoseRules(item, ownType){
  if(item.doseRulesFrom) return rulesFromSource(item.doseRulesFrom, item.key);
  if(item.doseRules && item.doseRules.length) return item.doseRules;

  // A custom setup is a snapshot, so it inherits the standard list's rules
  // unless it defines its own — otherwise rules added to Pool later would
  // never reach a customised customer.
  if(ownType === 'custom'){
    const base = customBodyKey === 'pool' ? 'pool'
      : (customBodyKey === 'spa' ? 'spa' : 'fountain');
    return rulesFromSource(base, item.key);
  }
  return [];
}

function openDoseRulesModal(item){
  const lists = activeConfigLists();
  const doses = (lists && lists.dosages) || [];

  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:720px;width:100%;max-height:86vh;display:flex;flex-direction:column;">
      <h3 style="font-size:15px;margin:0 0 4px;">Dosage rules for ${item.label || 'this reading'}</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">When a technician enters this reading, the dosage below fills in automatically. They can still change it.</p>

      <div id="ruleSaltRow" style="display:none;padding:10px 12px;margin-bottom:12px;border:1px solid var(--line);border-radius:10px;background:var(--surface-alt);">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;">
          <span style="font-size:13.5px;font-weight:600;">Skip these rules on salt pools</span>
          <label class="toggle-switch">
            <input type="checkbox" id="ruleSaltSkip">
            <span class="toggle-slider"></span>
          </label>
        </div>
        <p id="ruleSaltNote" style="font-size:11.5px;color:var(--muted);margin:8px 0 0;"></p>
      </div>

      <div id="ruleMimicRow" style="display:none;padding:10px 12px;margin-bottom:12px;border:1px solid var(--line);border-radius:10px;background:var(--surface-alt);">
        <label style="display:flex;align-items:center;gap:10px;font-size:13.5px;cursor:pointer;">
          <input type="checkbox" id="ruleMimicOn" style="margin:0;flex-shrink:0;">
          <span>Use the same rules as</span>
          <select id="ruleMimicSource" style="width:auto;flex:0 0 auto;font-size:13px;padding:4px 8px;"></select>
        </label>
        <p id="ruleMimicNote" style="font-size:11.5px;color:var(--muted);margin:8px 0 0;">Rules stay linked — changing them there changes them here too.</p>
      </div>

      <div id="ruleList" style="flex:1;overflow-y:auto;"></div>
      <div class="btn-row" style="margin-top:12px;">
        <button class="btn btn-ghost" id="ruleAdd" style="flex:1;">+ Add a rule</button>
        <button class="btn btn-primary" id="ruleDone" style="width:auto;">Done</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const listBox = overlay.querySelector('#ruleList');
  const mimicRow = overlay.querySelector('#ruleMimicRow');
  const mimicOn = overlay.querySelector('#ruleMimicOn');
  const mimicSrc = overlay.querySelector('#ruleMimicSource');
  const mimicNote = overlay.querySelector('#ruleMimicNote');

  // Salt pools make their own chlorine, so rules that add a chlorine product
  // are normally skipped there. This is where that can be turned off.
  const saltRow = overlay.querySelector('#ruleSaltRow');
  const saltSkip = overlay.querySelector('#ruleSaltSkip');
  const saltNote = overlay.querySelector('#ruleSaltNote');

  const looksChlorine = /chlor/i.test(item.key || '') || /chlor/i.test(item.label || '');
  if(looksChlorine){
    saltRow.style.display = 'block';
    // Default on — that has been the behaviour all along
    saltSkip.checked = item.saltSkip !== false;

    const describe = ()=>{
      saltNote.textContent = saltSkip.checked
        ? 'On a salt pool these rules will not fire, since the cell is already making '
          + 'chlorine. Shock and everything else still applies.'
        : 'These rules will fire on salt pools too. Useful if you still add chlorine '
          + 'to a salt pool, or if a cell is failing.';
    };
    describe();

    saltSkip.addEventListener('change', ()=>{
      item.saltSkip = saltSkip.checked;
      describe();
      saveActiveConfig();
      showToast(saltSkip.checked
        ? 'Skipped on salt pools'
        : 'Will fire on salt pools too');
    });
  }

  // Which other lists this one could follow
  const SOURCE_LABELS = {pool:'Pool', spa:'Spa', fountain:'Extra'};
  const sources = Object.keys(SOURCE_LABELS)
    .filter(t => t !== selectedChemConfigType);   // never itself

  if(sources.length){
    mimicRow.style.display = 'block';
    mimicSrc.innerHTML = '';
    sources.forEach(t=>{
      const o = document.createElement('option');
      o.value = t; o.textContent = SOURCE_LABELS[t];
      mimicSrc.appendChild(o);
    });
    mimicOn.checked = !!item.doseRulesFrom;
    // The dropdown stays usable whether or not the box is ticked, so you can
    // pick the body of water first and then turn it on
    mimicSrc.value = item.doseRulesFrom || item.doseRulesFromPick || sources[0];
  }

  function applyMimicState(){
    const on = mimicOn.checked;
    // Remember the choice even while it's off, so ticking the box uses it
    item.doseRulesFromPick = mimicSrc.value;
    item.doseRulesFrom = on ? mimicSrc.value : null;
    saveActiveConfig();
    if(on){
      const src = SOURCE_LABELS[mimicSrc.value];
      const srcRules = rulesFromSource(mimicSrc.value, item.key);
      mimicNote.textContent = srcRules.length
        ? 'Following ' + src + ' — ' + srcRules.length
          + (srcRules.length === 1 ? ' rule' : ' rules') + ', kept in step automatically.'
        : src + ' has no rules for this reading yet, so nothing will fill in.';
    } else {
      const picked = SOURCE_LABELS[mimicSrc.value] || '';
      const n = rulesFromSource(mimicSrc.value, item.key).length;
      mimicNote.textContent = n
        ? 'Tick the box to follow ' + picked + '\u2019s ' + n
          + (n === 1 ? ' rule' : ' rules') + ' instead of setting your own.'
        : picked + ' has no rules for this reading yet.';
    }
    render();
  }

  mimicOn.addEventListener('change', applyMimicState);
  mimicSrc.addEventListener('change', applyMimicState);

  function render(){
    item.doseRules = item.doseRules || [];
    listBox.innerHTML = '';

    // Following another list — show what it says, but don't let it be edited here
    if(item.doseRulesFrom){
      const srcRules = rulesFromSource(item.doseRulesFrom, item.key);
      const srcName = ({pool:'Pool', spa:'Spa', fountain:'Extra'})[item.doseRulesFrom] || item.doseRulesFrom;
      if(srcRules.length === 0){
        listBox.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:8px 0;">'
          + srcName + ' has no rules for this reading. Add them on the ' + srcName + ' tab.</div>';
        return;
      }
      listBox.innerHTML = '';
      srcRules.forEach(r=>{
        const label = ({eq:'is exactly', lte:'is at or below', gte:'is at or above',
                        lt:'is below', gt:'is above', between:'is between'})[r.op] || r.op;
        const dose = doseNameFor(r.doseKey, item.doseRulesFrom, doses);
        const line = document.createElement('div');
        line.style.cssText = 'font-size:13px;padding:8px 0;border-bottom:1px solid var(--line);color:var(--muted);';
        line.textContent = 'When ' + label + ' ' + r.value
          + (r.op === 'between' ? ' and ' + r.value2 : '')
          + ' \u2192 add ' + r.amount + ' ' + dose;
        listBox.appendChild(line);
      });
      return;
    }

    if(doses.length === 0){
      listBox.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:8px 0;">Add a dosage to this list first, then you can link a reading to it.</div>';
      return;
    }
    if(item.doseRules.length === 0){
      // Inherited from the standard list — shown so it isn't a surprise
      const inherited = effectiveDoseRules(item, selectedChemConfigType);
      if(inherited.length){
        const base = customBodyKey === 'pool' ? 'Pool'
          : (customBodyKey === 'spa' ? 'Spa' : 'Extra');
        listBox.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:8px 0 10px;">'
          + 'Using the ' + base + ' rules, because this customer has none of their own. '
          + 'Add one below to override them just for this customer.</div>';
        inherited.forEach(r=>{
          const label = ({eq:'is exactly', lte:'is at or below', gte:'is at or above',
                          lt:'is below', gt:'is above', between:'is between'})[r.op] || r.op;
          const dose = doseNameFor(r.doseKey, customBodyKey === 'pool' ? 'pool' : (customBodyKey === 'spa' ? 'spa' : 'fountain'), doses);
          const line = document.createElement('div');
          line.style.cssText = 'font-size:13px;padding:8px 0;border-bottom:1px solid var(--line);color:var(--muted);';
          line.textContent = 'When ' + label + ' ' + r.value
            + (r.op === 'between' ? ' and ' + r.value2 : '')
            + ' \u2192 add ' + r.amount + ' ' + dose;
          listBox.appendChild(line);
        });
        return;
      }
      listBox.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:8px 0;">No rules yet. Add one to fill a dosage automatically.</div>';
      return;
    }

    item.doseRules.forEach((rule, idx)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;padding:9px 0;'
        + 'border-bottom:1px solid var(--line);';

      const when = document.createElement('span');
      when.style.cssText = 'font-size:12.5px;color:var(--muted);';
      when.textContent = 'When';
      row.appendChild(when);

      const opSel = document.createElement('select');
      opSel.style.cssText = 'width:auto;flex:0 0 auto;font-size:12.5px;padding:5px 8px;';
      RULE_OPS.forEach(o=>{
        const opt = document.createElement('option');
        opt.value = o.op; opt.textContent = o.label;
        opSel.appendChild(opt);
      });
      opSel.value = rule.op || 'eq';
      opSel.addEventListener('change', ()=>{ rule.op = opSel.value; saveActiveConfig(); render(); });
      row.appendChild(opSel);

      const v1 = document.createElement('input');
      v1.type = 'number'; v1.step = 'any'; v1.value = rule.value ?? '';
      v1.style.cssText = 'width:66px;flex:0 0 66px;font-size:12.5px;padding:5px 6px;text-align:center;';
      v1.addEventListener('change', ()=>{
        v1.value = padLeadingZero(v1.value);
        rule.value = v1.value;
        saveActiveConfig();
      });
      row.appendChild(v1);

      if(rule.op === 'between'){
        const andTxt = document.createElement('span');
        andTxt.style.cssText = 'font-size:12.5px;color:var(--muted);';
        andTxt.textContent = 'and';
        row.appendChild(andTxt);
        const v2 = document.createElement('input');
        v2.type = 'number'; v2.step = 'any'; v2.value = rule.value2 ?? '';
        v2.style.cssText = 'width:66px;flex:0 0 66px;font-size:12.5px;padding:5px 6px;text-align:center;';
        v2.addEventListener('change', ()=>{
          v2.value = padLeadingZero(v2.value);
          rule.value2 = v2.value;
          saveActiveConfig();
        });
        row.appendChild(v2);
      }

      const arrow = document.createElement('span');
      arrow.style.cssText = 'font-size:12.5px;color:var(--muted);';
      arrow.textContent = '\u2192 add';
      row.appendChild(arrow);

      const amt = document.createElement('input');
      amt.type = 'number'; amt.step = 'any'; amt.value = rule.amount ?? '';
      amt.style.cssText = 'width:72px;flex:0 0 72px;font-size:12.5px;padding:5px 6px;text-align:center;';
      amt.addEventListener('change', ()=>{
        amt.value = padLeadingZero(amt.value);
        rule.amount = amt.value;
        saveActiveConfig();
      });
      row.appendChild(amt);

      const doseSel = document.createElement('select');
      doseSel.style.cssText = 'flex:0 1 150px;min-width:0;font-size:12.5px;padding:5px 8px;';
      doses.forEach(d=>{
        const opt = document.createElement('option');
        opt.value = d.key; opt.textContent = d.label || d.key;
        doseSel.appendChild(opt);
      });
      // A dosage this list doesn't have is kept and shown by name, never
      // swapped for the first one (Oct 8: that's what turned a custom dosage
      // into Chlorine tabs, and saved it that way)
      if(rule.doseKey && !doses.some(d => d.key === rule.doseKey)){
        const opt = document.createElement('option');
        opt.value = rule.doseKey;
        opt.textContent = doseNameFor(rule.doseKey, item.doseRulesFrom, doses) + ' (not in this list)';
        doseSel.appendChild(opt);
      }
      if(!rule.doseKey) rule.doseKey = doses[0].key;
      doseSel.value = rule.doseKey;
      doseSel.addEventListener('change', ()=>{ rule.doseKey = doseSel.value; saveActiveConfig(); });
      row.appendChild(doseSel);

      // Scale this rule's amount by the pool's own volume. On for a new rule
      // (Sept 29); a rule written before keeps exactly what it says.
      const scaleWrap = document.createElement('label');
      scaleWrap.title = 'Treat the amount as "per 10,000 gallons" and scale it '
        + 'to each pool\u2019s own size. Pools with no volume on file keep the '
        + 'amount as written.';
      // Pushed to the far right of the rule line, away from the dosage picker —
      // sitting directly beside it made the row read as one crowded lump.
      scaleWrap.style.cssText = 'display:inline-flex;align-items:center;gap:5px;'
        + 'flex:0 0 auto;margin-left:auto;padding-left:12px;'
        + 'font-size:11.5px;color:var(--muted);cursor:pointer;white-space:nowrap;';

      const scale = document.createElement('input');
      scale.type = 'checkbox';
      scale.checked = rule.scaleByVolume === true;
      scale.style.margin = '0';
      scale.addEventListener('change', ()=>{
        rule.scaleByVolume = scale.checked;
        saveActiveConfig();
        render();
      });
      scaleWrap.appendChild(scale);

      const scaleTxt = document.createElement('span');
      scaleTxt.textContent = rule.scaleByVolume ? 'per 10k gal' : 'by pool size';
      scaleWrap.appendChild(scaleTxt);
      row.appendChild(scaleWrap);

      const del = document.createElement('button');
      del.type = 'button';
      del.innerHTML = WEIR_BIN_SVG;   // the square bin here (Tyrus, Oct 2)
      del.style.cssText = 'flex:0 0 30px;width:30px;height:30px;padding:0;border:1px solid #EFC9BC;'
        + 'border-radius:8px;background:#fff;color:var(--rust);font-size:16px;cursor:pointer;';
      del.addEventListener('click', ()=>{
        item.doseRules.splice(idx, 1);
        saveActiveConfig();
        render();
      });
      row.appendChild(del);

      listBox.appendChild(row);
    });
  }

  overlay.querySelector('#ruleAdd').addEventListener('click', ()=>{
    if(item.doseRulesFrom){
      showToast('These rules follow another list — untick the box to set your own');
      return;
    }
    if(doses.length === 0){ showToast('Add a dosage to this list first'); return; }
    item.doseRules = item.doseRules || [];
    // A new rule starts with "by pool size" ticked (its amount per 10,000
    // gallons, scaled to each pool). Rules already written keep what they say.
    item.doseRules.push({op:'eq', value:'', amount:'', doseKey: doses[0].key, scaleByVolume: true});
    saveActiveConfig();
    render();
  });

  let closed = false;
  const close = ()=>{
    if(closed) return;          // a second click must not slip past the cleanup
    closed = true;

    // An unfinished rule does nothing and hides the fact that it does nothing,
    // so it is dropped without asking. There is no case where keeping one helps.
    const before = (item.doseRules || []).length;
    item.doseRules = (item.doseRules || []).filter(r =>
      !((r.value === '' || r.value == null)
        || (r.amount === '' || r.amount == null)
        || (r.op === 'between' && (r.value2 === '' || r.value2 == null))));
    const dropped = before - item.doseRules.length;
    if(dropped){
      saveActiveConfig();
      showToast(dropped === 1
        ? 'Removed an unfinished rule'
        : 'Removed ' + dropped + ' unfinished rules');
    }

    if(overlay.parentNode) document.body.removeChild(overlay);
    renderChemConfigLists();
  };
  overlay.querySelector('#ruleDone').addEventListener('click', close);

  render();
}

// Choose one colour for many quick buttons at once. Resolves {key, allBodies}
// or null when cancelled.
function pickQuickColor(title, offerAllBodies){
  return new Promise(resolve=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.style.zIndex = '300';
    overlay.innerHTML = '<div class="confirm-box" style="max-width:340px;">'
      + '<h3 style="font-size:15px;margin:0 0 12px;"></h3>'
      + '<div data-grid style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;"></div>'
      + (offerAllBodies ? '<label style="display:flex;align-items:center;gap:8px;font-size:12.5px;color:var(--muted);margin-top:12px;cursor:pointer;">'
          + '<input type="checkbox" data-all style="margin:0;"> Apply to all bodies of water</label>' : '')
      + '<div class="btn-row" style="margin-top:14px;"><button class="btn btn-ghost" data-cancel style="flex:1;">Cancel</button></div>'
      + '</div>';
    overlay.querySelector('h3').textContent = title;
    document.body.appendChild(overlay);
    const grid = overlay.querySelector('[data-grid]');
    const done = val => { try{ document.body.removeChild(overlay); }catch(e){} resolve(val); };
    Object.keys(QUICK_BUTTON_COLORS).forEach(key=>{
      const p = QUICK_BUTTON_COLORS[key];
      const b = document.createElement('button');
      b.type = 'button';
      b.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:5px;'
        + 'padding:9px 4px;border-radius:10px;cursor:pointer;background:' + p.fill + ';border:1.5px solid ' + p.border + ';';
      b.innerHTML = '<span style="width:22px;height:22px;border-radius:50%;background:' + p.solid + ';"></span>'
        + '<span style="font-size:11px;font-weight:700;color:' + p.text + ';">' + p.label + '</span>';
      b.addEventListener('click', ()=>{
        const all = overlay.querySelector('[data-all]');
        done({key: key, allBodies: !!(all && all.checked)});
      });
      grid.appendChild(b);
    });
    overlay.querySelector('[data-cancel]').addEventListener('click', ()=> done(null));
  });
}

// The colour a new button starts in: this field's own All colors choice wins,
// then the body of water's All quick button colors, then blue
function newButtonColor(item){
  if(item && item.buttonColor && QUICK_BUTTON_COLORS[item.buttonColor]) return item.buttonColor;
  const lists = typeof activeConfigLists === 'function' ? activeConfigLists() : null;
  if(lists && lists.defaultButtonColor && QUICK_BUTTON_COLORS[lists.defaultButtonColor]) return lists.defaultButtonColor;
  return 'blue';
}

// Every button in one list, one colour (blue stays a plain number). The order
// of the buttons is left exactly as it was.
function colorAllButtons(item, key){
  if(!item || !Array.isArray(item.buttons)) return 0;
  item.buttons = item.buttons.map(b => { const v = btnValue(b); return key === 'blue' ? v : {v: v, c: key}; });
  return item.buttons.length;
}

function openColorPicker(item, idx, onDone){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.zIndex = '300';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:320px;">
      <h3 style="font-size:15px;margin:0 0 12px;">Button color</h3>
      <div id="colorGrid" style="display:grid;grid-template-columns:repeat(3,1fr);gap:10px;"></div>
      <div class="btn-row" style="margin-top:14px;">
        <button class="btn btn-ghost" id="colorCancel" style="flex:1;">Cancel</button>
      </div>
    </div>`;
  document.body.appendChild(overlay);

  const grid = overlay.querySelector('#colorGrid');
  const currentKey = btnColorKey(item.buttons[idx]);

  Object.keys(QUICK_BUTTON_COLORS).forEach(key=>{
    const p = QUICK_BUTTON_COLORS[key];
    const b = document.createElement('button');
    b.type = 'button';
    b.style.cssText = 'display:flex;flex-direction:column;align-items:center;gap:5px;'
      + 'padding:9px 4px;border-radius:10px;cursor:pointer;background:' + p.fill + ';'
      + 'border:' + (key === currentKey ? '2px solid ' + p.solid : '1.5px solid ' + p.border) + ';';
    const dot = document.createElement('span');
    dot.style.cssText = 'width:22px;height:22px;border-radius:50%;background:' + p.solid + ';';
    const lbl = document.createElement('span');
    lbl.style.cssText = 'font-size:11px;font-weight:700;color:' + p.text + ';';
    lbl.textContent = p.label;
    b.appendChild(dot);
    b.appendChild(lbl);
    b.addEventListener('click', ()=>{
      const v = btnValue(item.buttons[idx]);
      // Blue is the default, so it stays a plain number
      item.buttons[idx] = key === 'blue' ? v : {v, c: key};
      markButtonsOwn(item); saveActiveConfig();
      document.body.removeChild(overlay);
      if(onDone) onDone();
    });
    grid.appendChild(b);
  });

  const close = ()=> document.body.removeChild(overlay);
  overlay.querySelector('#colorCancel').addEventListener('click', close);
}

// Quick buttons run lowest to highest, unless this list has been dragged into
// an order of its own, which is then kept as it is
function sortQuickButtons(item){
  if(!item || item.buttonsOrdered === true || !Array.isArray(item.buttons)) return false;
  const before = JSON.stringify(item.buttons);
  item.buttons.sort((a, b)=> (parseFloat(btnValue(a)) || 0) - (parseFloat(btnValue(b)) || 0));
  return JSON.stringify(item.buttons) !== before;
}

function openQuickButtonsModal(item){
  if(sortQuickButtons(item)) saveActiveConfig();
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = `
    <div class="confirm-box" style="max-width:420px;">
      <h3 style="font-size:15px;margin:0 0 4px;">Quick buttons — ${item.label || 'Untitled'}</h3>
      <p style="font-size:11.5px;color:var(--muted);margin:0 0 12px;">These appear under this field in the technician app. Edit a number, drag to reorder, or remove it. No buttons means the field is type-only.</p>
      <div id="quickButtonsBody"></div>
      <div class="btn-row" style="margin-top:14px;">
        <button class="btn btn-primary" id="quickButtonsDone">Done</button>
      </div>
    </div>
  `;
  document.body.appendChild(overlay);

  function renderBody(){
    const body = document.getElementById('quickButtonsBody');
    if(!body) return;
    body.innerHTML = '';

    const list = document.createElement('div');
    list.style.display = 'flex';
    list.style.flexDirection = 'column';
    list.style.gap = '6px';
    list.style.marginBottom = '10px';

    if(!(item.buttons || []).length){
      const empty = document.createElement('div');
      empty.style.fontSize = '12.5px';
      empty.style.color = 'var(--muted)';
      empty.style.padding = '6px 0';
      empty.textContent = 'No buttons yet — this field is type-only.';
      list.appendChild(empty);
    }

    (item.buttons || []).forEach((val, idx)=>{
      const chip = document.createElement('div');
      chip.style.display = 'flex';
      chip.style.alignItems = 'center';
      chip.style.gap = '10px';
      chip.style.padding = '9px 10px';
      chip.style.borderRadius = '10px';
      chip.style.border = '1px solid var(--line)';
      chip.style.background = '#fff';

      const pal = btnPalette(val);
      chip.style.background = pal.fill;
      chip.style.borderColor = pal.border;

      const grip = document.createElement('span');
      grip.textContent = '\u2261';
      grip.title = 'Drag to reorder';
      grip.style.cssText = 'flex-shrink:0;font-size:20px;color:' + pal.text
        + ';opacity:0.6;padding:4px 10px 4px 4px;align-self:stretch;'
        + 'display:flex;align-items:center;';
      chip.appendChild(grip);

      const numInput = document.createElement('input');
      numInput.type = 'number';
      numInput.step = 'any';
      numInput.value = btnValue(val);
      numInput.style.flex = '1 1 auto';
      numInput.style.minWidth = '0';
      numInput.style.padding = '4px 6px';
      numInput.style.border = 'none';
      numInput.style.background = 'transparent';
      numInput.style.color = pal.text;
      numInput.style.fontSize = '13px';
      numInput.style.fontFamily = "'JetBrains Mono',monospace";
      numInput.style.fontWeight = '700';
      numInput.style.cursor = 'text';

      // Tapping the value selects it, so typing replaces it outright rather
      // than making you clear the old number first
      numInput.addEventListener('focus', ()=> numInput.select());
      numInput.addEventListener('click', ()=> numInput.select());

      numInput.addEventListener('change', ()=>{
        const parsed = parseFloat(numInput.value);
        if(isNaN(parsed)){
          numInput.value = btnValue(item.buttons[idx]);
          return;
        }
        const key = btnColorKey(item.buttons[idx]);
        item.buttons[idx] = key === 'blue' ? parsed : {v: parsed, c: key};
        // Back into its place by number (unless the order is their own)
        const moved = sortQuickButtons(item);
        markButtonsOwn(item); saveActiveConfig();
        if(moved) renderBody();
      });
      chip.appendChild(numInput);

      // Colour swatch — opens the palette for this button
      const swatch = document.createElement('button');
      swatch.type = 'button';
      swatch.title = 'Change color';
      swatch.style.cssText = 'width:26px;height:26px;flex-shrink:0;padding:0;border-radius:50%;'
        + 'border:2px solid rgba(0,0,0,0.18);cursor:pointer;background:' + pal.solid + ';';
      swatch.addEventListener('click', (e)=>{
        e.stopPropagation();
        openColorPicker(item, idx, renderBody);
      });
      chip.appendChild(swatch);

      const del = document.createElement('button');
      del.type = 'button';
      del.innerHTML = WEIR_BIN_SVG;   // the square bin here (Tyrus, Oct 2)
      del.setAttribute('aria-label', 'Remove this button');
      del.style.cssText = 'flex-shrink:0;width:32px;height:32px;padding:0;'
        + 'border:1px solid #EFC9BC;border-radius:8px;background:#fff;'
        + 'color:var(--rust);font-size:17px;line-height:1;cursor:pointer;'
        + 'display:flex;align-items:center;justify-content:center;';
      del.addEventListener('click', ()=>{
        item.buttons.splice(idx, 1);
        markButtonsOwn(item); saveActiveConfig();
        renderBody();
      });
      chip.appendChild(del);

      chip.dataset.reorderKey = String(idx);
      attachTouchReorder(grip, chip, list, '[data-reorder-key]', (keys)=>{
        const reordered = keys.map(k => item.buttons[parseInt(k, 10)]);
        item.buttons = reordered;
        // Their own order from now on: kept, not re-sorted by number
        item.buttonsOrdered = true;
        markButtonsOwn(item); saveActiveConfig();
        renderBody();
      });

      list.appendChild(chip);
    });
    body.appendChild(list);

    const addBtn = document.createElement('button');
    addBtn.type = 'button';
    addBtn.className = 'btn btn-ghost';
    addBtn.style.width = 'auto';
    addBtn.style.padding = '5px 10px';
    addBtn.style.fontSize = '12px';
    addBtn.textContent = '+ Add button';
    // One row: + Add button (and Sort) on the left, All colors on the far right
    const addRow = document.createElement('div');
    addRow.style.cssText = 'display:flex;align-items:center;gap:8px;flex-wrap:wrap;';
    addBtn.addEventListener('click', ()=>{
      if(!Array.isArray(item.buttons)) item.buttons = [];
      // In the colour chosen for this field, or for the whole body of water
      const c = newButtonColor(item);
      item.buttons.push(c === 'blue' ? 0 : {v: 0, c: c});
      markButtonsOwn(item); saveActiveConfig();
      renderBody();
      // Ready to type straight away: the new button's number is waiting with
      // its 0 selected, so typing replaces it
      const fields = body.querySelectorAll('input[type="number"]');
      const last = fields[fields.length - 1];
      if(last){ last.focus(); last.select(); }
    });
    addRow.appendChild(addBtn);
    body.appendChild(addRow);

    // Back to lowest-to-highest, once they've set an order of their own
    if(item.buttonsOrdered === true && (item.buttons || []).length > 1){
      const resort = document.createElement('button');
      resort.type = 'button';
      resort.className = 'btn btn-ghost';
      resort.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;margin-left:8px;';
      resort.textContent = 'Sort low to high';
      resort.title = 'Put these back in number order (and keep them that way)';
      resort.addEventListener('click', ()=>{
        delete item.buttonsOrdered;
        sortQuickButtons(item);
        markButtonsOwn(item); saveActiveConfig();
        renderBody();
      });
      addRow.appendChild(resort);
    }

    if((item.buttons || []).length){
      const allColors = document.createElement('button');
      allColors.type = 'button';
      allColors.className = 'btn btn-ghost';
      allColors.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;margin-left:auto;';
      allColors.textContent = 'All colors';
      allColors.title = 'Make every button in this list one color';
      allColors.addEventListener('click', async ()=>{
        const pick = await pickQuickColor('Color for every button here', false);
        if(!pick) return;
        colorAllButtons(item, pick.key);
        item.buttonColor = pick.key;          // new buttons here start in it too
        markButtonsOwn(item); saveActiveConfig();
        renderBody();
        showToast('All ' + (item.label || 'these') + ' buttons ' + QUICK_BUTTON_COLORS[pick.key].label.toLowerCase());
      });
      addRow.appendChild(allColors);
    }
  }

  renderBody();

  const cleanup = ()=>{
    document.body.removeChild(overlay);
    renderChemConfigLists();
  };
  overlay.querySelector('#quickButtonsDone').addEventListener('click', cleanup);
}

// Moves a chemical or dosage to a new spot in its list
function moveConfigItem(listKey, fromKey, toKey, placeBelow){
  const lists = activeConfigLists();
  const arr = lists[listKey];
  if(!arr) return;
  const from = arr.findIndex(i => i.key === fromKey);
  if(from === -1) return;
  const moved = arr.splice(from, 1)[0];
  let to = arr.findIndex(i => i.key === toKey);
  if(to === -1){ arr.splice(from, 0, moved); return; }
  if(placeBelow) to += 1;
  arr.splice(to, 0, moved);
  saveActiveConfig();
  renderChemConfigLists();
}

function makeConfigRow(item, listKey){
  // Column widths, so the ticks and Dosage rules sit in the same place on
  // every row and in both lists (Oct 2). Kept in here: this can run before a
  // line further down the page has been read.
  const CFG_COL_REQUIRED = 78, CFG_COL_HISTORY = 84, CFG_COL_RULES = 136;
  const card = document.createElement('div');
  card.style.padding = '12px 0';
  card.style.borderBottom = '1px solid var(--line)';
  card.dataset.reorderKey = item.key;

  card.addEventListener('dragstart', (e)=>{
    draggedConfigItem = {key: item.key, listKey};
    card.style.opacity = '0.4';
    e.dataTransfer.effectAllowed = 'move';
  });
  card.addEventListener('dragend', ()=>{
    card.style.opacity = '1';
    draggedConfigItem = null;
    document.querySelectorAll('#chemConfigChemicalsList > div, #chemConfigDosagesList > div')
      .forEach(d => { d.style.borderTop = ''; d.style.borderBottom = '1px solid var(--line)'; });
  });
  function dropBelow(e){
    const r = card.getBoundingClientRect();
    return (e.clientY - r.top) > r.height / 2;
  }
  card.addEventListener('dragover', (e)=>{
    e.preventDefault();
    if(!draggedConfigItem || draggedConfigItem.listKey !== listKey
       || draggedConfigItem.key === item.key) return;
    card.style.borderTop = '';
    card.style.borderBottom = '1px solid var(--line)';
    if(dropBelow(e)) card.style.borderBottom = '3px solid var(--gold)';
    else card.style.borderTop = '3px solid var(--gold)';
  });
  card.addEventListener('dragleave', ()=>{
    card.style.borderTop = '';
    card.style.borderBottom = '1px solid var(--line)';
  });
  card.addEventListener('drop', (e)=>{
    e.preventDefault();
    const below = dropBelow(e);
    card.style.borderTop = '';
    card.style.borderBottom = '1px solid var(--line)';
    if(draggedConfigItem && draggedConfigItem.listKey === listKey
       && draggedConfigItem.key !== item.key){
      moveConfigItem(listKey, draggedConfigItem.key, item.key, below);
    }
  });

  const row = document.createElement('div');
  row.className = 'fountain-row';

  const handle = document.createElement('span');
  handle.textContent = '\u2261';
  handle.title = 'Drag to reorder — this is the order techs see in the app';
  handle.style.cssText = 'color:var(--muted);font-size:18px;flex-shrink:0;padding:0 6px 0 2px;';
  row.appendChild(handle);

  const listContainer = document.getElementById(
    listKey === 'chemicals' ? 'chemConfigChemicalsList' : 'chemConfigDosagesList');
  if(listContainer){
    attachTouchReorder(handle, card, listContainer, '[data-reorder-key]', (keys)=>{
      const lists = activeConfigLists();
      if(!lists) return;
      const byKey = {};
      lists[listKey].forEach(i => { byKey[i.key] = i; });
      // Each item once, in the new order; anything not in it is kept at the end
      const used = new Set();
      const next = [];
      keys.forEach(k => { if(byKey[k] && !used.has(k)){ used.add(k); next.push(byKey[k]); } });
      lists[listKey].forEach(i => { if(!used.has(i.key)){ used.add(i.key); next.push(i); } });
      lists[listKey] = next;
      saveActiveConfig();
      renderChemConfigLists();
    });
  }

  const nameInput = document.createElement('input');
  nameInput.value = item.label;
  nameInput.placeholder = 'Name';
  nameInput.style.flex = '2';
  nameInput.addEventListener('input', ()=>{
    item.label = nameInput.value;
    saveActiveConfig();
  });
  const unitInput = document.createElement('input');
  unitInput.value = item.unit;
  unitInput.placeholder = 'Unit (e.g. ppm, oz)';
  unitInput.style.flex = '1';
  unitInput.addEventListener('input', ()=>{
    item.unit = unitInput.value;
    saveActiveConfig();
  });
  row.appendChild(nameInput);
  row.appendChild(unitInput);

  // Required — technicians can't move past this step until it's filled in.
  // Readings only: a dosage is what the water needed, so there is no sense in
  // forcing an amount when the right answer is often "nothing".
  if(listKey === 'chemicals'){
    const reqWrap = document.createElement('label');
    reqWrap.title = 'Technicians must fill this in before moving on';
    reqWrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex:0 0 ' + CFG_COL_REQUIRED + 'px;'
      + 'font-size:11.5px;color:var(--muted);cursor:pointer;white-space:nowrap;';
    const reqCb = document.createElement('input');
    reqCb.type = 'checkbox';
    reqCb.checked = !!item.required;
    reqCb.style.margin = '0';
    reqCb.addEventListener('change', ()=>{
      item.required = reqCb.checked;
      saveActiveConfig();
    });
    reqWrap.appendChild(reqCb);
    reqWrap.appendChild(document.createTextNode('Required'));
    row.appendChild(reqWrap);
  } else {
    // A dosage has no Required: an empty space the same width keeps its
    // In history tick in the same column as the readings' (Oct 2)
    const gap = document.createElement('span');
    gap.style.cssText = 'flex:0 0 ' + CFG_COL_REQUIRED + 'px;';
    row.appendChild(gap);
  }

  // In history: shown in the "Last 3 months" table on the app's visits.
  // Ticked to start; unticking hides the row there and deletes nothing (Oct 2)
  const histWrap = document.createElement('label');
  histWrap.title = 'Show this in the Last 3 months table on visits';
  histWrap.style.cssText = 'display:flex;align-items:center;gap:6px;flex:0 0 ' + CFG_COL_HISTORY + 'px;'
    + 'font-size:11.5px;color:var(--muted);cursor:pointer;white-space:nowrap;';
  const histCb = document.createElement('input');
  histCb.type = 'checkbox';
  histCb.checked = item.noHistory !== true;
  histCb.style.margin = '0';
  histCb.addEventListener('change', ()=>{
    if(histCb.checked) delete item.noHistory;
    else item.noHistory = true;
    saveActiveConfig();
  });
  histWrap.appendChild(histCb);
  histWrap.appendChild(document.createTextNode('In history'));
  row.appendChild(histWrap);

  // Chemicals can automatically fill a dosage based on the reading entered
  if(listKey === 'chemicals'){
    const rulesBtn = document.createElement('button');
    rulesBtn.type = 'button';
    rulesBtn.className = 'btn btn-ghost';
    const ruleCount = effectiveDoseRules(item, selectedChemConfigType).length;
    // One width with or without a count, so nothing beside it moves (Oct 2)
    rulesBtn.style.cssText = 'width:' + CFG_COL_RULES + 'px;flex:0 0 ' + CFG_COL_RULES + 'px;padding:6px 6px;font-size:11.5px;'
      + 'white-space:nowrap;justify-content:center;'
      + (ruleCount ? 'color:var(--ink);border-color:var(--teal-mid);font-weight:700;' : '');
    rulesBtn.textContent = ruleCount ? 'Dosage rules (' + ruleCount + ')' : 'Dosage rules';
    rulesBtn.addEventListener('click', ()=> openDoseRulesModal(item));
    row.appendChild(rulesBtn);
  } else {
    // ...and the same space where a reading has its Dosage rules
    const gap = document.createElement('span');
    gap.style.cssText = 'flex:0 0 ' + CFG_COL_RULES + 'px;';
    row.appendChild(gap);
  }

  const removeBtn = document.createElement('button');
  removeBtn.type = 'button';
  removeBtn.className = 'btn btn-ghost fountain-remove';
  removeBtn.textContent = '×';
  removeBtn.setAttribute('aria-label', 'Remove');
  removeBtn.addEventListener('click', async ()=>{
    const confirmed = await confirmDialog('Remove "' + (item.label || 'this item') + '"? Historical readings that already recorded it will keep their data, but it will no longer show up on new visits.');
    if(!confirmed) return;
    const lists = activeConfigLists();
    if(lists) lists[listKey] = lists[listKey].filter(i => i.key !== item.key);
    saveActiveConfig();
    renderChemConfigLists();
  });
  row.appendChild(removeBtn);
  card.appendChild(row);
  card.appendChild(makeButtonsEditor(item));
  return card;
}

// Copies one of the pool's lists onto spa and fountain
function applyPoolListToAllBodies(listKey){
  ['spa','fountain'].forEach(t=>{
    chemConfig[t][listKey] = cloneList(chemConfig.pool[listKey]);
  });
  saveActiveConfig();
}

function applyAllBodiesVisibility(){
  const onPool = selectedChemConfigType === 'pool';
  const a = document.getElementById('applyAllWrap');
  const b = document.getElementById('applyAllDoseWrap');
  if(a) a.style.display = onPool ? 'flex' : 'none';
  if(b) b.style.display = onPool ? 'flex' : 'none';
}

// What the spa and fountain lists were before the pool's were copied over
// them, so unticking can put them back rather than leaving the pool's copy
// stranded there.
function stashOwnLists(listKey){
  const stash = lsGet('chemConfigStash') || {};
  stash[listKey] = {
    spa: JSON.parse(JSON.stringify(chemConfig.spa[listKey] || [])),
    fountain: JSON.parse(JSON.stringify(chemConfig.fountain[listKey] || []))
  };
  lsSet('chemConfigStash', stash);
}

function restoreOwnLists(listKey){
  const stash = lsGet('chemConfigStash') || {};
  const saved = stash[listKey];
  if(!saved) return false;
  chemConfig.spa[listKey] = JSON.parse(JSON.stringify(saved.spa || []));
  chemConfig.fountain[listKey] = JSON.parse(JSON.stringify(saved.fountain || []));
  delete stash[listKey];
  lsSet('chemConfigStash', stash);
  storeChemConfig();
  return true;
}

function wireApplyAll(boxId, settingKey, listKey, label){
  document.getElementById(boxId).addEventListener('change', async (e)=>{
    if(!e.target.checked){
      appSettings[settingKey] = false;
      saveSettings();
      const restored = restoreOwnLists(listKey);
      renderChemConfigLists();
      showToast(restored
        ? 'Spa and fountain ' + label + ' put back the way they were'
        : 'Spa and fountains can set their own ' + label + ' again');
      return;
    }
    const ok = await confirmDialog(
      "Copy the pool's " + label + " to the spa and every body of water? Their own " + label +
      " will be set aside and put back if you untick this.",
      'Apply');
    if(!ok){ e.target.checked = false; return; }

    stashOwnLists(listKey);            // remember before overwriting
    appSettings[settingKey] = true;
    saveSettings();
    applyPoolListToAllBodies(listKey);
    renderChemConfigLists();
    showToast('Applied to all bodies of water');
  });
}

// A customer's setup is a copy of the company lists taken when it was made, so
// buttons later removed from the company lists stayed on every customised
// customer (Shock 2, 3, 4 and Chlorine tabs 0.25 kept turning up). Now each of
// their readings and dosages shows the company's buttons, unless that
// customer's buttons were changed for them (buttonsOwn). The same rule is in
// the app (followCompanyButtons), so both show the same buttons.
// Setups saved before this carry no mark. A set that differs from the
// company's and that no other customer has was set for them, and is kept; a
// set several customers share came from an old company list, and follows.
function followCompanyButtons(setup, company, everyone, markDecision){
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
        // Decided once; kept with the setup the next time it's saved, so it
        // doesn't change as other customers' setups are saved
        if(shared <= 1){ if(markDecision) item.buttonsOwn = true; return; }
      }
      if(markDecision) item.buttonsOwn = false;
      item.buttons = JSON.parse(JSON.stringify(theirs.buttons));
      if(theirs.buttonsOrdered === true) item.buttonsOrdered = true; else delete item.buttonsOrdered;
    });
  });
  return setup;
}

function customBaseType(bodyKey){
  return bodyKey === 'pool' ? 'pool' : (bodyKey === 'spa' ? 'spa' : 'fountain');
}

// Changed for this customer on Customer Customization: theirs from now on
function markButtonsOwn(item){
  if(item && selectedChemConfigType === 'custom') item.buttonsOwn = true;
}

function saveCustomerGroups(){
  lsSet('customerGroups', customerGroups);
}

function groupFor(customerId){
  return customerGroups.find(g => g && (g.customerIds || []).indexOf(customerId) !== -1) || null;
}

// Writes a group's setup onto everyone in it
function applyGroupToMembers(group){
  if(!group) return;
  (group.customerIds || []).forEach(id=>{
    customConfig[id] = JSON.parse(JSON.stringify(group.config || {}));
  });
  lsSet('customChemConfig', customConfig);
}

// Back to the company defaults
function clearSetupFor(customerId){
  if(customConfig[customerId]){
    delete customConfig[customerId];
    lsSet('customChemConfig', customConfig);
  }
}

function buildListPager(page, pages, total, go, wrapStyle){
  const pager = document.createElement('div');
  pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;flex-wrap:wrap;' + wrapStyle;
  const arrowCss = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';

  const prev = document.createElement('button');
  prev.type = 'button';
  prev.textContent = '\u2039';
  prev.style.cssText = arrowCss;
  prev.disabled = page === 1;
  if(prev.disabled) prev.style.opacity = '0.35';
  prev.addEventListener('click', ()=>{ if(page > 1) go(page - 1); });
  pager.appendChild(prev);

  for(let p = 1; p <= pages; p++){
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = p;
    b.dataset.listPage = String(p);
    b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;font-size:13px;font-weight:600;font-family:\'JetBrains Mono\',monospace;'
      + (p === page
        ? 'background:var(--teal-deep);color:var(--card);border:1px solid var(--teal-deep);'
        : 'background:var(--card);color:var(--ink);border:1px solid var(--line);');
    b.addEventListener('click', ()=> go(p));
    pager.appendChild(b);
  }

  const next = document.createElement('button');
  next.type = 'button';
  next.textContent = '\u203a';
  next.style.cssText = arrowCss;
  next.disabled = page === pages;
  if(next.disabled) next.style.opacity = '0.35';
  next.addEventListener('click', ()=>{ if(page < pages) go(page + 1); });
  pager.appendChild(next);

  const start = (page - 1) * CUSTOM_PER_PAGE;
  const info = document.createElement('div');
  info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
  info.textContent = 'Showing ' + (start + 1) + '\u2013' + Math.min(start + CUSTOM_PER_PAGE, total) + ' of ' + total;
  pager.appendChild(info);
  return pager;
}

function renderGroupList(){
  const wrap = document.getElementById('customGroupWrap');
  const box = document.getElementById('customGroupList');
  if(!wrap || !box) return;
  wrap.style.display = customerGroups.length ? 'block' : 'none';
  // The line above "Customers with a custom setup" is the last group's bottom
  // line, so it sits straight after it rather than a gap further down
  const existing = document.getElementById('customExistingWrap');
  if(existing) existing.style.marginTop = customerGroups.length ? '0' : '18px';
  box.innerHTML = '';
  const groupPages = Math.max(1, Math.ceil(customerGroups.length / CUSTOM_PER_PAGE));
  groupListPage = Math.min(groupPages, Math.max(1, groupListPage));
  const shownGroups = customerGroups.slice((groupListPage - 1) * CUSTOM_PER_PAGE,
                                           groupListPage * CUSTOM_PER_PAGE);
  shownGroups.forEach((g, gi)=>{
    const row = document.createElement('div');
    const last = gi === shownGroups.length - 1;
    const open = groupOpenId === g.id;
    // An open group's line moves below its list of customers
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;'
      + 'padding:12px 0;cursor:pointer;'
      + (last || open ? '' : 'border-bottom:1px solid var(--line);');
    row.className = 'press-row';
    row.title = open ? 'Close this group' : 'Open this group and its setup';
    const left = document.createElement('div');
    left.style.cssText = 'min-width:0;';
    const name = document.createElement('div');
    name.style.cssText = 'font-size:13.5px;font-weight:600;';
    name.textContent = g.name || 'Unnamed group';
    const who = document.createElement('div');
    who.style.cssText = 'font-size:11.5px;color:var(--muted);';
    const n = (g.customerIds || []).length;
    who.textContent = n + (n === 1 ? ' customer' : ' customers') + (open ? '  \u25b4' : '  \u25be');
    left.appendChild(name); left.appendChild(who);
    row.appendChild(left);

    const right = document.createElement('div');
    right.style.cssText = 'display:flex;gap:6px;flex-shrink:0;';
    const edit = document.createElement('button');
    edit.className = 'btn btn-ghost';
    edit.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;';
    edit.textContent = 'Customers';
    edit.addEventListener('click', (e)=>{ e.stopPropagation(); openGroupWindow(g); });
    right.appendChild(edit);

    const del = document.createElement('button');
    del.className = 'btn btn-ghost';
    del.style.cssText = 'width:auto;padding:5px 9px;font-size:14px;color:var(--muted);';
    del.textContent = '\u00d7';
    del.title = 'Remove this group';
    del.addEventListener('click', async (e)=>{
      e.stopPropagation();
      const sure = await confirmDialog('Remove the group "' + (g.name || 'Unnamed')
        + '"? Its customers go back to your default readings and dosages.', 'Remove');
      if(!sure) return;
      (g.customerIds || []).forEach(clearSetupFor);
      customerGroups = customerGroups.filter(x => x.id !== g.id);
      saveCustomerGroups();
      if(customGroupId === g.id) closeCustomSetup();
      renderGroupList();
      renderExistingCustomSetups();
      showToast('Group removed');
    });
    right.appendChild(del);
    row.appendChild(right);

    // Pressing the group opens its list of customers and its setup together;
    // pressing it again closes both
    row.addEventListener('click', ()=>{
      if(open){
        groupOpenId = null;
        if(customGroupId === g.id) closeCustomSetup();
        renderGroupList();
        return;
      }
      openGroupSetup(g);
    });
    box.appendChild(row);

    if(open){
      const panel = document.createElement('div');
      panel.style.cssText = 'padding:0 0 14px 14px;' + (last ? '' : 'border-bottom:1px solid var(--line);');
      const members = (g.customerIds || [])
        .map(id => customers.find(c => String(c.id) === String(id)))
        .filter(Boolean)
        .sort((a, b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)));
      if(!members.length){
        const none = document.createElement('div');
        none.style.cssText = 'font-size:12.5px;color:var(--muted);padding:4px 0;';
        none.textContent = 'No customers in this group yet.';
        panel.appendChild(none);
      }
      // Five even columns, lined up; a long name is cut short rather than
      // taking more room
      if(members.length){
        const grid = document.createElement('div');
        grid.style.cssText = 'display:grid;grid-template-columns:repeat(5, minmax(0, 1fr));column-gap:14px;row-gap:4px;';
        members.forEach(c=>{
          // A small × just left of the name takes them out of the group
          const cell = document.createElement('div');
          cell.style.cssText = 'display:flex;align-items:center;gap:5px;min-width:0;';
          const x = document.createElement('button');
          x.type = 'button';
          x.className = 'btn btn-ghost';
          x.style.cssText = 'width:18px;height:18px;min-width:18px;padding:0;flex-shrink:0;'
            + 'font-size:12px;color:var(--muted);border-radius:5px;';
          x.textContent = '\u00d7';
          x.title = 'Take ' + displayName(c.name) + ' out of this group';
          x.addEventListener('click', async (e)=>{
            e.stopPropagation();
            const sure = await confirmDialog('Take ' + displayName(c.name) + ' out of "' + (g.name || 'this group')
              + '"? They go back to your default readings and dosages.', 'Take out');
            if(!sure) return;
            // The same as taking them out in the Customers window
            clearSetupFor(c.id);
            g.customerIds = (g.customerIds || []).filter(id => String(id) !== String(c.id));
            saveCustomerGroups();
            renderGroupList();
            renderExistingCustomSetups();
            showToast(displayName(c.name) + ' taken out of ' + (g.name || 'the group'));
          });
          const name = document.createElement('span');
          name.style.cssText = 'font-size:12.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;min-width:0;';
          name.textContent = displayName(c.name);
          name.title = displayName(c.name);
          cell.appendChild(x);
          cell.appendChild(name);
          grid.appendChild(cell);
        });
        panel.appendChild(grid);
      }
      box.appendChild(panel);
    }
  });

  // The line above the page numbers closes off the last group, and the line
  // above "Customers with a custom setup" closes off the page numbers, with
  // the same room either side
  if(groupPages > 1){
    box.appendChild(buildListPager(groupListPage, groupPages, customerGroups.length,
      p => { groupListPage = p; renderGroupList(); },
      'padding:14px 0;border-top:1px solid var(--line);'));
  }
}

function openGroupWindow(group){
  editingGroupId = group ? group.id : null;
  groupPicked = new Set(group ? (group.customerIds || []) : []);
  document.getElementById('groupHeading').textContent = group ? 'Who is in this group' : 'A group of customers';
  document.getElementById('groupName').value = group ? (group.name || '') : '';
  document.getElementById('groupSearch').value = '';
  document.getElementById('groupError').style.display = 'none';
  renderGroupPickList('');
  document.getElementById('groupOverlay').style.display = 'flex';
  document.getElementById('groupName').focus();
}

function closeGroupWindow(){
  document.getElementById('groupOverlay').style.display = 'none';
  editingGroupId = null;
}

function renderGroupPickList(term){
  const box = document.getElementById('groupPickList');
  const warn = document.getElementById('groupWarning');
  if(!box) return;
  const needle = (term || '').trim().toLowerCase();
  const list = customers
    .filter(c => c && c.active !== false)
    .filter(c => !needle || (c.name || '').toLowerCase().indexOf(needle) !== -1)
    .slice(0, 200);

  box.innerHTML = '';
  if(!list.length){
    box.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:8px;">Nobody matches that.</div>';
  }
  list.forEach(c=>{
    const row = document.createElement('label');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:7px 6px;font-size:13.5px;cursor:pointer;';
    const box2 = document.createElement('input');
    box2.type = 'checkbox';
    box2.style.margin = '0';
    box2.checked = groupPicked.has(c.id);
    box2.addEventListener('change', ()=>{
      if(box2.checked) groupPicked.add(c.id); else groupPicked.delete(c.id);
      renderGroupWarning();
    });
    row.appendChild(box2);
    const name = document.createElement('span');
    nameWithAddress(name, c);
    row.appendChild(name);

    // Already somewhere else, or already set up their own way
    const inOther = customerGroups.find(g => g.id !== editingGroupId
      && (g.customerIds || []).indexOf(c.id) !== -1);
    if(inOther){
      const tag = document.createElement('span');
      tag.style.cssText = 'font-size:11px;color:var(--muted);margin-left:auto;';
      tag.textContent = 'in ' + (inOther.name || 'another group');
      row.appendChild(tag);
    }
    box.appendChild(row);
  });
  renderGroupWarning();
}

function renderGroupWarning(){
  const warn = document.getElementById('groupWarning');
  if(!warn) return;
  const own = Array.from(groupPicked).filter(id=>{
    const g = customerGroups.find(x => (x.customerIds || []).indexOf(id) !== -1);
    return customConfig[id] && (!g || g.id === editingGroupId) && !(g && g.id === editingGroupId);
  });
  const moving = Array.from(groupPicked).filter(id=>{
    const g = customerGroups.find(x => x.id !== editingGroupId && (x.customerIds || []).indexOf(id) !== -1);
    return !!g;
  });
  const lines = [];
  if(own.length) lines.push(own.length + (own.length === 1 ? ' customer has' : ' customers have')
    + ' their own setup, which the group will replace.');
  if(moving.length) lines.push(moving.length + (moving.length === 1 ? ' is' : ' are')
    + ' in another group and will be moved into this one.');
  warn.textContent = lines.join(' ');
  warn.style.display = lines.length ? 'block' : 'none';
}

function openGroupSetup(group){
  customGroupId = group.id;
  // This group's list opens, any other closes
  groupOpenId = group.id;
  if(typeof renderGroupList === 'function') renderGroupList();
  // The editor is written around one id, so the group uses its own. Every
  // change is copied onto the members as it is saved.
  customCustomerId = group.id;
  customBodyKey = 'pool';
  customWorking = null;
  customWorkingFor = null;
  const searchEl = document.getElementById('customCustSearch');
  if(searchEl) searchEl.value = 'Group: ' + (group.name || 'Unnamed');
  const clearEl = document.getElementById('customCustClear');
  if(clearEl) clearEl.style.display = 'flex';
  renderCustomBodies();
  renderChemConfigLists();
  showToast('Editing ' + (group.name || 'the group') + ' \u2014 changes apply to everyone in it');
}

function saveCustomConfig(){
  const ok = lsSet('customChemConfig', customConfig);
  const note = document.getElementById('customSaveNote');
  if(note){
    if(ok){
      // Read it straight back — a save that didn't land shouldn't claim it did
      const check = lsGet('customChemConfig') || {};
      const stored = customCustomerId && check[customCustomerId];
      note.style.color = 'var(--muted)';
      note.textContent = 'Saved at ' + new Date().toLocaleTimeString(undefined,
        {hour:'numeric', minute:'2-digit'})
        + (stored ? '' : ' — nothing to save yet');
    } else {
      note.style.color = 'var(--rust)';
      note.textContent = 'NOT SAVED — storage is full';
    }
  }
  // A group's setup belongs to everyone in it
  if(customGroupId){
    const group = customerGroups.find(g => g.id === customGroupId);
    if(group){
      group.config = JSON.parse(JSON.stringify(customConfig[customGroupId] || {}));
      saveCustomerGroups();
      applyGroupToMembers(group);
    }
  }
  if(typeof renderExistingCustomSetups === 'function') renderExistingCustomSetups();
  if(typeof renderGroupList === 'function') renderGroupList();
  return ok;
}

// Load one customer's custom setup into the editors above
function openCustomSetup(cust, bodies){
  // A customer's own setup: any open group closes
  if(groupOpenId !== null){
    groupOpenId = null;
    if(typeof renderGroupList === 'function') renderGroupList();
  }
  customGroupId = null;
  customCustomerId = cust.id;
  // Opens on the first body of water in their row, whichever were
  // customised (Oct 9: it opened on the first one with a setup of its own)
  customBodyKey = null;
  customWorking = null;
  customWorkingFor = null;

  const searchEl = document.getElementById('customCustSearch');
  if(searchEl) searchEl.value = displayName(cust.name);
  const clearEl = document.getElementById('customCustClear');
  if(clearEl) clearEl.style.display = 'flex';
  hideCustomCustSuggest();

  renderCustomBodies();
  takeCustomSnapshot();
  renderChemConfigLists();
  renderExistingCustomSetups();
  // Deliberately no scroll. Picking a customer from the list further down the
  // page used to throw you back to the top, so working through several in a row
  // meant scrolling down again every time.
}

function closeCustomSetup(){
  // A group's list is open only while its setup is
  if(groupOpenId !== null){
    groupOpenId = null;
    if(typeof renderGroupList === 'function') renderGroupList();
  }
  customGroupId = null;
  customCustomerId = null;
  customBodyKey = null;
  customWorking = null;
  customWorkingFor = null;
  customSnapshot = null;

  const searchEl = document.getElementById('customCustSearch');
  if(searchEl) searchEl.value = '';
  const clearEl = document.getElementById('customCustClear');
  if(clearEl) clearEl.style.display = 'none';
  const noteEl = document.getElementById('customSaveNote');
  if(noteEl) noteEl.textContent = '';
  hideCustomCustSuggest();

  renderCustomBodies();
  renderChemConfigLists();
  renderExistingCustomSetups();
}

function renderExistingCustomSetups(){
  const box = document.getElementById('customExistingList');
  const wrap = document.getElementById('customExistingWrap');
  if(!box || !wrap) return;

  const entries = [];
  // Anyone in a group uses the group's setup and is listed under the group
  const inAGroup = new Set();
  customerGroups.forEach(g => (g.customerIds || []).forEach(id => inAGroup.add(String(id))));
  Object.keys(customConfig).forEach(cid=>{
    if(inAGroup.has(String(cid))) return;
    const cust = customers.find(x => x.id === cid);
    if(!cust) return;
    const bodies = Object.keys(customConfig[cid] || {});
    if(bodies.length) entries.push({cust, bodies});
  });

  if(entries.length === 0){
    box.innerHTML = '<div style="font-size:12.5px;color:var(--muted);">Nobody has a custom setup — everyone uses the standard lists.</div>';
    return;
  }

  entries.sort((a,b)=> sortKeyName(a.cust.name).localeCompare(sortKeyName(b.cust.name)));
  box.innerHTML = '';
  const setupPages = Math.max(1, Math.ceil(entries.length / CUSTOM_PER_PAGE));
  customSetupPage = Math.min(setupPages, Math.max(1, customSetupPage));
  entries.slice((customSetupPage - 1) * CUSTOM_PER_PAGE, customSetupPage * CUSTOM_PER_PAGE)
    .forEach(({cust, bodies})=>{
    const isOpen = customCustomerId === cust.id;

    const row = document.createElement('div');
    row.className = 'press-row';     // pale teal under the pointer, like a group row
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:10px;padding:12px 0;border-bottom:1px solid var(--line);cursor:pointer;';

    // Anywhere on the row opens or closes this customer's setup, but it isn't
    // styled as a button — the name alone carries the visual cue.
    row.addEventListener('click', (e)=>{
      if(e.target.closest('button')) return;   // leave Remove alone
      if(customCustomerId === cust.id){
        closeCustomSetup();
        return;
      }
      openCustomSetup(cust, bodies);
    });

    const left = document.createElement('div');
    left.style.minWidth = '0';
    const names = bodies.map(k=>{
      if(k === 'pool') return 'Pool';
      if(k === 'spa') return 'Spa';
      const f = (cust.fountains || []).find(x => x.id === k);
      return f ? f.name : 'Extra';
    });
    left.innerHTML = '<div style="font-size:13.5px;font-weight:' + (isOpen ? '700' : '600')
      + ';color:var(--ink);">' + displayName(cust.name) + (isOpen ? ' \u2039' : '')
      + '</div><div style="font-size:11.5px;color:var(--muted);">' + names.join(', ') + '</div>';

    row.appendChild(left);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'btn btn-ghost';
    del.style.cssText = 'width:auto;flex-shrink:0;padding:5px 10px;font-size:11.5px;color:var(--rust);border-color:#EFC9BC;';
    del.textContent = 'Remove';
    del.addEventListener('click', async ()=>{
      const ok = await confirmDialog('Remove the custom setup for ' + cust.name +
        '? They will go back to the standard lists.');
      if(!ok) return;
      delete customConfig[cust.id];
      saveCustomConfig();
      renderExistingCustomSetups();
      renderChemConfigLists();
      showToast('Custom setup removed');
    });
    row.appendChild(del);
    box.appendChild(row);
  });

  // Under the last customer, whose own line sits above them
  if(setupPages > 1){
    box.appendChild(buildListPager(customSetupPage, setupPages, entries.length,
      p => { customSetupPage = p; renderExistingCustomSetups(); },
      'padding-top:14px;'));
  }
}

function bodiesForCustomer(cust){
  const out = [];
  if(cust.hasPool !== false) out.push({key:'pool', label:'Pool'});
  if(cust.hasSpa) out.push({key:'spa', label:'Spa'});
  (cust.fountains || []).forEach(f=>{
    if(f && f.name) out.push({key:f.id, label:f.name});
  });
  return out;
}

function activeConfigLists(){
  if(selectedChemConfigType === 'custom'){
    if(!customCustomerId || !customBodyKey) return null;

    const saved = customConfig[customCustomerId] && customConfig[customCustomerId][customBodyKey];
    if(saved) return followCompanyButtons(saved, chemConfig[customBaseType(customBodyKey)], lsGet('customChemConfig') || {}, true);

    // Not customised yet — hand back a copy of the default to edit
    const slot = customCustomerId + '|' + customBodyKey;
    if(customWorkingFor !== slot){
      const base = customBodyKey === 'pool' ? 'pool'
        : (customBodyKey === 'spa' ? 'spa' : 'fountain');
      customWorking = {
        chemicals: cloneList(chemConfig[base].chemicals),
        dosages: cloneList(chemConfig[base].dosages)
      };
      customWorkingFor = slot;
    }
    return customWorking;
  }
  return chemConfig[selectedChemConfigType];
}

function takeCustomSnapshot(){
  const lists = (customCustomerId && customBodyKey && customConfig[customCustomerId])
    ? customConfig[customCustomerId][customBodyKey] : null;
  customSnapshot = lists ? JSON.parse(JSON.stringify(lists)) : null;
}

// A customer's own order for their bodies of water, if they have one.
// Anything not listed keeps its usual place at the end, so adding a fountain
// later doesn't disappear.
function orderedBodiesFor(cust, bodies){
  const store = lsGet('customBodyOrder') || {};
  const saved = store[cust.id];
  if(!Array.isArray(saved) || !saved.length) return bodies;
  const out = [];
  saved.forEach(k=>{
    const found = bodies.find(b => b.key === k);
    if(found) out.push(found);
  });
  bodies.forEach(b => { if(!out.some(x => x.key === b.key)) out.push(b); });
  return out;
}

function renderCustomBodies(){
  const box = document.getElementById('customBodyList');
  const actions = document.getElementById('customActionRow');
  if(!box) return;
  box.innerHTML = '';

  const cust = customers.find(c => c.id === customCustomerId);
  if(!cust){
    box.style.display = 'none';
    if(actions) actions.style.display = 'none';
    return;
  }

  const bodies = bodiesForCustomer(cust);
  if(bodies.length === 0){
    box.style.display = 'block';
    box.innerHTML = emptyState('This customer has no pool, spa, or extra bodies of water set.');
    if(actions) actions.style.display = 'none';
    return;
  }

  // Nothing chosen yet: the first in the row, in this customer's own order
  if(!customBodyKey || !bodies.some(b => b.key === customBodyKey)){
    customBodyKey = orderedBodiesFor(cust, bodies)[0].key;
  }

  const label = document.createElement('div');
  label.style.cssText = "display:table;font-family:'JetBrains Mono',monospace;font-size:11.5px;font-weight:600;color:var(--ink);background:var(--teal-pale);text-transform:uppercase;letter-spacing:0.06em;padding:3px 8px;border-radius:6px;margin:14px 0 8px;";
  label.textContent = 'Body of water';
  box.appendChild(label);

  const hint = document.createElement('p');
  hint.style.cssText = 'font-size:11.5px;color:var(--muted);margin:-4px 0 8px;';
  hint.textContent = 'Drag to change the order this customer\u2019s bodies of water are serviced. The first one is where their visit opens.';
  box.appendChild(hint);

  const row = document.createElement('div');
  row.className = 'btn-row';
  row.style.flexWrap = 'wrap';

  const ordered = orderedBodiesFor(cust, bodies);

  ordered.forEach((b, i)=>{
    const chip = document.createElement('div');
    chip.dataset.reorderKey = b.key;
    chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;';

    const grip = document.createElement('span');
    grip.textContent = '\u2261';
    grip.title = 'Drag to reorder';
    grip.style.cssText = 'font-size:16px;color:var(--muted);padding:0 2px;cursor:grab;';
    attachTouchReorder(grip, chip, row, '[data-reorder-key]', (keys)=>{
      const store = lsGet('customBodyOrder') || {};
      store[cust.id] = keys;
      lsSet('customBodyOrder', store);
      renderCustomBodies();
      showToast('Service order saved for ' + displayName(cust.name));
    });
    chip.appendChild(grip);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = b.key === customBodyKey ? 'btn btn-primary' : 'btn btn-ghost';
    btn.style.cssText = 'width:auto;padding:8px 14px;font-size:13px;';
    btn.textContent = (i === 0 ? '1st \u00b7 ' : '') + b.label;
    btn.addEventListener('click', ()=>{
      customBodyKey = b.key;
      renderCustomBodies();
      takeCustomSnapshot();
      renderChemConfigLists();
    });
    chip.appendChild(btn);

    row.appendChild(chip);
  });
  box.appendChild(row);
  box.style.display = 'block';
  if(actions) actions.style.display = 'flex';
}

function hideCustomCustSuggest(){
  const s = document.getElementById('customCustSuggest');
  if(s){ s.style.display = 'none'; s.innerHTML = ''; }
}

function renderCustomCustSuggest(term){
  const box = document.getElementById('customCustSuggest');
  if(!box) return;
  const t = (term || '').trim().toLowerCase();

  // No list until something is typed
  if(!t){
    box.style.display = 'none';
    box.innerHTML = '';
    return;
  }

  const matches = customers
    .filter(c => c.active !== false)
    .filter(c => [c.name, c.address, c.phone, c.email]
      .filter(Boolean).join(' ').toLowerCase().includes(t))
    .slice()
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)))
    .slice(0, 10);

  box.innerHTML = '';
  if(matches.length === 0){
    box.innerHTML = '<div style="padding:10px 12px;font-size:13px;color:var(--muted);">No customers match that search.</div>';
    box.style.display = 'block';
    return;
  }
  matches.forEach(cust=>{
    const hasCustom = !!(customConfig[cust.id] && Object.keys(customConfig[cust.id]).length);
    const item = document.createElement('div');
    item.style.cssText = 'padding:10px 12px;font-size:13.5px;cursor:pointer;border-bottom:1px solid var(--line);';
    item.innerHTML = '<div style="font-weight:600;">' + displayName(cust.name) +
      (hasCustom ? ' <span style="background:var(--teal-mid);color:#fff;font-size:9px;font-weight:700;padding:2px 6px;border-radius:5px;vertical-align:middle;">CUSTOM</span>' : '') +
      '</div><div style="font-size:11.5px;color:var(--muted);">' + (cust.address || 'No address on file') + '</div>';
    item.addEventListener('mouseenter', ()=>{ item.style.background = 'var(--teal-pale)'; });
    item.addEventListener('mouseleave', ()=>{ item.style.background = '#fff'; });
    item.addEventListener('mousedown', (e)=>{
      e.preventDefault();
      customCustomerId = cust.id;
      customBodyKey = null;
          document.getElementById('customCustSearch').value = displayName(cust.name);
      document.getElementById('customCustClear').style.display = 'flex';
      hideCustomCustSuggest();
      renderCustomBodies();
      takeCustomSnapshot();
      renderChemConfigLists();
    });
    box.appendChild(item);
  });
  box.style.display = 'block';
}

// A technician's own photo requirements: which step, for which body of water.
// Kept on their profile, which is what the phones already read.
function photoRuleFor(tech, step, bodyKey){
  const rules = tech && tech.photoRules;
  return !!(rules && rules[step] && rules[step][bodyKey] === true);
}

function photoEveryone(){
  const saved = lsGet('photoEveryone');
  return saved && typeof saved === 'object' ? saved : JSON.parse(JSON.stringify(PHOTO_EVERYONE_START));
}

function photoEveryoneOn(step, key){
  const all = photoEveryone();
  // Skipping a service or job needs a photo and note unless the office turned it off
  if(step === 'skipjob') return !(all.skipjob && all.skipjob.skipjob === false);
  return !!(all[step] && all[step][key] === true);
}

// After photo starts on for everyone — Optional, and required at the pool
// (Oct 3; just the pool since Oct 13). Given once per company, only after a sync has
// brought the company's own settings here, and marked with a company-wide
// flag that syncs everywhere: after that it's never put back, so whatever is
// set on the Photo requirements tab stays, through every update.
function seedAfterPhotoDefaults(state){
  if(lsGet('photoDefaultsSeeded') === true) return;
  // Oct 13: only ever for a company that has never had photo requirements.
  // A computer missing the flag (new browser, cleared or restored data) gave
  // the defaults again on Oct 8, ticking the after photo back on at the spa
  // and extras over what the office had set. If the company already has
  // photo requirements, here or on the server, they're left exactly as they are.
  let onServer = false;
  try{
    const known = (state && state.records && state.records.known) || {};
    onServer = !!(known[syncRecordKey('setup', 'photoEveryone')] || known[syncRecordKey('setup', 'photoDefaultsSeeded')]);
  }catch(e){ weirProblem('seedAfterPhotoDefaults', e); }
  if(onServer || lsGet('photoEveryone') != null) return;
  const all = photoEveryone();
  // Required at the pool only (Oct 13; it was pool, spa and extras)
  all.after = Object.assign({}, all.after || {}, {optional: true, pool: true});
  lsSet('photoEveryone', all);
  lsSet('photoDefaultsSeeded', true);
  try{ if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange(); }catch(e){ weirProblem('seedAfterPhotoDefaults', e); }
  try{ const c = document.getElementById('photoRequireCard'); if(c && c.offsetParent) renderPhotoRequirements(); }catch(e){ weirProblem('seedAfterPhotoDefaults', e); }
}

function setPhotoEveryone(step, key, on){
  const all = photoEveryone();
  all[step] = all[step] || {};
  if(step === 'skipjob') all[step][key] = !!on;      // on by default, so "off" is written down
  else if(on) all[step][key] = true; else delete all[step][key];
  lsSet('photoEveryone', all);
}

// Optional, per technician per row: they see the photo and may walk past it.
// A tick on a body of water makes it required there, whatever this says.
function photoOptionalFor(tech, step){
  return !!(tech && tech.photoOptional && tech.photoOptional[step] === true);
}

function setPhotoOptional(tech, step, on){
  if(!tech) return;
  tech.photoOptional = tech.photoOptional || {};
  if(on) tech.photoOptional[step] = true;
  else delete tech.photoOptional[step];
}

// The rows used to carry their own Off / Optional / Required. Those buttons are
// gone, so anything still set that way is handed to the technicians: Required
// becomes everyone ticked on every body of water in the row, Optional becomes
// everyone on Optional. Then the row goes back to off, so nothing is applied
// twice. Safe to run any number of times.
function movePhotoDefaultsToTechnicians(){
  const all = photoDefaults();
  const steps = Object.keys(all).filter(k => all[k] === 'required' || all[k] === 'optional');
  if(!steps.length || !technicians.length) return false;
  const tasks = photoTasks();
  steps.forEach(step=>{
    const task = tasks.find(t => t.id === step);
    const bodies = task ? task.bodies : {pool: true, spa: true, fountain: true};
    // Required becomes Everyone, so technicians added later are covered too.
    // Optional starts off under the new buttons, so it is not carried.
    if(all[step] === 'required'){
      if(step === 'gate' || step === 'skip') setPhotoEveryone(step, step, true);
      else PHOTO_BODIES.forEach(([k])=>{ if(bodies[k]) setPhotoEveryone(step, k, true); });
    }
    all[step] = 'off';
  });
  lsSet('photoDefaults', all);
  return true;
}

// Optional was switched on for whole rows when these buttons first arrived.
// It starts off: cleared once, and never again.
function clearFirstOptionals(){
  if(lsGet('photoOptionalCleared')) return;
  let changed = false;
  technicians.forEach(t=>{ if(t && t.photoOptional){ delete t.photoOptional; changed = true; } });
  lsSet('photoOptionalCleared', true);
  if(changed) saveTechnicians();
}

function photoDefaults(){
  return lsGet('photoDefaults') || {};
}

function photoDefaultFor(step){
  const saved = photoDefaults()[step];
  return PHOTO_STATES.indexOf(saved) !== -1 ? saved : 'off';
}

function setPhotoDefault(step, state){
  const all = photoDefaults();
  all[step] = state;
  lsSet('photoDefaults', all);
}

function setPhotoRule(tech, step, bodyKey, on){
  if(!tech) return;
  tech.photoRules = tech.photoRules || {};
  tech.photoRules[step] = tech.photoRules[step] || {};
  tech.photoRules[step][bodyKey] = !!on;
}

// The requirement lives on each body's own setup, which is what the phones read
function photoBodyConfig(key){
  if(!chemConfig[key]) chemConfig[key] = {chemicals: [], dosages: []};
  return chemConfig[key];
}

// Every row on the Photo requirements tab: the two built-in ones, then any
// photos the company added themselves.
function photoTasks(){
  const seen = {};
  PHOTO_BODIES.forEach(([key])=>{
    (photoBodyConfig(key).customPhotos || []).forEach(item=>{
      if(!item || !item.id) return;
      const at = seen[item.id] || (seen[item.id] = {
        id: item.id, label: item.label || '', when: item.when || {}, bodies: {}, customerIds: []
      });
      at.label = item.label || at.label;
      if(Array.isArray(item.customerIds) && item.customerIds.length) at.customerIds = item.customerIds.slice();
      at.when = item.when || at.when;
      at.bodies[key] = true;
    });
  });
  return Object.keys(seen).map(id => seen[id]);
}

// Kept on each body's own setup, which is what the phones read
function savePhotoTask(task){
  PHOTO_BODIES.forEach(([key])=>{
    const cfg = photoBodyConfig(key);
    cfg.customPhotos = (cfg.customPhotos || []).filter(p => p && p.id !== task.id);
    if(task.bodies[key]){
      const item = {id: task.id, label: task.label, when: task.when, required: true};
      // Only these customers; none means everyone
      if(Array.isArray(task.customerIds) && task.customerIds.length) item.customerIds = task.customerIds.slice();
      cfg.customPhotos.push(item);
    }
  });
  saveChemConfig();
}

function removePhotoTask(id){
  PHOTO_BODIES.forEach(([key])=>{
    const cfg = photoBodyConfig(key);
    cfg.customPhotos = (cfg.customPhotos || []).filter(p => p && p.id !== id);
  });
  technicians.forEach(t=>{ if(t.photoRules) delete t.photoRules[id]; });
  saveChemConfig();
  saveTechnicians();
}

// Who each row applies to, with a row at the top that ticks everybody at once
function photoTechnicianList(step, bodies){
  const box = document.createElement('div');
  // Held to a comfortable width and centred, so names and ticks sit near each
  // other instead of at opposite edges of a wide screen
  box.dataset.techList = 'true';
  box.style.cssText = 'margin:12px auto 0;max-width:460px;cursor:default;';
  if(!technicians.length){
    box.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:6px 0;">'
      + 'No technicians yet. Add one on the Technicians tab.</div>';
    return box;
  }
  // The gate and the skip rule are one each per person; the rest are per body
  const single = step === 'gate' || step === 'skip' || step === 'skipjob' || step === 'video' || step === 'saltcell';
  const columns = single
    ? [[step, '']]
    : PHOTO_BODIES.filter(([key]) => bodies[key]);
  // Skipping has its own rules on the phone, so it has no Optional; a video
  // is only ever optional, so its tick is all there is
  // After photo is always shown now, so it has no Optional button (Oct 3)
  // Skip has Optional too (Oct 3): the photo-and-note window, nothing in it needed
  const offersOptional = step !== 'video' && step !== 'after' && step !== 'saltcell' && step !== 'skipjob';   // it's the button or nothing

  // Always the technician as they are in the list right now. A sync replaces
  // the whole list with fresh objects, so the one captured when this was drawn
  // can be an orphan: writing to it changed nothing that gets saved.
  const live = t => technicians.find(x => x && String(x.id) === String(t.id)) || t;

  // A person's own tick, and Everyone's, which covers them too
  const ownTick = (t, key)=>{
    const cur = live(t);
    return step === 'gate' ? cur.requireGatePhoto === true
      : step === 'saltcell' ? cur.requireSaltCellPhoto === true
      : step === 'skip' ? cur.requireSkipProof === true
      : step === 'skipjob' ? cur.requireSkipJobProof === true
      : step === 'video' ? cur.allowVideo === true
      : photoRuleFor(cur, step, key) === true;
  };
  const setOwnTick = (t, key, on)=>{
    const cur = live(t);
    if(step === 'gate') cur.requireGatePhoto = on;
    else if(step === 'saltcell') cur.requireSaltCellPhoto = on;
    else if(step === 'skip') cur.requireSkipProof = on;
    else if(step === 'skipjob') cur.requireSkipJobProof = on;
    else if(step === 'video') cur.allowVideo = on;
    else setPhotoRule(cur, step, key, on);
  };
  const everyoneKey = key => single ? step : key;
  const tickFor = (t, key)=> ownTick(t, key) || photoEveryoneOn(step, everyoneKey(key));
  const optionalFor = t => photoOptionalFor(live(t), step) || photoEveryoneOn(step, 'optional');

  // Kept so a press updates what changed without rebuilding the list under
  // the pointer: rebuilding mid-click is what made a tick need two
  const everyoneBoxes = {};
  const ownBoxes = [];
  const optionalButtons = [];      // {t, btn}; t is null for Everyone
  const paintOptional = (btn, on)=>{
    btn.classList.toggle('btn-primary', on);
    btn.classList.toggle('btn-ghost', !on);
    btn.setAttribute('aria-pressed', on ? 'true' : 'false');
  };
  const refresh = ()=>{
    Object.keys(everyoneBoxes).forEach(key=>{
      everyoneBoxes[key].checked = photoEveryoneOn(step, everyoneKey(key));
    });
    ownBoxes.forEach(entry => { entry.box.checked = tickFor(entry.t, entry.key); });
    optionalButtons.forEach(({t, btn}) =>
      paintOptional(btn, t ? optionalFor(t) : photoEveryoneOn(step, 'optional')));
    updatePhotoRowCounts();
  };

  // One fixed-width slot for Optional, then one per tick, the same on every
  // line, so the buttons and boxes stand in straight columns
  const SLOT = 'width:52px;flex:0 0 52px;display:flex;justify-content:center;';
  const OPT_SLOT = 'width:84px;flex:0 0 84px;display:flex;justify-content:center;';
  const line = (nameEl, fill)=>{
    const row = document.createElement('div');
    row.className = 'press-row';     // pale teal under the pointer, like every list on the site
    row.style.cssText = 'display:flex;align-items:center;gap:12px;padding:7px 0;border-top:1px solid var(--line);';
    nameEl.style.flex = '1';
    nameEl.style.minWidth = '0';
    row.appendChild(nameEl);
    const right = document.createElement('div');
    right.style.cssText = 'display:flex;align-items:center;gap:14px;flex-shrink:0;';
    fill(right);
    row.appendChild(right);
    return row;
  };

  const optionalButton = (t)=>{
    const slot = document.createElement('div');
    slot.style.cssText = OPT_SLOT;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-ghost';
    btn.style.cssText = 'width:auto;padding:4px 10px;font-size:11.5px;';
    btn.textContent = 'Optional';
    btn.title = 'They see this photo and may take it. A tick on a body of water makes it required there.';
    paintOptional(btn, t ? optionalFor(t) : photoEveryoneOn(step, 'optional'));
    btn.addEventListener('click', (e)=>{
      e.stopPropagation();
      if(!t){
        setPhotoEveryone(step, 'optional', !photoEveryoneOn(step, 'optional'));
      } else if(photoEveryoneOn(step, 'optional')){
        // Turning one person off while Everyone is on: Everyone goes off and
        // everybody else keeps it as their own
        setPhotoEveryone(step, 'optional', false);
        technicians.forEach(x => setPhotoOptional(live(x), step, String(x.id) !== String(t.id)));
      } else {
        setPhotoOptional(live(t), step, !photoOptionalFor(live(t), step));
      }
      saveTechnicians();
      refresh();
    });
    slot.appendChild(btn);
    optionalButtons.push({t: t, btn: btn});
    return slot;
  };

  // Headings over the ticks
  const header = document.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;gap:12px;font-size:11.5px;color:var(--muted);padding:0 0 6px;';
  const spacer = document.createElement('div');
  spacer.style.flex = '1';
  header.appendChild(spacer);
  const heads = document.createElement('div');
  heads.style.cssText = 'display:flex;align-items:center;gap:14px;flex-shrink:0;';
  if(offersOptional){
    const h = document.createElement('span');
    h.style.cssText = OPT_SLOT;
    heads.appendChild(h);
  }
  columns.forEach(([, shown])=>{
    const h = document.createElement('span');
    h.style.cssText = SLOT;
    h.textContent = shown;
    heads.appendChild(h);
  });
  header.appendChild(heads);
  box.appendChild(header);

  // Everyone: a setting of its own, which covers technicians added later
  const allName = document.createElement('div');
  allName.style.cssText = 'font-size:13.5px;font-weight:600;';
  allName.textContent = 'Everyone';
  box.appendChild(line(allName, right=>{
    if(offersOptional) right.appendChild(optionalButton(null));
    columns.forEach(([key])=>{
      const wrap = document.createElement('label');
      wrap.style.cssText = SLOT + 'cursor:pointer;';
      const box2 = document.createElement('input');
      box2.type = 'checkbox';
      box2.style.margin = '0';
      box2.checked = photoEveryoneOn(step, everyoneKey(key));
      everyoneBoxes[key] = box2;
      box2.addEventListener('change', ()=>{
        setPhotoEveryone(step, everyoneKey(key), box2.checked);
        refresh();
      });
      wrap.appendChild(box2);
      right.appendChild(wrap);
    });
  }));

  technicians.forEach(t=>{
    const who = document.createElement('div');
    who.style.cssText = 'font-size:13.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    who.textContent = t.name || 'Unnamed';
    box.appendChild(line(who, right=>{
      if(offersOptional) right.appendChild(optionalButton(t));
      columns.forEach(([key])=>{
        const wrap = document.createElement('label');
        wrap.style.cssText = SLOT + 'cursor:pointer;';
        const box3 = document.createElement('input');
        box3.type = 'checkbox';
        box3.style.margin = '0';
        box3.checked = tickFor(t, key);
        ownBoxes.push({t: t, key: key, box: box3});
        box3.addEventListener('change', ()=>{
          if(!box3.checked && photoEveryoneOn(step, everyoneKey(key))){
            // Unticking one person while Everyone is on: Everyone goes off and
            // everybody else keeps the tick as their own
            setPhotoEveryone(step, everyoneKey(key), false);
            technicians.forEach(x => setOwnTick(x, key, String(x.id) !== String(t.id)));
          } else {
            setOwnTick(t, key, box3.checked);
          }
          saveTechnicians();
          refresh();
        });
        wrap.appendChild(box3);
        right.appendChild(wrap);
      });
    }));
  });
  return box;
}

// "2 must · 1 optional", read as a sentence. Anyone ticked counts as must,
// even if their Optional is also on.
function photoRowCountText(step, bodies){
  if(step === 'video'){
    const can = technicians.filter(t => t.allowVideo === true || photoEveryoneOn('video', 'video')).length;
    return can ? can + (can === 1 ? ' technician can' : ' technicians can') : 'Nobody yet';
  }
  const must = technicians.filter(t=>
    step === 'gate' ? (t.requireGatePhoto === true || photoEveryoneOn('gate', 'gate'))
    : step === 'saltcell' ? (t.requireSaltCellPhoto === true || photoEveryoneOn('saltcell', 'saltcell'))
    : step === 'skip' ? (t.requireSkipProof === true || photoEveryoneOn('skip', 'skip'))
    : step === 'skipjob' ? (t.requireSkipJobProof === true || photoEveryoneOn('skipjob', 'skipjob'))
    : PHOTO_BODIES.some(([k]) => bodies[k] && (photoRuleFor(t, step, k) || photoEveryoneOn(step, k)))
  );
  const optional = technicians.filter(t => must.indexOf(t) === -1
    && (photoOptionalFor(t, step) || photoEveryoneOn(step, 'optional'))).length;
  const parts = [];
  if(must.length) parts.push(must.length + (must.length === 1 ? ' technician must' : ' technicians must'));
  if(optional) parts.push(optional + ' optional');
  return parts.length ? parts.join(' \u00b7 ') : 'Nobody yet';
}

// The count beside each requirement, written into rows already on screen
function updatePhotoRowCounts(){
  const tasks = photoTasks();
  document.querySelectorAll('#photoRequireRows [data-photo-step]').forEach(el=>{
    const step = el.dataset.photoStep;
    const task = tasks.find(t => t.id === step);
    const bodies = task ? task.bodies : {pool: true, spa: true, fountain: true};
    el.textContent = photoRowCountText(step, bodies)
      + (photoStepOpen === step ? '  \u25b4' : '  \u25be');
  });
}

function renderPhotoRequirements(){
  const card = document.getElementById('photoRequireCard');
  const rows = document.getElementById('photoRequireRows');
  if(!card || !rows) return;
  movePhotoDefaultsToTechnicians();

  // Nothing here depends on Settings any more: the photo steps always exist,
  // and this tab is the only thing that decides who must take what.
  const built = [
    // Short videos, never required: a tick lets that technician take them.
    // At the top (Oct 1).
    {step: 'video', label: 'Video', off: false,
     note: 'Optional, up to 3 videos of 15 seconds each per visit. Seen by the office only, never sent to the customer. Videos delete themselves after 7 days to save storage. Videos can be downloaded in the Reports tab.',
     bodies: {}, oneTick: true},
    {step: 'before', label: 'Before photo', off: false, why: '',
     bodies: {pool: true, spa: true, fountain: true}},
    {step: 'after', label: 'After photo', off: false, why: '',
     bodies: {pool: true, spa: true, fountain: true}},
    // One photo for the whole visit, so its list is a single tick per person
    {step: 'gate', label: 'Closed gate photo', off: false, why: '',
     bodies: {}, oneTick: true},
    // Pressing Salt cell cleaned opens the camera (Oct 22); one per visit
    {step: 'saltcell', label: 'Salt cell clean photo', off: false, why: '',
     note: 'When Salt cell cleaned is pressed, the technician has to take a photo of the cell before the button turns on. Only for customers with a salt cell.',
     bodies: {}, oneTick: true},
    // Not a photo step of its own: what a technician must do before skipping
    {step: 'skip', label: 'Skip body of water photo and note', off: false,
     why: '', bodies: {}, oneTick: true},
    // Skip service / Skip job on the Today list. On for everyone to start with.
    {step: 'skipjob', label: 'Skip service / job photo and note', off: false,
     note: 'When Skip service or Skip job is pressed on the Today list, the technician has to take a photo and write a note before it can be skipped.',
     why: '', bodies: {}, oneTick: true}
  ];
  const own = photoTasks().map(task => ({
    step: task.id, label: task.label || 'Untitled photo', off: false, task: task, bodies: task.bodies
  }));

  rows.innerHTML = '';
  built.concat(own).forEach(entry=>{
    const block = document.createElement('div');
    // A little more room around each requirement, so the rows are easier to
    // press and read as separate things
    block.style.cssText = 'padding:13px 0;border-bottom:1px solid var(--line);'
      + (entry.off ? 'opacity:0.45;' : '');

    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:16px;'
      + 'flex-wrap:wrap;padding:4px 0;';

    const left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0;';
    const name = document.createElement('div');
    name.style.cssText = 'font-size:14px;font-weight:600;color:var(--ink);'
      + (entry.task ? 'cursor:pointer;' : '');
    name.textContent = entry.label;
    if(entry.task){
      name.title = 'Change this photo';
      name.dataset.keepsClick = 'name';
      name.style.textDecoration = 'underline';
      name.style.textDecorationStyle = 'dotted';
      name.addEventListener('click', ()=> openPhotoTask(entry.task));
    }
    left.appendChild(name);

    // Photos the company added can be changed from a button as well as the name
    if(entry.task){
      const edit = document.createElement('button');
      edit.type = 'button';
      edit.className = 'btn btn-ghost';
      edit.textContent = 'Edit';
      edit.title = 'Change this photo';
      edit.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;';
      edit.dataset.keepsClick = 'edit';
      edit.addEventListener('click', ()=> openPhotoTask(entry.task));
      left.appendChild(edit);
    }

    // Only photos the company added can be taken away
    if(entry.task){
      const x = document.createElement('button');
      x.className = 'btn btn-ghost fountain-remove';   // the red × in a red square, like the rest
      x.textContent = '\u00d7';
      x.title = 'Remove this photo';
      // The same red style, a size down to suit the row
      x.style.cssText = 'width:24px;height:26px;font-size:13px;border-radius:7px;';
      x.dataset.keepsClick = 'remove';
      x.addEventListener('click', async ()=>{
        const sure = await confirmDialog('Remove "' + escapeSyncText(entry.label)
          + '"? Technicians will no longer be asked for it.', 'Remove');
        if(!sure) return;
        if(photoStepOpen === entry.step) photoStepOpen = null;
        removePhotoTask(entry.task.id);
        renderPhotoRequirements();
        showToast('Removed');
      });
      left.appendChild(x);
    }
    head.appendChild(left);


    const open = document.createElement('span');
    open.dataset.photoStep = entry.step;
    open.style.cssText = 'font-size:12.5px;color:var(--muted);flex-shrink:0;';
    open.textContent = photoRowCountText(entry.step, entry.bodies)
      + (photoStepOpen === entry.step ? '  \u25b4' : '  \u25be');
    head.appendChild(open);

    // The whole band between the lines is the press, not just where the words
    // sit, so a thumb anywhere in the row opens that row's technicians
    if(!entry.off){
      if(photoStepOpen !== entry.step) block.className = 'press-row';
      block.style.cursor = 'pointer';
      block.style.userSelect = 'none';
      block.style.webkitUserSelect = 'none';
      block.addEventListener('mousedown', e=>{
        if(!e.target.closest('[data-keeps-click]') && !e.target.closest('[data-tech-list]')){
          e.preventDefault();
        }
      });
      block.title = photoStepOpen === entry.step ? 'Hide the technicians' : 'Choose who this applies to';
      block.addEventListener('click', (e)=>{
        // Unless it was the name, the X, or the technicians underneath
        if(e.target.closest('[data-keeps-click]')) return;
        if(e.target.closest('[data-tech-list]')) return;
        photoStepOpen = photoStepOpen === entry.step ? null : entry.step;
        renderPhotoRequirements();
      });
    }
    block.appendChild(head);

    if(entry.task){
      const when = [];
      if(entry.task.when && entry.task.when.before) when.push('before readings');
      if(entry.task.when && entry.task.when.after) when.push('after readings');
      const bodies = PHOTO_BODIES.filter(([k]) => entry.bodies[k]).map(([, shown]) => shown);
      const sub = document.createElement('div');
      sub.style.cssText = 'font-size:11.5px;color:var(--muted);margin-top:3px;';
      const forWho = (entry.task.customerIds || []).length;
      sub.textContent = (when.length ? when.join(' and ') : 'no step chosen')
        + ' \u00b7 ' + (bodies.length ? bodies.join(', ') : 'no body of water chosen')
        + ' \u00b7 ' + (forWho ? forWho + (forWho === 1 ? ' customer' : ' customers') : 'all customers');
      block.appendChild(sub);
    }

    if(photoStepOpen === entry.step && !entry.off){
      // The row's note, inside it once it's open, above who it applies to
      if(entry.note){
        const note = document.createElement('div');
        note.style.cssText = 'margin:10px auto 0;max-width:460px;font-size:12px;color:var(--muted);line-height:1.5;'
          + 'padding:9px 12px;border-radius:10px;background:var(--teal-pale, #E4F1EF);';
        note.textContent = entry.note;
        block.appendChild(note);
      }
      block.appendChild(photoTechnicianList(entry.step, entry.bodies));
    }

    rows.appendChild(block);

    if(entry.off){
      const note = document.createElement('p');
      note.style.cssText = 'font-size:11.5px;color:var(--rust);margin:4px 0 0;';
      note.textContent = entry.why;
      rows.appendChild(note);
    }
  });


}

function renderPhotoTaskCustomers(){
  const box = document.getElementById('photoTaskCustList');
  const count = document.getElementById('photoTaskCustCount');
  if(!box) return;
  if(count) count.textContent = photoTaskCustomers.size ? photoTaskCustomers.size + ' chosen' : 'All customers';
  const term = (document.getElementById('photoTaskCustSearch').value || '').trim().toLowerCase();
  const list = customers.filter(c => c.active !== false)
    .filter(c => !term || (c.name || '').toLowerCase().includes(term) || (c.address || '').toLowerCase().includes(term))
    .sort((a, b) => sortKeyName(a.name).localeCompare(sortKeyName(b.name)));
  box.innerHTML = '';
  if(!list.length){
    box.innerHTML = '<div style="font-size:12.5px;color:var(--muted);padding:8px 0;">No customer matches that search.</div>';
    return;
  }
  list.forEach((c, i)=>{
    const row = document.createElement('label');
    row.className = 'pick-row press-row';
    if(i === list.length - 1) row.style.borderBottom = 'none';
    const tick = document.createElement('input');
    tick.type = 'checkbox';
    tick.style.margin = '0';
    tick.checked = photoTaskCustomers.has(c.id);
    tick.addEventListener('change', ()=>{
      if(tick.checked) photoTaskCustomers.add(c.id); else photoTaskCustomers.delete(c.id);
      if(count) count.textContent = photoTaskCustomers.size ? photoTaskCustomers.size + ' chosen' : 'All customers';
    });
    const nm = document.createElement('span');
    nameWithAddress(nm, c);
    row.appendChild(tick); row.appendChild(nm);
    box.appendChild(row);
  });
}

function openPhotoTask(task){
  photoTaskEditing = task || null;
  document.getElementById('photoTaskHeading').textContent = task ? 'Change this photo' : 'A photo of your own';
  document.getElementById('photoTaskLabel').value = task ? (task.label || '') : '';
  document.getElementById('photoTaskBefore').checked = !!(task && task.when && task.when.before);
  document.getElementById('photoTaskAfter').checked = task ? !!(task.when && task.when.after) : true;
  document.getElementById('photoTaskPool').checked = task ? !!task.bodies.pool : true;
  document.getElementById('photoTaskSpa').checked = task ? !!task.bodies.spa : false;
  document.getElementById('photoTaskExtra').checked = task ? !!task.bodies.fountain : false;
  photoTaskCustomers.clear();
  ((task && task.customerIds) || []).forEach(id => photoTaskCustomers.add(id));
  document.getElementById('photoTaskCustSearch').value = '';
  renderPhotoTaskCustomers();
  const err = document.getElementById('photoTaskError');
  err.style.display = 'none';
  document.getElementById('photoTaskOverlay').style.display = 'flex';
  document.getElementById('photoTaskLabel').focus();
}

function closePhotoTask(){
  document.getElementById('photoTaskOverlay').style.display = 'none';
  photoTaskEditing = null;
}

// Switches the Readings and Dosages screen between its two roles: the default
// lists every customer inherits, and one customer's own setup.
function applyChemConfigMode(customerMode){
  const heading = document.getElementById('chemConfigHeading');
  const seg = document.getElementById('chemConfigTypeControl');
  const desc = document.getElementById('chemConfigDescription');
  const restore = document.getElementById('btnRestoreChemDefaults');

  if(heading) heading.textContent = customerMode ? 'Customer Customization' : 'Readings and Dosages';
  // On Customer Customization the heading and description are in the customer
  // card below, so this card isn't shown there (Oct 2)
  const topCard = heading ? heading.closest('.card') : null;
  if(topCard) topCard.style.display = customerMode ? 'none' : '';
  if(seg) seg.style.display = customerMode ? 'none' : '';
  // The chosen customer's bodies of water belong to Customer Customization.
  // The two pages share these lists, so it has to be put away here or it turns
  // up in the middle of Readings and dosages.
  const bodies = document.getElementById('customBodyList');
  if(bodies && !customerMode) bodies.style.display = 'none';
  if(restore) restore.style.display = customerMode ? 'none' : '';
  // Seasons belong to the standard lists, not one customer's setup
  const seasonAdd = document.getElementById('seasonAddRow');
  if(seasonAdd) seasonAdd.style.display = customerMode ? 'none' : 'flex';
  if(customerMode){
    const strip = document.getElementById('seasonStripBox');
    if(strip) strip.style.display = 'none';
  } else {
    renderSeasonStrip();
  }
  if(desc){
    desc.textContent = customerMode
      ? 'Set up one customer differently from your defaults \u2014 their own readings, dosages, dosage rules and photo requirements, per body of water. Everyone else keeps the standard lists.'
      : 'Choose which chemicals get recorded and which dosages get tracked on visits \u2014 and set your own units for each. Pool, Spa, and Extra bodies of water each have their own list. To set up one customer differently, use Customer Customization. Changes here apply immediately in the Technician and Admin apps.';
  }
}

// Kept on the customer rather than per body of water: a heads-up is about
// arriving at the property, not about which pool is being serviced.
function renderCustomerNotify(){
  const card = document.getElementById('customerNotifyCard');
  if(!card) return;

  const cust = customers.find(c => c.id === customCustomerId);
  // Moved to the customer's profile (On my way message), Sept 30
  card.style.display = 'none';
  if(!cust) return;
  document.getElementById('customerNotifyHeading').textContent =
    'Automatic on my way message for ' + displayName(cust.name);

  const on = cust.autoNotify === true;
  document.getElementById('chkAutoNotify').checked = on;
  document.getElementById('autoNotifyLeadField').style.display = on ? 'block' : 'none';
  document.getElementById('autoNotifyLead').value = String(cust.autoNotifyLead || 2);

  const explain = document.getElementById('autoNotifyExplain');
  if(explain){
    const n = cust.autoNotifyLead || 2;
    const who = (cust.notifyName || '').trim() || displayName(cust.name);
    explain.textContent = 'When a technician finishes the stop ' + n + ' before '
      + displayName(cust.name) + ', the message to ' + who
      + ' comes up on its own, ready to send.';
  }
}

function renderChemConfigLists(){
  applyAllBodiesVisibility();
  const chemBox = document.getElementById('chkApplyAllBodies');
  if(chemBox) chemBox.checked = !!appSettings.applyPoolChemicalsToAll;
  const doseBox = document.getElementById('chkApplyAllDosages');
  if(doseBox) doseBox.checked = !!appSettings.applyPoolDosagesToAll;

  renderChemConfigTypeControl();
  renderPhotoRequirements();

  const onCustom = selectedChemConfigType === 'custom';
  const picker = document.getElementById('customConfigPicker');
  if(picker) picker.style.display = onCustom ? 'block' : 'none';

  const notify = document.getElementById('customerNotifyCard');
  if(notify){
    if(onCustom) renderCustomerNotify();
    else notify.style.display = 'none';
  }

  const chemContainer = document.getElementById('chemConfigChemicalsList');
  const doseContainer = document.getElementById('chemConfigDosagesList');
  const addChem = document.getElementById('btnAddChemical');
  const addDose = document.getElementById('btnAddDosage');

  // Until a customer is picked both cards are just their headings, with no
  // buttons (All quick button colors included) and no message (Oct 3)
  const allColours = document.getElementById('btnAllQuickColors');
  const chemRow = document.getElementById('chemButtonsRow');
  const lists = activeConfigLists();
  if(!lists){
    chemContainer.innerHTML = '';
    doseContainer.innerHTML = '';
    if(addChem) addChem.style.display = 'none';
    if(addDose) addDose.style.display = 'none';
    if(allColours) allColours.style.display = 'none';
    if(chemRow) chemRow.style.display = 'none';
    return;
  }
  if(addChem) addChem.style.display = 'inline-flex';
  if(addDose) addDose.style.display = 'inline-flex';
  if(allColours) allColours.style.display = 'inline-flex';
  if(chemRow) chemRow.style.display = 'flex';

  chemContainer.innerHTML = '';
  lists.chemicals.forEach(item=>{
    chemContainer.appendChild(makeConfigRow(item, 'chemicals'));
  });
  doseContainer.innerHTML = '';
  lists.dosages.forEach(item=>{
    doseContainer.appendChild(makeConfigRow(item, 'dosages'));
  });
}

// The Seasons strip: Year-round and each season, the one in use today marked
function renderSeasonStrip(){
  const box = document.getElementById('seasonStripBox');
  const seg = document.getElementById('seasonControl');
  if(!box || !seg) return;
  if(selectedChemConfigType === 'custom' || chemSeasons.length === 0){
    box.style.display = 'none';
    const edit = document.getElementById('btnEditSeason');
    if(edit) edit.style.display = 'none';
    return;
  }
  box.style.display = 'block';
  const now = seasonForDate(taskTodayStr());
  const choices = [{id: null, name: 'Year-round'}].concat(
    chemSeasons.slice().sort((a, b) => a.start < b.start ? -1 : a.start > b.start ? 1 : 0));
  seg.innerHTML = '';
  choices.forEach(ch=>{
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'history-type-btn' + ((ch.id || null) === (selectedSeasonId || null) ? ' active' : '');
    btn.dataset.season = ch.id || '';
    const inUse = ch.id ? (now && now.id === ch.id) : !now;
    btn.textContent = ch.name + (inUse ? ' \u00b7 now' : '');
    btn.addEventListener('click', ()=>{
      if((ch.id || null) === (selectedSeasonId || null)) return;
      selectedSeasonId = ch.id || null;
      chemConfig = loadChemConfig();
      seg.querySelectorAll('.history-type-btn').forEach(b=>{
        b.classList.toggle('active', (b.dataset.season || null) === (selectedSeasonId || null));
      });
      renderSeasonNote();
      renderChemConfigLists();
    });
    seg.appendChild(btn);
  });
  renderSeasonNote();
}

function renderSeasonNote(){
  const text = document.getElementById('seasonNoteText');
  const remove = document.getElementById('btnRemoveSeason');
  const season = activeSeason();
  if(text){
    text.textContent = season
      ? season.name + ', ' + seasonDatesText(season) + ' every year. Everything changed here belongs to ' + season.name + ' only: its chemicals and dosages, labels, units, dosage rules and quick buttons.'
      : 'Year-round: used on any day outside your seasons. Anything changed here is changed in every season too.';
  }
  if(remove) remove.style.display = season ? 'inline-flex' : 'none';
  const edit = document.getElementById('btnEditSeason');
  if(edit) edit.style.display = season ? 'inline-flex' : 'none';
}

function openSeasonWindow(openCalendar){
  seasonEditingId = null;
  document.getElementById('seasonHeading').textContent = 'Add a season';
  document.getElementById('seasonIntro').textContent = SEASON_ADD_INTRO;
  document.getElementById('btnSaveSeason').textContent = 'Add season';
  if(chemSeasons.length >= MAX_SEASONS){
    showToast('You can have up to four seasons. Remove one to add another.');
    return;
  }
  const overlay = document.getElementById('seasonOverlay');
  document.getElementById('seasonName').value = '';
  document.getElementById('seasonFrom').value = '';
  document.getElementById('seasonTo').value = '';
  const err = document.getElementById('seasonError');
  err.style.display = 'none';
  err.textContent = '';
  overlay.style.display = 'flex';
  if(openCalendar){
    // The calendar opens straight onto picking the first day
    const from = document.getElementById('seasonFrom');
    from.focus();
    try{ if(typeof from.showPicker === 'function') from.showPicker(); }catch(e){}
  } else {
    document.getElementById('seasonName').focus();
  }
}

function closeSeasonWindow(){
  document.getElementById('seasonOverlay').style.display = 'none';
  seasonEditingId = null;
}

// Edit this season: the same window, filled in with the chosen season's name
// and dates. Its chemicals, dosages, rules and buttons are left as they are.
function openSeasonEdit(){
  const season = activeSeason();
  if(!season) return;
  seasonEditingId = season.id;
  document.getElementById('seasonHeading').textContent = 'Edit ' + season.name;
  document.getElementById('seasonIntro').textContent = 'Change its name or the dates it runs between. Its chemicals, dosages, rules and buttons stay as they are.';
  document.getElementById('btnSaveSeason').textContent = 'Save changes';
  // The dates are kept without a year; the box shows them in this one
  const year = new Date().getFullYear();
  document.getElementById('seasonName').value = season.name || '';
  document.getElementById('seasonFrom').value = year + '-' + season.start;
  document.getElementById('seasonTo').value = year + '-' + season.end;
  const err = document.getElementById('seasonError');
  err.style.display = 'none';
  err.textContent = '';
  document.getElementById('seasonOverlay').style.display = 'flex';
  document.getElementById('seasonName').focus();
}

// What is stored against a body of water, so the warning can name it rather
// than being vague about what gets lost.
function fountainAttachments(fountainId){
  const bits = [];
  if(!editingId || !fountainId) return bits;

  try{
    const readings = lsGet('fountainReadings:' + editingId + ':' + fountainId);
    if(Array.isArray(readings) && readings.length){
      bits.push(readings.length + ' service report' + (readings.length === 1 ? '' : 's'));
    }
  }catch(e){ weirProblem('fountainAttachments', e); }

  const custom = lsGet('customChemConfig') || {};
  if(custom[editingId] && custom[editingId][fountainId]){
    bits.push('its custom readings and dosages');
  }

  const cust = customers.find(x => x.id === editingId);
  if(cust && cust.waterSizes && cust.waterSizes[fountainId]){
    bits.push('its recorded size');
  }

  return bits;
}

function renderFountainFields(){
  const container = document.getElementById('fountainList');
  container.innerHTML = '';
  currentFountains.forEach((fountain, i)=>{
    const row = document.createElement('div');
    row.className = 'fountain-row';
    const input = document.createElement('input');
    input.value = fountain.name;
    input.placeholder = 'e.g. Front entrance fountain';
    input.addEventListener('input', ()=>{ currentFountains[i].name = input.value; });
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-ghost fountain-remove';
    removeBtn.textContent = '×';
    removeBtn.setAttribute('aria-label', 'Remove this fountain');
    removeBtn.addEventListener('click', async ()=>{
      const f = currentFountains[i];
      const label = (f && f.name && f.name.trim()) ? f.name.trim() : 'this body of water';

      // Nothing to lose if it was only just added and never named or saved
      const isNew = !f || !f.name || !f.name.trim()
        || !(editingId && ((customers.find(x => x.id === editingId) || {}).fountains || [])
              .some(x => x.id === f.id));

      if(!isNew){
        const attached = fountainAttachments(f.id);
        const ok = await confirmDialog(
          'Remove ' + label + '?' + (attached.length
            ? ' This also deletes ' + attached.join(', ') + ' kept against it.'
            : '')
          + ' This cannot be undone.',
          'Remove body of water');
        if(!ok) return;
      }

      currentFountains.splice(i, 1);
      renderFountainFields();
    });
    row.appendChild(input);
    row.appendChild(removeBtn);
    container.appendChild(row);
  });
}

function renderDogFields(){
  const container = document.getElementById('dogList');
  container.innerHTML = '';
  currentDogs.forEach((dog, i)=>{
    const row = document.createElement('div');
    row.className = 'fountain-row';
    const input = document.createElement('input');
    input.value = dog.name;
    input.placeholder = "e.g. Buddy — friendly";
    input.addEventListener('input', ()=>{ currentDogs[i].name = input.value; });
    const removeBtn = document.createElement('button');
    removeBtn.type = 'button';
    removeBtn.className = 'btn btn-ghost fountain-remove';
    removeBtn.textContent = '×';
    removeBtn.setAttribute('aria-label', 'Remove this dog');
    removeBtn.addEventListener('click', ()=>{
      currentDogs.splice(i, 1);
      renderDogFields();
    });
    row.appendChild(input);
    row.appendChild(removeBtn);
    container.appendChild(row);
  });
}

function saveCustomers(){
  const ok = lsSet('customers', customers);
  if(!ok) showToast('Could not save — your browser storage may be full');
  else if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange();
}

// Technicians are always in alphabetical order, everywhere they're listed
function techniciansAlphabetical(list){
  return (list || []).slice().sort((a, b) => String((a && a.name) || '').localeCompare(String((b && b.name) || ''), undefined, {sensitivity: 'base'}));
}

// Admin access carries rearranging with it, so the box follows the moment the
// admin tick is set rather than only once the form is saved
function wireAdminCarriesReorder(){
  const admin = document.getElementById('techIsAdmin');
  if(!admin || admin.dataset.carriesReorder === 'true') return;
  admin.dataset.carriesReorder = 'true';
  admin.addEventListener('change', ()=> applyAdminCarries());
}

// What admin access brings with it, ticked and held while it is on
function applyAdminCarries(){
  const admin = document.getElementById('techIsAdmin');
  if(!admin) return;
  [['techCanReorderRoute', 'Admin access includes rearranging the route'],
   ['techEquipPhotoAccess', 'Admin access includes equipment photos']].forEach(([id, why])=>{
    const box = document.getElementById(id);
    if(!box) return;
    if(admin.checked){
      box.checked = true;
      box.disabled = true;
      box.title = why;
    } else {
      box.disabled = false;
      box.title = '';
    }
  });
}

function saveTechnicians(){
  // A new or renamed technician takes their place in alphabetical order
  technicians = techniciansAlphabetical(technicians);
  const ok = lsSet('technicians', technicians);
  // The list's order goes to the phones too: each technician travels on their
  // own, so the order has to be sent alongside them
  const order = technicians.filter(t => t && t.id).map(t => String(t.id));
  if(JSON.stringify(order) !== JSON.stringify(lsGet('technicianOrder') || [])) lsSet('technicianOrder', order);
  if(!ok){ showToast('Could not save — your browser storage may be full'); return; }
  // Tell sync at once, the same as saving a customer does. Without this the
  // change waited for the next scheduled sync, and a pull arriving first
  // overwrote it with the office copy before anything had marked it as ours.
  if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange();
}

function showToast(msg){
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(()=>t.classList.remove('show'), 1800);
}

// confirmLabel: text for the confirm button. Pass a second argument to change it —
// anything other than a destructive action gets the normal teal styling.
// Message-only dialog for when something simply can't proceed
function alertDialog(message, title){
  return new Promise((resolve)=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box" style="max-width:420px;">
        ${title ? '<h3 style="font-size:15px;margin:0 0 8px;">' + title + '</h3>' : ''}
        <p>${message}</p>
        <div class="btn-row">
          <button class="btn btn-primary" id="alertOk" style="flex:1;">OK</button>
        </div>
      </div>`;
    document.body.appendChild(overlay);
    const done = ()=>{ document.body.removeChild(overlay); resolve(); };
    overlay.querySelector('#alertOk').addEventListener('click', done);
  });
}

function confirmDialog(message, confirmLabel){
  const label = confirmLabel || 'Delete';
  const destructive = !confirmLabel || /delete|remove permanently/i.test(label);
  return new Promise((resolve)=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box">
        <p>${message}</p>
        <div class="btn-row">
          <button class="btn btn-ghost" id="confirmCancel">Cancel</button>
          <button class="btn btn-primary" id="confirmOk"${destructive ? ' style="background:var(--rust);"' : ''}>${label}</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    // Enter presses the confirm button (e.g. "Delete for good"); Escape cancels
    const keys = e=>{
      if(e.key === 'Enter'){ e.preventDefault(); e.stopPropagation(); cleanup(true); }
      else if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); cleanup(false); }
    };
    const cleanup = (result)=>{
      document.removeEventListener('keydown', keys, true);
      if(overlay.parentNode) document.body.removeChild(overlay);
      resolve(result);
    };
    document.addEventListener('keydown', keys, true);
    overlay.querySelector('#confirmCancel').addEventListener('click', ()=>cleanup(false));
    overlay.querySelector('#confirmOk').addEventListener('click', ()=>cleanup(true));
    try{ overlay.querySelector('#confirmOk').focus(); }catch(e){}
  });
}

function extraColourMatch(c){ c = EXTRA_COLOUR_WAS[c] || c; return EXTRA_COLOURS.includes(c) ? c : EXTRA_COLOURS[0]; }

function extraColourOf(item){ return extraColourMatch(item && item.extraColor); }

// Asks for the billing abbreviation and the colour together. Resolves with
// {abbr, color}, or null when cancelled.
function extraChargeDialog(message, abbr, color, okLabel){
  return new Promise((resolve)=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = `
      <div class="confirm-box" style="max-width:420px;">
        <p>${message}</p>
        <input id="promptInput" placeholder="e.g. MA" style="margin-bottom:14px;">
        <div class="field" style="margin-bottom:18px;"><label>Color</label><div id="extraDots" style="display:flex;gap:10px;justify-content:space-between;"></div></div>
        <div class="btn-row">
          <button class="btn btn-ghost" id="promptCancel">Cancel</button>
          <button class="btn btn-primary" id="promptOk">Add</button>
        </div>
      </div>
    `;
    document.body.appendChild(overlay);
    const input = overlay.querySelector('#promptInput');
    if(okLabel) overlay.querySelector('#promptOk').textContent = okLabel;
    let picked = extraColourMatch(color);
    const dots = overlay.querySelector('#extraDots');
    const draw = ()=>{
      dots.innerHTML = '';
      EXTRA_COLOURS.forEach(c=>{
        const d = document.createElement('button');
        d.type = 'button';
        d.setAttribute('aria-label', 'Color');
        d.style.cssText = 'flex:0 1 34px;width:34px;max-width:34px;aspect-ratio:1/1;height:auto;min-width:0;padding:0;border-radius:50%;border:3px solid #fff;cursor:pointer;background:' + c + ';'
          + 'box-shadow:0 0 0 ' + (c === picked ? '2px var(--teal-deep)' : '1px var(--line)') + ';';
        d.addEventListener('click', ()=>{ picked = c; draw(); input.focus(); });
        dots.appendChild(d);
      });
    };
    draw();
    if(abbr){ input.value = abbr; }
    const cleanup = (result)=>{
      document.body.removeChild(overlay);
      resolve(result);
    };
    const ok = ()=>{ const v = input.value.trim(); if(!v){ input.focus(); return; } cleanup({abbr: v.slice(0, 4), color: picked}); };
    overlay.querySelector('#promptCancel').addEventListener('click', ()=>cleanup(null));
    overlay.querySelector('#promptOk').addEventListener('click', ok);
    input.addEventListener('keydown', (e)=>{
      if(e.key === 'Enter'){ e.preventDefault(); ok(); }
      if(e.key === 'Escape') cleanup(null);
    });
    setTimeout(()=>{ try{ input.focus(); input.select(); }catch(e){} }, 50);
  });
}

function promptDialog(message, placeholder, value, okLabel){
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
    if(okLabel) overlay.querySelector('#promptOk').textContent = okLabel;
    if(value){ input.value = value; setTimeout(()=>{ try{ input.focus(); input.select(); }catch(e){} }, 0); }
    const cleanup = (result)=>{
      document.body.removeChild(overlay);
      resolve(result);
    };
    overlay.querySelector('#promptCancel').addEventListener('click', ()=>cleanup(null));
    overlay.querySelector('#promptOk').addEventListener('click', ()=>cleanup(input.value.trim() || null));
    input.addEventListener('keydown', (e)=>{
      if(e.key === 'Enter'){ e.preventDefault(); cleanup(input.value.trim() || null); }
      if(e.key === 'Escape') cleanup(null);
    });
    setTimeout(()=> input.focus(), 50);
  });
}

function badgeText(c){
  const parts = [];
  if(c.hasPool !== false) parts.push('Pool');
  if(c.hasSpa) parts.push('Spa');
  const fountainCount = (c.fountains || []).filter(f => (typeof f === 'string' ? f.trim() : f && f.name && f.name.trim())).length;
  if(fountainCount) parts.push(fountainCount === 1 ? '1 Fountain' : fountainCount + ' Fountains');
  return parts.length ? parts.join(' + ') : 'No pool/spa/fountain set';
}

function technicianNameById(id){
  if(!id) return null;
  const t = technicians.find(t => t.id === id);
  return t ? t.name : null;
}

function populateTechnicianSelect(){
  const sel = document.getElementById('icTechnician');
  const prevValue = sel.value;
  sel.innerHTML = '<option value="">Unassigned</option>';
  technicians
    .forEach(t=>{
      const opt = document.createElement('option');
      opt.value = t.id;
      opt.textContent = t.name;
      sel.appendChild(opt);
    });
  if(prevValue && technicians.some(t => t.id === prevValue)){
    sel.value = prevValue;
  }
}

function showTechForm(){
  document.getElementById('techFormCard').style.display = 'block';
  document.getElementById('techFormCard').scrollIntoView({behavior:'smooth'});
}

function hideTechForm(){
  document.getElementById('techFormCard').style.display = 'none';
}

function resetTechForm(){
  editingTechId = null;
  document.getElementById('techName').value = '';
  document.getElementById('techPhone').value = '';
  document.getElementById('techEmail').value = '';
  document.getElementById('techUsername').value = '';
  document.getElementById('techPassword').value = '';
  document.getElementById('techIsAdmin').checked = false;
  document.getElementById('techCanReorderRoute').checked = false;
  wireAdminCarriesReorder();
  applyAdminCarries();
  document.getElementById('techEquipPhotoAccess').checked = false;
  document.getElementById('techFormHeading').textContent = 'Add a technician';
  document.getElementById('btnSaveTech').textContent = 'Save technician';
  document.getElementById('btnSaveTech').disabled = false;
  document.getElementById('techPassword').placeholder = 'Enter a password';
  document.getElementById('techAccountHint').textContent = 'A username and password create their sign-in for the field apps.';
}

function editTechnician(t){
  editingTechId = t.id;
  document.getElementById('techName').value = t.name || '';
  document.getElementById('techPhone').value = t.phone || '';
  document.getElementById('techEmail').value = t.email || '';
  // Their assigned customers sit under the rest of their details now
  currentTechDetailId = t.id;
  techAssignedDayFilter = '';
  const custCard = document.getElementById('techCustomersCard');
  if(custCard) custCard.style.display = 'block';
  techAssignedSearchTerm = '';
  const findBox = document.getElementById('techAssignedSearch');
  if(findBox) findBox.value = '';
  const clearBox = document.getElementById('techAssignedSearchClear');
  if(clearBox) clearBox.style.display = 'none';
  try{ renderTechAssignedList(t.id); }catch(e){}

  const acct = techAccounts ? techAccounts[t.id] : null;
  document.getElementById('techUsername').value = (acct && acct.username) || t.username || '';
  // Passwords are never shown back. Blank keeps the current one.
  document.getElementById('techPassword').value = '';
  document.getElementById('techPassword').placeholder = acct ? 'Leave blank to keep their password' : 'Enter a password';
  document.getElementById('techAccountHint').textContent = acct
    ? 'They sign in as ' + acct.username + '. Typing a new password signs them out of every phone.'
    : 'No sign-in yet. A username and password create one.';
  document.getElementById('techIsAdmin').checked = !!t.isAdmin;
  document.getElementById('techCanReorderRoute').checked = !!t.isAdmin || t.canReorderRoute === true;
  wireAdminCarriesReorder();
  document.getElementById('techEquipPhotoAccess').checked = !!t.isAdmin || !!t.canPhotoEquipment;
  applyAdminCarries();
  document.getElementById('techFormHeading').textContent = 'Edit technician';
  document.getElementById('btnSaveTech').textContent = 'Save changes';
  showTechForm();
}

async function deleteTechnician(t){
  const assignedCount = customers.filter(c => c.technicianId === t.id && c.active !== false).length;
  const warning = assignedCount
    ? ` ${assignedCount} customer${assignedCount === 1 ? ' is' : 's are'} currently assigned to them — they'll become unassigned.`
    : '';
  // Deleting shuts them out at once (snippet 23): the password stops working,
  // the username is free, and they can see nothing. A phone already signed in
  // may still send up visits it was holding, for one day, then forgets the
  // company. Service reports they submitted stay, as the customers' history.
  const signIn = ' Their sign-in stops working straight away and their username is free to reuse. If their phone was holding visits it hadn\u2019t sent, it can still upload visits it was holding for 1 day, then it removes the company\u2019s information. Service reports they submitted stay with the customers.';
  const confirmed = await confirmDialog(`Delete ${escapeSyncText(t.name)}?${warning}${signIn}`);
  if(!confirmed) return;
  // Always asked of the server, whether or not this computer knows of a sign-in
  const gone = await removeTechnicianSignIn(t.id);
  if(!gone.ok){ showToast(gone.message); return; }
  technicians = technicians.filter(x => x.id !== t.id);
  customers.forEach(c=>{ if(c.technicianId === t.id) c.technicianId = ''; });
  saveTechnicians();
  saveCustomers();
  renderTechnicianList();
  populateTechnicianSelect();
  renderList();
  showToast('Technician deleted');
}

// A technician away for a few days or a week: on each of those days their
// stops go on another technician's route, as "just this once" moves (so the
// cover's phone may see and service them), and their work orders, filter
// cleans, pool drains and tasks on those days go to the cover too. When the
// time off is taken away, everything not yet done goes back. Nobody's
// assigned technician changes. Kept on the technician as timeOff:
// [{id, coverId, from, back}] (back = the day they're back on).
function toLabel(iso){ return new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {month: 'short', day: 'numeric'}); }

function toLastDay(o){ const d = new Date(o.back + 'T12:00:00'); d.setDate(d.getDate() - 1); return twLocalISO(d); }

function toDays(o){
  const out = [];
  const d = new Date(o.from + 'T12:00:00');
  for(let i = 0; i < 120; i++){ const iso = twLocalISO(d); if(iso >= o.back) break; out.push(iso); d.setDate(d.getDate() + 1); }
  return out;
}

// Time off that hasn't ended yet, soonest first
function toCurrent(t){
  const today = twLocalISO(new Date());
  return (Array.isArray(t && t.timeOff) ? t.timeOff : []).filter(o => o && o.back > today).sort((a, b) => a.from.localeCompare(b.from));
}

// Puts one time off on the routes (again): anything already moved for it is left as it is
function toApply(away, o){
  const awayId = String(away.id), cover = String(o.coverId);
  // Only today on: days already gone stay as they were
  const today = twLocalISO(new Date());
  const days = toDays(o).filter(d => d >= today);
  if(!days.length) return;
  const dset = new Set(days);
  const moves = lsGet('rescheduledVisits') || [];
  let movesChanged = false;
  days.forEach(iso=>{
    const day = twDayName(iso);
    // Moved onto this day for them (from another day): to the cover
    moves.forEach(r=>{
      if(!r || r.toDate !== iso || r.timeOffId) return;
      const c = customers.find(x => x && x.id === r.customerId);
      const who = String(r.technicianId || (c && c.technicianId) || '');
      if(who !== awayId) return;
      r.coverPrevTech = r.technicianId || null;
      r.technicianId = cover; r.timeOffId = o.id; r.coverFrom = awayId;
      movesChanged = true;
    });
    // Their regular stops that day, unless already moved
    customers.filter(c => c && c.active !== false && String(c.technicianId || '') === awayId
      && customerServicedOn(c, day) && !skipsThisDay(c, iso)).forEach(c=>{
      if(moves.some(r => r && r.customerId === c.id && (r.fromDate === iso || r.toDate === iso))) return;
      moves.push({id: 'resched_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), customerId: c.id,
        fromDate: iso, toDate: iso, technicianId: cover, timeOffId: o.id, coverFrom: awayId, createdAt: new Date().toISOString()});
      movesChanged = true;
    });
  });
  if(movesChanged) lsSet('rescheduledVisits', moves);
  // Jobs on those days, not done yet
  const moveJob = j=>{
    if(!j || !dset.has(j.date) || j.timeOffId || j.status === 'done' || j.done) return false;
    let hit = false;
    if(String(j.technicianId || '') === awayId){ j.technicianId = cover; hit = true; }
    if(Array.isArray(j.technicianIds) && j.technicianIds.map(String).includes(awayId)){
      j.technicianIds = Array.from(new Set(j.technicianIds.map(String).map(x => x === awayId ? cover : x))); hit = true;
    }
    if(hit){ j.timeOffId = o.id; j.coverFrom = awayId; }
    return hit;
  };
  TO_JOB_LISTS.forEach(key=>{
    const list = lsGet(key) || [];
    let changed = false;
    list.forEach(j => { if(moveJob(j)) changed = true; });
    if(changed) lsSet(key, list);
  });
  let tasksChanged = false;
  (tasks || []).forEach(t => { if(moveJob(t)) tasksChanged = true; });
  if(tasksChanged) saveTasks();
}

// Takes one time off back off the routes: what isn't done goes back to them
function toUndo(o){
  const moves = lsGet('rescheduledVisits') || [];
  const kept = [];
  let changed = false;
  moves.forEach(r=>{
    if(!r || r.timeOffId !== o.id){ kept.push(r); return; }
    changed = true;
    if(r.coverPrevTech === undefined) return;   // made for the time off: it goes
    if(r.coverPrevTech) r.technicianId = r.coverPrevTech; else delete r.technicianId;
    delete r.coverPrevTech; delete r.timeOffId; delete r.coverFrom;
    kept.push(r);
  });
  if(changed) lsSet('rescheduledVisits', kept);
  const back = j=>{
    if(!j || j.timeOffId !== o.id) return false;
    if(!(j.status === 'done' || j.done)){
      const cover = String(o.coverId), awayId = String(j.coverFrom || '');
      if(String(j.technicianId || '') === cover) j.technicianId = awayId;
      if(Array.isArray(j.technicianIds)) j.technicianIds = Array.from(new Set(j.technicianIds.map(String).map(x => x === cover ? awayId : x)));
    }
    delete j.timeOffId; delete j.coverFrom;
    return true;
  };
  TO_JOB_LISTS.forEach(key=>{
    const list = lsGet(key) || [];
    let ch = false;
    list.forEach(j => { if(back(j)) ch = true; });
    if(ch) lsSet(key, list);
  });
  let tch = false;
  (tasks || []).forEach(t => { if(back(t)) tch = true; });
  if(tch) saveTasks();
}

// Customers and jobs added since a time off was saved go to the cover too
function toTopUp(){
  try{ technicians.forEach(t => toCurrent(t).forEach(o => toApply(t, o))); }catch(e){}
}

function toRefreshAfter(){
  try{ renderTechnicianList(); }catch(e){}
  try{ renderTechRouteWeb(); }catch(e){}
  try{ wcalRefresh(); }catch(e){}
}

function toSay(m){ const el = document.getElementById('toError'); el.textContent = m; el.style.display = m ? 'block' : 'none'; }

function toDrawList(){
  const box = document.getElementById('toList');
  box.innerHTML = '';
  const t = technicians.find(x => x && x.id === toFor);
  const list = toCurrent(t);
  if(!list.length) return;
  box.style.cssText = 'border-top:1px solid var(--line);margin:0 0 14px;';
  list.forEach(o=>{
    const r = document.createElement('div');
    r.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 2px;border-bottom:1px solid var(--line);font-size:13.5px;';
    const txt = document.createElement('span');
    txt.style.cssText = 'flex:1 1 auto;min-width:0;';
    txt.textContent = toLabel(o.from) + ' – ' + toLabel(toLastDay(o)) + ' · ' + twTechName(o.coverId) + ' covering';
    const bin = document.createElement('button');
    bin.type = 'button'; bin.innerHTML = WEIR_BIN_SVG; bin.dataset.xDrawn = 'bin'; bin.dataset.binSize = 's';
    bin.title = 'Take this time off away'; bin.setAttribute('aria-label', bin.title);
    bin.addEventListener('click', ()=>{
      const tt = technicians.find(x => x && x.id === toFor); if(!tt) return;
      toUndo(o);
      tt.timeOff = (tt.timeOff || []).filter(x => x && x.id !== o.id);
      saveTechnicians();
      toDrawList(); toRefreshAfter();
      showToast('Time off taken away: ' + (tt.name || 'their') + ' route is back with them');
    });
    r.appendChild(txt); r.appendChild(bin);
    box.appendChild(r);
  });
}

function toOpen(t){
  toFor = t.id;
  document.getElementById('toHeading').textContent = 'Time off for ' + (t.name || 'this technician');
  document.getElementById('toIntro').textContent = 'Their route goes to the technician you pick for these days, then comes back to them.';
  const sel = document.getElementById('toCover');
  sel.innerHTML = '';
  technicians.filter(x => x && x.id !== t.id).slice()
    .sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}))
    .forEach(x => { const op = document.createElement('option'); op.value = String(x.id); op.textContent = x.name || 'Technician'; sel.appendChild(op); });
  document.getElementById('toFrom').value = '';
  document.getElementById('toBack').value = '';
  toSay('');
  toDrawList();
  document.getElementById('toOverlay').style.display = 'flex';
}

function toClose(){ document.getElementById('toOverlay').style.display = 'none'; toFor = null; }

function renderTechnicianList(){
  const container = document.getElementById('technicianList');
  const countEl = document.getElementById('techCount');
  if(countEl) countEl.textContent = technicians.length ? technicians.length + (technicians.length === 1 ? ' technician' : ' technicians') : '';
  if(technicians.length === 0){
    container.innerHTML = emptyState('No technicians yet — add your first one above.');
    return;
  }
  container.innerHTML = '';
  toTopUp();
  technicians
    .forEach(t=>{
      const assignedCount = customers.filter(c => c.technicianId === t.id && c.active !== false).length;
      const row = document.createElement('div');
      row.className = 'cust-row';
      row.dataset.reorderKey = t.id;
      const metaParts = [];
      if(t.phone) metaParts.push(t.phone);
      if(t.email) metaParts.push(t.email);
      const acct = techAccounts ? techAccounts[t.id] : null;
      if(acct) metaParts.push('Signs in as ' + acct.username + (acct.is_admin ? ' · Admin' : ''));
      else if(techAccounts) metaParts.push('No sign-in yet');
      metaParts.push(assignedCount + (assignedCount === 1 ? ' customer assigned' : ' customers assigned'));
      row.innerHTML = `<div class="cust-left"><div class="cust-avatar">${initialOf(t.name)}</div><div class="cust-info"><div class="cust-name" style="display:flex;align-items:center;gap:8px;min-width:0;"><span>${t.name}</span></div><div class="cust-meta">${metaParts.join(' · ')}</div></div></div>`;
      // Time off coming up or under way (Oct 20)
      const off = toCurrent(t)[0];
      if(off){
        const tag = document.createElement('span');
        tag.style.cssText = 'font-size:11.5px;font-weight:700;padding:3px 9px;border-radius:999px;background:var(--gold-pale);color:var(--gold);white-space:nowrap;';
        tag.textContent = 'Off ' + toLabel(off.from) + ' \u2013 ' + toLabel(toLastDay(off)) + ' \u00b7 ' + twTechName(off.coverId) + ' covering';
        row.querySelector('.cust-name').appendChild(tag);
      }
      // (Sept 29: technicians are no longer reordered by dragging here)

      // The whole row opens their profile (not the grip or Delete)
      row.style.cursor = 'pointer';
      row.addEventListener('click', (e)=>{
        if(e.target.closest('.tech-handle, button')) return;
        openTechDetail(t);
      });
      const rightWrap = document.createElement('div');
      rightWrap.style.display = 'flex';
      rightWrap.style.gap = '8px';
      rightWrap.style.flexShrink = '0';
      const delBtn = document.createElement('button');
      delBtn.className = 'btn btn-ghost';
      delBtn.style.padding = '6px 10px';
      delBtn.style.fontSize = '12px';
      delBtn.style.color = 'var(--rust)';
      delBtn.style.borderColor = '#EFC9BC';
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', ()=>deleteTechnician(t));
      const offBtn = document.createElement('button');
      offBtn.className = 'btn btn-ghost';
      offBtn.style.padding = '6px 10px';
      offBtn.style.fontSize = '12px';
      offBtn.textContent = 'Time off';
      offBtn.addEventListener('click', ()=> toOpen(t));
      rightWrap.appendChild(offBtn);
      rightWrap.appendChild(delBtn);
      row.appendChild(rightWrap);
      container.appendChild(row);
    });

}

function updateTechDetailCount(techId){
  const count = customers.filter(c => c.technicianId === techId && c.active !== false).length;
  const el = document.getElementById('techDetailCount');
  if(el) el.textContent = count ? count + (count === 1 ? ' customer assigned' : ' customers assigned') : 'No customers assigned yet';
}

function renderTechAssignList(techId){
  const container = document.getElementById('techAssignList');
  const activeCustomers = customers.filter(c => c.active !== false);
  if(activeCustomers.length === 0){
    container.innerHTML = emptyState('No active customers yet — add one in the Add a customer tab.');
    const noPager = document.getElementById('techAssignPager');
    if(noPager) noPager.innerHTML = '';
    return;
  }

  // Search by name or address. With a few hundred customers, scrolling to find
  // one is slower than typing three letters of it.
  const term = (document.getElementById('techAssignSearch') || {value: ''})
    .value.trim().toLowerCase();
  const matches = activeCustomers
    .slice()
    .filter(c => !term
      || (c.name || '').toLowerCase().includes(term)
      || (c.address || '').toLowerCase().includes(term))
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)));

  container.innerHTML = '';
  if(matches.length === 0){
    container.innerHTML = emptyState('No customers match "' + term + '".');
    const emptyPager = document.getElementById('techAssignPager');
    if(emptyPager) emptyPager.innerHTML = '';
    techAssignPage = 1;
    return;
  }

  const ASSIGN_PER_PAGE = 15;
  const assignTotalPages = Math.max(1, Math.ceil(matches.length / ASSIGN_PER_PAGE));
  if(techAssignPage > assignTotalPages) techAssignPage = assignTotalPages;
  if(techAssignPage < 1) techAssignPage = 1;
  const assignStart = (techAssignPage - 1) * ASSIGN_PER_PAGE;

  // Every "Currently ..." tag the same width: wide enough for the longest
  // technician's name (Oct 2)
  let currentlyWidth = 0;
  try{
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = "700 13px 'Inter', sans-serif";
    (technicians || []).forEach(t=>{
      currentlyWidth = Math.max(currentlyWidth, ctx.measureText('Currently ' + (t && t.name || '')).width);
    });
  }catch(e){}
  currentlyWidth = Math.ceil(currentlyWidth) + 26;    // padding and border, plus a little room

  matches
    .slice(assignStart, assignStart + ASSIGN_PER_PAGE)
    .forEach(c=>{
      const isAssigned = c.technicianId === techId;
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
      const otherTech = !isAssigned ? technicianNameById(c.technicianId) : null;
      // Someone else's customer. Ticking them moves them off that technician's
      // route, so this needs to be impossible to miss rather than the same grey
      // as the address beside it.
      info.innerHTML = `<div class="cust-name">${displayName(c.name)}</div>`
        + `<div class="cust-meta">${c.address || 'No address on file'}</div>`
        + (otherTech
            ? `<div style="margin-top:5px;text-align:center;font-size:13px;font-weight:700;`
              + `color:var(--rust);background:#FDF0EB;border:1px solid #EFC9BC;`
              + `border-radius:8px;padding:4px 10px;box-sizing:border-box;width:${currentlyWidth}px;max-width:100%;`
              + `white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">Currently ${otherTech}</div>`
            : '');

      label.appendChild(checkbox);
      label.appendChild(avatar);
      label.appendChild(info);

      const daySelect = document.createElement('select');
      daySelect.style.width = 'auto';
      daySelect.style.flexShrink = '0';
      daySelect.disabled = !isAssigned;
      DAYS_OF_WEEK.forEach(d=>{
        const opt = document.createElement('option');
        opt.value = d;
        opt.textContent = d;
        if((c.day || 'Monday') === d) opt.selected = true;
        daySelect.appendChild(opt);
      });
      daySelect.addEventListener('change', ()=>{
        c.day = daySelect.value;
        saveCustomers();
        renderList();
      });

      checkbox.addEventListener('change', ()=>{
        c.technicianId = checkbox.checked ? techId : '';
        saveCustomers();
        daySelect.disabled = !checkbox.checked;
        renderList();
        renderTechnicianList();
        updateTechDetailCount(techId);
        renderTechAssignedList(techId);
        renderTechAssignList(techId);
      });

      row.appendChild(label);
      row.appendChild(daySelect);
      container.appendChild(row);
    });

  // Above the list, between it and the Select all row, so the pages are visible
  // without scrolling to the foot of fifteen customers first.
  const pagerHost = document.getElementById('techAssignPager');
  if(pagerHost) pagerHost.innerHTML = '';
  if(pagerHost && assignTotalPages > 1){
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;'
      + 'flex-wrap:wrap;margin:0 0 14px;padding-bottom:12px;border-bottom:1px solid var(--line);';

    const step = (label, to, disabled)=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);'
        + 'background:#fff;color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
      b.disabled = disabled;
      if(disabled) b.style.opacity = '0.35';
      b.addEventListener('click', ()=>{
        if(b.disabled) return;
        techAssignPage = to;
        renderTechAssignList(techId);
      });
      return b;
    };

    pager.appendChild(step('\u2039', techAssignPage - 1, techAssignPage === 1));
    for(let p = 1; p <= assignTotalPages; p++){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      const isCurrent = p === techAssignPage;
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;'
        + "font-size:13px;font-weight:600;font-family:'JetBrains Mono',monospace;"
        + (isCurrent
          ? 'background:var(--teal-deep);color:#fff;border:1px solid var(--teal-deep);'
          : 'background:#fff;color:var(--ink);border:1px solid var(--line);');
      b.addEventListener('click', ()=>{ techAssignPage = p; renderTechAssignList(techId); });
      pager.appendChild(b);
    }
    pager.appendChild(step('\u203A', techAssignPage + 1, techAssignPage === assignTotalPages));

    const info = document.createElement('div');
    info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info.textContent = 'Showing ' + (assignStart + 1) + '\u2013'
      + Math.min(assignStart + ASSIGN_PER_PAGE, matches.length) + ' of ' + matches.length;
    pager.appendChild(info);

    pagerHost.appendChild(pager);
  }
}

function applyTechTab(){
  const active = document.querySelector('#techTabControl .history-type-btn.active');
  const tab = active ? active.dataset.techtab : 'profile';
  document.getElementById('techProfileCard').style.display = tab === 'profile' ? 'block' : 'none';
  document.getElementById('techCustomersCard').style.display = tab === 'customers' ? 'block' : 'none';
  if(tab !== 'customers'){
    const assignCard = document.getElementById('techAssignCard');
    if(assignCard) assignCard.style.display = 'none';
  }
}

function saveTechField(){
  saveTechnicians();
  renderTechnicianList();
}

// Username and password on the profile page change the real sign-in, exactly
// like the Edit form: the server first, and nothing saved here if it refuses.
function techSignInEditor(tech, field){
  return (row, done)=>{
    const input = document.createElement('input');
    input.className = 'profile-inline-input';
    if(field === 'password'){
      input.type = 'password';
      input.value = '';                       // never shown back
      input.placeholder = 'New password';
    } else {
      input.value = tech.username || '';
    }
    row.appendChild(input);
    input.focus();
    if(field !== 'password') input.select();
    let committed = false;
    const commit = async ()=>{
      if(committed) return;
      committed = true;
      const value = field === 'password' ? input.value : input.value.trim();
      if(field === 'password' ? !value : value === (tech.username || '')){ done(); return; }
      const acct = techAccounts ? techAccounts[tech.id] : null;
      if(acct){
        const ask = field === 'password'
          ? 'Set a new password for ' + escapeSyncText(tech.name)
            + '? They are signed out of every phone straight away and cannot sign in until you give them the new one.'
          : 'Change ' + escapeSyncText(tech.name) + "'s username from " + escapeSyncText(acct.username)
            + ' to ' + escapeSyncText(value) + '? They will not be able to sign in with the old one.';
        const sure = await confirmDialog(ask, field === 'password' ? 'Set it' : 'Change it');
        if(!sure){ done(); return; }
      }
      input.disabled = true;
      const r = await saveTechnicianSignIn({
        techId: tech.id, name: tech.name,
        username: field === 'username' ? value : (tech.username || ''),
        password: field === 'password' ? value : '',
        isAdmin: !!tech.isAdmin,
        prev: {username: tech.username, isAdmin: tech.isAdmin}
      });
      if(!r.ok){ showToast(r.message); done(); return; }
      if(field === 'username') tech.username = r.username || value;
      else tech.password = value;   // kept for the field apps' current sign-in until part 2 ships
      if(r.created && r.username) tech.username = r.username;
      saveTechField();
      showToast(r.created ? 'Sign-in created \u2014 they can sign in as ' + r.username
              : r.passwordSet ? 'New password set \u2014 they are signed out of every phone'
              : field === 'username' ? 'Username changed' : 'Saved');
      done();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e)=>{
      if(e.key === 'Enter'){ e.preventDefault(); input.blur(); }
      if(e.key === 'Escape'){ input.value = field === 'password' ? '' : (tech.username || ''); input.blur(); }
    });
  };
}

function techInlineText(tech, field, type){
  return (row, done)=>{
    const input = document.createElement('input');
    input.className = 'profile-inline-input';
    if(type) input.type = type;
    input.value = tech[field] || '';
    row.appendChild(input);
    input.focus();
    input.select();
    let committed = false;
    const commit = ()=>{
      if(committed) return;
      committed = true;
      const before = tech[field];
      tech[field] = input.value.trim();
      saveTechField();
      // A new name reaches their sign-in too, so the phone shows it
      if(field === 'name' && before !== tech[field] && techAccounts && techAccounts[tech.id]){
        saveTechnicianSignIn({techId: tech.id, name: tech[field], username: tech.username || techAccounts[tech.id].username,
                              password: '', isAdmin: !!tech.isAdmin, prev: {username: tech.username, isAdmin: tech.isAdmin}})
          .then(r => { if(!r.ok) showToast(r.message); });
      }
      done();
    };
    input.addEventListener('blur', commit);
    input.addEventListener('keydown', (e)=>{
      if(e.key === 'Enter'){ e.preventDefault(); input.blur(); }
      if(e.key === 'Escape'){ input.value = tech[field] || ''; input.blur(); }
    });
  };
}

function renderTechProfile(techId){
  const tech = technicians.find(t => t.id === techId);
  const meta = document.getElementById('techProfileMeta');
  if(!tech || !meta) return;
  meta.innerHTML = '';
  ['techDetailName', 'techDetailHeading'].forEach(id=>{
    const el = document.getElementById(id);
    if(el) el.textContent = tech.name || 'Technician';
  });

  // Redrawn in place: the page doesn't move when a field is saved
  const refresh = ()=>{
    const y = window.scrollY;
    renderTechProfile(techId);
    if(window.scrollY !== y) window.scrollTo(0, y);
  };

  function row(opts){
    const el = document.createElement('div');
    el.className = 'profile-meta-row' + (opts.editor ? ' editable' : '');
    const lbl = document.createElement('span');
    lbl.className = 'profile-meta-label';
    lbl.textContent = opts.label;
    el.appendChild(lbl);
    const val = document.createElement('span');
    val.className = 'profile-meta-value' + (opts.value ? '' : ' placeholder');
    val.textContent = opts.value || opts.placeholder || '—';
    el.appendChild(val);
    if(opts.editor){
      // The row's value as it is now, for putting it back after an edit
      const show = ()=>{
        const v = opts.valueOf ? opts.valueOf() : opts.value;
        val.className = 'profile-meta-value' + (v ? '' : ' placeholder');
        val.textContent = v || opts.placeholder || '\u2014';
      };
      const open = ()=>{
        if(el.dataset.editing === 'true') return;
        // The press has done its job; left set, the row reopened itself the
        // next time the profile was redrawn (as on a customer's profile)
        if(profileRowWanted === opts.label) profileRowWanted = null;
        el.dataset.editing = 'true';
        el.classList.remove('editable');
        val.style.display = 'none';
        opts.editor(el, ()=>{
          el.dataset.editing = 'false';
          if(profileRowWanted === opts.label) profileRowWanted = null;
          // Another field is already open (the click that closed this one, or
          // one opened while a username or password was being saved):
          // redrawing the whole profile now would throw it away and need a
          // second click. Only this row is put back.
          if(meta.querySelector('.profile-meta-row[data-editing="true"]')){
            Array.from(el.children).forEach(ch => { if(ch !== lbl && ch !== val) ch.remove(); });
            show();
            val.style.display = '';
            el.classList.add('editable');
            ['techDetailName', 'techDetailHeading'].forEach(id=>{
              const h = document.getElementById(id);
              if(h) h.textContent = tech.name || 'Technician';
            });
            return;
          }
          refresh();
        });
      };
      const want = ()=>{ if(el.dataset.editing !== 'true'){ profileRowWanted = opts.label; profileRowWantedAt = Date.now(); } };
      el.addEventListener('mousedown', want);
      el.addEventListener('touchstart', want, {passive: true});
      el.addEventListener('click', open);
      meta.appendChild(el);
      if(profileRowWanted === opts.label && Date.now() - profileRowWantedAt > 1500) profileRowWanted = null;
      if(profileRowWanted === opts.label){
        profileRowWanted = null;
        setTimeout(()=>{ try{ el.click(); }catch(e){} }, 0);
      }
      return;
    }
    meta.appendChild(el);
  }

  row({label:'Name', value: tech.name, valueOf: ()=> tech.name, placeholder:'Add a name', editor: techInlineText(tech,'name')});
  row({label:'Email', value: tech.email, valueOf: ()=> tech.email, placeholder:'Add an email', editor: techInlineText(tech,'email','email')});
  row({label:'Phone', value: tech.phone, valueOf: ()=> tech.phone, placeholder:'Add a phone number', editor: techInlineText(tech,'phone','tel')});
  const acct = techAccounts ? techAccounts[tech.id] : null;
  const acctNow = ()=> techAccounts ? techAccounts[tech.id] : null;
  row({label:'Username', value: (acct && acct.username) || tech.username,
       valueOf: ()=> (acctNow() && acctNow().username) || tech.username,
       placeholder:'Add a username', editor: techSignInEditor(tech,'username')});
  row({label:'Password', value: acct ? '••••••••' : '', valueOf: ()=> acctNow() ? '••••••••' : '',
       placeholder: acct ? '' : 'Set a password to create their sign-in', editor: techSignInEditor(tech,'password')});
  checkRow('Admin access', 'isAdmin',
    'Admins get the admin tabs in the app and can see every customer. Regular technicians only see customers assigned to them.');
  checkRow('Can rearrange their route', 'canReorderRoute',
    'They can drag customers into a different order on their route for the day. Admins can always do this.');
  checkRow('Equipment photo access', 'canPhotoEquipment',
    'Lets this technician photograph their customers\' equipment. Photos save to the customer\'s profile.');

  // Before and after photo requirements are set per body of water on Readings
  // and Dosages, not per technician — the field apps stopped reading the
  // per-technician ones, so offering them here was a switch that did nothing.
  // Set on the Photo requirements tab now, alongside the photos themselves
  // The gate photo is set on the Photo requirements tab now, alongside the
  // before and after photos, so there is nothing to set here.

  // A tick box in its own row, with what it does written underneath
  function checkRow(label, field, tip, defaultOn){
    const el = document.createElement('div');
    el.className = 'profile-meta-row';
    const line = document.createElement('label');
    line.style.cssText = 'display:flex;align-items:center;gap:10px;cursor:pointer;margin:0;';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.style.cssText = 'margin:0;';
    // Some requirements start on for a new technician
    cb.checked = defaultOn ? tech[field] !== false : tech[field] === true;
    cb.addEventListener('change', async ()=>{
      if(field === 'isAdmin'){
        // Admin access is part of the sign-in: the server first
        const want = cb.checked;
        cb.disabled = true;
        const r = await saveTechnicianSignIn({techId: tech.id, name: tech.name,
          username: (techAccounts && techAccounts[tech.id] && techAccounts[tech.id].username) || tech.username || '',
          password: '', isAdmin: want, prev: {username: tech.username, isAdmin: tech.isAdmin}});
        cb.disabled = false;
        if(!r.ok){ cb.checked = !want; showToast(r.message); return; }
      }
      tech[field] = cb.checked;

      // Admin access carries rearranging the route and equipment photos with
      // it. Ticking it here has to tick those as well, and hold them, the same
      // as it does on the Add technician form.
      if(field === 'isAdmin'){
        ['canReorderRoute', 'canPhotoEquipment'].forEach(carried=>{
          if(cb.checked) tech[carried] = true;
        });
      }
      saveTechField();
      if(field === 'isAdmin') renderTechProfile(tech.id);
    });
    line.appendChild(cb);

    // While admin access is on, the two it carries cannot be unticked
    if(field === 'canReorderRoute' || field === 'canPhotoEquipment'){
      if(tech.isAdmin === true){
        cb.checked = true;
        cb.disabled = true;
        el.title = 'Admin access includes this';
        el.style.opacity = '0.75';
      }
    }

    const lbl = document.createElement('span');
    lbl.style.cssText = 'font-size:14px;font-weight:500;color:var(--ink);';
    lbl.textContent = label;
    line.appendChild(lbl);
    el.appendChild(line);

    if(tip){
      const about = document.createElement('p');
      about.style.cssText = 'font-size:11.5px;color:var(--muted);margin:6px 0 0 28px;';
      about.textContent = tip;
      el.appendChild(about);
    }

    meta.appendChild(el);
  }
}

function renderTechAssignedList(techId){
  const container = document.getElementById('techAssignedList');
  const countEl = document.getElementById('techAssignedCount');
  const assigned = customers
    .filter(c => c.technicianId === techId && c.active !== false)
    .slice()
    // Alphabetical by name. It used to group by service day first, which made
    // finding one person in a long list harder; the day filter above still
    // narrows it to one day when that is what is wanted.
    .sort((a,b)=> sortKeyName(a.name).localeCompare(sortKeyName(b.name)));

  if(countEl) countEl.textContent = assigned.length
    ? assigned.length + (assigned.length === 1 ? ' customer' : ' customers') : '';
  // Add customers until they have one, then Edit customers (Oct 20)
  const assignBtn = document.getElementById('btnShowAssignCustomers');
  if(assignBtn) assignBtn.textContent = assigned.length ? 'Edit customers' : 'Add customers';

  if(assigned.length === 0){
    container.innerHTML = emptyState('No customers assigned to this technician yet — press Add customers to add some.');
    techAssignedPage = 1;
    return;
  }


  // Day dropdown, showing a count beside each day
  const daySel = document.getElementById('techAssignedDay');
  if(daySel){
    const prev = techAssignedDayFilter;
    daySel.innerHTML = '';
    const allOpt = document.createElement('option');
    allOpt.value = '';
    allOpt.textContent = 'All days (' + assigned.length + ')';
    daySel.appendChild(allOpt);
    // Every day is listed, even with nobody on it: leaving empty days out meant
    // Saturday and Sunday disappeared, so a customer could not be moved to one
    DAYS_OF_WEEK.forEach(d=>{
      const n = assigned.filter(x => customerServicedOn(x, d)).length;
      const o = document.createElement('option');
      o.value = d;
      o.textContent = d + ' (' + n + ')';
      daySel.appendChild(o);
    });
    const noneCount = assigned.filter(x => !DAYS_OF_WEEK.includes(x.day || '')).length;
    if(noneCount){
      const o = document.createElement('option');
      o.value = '__none__';
      o.textContent = 'No day set (' + noneCount + ')';
      daySel.appendChild(o);
    }
    const stillThere = Array.from(daySel.options).some(o => o.value === prev);
    daySel.value = stillThere ? prev : '';
    techAssignedDayFilter = daySel.value;
  }

  const needle = (techAssignedSearchTerm || '').trim().toLowerCase();
  const shown = assigned.filter(c=>{
    if(techAssignedDayFilter === '__none__'){
      if(DAYS_OF_WEEK.includes(c.day || '')) return false;
    } else if(techAssignedDayFilter && !customerServicedOn(c, techAssignedDayFilter)){
      return false;
    }
    if(!needle) return true;
    return ((c.name || '') + ' ' + (c.address || '') + ' ' + (c.city || ''))
      .toLowerCase().indexOf(needle) !== -1;
  });

  container.innerHTML = '';
  if(shown.length === 0){
    container.innerHTML = emptyState(needle
      ? 'Nobody assigned to this technician matches that.'
      : 'No customers on that day.');
    techAssignedPage = 1;
    return;
  }

  // Ten at a time, the same as the customers tab. A technician with sixty
  // customers was an unreadable wall otherwise. Paged on the filtered list, so
  // choosing a day gives the pages for that day.
  const TECH_PER_PAGE = 10;
  const techTotalPages = Math.max(1, Math.ceil(shown.length / TECH_PER_PAGE));
  if(techAssignedPage > techTotalPages) techAssignedPage = techTotalPages;
  if(techAssignedPage < 1) techAssignedPage = 1;
  const techPageStart = (techAssignedPage - 1) * TECH_PER_PAGE;
  const techPageItems = shown.slice(techPageStart, techPageStart + TECH_PER_PAGE);

  techPageItems.forEach(c=>{
    const row = document.createElement('div');
    row.className = 'cust-row';
    const metaParts = [];
    if(!techAssignedDayFilter) metaParts.push(c.day || 'No day set');
    if(c.address) metaParts.push(c.address);
    metaParts.push(badgeText(c));
    row.innerHTML = `<div class="cust-left"><div class="cust-avatar">${initialOf(c.name)}</div><div class="cust-info"><div class="cust-name">${displayName(c.name)}</div><div class="cust-meta">${metaParts.join(' · ')}</div></div></div>`;

    // No equipment photo button here. Each row already carries a name, day,
    // address and status; a second button per customer made the list hard to
    // read. Equipment photos are still reachable from the customer itself.

    const removeBtn = document.createElement('button');
    removeBtn.className = 'btn btn-ghost';
    removeBtn.style.width = 'auto';
    removeBtn.style.flexShrink = '0';
    removeBtn.style.padding = '6px 10px';
    removeBtn.style.fontSize = '12px';
    removeBtn.style.color = 'var(--rust)';
    removeBtn.style.borderColor = '#EFC9BC';
    removeBtn.textContent = 'Remove customer';
    removeBtn.addEventListener('click', async ()=>{
      const confirmed = await confirmDialog('Remove ' + c.name + ' from this technician? The customer isn\'t deleted — they just won\'t be on this technician\'s route until reassigned.');
      if(!confirmed) return;
      c.technicianId = '';
      saveCustomers();
      renderTechAssignedList(techId);
      renderTechAssignList(techId);
      updateTechDetailCount(techId);
      renderTechnicianList();
      renderList();
      showToast(c.name + ' removed from this technician');
    });
    row.appendChild(removeBtn);

    container.appendChild(row);
  });

  // Page buttons, matching the customers tab
  if(techTotalPages > 1){
    const pager = document.createElement('div');
    pager.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:6px;'
      + 'flex-wrap:wrap;margin-top:16px;padding-top:14px;border-top:1px solid var(--line);';

    const step = (label, to, disabled)=>{
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border:1px solid var(--line);'
        + 'background:#fff;color:var(--ink);border-radius:8px;cursor:pointer;font-size:14px;';
      b.disabled = disabled;
      if(disabled) b.style.opacity = '0.35';
      b.addEventListener('click', ()=>{
        if(b.disabled) return;
        techAssignedPage = to;
        renderTechAssignedList(techId);
      });
      return b;
    };

    pager.appendChild(step('\u2039', techAssignedPage - 1, techAssignedPage === 1));

    for(let p = 1; p <= techTotalPages; p++){
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = p;
      const isCurrent = p === techAssignedPage;
      b.style.cssText = 'min-width:30px;height:30px;padding:0 8px;border-radius:8px;cursor:pointer;'
        + "font-size:13px;font-weight:600;font-family:'JetBrains Mono',monospace;"
        + (isCurrent
          ? 'background:var(--teal-deep);color:#fff;border:1px solid var(--teal-deep);'
          : 'background:#fff;color:var(--ink);border:1px solid var(--line);');
      b.addEventListener('click', ()=>{ techAssignedPage = p; renderTechAssignedList(techId); });
      pager.appendChild(b);
    }

    pager.appendChild(step('\u203A', techAssignedPage + 1, techAssignedPage === techTotalPages));

    const info = document.createElement('div');
    info.style.cssText = 'width:100%;text-align:center;font-size:11.5px;color:var(--muted);margin-top:8px;';
    info.textContent = 'Showing ' + (techPageStart + 1) + '\u2013'
      + Math.min(techPageStart + TECH_PER_PAGE, shown.length) + ' of ' + shown.length;
    pager.appendChild(info);

    container.appendChild(pager);
  }
}

function openAssignOverlay(){
  // Opens clean — last time's search term and page would otherwise be waiting
  const search = document.getElementById('techAssignSearch');
  if(search) search.value = '';
  techAssignPage = 1;
  if(currentTechDetailId) renderTechAssignList(currentTechDetailId);
  document.getElementById('techAssignOverlay').style.display = 'flex';
  document.getElementById('techAssignCard').style.display = 'block';
}

function closeAssignOverlay(){
  document.getElementById('techAssignOverlay').style.display = 'none';
  document.getElementById('techAssignCard').style.display = 'none';
  if(currentTechDetailId) renderTechAssignedList(currentTechDetailId);
}

function openTechDetail(t, opts){
  try{ saveOpenProfileEdits(); }catch(e){ weirProblem('openTechDetail', e); }
  opts = opts || {};
  currentTechDetailId = t.id;
  // Today's Route opens on today for a technician opened from the list;
  // Previous / Next technician keeps the date that's showing
  if(!opts.keepScroll) twDateISO = null;
  if(typeof twEndOrder === 'function') twEndOrder();
  // The day filter starts at All days each time this is opened, rather than
  // keeping whichever day was picked last time
  techAssignedDayFilter = '';
  // The overlay must go too, or opening another technician leaves the dark
  // backdrop over the page with nothing on it
  document.getElementById('techAssignOverlay').style.display = 'none';
  document.getElementById('techAssignCard').style.display = 'none';
  techAssignedPage = 1;
  document.getElementById('techDetailName').textContent = t.name;
  document.getElementById('techDetailHeading').textContent = t.name;
  updateTechDetailCount(t.id);
  refreshTechStepButtons();
  document.querySelectorAll('#techTabControl .history-type-btn').forEach(b=>{
    b.classList.toggle('active', b.dataset.techtab === 'profile');
  });
  applyTechTab();
  renderTechProfile(t.id);
  // Show their real sign-in once it is known
  loadTechAccounts().then(ok => { if(ok && currentTechDetailId === t.id) renderTechProfile(t.id); });
  renderTechAssignedList(t.id);
  renderTechAssignList(t.id);
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.getElementById('view-tech-detail').classList.add('active');
  document.querySelectorAll('.tab').forEach(tab=>{
    tab.classList.toggle('active', tab.dataset.view === 'technicians');
  });
  // Stepping to the previous or next technician leaves the page where it was
  // scrolled to; opening one from the list starts at the top
  if(!opts.keepScroll) window.scrollTo({top: 0, behavior: 'smooth'});
}

// Previous and next technician, in the order of the Technicians list, the same
// as a customer's Previous and Next
function stepToTechnician(delta){
  const i = technicians.findIndex(x => x.id === currentTechDetailId);
  if(i === -1) return;
  const target = technicians[i + delta];
  if(!target) return;
  // Stay on whichever tab is open, as stepping through customers does
  const active = document.querySelector('#techTabControl .history-type-btn.active');
  const tab = active ? active.dataset.techtab : 'profile';
  openTechDetail(target, {keepScroll: true});
  if(tab !== 'profile'){
    document.querySelectorAll('#techTabControl .history-type-btn').forEach(b=>{
      b.classList.toggle('active', b.dataset.techtab === tab);
    });
    applyTechTab();
  }
}

function refreshTechStepButtons(){
  const prev = document.getElementById('btnPrevTech');
  const next = document.getElementById('btnNextTech');
  if(!prev || !next) return;
  const i = technicians.findIndex(x => x.id === currentTechDetailId);
  const atStart = i <= 0;
  const atEnd = i === -1 || i >= technicians.length - 1;
  prev.disabled = atStart;
  prev.style.opacity = atStart ? '0.35' : '';
  prev.style.cursor = atStart ? 'not-allowed' : '';
  prev.title = atStart ? 'First technician' : 'Go to ' + (technicians[i - 1].name || 'the previous technician');
  next.disabled = atEnd;
  next.style.opacity = atEnd ? '0.35' : '';
  next.style.cursor = atEnd ? 'not-allowed' : '';
  next.title = atEnd ? 'Last technician' : 'Go to ' + (technicians[i + 1].name || 'the next technician');
}
