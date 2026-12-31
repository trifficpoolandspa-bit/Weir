// app-05-functions-add-a-product-or.js
// Part 5 of 8 of the phone app's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

function awcHasProduct(name){
  const v = String(name || '').trim().toLowerCase();
  return !!v && (lsGet('productsServices') || []).some(p => p && String(p.name || '').trim().toLowerCase() === v);
}

function awcProductWindow(opts){
  opts = opts || {};
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:420px;width:100%;text-align:left;max-height:88vh;overflow-y:auto;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 4px;">Add line item</h3>'
    + '<p data-sub style="font-size:13px;color:var(--muted);margin:0 0 14px;">Pick a category, give it a name and a price, and it’s ready to drop onto any estimate or work order.</p>'
    + '<div class="field"><label>Category</label><select data-cat>'
    + '<option value="">Uncategorized</option><option value="repairs">Repair</option><option value="products">Product</option>'
    + '<option value="services">Service</option><option value="chemicals">Chemical</option></select></div>'
    + '<div class="field"><label>Product or service</label><input data-name placeholder="e.g. Filter replacement"></div>'
    + '<div class="field"><label>Price ($)</label><input data-price type="number" step="0.01" inputmode="decimal" placeholder="0.00"></div>'
    + '<div class="field" data-for="other"><label>Description (optional)</label><textarea data-desc rows="3" placeholder="What’s included. Shows under the line on estimates and work orders."></textarea></div>'
    + '<div class="field" data-for="chem"><label>Unit (optional)</label><input data-unit placeholder="gal, lb, oz, tab…"></div>'
    + '<div class="field" data-for="chem"><label class="inline-check" style="margin:0;"><input type="checkbox" data-extra> Extra charge chemical</label></div>'
    + '<div data-for="extra" style="display:none;">'
    + '<div class="field"><label>Abbreviation</label><input data-abbr maxlength="4" placeholder="e.g. MA">'
    + '<div style="font-size:12px;color:var(--muted);margin-top:4px;">Four characters at most. It has to fit the billing column.</div></div>'
    + '<div class="field"><label>Color</label><div data-dots style="display:flex;gap:10px;flex-wrap:wrap;"></div></div></div>'
    + '<div class="btn-row" style="flex-wrap:nowrap;">'
    + '<button type="button" class="btn btn-primary" data-save style="flex:1 1 0;min-width:0;">Save</button>'
    + '<button type="button" class="btn btn-ghost" data-cancel style="flex:1 1 0;min-width:0;">Cancel</button></div>';
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const q = sel => box.querySelector(sel);
  const cat = q('[data-cat]'), nameEl = q('[data-name]'), priceEl = q('[data-price]'), descEl = q('[data-desc]');
  const unitEl = q('[data-unit]'), extraEl = q('[data-extra]'), abbrEl = q('[data-abbr]');
  if(opts.name !== undefined){
    nameEl.value = opts.name || '';
    if(opts.price !== undefined && opts.price !== null && opts.price !== '') priceEl.value = opts.price;
    if(opts.detail) descEl.value = String(opts.detail).trim();
    q('[data-sub]').textContent = 'From your ' + (opts.from || 'estimate') + '. Check the name and price, add anything else, and it’ll be ready for every estimate and work order after this one.';
  }
  let colour = AWC_EXTRA_COLOURS[0];
  const dots = q('[data-dots]');
  const drawDots = ()=>{
    dots.innerHTML = '';
    AWC_EXTRA_COLOURS.forEach(c=>{
      const d = document.createElement('button');
      d.type = 'button';
      d.setAttribute('aria-label', 'Color');
      d.style.cssText = 'width:36px;height:36px;min-width:36px;padding:0;border-radius:50%;border:3px solid #fff;cursor:pointer;background:' + c + ';'
        + 'box-shadow:0 0 0 ' + (c === colour ? '2px var(--teal-deep)' : '1px var(--line)') + ';';
      d.addEventListener('click', ()=>{ colour = c; drawDots(); });
      dots.appendChild(d);
    });
  };
  drawDots();
  const showFor = ()=>{
    const chem = cat.value === 'chemicals';
    box.querySelectorAll('[data-for="other"]').forEach(el => { el.style.display = chem ? 'none' : ''; });
    box.querySelectorAll('[data-for="chem"]').forEach(el => { el.style.display = chem ? '' : 'none'; });
    q('[data-for="extra"]').style.display = chem && extraEl.checked ? '' : 'none';
  };
  cat.addEventListener('change', showFor);
  extraEl.addEventListener('change', showFor);
  showFor();
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  q('[data-cancel]').addEventListener('click', shut);
  q('[data-save]').addEventListener('click', ()=>{
    const name = nameEl.value.trim();
    if(!name){ showToast('Give it a name first'); nameEl.focus(); return; }
    const chem = cat.value === 'chemicals';
    const extra = chem && extraEl.checked;
    const abbr = abbrEl.value.trim().slice(0, 4);
    if(extra && !abbr){ showToast('Give it an abbreviation for the billing column'); abbrEl.focus(); return; }
    const item = {
      key: 'ps_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      name: name, price: priceEl.value.trim(),
      unit: chem ? unitEl.value.trim() : '', extraCharge: extra, category: cat.value
    };
    if(extra){ item.abbr = abbr; item.extraColor = colour; }
    if(!chem && descEl.value.trim()) item.description = descEl.value.trim();
    const list = lsGet('productsServices') || [];
    list.push(item);
    lsSet('productsServices', list);
    // To the office, so the website's Products & Services has it
    queueSetupSend('productsServices');
    try{ fieldSync(); }catch(e){ weirProblem('awcProductWindow', e); }
    shut();
    showToast(name + ' added');
    if(typeof opts.onSaved === 'function'){ try{ opts.onSaved(item); }catch(e){} }
  });
  setTimeout(()=>{ try{ nameEl.focus(); }catch(e){} }, 50);
}

function awcRenderLines(boxId){
  // The work order's lines, or the quote's (Oct 15): the same rows for both
  const isQuote = boxId === 'awcQuoteLines';
  const box = document.getElementById(isQuote ? 'awcQuoteLines' : 'awcLines');
  if(!box) return;
  const items = isQuote ? awcQuoteLines : awcLineItems;
  const total = isQuote ? awcQuoteTotal : awcTotal;
  box.innerHTML = '';
  items.forEach((item, i)=>{
    const row = document.createElement('div');
    row.className = 'awc-line';
    // The product's description, under the line (Nov 1)
    const detailLine = document.createElement('div');
    detailLine.style.cssText = 'display:' + (item.detail ? 'block' : 'none') + ';font-size:12.5px;color:var(--muted);margin:-2px 44px 10px 4px;white-space:pre-wrap;';
    detailLine.textContent = item.detail || '';
    // The description with its own list of matching products underneath (Oct
    // 15): the phone's built-in list showed nothing while typing
    const descWrap = document.createElement('div');
    descWrap.style.cssText = 'position:relative;flex:2;min-width:0;display:flex;';
    const desc = document.createElement('input');
    desc.placeholder = 'Description';
    desc.value = item.description || '';
    desc.style.cssText = 'flex:1;width:100%;min-width:0;';
    desc.setAttribute('autocomplete', 'off');
    const sug = document.createElement('div');
    sug.className = 'awc-suggest';
    // Opens above the line being typed in (Nov 18), so the keyboard and finger don't cover it
    sug.style.top = 'auto'; sug.style.bottom = '100%'; sug.style.marginTop = '0'; sug.style.marginBottom = '4px';
    sug.style.boxShadow = '0 -4px 14px rgba(15,46,46,0.14)';
    // Across the whole line, not just the description box (Oct 21), so names read in full
    row.style.position = 'relative';
    descWrap.appendChild(desc);
    const qty = document.createElement('input');
    qty.type = 'number'; qty.step = 'any'; qty.inputMode = 'decimal';
    qty.placeholder = 'Qty';
    qty.value = item.qty;
    qty.style.cssText = 'flex:0.6;text-align:center;padding-left:6px;padding-right:6px;';
    const priceWrap = document.createElement('div');
    priceWrap.style.cssText = 'position:relative;flex:1.1;min-width:0;display:flex;';
    const dollar = document.createElement('span');
    dollar.textContent = '$';
    dollar.style.cssText = 'position:absolute;left:10px;top:50%;transform:translateY(-50%);color:var(--muted);font-size:14px;pointer-events:none;';
    const price = document.createElement('input');
    price.type = 'number'; price.step = 'any'; price.inputMode = 'decimal';
    price.placeholder = 'Price';
    price.value = item.price;
    price.style.cssText = 'flex:1;width:100%;padding-left:22px;';
    priceWrap.appendChild(dollar); priceWrap.appendChild(price);
    const hideSug = ()=>{ sug.style.display = 'none'; sug.innerHTML = ''; };
    const showSug = ()=>{
      const t = desc.value.trim().toLowerCase();
      if(!t){ hideSug(); return; }
      const named = (lsGet('productsServices') || []).filter(p => p && p.name && String(p.name).toLowerCase().includes(t) && String(p.name) !== desc.value);
      named.sort((x, y)=>{
        const xs = String(x.name).toLowerCase().startsWith(t) ? 0 : 1, ys = String(y.name).toLowerCase().startsWith(t) ? 0 : 1;
        return xs - ys || String(x.name).localeCompare(String(y.name));
      });
      sug.innerHTML = '';
      named.slice(0, 8).forEach(p=>{
        const opt = document.createElement('div');
        opt.style.cssText = 'display:flex;align-items:center;gap:10px;padding:11px 14px;font-size:15px;';
        const nm = document.createElement('span');
        // A name too long for the line scrolls across (Oct 21)
        nm.style.cssText = 'flex:1;min-width:0;font-weight:600;overflow:hidden;white-space:nowrap;';
        nm.textContent = p.name;
        opt.appendChild(nm);
        requestAnimationFrame(()=>{ try{ marqueeIfCut(nm); }catch(e){} });
        if(p.price !== undefined && p.price !== null && p.price !== ''){
          const pr = document.createElement('span');
          pr.style.cssText = "flex-shrink:0;font-size:13.5px;font-weight:700;color:var(--ink);font-family:'JetBrains Mono',monospace;";
          pr.textContent = '$' + (Number(p.price) || 0).toFixed(2);
          opt.appendChild(pr);
        }
        opt.addEventListener('mousedown', e=>{
          e.preventDefault();
          desc.value = p.name;
          desc.dispatchEvent(new Event('input', {bubbles: true}));
          hideSug();
          try{ desc.blur(); }catch(err){}
        });
        sug.appendChild(opt);
      });
      sug.style.display = sug.children.length ? 'block' : 'none';
    };
    desc.addEventListener('input', ()=>{
      item.description = desc.value;
      // Anything entered starts with a quantity of one
      if(desc.value.trim() && (item.qty === '' || item.qty == null || parseFloat(item.qty) === 0)){
        item.qty = 1; qty.value = 1;
      }
      // A product or service brings its price, as on the website
      const match = (lsGet('productsServices') || []).find(p => p && p.name === desc.value);
      if(match){
        item.price = match.price == null ? '' : match.price;
        price.value = item.price;
      }
      // Its description from Products & Services goes with the line (Nov 1)
      const det = match && String(match.description || '').trim();
      if(det) item.detail = det; else delete item.detail;
      detailLine.textContent = item.detail || '';
      detailLine.style.display = item.detail ? 'block' : 'none';
      total();
    });
    desc.addEventListener('input', showSug);
    desc.addEventListener('focus', showSug);
    desc.addEventListener('blur', ()=> setTimeout(hideSug, 200));
    qty.addEventListener('input', ()=>{ item.qty = qty.value; total(); });
    price.addEventListener('input', ()=>{ item.price = price.value; total(); });
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'awc-x';
    x.textContent = '×';
    x.setAttribute('aria-label', 'Remove line item');
    x.addEventListener('click', ()=>{ items.splice(i, 1); awcRenderLines(boxId); });
    row.appendChild(descWrap); row.appendChild(qty); row.appendChild(priceWrap); row.appendChild(x); row.appendChild(sug);
    box.appendChild(row);
    box.appendChild(detailLine);
    // Not in Products & Services (Nov 1): a button under the line opens Add
    // line item with the line's name, price and description filled in
    const addPs = document.createElement('button');
    addPs.type = 'button';
    addPs.innerHTML = '<span style="font-size:15px;line-height:1;margin-right:5px;">+</span>Add to Products &amp; Services';
    addPs.style.cssText = 'display:none;align-items:center;width:auto;margin:-2px 0 10px 2px;padding:6px 12px;border-radius:999px;'
      + 'border:1.5px solid #9CC5BF;background:var(--teal-pale);color:var(--teal-deep);font-size:13px;font-weight:700;cursor:pointer;';
    const drawAddPs = ()=>{ addPs.style.display = desc.value.trim() && !awcHasProduct(desc.value) ? 'inline-flex' : 'none'; };
    addPs.addEventListener('click', ()=>{
      awcProductWindow({name: desc.value.trim(), price: item.price, detail: item.detail, from: isQuote ? 'estimate' : 'work order', onSaved: saved=>{
        if(saved.name !== desc.value){ item.description = saved.name; desc.value = saved.name; }
        drawAddPs();
      }});
    });
    desc.addEventListener('input', drawAddPs);
    drawAddPs();
    box.appendChild(addPs);
  });
  total();
}

// The website's quote, made on the phone. The same email (Approve, Decline and
// Download quote), the same numbering, and the same record: it's sent to the
// office whole (pushOfficeWork, kind 'quote'), so the website's Quotes → Current,
// Alerts and the customer's Quotes & Orders have it, and quotes made on the
// website show here.
function awcCompanyName(){
  const n = String(lsGet('companyName') || '').trim();
  return n || 'Your pool service';
}

function awcQuoteNumberText(n){ return String(n).padStart(4, '0'); }

function awcQuotes(){ return (lsGet('workOrders') || []).filter(w => w && w.id && (w.type || 'Quote') === 'Quote'); }

function awcNextQuoteNumber(){
  const used = awcQuotes().reduce((m, w) => Math.max(m, Number(w.number) || 0), 0);
  return Math.max(used, Number(lsGet('quoteCounter')) || 0) + 1;
}

function awcShowQuoteNumber(){
  const el = document.getElementById('awcQuoteNumber');
  if(el) el.innerHTML = '<span class="num-hash">#</span>' + awcQuoteNumberText(awcNextQuoteNumber());
}

function awcQuoteTotal(){
  const total = awcQuoteLines.reduce((sum, it) => sum + (parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), 0);
  const el = document.getElementById('awcQuoteTotal');
  if(el) el.textContent = '$' + total.toFixed(2);
  return total;
}

function awcQuoteExpiresDays(){
  const n = Math.round(Number((document.getElementById('awcQuoteExpires') || {}).value));
  return n >= 1 && n <= 365 ? n : AWC_QUOTE_ANSWER_DAYS;
}

function awcQuoteEmailStyle(){
  return Object.assign({}, AWC_QUOTE_EMAIL_DEFAULTS, lsGet('quoteEmailStyle') || {});
}

function awcQuoteLinkCanDownload(url){
  const m = String(url || '').match(/[?&]t=([0-9a-f]+)/);
  return !!(m && awcQuoteCanDownload[m[1]]);
}

// The quote's secret code on the server, as the website makes it: the
// customer's Approve or Decline is recorded against it, and its breakdown is
// what Download quote gives them (snippet 34)
async function awcRegisterQuote(quoteId, expiresDays, details){
  try{
    const company = deviceGet('company');
    if(!company || !company.id) return null;
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    const token = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    const put = withDetails => fieldAuthed('/rest/v1/quote_responses?on_conflict=company_id,quote_id', {
      method: 'POST',
      headers: {'Prefer': 'resolution=merge-duplicates,return=minimal'},
      body: JSON.stringify(Object.assign({company_id: company.id, quote_id: quoteId, token: token, outcome: null,
        responded_at: null, created_at: new Date().toISOString()},
        expiresDays && expiresDays !== AWC_QUOTE_ANSWER_DAYS ? {expires_days: expiresDays} : {},
        withDetails ? {details: details} : {}))
    });
    let res = await put(!!details);
    let canDownload = !!details && res.ok;
    // A server without snippet 34 yet: still Approve and Decline, no Download
    if(details && !res.ok && !res.offline){ res = await put(false); canDownload = false; }
    if(!res.ok) return null;
    awcQuoteCanDownload[token] = canDownload;
    return new URL('quote-response.html', location.href).href.split('?')[0]
      + '?s=' + encodeURIComponent(FIELD_SUPABASE_URL) + '&t=' + token;
  }catch(e){ return null; }
}

function awcWireQuote(){
  document.getElementById('awcQuoteDate').value = '';   // set by hand (Oct 21)
  awcWireSearch('awcQuoteSearch', 'awcQuoteSuggest', ()=> awcQuoteCustomers, id=>{ awcQuoteCustomers.push(id); awcRenderChips(); }, true);
  document.getElementById('awcQuoteAddLine').addEventListener('click', ()=>{
    awcQuoteLines.push({description: '', qty: '', price: ''});
    awcRenderLines('awcQuoteLines');
  });
  // (+ Filter clean is gone from quotes, Oct 21; the button isn't drawn)
  if(document.getElementById('awcQuoteAddFilterClean')) document.getElementById('awcQuoteAddFilterClean').addEventListener('click', ()=>{
    awcPickFilterCleans(picks=>{
      picks.forEach(({product, count})=>{
        for(let i = 0; i < count; i++){
          const item = {description: product ? product.name : 'Filter clean', qty: '1',
            price: product && product.price != null && product.price !== '' ? String(product.price) : '', filterClean: true};
          const blank = awcQuoteLines.findIndex(li => !String(li.description || '').trim() && !String(li.price || '').trim());
          if(blank !== -1) awcQuoteLines[blank] = item; else awcQuoteLines.push(item);
        }
      });
      awcRenderLines('awcQuoteLines');
    });
  });
  document.getElementById('awcQuoteSend').addEventListener('click', awcSendQuote);
  // Asks first (Oct 22)
  document.getElementById('awcQuoteClear').addEventListener('click', async ()=>{
    const ok = await confirmDialog('Are you sure you want to clear this estimate? Everything filled in will be removed.', 'Clear');
    if(ok) awcClearQuote();
  });
  document.getElementById('awcQuoteCustomize').addEventListener('click', awcCustomizeQuoteEmail);
  awcRenderLines('awcQuoteLines');
  awcShowQuoteNumber();
}

function awcClearQuote(){
  awcQuoteCustomers = [];
  awcQuoteLines = [{description: '', qty: '', price: ''}];
  document.getElementById('awcQuoteSearch').value = '';
  document.getElementById('awcQuoteNotes').value = '';
  document.getElementById('awcQuoteName').value = '';
  document.getElementById('awcQuoteDate').value = '';   // set by hand (Oct 21)
  awcClearNeeds('awcQuoteForm');
  document.getElementById('awcQuoteExpires').value = String(AWC_QUOTE_ANSWER_DAYS);
  awcRenderChips(); awcRenderLines('awcQuoteLines'); awcShowQuoteNumber();
}

// ---- What a job needs before it goes out (Oct 21) ----
// Each missing thing gets a red ring and a line under it saying what's needed,
// all at once; it clears as soon as it's filled in. after = where the line goes.
function awcNeedIt(el, msg, after){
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

function awcClearNeeds(formId){
  const root = document.getElementById(formId) || document;
  root.querySelectorAll('.need-it').forEach(el => el.classList.remove('need-it'));
  root.querySelectorAll('.need-msg').forEach(m => m.remove());
}

function awcHasAll(formId, checks){
  awcClearNeeds(formId);
  const missing = checks.filter(c => c[0]);
  missing.forEach(c => awcNeedIt(c[1], c[2], c[3]));
  if(missing.length) showToast(missing.length === 1 ? missing[0][2] : 'Fill in what’s marked in red first');
  return !missing.length;
}

async function awcSendQuote(){
  const btn = document.getElementById('awcQuoteSend');
  if(btn.disabled) return;
  const picked = awcQuoteCustomers.map(id => (customers || []).find(c => c && String(c.id) === String(id))).filter(Boolean);
  const items = awcQuoteLines.filter(it => it && String(it.description || '').trim())
    .map(it => Object.assign({}, it, {description: String(it.description).trim()}));
  // A date, a customer and a line item, all marked at once (Oct 21); a name
  // and notes can wait
  {
    const dateEl = document.getElementById('awcQuoteDate');
    const firstLine = document.querySelector('#awcQuoteLines input');
    const addLine = document.getElementById('awcQuoteAddLine');
    if(!awcHasAll('awcQuoteForm', [
      [!picked.length, document.getElementById('awcQuoteSearch'), 'Add a customer.'],
      [!items.length, firstLine || addLine, 'Add a line item.', firstLine ? document.getElementById('awcQuoteLines') : addLine.parentNode]
    ])) return;
  }
  if(!picked.some(c => c.email)){
    showToast(picked.length === 1 ? 'This customer has no email on file' : 'None of these customers has an email on file');
    return;
  }
  btn.disabled = true;
  const label = btn.textContent;
  btn.textContent = 'Sending…';
  const notes = document.getElementById('awcQuoteNotes').value.trim();
  const name = document.getElementById('awcQuoteName').value.trim();
  const total = items.reduce((sum, it) => sum + (parseFloat(it.qty) || 0) * (parseFloat(it.price) || 0), 0);
  const dateISO = todayDateStr();   // the day it's sent (Oct 27)
  const dateText = (dateISO ? new Date(dateISO + 'T12:00:00') : new Date())
    .toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'});
  const expiresDays = awcQuoteExpiresDays();
  let sent = 0;
  const notSent = [];
  try{
    for(const c of picked){
      if(!c.email){ notSent.push((c.name || 'Customer') + ' (no email on file)'); continue; }
      const quoteId = 'wo_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const number = awcNextQuoteNumber();
      const details = awcQuoteDownloadDetails(c, 'Quote', dateText, items, total, notes, number, expiresDays, name);
      // The Approve and Decline buttons need the estimate's code on the server (Nov 18):
      // tried twice, and an estimate never goes out without them
      let respondUrl = await awcRegisterQuote(quoteId, expiresDays, details);
      if(!respondUrl) respondUrl = await awcRegisterQuote(quoteId, expiresDays, details);
      if(!respondUrl){ notSent.push((c.name || 'Customer') + ' (couldn\u2019t set up Approve and Decline, no signal)'); continue; }
      lsSet('quoteCounter', number);
      queueSetupSend('quoteCounter');
      const html = awcQuoteEmailHtml(c, 'Quote', dateText, items, total, notes, null, respondUrl, number, expiresDays);
      const subject = 'Estimate from ' + awcCompanyName() + ' — ' + c.name;
      const res = await fieldAuthed('/functions/v1/send-report', {
        method: 'POST',
        body: JSON.stringify({to: customerEmailTo(c), subject: subject, html: html, customerId: c.id, kind: 'quote'})
      });
      const ok = !!res.ok;
      // Kept as the website keeps it, and sent to the office whole
      const list = lsGet('workOrders') || [];
      list.push(Object.assign({
        number: number, name: name, emailHtml: html, emailSubject: subject, id: quoteId,
        customerId: c.id, type: 'Quote', lineItems: items.map(it => Object.assign({}, it)), notes: notes,
        total: total, date: dateISO, createdAt: new Date().toISOString(), status: ok ? 'sent' : 'draft'
      }, expiresDays ? {expiresDays: expiresDays} : {}));
      lsSet('workOrders', list);
      queueOfficeWork('quote', quoteId);
      if(ok) sent++;
      else notSent.push((c.name || 'Customer') + (res.offline ? ' (no signal)' : ''));
    }
  } finally {
    btn.disabled = false;
    btn.textContent = label;
  }
  try{ fieldSync(); }catch(e){}
  if(!notSent.length){
    showToast('Estimate sent to ' + (sent === 1 ? (picked[0].name || 'the customer') : sent + ' customers'));
    awcClearQuote();
  } else {
    showToast((sent ? 'Sent to ' + sent + '. ' : '') + 'Not sent: ' + notSent.join(', ') + ' — try again with a connection.');
    awcShowQuoteNumber();
  }
}

async function awcCheckQuoteAnswers(){
  if(Date.now() - awcAnswersAt < 30000) return;
  awcAnswersAt = Date.now();
  try{
    const res = await fieldAuthed('/rest/v1/quote_responses?select=quote_id,outcome,responded_at,details&outcome=not.is.null', {method: 'GET'});
    if(!res.ok || !Array.isArray(res.body)) return;
    const list = lsGet('workOrders') || [];
    let changed = false;
    res.body.forEach(a=>{
      const w = list.find(x => x && x.id === a.quote_id);
      if(!w) return;
      const approved = a.outcome === 'approved';
      // Each line's answer (Nov 1): 'approved', 'denied' or null, in line order
      const lines = a.details && Array.isArray(a.details.answers) ? a.details.answers.map(x => x === 'approved' || x === 'denied' ? x : null) : null;
      const sameLines = JSON.stringify(lines || null) === JSON.stringify(w.lineAnswers || null);
      if(w.closed && !w.expired && !!w.approved === approved && !!w.denied === !approved && sameLines) return;
      if(lines) w.lineAnswers = lines; else delete w.lineAnswers;
      w.closed = true; w.approved = approved; w.denied = !approved; w.expired = false;
      w[approved ? 'approvedAt' : 'deniedAt'] = a.responded_at || new Date().toISOString();
      w.answeredByCustomer = true;
      queueOfficeWork('quote', w.id);
      changed = true;
    });
    if(changed){
      lsSet('workOrders', list);
      if(awcKind === 'Quote' && awcView === 'current') awcRenderQuoteCurrent();
    }
  }catch(e){ weirProblem('awcCheckQuoteAnswers', e); }
}

function awcQuoteStatus(w){
  const days = Number(w.expiresDays) || AWC_QUOTE_ANSWER_DAYS;
  const sentAt = new Date(w.createdAt || 0).getTime();
  // Some lines approved, some not (Nov 1)
  if(w.approved){ const lt = quoteLineTally(w); return {key: 'approved', text: lt.mixed ? 'APPROVED ' + lt.yes + ' OF ' + lt.of : 'APPROVED', colour: '#3E8F5F'}; }
  if(w.denied) return {key: 'declined', text: 'DECLINED', colour: '#B8492E'};
  if(w.expired || (sentAt && Date.now() - sentAt > days * 86400000)) return {key: 'expired', text: 'EXPIRED', colour: '#8A9997'};
  if(w.status === 'draft') return {key: 'draft', text: 'NOT SENT', colour: '#B8492E'};
  return {key: 'pending', text: 'PENDING', colour: '#B07D1A'};
}

function awcRenderQuoteCurrent(){
  const box = document.getElementById('awcCurList');
  if(!box) return;
  awcCheckQuoteAnswers();
  const day = iso => iso ? new Date(iso).toLocaleDateString(undefined, {month: 'short', day: 'numeric'}) : '';
  const recent = Date.now() - 30 * 86400000;
  const rows = awcQuotes().map(w => ({w: w, st: awcQuoteStatus(w)})).filter(({w, st})=>{
    if(st.key === 'pending' || st.key === 'draft') return true;
    if(st.key === 'approved' || st.key === 'declined'){
      const at = new Date(w.approvedAt || w.deniedAt || 0).getTime();
      return at >= recent;
    }
    return false;
  }).sort((a, b) => String(b.w.createdAt || '').localeCompare(String(a.w.createdAt || '')));
  box.innerHTML = '';
  if(!rows.length){
    box.innerHTML = '<div style="font-size:13.5px;color:var(--muted);padding:12px 2px;">No estimates waiting on an answer.</div>';
    return;
  }
  rows.slice(0, awcShown).forEach(({w, st})=>{
    const row = document.createElement('div');
    row.className = 'awc-row';
    row.style.cursor = 'pointer';
    const top = document.createElement('div');
    top.style.cssText = 'display:flex;align-items:center;gap:8px;';
    const nm = document.createElement('b');
    nm.style.cssText = 'font-size:15px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;';
    nm.textContent = awcCustName(w.customerId) || 'Customer';
    const badge = document.createElement('span');
    badge.style.cssText = 'margin-left:auto;flex-shrink:0;display:inline-flex;justify-content:center;min-width:82px;padding:4px 8px;'
      + 'border-radius:7px;font-size:10.5px;font-weight:700;letter-spacing:.04em;color:#fff;background:' + st.colour + ';';
    badge.textContent = st.text;
    top.appendChild(nm); top.appendChild(badge);
    const what = document.createElement('div');
    what.style.cssText = 'font-size:13px;color:var(--muted);margin-top:3px;';
    const title = w.name || (w.lineItems || []).map(li => li && li.description).filter(Boolean).join(', ');
    what.textContent = ['Estimate' + (w.number ? ' #' + awcQuoteNumberText(w.number) : ''), title, '$' + (Number(w.total) || 0).toFixed(2)]
      .filter(Boolean).join(' · ');
    const when = document.createElement('div');
    when.style.cssText = 'font-size:12.5px;color:var(--muted);margin-top:2px;';
    const days = Number(w.expiresDays) || AWC_QUOTE_ANSWER_DAYS;
    when.textContent = st.key === 'approved' ? 'Approved ' + day(w.approvedAt)
      : st.key === 'declined' ? 'Declined ' + day(w.deniedAt)
      : st.key === 'draft' ? 'Not emailed yet'
      : 'Sent ' + day(w.createdAt) + ' · expires ' + day(new Date(new Date(w.createdAt).getTime() + days * 86400000).toISOString());
    row.appendChild(top); row.appendChild(what); row.appendChild(when);
    row.addEventListener('click', ()=> awcOpenQuote(w));
    box.appendChild(row);
  });
  awcMoreButton(box, rows.length, awcRenderQuoteCurrent);
}

// A quote as the customer got it, with Copy to a new quote
function awcOpenQuote(w){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const card = document.createElement('div');
  card.className = 'confirm-box';
  card.style.cssText = 'max-width:560px;width:100%;display:flex;flex-direction:column;max-height:88vh;';
  const h = document.createElement('h3');
  h.style.cssText = 'font-size:16px;margin:0 0 4px;';
  h.textContent = 'Estimate' + (w.number ? ' #' + awcQuoteNumberText(w.number) : '') + ' — ' + (awcCustName(w.customerId) || 'Customer');
  const sub = document.createElement('p');
  sub.style.cssText = 'font-size:12.5px;color:var(--muted);margin:0 0 10px;';
  sub.textContent = w.createdAt ? 'Sent ' + new Date(w.createdAt).toLocaleString() : '';
  const frame = document.createElement('iframe');
  frame.style.cssText = 'flex:1;min-height:360px;width:100%;border:1px solid var(--line);border-radius:10px;background:#F4F6F5;';
  frame.setAttribute('sandbox', '');
  frame.srcdoc = w.emailHtml ? quoteHtmlForLook(w.emailHtml, w.lineAnswers) : quoteHtmlForLook(awcQuoteEmailHtml((customers || []).find(c => c && c.id === w.customerId) || {name: 'Customer'},
    'Quote', w.date || '', w.lineItems || [], Number(w.total) || 0, w.notes || '', null, awcSampleRespondUrl(), w.number), w.lineAnswers);
  const btns = document.createElement('div');
  btns.className = 'btn-row';
  btns.style.cssText = 'margin-top:12px;flex-wrap:nowrap;';
  const copy = document.createElement('button');
  copy.type = 'button'; copy.className = 'btn btn-ghost'; copy.style.cssText = 'flex:1 1 0;min-width:0;';
  copy.textContent = 'Copy to a new estimate';
  const close = document.createElement('button');
  close.type = 'button'; close.className = 'btn btn-primary'; close.style.cssText = 'flex:1 1 0;min-width:0;';
  close.textContent = 'Close';
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  close.addEventListener('click', shut);
  copy.addEventListener('click', ()=>{
    shut();
    awcQuoteCustomers = w.customerId ? [w.customerId] : [];
    awcQuoteLines = (w.lineItems || []).map(li => Object.assign({}, li));
    if(!awcQuoteLines.length) awcQuoteLines = [{description: '', qty: '', price: ''}];
    document.getElementById('awcQuoteName').value = w.name || '';
    document.getElementById('awcQuoteNotes').value = w.notes || '';
    document.getElementById('awcQuoteDate').value = '';   // set by hand (Oct 21)
    awcView = 'main'; awcApply();
    awcRenderChips(); awcRenderLines('awcQuoteLines');
    showToast('Copied — change anything, then Send to customer');
  });
  btns.appendChild(copy); btns.appendChild(close);
  card.appendChild(h); card.appendChild(sub); card.appendChild(frame); card.appendChild(btns);
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

// The top and bottom of a quote email, the same settings as the website's
// Customize email (kept for the company, so both use them)
function awcCustomizeQuoteEmail(){
  const q = awcQuoteEmailStyle();
  const report = lsGet('reportEmailStyle') || {};
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const card = document.createElement('div');
  card.className = 'confirm-box';
  card.style.cssText = 'max-width:440px;width:100%;max-height:88vh;overflow-y:auto;';
  card.innerHTML = '<h3 style="font-size:17px;margin:0 0 4px;">Customize email</h3>'
    + '<p style="font-size:13px;color:var(--muted);margin:0 0 14px;">The top and bottom of every estimate email, here and on the website.</p>'
    + '<div class="field"><label>Header</label><input data-f="header"></div>'
    + '<div class="field"><label>Line under the header (optional)</label><input data-f="subheader" placeholder="e.g. Licensed &amp; insured"></div>'
    + '<div class="field"><label>Body (optional)</label><textarea data-f="body" rows="4" placeholder="A few words above the estimate"></textarea>'
    + '<div style="font-size:11.5px;color:var(--muted);margin-top:4px;">Shows under the customer\u2019s name and address, above the items. {first name} becomes the customer\u2019s first name.</div></div>'
    + '<div class="field"><label>Closing line</label><textarea data-f="closing" rows="2"></textarea></div>'
    + '<div class="field"><label>Sign-off</label><input data-f="signoff"></div>'
    + '<label class="inline-check" style="margin:2px 0 16px;"><input type="checkbox" data-f="showContact"> Show phone, email and website</label>'
    + '<div class="btn-row" style="flex-wrap:nowrap;margin-bottom:10px;">'
    + '<button type="button" class="btn btn-ghost" data-preview style="flex:1 1 0;min-width:0;">Preview</button>'
    + '<button type="button" class="btn btn-ghost" data-reset style="flex:1 1 0;min-width:0;">Reset to default</button></div>'
    // Save and Cancel side by side, the same width as Preview and Reset (Oct 22)
    + '<div class="btn-row" style="flex-wrap:nowrap;">'
    + '<button type="button" class="btn btn-primary" data-save style="flex:1 1 0;min-width:0;">Save</button>'
    + '<button type="button" class="btn btn-ghost" data-cancel style="flex:1 1 0;min-width:0;">Cancel</button></div>';
  const f = k => card.querySelector('[data-f="' + k + '"]');
  const fill = v=>{
    f('header').value = v.header || '';
    f('header').placeholder = awcCompanyName();
    f('subheader').value = v.subheader || '';
    f('body').value = v.body || '';
    f('closing').value = v.closing || '';
    f('signoff').value = v.signoff !== null && v.signoff !== undefined ? v.signoff
      : (report.signoff !== undefined ? report.signoff : 'Thank you for your business.');
    f('showContact').checked = v.showContact !== false;
  };
  const values = ()=> ({header: f('header').value, subheader: f('subheader').value, body: f('body').value, closing: f('closing').value,
    signoff: f('signoff').value, showContact: f('showContact').checked});
  fill(q);
  const shut = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  card.querySelector('[data-cancel]').addEventListener('click', shut);
  card.querySelector('[data-reset]').addEventListener('click', ()=> fill(AWC_QUOTE_EMAIL_DEFAULTS));
  card.querySelector('[data-save]').addEventListener('click', ()=>{
    lsSet('quoteEmailStyle', values());
    queueSetupSend('quoteEmailStyle');
    try{ fieldSync(); }catch(e){ weirProblem('awcCustomizeQuoteEmail', e); }
    shut();
    showToast('Estimate email saved');
  });
  card.querySelector('[data-preview]').addEventListener('click', ()=>{
    const sample = {name: 'Sample Customer', address: '123 Main St'};
    const html = awcQuoteEmailHtml(sample, 'Quote', new Date().toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'}),
      [{description: 'Variable-speed pump', qty: 1, price: 1249}, {description: 'Install labor', qty: 2, price: 95}],
      1439, 'Sample notes.', values(), awcSampleRespondUrl(), awcNextQuoteNumber(), awcQuoteExpiresDays());
    const pv = document.createElement('div');
    pv.className = 'confirm-overlay';
    pv.style.zIndex = '400';
    const pc = document.createElement('div');
    pc.className = 'confirm-box';
    pc.style.cssText = 'max-width:560px;width:100%;display:flex;flex-direction:column;max-height:88vh;';
    const fr = document.createElement('iframe');
    fr.setAttribute('sandbox', '');
    fr.style.cssText = 'flex:1;min-height:420px;width:100%;border:1px solid var(--line);border-radius:10px;';
    fr.srcdoc = quoteHtmlForLook(html);
    const done = document.createElement('button');
    done.type = 'button'; done.className = 'btn btn-primary'; done.style.marginTop = '12px'; done.textContent = 'Close';
    done.addEventListener('click', ()=> pv.remove());
    pc.appendChild(fr); pc.appendChild(done); pv.appendChild(pc);
    document.body.appendChild(pv);
  });
  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

// A sample answer link for previews (Nov 18): the Approve, Decline, Download and
// Send a message buttons show as the customer will see them; nothing in them can be pressed
function awcSampleRespondUrl(){
  const t = '0123456789abcdef0123456789abcdef';
  awcQuoteCanDownload[t] = true;
  return new URL('quote-response.html', location.href).href.split('?')[0] + '?s=sample&t=' + t;
}

function awcQuoteEmailHtml(customer, type, dateText, items, total, notes, styleOverride, respondUrl, quoteNumber, expiresDays){
  const style = lsGet('reportEmailStyle') || {};
  const q = styleOverride || awcQuoteEmailStyle();
  const colour = style.colour || '#134E4A';
  const company = awcCompanyName();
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
      + '<td style="' + cell + 'color:#16302E;">' + awcEsc(item.description)
        + (item.detail ? '<div style="font-size:12.5px;color:#6B7B79;margin-top:3px;line-height:1.4;white-space:pre-wrap;">' + awcEsc(item.detail) + '</div>' : '') + '</td>'
      + '<td style="' + cell + 'color:#4A5A58;text-align:center;white-space:nowrap;">' + awcEsc(String(qty)) + '</td>'
      + '<td style="' + cell + 'color:#4A5A58;text-align:right;white-space:nowrap;">' + money(price) + '</td>'
      + '<td style="' + cell + 'color:#16302E;font-weight:600;text-align:right;white-space:nowrap;">' + money(qty * price) + '</td>'
      + '</tr>';
  }).join('');

  const bits = [];
  const plain = t => '<span style="color:#4A5A58;text-decoration:none;">' + awcEsc(t) + '</span>';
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
    + '<tr><td style="background:' + awcEsc(colour) + ';padding:22px 26px;">'
    + '<div style="font-size:19px;font-weight:700;color:#FFFFFF;">' + awcEsc(headerText) + '</div>'
    + ((q.subheader || '').trim() ? '<div style="font-size:13px;color:#FFFFFF;opacity:0.85;margin-top:4px;">'
        + awcEsc(q.subheader.trim()) + '</div>' : '')
    + '</td></tr>'
    // What, who and when
    + '<tr><td style="padding:24px 26px 0;">'
    // The top line: QUOTE, with the quote's number just to its right
    + '<div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">'
    + awcEsc(kindLabel(type))
    // The number as on the form: large, with a light # (Oct 2)
    + (quoteNumber ? '<span style="display:inline-block;vertical-align:middle;margin-left:10px;'
        + 'font-family:\'Space Grotesk\',Arial,Helvetica,sans-serif;font-size:22px;font-weight:700;letter-spacing:-0.01em;color:#0E4A4D;text-transform:none;line-height:1;">'
        + '<span style="color:#A9BCB9;font-weight:500;">#</span>' + awcEsc(awcQuoteNumberText(quoteNumber)) + '</span>' : '')
    + '</div>'
    + '<div style="font-size:17px;font-weight:700;color:#16302E;">' + awcEsc(customer.name) + '</div>'
    + (customer.address ? '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + awcEsc(customer.address) + '</div>' : '')
    + '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + awcEsc(dateText) + '</div>'
    + '</td></tr>'
    // The body (Nov 1): a soft panel under the customer, above the items
    + (quoteBodyText(q.body, customer) ? '<tr><td style="padding:20px 26px 0;"><div style="font-size:14.5px;color:#33463F;line-height:1.6;white-space:pre-wrap;padding:16px 18px;background:#F6F9F8;border-radius:10px;">' + awcEsc(quoteBodyText(q.body, customer)) + '</div></td></tr>' : '')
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
        + '<div style="font-size:14px;color:#4A5A58;line-height:1.5;white-space:pre-wrap;">' + awcEsc(notes) + '</div></td></tr>' : '')
    // Footer
    + '<tr><td style="padding:26px;">'
    // How long this quote is good for (quotes sent with a set number of days)
    + (expiresDays ? '<div style="font-size:13.5px;color:#4A5A58;margin:0 0 4px;">This estimate expires in <strong>'
        + expiresDays + (expiresDays === 1 ? ' day' : ' days') + '</strong>, on '
        + awcEsc(new Date(Date.now() + expiresDays * 24 * 60 * 60 * 1000).toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'}))
        + '.</div>' : '')
    // Approve / Deny, when the quote can take an answer
    + (respondUrl ? '<table role="presentation" cellpadding="0" cellspacing="0" style="margin:18px 0 6px;width:100%;"><tr>'
        + '<td style="padding-right:6px;width:50%;"><a href="' + respondUrl + '&a=approve" style="display:block;text-align:center;padding:13px 10px;border-radius:10px;background:' + colour + ';color:#ffffff;font-weight:700;font-size:15px;text-decoration:none;">Approve</a></td>'
        + '<td style="padding-left:6px;width:50%;"><a href="' + respondUrl + '&a=deny" style="display:block;text-align:center;padding:13px 10px;border-radius:10px;background:#B8492E;color:#ffffff;border:1.5px solid #B8492E;font-weight:700;font-size:15px;text-decoration:none;">Decline</a></td>'
        + '</tr></table>'
        // Download quote (Oct 15): the breakdown as a PDF to keep
        + (!awcQuoteLinkCanDownload(respondUrl) ? '' : '<a href="' + respondUrl + '&a=download" style="display:block;text-align:center;margin:12px 0 6px;padding:12px 10px;border-radius:10px;'
        + 'background:#F1F8F7;color:' + awcEsc(colour) + ';border:1.5px solid #BFDCD8;font-weight:700;font-size:14.5px;text-decoration:none;">'
        + '&#8615;&nbsp; Download ' + awcEsc(kindLabel(type || 'Quote').toLowerCase()) + ' (PDF)</a>')
        // Send a message (Oct 22): the customer asks something without answering
        + '<a href="' + respondUrl + '&a=message" style="display:block;text-align:center;margin:12px 0 6px;padding:12px 10px;border-radius:10px;'
        + 'background:#F1F8F7;color:' + awcEsc(colour) + ';border:1.5px solid #BFDCD8;font-weight:700;font-size:14.5px;text-decoration:none;">'
        + '&#9993;&nbsp; Send a message</a>' : '')
    + (((q.closing || '').trim() || signoff) ? '<div style="font-size:14px;color:#4A5A58;padding-top:18px;border-top:1px solid #E6E9E8;white-space:pre-wrap;">'
        + awcEsc((q.closing || '').trim())
        + ((q.closing || '').trim() && signoff ? '<br>' : '') + (signoff ? awcEsc(signoff) : '') + '</div>' : '')
    + '<div style="font-size:13.5px;font-weight:600;color:#16302E;margin-top:10px;">' + awcEsc(company) + '</div>'
    + (bits.length ? '<div style="font-size:12.5px;color:#4A5A58;margin-top:4px;">' + bits.join(' &nbsp;&middot;&nbsp; ') + '</div>' : '')
    + (lsGet('licenseNumber') ? '<div style="font-size:11.5px;color:#8A9997;margin-top:3px;">License ' + awcEsc(lsGet('licenseNumber')) + '</div>' : '')
    + '</td></tr>'
    + '</table></td></tr></table></body></html>');
}

function awcQuoteDownloadDetails(customer, type, dateText, items, total, notes, quoteNumber, expiresDays, quoteName){
  const style = lsGet('reportEmailStyle') || {};
  const q = awcQuoteEmailStyle();
  const signoff = q.signoff !== null && q.signoff !== undefined ? q.signoff
    : (style.signoff !== undefined ? style.signoff : 'Thank you for your business.');
  const expiresOn = expiresDays
    ? new Date(Date.now() + expiresDays * 86400000).toLocaleDateString(undefined, {month: 'long', day: 'numeric', year: 'numeric'})
    : '';
  return {
    v: 1,
    type: type || 'Quote',
    number: quoteNumber ? awcQuoteNumberText(quoteNumber) : '',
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
      name: awcCompanyName(),
      phone: q.showContact !== false ? (lsGet('accountPhone') || '') : '',
      email: q.showContact !== false ? (lsGet('accountEmail') || '') : '',
      website: q.showContact !== false ? (lsGet('businessWebsite') || '') : '',
      license: lsGet('licenseNumber') || ''
    },
    signoff: signoff || ''
  };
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
  const host0 = el;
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
        // The spot tapped stays where it is on the screen and the marker goes in there (Dec 22): the old marker
        // coming out above would otherwise slide the list under the finger
        const wasAt = g.getBoundingClientRect().top;
        draw();
        const j = host0().querySelector('.rp-job');
        if(!j) return;
        let dy = j.getBoundingClientRect().top - wasAt;
        for(let n = j.parentElement; n && n !== document.body && Math.abs(dy) > 1; n = n.parentElement){
          const oy = getComputedStyle(n).overflowY;
          if((oy === 'auto' || oy === 'scroll') && n.scrollHeight > n.clientHeight){
            const before = n.scrollTop; n.scrollTop = before + dy; dy -= (n.scrollTop - before);
          }
        }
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

// A technician's stops on a date, in the order Today shows them
function appRouteStopsFor(techId, iso, skipIds){
  const day = DAYS_OF_WEEK[new Date(iso + 'T12:00:00').getDay()];
  const moves = lsGet('rescheduledVisits') || [];
  const movedAway = new Set(moves.filter(r => r && r.fromDate === iso).map(r => r.customerId));
  const base = (customers || []).filter(c => c && String(c.technicianId || '') === String(techId) && customerServicedOn(c, day)
    && c.active !== false && !skipsThisDay(c, iso) && !movedAway.has(c.id));
  const movedWho = movedOntoDate(moves, iso);
  const movedIn = (customers || []).filter(c => c && movedHereFor(movedWho, c, techId) && c.active !== false && !base.some(b => b.id === c.id));
  const all = base.concat(movedIn);
  const order = adminRouteOrderIds(day, iso, all.map(c => c.id), techId);
  const stops = order.map(id => all.find(c => c.id === id)).filter(Boolean);
  // The day's other jobs show in the list too (Nov 17), each under its customer as
  // on Today, so a job can be put after one. The job being edited is left out.
  const skip = Array.isArray(skipIds) ? skipIds.map(String) : [];
  const jobEntry = (j, cust) => ({id: 'job:' + j.key, isJob: true,
    name: jobKindIcon(j.kind) + ' ' + (cust ? cust.name + ' \u2013 ' : '') + (j.title || jobKindLabel(j.kind)), address: ''});
  const withJobs = [];
  const seen = new Set();
  const jobsOf = cust => routeJobsFor(cust.id, iso, techId).filter(j => skip.indexOf(String(j.id)) === -1).forEach(j => {
    if(seen.has(j.key)) return; seen.add(j.key); withJobs.push(jobEntry(j, cust)); });
  stops.forEach(c => { withJobs.push(c); jobsOf(c); });
  Array.from(routeJobCustomerIds(iso, techId)).map(id => (customers || []).find(c => c && c.id === id))
    .filter(c => c && !c.deleted && c.active !== false && !stops.some(x => x.id === c.id)).forEach(jobsOf);
  routeLooseTasks(iso, techId).filter(j => skip.indexOf(String(j.id)) === -1).forEach(j => {
    if(seen.has(j.key)) return; seen.add(j.key); withJobs.push(jobEntry(j, null)); });
  return withJobs;
}

function awcRoutePlaceRefresh(){
  try{
    const custName = id => ((customers || []).find(c => c && String(c.id) === String(id)) || {}).name || '';
    if(!awcRpWo) awcRpWo = makeRoutePlace({host: 'awcWoRoutePlace',
      active: ()=> awcKind === 'Work Order' && awcView === 'main',
      date: ()=> document.getElementById('awcWoDate').value,
      techIds: ()=> awcWoTechs.slice(), customerIds: ()=> awcWoCustomers.slice(),
      label: ()=> '\ud83d\udee0 ' + ((awcLineItems || []).map(i => i && i.description).filter(Boolean).join(', ') || 'Work order')
        + (awcWoCustomers.length === 1 ? ' \u00b7 ' + custName(awcWoCustomers[0]) : ''),
      stopsFor: (t, i) => appRouteStopsFor(t, i, awcEdit && awcEdit.ids), techName: id => awcTechNames([id]), nameOf: c => c.name || ''});
    if(!awcRpTask) awcRpTask = makeRoutePlace({host: 'awcTaskRoutePlace',
      active: ()=> awcKind === 'Task' && awcView === 'main',
      date: ()=> document.getElementById('awcTaskDate').value,
      techIds: ()=> awcTaskTechs.slice(), customerIds: ()=> awcTaskCustomers.slice(),
      label: ()=> '\ud83d\udccb ' + (document.getElementById('awcTaskTitle').value.trim() || 'Task')
        + (awcTaskCustomers.length === 1 ? ' \u00b7 ' + custName(awcTaskCustomers[0]) : ''),
      stopsFor: (t, i) => appRouteStopsFor(t, i, awcEdit && awcEdit.ids), techName: id => awcTechNames([id]), nameOf: c => c.name || ''});
    awcRpWo.refresh(); awcRpTask.refresh();
  }catch(e){}
}

function awcLabelTechs(){
  setTimeout(awcRoutePlaceRefresh, 0);   // the route picker follows (Oct 23)
  [['awcWoTech', awcWoTechs], ['awcTaskTech', awcTaskTechs]].forEach(([id, ids])=>{
    const btn = document.getElementById(id);
    if(!btn) return;
    btn.innerHTML = '';
    const span = document.createElement('span');
    span.textContent = ids.length ? awcTechNames(ids) : 'Choose technicians';
    span.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;' + (ids.length ? '' : 'color:var(--muted);');
    const arrow = document.createElement('span');
    arrow.textContent = '\u203a';
    arrow.style.cssText = 'color:var(--muted);flex-shrink:0;';
    btn.appendChild(span); btn.appendChild(arrow);
  });
}

// The technician window: tick any number; it closes only from its buttons
function awcPickTechs(current, done){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:380px;max-height:82vh;display:flex;flex-direction:column;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 12px;">Saved technician</h3>'
    + '<div class="btn-row" style="margin-bottom:10px;flex-wrap:nowrap;">'
    + '<button type="button" class="btn btn-ghost" data-all style="flex:1;">Select all</button>'
    + '<button type="button" class="btn btn-ghost" data-none style="flex:1;">Unselect all</button></div>'
    + '<div data-list style="border:1px solid var(--line);border-radius:10px;padding:0 6px;overflow-y:auto;margin-bottom:14px;"></div>'
    + '<div class="btn-row"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button>'
    + '<button type="button" class="btn btn-primary" data-save>Save</button></div>';
  const list = box.querySelector('[data-list]');
  const techs = (typeof techniciansInOrder === 'function') ? techniciansInOrder() : (lsGet('technicians') || []);
  if(!techs.length){
    list.innerHTML = '<div style="font-size:13px;color:var(--muted);padding:11px 8px;">Add a technician first.</div>';
  }
  techs.forEach(t=>{
    const row = document.createElement('label');
    row.className = 'awc-pick-row';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.value = String(t.id);
    cb.checked = current.map(String).indexOf(String(t.id)) !== -1;
    row.appendChild(cb);
    row.appendChild(document.createTextNode(t.name || 'Technician'));
    list.appendChild(row);
  });
  const boxes = ()=> Array.from(list.querySelectorAll('input[type=checkbox]'));
  box.querySelector('[data-all]').addEventListener('click', ()=> boxes().forEach(b => { b.checked = true; }));
  box.querySelector('[data-none]').addEventListener('click', ()=> boxes().forEach(b => { b.checked = false; }));
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  box.querySelector('[data-cancel]').addEventListener('click', close);
  box.querySelector('[data-save]').addEventListener('click', ()=>{
    done(boxes().filter(b => b.checked).map(b => b.value));
    close();
  });
  overlay.appendChild(box);
  document.body.appendChild(overlay);
}

function awcClearWo(){
  if(awcEdit && awcEdit.kind === 'wo') awcEndEdit();
  awcWoCustomers = [];
  awcLineItems = [{description: '', qty: '', price: ''}];
  awcWoTechs = [];
  document.getElementById('awcWoSearch').value = '';
  document.getElementById('awcWoNotes').value = '';
  document.getElementById('awcWoDate').value = '';   // set by hand (Oct 21)
  awcClearNeeds('awcWoForm');
  awcApplyTicks('wo');      // as last chosen here or on the website (Oct 20)
  document.getElementById('awcWoRepeat').value = 'none';
  document.getElementById('awcWoUntil').value = '';
  document.getElementById('awcWoUnit').value = 'weeks';
  document.getElementById('awcWoEvery').value = '6';
  document.getElementById('awcWoEvery').max = '52';
  awcRenderChips(); awcRenderLines(); awcLabelTechs(); awcApplyRepeats();
  document.getElementById('awcWoNumber').textContent = '#' + String(awcNextWorkOrderNumber()).padStart(4, '0');
  if(awcRpWo) awcRpWo.reset();
}

// ---- The WorkCenter ticks, shared with the website (Oct 20) ----
// Photo required, Video required, Email customer and Include prices on a new
// work order, and Photo / Video required on a new task, stay as last chosen
// here or on the website: one company setting (workCenterTicks), the same
// one the website keeps, synced both ways.
function awcTicks(){
  const t = lsGet('workCenterTicks') || {};
  return {woPhoto: t.woPhoto !== false, woVideo: !!t.woVideo, woEmail: t.woEmail !== false, woPrices: t.woPrices !== false,
          taskPhoto: !!t.taskPhoto, taskVideo: !!t.taskVideo, taskEmail: !!t.taskEmail};
}

function awcApplyTicks(which){
  const t = awcTicks();
  const set = (id, v)=>{ const el = document.getElementById(id); if(el) el.checked = v; };
  if(which !== 'task'){ set('awcWoPhoto', t.woPhoto); set('awcWoVideo', t.woVideo); set('awcWoEmail', t.woEmail); set('awcWoPrices', t.woPrices); }
  if(which !== 'wo'){ set('awcTaskPhoto', t.taskPhoto); set('awcTaskVideo', t.taskVideo); set('awcTaskEmail', t.taskEmail); }
}

function awcWireTicks(){
 [['awcWoPhoto', 'woPhoto'], ['awcWoVideo', 'woVideo'], ['awcWoEmail', 'woEmail'], ['awcWoPrices', 'woPrices'],
 ['awcTaskPhoto', 'taskPhoto'], ['awcTaskVideo', 'taskVideo'], ['awcTaskEmail', 'taskEmail']].forEach(([id, key])=>{
  const el = document.getElementById(id);
  if(!el) return;
  el.addEventListener('change', ()=>{
    // Ticks changed while changing a job that's already out are that job's own
    if(awcEdit) return;
    const t = Object.assign({}, lsGet('workCenterTicks') || {});
    t[key] = el.checked;
    lsSet('workCenterTicks', t);
    queueSetupSend('workCenterTicks');
  });
 });
}

function awcClearTask(){
  if(awcEdit && awcEdit.kind === 'task') awcEndEdit();
  awcTaskCustomers = [];
  awcTaskTechs = [];
  document.getElementById('awcTaskSearch').value = '';
  document.getElementById('awcTaskTitle').value = '';
  document.getElementById('awcTaskDetails').value = '';
  document.getElementById('awcTaskDate').value = '';   // set by hand (Oct 21)
  awcClearNeeds('awcTaskForm');
  awcApplyTicks('task');    // as last chosen here or on the website (Oct 20)
  document.getElementById('awcTaskRepeat').value = 'none';
  document.getElementById('awcTaskUntil').value = '';
  document.getElementById('awcTaskUnit').value = 'weeks';
  document.getElementById('awcTaskWeeks').max = '52';
  awcRenderChips(); awcLabelTechs(); awcApplyRepeats();
  if(awcRpTask) awcRpTask.reset();
}

// Finalize: onto each technician's route, exactly as the website does it
function awcFinalize(){
  const picked = awcWoCustomers.map(id => (customers || []).find(c => c && String(c.id) === String(id))).filter(Boolean);
  const validItems = awcLineItems.filter(it => it.description && it.description.trim())
    .map(it => ({description: it.description.trim(), qty: it.qty, price: it.price}));
  const date = document.getElementById('awcWoDate').value;
  const techIds = awcWoTechs.slice();
  // A date, a customer, a line item and a technician, all marked at once (Oct 21)
  {
    const dateEl = document.getElementById('awcWoDate');
    const firstLine = document.querySelector('#awcLines input');
    const addLine = document.getElementById('awcAddLine');
    if(!awcHasAll('awcWoForm', [
      [!date, dateEl, 'Set a date first.'],
      [!picked.length, document.getElementById('awcWoSearch'), 'Add a customer.'],
      [!validItems.length, firstLine || addLine, 'Add a line item.', firstLine ? document.getElementById('awcLines') : addLine.parentNode],
      [!techIds.length, document.getElementById('awcWoTech'), 'Choose a technician.'],
      // A place tapped in the route has to be assigned (Oct 23)
      [!!(awcRpWo && awcRpWo.unassigned()), awcRpWo && awcRpWo.assignBtn(), 'Press Assign to put it there, or Put it back.']
    ])) return;
  }
  giveNameOnlyTech(picked, techIds[0]);
  const placeAfter = awcRpWo ? awcRpWo.value() : undefined;
  const notes = document.getElementById('awcWoNotes').value.trim();
  const photoRequired = document.getElementById('awcWoPhoto').checked;
  const videoRequired = document.getElementById('awcWoVideo').checked;
  const emailCustomer = document.getElementById('awcWoEmail').checked;   // Oct 19
  const emailPrices = document.getElementById('awcWoPrices').checked;
  let dates = appWorkOrderDates(date, document.getElementById('awcWoRepeat').value,
    document.getElementById('awcWoEvery').value, document.getElementById('awcWoUnit').value);
  // Up to Until, when one is set (the first date always goes)
  const repeatUntil = document.getElementById('awcWoRepeat').value !== 'none' ? (document.getElementById('awcWoUntil').value || '') : '';
  if(repeatUntil) dates = dates.filter((d, i) => i === 0 || d <= repeatUntil);

  // Editing one from Current: its visits still to come are replaced, it ends
  // where it ended, and the first customer keeps its work order and number
  const editing = awcEdit && awcEdit.kind === 'wo' ? awcEdit : null;
  if(editing && editing.lastDate && dates.length > 1) dates = dates.filter((d, i) => i === 0 || d <= editing.lastDate);
  if(editing && editing.skip && editing.skip.length) dates = dates.filter(d => editing.skip.indexOf(d) === -1);
  if(editing && !dates.length){ awcClearWo(); showToast('No visits left'); return; }
  const gone = new Set(editing ? editing.ids : []);
  gone.forEach(id => queueOfficeWork('work_order', id, true));
  const jobs = (lsGet('scheduledWorkOrders') || []).filter(j => !gone.has(j.id));
  const made = [];
  picked.forEach((customer, ci)=>{
    const keep = editing && ci === 0 && editing.workOrderId;
    const woId = keep ? editing.workOrderId : 'wo_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const woNumber = keep && editing.number ? editing.number : awcNextWorkOrderNumber();
    if(!(keep && editing.number)) lsSet('workOrderCounter', woNumber);
    // A separate job for each technician, each ticked off by its own person
    techIds.forEach(techId => dates.forEach(d=>{
      const job = {
        id: 'woJob_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
        workOrderId: woId,
        workOrderNumber: woNumber,
        customerId: customer.id,
        technicianId: techId,
        date: d,
        title: validItems.map(i => i.description).join(', '),
        lineItems: validItems,
        notes,
        photoRequired,
        videoRequired,
        emailCustomer,
        emailPrices,
        status: 'scheduled',
        // Made in the app: the website has no copy of the work order itself
        // (that comes with quotes), so it mustn't call it deleted
        madeOnPhone: true
      };
      if(placeAfter !== undefined) job.placeAfter = placeAfter;   // where in the route (Oct 23)
      jobs.push(job);
      made.push(job.id);
    }));
  });
  if(!lsSet('scheduledWorkOrders', jobs)){ showToast('Could not save \u2014 the phone is full'); return; }
  made.forEach(id => queueOfficeWork('work_order', id, false));
  queueSetupSend('workOrderCounter');
  fieldNoteLocalChange();
  const wasEdit = !!editing;
  awcClearWo();
  if(wasEdit){
    try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){}
    awcKind = 'Work Order'; awcView = 'current'; awcApply();
    showToast('Work order saved');
    return;
  }
  try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){}
  const visits = dates.length * picked.length;
  showToast('Finalized \u2014 ' + visits + (visits === 1 ? ' visit' : ' visits') +
    ' added to ' + awcTechNames(techIds) + (techIds.length === 1 ? '\u2019s route' : '\u2019s routes'));
  try{ acalBackAfterSave('Work Order'); }catch(e){}
}

// Days apart, or 0 for a one-off; Every… (choose) in weeks or days (Oct 2)
function awcTaskDays(){
  const mode = document.getElementById('awcTaskRepeat').value;
  if(mode === 'none') return 0;
  if(mode === 'custom'){
    const n = parseInt(document.getElementById('awcTaskWeeks').value, 10);
    if(document.getElementById('awcTaskUnit').value === 'days') return (n > 0 && n <= 365) ? n : 1;
    return ((n > 0 && n <= 52) ? n : 1) * 7;
  }
  return (parseInt(mode, 10) || 1) * 7;
}

function awcRepeatWords(days){
  if(days % 7 === 0){ const w = days / 7; return w === 1 ? 'week' : w + ' weeks'; }
  return days === 1 ? 'day' : days + ' days';
}

function awcAddTask(){
  const title = document.getElementById('awcTaskTitle').value.trim();
  const techIds = awcTaskTechs.slice();
  const date = document.getElementById('awcTaskDate').value;
  // A date, the task and a technician, all marked at once (Oct 21)
  if(!awcHasAll('awcTaskForm', [
    [!date, document.getElementById('awcTaskDate'), 'Set a date first.', document.getElementById('awcTaskDate').parentNode],
    [!title, document.getElementById('awcTaskTitle'), 'Say what needs doing.'],
    [!techIds.length, document.getElementById('awcTaskTech'), 'Choose a technician.'],
    [!!(awcRpTask && awcRpTask.unassigned()), awcRpTask && awcRpTask.assignBtn(), 'Press Assign to put it there, or Put it back.']
  ])) return;
  giveNameOnlyTech(awcTaskCustomers.map(id => (customers || []).find(c => c && String(c.id) === String(id))), techIds[0]);
  const placeAfter = awcRpTask ? awcRpTask.value() : undefined;
  const details = document.getElementById('awcTaskDetails').value.trim();
  const customerIds = awcTaskCustomers.slice();
  const everyDays = awcTaskDays();
  const everyWeeks = everyDays && everyDays % 7 === 0 ? everyDays / 7 : 0;
  const until = document.getElementById('awcTaskUntil').value;
  const photoRequired = document.getElementById('awcTaskPhoto').checked;
  const videoRequired = document.getElementById('awcTaskVideo').checked;
  const emailCustomer = document.getElementById('awcTaskEmail').checked;

  // Stored as the dates it falls on, a year ahead unless told otherwise
  const dates = [date];
  if(everyDays > 0){
    const stop = until ? new Date(until + 'T12:00:00').getTime() : null;
    let d = new Date(date + 'T12:00:00');
    const horizon = stop || (d.getTime() + 365 * 86400000);
    for(let i = 0; i < 400; i++){
      d = new Date(d.getTime() + everyDays * 86400000);
      if(d.getTime() > horizon) break;
      dates.push(new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10));
    }
  }
  // Editing one from Current: the dates still to come are replaced, and any
  // taken off while it was open stay off
  const editedTask = awcEdit && awcEdit.kind === 'task' ? awcEdit : null;
  if(editedTask && editedTask.skip && editedTask.skip.length){
    for(let i = dates.length - 1; i >= 0; i--) if(editedTask.skip.indexOf(dates[i]) !== -1) dates.splice(i, 1);
    if(!dates.length){ awcClearTask(); showToast('No dates left'); return; }
  }
  const goneTasks = new Set(editedTask ? editedTask.ids : []);
  goneTasks.forEach(id => queueOfficeWork('task', id, true));
  const list = (lsGet('tasks') || []).filter(t => !goneTasks.has(t.id));
  const made = [];
  // Made for several technicians, or edited as part of such a group: they
  // share a group, so Current shows them as one (Oct 2)
  const taskGroupId = (editedTask && editedTask.groupId)
    || (techIds.length > 1 ? 'tgroup_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7) : '');
  // Each technician has their own copy, and their own series if it repeats
  techIds.forEach(techId=>{
    const series = everyDays > 0 ? 'series_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7) : '';
    dates.forEach(dt=>{
      const t = {
        id: awcNewId('task_'),
        title, details,
        technicianId: techId,
        date: dt,
        customerIds,
        everyWeeks,
        everyDays,
        seriesId: series,
        taskGroupId,
        photoRequired,
        videoRequired,
        emailCustomer,
        done: false,
        createdAt: new Date().toISOString()
      };
      if(placeAfter !== undefined) t.placeAfter = placeAfter;   // where in the route (Oct 23)
      list.push(t);
      made.push(t.id);
    });
  });
  // Queued first, so sync never sends half a task
  made.forEach(id => queueOfficeWork('task', id, false));
  if(!lsSet('tasks', list)){ showToast('Could not save \u2014 the phone is full'); return; }
  try{ if(typeof tasks !== 'undefined') tasks = list; }catch(e){ weirProblem('awcAddTask', e); }
  fieldNoteLocalChange();
  awcClearTask();
  try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){}
  if(editedTask){ awcKind = 'Task'; awcView = 'current'; awcApply(); showToast((isRefillJob({title: title}) ? 'Clean & refill' : 'Task') + ' saved'); return; }
  const who = techIds.length === 1 ? 'the route' : awcTechNames(techIds) + '\u2019s routes';
  showToast(dates.length === 1 ? (isRefillJob({title: title}) ? 'Clean & refill' : 'Task') + ' added to ' + who
    : 'Added ' + dates.length + ' times to ' + who + ', every ' + awcRepeatWords(everyDays));
  try{ acalBackAfterSave('Task'); }catch(e){}
}

async function awcSaveTemplate(){
  const title = document.getElementById('awcTaskTitle').value.trim();
  if(!title){ showToast('Write the task first'); return; }
  const name = await awcAskName(title);
  if(!name) return;
  const list = lsGet('taskTemplates') || [];
  const entry = {name, title, details: document.getElementById('awcTaskDetails').value.trim()};
  // One saved task per name: the same name again asks to overwrite
  const same = list.findIndex(x => (x.name || '').trim().toLowerCase() === name.toLowerCase());
  if(same !== -1){
    const ok = await confirmDialog('A saved task called "' + awcEsc(list[same].name) + '" already exists. Overwrite it?', 'Overwrite');
    if(!ok) return;
    list[same] = Object.assign({id: list[same].id}, entry);
    lsSet('taskTemplates', list);
    queueSetupSend('taskTemplates');
    fieldNoteLocalChange();
    showToast('Overwrote "' + name + '"');
    return;
  }
  list.push(Object.assign({id: 'tt_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7)}, entry));
  lsSet('taskTemplates', list);
  queueSetupSend('taskTemplates');
  fieldNoteLocalChange();
  showToast('Saved \u2014 find it under Saved tasks');
}

// Name for a saved task, starting from the task itself
function awcAskName(start){
  return new Promise(resolve=>{
    const overlay = document.createElement('div');
    overlay.className = 'confirm-overlay';
    overlay.innerHTML = '<div class="confirm-box"><p>Name this saved task</p>'
      + '<input id="awcNameInput" style="margin-bottom:14px;">'
      + '<div class="btn-row"><button type="button" class="btn btn-ghost" data-c>Cancel</button>'
      + '<button type="button" class="btn btn-primary" data-ok>Save</button></div></div>';
    document.body.appendChild(overlay);
    const input = overlay.querySelector('#awcNameInput');
    input.value = start || '';
    const done = v => { if(overlay.parentNode) overlay.parentNode.removeChild(overlay); resolve(v); };
    overlay.querySelector('[data-c]').addEventListener('click', ()=> done(null));
    overlay.querySelector('[data-ok]').addEventListener('click', ()=> done(input.value.trim() || null));
    input.addEventListener('keydown', e=>{ if(e.key === 'Enter') done(input.value.trim() || null); });
  });
}

function awcOpenTemplates(){
  const list = lsGet('taskTemplates') || [];
  if(!list.length){ showToast('Nothing saved yet \u2014 write a task and press Save for reuse'); return; }
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:420px;max-height:82vh;overflow-y:auto;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 6px;">Saved tasks</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px;">Pick one to fill the form, then choose a technician and a day.</p>'
    + '<div data-list></div>'
    + '<div class="btn-row" style="margin-top:14px;"><button type="button" class="btn btn-ghost" data-close>Close</button></div>';
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  const holder = box.querySelector('[data-list]');
  const draw = ()=>{
    holder.innerHTML = '';
    const now = lsGet('taskTemplates') || [];
    if(!now.length){ holder.innerHTML = '<div style="font-size:13px;color:var(--muted);padding:9px 0;">Nothing saved.</div>'; return; }
    now.forEach(t=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 0;border-bottom:1px solid var(--line);';
      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'btn btn-ghost';
      pick.style.cssText = 'flex:1 1 auto;min-width:0;width:auto;justify-content:flex-start;text-align:left;padding:8px 12px;font-size:13.5px;display:block;';
      pick.innerHTML = '<strong>' + awcEsc(t.name) + '</strong>'
        + (t.details ? '<br><span style="font-size:11.5px;color:var(--muted);font-weight:400;">'
          + awcEsc(t.details.slice(0, 60)) + (t.details.length > 60 ? '\u2026' : '') + '</span>' : '');
      pick.addEventListener('click', ()=>{
        document.getElementById('awcTaskTitle').value = t.title || '';
        document.getElementById('awcTaskDetails').value = t.details || '';
        // A template, not a customer's job: whoever was picked is cleared
        awcTaskCustomers = [];
        document.getElementById('awcTaskSearch').value = '';
        awcRenderChips();
        close();
        showToast('Filled from "' + t.name + '"');
      });
      // The square bin, so the saved task gets the rest of the row (Oct 2)
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'btn btn-ghost';
      del.title = 'Delete this saved task';
      del.setAttribute('aria-label', 'Delete this saved task');
      del.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true">'
        + '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" '
        + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
      del.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Delete the saved task "' + awcEsc(t.name) + '"?', 'Delete');
        if(!ok) return;
        lsSet('taskTemplates', (lsGet('taskTemplates') || []).filter(x => x.id !== t.id));
        queueSetupSend('taskTemplates');
        fieldNoteLocalChange();
        draw();
      });
      row.appendChild(pick); row.appendChild(del);
      holder.appendChild(row);
    });
  };
  draw();
  box.querySelector('[data-close]').addEventListener('click', close);
  overlay.appendChild(box);
  document.body.appendChild(overlay);
}

function awcTechMenu(selId){
  const sel = document.getElementById(selId);
  const keep = sel.value;
  const techs = (typeof techniciansInOrder === 'function') ? techniciansInOrder() : (lsGet('technicians') || []);
  sel.innerHTML = '<option value="">All technicians</option>'
    + techs.map(t => '<option value="' + awcEsc(t.id) + '">' + awcEsc(t.name || 'Technician') + '</option>').join('');
  sel.value = keep && techs.some(t => String(t.id) === keep) ? keep : '';
  return sel.value;
}

function awcMoreButton(box, total, redraw){
  if(total <= awcShown) return;
  const more = document.createElement('button');
  more.type = 'button';
  more.className = 'btn btn-ghost';
  more.style.cssText = 'width:100%;margin-top:10px;';
  more.textContent = 'Show more (' + (total - awcShown) + ' left)';
  more.addEventListener('click', ()=>{ awcShown += 20; redraw(); });
  box.appendChild(more);
}

function awcSmallBtn(text, danger){
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'btn btn-ghost awc-small';
  if(danger){ b.style.color = 'var(--rust)'; b.style.borderColor = '#EFC9BC'; }
  b.textContent = text;
  return b;
}

// While a repeat is open: its dates still to come, each with a bin. A date
// taken off here stays off when Save changes lays the dates out again.
function awcRenderEditDates(){
  [['task', 'awcTaskRepeat'], ['wo', 'awcWoRepeat']].forEach(([kind, selId])=>{
    const sel = document.getElementById(selId);
    const anchor = sel && sel.closest('.field');
    if(!anchor) return;
    let box = document.getElementById(kind === 'task' ? 'awcTaskDates' : 'awcWoDates');
    if(!box){
      box = document.createElement('div');
      box.id = kind === 'task' ? 'awcTaskDates' : 'awcWoDates';
      box.className = 'field';
      box.style.display = 'none';
      anchor.parentNode.insertBefore(box, anchor.nextSibling);
    }
    const ed = awcEdit && awcEdit.kind === kind ? awcEdit : null;
    if(!ed || ed.ids.length < 1){ box.style.display = 'none'; box.innerHTML = ''; return; }
    const list = (lsGet(kind === 'task' ? 'tasks' : 'scheduledWorkOrders') || [])
      .filter(x => x && ed.ids.indexOf(x.id) !== -1)
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    box.innerHTML = '<label>Dates still to come (' + list.length + ')</label>'
      + '<div data-dates style="border:1px solid var(--line);border-radius:10px;padding:2px 10px;max-height:240px;overflow-y:auto;"></div>';
    const holder = box.querySelector('[data-dates]');
    list.forEach((item, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:7px 0;'
        + (i === list.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
      const when = document.createElement('span');
      when.style.cssText = 'flex:1;font-size:14px;';
      when.textContent = awcShortDate(item.date);
      const done = awcSmallBtn('Mark completed');
      done.style.flex = '0 0 auto';
      done.addEventListener('click', ()=>{
        const stamp = new Date().toISOString();
        const key = kind === 'task' ? 'tasks' : 'scheduledWorkOrders';
        const all = lsGet(key) || [];
        const it = all.find(x => x.id === item.id);
        if(it){
          Object.assign(it, kind === 'task' ? {done: true, doneAt: stamp, doneBy: 'office'} : {status: 'done', doneAt: stamp, doneBy: 'office'});
          lsSet(key, all);
          if(kind === 'task'){ try{ if(typeof tasks !== 'undefined') tasks = all; }catch(e){ weirProblem('awcRenderEditDates', e); } }
          fieldNoteLocalChange();
        }
        if(!awcEdit) return;
        awcEdit.ids = awcEdit.ids.filter(id => id !== item.id);
        awcEdit.skip = (awcEdit.skip || []).concat(item.date);
        showToast(awcShortDate(item.date) + ' completed');
        try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){}
        if(!awcEdit.ids.length){ if(kind === 'task') awcClearTask(); else awcClearWo(); return; }
        awcRenderEditDates();
      });
      const x = document.createElement('button');
      x.type = 'button';
      x.className = 'awc-x';
      x.title = 'Take ' + awcShortDate(item.date) + ' off the route';
      x.textContent = '\u00d7';
      x.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Take ' + awcShortDate(item.date) + ' off the route?', 'Remove');
        if(!ok) return;
        awcRemove(kind === 'task', it => it.id === item.id);
        if(!awcEdit) return;
        awcEdit.ids = awcEdit.ids.filter(id => id !== item.id);
        awcEdit.skip = (awcEdit.skip || []).concat(item.date);
        showToast(awcShortDate(item.date) + ' removed');
        if(!awcEdit.ids.length){ if(kind === 'task') awcClearTask(); else awcClearWo(); return; }
        awcRenderEditDates();
      });
      row.appendChild(when); row.appendChild(done); row.appendChild(x);
      holder.appendChild(row);
    });
    box.style.display = '';
  });
}

// A repeat's own window: every date still to come, each with Mark completed
// and a ×. Closes from Close only. (Oct 2)
function awcOpenRepeatWindow(isTask, r, onClose){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;max-height:82vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:16px;margin:0 0 2px;" data-title></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></p>'
    + '<div data-dates style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:0 10px;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close>Close</button></div>'
    + '</div>';
  document.body.appendChild(overlay);
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); awcRenderCurrent(); if(onClose) onClose(); };
  overlay.querySelector('[data-close]').addEventListener('click', close);
  const key = isTask ? 'tasks' : 'scheduledWorkOrders';
  const left = ()=> (lsGet(key) || []).filter(x => x && (isTask
      ? (!x.done && x.seriesId === r.group)
      : (x.status === 'scheduled' && x.workOrderId === r.group && String(x.technicianId || '') === String(r.techId || ''))))
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const draw = ()=>{
    const list = left();
    if(!list.length){ close(); return; }
    overlay.querySelector('[data-title]').textContent = r.what;
    const bits = [r.who, r.techName];
    if(r.every) bits.push('Every ' + awcRepeatWords(r.every));
    else if(!isTask && list[0].workOrderNumber) bits.push('#' + String(list[0].workOrderNumber).padStart(4, '0'));
    bits.push(list.length + ' left');
    overlay.querySelector('[data-sub]').textContent = bits.filter(Boolean).join(' \u00b7 ');
    const box = overlay.querySelector('[data-dates]');
    box.innerHTML = '';
    list.forEach((item, i)=>{
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 0;font-size:14px;'
        + (i === list.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
      const when = document.createElement('span');
      when.style.cssText = 'flex:1;min-width:0;';
      when.textContent = awcShortDate(item.date) + (i === 0 ? ' \u00b7 next' : '');
      const done = awcSmallBtn('Mark completed');
      done.style.flex = '0 0 auto';
      done.addEventListener('click', ()=>{
        const stamp = new Date().toISOString();
        const all = lsGet(key) || [];
        const it = all.find(x => x.id === item.id);
        if(it){
          Object.assign(it, isTask ? {done: true, doneAt: stamp, doneBy: 'office'} : {status: 'done', doneAt: stamp, doneBy: 'office'});
          lsSet(key, all);
          if(isTask){ try{ if(typeof tasks !== 'undefined') tasks = all; }catch(e){ weirProblem('awcOpenRepeatWindow', e); } }
          fieldNoteLocalChange();
        }
        try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){}
        showToast(awcShortDate(item.date) + ' completed');
        draw();
      });
      // The square bin here, as on the pages (Tyrus, Oct 2)
      const x = document.createElement('button');
      x.type = 'button';
      x.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
      x.title = 'Take ' + awcShortDate(item.date) + ' off the route';
      x.setAttribute('aria-label', x.title);
      x.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Take ' + awcShortDate(item.date) + ' off the route?', 'Remove');
        if(!ok) return;
        awcRemove(isTask, it => it.id === item.id);
        showToast(awcShortDate(item.date) + ' removed');
        draw();
      });
      row.appendChild(when); row.appendChild(done); row.appendChild(x);
      box.appendChild(row);
      // Pressing the date opens it underneath, to change just that date (Oct 19)
      row.style.cursor = 'pointer';
      row.addEventListener('click', e=>{
        if(e.target.closest('button, input, a, select, textarea, label')) return;
        openId = openId === item.id ? null : item.id;
        draw();
      });
      if(openId === item.id){
        row.style.background = 'var(--teal-pale)';
        row.style.borderBottom = 'none';
        row.style.padding = '8px';
        row.style.borderRadius = '8px 8px 0 0';
        box.appendChild(awcVisitEditor(isTask, item.id, ()=>{ openId = null; draw(); }));
      }
    });
  };
  let openId = null;
  draw();
}

// ---- Several technicians on one work order or task (Oct 2) ----
function awcBundleTechRows(isTask, key){
  const items = isTask
    ? (lsGet('tasks') || []).filter(t => t && !t.done && t.taskGroupId === key)
    : (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'scheduled' && j.workOrderId === key);
  const byTech = {};
  items.forEach(x=>{ (byTech[String(x.technicianId || '')] = byTech[String(x.technicianId || '')] || []).push(x); });
  return Object.keys(byTech).map(techId=>{
    const list = byTech[techId].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const first = list[0];
    const names = isTask ? (first.customerIds || []).map(awcCustName).filter(Boolean) : [awcCustName(first.customerId) || 'Customer'];
    return {id: first.id, date: first.date, techId, techName: awcTechName(techId) || 'No technician',
      what: first.title || (isTask ? 'Task' : 'Work order'),
      who: names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'No customer',
      group: isTask ? (first.seriesId || '') : (first.workOrderId || ''), groupLeft: list.length,
      every: isTask ? (first.everyDays || (first.everyWeeks ? first.everyWeeks * 7 : 0)) : 0, ids: list.map(x => x.id)};
  }).sort((a, b) => a.techName.localeCompare(b.techName));
}

function awcBinButton(title){
  const b = document.createElement('button');
  b.type = 'button';
  b.title = title;
  b.setAttribute('aria-label', title);
  b.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
  return b;
}

function awcBundleRow(isTask, r, row, today){
  const techs = awcBundleTechRows(isTask, r.bundle);
  row.style.cursor = 'pointer';
  row.addEventListener('click', e=>{
    if(e.target.closest('button, input, a, select')) return;
    awcOpenBundleWindow(isTask, r.bundle);
  });
  const top = document.createElement('div');
  top.style.cssText = 'display:flex;gap:12px;align-items:flex-start;';
  const when = document.createElement('div');
  when.style.cssText = 'flex:0 0 92px;font-size:12.5px;font-weight:600;';
  when.textContent = awcShortDate(r.date);
  if(r.date && r.date < today){
    const od = document.createElement('div');
    od.style.cssText = 'font-size:11px;font-weight:700;color:var(--rust);';
    od.textContent = 'Overdue';
    when.appendChild(od);
  }
  const bits = [];
  if(!isTask && r.workOrderNumber) bits.push('#' + String(r.workOrderNumber).padStart(4, '0'));
  bits.push(techs.length + ' technicians');
  if(r.every) bits.push('Every ' + awcRepeatWords(r.every));
  const mid = document.createElement('div');
  mid.style.cssText = 'flex:1;min-width:0;';
  mid.innerHTML = '<div style="font-size:14px;font-weight:600;">' + awcEsc(r.who + ' \u2013 ' + r.what) + '</div>'
    + '<div style="font-size:12px;color:var(--muted);margin-top:2px;">' + awcEsc(bits.join(' \u00b7 ')) + '</div>';
  top.appendChild(when); top.appendChild(mid);
  const acts = document.createElement('div');
  acts.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:8px;align-items:center;';
  const editAll = awcSmallBtn('Edit all');
  editAll.addEventListener('click', e=>{ e.stopPropagation(); awcOpenBundleForEditing(isTask, r.bundle); });
  acts.appendChild(editAll);
  const all = techs.reduce((n, t) => n + t.ids.length, 0);
  const bin = awcBinButton('Take it off every technician\u2019s route');
  bin.addEventListener('click', async e=>{
    e.stopPropagation();
    const ok = await confirmDialog('Take \u201c' + awcEsc(r.who + ' \u2013 ' + r.what) + '\u201d off every technician\u2019s route? That\u2019s '
      + all + (all === 1 ? ' date' : ' dates') + ' still to come.', 'Remove all');
    if(!ok) return;
    const ids = new Set(techs.reduce((a, t) => a.concat(t.ids), []));
    awcRemove(isTask, x => ids.has(x.id));
    showToast('Removed');
  });
  acts.appendChild(bin);
  const chev = document.createElement('span');
  chev.textContent = '\u203a';
  chev.setAttribute('aria-hidden', 'true');
  chev.style.cssText = 'color:var(--muted);font-size:22px;line-height:1;padding:0 2px;';
  acts.appendChild(chev);
  row.appendChild(top); row.appendChild(acts);
}

function awcOpenBundleWindow(isTask, key){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;max-height:82vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:16px;margin:0 0 2px;" data-title></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;" data-sub></p>'
    + '<div data-list style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:0 10px;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close>Close</button></div>'
    + '</div>';
  document.body.appendChild(overlay);
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); awcRenderCurrent(); };
  overlay.querySelector('[data-close]').addEventListener('click', close);
  const draw = ()=>{
    if(!overlay.parentNode) return;
    const techs = awcBundleTechRows(isTask, key);
    if(!techs.length){ close(); return; }
    overlay.querySelector('[data-title]').textContent = techs[0].who + ' \u2013 ' + techs[0].what;
    overlay.querySelector('[data-sub]').textContent = techs.length + (techs.length === 1 ? ' technician' : ' technicians');
    const box = overlay.querySelector('[data-list]');
    box.innerHTML = '';
    techs.forEach((t, i)=>{
      const repeats = t.groupLeft > 1;
      const row = document.createElement('div');
      row.style.cssText = 'padding:10px 0;' + (i === techs.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
      const head = document.createElement('div');
      head.style.cssText = 'display:flex;align-items:center;gap:8px;';
      const body = document.createElement('div');
      body.style.cssText = 'flex:1;min-width:0;';
      body.innerHTML = '<div style="font-size:14px;font-weight:600;"></div><div style="font-size:12px;color:var(--muted);"></div>';
      body.children[0].textContent = t.techName;
      body.children[1].textContent = awcShortDate(t.date) + ' \u00b7 '
        + (repeats ? (t.every ? 'Every ' + awcRepeatWords(t.every) : 'Repeats') + ' \u00b7 ' + t.groupLeft + ' left' : 'just once');
      head.appendChild(body);
      if(repeats){
        const chev = document.createElement('span');
        chev.textContent = '\u203a';
        chev.setAttribute('aria-hidden', 'true');
        chev.style.cssText = 'color:var(--muted);font-size:22px;line-height:1;';
        head.appendChild(chev);
        // A window within the window: this technician's dates
        row.style.cursor = 'pointer';
        row.addEventListener('click', e=>{
          if(e.target.closest('button')) return;
          awcOpenRepeatWindow(isTask, t, draw);
        });
      }
      const acts = document.createElement('div');
      acts.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:6px;align-items:center;';
      const edit = awcSmallBtn('Edit');
      edit.addEventListener('click', e=>{
        e.stopPropagation();
        if(overlay.parentNode) overlay.parentNode.removeChild(overlay);
        awcOpenForEditing(isTask, t);
      });
      acts.appendChild(edit);
      if(!repeats){
        const done = awcSmallBtn('Mark completed');
        done.addEventListener('click', e=>{
          e.stopPropagation();
          const stamp = new Date().toISOString();
          const keyName = isTask ? 'tasks' : 'scheduledWorkOrders';
          const all = lsGet(keyName) || [];
          const it = all.find(x => x.id === t.id);
          if(it){
            Object.assign(it, isTask ? {done: true, doneAt: stamp, doneBy: 'office'} : {status: 'done', doneAt: stamp, doneBy: 'office'});
            lsSet(keyName, all);
            if(isTask){ try{ if(typeof tasks !== 'undefined') tasks = all; }catch(err){ weirProblem('awcOpenBundleWindow', err); } }
            fieldNoteLocalChange();
          }
          showToast(t.techName + '\u2019s completed');
          draw();
        });
        acts.appendChild(done);
      }
      const bin = awcBinButton('Take it off ' + t.techName + '\u2019s route');
      bin.addEventListener('click', async e=>{
        e.stopPropagation();
        const ok = await confirmDialog('Take it off ' + awcEsc(t.techName) + '\u2019s route'
          + (repeats ? ' \u2014 all ' + t.groupLeft + ' dates still to come' : '') + '?', repeats ? 'Remove all ' + t.groupLeft : 'Remove');
        if(!ok) return;
        const ids = new Set(t.ids);
        awcRemove(isTask, x => ids.has(x.id));
        showToast('Removed');
        draw();
      });
      acts.appendChild(bin);
      row.appendChild(head); row.appendChild(acts);
      box.appendChild(row);
    });
  };
  draw();
}

// Edit all: every technician's dates still to come, changed in place
function awcOpenBundleForEditing(isTask, key){
  const techs = awcBundleTechRows(isTask, key);
  if(!techs.length) return;
  const techIds = techs.map(t => t.techId);
  const allIds = techs.reduce((a, t) => a.concat(t.ids), []);
  const items = (lsGet(isTask ? 'tasks' : 'scheduledWorkOrders') || []).filter(x => allIds.indexOf(x.id) !== -1)
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  const first = items[0];
  awcOpenForEditing(isTask, isTask ? {group: first.seriesId || '', id: first.id}
    : {group: first.workOrderId, techId: String(first.technicianId || ''), id: first.id});
  if(isTask){
    awcTaskTechs = techIds.slice();
    awcEdit = {kind: 'task', ids: allIds, groupId: key};
    if(document.getElementById('awcTaskRepeat').value !== 'none') document.getElementById('awcTaskUntil').value = items[items.length - 1].date || '';
  } else {
    awcWoTechs = techIds.slice();
    awcEdit = Object.assign({}, awcEdit || {}, {kind: 'wo', ids: allIds, workOrderId: first.workOrderId || '',
      number: first.workOrderNumber || 0, lastDate: items[items.length - 1].date || ''});
  }
  awcLabelTechs();
  awcRenderEditDates();
  showToast('Editing it for all ' + techIds.length + ' technicians');
}

// Opening a row from Current into its form (Oct 2)
function awcGapRepeat(days){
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

function awcOpenForEditing(isTask, r){
  if(isTask){
    const open = (lsGet('tasks') || []).filter(t => t && !t.done);
    const left = (r.group ? open.filter(t => t.seriesId === r.group) : open.filter(t => t.id === r.id))
      .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    if(!left.length) return;
    const first = left[0];
    awcKind = 'Task'; awcView = 'main'; awcShown = 20; awcApply();
    document.getElementById('awcTaskTitle').value = first.title || '';
    document.getElementById('awcTaskDetails').value = first.details || '';
    document.getElementById('awcTaskDate').value = first.date || todayDateStr();
    document.getElementById('awcTaskPhoto').checked = !!first.photoRequired;
    document.getElementById('awcTaskVideo').checked = !!first.videoRequired;
    document.getElementById('awcTaskEmail').checked = first.emailCustomer === true;
    awcTaskCustomers = (first.customerIds || []).slice();
    awcTaskTechs = first.technicianId ? [String(first.technicianId)] : [];
    const every = first.everyDays || (first.everyWeeks ? first.everyWeeks * 7 : 0);
    const rep = document.getElementById('awcTaskRepeat');
    if(left.length > 1 && every){
      if(every % 7 === 0 && every / 7 >= 1 && every / 7 <= 4) rep.value = String(every / 7);
      else {
        rep.value = 'custom';
        const days = every % 7 !== 0;
        document.getElementById('awcTaskUnit').value = days ? 'days' : 'weeks';
        document.getElementById('awcTaskWeeks').max = days ? '365' : '52';
        document.getElementById('awcTaskWeeks').value = String(days ? every : every / 7);
      }
      document.getElementById('awcTaskUntil').value = left[left.length - 1].date || '';
    } else {
      rep.value = 'none';
      document.getElementById('awcTaskUntil').value = '';
    }
    awcRenderChips(); awcLabelTechs(); awcApplyRepeats();
    awcRoutePlaceRefresh(); if(awcRpTask) awcRpTask.set(first.placeAfter);   // where it was put (Oct 23)
    awcEdit = {kind: 'task', ids: left.map(t => t.id), groupId: first.taskGroupId || ''};
    document.getElementById('awcAddTask').textContent = 'Save changes';
    awcRenderEditDates();
    window.scrollTo(0, 0);
    showToast(left.length > 1 ? 'Editing ' + left.length + ' dates still to come' : 'Editing this task');
    return;
  }
  const jobs = (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'scheduled');
  const left = (r.group
      ? jobs.filter(j => j.workOrderId === r.group && String(j.technicianId || '') === String(r.techId || ''))
      : jobs.filter(j => j.id === r.id))
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  if(!left.length) return;
  const first = left[0];
  awcKind = 'Work Order'; awcView = 'main'; awcShown = 20; awcApply();
  document.getElementById('awcWoDate').value = first.date || todayDateStr();
  document.getElementById('awcWoPhoto').checked = !!first.photoRequired;
  document.getElementById('awcWoVideo').checked = !!first.videoRequired;
  document.getElementById('awcWoEmail').checked = first.emailCustomer !== false;
  document.getElementById('awcWoPrices').checked = first.emailPrices !== false;
  document.getElementById('awcWoNotes').value = first.notes || '';
  awcWoCustomers = first.customerId ? [first.customerId] : [];
  awcWoTechs = first.technicianId ? [String(first.technicianId)] : [];
  awcLineItems = (first.lineItems || []).map(li => Object.assign({description: li.description || '', qty: li.qty, price: li.price}, li.detail ? {detail: li.detail} : {}));
  if(!awcLineItems.length) awcLineItems = [{description: '', qty: '', price: ''}];
  let rep = {repeat: 'none'};
  if(left.length > 1){
    rep = awcGapRepeat(Math.round((new Date(left[1].date + 'T12:00:00') - new Date(first.date + 'T12:00:00')) / 86400000));
  }
  document.getElementById('awcWoRepeat').value = rep.repeat;
  if(rep.repeat === 'custom'){
    document.getElementById('awcWoEvery').value = String(rep.unit === 'weeks' ? rep.every / 7 : rep.every);
    document.getElementById('awcWoUnit').value = rep.unit;
  }
  awcRenderChips(); awcRenderLines(); awcLabelTechs(); awcApplyRepeats();
  awcRoutePlaceRefresh(); if(awcRpWo) awcRpWo.set(first.placeAfter);   // where it was put (Oct 23)
  awcEdit = {kind: 'wo', ids: left.map(j => j.id), workOrderId: first.workOrderId || '',
    number: first.workOrderNumber || 0, lastDate: left[left.length - 1].date || ''};
  if(awcEdit.number) document.getElementById('awcWoNumber').textContent = '#' + String(awcEdit.number).padStart(4, '0');
  document.getElementById('awcFinalize').textContent = 'Save changes';
  awcRenderEditDates();
  window.scrollTo(0, 0);
  showToast(left.length > 1 ? 'Editing ' + left.length + ' visits still to come' : 'Editing this work order');
}

function awcVisitEditor(isTask, id, onDone){
  const key = isTask ? 'tasks' : 'scheduledWorkOrders';
  const item = (lsGet(key) || []).find(x => x && x.id === id);
  const panel = document.createElement('div');
  panel.style.cssText = 'border:1px solid var(--line);border-top:none;border-radius:0 0 12px 12px;padding:12px;margin:0 0 8px;background:#fff;';
  panel.addEventListener('click', e => e.stopPropagation());
  if(!item){ panel.textContent = 'This one is no longer on the schedule.'; return panel; }
  const field = (t, el) => { const f = document.createElement('div'); f.className = 'field'; const l = document.createElement('label'); l.textContent = t; f.appendChild(l); f.appendChild(el); return f; };
  const tick = (t, on) => { const l = document.createElement('label'); l.className = 'inline-check'; l.style.cssText = 'white-space:normal;min-width:0;'; const b = document.createElement('input'); b.type = 'checkbox'; b.checked = !!on; l.appendChild(b); l.appendChild(document.createTextNode(' ' + t)); l._box = b; return l; };
  const date = document.createElement('input');
  date.type = 'date'; date.setAttribute('data-nopast', '1'); date.value = item.date || ''; date.style.width = 'auto';
  panel.appendChild(field('Scheduled date', date));
  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px 14px;margin:-2px 0 14px;';
  const photo = tick('Photo required', item.photoRequired), video = tick('Video required', item.videoRequired);
  let email = null, prices = null;
  if(isTask){ grid.appendChild(photo); grid.appendChild(video); }
  else {
    email = tick('Email customer', item.emailCustomer !== false); prices = tick('Include prices', item.emailPrices !== false);
    grid.appendChild(photo); grid.appendChild(email); grid.appendChild(video); grid.appendChild(prices);
  }
  panel.appendChild(grid);
  const techSel = document.createElement('select');
  const techs = (lsGet('technicians') || []).filter(t => t && t.id).sort((a, b) => String(a.name || '').localeCompare(String(b.name || ''), undefined, {sensitivity: 'base'}));
  if(!techs.some(t => String(t.id) === String(item.technicianId))){ const o = document.createElement('option'); o.value = ''; o.textContent = 'No technician'; techSel.appendChild(o); }
  techs.forEach(t => { const o = document.createElement('option'); o.value = String(t.id); o.textContent = t.name || 'Technician'; techSel.appendChild(o); });
  techSel.value = String(item.technicianId || '');
  panel.appendChild(field('Technician', techSel));
  let lines = null, notes = null, title = null, details = null;
  if(isTask){
    title = document.createElement('input'); title.value = item.title || '';
    panel.appendChild(field(isRefillJob(item) ? 'Clean & refill' : 'Task', title));
    details = document.createElement('textarea'); details.rows = 3; details.value = item.details || '';
    panel.appendChild(field('Details', details));
  } else {
    lines = (item.lineItems || []).map(li => Object.assign({description: li.description || '', qty: li.qty === undefined ? '' : li.qty, price: li.price === undefined ? '' : li.price, filterClean: li.filterClean}, li.detail ? {detail: li.detail} : {}));   // keeps its description (Nov 1)
    if(!lines.length) lines.push({description: '', qty: 1, price: ''});
    const liBox = document.createElement('div');
    const drawLines = ()=>{
      liBox.innerHTML = '';
      lines.forEach((li, i)=>{
        const r = document.createElement('div');
        r.className = 'awc-line';
        const d = document.createElement('input'); d.value = li.description; d.placeholder = 'Description'; d.style.cssText = 'flex:1;min-width:0;';
        const q = document.createElement('input'); q.value = li.qty; q.placeholder = 'Qty'; q.inputMode = 'decimal'; q.style.cssText = 'flex:0 0 46px;padding-left:6px;padding-right:6px;';
        const pr = document.createElement('input'); pr.value = li.price; pr.placeholder = 'Price'; pr.inputMode = 'decimal'; pr.style.cssText = 'flex:0 0 66px;padding-left:6px;padding-right:6px;';
        d.addEventListener('input', ()=>{ li.description = d.value; });
        q.addEventListener('input', ()=>{ li.qty = q.value; });
        pr.addEventListener('input', ()=>{ li.price = pr.value; });
        const bin = document.createElement('button');
        bin.type = 'button';
        bin.innerHTML = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
        bin.title = 'Take this line off'; bin.setAttribute('aria-label', bin.title);
        bin.addEventListener('click', ()=>{ lines.splice(i, 1); if(!lines.length) lines.push({description: '', qty: 1, price: ''}); drawLines(); });
        r.appendChild(d); r.appendChild(q); r.appendChild(pr); r.appendChild(bin);
        liBox.appendChild(r);
      });
    };
    drawLines();
    const add = awcSmallBtn('+ Add line item');
    add.addEventListener('click', ()=>{ lines.push({description: '', qty: 1, price: ''}); drawLines(); });
    const wrap = document.createElement('div'); wrap.appendChild(liBox); wrap.appendChild(add);
    panel.appendChild(field('Line items', wrap));
    notes = document.createElement('textarea'); notes.rows = 2; notes.value = item.notes || '';
    panel.appendChild(field('Notes', notes));
  }
  const btns = document.createElement('div');
  btns.style.cssText = 'display:flex;gap:8px;';
  const save = document.createElement('button');
  save.type = 'button'; save.className = 'btn btn-primary'; save.style.cssText = 'flex:1;';
  save.textContent = 'Save changes';
  const cancel = document.createElement('button');
  cancel.type = 'button'; cancel.className = 'btn btn-ghost'; cancel.style.cssText = 'flex:1;';
  cancel.textContent = 'Cancel';
  cancel.addEventListener('click', ()=>{ if(onDone) onDone(); });
  save.addEventListener('click', ()=>{
    if(!date.value){ showToast('Pick a date'); return; }
    if(!techSel.value){ showToast('Choose a technician'); return; }
    const all = lsGet(key) || [];
    const it = all.find(x => x && x.id === id);
    if(!it){ showToast('This one is no longer on the schedule'); return; }
    if(isTask){
      if(!title.value.trim()){ showToast('Say what needs doing'); return; }
      Object.assign(it, {date: date.value, technicianId: techSel.value, title: title.value.trim(), details: details.value.trim(),
        photoRequired: photo._box.checked, videoRequired: video._box.checked});
    } else {
      const valid = lines.filter(li => String(li.description || '').trim()).map(li=>{
        const o = {description: String(li.description).trim(), qty: li.qty, price: li.price};
        if(li.filterClean) o.filterClean = true;
        return o;
      });
      if(!valid.length){ showToast('Add at least one line item'); return; }
      Object.assign(it, {date: date.value, technicianId: techSel.value, lineItems: valid, title: valid.map(v => v.description).join(', '),
        notes: notes.value.trim(), photoRequired: photo._box.checked, videoRequired: video._box.checked,
        emailCustomer: email._box.checked, emailPrices: prices._box.checked});
    }
    queueOfficeWork(isTask ? 'task' : 'work_order', id, false);
    if(!lsSet(key, all)){ showToast('Could not save — the phone is full'); return; }
    if(isTask){ try{ if(typeof tasks !== 'undefined') tasks = all; }catch(e){ weirProblem('awcVisitEditor', e); } }
    fieldNoteLocalChange();
    try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){ weirProblem('awcVisitEditor', e); }
    showToast('Saved');
    if(onDone) onDone();
  });
  btns.appendChild(save); btns.appendChild(cancel);
  panel.appendChild(btns);
  return panel;
}

function awcRenderCurrent(){
  if(awcKind === 'Quote'){ awcRenderQuoteCurrent(); return; }
  const box = document.getElementById('awcCurList');
  const tech = awcTechMenu('awcCurTech');
  const isTask = awcKind === 'Task';
  const today = todayDateStr();
  let rows;
  if(isTask){
    const open = (lsGet('tasks') || []).filter(t => t && !t.done);
    rows = open.filter(t => !tech || String(t.technicianId) === tech).map(t=>{
      const names = (t.customerIds || []).map(awcCustName).filter(Boolean);
      return {id: t.id, date: t.date, what: t.title || 'Task',
        who: names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' +' + (names.length - 2) : '') : 'No customer',
        techName: awcTechName(t.technicianId) || 'No technician',
        techId: String(t.technicianId || ''),
        bundle: t.taskGroupId || '',
        every: t.everyDays || (t.everyWeeks ? t.everyWeeks * 7 : 0),
        group: t.seriesId || '', groupLeft: t.seriesId ? open.filter(x => x.seriesId === t.seriesId).length : 1};
    });
  } else {
    const jobs = (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'scheduled');
    rows = jobs.filter(j => !tech || String(j.technicianId) === tech).map(j => ({
      id: j.id, date: j.date, who: awcCustName(j.customerId) || 'Customer', what: j.title || 'Work order',
      techName: awcTechName(j.technicianId) || 'No technician',
      // A repeat is one work order's visits for one technician (Oct 2)
      techId: String(j.technicianId || ''),
      bundle: j.workOrderId || '',
      workOrderNumber: j.workOrderNumber || 0,
      group: j.workOrderId || '',
      groupLeft: j.workOrderId ? jobs.filter(x => x.workOrderId === j.workOrderId
        && String(x.technicianId || '') === String(j.technicianId || '')).length : 1
    }));
  }
  rows.sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
  // A repeating task or work order is one row: its next date, with how many
  // are left (Oct 2). History still lists each one.
  const seenRepeat = new Set();
  rows = rows.filter(r=>{
    if(!r.group || r.groupLeft < 2) return true;
    const key = r.group + '|' + (r.techId || '');
    if(seenRepeat.has(key)) return false;
    seenRepeat.add(key);
    return true;
  });
  // One work order or task for several technicians is one row (Oct 2)
  {
    const byBundle = {};
    rows.forEach(r=>{ if(r.bundle) (byBundle[r.bundle] = byBundle[r.bundle] || []).push(r); });
    const placed = new Set();
    rows = rows.reduce((acc, r)=>{
      const members = r.bundle ? byBundle[r.bundle] : null;
      if(!members || new Set(members.map(m => m.techId)).size < 2){ acc.push(r); return acc; }
      if(placed.has(r.bundle)) return acc;
      placed.add(r.bundle);
      acc.push({isBundle: true, bundle: r.bundle, id: 'bundle:' + r.bundle, date: r.date, who: r.who, what: r.what,
        every: r.every || 0, workOrderNumber: r.workOrderNumber || 0});
      return acc;
    }, []);
  }
  box.innerHTML = '';
  if(!rows.length){
    box.innerHTML = '<p style="font-size:13.5px;color:var(--muted);margin:6px 0;">Nothing scheduled'
      + (tech ? ' for ' + awcEsc(awcTechName(tech)) : '') + '.</p>';
    return;
  }
  rows.slice(0, awcShown).forEach(r=>{
    const row = document.createElement('div');
    row.className = 'awc-row';
    if(r.isBundle){ awcBundleRow(isTask, r, row, today); box.appendChild(row); return; }
    const top = document.createElement('div');
    top.style.cssText = 'display:flex;gap:12px;align-items:flex-start;';
    const when = document.createElement('div');
    when.style.cssText = 'flex:0 0 92px;font-size:12.5px;font-weight:600;';
    when.textContent = awcShortDate(r.date);
    if(r.date && r.date < today){
      const od = document.createElement('div');
      od.style.cssText = 'font-size:11px;font-weight:700;color:var(--rust);';
      od.textContent = 'Overdue';
      when.appendChild(od);
    }
    const mid = document.createElement('div');
    mid.style.cssText = 'flex:1;min-width:0;';
    mid.innerHTML = '<div style="font-size:14px;font-weight:600;">' + awcEsc(r.who + ' \u2013 ' + r.what) + '</div>'
      + '<div style="font-size:12px;color:var(--muted);margin-top:2px;">' + awcEsc(r.techName
        + (r.group && r.groupLeft > 1 ? ' \u00b7 ' + (r.every ? 'Every ' + awcRepeatWords(r.every) : 'Repeats') + ' \u00b7 ' + r.groupLeft + ' left' : '')) + '</div>';
    top.appendChild(when); top.appendChild(mid);
    // A repeat opens its own window of dates; a single one opens underneath
    // to change it (Oct 19), and closes when pressed again
    let editorEl = null;
    if(r.groupLeft > 1){
      row.style.cursor = 'pointer';
      row.addEventListener('click', e=>{
        if(e.target.closest('button, input, a, select')) return;
        awcOpenRepeatWindow(isTask, r);
      });
    } else {
      row.style.cursor = 'pointer';
      if(awcCurOpen === r.id){
        top.style.cssText += 'background:var(--teal-pale);border-radius:10px 10px 0 0;padding:11px 10px;margin:-11px -2px 0;';
        editorEl = awcVisitEditor(isTask, r.id, ()=>{ awcCurOpen = null; awcRenderCurrent(); });
      }
      row.addEventListener('click', e=>{
        if(e.target.closest('button, input, a, select, textarea, label')) return;
        awcCurOpen = awcCurOpen === r.id ? null : r.id;
        awcRenderCurrent();
      });
    }
    const acts = document.createElement('div');
    acts.style.cssText = 'display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:8px;';
    // Edit: this one, in its form, changed in place (Oct 2)
    const edit = awcSmallBtn('Edit');
    edit.addEventListener('click', e=>{ e.stopPropagation(); awcOpenForEditing(isTask, r); });
    acts.appendChild(edit);
    const complete = awcSmallBtn('Mark completed');
    complete.addEventListener('click', ()=>{
      const stamp = new Date().toISOString();
      if(isTask){
        const list = lsGet('tasks') || [];
        const t = list.find(x => x.id === r.id);
        if(!t) return;
        Object.assign(t, {done: true, doneAt: stamp, doneBy: 'office'});
        lsSet('tasks', list);
        try{ if(typeof tasks !== 'undefined') tasks = list; }catch(e){ weirProblem('awcRenderCurrent', e); }
      } else {
        const jobs = lsGet('scheduledWorkOrders') || [];
        const j = jobs.find(x => x.id === r.id);
        if(!j) return;
        Object.assign(j, {status: 'done', doneAt: stamp, doneBy: 'office'});
        lsSet('scheduledWorkOrders', jobs);
      }
      fieldNoteLocalChange();
      awcRenderCurrent();
      try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){}
      showToast('Completed');
    });
    // Mark completed on a single one; a repeat's is in its window (Oct 2)
    if(!(r.groupLeft > 1)) acts.appendChild(complete);
    if(r.groupLeft > 1){
      const all = awcSmallBtn('Remove all ' + r.groupLeft, true);
      all.addEventListener('click', async ()=>{
        const ok = await confirmDialog('Take all ' + r.groupLeft + (isTask ? ' remaining dates of \u201c' + awcEsc(r.what) + '\u201d' : ' remaining visits of this work order') + ' off the routes?', 'Remove all ' + r.groupLeft);
        if(!ok) return;
        awcRemove(isTask, x => isTask ? (x.seriesId === r.group && !x.done)
          : (x.workOrderId === r.group && x.status === 'scheduled' && String(x.technicianId || '') === String(r.techId || '')));
        showToast('Removed ' + r.groupLeft);
      });
      acts.appendChild(all);
      const chev = document.createElement('span');
      chev.textContent = '\u203a';
      chev.setAttribute('aria-hidden', 'true');
      chev.style.cssText = 'color:var(--muted);font-size:22px;line-height:1;align-self:center;padding:0 2px;';
      acts.appendChild(chev);
    }
    // One bin per row (Oct 2): a repeat's Remove all is it; single dates come
    // off from inside the repeat
    if(!(r.groupLeft > 1)){
    const x = awcSmallBtn('Remove', true);
    x.addEventListener('click', async ()=>{
      const ok = await confirmDialog('Take \u201c' + awcEsc(r.who + ' \u2013 ' + r.what) + '\u201d on ' + awcShortDate(r.date) + ' off ' + awcEsc(r.techName) + '\u2019s route?', 'Remove');
      if(!ok) return;
      awcRemove(isTask, item => item.id === r.id);
      showToast('Removed');
    });
    acts.appendChild(x);
    }
    row.appendChild(top);
    if(editorEl) row.appendChild(editorEl);
    row.appendChild(acts);
    box.appendChild(row);
  });
  awcMoreButton(box, rows.length, awcRenderCurrent);
}

// A repeat's completed dates, newest first, in their own window (Oct 2)
function awcOpenHistoryGroup(lead){
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;max-height:82vh;display:flex;flex-direction:column;">'
    + '<h3 style="font-size:16px;margin:0 0 2px;"></h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;"></p>'
    + '<div data-list style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:0 10px;"></div>'
    + '<div class="btn-row" style="margin-top:12px;"><button type="button" class="btn btn-ghost" data-close>Close</button></div>'
    + '</div>';
  overlay.querySelector('h3').textContent = lead.title;
  overlay.querySelector('p').textContent = [lead.customer, lead.members.length + ' completed'].filter(Boolean).join(' \u00b7 ');
  const box = overlay.querySelector('[data-list]');
  lead.members.forEach((m, i)=>{
    const row = document.createElement('div');
    row.style.cssText = 'padding:9px 0;' + (i === lead.members.length - 1 ? '' : 'border-bottom:1px solid var(--line);');
    row.innerHTML = '<div style="font-size:14px;font-weight:600;">' + awcEsc(m.at ? new Date(m.at).toLocaleString() : 'Completed') + '</div>'
      + (m.by ? '<div style="font-size:12px;color:var(--muted);">by ' + awcEsc(m.by) + '</div>' : '')
      + (m.notes ? '<div style="font-size:13px;margin-top:4px;white-space:pre-line;">' + awcEsc(m.notes) + '</div>' : '');
    box.appendChild(row);
  });
  overlay.querySelector('[data-close]').addEventListener('click', ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); });
  document.body.appendChild(overlay);
}

// Taken off the route here, and off the server with the next sync
function awcRemove(isTask, match){
  const key = isTask ? 'tasks' : 'scheduledWorkOrders';
  const kind = isTask ? 'task' : 'work_order';
  const list = lsGet(key) || [];
  const gone = list.filter(match);
  gone.forEach(item => queueOfficeWork(kind, item.id, true));
  const kept = list.filter(item => !match(item));
  lsSet(key, kept);
  if(isTask){ try{ if(typeof tasks !== 'undefined') tasks = kept; }catch(e){ weirProblem('awcRemove', e); } }
  fieldNoteLocalChange();
  awcRenderCurrent();
  try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){}
}

// History: finished in the field, or marked completed by the office
function awcRenderHistory(){
  const box = document.getElementById('awcHistList');
  const tech = awcTechMenu('awcHistTech');
  const isTask = awcKind === 'Task';
  const byName = (doneBy, techId) => doneBy === 'office' ? 'the office' : (awcTechName(doneBy || techId) || '');
  const whoDid = (doneBy, techId) => String(doneBy === 'office' ? (techId || '') : (doneBy || techId || ''));
  let list = (isTask
    ? (lsGet('tasks') || []).filter(t => t && t.done).map(t => ({
        group: t.seriesId || '',
        title: t.title || 'Task', customer: (t.customerIds || []).map(awcCustName).filter(Boolean).join(', '),
        at: t.doneAt || '', notes: t.doneNotes || '', by: byName(t.doneBy, t.technicianId), techId: whoDid(t.doneBy, t.technicianId)}))
    : (lsGet('scheduledWorkOrders') || []).filter(j => j && j.status === 'done').map(j => ({
        group: j.workOrderId ? j.workOrderId + '|' + (j.technicianId || '') : '',
        title: j.title || 'Work order', customer: awcCustName(j.customerId),
        at: j.doneAt || '', notes: j.doneNotes || '', by: byName(j.doneBy, j.technicianId), techId: whoDid(j.doneBy, j.technicianId)})))
    .filter(x => !tech || x.techId === tech)
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
  // A repeat is one row, placed by its latest completion (Oct 2); it opens
  // every completed date
  {
    const lead = {};
    list = list.filter(x=>{
      if(!x.group) return true;
      if(lead[x.group]){ lead[x.group].members.push(x); return false; }
      x.members = [x];
      lead[x.group] = x;
      return true;
    });
  }
  box.innerHTML = '';
  if(!list.length){
    box.innerHTML = '<p style="font-size:13.5px;color:var(--muted);margin:6px 0;">'
      + (tech ? 'Nothing matches.' : 'Nothing finished yet. A ' + (isTask ? 'task' : 'work order') + ' a technician submits will show up here.') + '</p>';
    return;
  }
  list.slice(0, awcShown).forEach(s=>{
    const row = document.createElement('div');
    row.className = 'awc-row';
    const many = s.members && s.members.length > 1;
    row.innerHTML = '<div style="display:flex;align-items:center;gap:8px;"><div style="flex:1;min-width:0;">'
      + '<div style="font-weight:700;font-size:14px;">' + awcEsc((s.customer ? s.customer + ' \u2013 ' : '') + s.title) + '</div>'
      + '<div style="font-size:12px;color:var(--muted);margin-top:2px;">'
      + awcEsc([(many ? 'Last completed ' : '') + (s.at ? new Date(s.at).toLocaleString() : ''), s.by ? 'by ' + s.by : '',
          many ? s.members.length + ' completed' : ''].filter(Boolean).join(' \u00b7 ')) + '</div>'
      + (s.notes ? '<div style="font-size:13px;margin-top:6px;white-space:pre-line;">' + awcEsc(s.notes) + '</div>' : '')
      + '</div>' + (many ? '<span aria-hidden="true" style="color:var(--muted);font-size:22px;line-height:1;">\u203a</span>' : '') + '</div>';
    if(many){
      row.style.cursor = 'pointer';
      row.addEventListener('click', ()=> awcOpenHistoryGroup(s));
    }
    box.appendChild(row);
  });
  awcMoreButton(box, list.length, awcRenderHistory);
}

function acalEsc(t){ return String(t == null ? '' : t).replace(/[&<>"]/g, ch => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[ch])); }

function acalCust(id){ return (customers || []).find(c => c && String(c.id) === String(id)) || null; }

function acalTechName(id){ const t = (lsGet('technicians') || []).find(x => x && String(x.id) === String(id)); return (t && t.name) || (id ? 'Technician' : 'No technician'); }

async function acalFetchOffice(force){
  if(!force && Date.now() - acalOffice.at < 60000) return;
  try{
    // Since Oct 14 the website keeps each group and drain day as a record of
    // its own (snippet 33); the old single lists are no longer kept up to date
    const res = await fieldAuthed('/rest/v1/company_records?select=id,kind,data,deleted&kind=in.(filter_group,drain_entry)');
    if(res && res.ok && Array.isArray(res.body)){
      acalOffice.at = Date.now();
      const fg = [], dc = [];
      res.body.forEach(r=>{
        if(!r || r.deleted || !r.data || typeof r.data !== 'object') return;
        const item = Object.assign({}, r.data, {id: r.data.id || r.id});
        if(r.kind === 'filter_group') fg.push(item); else if(r.kind === 'drain_entry') dc.push(item);
      });
      // Added here with no signal and not sent yet: still on the calendar
      (lsGet('officeRecordsToSend') || []).forEach(x=>{
        if(!x || !x.item) return;
        const list = x.kind === 'filter_group' ? fg : x.kind === 'drain_entry' ? dc : null;
        if(!list) return;
        const i = list.findIndex(y => y && String(y.id) === x.id);
        if(x.item._deleted){ if(i !== -1) list.splice(i, 1); return; }
        if(i === -1) list.push(x.item); else list[i] = x.item;
      });
      acalOffice.filterGroups = fg;
      acalOffice.drainCalendar = dc;
      if(acalMode === 'calendar') acalDraw();
      return true;
    }
  }catch(e){}
  return false;
}

// A filter group or drain day changed here (Oct 26): straight to the server,
// as the website keeps them. Needs signal; false if it didn't go.
// With queue set (adding a job, Dec 15), no signal isn't a failure: the record is kept on this phone and goes
// to the office with the next sync, and the job is on the calendar and the route straight away.
function acalQueueRecord(kind, item){
  const q = (lsGet('officeRecordsToSend') || []).filter(x => !(x && x.kind === kind && x.id === String(item.id)));
  q.push({kind: kind, id: String(item.id), item: JSON.parse(JSON.stringify(item)), at: new Date().toISOString()});
  lsSet('officeRecordsToSend', q);
}

// Sends what was added with no signal. Each goes as it was made; stops at the first that can't go.
async function acalFlushQueuedRecords(){
  let q = lsGet('officeRecordsToSend') || [];
  let sent = 0;
  for(const x of q.slice()){
    try{
      const flat = syncExplode(x.item), changes = {};
      Object.keys(flat).forEach(f=>{ changes[f] = {t: x.at, v: flat[f]}; });
      const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {method: 'POST', body: JSON.stringify({p_kind: x.kind, p_id: x.id, p_changes: changes, p_base: null})});
      if(res && res.ok && res.body && res.body.result){ sent++; }
      else if(res && !res.offline && res.status && res.status !== 0 && (res.status === 400 || res.status === 403)){ /* refused: drop it */ }
      else return {ok: false, sent};
      q = (lsGet('officeRecordsToSend') || []).filter(y => !(y && y.kind === x.kind && y.id === x.id && y.at === x.at));
      lsSet('officeRecordsToSend', q);
    }catch(e){ return {ok: false, sent}; }
  }
  return {ok: true, sent};
}

async function acalPushOffice(kind, item, isNew, queue){
  try{
    // A drain day changed here that was already at the office (Nov 14): first make
    // sure it is still there. The server counts any new edit to a deleted day as
    // "bring it back", so a phone that hadn't heard it was taken off must not
    // send one.
    if(kind === 'drain_entry' && !isNew){
      const ok = await acalFetchOffice(true);
      if(!ok){ if(queue){ acalQueueRecord(kind, item); return true; } return false; }
      if(!(acalOffice.drainCalendar || []).some(x => x && String(x.id) === String(item.id))){
        try{ showToast('That drain was taken off at the office'); }catch(e){}
        try{ acalDraw(); }catch(e){}
        return false;
      }
    }
    const at = new Date().toISOString();
    const flat = syncExplode(item);
    const changes = {};
    Object.keys(flat).forEach(f=>{ changes[f] = {t: at, v: flat[f]}; });
    const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
      method: 'POST',
      body: JSON.stringify({p_kind: kind, p_id: String(item.id), p_changes: changes, p_base: null})
    });
    if(res && res.ok && res.body && res.body.result) return true;
    if(queue && (!res || res.offline || res.status === 0)){ acalQueueRecord(kind, item); return true; }
    return false;
  }catch(e){ if(queue){ try{ acalQueueRecord(kind, item); return true; }catch(e2){} } return false; }
}

// A day picked on the calendar with jobs on it: its list is brought into view (Dec 16). One that fills the screen
// goes to the top; a shorter one only as far as it needs to show whole.
function acalShowDay(){
  try{
    const el = document.getElementById('acalDay');
    if(!el) return;
    const on = acalOnDays()[acalSel];
    if(!on || !Object.keys(on).some(k => Array.isArray(on[k]) && on[k].length)) return;
    // Scrolled by hand (Dec 30): the browser's own scrolling counted a list as "in view" while it sat
    // behind the voice bar and the bottom tabs. Now the whole list comes up above them, or, when it is
    // too tall for that, its top goes to the top of the screen.
    let topLimit = 0, bottomLimit = window.innerHeight;
    const hdr = document.querySelector('header');
    if(hdr && getComputedStyle(hdr).display !== 'none' && getComputedStyle(hdr).position === 'fixed') topLimit = hdr.getBoundingClientRect().bottom;
    document.querySelectorAll('.bottombar, #voiceBar').forEach(b=>{
      const cs = getComputedStyle(b);
      if(cs.display === 'none' || cs.visibility === 'hidden') return;
      const r = b.getBoundingClientRect();
      if(r.height > 0 && r.top < bottomLimit) bottomLimit = r.top;
    });
    const r = el.getBoundingClientRect(), gap = 8;
    let by = 0;
    if(r.top < topLimit + gap) by = r.top - (topLimit + gap);
    else if(r.bottom > bottomLimit - gap) by = Math.min(r.bottom - (bottomLimit - gap), r.top - (topLimit + gap));
    if(by) window.scrollBy({top: by, behavior: 'smooth'});
  }catch(e){ weirProblem('acalShowDay', e); }
}

// Take a pool drain off the calendar from the app (Nov 2): its calendar entry
// goes at the office, its drains on the route that aren't done come off, and
// so does its Clean & refill visit
async function acalTakeOffDrain(r, iso){
  const e = r.entry;
  if(e){
    // Off the calendar on this phone first; the office hears when there is signal (Dec 16)
    if(Array.isArray(acalOffice.drainCalendar)) acalOffice.drainCalendar = acalOffice.drainCalendar.filter(x => !(x && x.id === e.id));
    let sentOk = false;
    try{
      const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {
        method: 'POST',
        body: JSON.stringify({p_kind: 'drain_entry', p_id: String(e.id), p_changes: {_deleted: {t: new Date().toISOString(), v: true}}, p_base: null})
      });
      sentOk = !!(res && res.ok && res.body && res.body.result);
    }catch(err){ sentOk = false; }
    if(!sentOk) acalQueueRecord('drain_entry', {id: String(e.id), _deleted: true});
  }
  // Its drains on the route
  const ids = e ? Object.keys(e.pushed || {}).map(k => e.pushed[k]).concat(e.pushedId ? [e.pushedId] : []) : [];
  const recs = lsGet('scheduledPoolDrains') || [];
  const gone = recs.filter(x => x && x.status !== 'done' && (ids.indexOf(x.id) !== -1 || (!e && String(x.customerId) === String(r.cid) && x.date === iso)));
  if(gone.length){
    lsSet('scheduledPoolDrains', recs.filter(x => gone.indexOf(x) === -1));
    gone.forEach(x => queueOfficeWork('pool_drain', x.id, true));
  }
  // Its Clean & refill
  if(e){
    const list = lsGet('tasks') || [];
    const refills = list.filter(t => t && t.refillOf === e.id && !t.done);
    if(refills.length){
      const keep = list.filter(t => refills.indexOf(t) === -1);
      lsSet('tasks', keep);
      try{ if(typeof tasks !== 'undefined') tasks = keep; }catch(err){ weirProblem('acalTakeOffDrain', err); }
      refills.forEach(t => queueOfficeWork('task', t.id, true));
    }
  }
  try{ fieldNoteLocalChange(); }catch(err){}
  return true;
}

// A customer's bodies of water, as the website lists them for a drain
function acalBodies(c){
  const out = [];
  if(!c) return [{key: 'pool', label: 'Pool'}];
  if(c.hasPool !== false) out.push({key: 'pool', label: 'Pool'});
  if(c.hasSpa) out.push({key: 'spa', label: 'Spa'});
  (c.fountains || []).forEach(f => { if(f && f.name) out.push({key: f.id, label: f.name}); });
  const saved = ((lsGet('customBodyOrder') || {})[c.id]) || [];
  if(Array.isArray(saved) && saved.length){
    const ordered = [];
    saved.forEach(k => { const b = out.find(x => x.key === k); if(b) ordered.push(b); });
    out.forEach(b => { if(ordered.indexOf(b) === -1) ordered.push(b); });
    return ordered.length ? ordered : [{key: 'pool', label: 'Pool'}];
  }
  return out.length ? out : [{key: 'pool', label: 'Pool'}];
}

// + Job → Filter clean or Pool drain (Oct 26): who, the technician (each
// customer's own to start) and Photo required, then Add to route. Like the
// website's Single filter clean and its calendar's + Pool drain, they go on
// that day's calendar and straight onto the technician's route.
function acalAddFcPd(kind, iso){
  const isFc = kind === 'fc';
  const nice = new Date(iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:440px;width:100%;max-height:88vh;overflow-y:auto;text-align:left;';
  box.innerHTML = '<h3 style="font-size:17px;margin:0 0 4px;"></h3><p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;"></p>'
    + '<div class="field" style="position:relative;"><label>Customers</label><div data-chips style="display:flex;flex-wrap:wrap;gap:6px;"></div>'
    + '<input type="text" data-search placeholder="Start typing a name\u2026" autocomplete="off">'
    + '<div data-sug style="display:none;position:absolute;left:0;right:0;z-index:40;background:#fff;border:1px solid var(--line);border-radius:10px;margin-top:4px;box-shadow:0 4px 14px rgba(15,46,46,0.14);max-height:240px;overflow-y:auto;"></div></div>'
    + '<div class="field"><label>Technician</label><select data-tech></select></div>'
    + '<div class="field" id="acalRpHost" style="display:none;"></div>'
    + '<label style="display:flex;align-items:center;gap:8px;font-size:14px;font-weight:500;margin:2px 0 8px;cursor:pointer;"><input type="checkbox" data-photo checked style="width:auto;margin:0;"> Photo required</label>'
    + '<label style="display:flex;align-items:center;gap:8px;font-size:14px;font-weight:500;margin:0 0 ' + (isFc ? '16px' : '8px') + ';cursor:pointer;"><input type="checkbox" data-email checked style="width:auto;margin:0;"> Email the customer</label>'
    + (isFc ? '' : '<div data-ov style="margin:0 0 16px;"><div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">'
      + '<label style="display:inline-flex;align-items:center;gap:8px;font-size:14px;font-weight:500;margin:0;cursor:pointer;"><input type="checkbox" data-ovbox style="width:auto;margin:0;"> Overnight drain</label>'
      + '<label data-ovwrap style="display:inline-flex;align-items:center;gap:8px;margin:0 0 0 auto;font-size:13px;font-weight:600;text-transform:none;letter-spacing:0;color:var(--ink);">Cleaning <select data-ovdays style="width:auto;margin:0;padding:6px 8px;"></select></label></div>'
      + '<div data-ovnote style="font-size:11.5px;color:var(--muted);margin:4px 0 0 26px;"></div></div>')
    + '<div class="btn-row" style="flex-wrap:nowrap;"><button type="button" class="btn btn-primary" data-go style="flex:1 1 0;">Add to route</button>'
    + '<button type="button" class="btn btn-ghost" data-cancel style="flex:1 1 0;">Cancel</button></div>';
  box.querySelector('h3').textContent = (isFc ? 'Filter clean' : 'Drain') + ' \u2013 ' + nice;
  box.querySelector('p').textContent = isFc ? 'For customers on their own, not in a group.' : 'Every body of water each customer has is drained.';
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  box.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.addEventListener('click', e=>{ if(e.target === overlay) close(); });
  const picked = [];
  const chips = box.querySelector('[data-chips]'), search = box.querySelector('[data-search]'), sug = box.querySelector('[data-sug]');
  const techSel = box.querySelector('[data-tech]');
  const addOpt = (v, t)=>{ const o = document.createElement('option'); o.value = v; o.textContent = t; techSel.appendChild(o); };
  addOpt('', 'Each customer\u2019s own');
  techniciansInOrder().forEach(t => { if(t && t.id) addOpt(String(t.id), t.name || 'Technician'); });
  if(acalTech) techSel.value = acalTech;
  const nameOf = c => (typeof displayName === 'function' ? displayName(c.name) : c.name) || 'Customer';
  // Where in the route (Nov 2): the same picker a work order or task has, for a
  // single customer; with more than one, each goes under its own customer
  // Overnight drain (Nov 9), pool drains only: starts as the customers' own setting
  // (next day unless they have set another); once changed it stays as chosen
  const ovBox = box.querySelector('[data-ovbox]'), ovDays = box.querySelector('[data-ovdays]');
  const ovWrap = box.querySelector('[data-ovwrap]'), ovNote = box.querySelector('[data-ovnote]');
  let ovTouched = false;
  const custOv = c => !!c && c.drainOvernight !== false;
  const custDays = c => Math.max(1, Math.min(30, Math.round(Number(c && c.drainCleanDays) || 1)));
  const dayWord = n => n === 1 ? 'Next day' : n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ({1: 'st', 2: 'nd', 3: 'rd'}[n % 10] || 'th')) + ' day';
  const fillDays = n=>{
    if(!ovDays) return;
    ovDays.innerHTML = '';
    const list = []; for(let i = 1; i <= 7; i++) list.push(i);
    if(list.indexOf(n) === -1) list.push(n);
    list.forEach(i=>{ const o = document.createElement('option'); o.value = String(i); o.textContent = dayWord(i); ovDays.appendChild(o); });
    ovDays.value = String(n);
  };
  const ovShow = ()=>{
    if(!ovBox) return;
    ovWrap.style.display = ovBox.checked ? '' : 'none';
    const n = Number(ovDays.value) || 1;
    ovNote.textContent = ovBox.checked ? 'Drained one day; cleaned and refilled ' + (n === 1 ? 'the next' : n + ' days later') + '.' : 'Drained and finished the same day. No Clean & refill is added.';
  };
  const ovSync = ()=>{
    if(!ovBox || ovTouched) return;
    const cs = picked.map(id => acalCust(id)).filter(Boolean);
    ovBox.checked = cs.length ? cs.every(custOv) : true;
    const first = cs.find(custOv) || cs[0];
    fillDays(first ? custDays(first) : 1);
    ovShow();
  };
  if(ovBox){
    ovBox.checked = true; fillDays(1); ovShow();
    ovBox.addEventListener('change', ()=>{ ovTouched = true; ovShow(); });
    ovDays.addEventListener('change', ()=>{ ovTouched = true; ovShow(); });
  }
  const rp = makeRoutePlace({host: 'acalRpHost', active: ()=> true, date: ()=> iso,
    techIds: ()=> techSel.value ? [techSel.value] : Array.from(new Set(picked.map(id => String((acalCust(id) || {}).technicianId || '')).filter(Boolean))),
    customerIds: ()=> picked.slice(),
    label: ()=> (isFc ? 'Filter clean' : 'Drain') + (picked.length === 1 ? ' \u00b7 ' + nameOf(acalCust(picked[0]) || {}) : ''),
    stopsFor: appRouteStopsFor, techName: id => acalTechName(id), nameOf: c => c.name || ''});
  techSel.addEventListener('change', ()=> rp.refresh());
  function drawChips(){
    chips.innerHTML = '';
    chips.style.marginBottom = picked.length ? '8px' : '0';
    picked.forEach(id=>{
      const c = acalCust(id);
      if(!c) return;
      const chip = document.createElement('span');
      chip.style.cssText = 'display:inline-flex;align-items:center;gap:6px;background:var(--teal-pale);color:var(--ink);font-size:13px;font-weight:600;padding:6px 10px;border-radius:8px;';
      chip.textContent = nameOf(c);
      const x = document.createElement('button');
      x.type = 'button'; x.textContent = '\u00d7'; x.setAttribute('aria-label', 'Remove');
      x.style.cssText = 'border:0;background:none;padding:0 2px;font-size:16px;line-height:1;cursor:pointer;color:var(--muted);width:auto;';
      x.addEventListener('click', ()=>{ picked.splice(picked.indexOf(id), 1); drawChips(); });
      chip.appendChild(x);
      chips.appendChild(chip);
    });
    rp.refresh();
    ovSync();
  }
  function drawSug(){
    const term = search.value.trim().toLowerCase();
    sug.innerHTML = '';
    if(!term){ sug.style.display = 'none'; return; }
    const list = (customers || []).filter(c => c && !c.deleted && !c.oneTime && c.active !== false && picked.indexOf(c.id) === -1
      && [c.name, c.address, c.phone].some(v => String(v || '').toLowerCase().indexOf(term) !== -1)).slice(0, 12);
    const addRow = ()=>{
      const r = jobNameOnlyRow(search.value, (name, keep)=>{ const c = addNameOnlyCustomer(name, keep); picked.push(c.id); search.value = ''; drawSug(); drawChips(); search.blur(); });
      if(r) sug.appendChild(r);
    };
    if(!list.length){ sug.innerHTML = '<div style="font-size:13px;color:var(--muted);padding:10px 12px;">Nobody matches.</div>'; addRow(); sug.style.display = 'block'; return; }
    list.forEach(c=>{
      const row = document.createElement('div');
      row.className = 'press-row';
      row.style.cssText = 'padding:10px 12px;cursor:pointer;border-top:1px solid var(--line);font-size:14px;';
      row.innerHTML = '<div style="font-weight:600;"></div><div style="font-size:12px;color:var(--muted);"></div>';
      row.children[0].textContent = nameOf(c);
      row.children[1].textContent = (c.address || 'No address on file') + ' \u00b7 ' + acalTechName(c.technicianId);
      const pick = e=>{ e.preventDefault(); picked.push(c.id); search.value = ''; drawSug(); drawChips(); search.blur(); };   // lets go once picked (Nov 17)
      row.addEventListener('mousedown', pick);
      row.addEventListener('touchstart', pick, {passive: false});
      sug.appendChild(row);
    });
    addRow();
    sug.style.display = 'block';
  }
  search.addEventListener('input', drawSug);
  search.addEventListener('focus', drawSug);
  search.addEventListener('blur', ()=> setTimeout(()=>{ sug.style.display = 'none'; }, 150));
  const go = box.querySelector('[data-go]');
  go.addEventListener('click', async ()=>{
    const tech = techSel.value;
    if(!picked.length){ showToast('Add a customer first'); search.focus(); return; }
    const noTech = !tech ? picked.filter(id => !((acalCust(id) || {}).technicianId)) : [];
    if(noTech.length){ showToast((noTech.length === 1 ? nameOf(acalCust(noTech[0])) + ' has' : 'Some have') + ' no technician of their own. Choose one.'); techSel.focus(); return; }
    // Someone typed in by name goes to the technician chosen, so their phone has them
    if(tech) giveNameOnlyTech(picked.map(id => acalCust(id)), tech);
    go.disabled = true; go.textContent = 'Adding\u2026';
    // The office's latest first, so nothing it just changed is lost
    await acalFetchOffice(true);   // no signal is fine: it goes to the office with the next sync (Dec 15)
    const photo = box.querySelector('[data-photo]').checked;
    const place = rp.value();
    const ok = isFc ? await acalAddFilterCleans(iso, picked, tech, photo, box.querySelector('[data-email]').checked, place)
                    : await acalAddDrains(iso, picked, tech, photo, place, box.querySelector('[data-email]').checked, ovTouched ? {overnight: ovBox.checked, cleanDays: Number(ovDays.value) || 1} : null);
    if(!ok){ go.disabled = false; go.textContent = 'Add to route'; showToast('That didn\u2019t reach the office \u2014 try again when you have signal'); return; }
    close();
    acalDraw();
    try{ renderHomeList(); }catch(e){}
    const who = picked.length === 1 ? nameOf(acalCust(picked[0])) + '\u2019s ' : picked.length + ' ';
    showToast(who + (isFc ? (picked.length === 1 ? 'filter clean' : 'filter cleans') : (picked.length === 1 ? 'drain' : 'drains')) + ' added to the route for ' + nice);
  });
  setTimeout(()=> search.focus(), 0);
}

async function acalAddFilterCleans(iso, ids, tech, photo, email, placeAfter){
  const groups = acalOffice.filterGroups || [];
  let g = groups.find(x => x && x.solo && x.date === iso);
  const isNew = !g;
  if(!g) g = {id: 'fgs_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), name: 'Customers on their own', solo: true,
              date: iso, technicianId: '', customerIds: [], photoRequired: true, emailCustomer: true};
  g = JSON.parse(JSON.stringify(g));
  const wasSent = !!g.finalized;
  g.customerIds = g.customerIds || [];
  g.custTech = g.custTech || {}; g.custPhoto = g.custPhoto || {}; g.custEmail = g.custEmail || {}; g.custPlace = g.custPlace || {};
  ids.forEach(id=>{
    if(g.customerIds.indexOf(id) === -1) g.customerIds.push(id);
    const own = String((acalCust(id) || {}).technicianId || '');
    if(tech && tech !== own) g.custTech[id] = tech; else delete g.custTech[id];
    // Where in the route (Nov 2), kept on the group so the website keeps it too
    if(typeof placeAfter === 'string') g.custPlace[id] = placeAfter; else delete g.custPlace[id];
    g.custPhoto[id] = photo;
    g.custEmail[id] = email;
    if(g.custHold) delete g.custHold[id];
    if(Array.isArray(g.pausedIds)) g.pausedIds = g.pausedIds.filter(x => x !== id);
  });
  if(!wasSent){
    // Anyone already on that day's list but not sent yet stays as they were
    g.custHold = g.custHold || {};
    g.customerIds.forEach(id => { if(ids.indexOf(id) === -1) g.custHold[id] = true; });
    g.finalized = true;
    g.scheduledAt = new Date().toISOString();
  }
  if(!(await acalPushOffice('filter_group', g, isNew, true))) return false;
  if(isNew) groups.push(g); else groups.splice(groups.findIndex(x => x && x.id === g.id), 1, g);
  acalOffice.filterGroups = groups;
  // Each one's filter clean on its technician's route, as the website makes it
  const sched = lsGet('scheduledFilterCleans') || [];
  ids.forEach(id=>{
    const tId = g.custTech[id] || String((acalCust(id) || {}).technicianId || '');
    let r = sched.find(x => x && !x.reopened && x.groupId === g.id && x.customerId === id && x.status !== 'done');
    if(!r){ r = {id: weirFilterCleanId(g, id, null, x => sched.some(y => y && y.id === x)), groupId: g.id, customerId: id, status: 'scheduled', lineItems: []}; sched.push(r); }
    Object.assign(r, {groupName: g.name, technicianId: tId, date: iso, order: g.customerIds.indexOf(id), photoRequired: photo, emailCustomer: email});
    if(typeof placeAfter === 'string') r.placeAfter = placeAfter; else delete r.placeAfter;
    queueOfficeWork('filter_clean', r.id);
  });
  lsSet('scheduledFilterCleans', sched);
  try{ fieldNoteLocalChange(); }catch(e){ weirProblem('acalAddFilterCleans', e); }
  return true;
}

async function acalAddDrains(iso, ids, tech, photo, placeAfter, email, ov){
  const cal = acalOffice.drainCalendar || [];
  const recs = lsGet('scheduledPoolDrains') || [];
  const entries = [];
  const sameDay = cal.filter(e => e && e.date === iso);
  ids.forEach(cid=>{
    const c = acalCust(cid);
    let e = sameDay.find(x => x.customerId === cid);
    e = e ? JSON.parse(JSON.stringify(e)) : {id: 'dc_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), date: iso, customerId: cid};
    const bodies = acalBodies(c);
    e.bodyKinds = bodies.map(b => b.key);
    e.bodyKind = e.bodyKinds[0];
    const own = String((c && c.technicianId) || '');
    if(tech && tech !== own) e.technicianId = tech; else delete e.technicianId;
    if(!photo) e.photoRequired = false; else delete e.photoRequired;
    if(email === false) e.emailCustomer = false; else delete e.emailCustomer;
    // This drain's own Overnight tick and cleaning day, only where they differ from the customer's (Nov 9)
    if(ov){
      const cOv = !!c && c.drainOvernight !== false, cDays = Math.max(1, Math.min(30, Math.round(Number(c && c.drainCleanDays) || 1)));
      if(ov.overnight !== cOv) e.overnight = ov.overnight; else delete e.overnight;
      if(ov.overnight && ov.cleanDays !== cDays) e.cleanDays = ov.cleanDays; else delete e.cleanDays;
      if(ov.leaveEmpty) e.leaveEmpty = true; else delete e.leaveEmpty;   // drained and left empty: no Clean & refill (Dec 10)
    }
    if(typeof placeAfter === 'string') e.placeAfter = placeAfter; else delete e.placeAfter;   // where in the route (Nov 2)
    e.pushed = e.pushed || {};
    const order = Math.max(0, sameDay.findIndex(x => x.customerId === cid)) || sameDay.length;
    bodies.forEach(b=>{
      let r = e.pushed[b.key] ? recs.find(x => x && x.id === e.pushed[b.key]) : null;
      if(!r || r.status === 'done'){ r = {id: 'pd_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7), calendarId: e.id, customerId: cid, status: 'scheduled'}; recs.push(r); e.pushed[b.key] = r.id; }
      Object.assign(r, {date: iso, technicianId: tech || own, bodyKey: b.key, bodyName: b.label,
        bodyKind: b.key === 'pool' || b.key === 'spa' ? b.key : (/fountain/i.test(b.label) ? 'fountain' : 'extra'), order: order,
        photoRequired: !(c && c.drainPhotoRequired === false) && photo, emailCustomer: !(c && c.drainEmailCustomer === false) && email !== false});
      if(typeof placeAfter === 'string') r.placeAfter = placeAfter; else delete r.placeAfter;
    });
    entries.push(e);
  });
  // Overnight drains get their Clean & refill right away (Nov 9): a task that many days
  // after the drain (next day unless set otherwise), as the website makes it. Marked on
  // the entry so taking the job off by hand doesn't bring it back.
  const refillTasks = [], refillGone = [];
  {
    const list = lsGet('tasks') || [];
    const nice = d => new Date(d + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'});
    const addDays = (d, n)=>{ const x = new Date(d + 'T12:00:00'); x.setDate(x.getDate() + n); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0') + '-' + String(x.getDate()).padStart(2, '0'); };
    entries.forEach(e=>{
      const c = acalCust(e.customerId);
      const over = typeof e.overnight === 'boolean' ? e.overnight : !!c && c.drainOvernight !== false;
      const days = Math.max(1, Math.min(30, Math.round(Number(e.cleanDays) || Number(c && c.drainCleanDays) || 1)));
      const have = list.filter(t => t && (t.refillOf === e.id || t.id === 'task_refill_' + e.id));
      if(!over){
        have.filter(t => !t.done).forEach(t => refillGone.push(t));
        return;
      }
      if(have.length){
        have.filter(t => !t.done && t.date !== addDays(iso, days)).forEach(t => { t.date = addDays(iso, days); refillTasks.push(t); });
        return;
      }
      refillTasks.push({
        id: 'task_refill_' + e.id, title: 'Clean & refill', details: 'Second day of the overnight drain on ' + nice(iso) + '.',
        technicianId: e.technicianId || (c && c.technicianId) || '',
        date: addDays(iso, days), customerIds: [e.customerId], everyWeeks: 0, everyDays: 0, seriesId: '', taskGroupId: '',
        photoRequired: !(c && c.drainCleanPhotoRequired === false), videoRequired: false, done: false, createdAt: new Date().toISOString(),
        refillOf: e.id
      });
      e.refillMade = true;
    });
  }
  const knownIds = new Set(cal.map(x => x && x.id));
  for(const e of entries){ if(!(await acalPushOffice('drain_entry', e, !knownIds.has(e.id), true))) return false; }
  if(refillTasks.length || refillGone.length){
    let list = lsGet('tasks') || [];
    refillGone.forEach(t => { list = list.filter(x => x !== t && x.id !== t.id); queueOfficeWork('task', t.id, true); });
    refillTasks.forEach(t=>{
      const i = list.findIndex(x => x && x.id === t.id);
      if(i === -1) list.push(t); else list[i] = t;
      queueOfficeWork('task', t.id);
    });
    lsSet('tasks', list);
    try{ if(typeof tasks !== 'undefined') tasks = list; }catch(err){ weirProblem('acalAddDrains', err); }
  }
  entries.forEach(e=>{
    const i = cal.findIndex(x => x && x.id === e.id);
    if(i === -1) cal.push(e); else cal[i] = e;
    Object.keys(e.pushed).forEach(k => queueOfficeWork('pool_drain', e.pushed[k]));
  });
  acalOffice.drainCalendar = cal;
  lsSet('scheduledPoolDrains', recs);
  try{ fieldNoteLocalChange(); }catch(e){ weirProblem('acalAddDrains', e); }
  return true;
}

function showHomeTab(which){
  // The calendar always opens on the current month (Nov 9)
  if(which === 'calendar' && acalMode !== 'calendar'){ acalMonth = ''; acalSel = ''; acalJobMenu = false; }
  acalMode = which === 'calendar' && isAdminUser() ? 'calendar' : 'today';
  const cal = acalMode === 'calendar';
  const a = document.getElementById('btnHomeTabToday'), b = document.getElementById('btnHomeTabCal');
  if(a) a.className = 'btn ' + (cal ? 'btn-ghost' : 'btn-primary');
  if(b) b.className = 'btn ' + (cal ? 'btn-primary' : 'btn-ghost');
  ['homeHeaderWrap', 'homeListCard'].forEach(id=>{ const el = document.getElementById(id); if(el) el.style.display = cal ? 'none' : ''; });
  const card = document.getElementById('appCalCard');
  if(card) card.style.display = cal ? 'block' : 'none';
  if(cal){ acalDraw(); acalFetchOffice(); }
  else { acalJobMenu = false; try{ renderHomeList(); }catch(e){} }
  try{ bottomTabMark(); }catch(e){}
}

// Everything on each day, for the technician chosen
function acalOnDays(){
  const by = {};
  const day = d => (by[d] = by[d] || {fc: [], pd: [], wo: [], tk: []});
  const mineTech = id => !acalTech || String(id || '') === String(acalTech);
  const fcRecs = lsGet('scheduledFilterCleans') || [];
  const pdRecs = lsGet('scheduledPoolDrains') || [];
  if(Array.isArray(acalOffice.filterGroups)){
    acalOffice.filterGroups.forEach(g=>{
      if(!g || !g.date) return;
      const paused = id => Array.isArray(g.pausedIds) && g.pausedIds.indexOf(id) !== -1;
      const techOf = cid => (g.custTech && g.custTech[cid]) || g.technicianId || (g.solo ? ((acalCust(cid) || {}).technicianId || '') : '');
      // Rescheduled to another day on the route (Nov 2): shown on that day instead
      const movedAway = cid => fcRecs.some(f => f && !f.reopened && f.groupId === g.id && f.customerId === cid && f.status !== 'done' && f.date && f.date !== g.date)
        && !fcRecs.some(f => f && !f.reopened && f.groupId === g.id && f.customerId === cid && f.date === g.date);
      const rows = (g.customerIds || []).filter(cid => !paused(cid) && acalCust(cid) && !movedAway(cid)).map(cid=>{
        const rec = fcRecs.find(f => f && !f.reopened && f.groupId === g.id && f.customerId === cid && f.date === g.date && f.status === 'done')
          || fcRecs.find(f => f && !f.reopened && f.groupId === g.id && f.customerId === cid && f.date === g.date);
        const st = rec && rec.status === 'done' ? 'done' : (g.finalized && !(g.custHold && g.custHold[cid]) ? 'app' : '');
        return {cid: cid, st: st, tech: (rec && rec.technicianId) || techOf(cid), gid: g.id, extra: (g.custExtra && Array.isArray(g.custExtra[cid])) ? g.custExtra[cid] : []};
      }).filter(r => mineTech(r.tech));
      if(rows.length) day(g.date).fc.push({name: g.solo ? 'On their own' : (g.name || 'Group'), solo: !!g.solo, tech: g.technicianId, rows: rows});
    });
    // Filter cleans on the route on a day their group isn't (moved, or made
    // again from Serviced): on that day, on their own (Nov 2)
    const extra = {};
    fcRecs.forEach(f=>{
      if(!f || f.reopened || !f.date || !acalCust(f.customerId) || !mineTech(f.technicianId)) return;
      const g = f.groupId ? acalOffice.filterGroups.find(x => x && x.id === f.groupId) : null;
      if(g && g.date === f.date && (g.customerIds || []).indexOf(f.customerId) !== -1) return;
      const solo = acalOffice.filterGroups.find(x => x && x.solo && x.date === f.date && (x.customerIds || []).indexOf(f.customerId) !== -1);
      if(solo) return;
      (extra[f.date] = extra[f.date] || {name: 'On their own', solo: true, tech: '', rows: []}).rows.push({cid: f.customerId, st: f.status === 'done' ? 'done' : 'app', tech: f.technicianId});
    });
    Object.keys(extra).forEach(d => day(d).fc.push(extra[d]));
  } else {
    // Not reached the server yet: what's in the app
    const groups = {};
    fcRecs.forEach(f=>{
      if(!f || f.reopened || !f.date || !acalCust(f.customerId) || !mineTech(f.technicianId)) return;
      const k = f.date + '\u0002' + (f.groupId || '');
      (groups[k] = groups[k] || {date: f.date, name: f.groupName || 'Filter cleans', rows: []}).rows.push({cid: f.customerId, st: f.status === 'done' ? 'done' : 'app', tech: f.technicianId});
    });
    Object.keys(groups).forEach(k => day(groups[k].date).fc.push(groups[k]));
  }
  if(Array.isArray(acalOffice.drainCalendar)){
    acalOffice.drainCalendar.forEach(e=>{
      const c = e && acalCust(e.customerId);
      if(!c || !e.date) return;
      const tech = e.technicianId || c.technicianId || '';
      if(!mineTech(tech)) return;
      const ids = Object.keys(e.pushed || {}).map(k => e.pushed[k]).concat(e.pushedId ? [e.pushedId] : []);
      const recs = pdRecs.filter(r => r && ids.indexOf(r.id) !== -1);
      // Every drain of it rescheduled to another day on the route (Nov 2): shown there
      if(recs.length && recs.every(r => !r.reopened && r.status !== 'done' && r.date && r.date !== e.date)) return;
      const st = !recs.length ? '' : (recs.every(r => r.status === 'done') ? 'done' : 'app');
      const kinds = (Array.isArray(e.bodyKinds) && e.bodyKinds.length ? e.bodyKinds : [e.bodyKind || 'pool']);
      const bodies = recs.length ? recs.map(r => r.bodyName || r.bodyKind) : kinds.map(k => ({pool: 'Pool', spa: 'Spa', fountain: 'Fountain', extra: 'Extra'})[k] || 'Body of water');
      day(e.date).pd.push({cid: e.customerId, st: st, tech: tech, bodies: bodies, entry: e});
    });
    // Drains on the route on a day their calendar entry isn't: on that day (Nov 2)
    const shown = {};
    pdRecs.forEach(r=>{
      if(!r || r.reopened || !r.date || !acalCust(r.customerId) || !mineTech(r.technicianId)) return;
      const e = acalOffice.drainCalendar.find(x => x && (x.id === r.calendarId || Object.keys(x.pushed || {}).some(k => x.pushed[k] === r.id) || x.pushedId === r.id));
      if(e && e.date === r.date) return;
      const k = r.date + '\u0002' + r.customerId;
      if(shown[k]){ shown[k].bodies.push(r.bodyName || r.bodyKind); if(r.status !== 'done') shown[k].st = 'app'; return; }
      shown[k] = {cid: r.customerId, st: r.status === 'done' ? 'done' : 'app', tech: r.technicianId, bodies: [r.bodyName || r.bodyKind || 'Pool'], entry: e ? Object.assign({}, e, {date: r.date}) : null};
      day(r.date).pd.push(shown[k]);
    });
  } else {
    const seen = {};
    pdRecs.forEach(r=>{
      if(!r || r.reopened || !r.date || !acalCust(r.customerId) || !mineTech(r.technicianId)) return;
      const k = r.date + '\u0002' + r.customerId;
      if(seen[k]){ seen[k].bodies.push(r.bodyName || r.bodyKind); if(r.status !== 'done') seen[k].st = 'app'; return; }
      seen[k] = {cid: r.customerId, st: r.status === 'done' ? 'done' : 'app', tech: r.technicianId, bodies: [r.bodyName || r.bodyKind]};
      day(r.date).pd.push(seen[k]);
    });
  }
  (lsGet('scheduledWorkOrders') || []).forEach(j=>{
    if(!j || j.reopened || !j.date || !acalCust(j.customerId) || !mineTech(j.technicianId)) return;
    day(j.date).wo.push({rec: j, cid: j.customerId, st: j.status === 'done' ? 'done' : j.held ? '' : 'app', tech: j.technicianId, fcLike: woIsFilterClean(j.lineItems)});
  });
  (lsGet('tasks') || []).forEach(t=>{
    if(!t || t.reopened || !t.date || !mineTech(t.technicianId)) return;
    // A task for several customers has a row for each of them (Nov 20), not just the first
    const cids = (t.customerIds || []).filter(Boolean);
    (cids.length ? cids : [t.customerId || '']).forEach(cid=>{
      day(t.date).tk.push({rec: t, cid: cid, many: cids.length > 1, st: t.done ? 'done' : t.held ? '' : 'app', tech: t.technicianId, crLike: isRefillJob(t)});
    });
  });
  return by;
}

function acalCount(on, k){ return k === 'fc' ? on.fc.reduce((n, g) => n + g.rows.length, 0) : on[k].length; }

function acalAllRows(on, k){ return k === 'fc' ? on.fc.reduce((a, g) => a.concat(g.rows), []) : on[k]; }

// One state for a kind's tag: not in app if any are, done if all are, else in the app
function acalTagState(rows){
  if(rows.some(r => r.st === '')) return '';
  return rows.every(r => r.st === 'done') ? 'done' : 'app';
}

function acalDraw(){
  const card = document.getElementById('appCalCard');
  if(!card) return;
  const today = todayDateStr();
  if(!acalMonth) acalMonth = today.slice(0, 7);
  const byDay = acalOnDays();
  const [yy, mm] = acalMonth.split('-').map(Number);
  const btn = (text, cls, css) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'btn ' + (cls || 'btn-ghost'); b.style.cssText = 'width:auto;flex:0 0 auto;' + (css || ''); b.innerHTML = text; return b; };
  card.innerHTML = '';
  const head = document.createElement('div');
  head.style.cssText = 'display:flex;align-items:center;gap:6px;';
  const prev = btn('‹', 'btn-ghost', 'width:36px;padding:7px 0;');
  const next = btn('›', 'btn-ghost', 'width:36px;padding:7px 0;');
  const label = document.createElement('b');
  label.style.cssText = 'flex:1;text-align:center;font-size:15px;';
  label.textContent = new Date(yy, mm - 1, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
  const go = d => { acalMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); acalSel = ''; acalJobMenu = false; acalDraw(); };
  prev.addEventListener('click', ()=> go(new Date(yy, mm - 2, 1)));
  next.addEventListener('click', ()=> go(new Date(yy, mm, 1)));
  const pickBtn = btn('<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/></svg>',
    'btn-ghost', 'width:36px;padding:7px 0;display:inline-flex;align-items:center;justify-content:center;' + (acalPick ? 'background:var(--teal-pale);' : ''));
  pickBtn.title = 'Pick a month and year';
  // A window now, not a box under the month (Nov 1)
  pickBtn.addEventListener('click', ()=> monthPickWindow(acalMonth || (yy + '-' + String(mm).padStart(2, '0')), m=>{ acalPick = false; go(new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1, 1)); }, 14));
  head.appendChild(prev); head.appendChild(label); head.appendChild(next); head.appendChild(pickBtn);
  card.appendChild(head);
  // Whose: everyone, or one technician
  const techSel = document.createElement('select');
  techSel.style.cssText = 'width:100%;margin-top:10px;';
  const opt = (v, t) => { const o = document.createElement('option'); o.value = v; o.textContent = t; techSel.appendChild(o); };
  opt('', 'All technicians');
  techniciansInOrder().forEach(t => { if(t && t.id) opt(String(t.id), t.name || 'Technician'); });
  techSel.value = acalTech;
  techSel.addEventListener('change', ()=>{ acalTech = techSel.value; acalDraw(); });
  card.appendChild(techSel);
  if(acalPick){
    const mp = document.createElement('div');
    mp.style.cssText = 'border:1px solid var(--line);border-radius:12px;padding:10px;margin-top:10px;';
    const yr = document.createElement('div');
    yr.style.cssText = 'display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;';
    const yP = btn('‹', 'btn-ghost', 'width:32px;padding:4px 0;'), yN = btn('›', 'btn-ghost', 'width:32px;padding:4px 0;');
    const yL = document.createElement('b'); yL.textContent = String(acalPickYear);
    yP.addEventListener('click', ()=>{ acalPickYear--; acalDraw(); });
    yN.addEventListener('click', ()=>{ acalPickYear++; acalDraw(); });
    yr.appendChild(yP); yr.appendChild(yL); yr.appendChild(yN);
    mp.appendChild(yr);
    const mg = document.createElement('div');
    mg.style.cssText = 'display:grid;grid-template-columns:repeat(4,1fr);gap:6px;';
    for(let i = 0; i < 12; i++){
      const here = acalPickYear === yy && i === mm - 1;
      const mb = btn(new Date(2000, i, 1).toLocaleDateString(undefined, {month: 'short'}), here ? 'btn-primary' : 'btn-ghost', 'width:100%;padding:6px 0;font-size:12.5px;');
      mb.addEventListener('click', ()=>{ acalPick = false; go(new Date(acalPickYear, i, 1)); });
      mg.appendChild(mb);
    }
    mp.appendChild(mg);
    card.appendChild(mp);
  }
  // The month: six weeks, the same height always
  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px;margin-top:10px;';
  ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(d => grid.insertAdjacentHTML('beforeend', '<div style="font-size:10.5px;font-weight:700;color:var(--muted);text-align:center;padding:2px 0;">' + d + '</div>'));
  const first = new Date(yy, mm - 1, 1).getDay(), daysIn = new Date(yy, mm, 0).getDate();
  // The days of the month before and after fill the empty spaces, faded so it
  // is plain they are not this month's (Nov 6)
  const fadeCell = (n)=>{ const c = document.createElement('div');
    c.style.cssText = 'height:66px;overflow:hidden;border:1px solid var(--line);border-radius:7px;padding:3px;background:#f6f8f8;min-width:0;opacity:.5;';
    c.innerHTML = '<div style="font-size:11px;font-weight:700;color:var(--muted);">' + n + '</div>'; return c; };
  const prevDays = new Date(yy, mm - 1, 0).getDate();
  for(let i = 0; i < first; i++) grid.appendChild(fadeCell(prevDays - first + 1 + i));
  for(let d = 1; d <= daysIn; d++){
    const iso = acalMonth + '-' + String(d).padStart(2, '0');
    const on = byDay[iso] || {fc: [], pd: [], wo: [], tk: []};
    const cell = document.createElement('div');
    cell.dataset.acalDay = iso;
    const isSel = iso === acalSel;
    cell.style.cssText = 'height:66px;overflow:hidden;border:1px solid var(--line);border-radius:7px;padding:3px;background:#fff;cursor:pointer;min-width:0;'
      + (isSel ? 'background:var(--teal-pale);border-color:var(--teal-deep);box-shadow:inset 0 0 0 1px var(--teal-deep);' : '');
    cell.innerHTML = '<div style="font-size:11px;font-weight:700;' + (iso === today ? 'color:#fff;background:var(--teal-deep);border-radius:50%;width:19px;height:19px;display:flex;align-items:center;justify-content:center;' : 'color:var(--ink);') + '">' + d + '</div>';
    const tags = document.createElement('div');
    tags.style.cssText = 'display:flex;flex-wrap:wrap;gap:5px 4px;margin-top:5px;';
    ['fc', 'pd', 'cr', 'wo', 'tk'].forEach(k=>{
      // Work orders with a filter clean on them count as filter cleans (Nov 1)
      // Clean & refill tasks get their own CR tag (Nov 1)
      let rows = k === 'cr' ? on.tk.filter(r => r.crLike) : acalAllRows(on, k);
      if(k === 'tk') rows = rows.filter(r => !r.crLike);
      if(k === 'fc') rows = rows.concat(on.wo.filter(r => r.fcLike));
      if(k === 'wo') rows = rows.filter(r => !r.fcLike);
      const n = rows.length;
      if(!n) return;
      const st = acalTagState(rows);
      const t = document.createElement('span');
      // In its job's color, with a dot for where it's up to (Oct 28)
      t.style.cssText = "position:relative;font-family:'JetBrains Mono',monospace;font-size:8.5px;font-weight:700;padding:1px 3px;border-radius:4px;line-height:1.25;"
        + 'color:' + ACAL_TAGS[k][3] + ';background:' + ACAL_TAGS[k][2] + ';box-shadow:inset 0 0 0 1px ' + ACAL_TAGS[k][3] + '55;';
      t.textContent = ACAL_TAGS[k][0] + (n > 1 ? ' ' + n : '');
      const dot = document.createElement('i');
      // On the corner, so two tags still fit side by side on a phone
      dot.style.cssText = 'position:absolute;right:-4px;top:-4px;width:6px;height:6px;border-radius:50%;box-shadow:0 0 0 1.5px #fff;background:' + ACAL_STATES[st][1] + ';';
      t.appendChild(dot);
      t.title = ACAL_TAGS[k][1] + ' — ' + ACAL_STATES[st][0];
      tags.appendChild(t);
    });
    cell.appendChild(tags);
    // Another day: its window, with the + Job list closed
    cell.addEventListener('click', ()=>{
      if(Date.now() - acalSwipedAt < 500) return;   // the tap a swipe leaves behind
      acalSel = acalSel === iso ? '' : iso; acalJobMenu = false; acalDraw();
      if(acalSel) acalShowDay();
    });
    grid.appendChild(cell);
  }
  const used = first + daysIn, tail = (7 - used % 7) % 7;
  for(let i = 1; i <= tail; i++) grid.appendChild(fadeCell(i));
  // Swipe the month (Oct 25): left for the next month, right for the one
  // before. A sideways swipe only, so scrolling up and down still works, and
  // the day under the finger isn't opened by it.
  grid.style.touchAction = 'pan-y';
  if(acalSlide){
    grid.style.animation = 'acalSlide' + (acalSlide > 0 ? 'Next' : 'Prev') + ' .2s ease';
    acalSlide = 0;
  }
  let sx = 0, sy = 0, st = 0;
  grid.addEventListener('touchstart', e=>{
    if(e.touches.length !== 1) return;
    sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now();
  }, {passive: true});
  grid.addEventListener('touchend', e=>{
    const t = e.changedTouches && e.changedTouches[0];
    if(!t || !st) return;
    const dx = t.clientX - sx, dy = t.clientY - sy;
    st = Date.now() - st > 800 ? 0 : st;
    if(!st || Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy) * 1.5) { st = 0; return; }
    st = 0; acalSwipedAt = Date.now();
    acalSlide = dx < 0 ? 1 : -1;
    go(new Date(yy, mm - 1 + acalSlide, 1));
  }, {passive: true});
  card.appendChild(grid);
  const key = document.createElement('div');
  key.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px 12px;font-size:11px;color:var(--muted);margin-top:10px;align-items:center;';
  key.innerHTML = Object.keys(ACAL_TAGS).map(k => "<span style=\"display:inline-flex;align-items:center;gap:4px;\"><b style=\"font-family:'JetBrains Mono',monospace;font-size:9px;padding:1px 3px;border-radius:4px;color:" + ACAL_TAGS[k][3] + ';background:' + ACAL_TAGS[k][2] + ';box-shadow:inset 0 0 0 1px ' + ACAL_TAGS[k][3] + '55;">' + ACAL_TAGS[k][0] + '</b>' + ACAL_TAGS[k][1].replace(/s$/, '') + '</span>').join('')
    + '<span style="flex-basis:100%;height:0;"></span>'
    + Object.keys(ACAL_STATES).map(s => '<span style="display:inline-flex;align-items:center;gap:5px;"><i style="width:8px;height:8px;border-radius:50%;background:' + ACAL_STATES[s][1] + ';"></i>' + ACAL_STATES[s][0] + '</span>').join('');
  card.appendChild(key);
  if(acalSel) card.appendChild(acalDayWindow(byDay[acalSel] || {fc: [], pd: [], wo: [], tk: []}));
}
