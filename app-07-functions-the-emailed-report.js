// app-07-functions-the-emailed-report.js
// Part 7 of 8 of the phone app's code. Only functions: they are available everywhere as soon as this file loads.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.

// Email clients strip <style> blocks and ignore CSS variables, so the emailed
// version is built separately from the one on screen: tables, inline styles,
// nothing clever. Looks the same in Gmail, Outlook and Apple Mail.
function emailBrand(){
  const saved = lsGet('reportEmailStyle') || {};
  return {
    colour:   saved.colour || '#134E4A',
    greeting: saved.greeting !== undefined ? saved.greeting
                : '',
    signoff:  saved.signoff !== undefined ? saved.signoff
                : 'Thank you for your business.',
    showContact: saved.showContact !== false,
    showReadings: saved.showReadings !== false
  };
}

function emailContactLine(){
  // Mail clients turn anything that looks like a phone number, email address or
  // web address into a blue underlined link, which is unreadable against the
  // dark header. Wrapping each piece in its own styled span, and declaring the
  // colour on every level, keeps them plain white text.
  const plain = (text)=>
    '<span style="color:#4A5A58;text-decoration:none;">' + esc(text) + '</span>';

  const bits = [];
  const phone = lsGet('accountPhone');
  const mail  = lsGet('accountEmail');
  const site  = lsGet('businessWebsite');
  if(phone) bits.push(plain(phone));
  if(mail)  bits.push(plain(mail));
  if(site)  bits.push(plain(site));
  return bits.join(' &nbsp;&middot;&nbsp; ');
}

// Readings and products as a plain two-column table
function emailRows(pairs){
  if(!pairs.length) return '';
  return pairs.map((p, i)=>
    '<tr>'
    + '<td style="padding:7px 10px;border-bottom:1px solid #E6E9E8;color:#4A5A58;'
    + 'font-size:14px;' + (i === 0 ? 'border-top:1px solid #E6E9E8;' : '') + '">'
    + esc(p[0]) + '</td>'
    + '<td style="padding:7px 10px;border-bottom:1px solid #E6E9E8;color:#16302E;'
    + 'font-size:14px;font-weight:600;text-align:right;white-space:nowrap;'
    + (i === 0 ? 'border-top:1px solid #E6E9E8;' : '') + '">'
    + esc(p[1]) + '</td>'
    + '</tr>').join('');
}

function emailSectionBlock(title, pairs){
  if(!pairs.length) return '';
  return '<tr><td style="padding:18px 0 6px;">'
    + '<div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;'
    + 'letter-spacing:0.06em;">' + esc(title) + '</div></td></tr>'
    + '<tr><td><table role="presentation" width="100%" cellpadding="0" cellspacing="0" '
    + 'border="0" style="border-collapse:collapse;">' + emailRows(pairs) + '</table></td></tr>';
}

// sections: [{label, readingPairs, productPairs, servicePairs}]
// The repairs and replacements the technician ticked for the customer's
// report, in order; each with a photo gets a cid the email refers to (Nov 10)
function sharedRepairsOf(sections){
  const out = [];
  let n = 0;
  (sections || []).forEach(s=>{
    const r = (s && s.reading) || {};
    (Array.isArray(r.repairs) ? r.repairs : []).forEach(it=>{
      if(!it || it.share !== true || !String(it.name || '').trim()) return;
      const hasPhoto = !!(it.photo && !isPhotoRef(it.photo));
      out.push({name: String(it.name).trim(), photo: hasPhoto ? it.photo : null, cid: hasPhoto ? 'repair-' + (++n) : '', body: String(s.label || '')});
    });
  });
  return out;
}

function repairsEmailRow(items){
  if(!items || !items.length) return '';
  const only = items.every(x => /spa/i.test(x.body)) ? 'spa' : 'pool';
  return '<tr><td style="padding:20px 26px 0;">'
    + '<div style="border:1.5px solid #EFC9BC;background:#FDF3EF;border-radius:10px;padding:14px 16px;">'
    + '<div style="font-size:14.5px;font-weight:600;color:#8C3B2A;">We noticed an issue while servicing your ' + only + ' today.</div>'
    + items.map(x =>
        '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#FFFFFF;border:1px solid #EFD6CD;border-radius:8px;margin-top:10px;"><tr>'
        + '<td style="padding:10px 12px;font-size:14.5px;font-weight:600;color:#16302E;">' + esc(x.name) + '</td>'
        // No picture here (Nov 17): the photo is in the report's photos at the bottom, labelled with this name
        + '</tr></table>').join('')
    + '</div></td></tr>';
}

function buildReportEmailHtml(customer, whenText, sections, opts){
  const b = emailBrand();
  // The field apps have no companyName() helper — read it the same way the
  // website stores it, and fall back to something that is never blank
  const company = (lsGet('companyName') || '').trim() || 'Your pool service';
  const o = opts || {};

  let body = '';
  if(typeof emailUpdateNote === 'string' && emailUpdateNote){
    body += '<tr><td style="padding:16px 0 0;font-size:13px;font-weight:600;color:#7A5A12;">' + esc(emailUpdateNote) + '</td></tr>';
  }
  sections.forEach(s=>{
    body += '<tr><td style="padding:22px 0 0;">'
      + '<div style="font-size:16px;font-weight:700;color:#16302E;">' + esc(s.label) + '</div>'
      + '</td></tr>';
    if(s.skipped){
      body += '<tr><td style="padding:6px 0 0;font-size:14px;color:#B8492E;font-weight:600;">Skipped this visit</td></tr>';
      return;
    }
    if(b.showReadings) body += emailSectionBlock('Readings', s.readingPairs || []);
    body += emailSectionBlock('Chemicals added', s.productPairs || []);
    body += emailSectionBlock('Service performed', s.servicePairs || []);
  });

  const contact = b.showContact ? emailContactLine() : '';

  // A head, purely to stop mail clients turning the contact line into blue
  // underlined links. format-detection asks them not to; the style block
  // catches Apple Mail and Gmail, which link anyway and then restyle it.
  return '<!DOCTYPE html><html><head>'
    + '<meta charset="utf-8">'
    + '<meta name="format-detection" content="telephone=no,address=no,email=no,date=no">'
    + '<style>a[href^="tel"],a[href^="mailto"],a[href^="http"],a[x-apple-data-detectors]{'
    + 'color:inherit !important;text-decoration:none !important;'
    + 'font-size:inherit !important;font-family:inherit !important;'
    + 'font-weight:inherit !important;}</style>'
    + '</head><body style="margin:0;padding:0;background:#F4F6F5;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
    + 'style="background:#F4F6F5;padding:24px 12px;">'
    + '<tr><td align="center">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" '
    + 'style="max-width:580px;background:#FFFFFF;border-radius:12px;overflow:hidden;'
    + 'font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Arial,sans-serif;">'

    // Header
    + '<tr><td style="background:' + esc(b.colour) + ';padding:22px 26px;">'
    + '<div style="font-size:19px;font-weight:700;color:#FFFFFF;">' + esc(company) + '</div>'
    + '</td></tr>'

    // Who and when
    + '<tr><td style="padding:24px 26px 0;">'
    + (b.greeting ? '<div style="font-size:14.5px;color:#4A5A58;margin-bottom:16px;">'
        + esc(b.greeting) + '</div>' : '')
    // Who actually did the work, above the customer's name
    // Say what the name is. On its own above the customer's name it read as
    // though it might be a second customer, or the company, or nothing at all.
    + (o.technician ? '<div style="font-size:12px;font-weight:700;color:#0F766E;'
        + 'text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">'
        + 'Technician: ' + esc(o.technician) + '</div>' : '')
    + '<div style="font-size:17px;font-weight:700;color:#16302E;">'
    + esc(customer.name) + '</div>'
    + (customer.address ? '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">'
        + esc(customer.address) + '</div>' : '')
    + '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + esc(whenText) + '</div>'
    + (o.skipped ? '<div style="margin-top:14px;padding:11px 13px;background:#FDF3E7;'
        + 'border:1px solid #EDC79B;border-radius:8px;font-size:13.5px;color:#8A5A22;">'
        + esc(o.skipReason || 'No service was performed on this visit.') + '</div>' : '')
    + '</td></tr>'
    + repairsEmailRow(o.repairs)

    // The report itself
    + '<tr><td style="padding:0 26px;">'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">'
    + body + '</table></td></tr>'

    // Footer
    + '<tr><td style="padding:26px;">'
    + (b.signoff ? '<div style="font-size:14px;color:#4A5A58;padding-top:18px;'
        + 'border-top:1px solid #E6E9E8;">' + esc(b.signoff) + '</div>' : '')
    + '<div style="font-size:13.5px;font-weight:600;color:#16302E;margin-top:10px;">'
    + esc(company) + '</div>'
    // Phone, email and website sit here rather than in the header — they are
    // how a customer replies, which is what they want at the end, and on a
    // light background they read properly.
    + (contact ? '<div style="font-size:12.5px;color:#4A5A58;margin-top:4px;">'
        + contact + '</div>' : '')
    + (lsGet('licenseNumber') ? '<div style="font-size:11.5px;color:#8A9997;margin-top:3px;">'
        + 'License ' + esc(lsGet('licenseNumber')) + '</div>' : '')
    + '</td></tr>'

    + '</table></td></tr></table></body></html>';
}

// ---- Work order and filter clean emails (Oct 3) ----
// Submitting one emails the customer: what was done, each item's price and
// the total (work orders), and the photo. The technician's notes, the office's
// own notes and the video stay with the office. Sent by the office as
// "<the company> via Weir"; held here and tried again with each sync while
// there's no signal.
function buildJobEmailHtml(customer, job, techName){
  const b = emailBrand();
  const company = (lsGet('companyName') || '').trim() || 'Your pool service';
  const isWO = job.kind === 'work order';
  const num = isWO && job.workOrderNumber ? ' #' + String(job.workOrderNumber).padStart(4, '0') : '';
  const what = job.kind === 'task' ? (job.title || 'Task') : job.kind === 'pool drain' ? drainTitle(job) : fcTitle(job);   // a drain says which (Oct 19)
  const heading = (isWO ? 'Work order' + num : what) + ' completed';
  const when = job.doneAt ? new Date(job.doneAt) : new Date((job.date || '') + 'T12:00:00');
  const whenText = when.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'});
  const cell = 'padding:7px 0;border-bottom:1px solid #E6E9E8;';
  let rows = '';
  // Prices unless the office unticked Include prices on it (Oct 3)
  const withPrices = job.emailPrices !== false;
  if(isWO){
    let total = 0;
    (job.lineItems || []).filter(li => li && String(li.description || '').trim()).forEach(li=>{
      const qty = Number(li.qty) || 1, price = Number(li.price) || 0;
      total += qty * price;
      rows += '<tr><td style="' + cell + '">' + esc(li.description) + (qty !== 1 ? ' \u00d7 ' + qty : '')
        + (li.detail ? '<div style="font-size:12.5px;color:#6B7B79;margin-top:2px;">' + esc(li.detail) + '</div>' : '') + '</td>'
        + '<td style="' + cell + 'text-align:right;">' + (withPrices ? '$' + (qty * price).toFixed(2) : '') + '</td></tr>';
    });
    if(rows && withPrices) rows += '<tr><td style="padding:7px 0;font-weight:700;color:#16302E;">Total</td>'
      + '<td style="padding:7px 0;text-align:right;font-weight:700;color:#16302E;">$' + total.toFixed(2) + '</td></tr>';
    // The extra work done, ticked (Nov 3), no prices
    (job.doneExtraWork || []).forEach(t=>{
      rows += '<tr><td style="' + cell + '">' + esc(t) + '</td><td style="' + cell + 'text-align:right;color:#2E8B57;font-weight:700;">\u2713</td></tr>';
    });
  } else {
    rows = '<tr><td style="' + cell + '">' + esc(what) + '</td><td style="' + cell + '"></td></tr>';
    // A task or Clean & refill: its extra work, ticked (Nov 30)
    if(job.kind === 'task') (job.doneExtraWork || []).forEach(t=>{
      rows += '<tr><td style="' + cell + '">' + esc(t) + '</td><td style="' + cell + 'text-align:right;color:#2E8B57;font-weight:700;">\u2713</td></tr>';
    });
    // A drain: the autofill valve and pump checks (Nov 1)
    if(job.kind === 'pool drain' || job.kind === 'filter clean') (job.doneExtraWork || []).filter(t => DRAIN_CHECKS.indexOf(t) !== -1 || FILTER_CHECKS.indexOf(t) !== -1 || t === FILTER_CHECK_OLD).forEach(t=>{
      rows += '<tr><td style="' + cell + '">' + esc(t) + '</td><td style="' + cell + 'text-align:right;color:#2E8B57;font-weight:700;">\u2713</td></tr>';
    });
  }
  const contact = b.showContact ? emailContactLine() : '';
  return '<!DOCTYPE html><html><head><meta charset="utf-8">'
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
    + '<tr><td style="background:' + esc(b.colour) + ';padding:22px 26px;">'
    + '<div style="font-size:19px;font-weight:700;color:#FFFFFF;">' + esc(company) + '</div></td></tr>'
    + '<tr><td style="padding:24px 26px 0;">'
    + (b.greeting ? '<div style="font-size:14.5px;color:#4A5A58;margin-bottom:16px;">' + esc(b.greeting) + '</div>' : '')
    + (techName ? '<div style="font-size:12px;font-weight:700;color:#0F766E;text-transform:uppercase;letter-spacing:0.06em;margin-bottom:6px;">'
        + 'Technician: ' + esc(techName) + '</div>' : '')
    + '<div style="font-size:17px;font-weight:700;color:#16302E;">' + esc(customer.name) + '</div>'
    + (customer.address ? '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + esc(customer.address) + '</div>' : '')
    + '<div style="font-size:13.5px;color:#6B7B79;margin-top:3px;">' + esc(whenText) + '</div>'
    + '</td></tr>'
    + '<tr><td style="padding:22px 26px 0;">'
    + '<div style="font-size:16px;font-weight:700;color:#16302E;">' + esc(heading) + '</div>'
    + '<div style="font-size:12px;font-weight:700;color:#1F8A8C;text-transform:uppercase;letter-spacing:0.06em;margin:14px 0 4px;">Work done</div>'
    + '<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="font-size:14px;color:#334444;">'
    + rows + '</table></td></tr>'
    // The office adds the photo above this footer
    + '<tr><td style="padding:26px;">'
    + (b.signoff ? '<div style="font-size:14px;color:#4A5A58;padding-top:18px;border-top:1px solid #E6E9E8;">' + esc(b.signoff) + '</div>' : '')
    + '<div style="font-size:13.5px;font-weight:600;color:#16302E;margin-top:10px;">' + esc(company) + '</div>'
    + (contact ? '<div style="font-size:12.5px;color:#4A5A58;margin-top:4px;">' + contact + '</div>' : '')
    + (lsGet('licenseNumber') ? '<div style="font-size:11.5px;color:#8A9997;margin-top:3px;">License ' + esc(lsGet('licenseNumber')) + '</div>' : '')
    + '</td></tr></table></td></tr></table></body></html>';
}

// The subject and kind of a job's email, and its text version for copying and downloading (Dec 2)
function jobEmailSubject(customer, job){
  const isWO = job.kind === 'work order';
  const num = isWO && job.workOrderNumber ? ' #' + String(job.workOrderNumber).padStart(4, '0') : '';
  return (isWO ? 'Work order' + num : job.kind === 'pool drain' ? drainTitle(job) : job.kind === 'task' ? (job.title || 'Task') : 'Filter clean')
    + ' completed \u2014 ' + customer.name;
}
function jobEmailKind(job){
  return job.kind === 'work order' ? 'workorder' : job.kind === 'pool drain' ? 'drain' : job.kind === 'task' ? 'email' : 'clean';
}
function jobReportText(customer, job, techName){
  const isWO = job.kind === 'work order';
  const num = isWO && job.workOrderNumber ? ' #' + String(job.workOrderNumber).padStart(4, '0') : '';
  const what = job.kind === 'task' ? (job.title || 'Task') : job.kind === 'pool drain' ? drainTitle(job) : fcTitle(job);
  const when = job.doneAt ? new Date(job.doneAt) : new Date((job.date || '') + 'T12:00:00');
  const lines = [(isWO ? 'Work order' + num : what).toUpperCase() + ' COMPLETED',
    customer.name + (customer.address ? ' \u2014 ' + customer.address : ''),
    'Date: ' + when.toLocaleDateString(undefined, {weekday: 'long', month: 'long', day: 'numeric', year: 'numeric'})];
  if(techName) lines.push('Technician: ' + techName);
  lines.push('', 'Work done:');
  const withPrices = job.emailPrices !== false;
  let total = 0, any = false;
  if(isWO){
    (job.lineItems || []).filter(li => li && String(li.description || '').trim()).forEach(li=>{
      const qty = Number(li.qty) || 1, price = Number(li.price) || 0;
      total += qty * price; any = true;
      lines.push('- ' + li.description + (qty !== 1 ? ' x ' + qty : '') + (withPrices ? ': $' + (qty * price).toFixed(2) : '')
        + (li.detail ? ' (' + li.detail + ')' : ''));
    });
    if(any && withPrices) lines.push('Total: $' + total.toFixed(2));
    (job.doneExtraWork || []).forEach(t => lines.push('- ' + t + ' (done)'));
  } else {
    lines.push('- ' + what);
    (job.doneExtraWork || []).forEach(t => lines.push('- ' + t + ' (done)'));
  }
  return lines.join('\n');
}

function queueJobEmail(customer, job){
  const to = customerEmailTo(customer);
  if(!to || to.indexOf('@') === -1) return;          // nobody to send it to
  const techName = job.doneBy && job.doneBy !== 'office' ? techNameFor(job.doneBy) : '';
  const isWO = job.kind === 'work order';
  const num = isWO && job.workOrderNumber ? ' #' + String(job.workOrderNumber).padStart(4, '0') : '';
  const q = lsGet('jobEmailsToSend') || [];
  const isDrain = job.kind === 'pool drain';
  const isTask = job.kind === 'task';
  q.push({key: job.kind + ':' + job.id, to: to, customerId: customer.id, kind: isWO ? 'workorder' : isDrain ? 'drain' : isTask ? 'email' : 'clean',
          subject: (isWO ? 'Work order' + num : isDrain ? drainTitle(job) : isTask ? (job.title || 'Task') : 'Filter clean') + ' completed \u2014 ' + customer.name,
          html: buildJobEmailHtml(customer, job, techName),
          photo: isPhotoRef(job.donePhoto) ? job.donePhoto : null,
          photoMore: (job.donePhotoMore || []).filter(isPhotoRef)});
  lsSet('jobEmailsToSend', q);
  sendJobEmails();
}

async function sendJobEmails(){
  if(jobEmailsSending) return;
  const q = lsGet('jobEmailsToSend') || [];
  if(!q.length) return;
  const session = deviceGet('session');
  if(!session || !session.access_token) return;
  jobEmailsSending = true;
  try{
    for(const item of q){
      const photos = [];
      const refs = [item.photo].concat(item.photoMore || []).filter(Boolean);
      for(let i = 0; i < refs.length; i++){
        const src = await resolvePhoto(refs[i]);
        if(!src) continue;
        let content = '';
        try{ content = String(await webpToJpegDataUrl(src) || '').split(',')[1] || ''; }catch(e){ weirProblem('sendJobEmails', e); }
        if(!content){ try{ content = String(src).split(',')[1] || ''; }catch(e){ weirProblem('sendJobEmails', e); } }
        if(content) photos.push({filename: 'photo-' + (i + 1) + '.jpg', content: content, caption: ''});
      }
      let res;
      try{
        res = await fetch(FIELD_SUPABASE_URL + '/functions/v1/send-report', {
          method: 'POST',
          headers: {'apikey': FIELD_SUPABASE_KEY, 'Authorization': 'Bearer ' + session.access_token,
                    'Content-Type': 'application/json'},
          body: JSON.stringify({to: cleanEmailTo(item.to) || item.to, subject: item.subject, html: item.html,
                                customerId: item.customerId, photos: photos, kind: item.kind || undefined})
        });
      }catch(e){ break; }                              // no signal: next sync
      if(res.status === 401){ await fieldRefresh(); break; }
      // Sent, or refused for good (a bad address): either way off the list
      if(res.ok || res.status === 400 || res.status === 403){
        lsSet('jobEmailsToSend', (lsGet('jobEmailsToSend') || []).filter(x => x.key !== item.key));
        if(res.ok) showToast(item.subject.split(' \u2014 ')[0] + ' emailed to the customer');
      } else break;
    }
  }finally{ jobEmailsSending = false; }
}

// ---- Sending a report from the office ----
// The phone hands the report over and the office sends it, so a phone that is
// off, closed or out of signal no longer holds somebody's report up. It goes
// out as "<the company> via Weir", with replies going to the company's own
// address — both read from the server, so nobody can send as anyone else.
function noteLastReport(by, why, counts){
  try{
    const note = {at: new Date().toISOString(), by: by, why: why || ''};
    if(counts) Object.assign(note, counts);
    deviceSet('lastReport', note);
    setTimeout(fieldRenderSyncCard, 0);
  }catch(e){}
}

async function sendReportFromOffice(customerId, type){
  const actions = document.getElementById('reportActions');
  const email = actions.dataset.email;
  const custName = actions.dataset.customerName;
  const session = deviceGet('session');
  if(!session || !session.access_token){
    noteLastReport('held', 'this phone needs signing in again');
    // Held, and sent once this phone is signed in and has signal (Oct 3)
    await holdReportEmail(customerId, type, email, custName);
    return {ok: false, reason: 'held'};
  }

  const photos = [];
  // Every photo gathered has to leave the phone. Sizing one down can fail —
  // a phone runs out of room converting several camera photos in a row — and
  // that used to drop the photo without a word. Now the original goes instead,
  // and anything that still cannot be read is counted and reported.
  let couldNotRead = 0;
  for(const p of (currentReportPhotos || [])){
    let content = '';
    try{
      const jpeg = await webpToJpegDataUrl(p.source);
      content = String(jpeg || '').split(',')[1] || '';
    }catch(e){ weirProblem('sendReportFromOffice', e); }
    if(!content){
      // Send it as it was rather than not at all
      try{ content = String(p.source || '').split(',')[1] || ''; }catch(e){ weirProblem('sendReportFromOffice', e); }
    }
    if(content){
      photos.push({filename: p.name || 'photo.jpg', content: content, caption: p.caption || '', ...(p.inline ? {cid: p.inline} : {})});
    } else {
      couldNotRead++;
    }
  }

  try{
    const res = await fetch(FIELD_SUPABASE_URL + '/functions/v1/send-report', {
      method: 'POST',
      headers: {'apikey': FIELD_SUPABASE_KEY,
                'Authorization': 'Bearer ' + session.access_token,
                'Content-Type': 'application/json'},
      body: JSON.stringify({
        to: cleanEmailTo(email) || email,
        subject: reportEmailSubject(type, custName),
        html: currentReportHtml || currentReportText,
        customerId: customerId,
        photos: photos,
        kind: type === 'job' && currentReportMeta ? currentReportMeta.kind : 'report'
      })
    });
    if(res.status === 401){
      // The sign-in needed refreshing; the next attempt will carry a fresh one
      const again = await fieldRefresh();
      return {ok: false, reason: again === true ? 'retry' : 'signed-out'};
    }
    const body = await res.json().catch(()=> ({}));
    if(!res.ok){
      noteLastReport('the old way', (body.error || ('the office said ' + res.status)));
      return {ok: false, reason: 'refused', message: body.error || ''};
    }
    noteLastReport('office', '', {sent: photos.length, shown: body.photos,
                                  linked: body.linked,
                                  gathered: (currentReportPhotos || []).length,
                                  unreadable: couldNotRead,
                                  taken: lastPhotoTally.taken,
                                  missing: (photosNotOnThisPhone || []).slice(0, 8)});
    return {ok: true};
  }catch(e){
    noteLastReport('held', 'no connection when it was sent');
    // No signal: held on this phone and sent as soon as there is (Oct 3)
    await holdReportEmail(customerId, type, email, custName);
    return {ok: false, reason: 'held'};
  }
}

// ---- Emails that didn't go out, for the office's Alerts → Emails (Oct 8) ----
// Kept with the company setup and sent with the next sync. What arrives from
// the office is added to what's here, never swapped for it.
function recordEmailFailure(customerId, customerName, what, to, reason){
  try{
    const all = Object.assign({}, lsGet('emailFailures') || {});
    const id = 'emailfail:' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    all[id] = {t: Date.now(), customerId: customerId || '', name: customerName || '', to: to || '',
      what: what || 'Email', reason: reason || '', by: (typeof currentUser !== 'undefined' && currentUser && currentUser.name) || ''};
    const cut = Date.now() - 40 * 86400000;
    Object.keys(all).forEach(k => { if(!(all[k] && all[k].t > cut)) delete all[k]; });
    lsSet('emailFailures', all);
    queueSetupSend('emailFailures');
    try{ clearTimeout(syncTimer); syncTimer = setTimeout(()=> fieldSync(), 2000); }catch(e){ weirProblem('recordEmailFailure', e); }
  }catch(e){ weirProblem('recordEmailFailure', e); }
}

// ---- Service report emails held for signal (Oct 3) ----
// Like work order and filter clean emails: a report that couldn't go waits on
// this phone — its layout, who it's to, and its photos (kept in the photo
// store, not the list) — and goes out by itself once there's signal.
function reportEmailSubject(type, custName){
  return type === 'job' && currentReportMeta ? currentReportMeta.subject : reportTypeLabel(type) + ' service report \u2014 ' + custName;
}

async function holdReportEmail(customerId, type, email, custName){
  try{
    const photos = [];
    for(const p of (currentReportPhotos || [])){
      const ref = await storePhoto(p.source, 'heldreport');
      if(ref) photos.push({name: p.name || 'photo.jpg', caption: p.caption || '', ref: ref, ...(p.inline ? {inline: p.inline} : {})});
    }
    const q = lsGet('reportEmailsToSend') || [];
    q.push({key: 'rep_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      to: email, subject: reportEmailSubject(type, custName),
      html: currentReportHtml || currentReportText, customerId: customerId, photos: photos,
      heldAt: new Date().toISOString()});
    lsSet('reportEmailsToSend', q);
  }catch(e){ weirProblem('holdReportEmail', e); }
}

async function sendHeldReportEmails(){
  if(reportEmailsSending) return;
  const q = lsGet('reportEmailsToSend') || [];
  if(!q.length) return;
  const session = deviceGet('session');
  if(!session || !session.access_token) return;
  if(typeof navigator !== 'undefined' && navigator.onLine === false) return;
  reportEmailsSending = true;
  try{
    for(const item of q){
      const photos = [];
      for(const p of (item.photos || [])){
        let content = '';
        try{
          const src = await resolvePhoto(p.ref);
          const jpeg = src ? await webpToJpegDataUrl(src) : '';
          content = String(jpeg || src || '').split(',')[1] || '';
        }catch(e){ weirProblem('sendHeldReportEmails', e); }
        if(content) photos.push({filename: p.name, content: content, caption: p.caption || '', ...(p.inline ? {cid: p.inline} : {})});
      }
      let res;
      try{
        res = await fetch(FIELD_SUPABASE_URL + '/functions/v1/send-report', {
          method: 'POST',
          headers: {'apikey': FIELD_SUPABASE_KEY, 'Authorization': 'Bearer ' + (deviceGet('session') || {}).access_token,
                    'Content-Type': 'application/json'},
          body: JSON.stringify({to: cleanEmailTo(item.to) || item.to, subject: item.subject, html: item.html, customerId: item.customerId, photos: photos, kind: 'report'})
        });
      }catch(e){ break; }                       // still no signal: try again later
      if(res.status === 401){ await fieldRefresh(); break; }
      if(res.ok || res.status === 400 || res.status === 403){
        // Sent, or refused for good (a bad address, say): either way off the list
        lsSet('reportEmailsToSend', (lsGet('reportEmailsToSend') || []).filter(x => x.key !== item.key));
        (item.photos || []).forEach(p=>{
          if(isPhotoRef(p.ref)){ try{ deletePhotoData(String(p.ref).slice(PHOTO_REF.length)); }catch(e){ weirProblem('sendHeldReportEmails', e); } }
        });
        if(res.ok){
          noteLastReport('office', 'sent once there was signal');
          showToast(item.subject.split(' \u2014 ')[1] + '\u2019s report emailed');
        } else {
          let why = '';
          try{ const body = await res.json(); why = body && body.error ? ': ' + body.error : ''; }catch(e){ weirProblem('sendHeldReportEmails', e); }
          recordEmailFailure(item.customerId, item.subject.split(' \u2014 ')[1], 'Service report', item.to,
            why ? why.slice(2) : 'The email service refused it (' + res.status + ')');
          showToast('A held report for ' + item.subject.split(' \u2014 ')[1] + ' could not be sent' + why + '. Resend it from the Report tab.');
        }
      } else break;                             // the office is having trouble: later
    }
  }finally{ reportEmailsSending = false; }
}

function sendViaEmailJS(...args){
  return isAdminUser() ? adminVersion_sendViaEmailJS.apply(this, args) : techVersion_sendViaEmailJS.apply(this, args);
}

async function adminVersion_sendViaEmailJS(customerId, type){
  const actions = document.getElementById('reportActions');
  const email = actions.dataset.email;
  const custName = actions.dataset.customerName;

  const templateParams = {
    to_email: email,
    subject: 'Service report — ' + custName,
    message: currentReportHtml || currentReportText,
    message_text: currentReportText
  };
  // The whole visit's photos, one Variable Attachment each. Strip the
  // "data:image/webp;base64," prefix — EmailJS wants the raw base64 content.
  // A template with fewer slots than this ignores the extras rather than
  // failing, so adding slots is what turns each one on.
  // All at once rather than one after another — six photos converted in
  // sequence would keep the technician waiting for no reason.
  const photos = currentReportPhotos || [];
  const converted = await Promise.all(photos.map(p => webpToJpegDataUrl(p.source)));
  converted.forEach((jpeg, idx)=>{
    templateParams['photo_' + (idx + 1)] = String(jpeg).split(',')[1] || '';
    templateParams['photo_' + (idx + 1) + '_name'] = photos[idx].name;
  });
  templateParams.photo_count = String((currentReportPhotos || []).length);

  // The original single-attachment slot is deliberately NOT sent. Keeping it
  // alongside the numbered ones meant the first photo went twice — once as
  // "visit photo" from the old slot and once under its real name.


  try{
    emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
    await emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, templateParams);
    showToast('Report sent to ' + email);
    return true;
  }catch(err){
    showToast('Automatic send failed — falling back to manual review');
    return false;
  }
}

async function techVersion_sendViaEmailJS(customerId, type){
  const actions = document.getElementById('reportActions');
  const email = actions.dataset.email;
  const custName = actions.dataset.customerName;

  const templateParams = {
    to_email: email,
    subject: reportTypeLabel(type) + ' service report — ' + custName,
    message: currentReportHtml || currentReportText,
    message_text: currentReportText
  };
  // The whole visit's photos, one Variable Attachment each. Strip the
  // "data:image/webp;base64," prefix — EmailJS wants the raw base64 content.
  // A template with fewer slots than this ignores the extras rather than
  // failing, so adding slots is what turns each one on.
  // All at once rather than one after another — six photos converted in
  // sequence would keep the technician waiting for no reason.
  const photos = currentReportPhotos || [];
  const converted = await Promise.all(photos.map(p => webpToJpegDataUrl(p.source)));
  converted.forEach((jpeg, idx)=>{
    templateParams['photo_' + (idx + 1)] = String(jpeg).split(',')[1] || '';
    templateParams['photo_' + (idx + 1) + '_name'] = photos[idx].name;
  });
  templateParams.photo_count = String((currentReportPhotos || []).length);

  // The original single-attachment slot is deliberately NOT sent. Keeping it
  // alongside the numbered ones meant the first photo went twice — once as
  // "visit photo" from the old slot and once under its real name.


  try{
    emailjs.init({ publicKey: EMAILJS_PUBLIC_KEY });
    await emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, templateParams);
    showToast('Report sent to ' + email);
    return true;
  }catch(err){
    showToast('Automatic send failed — falling back to manual review');
    return false;
  }
}

// manual = true when the tech pressed Email report themselves. Only then may
// the share sheet or a mail draft open — an automatic send that fails should
// never hijack the screen.
function attemptAutoSend(...args){
  return isAdminUser() ? adminVersion_attemptAutoSend.apply(this, args) : techVersion_attemptAutoSend.apply(this, args);
}

async function adminVersion_attemptAutoSend(customerId, type, manual){
  const actions = document.getElementById('reportActions');
  const email = actions.dataset.email;
  const custName = actions.dataset.customerName;
  const photo = actions.dataset.photo;

  if(!email){
    showToast('Saved — no email on file, so review and send manually');
    return;
  }

  // The office sends it, so it goes whether or not this phone is around.
  // What happened is written down either way: a message on screen is gone in
  // two seconds, and "why did that go the old way" needs answering later.
  const fromOffice = await sendReportFromOffice(customerId, type);
  if(fromOffice.ok){
    showToast('Report sent to ' + email);
    setTimeout(fieldRenderSyncCard, 0);
    return;
  }
  if(fromOffice.reason === 'retry'){
    const second = await sendReportFromOffice(customerId, type);
    if(second.ok){ showToast('Report sent to ' + email); return; }
    if(second.reason === 'held'){ showToast('Saved \u2014 the email will go out when you have signal'); return; }
  }
  // Held for signal (Oct 3): it goes by itself
  if(fromOffice.reason === 'held'){
    showToast('Saved \u2014 the email will go out when you have signal');
    setTimeout(fieldRenderSyncCard, 0);
    return;
  }

  // The office could not send it — no signal, or it refused. The old way is
  // still here, so nothing is worse than it was before, but say what happened
  // rather than falling back without a word.
  const officeSaid = fromOffice.reason === 'offline' ? 'no connection'
    : fromOffice.reason === 'signed-out' ? 'this phone needs signing in again'
    : (fromOffice.message || fromOffice.reason || 'it was refused');
  if(type !== 'job' && emailjsIsConfigured()){
    const sent = await sendViaEmailJS(customerId, type);
    if(sent){
      showToast('Sent the old way \u2014 the office could not: ' + officeSaid);
      return;
    }
    // fall through to the manual fallbacks below if sending failed
  }

  // Not sent at all: on the office's Alerts → Emails (Oct 8)
  recordEmailFailure(customerId, custName, type === 'job' ? 'Job report' : 'Service report', email, officeSaid);

  // An automatic send that failed stops here. The report is saved; the tech can
  // resend deliberately rather than being dropped into a share sheet.
  if(!manual){
    showToast('Saved \u2014 the email didn\'t go out. Resend it from the Report tab.');
    return;
  }
  // Resend goes the normal way only (Tyrus, Oct 14): never a share sheet or an
  // email draft. It says why it didn't go, and it's on the office's Alerts.
  showToast('The report didn\u2019t go out \u2014 ' + officeSaid + '. Try Resend again in a moment.');
  return;

  // Prefer native share (can actually attach the photo as a real file)
  if(photo && navigator.share){
    try{
      const res = await fetch(photo);
      const blob = await res.blob();
      const file = new File([blob], 'visit-photo.jpg', {type: blob.type || 'image/jpeg'});
      const canShareFile = !navigator.canShare || navigator.canShare({files:[file]});
      if(canShareFile){
        const shareText = 'To: ' + email + '\n\n' + currentReportText;
        await navigator.share({
          title: 'Service report — ' + custName,
          text: shareText,
          files: [file]
        });
        showToast('Share sheet opened — pick an app and hit send');
        return;
      }
    }catch(err){
      if(err && err.name === 'AbortError'){
        showToast('Send canceled — report is ready below whenever you want it');
        return;
      }
      // fall through to mailto below on other errors
    }
  }

  // Fallback: open a pre-filled email draft (text only — mailto can't attach files)
  const subject = encodeURIComponent('Service report — ' + custName);
  let clipboardOk = false;
  try{
    await navigator.clipboard.writeText(currentReportText);
    clipboardOk = true;
  }catch(e){
    clipboardOk = false;
  }
  const encodedBody = encodeURIComponent(currentReportText);
  const MAX_BODY_LENGTH = 1500;
  let body;
  if(encodedBody.length > MAX_BODY_LENGTH){
    const shortNote = clipboardOk
      ? 'The full report is long, so it didn\'t fit in this draft. It has been copied to your clipboard — paste it here before sending.'
      : 'The full report is long, so it didn\'t fit in this draft. Copy it from the report screen, then paste it here before sending.';
    body = encodeURIComponent(shortNote);
  } else {
    body = encodedBody;
  }
  const link = document.createElement('a');
  link.href = `mailto:${email}?subject=${subject}&body=${body}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if(photo){
    showToast('Email opening — remember to attach the photo (open it to download)');
  } else if(encodedBody.length > MAX_BODY_LENGTH){
    showToast(clipboardOk ? 'Report copied — paste it into the email' : 'Copy the report, then paste it into the email');
  } else {
    showToast('Email app opening — review and hit send');
  }
}

async function techVersion_attemptAutoSend(customerId, type, manual){
  const actions = document.getElementById('reportActions');
  const email = actions.dataset.email;
  const custName = actions.dataset.customerName;
  const photo = actions.dataset.photo;

  if(!email){
    showToast('Saved — no email on file, so review and send manually');
    return;
  }

  // The office sends it, so it goes whether or not this phone is around.
  // What happened is written down either way: a message on screen is gone in
  // two seconds, and "why did that go the old way" needs answering later.
  const fromOffice = await sendReportFromOffice(customerId, type);
  if(fromOffice.ok){
    showToast('Report sent to ' + email);
    setTimeout(fieldRenderSyncCard, 0);
    return;
  }
  if(fromOffice.reason === 'retry'){
    const second = await sendReportFromOffice(customerId, type);
    if(second.ok){ showToast('Report sent to ' + email); return; }
    if(second.reason === 'held'){ showToast('Saved \u2014 the email will go out when you have signal'); return; }
  }
  // Held for signal (Oct 3): it goes by itself
  if(fromOffice.reason === 'held'){
    showToast('Saved \u2014 the email will go out when you have signal');
    setTimeout(fieldRenderSyncCard, 0);
    return;
  }

  // The office could not send it — no signal, or it refused. The old way is
  // still here, so nothing is worse than it was before, but say what happened
  // rather than falling back without a word.
  const officeSaid = fromOffice.reason === 'offline' ? 'no connection'
    : fromOffice.reason === 'signed-out' ? 'this phone needs signing in again'
    : (fromOffice.message || fromOffice.reason || 'it was refused');
  if(emailjsIsConfigured()){
    const sent = await sendViaEmailJS(customerId, type);
    if(sent){
      showToast('Sent the old way \u2014 the office could not: ' + officeSaid);
      return;
    }
    // fall through to the manual fallbacks below if sending failed
  }

  // Not sent at all: on the office's Alerts → Emails (Oct 8)
  recordEmailFailure(customerId, custName, 'Service report', email, officeSaid);

  // An automatic send that failed stops here. The report is saved; the tech can
  // resend deliberately rather than being dropped into a share sheet.
  if(!manual){
    showToast('Saved \u2014 the email didn\'t go out. Resend it from the Report tab.');
    return;
  }
  // Resend goes the normal way only (Tyrus, Oct 14): never a share sheet or an
  // email draft. It says why it didn't go, and it's on the office's Alerts.
  showToast('The report didn\u2019t go out \u2014 ' + officeSaid + '. Try Resend again in a moment.');
  return;

  // Prefer native share (can actually attach the photo as a real file)
  if(photo && navigator.share){
    try{
      const res = await fetch(photo);
      const blob = await res.blob();
      const file = new File([blob], 'visit-photo.jpg', {type: blob.type || 'image/jpeg'});
      const canShareFile = !navigator.canShare || navigator.canShare({files:[file]});
      if(canShareFile){
        const shareText = 'To: ' + email + '\n\n' + currentReportText;
        await navigator.share({
          title: reportTypeLabel(type) + ' service report — ' + custName,
          text: shareText,
          files: [file]
        });
        showToast('Share sheet opened — pick an app and hit send');
        return;
      }
    }catch(err){
      if(err && err.name === 'AbortError'){
        showToast('Send canceled — report is ready below whenever you want it');
        return;
      }
      // fall through to mailto below on other errors
    }
  }

  // Fallback: open a pre-filled email draft (text only — mailto can't attach files)
  const subject = encodeURIComponent(reportTypeLabel(type) + ' service report — ' + custName);
  let clipboardOk = false;
  try{
    await navigator.clipboard.writeText(currentReportText);
    clipboardOk = true;
  }catch(e){
    clipboardOk = false;
  }
  const encodedBody = encodeURIComponent(currentReportText);
  const MAX_BODY_LENGTH = 1500;
  let body;
  if(encodedBody.length > MAX_BODY_LENGTH){
    const shortNote = clipboardOk
      ? 'The full report is long, so it didn\'t fit in this draft. It has been copied to your clipboard — paste it here before sending.'
      : 'The full report is long, so it didn\'t fit in this draft. Copy it from the report screen, then paste it here before sending.';
    body = encodeURIComponent(shortNote);
  } else {
    body = encodedBody;
  }
  const link = document.createElement('a');
  link.href = `mailto:${email}?subject=${subject}&body=${body}`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);

  if(photo){
    showToast('Email opening — remember to attach the photo (open it to download)');
  } else if(encodedBody.length > MAX_BODY_LENGTH){
    showToast(clipboardOk ? 'Report copied — paste it into the email' : 'Copy the report, then paste it into the email');
  } else {
    showToast('Email app opening — review and hit send');
  }
}

function adminLogout(message){
  fieldSignOut();
  currentUser = null;
  document.getElementById('loginUsername').value = '';
  document.getElementById('loginPassword').value = '';
  fieldRenderLogin();
  fieldShowError(typeof message === 'string' ? message : '');
  applyRoleUI();
  showLogin();
}

function logout(message){
  return adminLogout(message);
}

// Switching company signs out whoever was in, back to the sign-in screen
function fieldOnSignedOut(){
  currentUser = null;
  document.getElementById('loginPassword').value = '';
  showLogin();
}

function watchAdminAccount(){
  // Anyone may use this app; losing admin access only takes the admin extras away
  fieldWatchAccount(false, reason => adminLogout(fieldGoneMessage(reason)));
}

function showLogin(){
  const el = document.getElementById('loginScreen');
  if(el) el.style.display = 'flex';
}

function hideLogin(){
  const el = document.getElementById('loginScreen');
  if(el) el.style.display = 'none';
}

function attachAdminLoginHandlers(){
  const btn = document.getElementById('btnLogin');
  const pass = document.getElementById('loginPassword');

  let busy = false;
  async function attempt(){
    if(busy) return;
    busy = true;
    if(btn) btn.disabled = true;
    const r = await fieldSignIn(document.getElementById('loginUsername').value, pass.value, false);
    busy = false;
    if(btn) btn.disabled = false;
    if(!r.ok){ fieldShowError(r.message); return; }
    fieldShowError('');
    fieldSaveLoginName(document.getElementById('loginUsername').value);
    pass.value = '';
    currentUser = fieldCurrentUser();
    const who = document.getElementById('signedInAs');
    if(who) who.textContent = currentUser ? currentUser.name : '';
    hideLogin();
    applyRoleUI();
    if(isAdminUser()) adminStartOnOwnRoute();
    // Whoever signs in lands on Today, on today's list
    try{ openOnToday(); }catch(e){}
    setTimeout(()=>{ try{ restoreKeptReport(); }catch(e){} }, 300);
    watchAdminAccount();
    startFieldSync();
  }

  // A real form: the Sign in button and Enter both submit it, and the phone's password
  // manager can offer to keep the password. Enter on the company code is its own step.
  const form = document.getElementById('loginForm');
  if(form) form.addEventListener('submit', (e)=>{
    e.preventDefault();
    const step = document.getElementById('loginCompanyStep');
    if(step && step.style.display !== 'none') return;
    attempt();
  });
}

function guardAdminSession(){
  attachAdminLoginHandlers();
  fieldRenderLogin();
  // A sign-in that could not be renewed last time: open on the sign-in screen
  // now, where signing in again renews it. The saved offline sign-in is kept,
  // so this works with no signal too, and a report kept on the phone comes
  // back once they are signed in.
  if(deviceGet('needsSignIn')){
    deviceSet('needsSignIn', null);
    deviceSet('session', null);
    deviceSet('membership', null);
  }
  const user = fieldCurrentUser();
  // Everyone signs in here; admin access adds the admin extras
  if(user){
    currentUser = user;
    hideLogin();
    applyRoleUI();
    if(isAdminUser()) adminStartOnOwnRoute();
    // Already signed in: the page it was on before the phone closed it (Oct 12)
    try{ openWhereLeft(); }catch(e){ try{ openOnToday(); }catch(e2){} }
    // A report the phone closed the app on, brought back (Oct 14)
    setTimeout(()=>{ try{ restoreKeptReport(); }catch(e){} }, 300);
    watchAdminAccount();
    startFieldSync();
  } else {
    applyRoleUI();
    showLogin();
  }
  fieldHandleSetupLink();
  return true;
}

async function init(){
  if(!guardAdminSession()) return;
  await loadCustomers();
  const who = document.getElementById('signedInAs');
  if(who) who.textContent = currentUser ? currentUser.name : 'Dev mode';
  document.getElementById('settingVoiceMode').checked = appSettings.voiceModeEnabled;
  document.getElementById('settingWaterBalance').checked = appSettings.showWaterBalance === true;
  document.getElementById('settingRecentReadings').checked = appSettings.showRecentReadings !== false;
  document.getElementById('settingRecentDosages').checked = appSettings.showRecentDosages !== false;
  document.getElementById('settingLeftHanded').checked = appSettings.leftHanded === true;
  document.getElementById('settingQuickButtonsHere').checked = appSettings.quickButtonsHere !== false;
  applyLeftHanded();
  updateVoiceModeIndicator();
  document.getElementById('settingTechniciansTab').checked = appSettings.showTechniciansTab !== false;
  document.getElementById('settingPushToTalk').checked = appSettings.pushToTalkEnabled !== false;
  renderMicSideButtons();
  applyRoleUI();
  chemConfig = loadChemConfig();
  renderAllConfigFields();
  refreshDynamicFieldLabels();
  renderHomeList();
}

// Where the header shows, sticky cards sit under it rather than behind it
function setStickyTop(){
  const h = document.querySelector('header');
  const px = (h && getComputedStyle(h).display !== 'none') ? h.offsetHeight : 0;
  document.documentElement.style.setProperty('--sticky-top', px + 'px');
}

// Today, on today's list: where the app opens after signing in, and every
// time it comes back to the front, unless something is being worked on
function openOnToday(){
  selectedHomeDay = DAYS_OF_WEEK[new Date().getDay()];
  weekOffset = 0;
  if(currentViewName !== 'home') switchView('home');
  else renderHomeList();
}

// Left alone: a report open, a customer or technician being edited, a window
// up, or nobody signed in. Taking a photo leaves the app for the camera, and
// coming back must not throw away what was being done.
function busyForOpenOnToday(){
  if(currentViewName === 'visit') return true;
  const shown = id => { const el = document.getElementById(id); return !!el && el.style.display !== 'none'; };
  if(shown('newCustomerCard') || shown('techFormCard')) return true;
  if(document.querySelector('.confirm-overlay')) return true;
  const login = document.getElementById('loginScreen');
  if(login && login.style.display !== 'none') return true;
  let who = null; try{ who = currentUser; }catch(e){}
  return !who;
}

// Oct 12: coming back to the app (from another app or the home screen) stays
// on the page it was on; it used to jump to Today. Where it was is also kept,
// so if the phone closed the app in the background it opens there again.
function rememberLastPage(){
  try{
    if(busyForOpenOnToday() && currentViewName !== 'visit') return;
    localStorage.setItem('weir:lastPage', JSON.stringify({view: currentViewName,
      day: selectedHomeDay, weekOffset: weekOffset, date: todayDateStr()}));
  }catch(e){ weirProblem('rememberLastPage', e); }
}

// On opening again the same day: the page it was on. A report in progress is
// brought back as well (restoreVisitInProgress, Oct 14).
function openWhereLeft(){
  // Oct 15: swiped away and opened again → Today, on today's list. Left
  // running in the background (another app, the home screen) → the page it
  // was on, as set on Oct 12. When the phone itself closes a background app to
  // free memory, the browser reports it (document.wasDiscarded), so that still
  // counts as left running and opens on the page it was on.
  let last = null;
  try{ last = JSON.parse(localStorage.getItem('weir:lastPage') || 'null'); }catch(e){ weirProblem('openWhereLeft', e); }
  const pages = ['home', 'serviced', 'technicians', 'customers', 'report', 'options'];
  const putAway = !!document.wasDiscarded;
  if(!putAway || !last || last.date !== todayDateStr() || pages.indexOf(last.view) === -1
     || last.view === 'home' || (last.view === 'technicians' && !isAdminUser())){ openOnToday(); return; }
  switchView(last.view);
}

// A report was open when another tab was pressed, and hasn't been finished,
// cancelled, or left for the route since
function reportLeftOpen(){
  return !!(visitLeftOpenFor && currentViewName !== 'visit'
    && customers.some(c => c && c.id === visitLeftOpenFor));
}

function reloadAppChemConfig(){ chemConfig = loadChemConfig(); }

function drawServiceTasks(){
  let box = document.getElementById('poolServiceTasks');
  if(!box){
    box = document.createElement('div');
    box.id = 'poolServiceTasks';
    box.className = 'svc-tasks';
  }
  const photoCard = document.getElementById('visitPoolPhotoSection');
  const saveCard = document.getElementById('visitPoolSaveSection');
  // By what's on screen: the after-photos page showing (with its photos on)
  // takes them under its heading; otherwise the pool's last page has them
  const photoShowing = !!(photoCard && photoCard.style.display !== 'none' && photoCard.offsetParent !== null
    && photoCard.querySelector('h2') && !photoCard.querySelector('h2').classList.contains('photo-part-off'));
  const saveShowing = !!(saveCard && saveCard.style.display !== 'none' && saveCard.offsetParent !== null);
  // Just under a page's heading row: the row holding its heading and Back
  // button when there is one, so they never end up in between them
  const headRow = card=>{
    const kids = Array.from(card.children).filter(el => el !== box && el.offsetParent !== null);
    const withBack = kids.find(el => Array.from(el.querySelectorAll('button')).some(b => /Back/.test(b.textContent))
      || (el.tagName === 'BUTTON' && /Back/.test(el.textContent)));
    if(withBack) return withBack;
    const h2 = card.querySelector('h2');
    if(h2){ let n = h2; while(n.parentElement && n.parentElement !== card) n = n.parentElement; return n; }
    return null;
  };
  const putUnder = card=>{
    const row = headRow(card);
    if(row){ if(row.nextSibling !== box) row.after(box); }
    else if(card.firstChild !== box) card.insertBefore(box, card.firstChild);
  };
  if(!photoShowing && !saveShowing && box.parentNode){ /* neither page is up: leave it where it is */ }
  else if(photoShowing){
    putUnder(photoCard);
    box.style.margin = '10px 0 16px';
  } else {
    putUnder(saveCard);
    box.style.margin = '8px 0 18px';
  }
  box.classList.remove('photo-part-off');
  box.innerHTML = '';
  SERVICE_TASKS.forEach(task=>{
    const on = visitTasksDone.indexOf(task) !== -1;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'svc-task' + (on ? ' on' : '');
    b.textContent = task;
    b.addEventListener('click', ()=>{
      const at = visitTasksDone.indexOf(task);
      if(at === -1) visitTasksDone.push(task); else visitTasksDone.splice(at, 1);
      drawServiceTasks();
    });
    box.appendChild(b);
  });
  if(poolSaltCellEl) box.appendChild(poolSaltCellEl);
}

function placeVisitNotes(){
  NOTES_PLACES.forEach(([type, notesId, photoId, saveId])=>{
    const notes = document.getElementById(notesId);
    const field = notes && notes.closest('.field');
    const photoCard = document.getElementById(photoId);
    const saveCard = document.getElementById(saveId);
    if(!field || !photoCard || !saveCard) return;
    const h2 = photoCard.querySelector('h2');
    const photoShowing = photoCard.style.display !== 'none' && photoCard.offsetParent !== null
      && !!h2 && !h2.classList.contains('photo-part-off');
    if(photoShowing){
      // Under the service buttons (pool), or else under the heading row
      const tasks = type === 'pool' ? document.getElementById('poolServiceTasks') : null;
      let anchor = tasks && tasks.parentElement === photoCard ? tasks : null;
      if(!anchor){
        const kids = Array.from(photoCard.children);
        anchor = kids.find(el => Array.from(el.querySelectorAll ? el.querySelectorAll('button') : []).some(b => /Back/.test(b.textContent)))
          || (()=>{ let n = h2; while(n.parentElement && n.parentElement !== photoCard) n = n.parentElement; return n; })();
      }
      if(anchor && anchor.nextSibling !== field) anchor.after(field);
      field.classList.remove('photo-part-off');
      field.style.margin = '0 0 18px';
    } else if(field.parentElement !== saveCard){
      // Back on its own page, under the pool's buttons if they're there
      const tasks = type === 'pool' ? document.getElementById('poolServiceTasks') : null;
      if(tasks && tasks.parentElement === saveCard) tasks.after(field);
      else {
        const submit = saveCard.querySelector('button.btn-primary');
        if(submit) saveCard.insertBefore(field, submit); else saveCard.appendChild(field);
      }
      field.style.margin = '';
    }
  });
}

// ---- Cut-off text scrolls (Oct 3) ----
// Give it an element whose text may be cut off (overflow hidden, one line):
// if it is, the text slides left to show the rest, pauses, and starts over.
// Text that fits stays still.
// A customer's name line on Today (Oct 15): the name takes all the room it can,
// and slides to show the rest when it's too long; JUST TODAY sits at the far
// right of the line, beside On my way, so the name never shifts and the tag is
// never cut off. (The old FILTER CLEAN tag is gone: a filter clean is its own row.)
function custNameLineHtml(c, justToday, reservice){
  const name = String(c.name || '').replace(/[&<>"]/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[ch]));
  // Started once the row is on screen, so the name can be measured
  setTimeout(()=>{ document.querySelectorAll('.cust-name-text:not([data-mq])').forEach(el=>{ el.dataset.mq = '1'; try{ marqueeIfCut(el); }catch(e){} }); }, 0);
  return '<div class="cust-name" style="display:flex;align-items:center;gap:8px;min-width:0;">'
    + '<span class="cust-name-text" style="flex:1 1 auto;min-width:0;overflow:hidden;white-space:nowrap;">' + name + '</span>'
    + (justToday ? '<span style="flex:0 0 auto;background:' + (reservice ? '#B8492E' : 'var(--gold)') + ';color:#fff;font-size:10px;font-weight:700;padding:2px 7px;border-radius:6px;white-space:nowrap;">' + (reservice ? 'RESERVICE' : 'JUST TODAY') + '</span>' : '')
    + '</div>';
}

function marqueeIfCut(el){
  if(!el) return;
  let inner = el.querySelector(':scope > .marquee-inner');
  if(!inner){
    inner = document.createElement('span');
    inner.className = 'marquee-inner';
    while(el.firstChild) inner.appendChild(el.firstChild);
    el.appendChild(inner);
  }
  requestAnimationFrame(()=>{
    const over = inner.scrollWidth - el.clientWidth + 30;      // past the fade at the edge
    if(inner.scrollWidth > el.clientWidth + 1 && over > 0){
      el.style.setProperty('--marquee-shift', (-over) + 'px');
      // About 40 pixels a second, plus the pauses at each end
      el.style.setProperty('--marquee-time', Math.max(4, over / 40 / 0.64).toFixed(1) + 's');
      el.classList.add('marquee-on');
    } else {
      el.classList.remove('marquee-on');
    }
  });
}
