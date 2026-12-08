#!/usr/bin/env python3
"""
Weir regression tests.

Runs the phone app (app.html) and the website (customer-intake.html) in a headless
browser with made-up data and checks the things that have broken before.

    pip install playwright && playwright install chromium
    python3 tests/run_tests.py                 # files in the folder above tests/
    python3 tests/run_tests.py --dir /path     # files somewhere else
    python3 tests/run_tests.py -k refill       # only tests whose name has "refill"
    python3 tests/run_tests.py --jobs 1        # one at a time, the old way, if a result looks odd

Several tests run at once by default (--jobs, 4 of them). Each one is its own
process with its own copy of the files and its own browser, so they cannot tread on
each other; --jobs 1 runs them one at a time through exactly the same code as before.
WEIR_SLOW_START=1 goes back to giving every page a flat wait for start-up.

Exit code 0 = everything passed, 1 = something failed.

Nothing here talks to the real server, the real email service or real customers:
every outside request is blocked or answered by a stand-in.
"""
import argparse, functools, http.server, json, os, shutil, socketserver, subprocess, sys, tempfile, threading, time, traceback

from playwright.sync_api import sync_playwright

PHONE = dict(viewport={'width': 430, 'height': 932}, has_touch=True, is_mobile=True,
             user_agent='Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Mobile Safari/537.36')
DESKTOP = dict(viewport={'width': 1300, 'height': 900})
SEED = """
localStorage.setItem('weirdevice:beta-session', JSON.stringify({offline:true, access_token:'x', user:{id:'u1'}}));
localStorage.setItem('weirdevice:beta-membership', JSON.stringify({full_access:true, role:'owner', company_id:'c1', user_id:'u1', name:'Me'}));
localStorage.setItem('weirdevice:beta-company', JSON.stringify({id:'c1', name:'Test Pools'}));
"""
PNG_JPEG = '/tmp/weir_test_shot.jpg'

RESULTS = []          # (test, check, ok, detail)
CURRENT = ['']


def check(name, cond, detail=''):
    RESULTS.append((CURRENT[0], name, bool(cond), str(detail)[:300]))
    print(('  PASS  ' if cond else '  FAIL  ') + name + ('' if cond else '   <- ' + str(detail)[:300]), flush=True)


# Start-up used to be given a flat 2.3 or 2.5 seconds whether it needed it or not, and
# with over a hundred pages in the suite that was most of the running time. Now a page
# says when it is ready and the wait stops there, after a moment to settle. If it never
# says so, it has still waited the old amount before carrying on, so no test can start
# earlier than it used to. WEIR_SLOW_START=1 goes back to the flat wait.
READY = {
    'app': ("document.readyState === 'complete' && typeof lsGet === 'function'"
            " && typeof currentEquipmentItems !== 'undefined' && !!document.querySelector('.tab')"),
    'web': ("document.readyState === 'complete' && typeof lsGet === 'function'"
            " && typeof filterGroups !== 'undefined' && !!document.getElementById('filterGroupList')"),
}
READY_FLOOR_MS = 600      # never less than this, however quickly the page says it is ready
READY_SETTLE_MS = 150     # and always a breath after it does


def wait_until_ready(pg, kind):
    full = 2300 if kind == 'app' else 2500
    if os.environ.get('WEIR_SLOW_START'):
        pg.wait_for_timeout(full)
        return
    started = time.monotonic()
    try:
        pg.wait_for_function('() => ' + READY[kind], timeout=full)
    except Exception:
        pass        # never said so: the full old wait has gone by already
    waited = int((time.monotonic() - started) * 1000)
    pg.wait_for_timeout(max(0, READY_FLOOR_MS - waited) + READY_SETTLE_MS)


class Site:
    """Serves the two files the way GitHub Pages does (the app under /Weir-Beta/ so it uses the beta sign-in keys)."""
    def __init__(self, src):
        self.tmp = tempfile.mkdtemp(prefix='weirtest_')
        os.makedirs(self.tmp + '/Weir-Beta'); os.makedirs(self.tmp + '/web')
        shutil.copy(os.path.join(src, 'app.html'), self.tmp + '/Weir-Beta/app.html')
        shutil.copy(os.path.join(src, 'customer-intake.html'), self.tmp + '/web/index.html')
        # every script file the pages load (the shared rules and the split-out parts)
        for f in os.listdir(src):
            if f.endswith('.js') and (f == 'weir-shared.js' or f.startswith('app-') or f.startswith('web-')):
                shutil.copy(os.path.join(src, f), self.tmp + '/Weir-Beta/' + f)
                shutil.copy(os.path.join(src, f), self.tmp + '/web/' + f)
        handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=self.tmp)
        handler.log_message = lambda *a, **k: None
        class Quiet(http.server.SimpleHTTPRequestHandler):
            def log_message(self, *a, **k): pass
        self.srv = socketserver.TCPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=self.tmp))
        self.port = self.srv.server_address[1]
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()
        self.base = 'http://127.0.0.1:%d' % self.port

    def close(self):
        self.srv.shutdown(); shutil.rmtree(self.tmp, ignore_errors=True)


# One browser per process, started the first time it is wanted and left running until the
# process ends. Every page still gets a context of its own, which is what keeps one test's
# storage, cookies and stand-in answers away from another's; starting a whole browser for
# each of the hundred-odd pages was only costing time.
BROWSER = [None]


def browser_for(pw):
    if BROWSER[0] is None:
        BROWSER[0] = pw.chromium.launch()
    return BROWSER[0]


def close_browser():
    if BROWSER[0] is not None:
        try:
            BROWSER[0].close()
        except Exception:
            pass
        BROWSER[0] = None


class Page:
    def __init__(self, pw, site, kind, send_log=None, send_status=None):
        self.kind = kind
        self.browser = browser_for(pw)
        self.ctx = self.browser.new_context(**(PHONE if kind == 'app' else DESKTOP))
        self.errors = []
        self.sent = send_log if send_log is not None else []

        def route(r):
            u = r.request.url
            if u.startswith(site.base):
                return r.continue_()
            if '/functions/v1/send-report' in u:           # a stand-in for the email service
                try: body = json.loads(r.request.post_data or '{}')
                except Exception: body = {}
                self.sent.append(body)
                code = (send_status(body) if send_status else 200)
                return r.fulfill(status=code, content_type='application/json', headers={'access-control-allow-origin': '*'},
                                 body='{"ok":true}' if code == 200 else '{"error":"Invalid to field"}')
            return r.abort()
        self.ctx.route('**/*', route)
        if kind == 'app':
            self.ctx.add_init_script(SEED)
        self.pg = self.ctx.new_page()
        # The estimate preview is a sandboxed frame that reads localStorage; the browser objects but nothing
        # is wrong (it did this before any of these tests existed), so it is not counted.
        self.pg.on('pageerror', lambda e: None if 'allow-same-origin' in str(e) else self.errors.append(str(e)[:200]))
        url = site.base + ('/Weir-Beta/app.html' if kind == 'app' else '/web/index.html')
        self.pg.goto(url, wait_until='domcontentloaded')
        wait_until_ready(self.pg, kind)
        if kind == 'app':
            self.pg.add_style_tag(content='#loginScreen{display:none !important}')

    def ev(self, js, arg=None):
        return self.pg.evaluate(js, arg) if arg is not None else self.pg.evaluate(js)

    def wait(self, ms=400):
        self.pg.wait_for_timeout(ms)

    def close(self):
        try:
            if os.environ.get('WEIR_LOG_PROBLEMS'):
                # let the 1.5 s write-out happen, then report what the page logged
                self.pg.wait_for_timeout(1800)
                for r in (self.pg.evaluate("(typeof weirProblemsLoad==='function')?weirProblemsLoad():[]") or []):
                    print('   [logged %s] %s x%d: %s' % (self.kind, r['area'], r['count'], r['msg']))
        except Exception:
            pass
        try:
            self.ctx.close()      # the browser stays up for the next test in this process
        except Exception:
            pass


def app_admin(pw, site, **kw):
    p = Page(pw, site, 'app', **kw)
    p.ev("currentUser={id:'u1',name:'Me',isAdmin:true}")
    return p


def click_button(p, name):
    p.pg.get_by_role('button', name=name, exact=True).first.click(timeout=3000)
    p.wait(350)


def open_workcenter(p, tab):
    p.ev("switchView('customers')"); p.wait(400)
    click_button(p, 'WorkCenter'); click_button(p, tab)


# ---------------------------------------------------------------- APP: forms

def t_app_date_box(pw, site):
    """The date box on Work Order and Task shows mm/dd/yyyy when empty and is a normal height (it once collapsed)."""
    p = app_admin(pw, site)
    for tab, box in [('Work Order', 'awcWoDate'), ('Task', 'awcTaskDate')]:
        open_workcenter(p, tab) if tab == 'Work Order' else click_button(p, tab)
        info = p.ev("""(id)=>{const e=document.getElementById(id); if(!e) return null; const ph=e.parentElement.querySelector('.date-ph');
          const r=e.getBoundingClientRect(); return {w:Math.round(r.width),h:Math.round(r.height),ph:ph?ph.innerText:null,phShown:ph?getComputedStyle(ph).display:null}}""", box)
        check(tab + ': date box exists', info is not None, info)
        if info:
            check(tab + ': empty date says mm/dd/yyyy', info['ph'] == 'mm/dd/yyyy' and info['phShown'] != 'none', info)
            check(tab + ': date box is not collapsed (height >= 40, width >= 120)', info['h'] >= 40 and info['w'] >= 120, info)
    check('app: no script errors', not p.errors, p.errors); p.close()


def t_app_suggestions_open_above(pw, site):
    """Line-item suggestions on Work Order and Estimate open above the line being typed in."""
    p = app_admin(pw, site)
    p.ev("lsSet('productsServices',[{name:'Clean and refill',price:150},{name:'Clean filter cartridge',price:40},{name:'Clean pool',price:90}])")
    p.ev("switchView('customers')"); p.wait(400); click_button(p, 'WorkCenter')
    for tab in ['Work Order', 'Estimate']:
        click_button(p, tab)
        inp = p.pg.locator('#awc input[placeholder="Description"]:visible').first
        inp.scroll_into_view_if_needed(); inp.click(); inp.type('clea', delay=40); p.wait(400)
        r = p.ev("""()=>{const i=[...document.querySelectorAll('#awc input[placeholder=Description]')].find(e=>e.offsetParent);
          const s=i.closest('.awc-line').querySelector('.awc-suggest'); const a=i.getBoundingClientRect(), b=s.getBoundingClientRect();
          return {shown:getComputedStyle(s).display, n:s.children.length, sugBottom:b.bottom, inputTop:a.top}}""")
        check(tab + ': suggestions appear', r['shown'] != 'none' and r['n'] > 0, r)
        check(tab + ': suggestions are above the line, not below', r['sugBottom'] <= r['inputTop'] + 1, r)
    check('app: no script errors', not p.errors, p.errors); p.close()


def t_app_task_buttons_and_lefthanded(pw, site):
    """Task tab: Clear on the left and Save for reuse on the right; left-handed mode puts them the other way."""
    p = app_admin(pw, site)
    open_workcenter(p, 'Task')
    pos = lambda: p.ev("(()=>{const a=document.getElementById('awcTaskClear').getBoundingClientRect(),b=document.getElementById('awcSaveTemplate').getBoundingClientRect();return a.left<b.left?'clear-left':'save-left'})()")
    check('right-handed: Clear is left of Save for reuse', pos() == 'clear-left', pos())
    p.ev("document.body.classList.add('left-handed')"); p.wait(200)
    check('left-handed: Save for reuse is left of Clear', pos() == 'save-left', pos())
    p.close()


def t_app_work_order_form(pw, site):
    """The work order form has no "+ New product or service" button (one pops up while typing); the task form has the Email customer tick."""
    p = app_admin(pw, site)
    open_workcenter(p, 'Work Order')
    check('work order form: no New product button', p.ev("document.querySelectorAll('#awcWoForm [data-new-ps]').length") == 0)
    click_button(p, 'Task')
    check('task form: has Photo, Video and Email customer ticks',
          p.ev("['awcTaskPhoto','awcTaskVideo','awcTaskEmail'].every(i=>!!document.getElementById(i))"))
    check('app: no script errors', not p.errors, p.errors); p.close()


def t_app_estimate_email_buttons(pw, site):
    """The estimate email preview shows Approve / Decline / Download / Send a message, and the app never sends an estimate that lacks them."""
    sent = []
    p = app_admin(pw, site, send_log=sent)
    p.ev("switchView('customers')"); p.wait(400)
    p.ev("setTimeout(()=>awcCustomizeQuoteEmail(),0)"); p.wait(500)
    p.pg.locator('[data-preview]').click(); p.wait(600)
    fr = [f for f in p.pg.frames if f != p.pg.main_frame][-1]
    txt = fr.evaluate("document.body.innerText")
    for w in ['Approve', 'Decline', 'Download', 'Send a message']:
        check('app estimate preview shows ' + w, w in txt)
    p.ev("document.querySelectorAll('.confirm-overlay').forEach(e=>e.remove())")
    click_button(p, 'WorkCenter'); click_button(p, 'Estimate')
    # registering the estimate with the website fails -> the buttons are impossible -> nothing may be sent
    p.ev("""window.__sent=0; awcRegisterQuote=async()=>null; fieldAuthed=async(u,o)=>{ if(String(u).includes('send-report')) window.__sent++; return {ok:true}; };
      customers=[{id:'cu1',name:'Pat Lee',email:'pat@x.com'}]; awcQuoteCustomers=['cu1']; awcQuoteLines=[{description:'Pump',qty:1,price:100}]; lsSet('quoteCounter',5);""")
    p.ev("setTimeout(()=>awcSendQuote(),0)"); p.wait(1500)
    check('estimate is NOT sent when its buttons cannot be made', p.ev("window.__sent") == 0, p.ev("window.__sent"))
    check('estimate number is not used up by the failed send', p.ev("lsGet('quoteCounter')") == 5, p.ev("lsGet('quoteCounter')"))
    p.ev("""awcRegisterQuote=async()=>'https://x.test/quote-response.html?s=a&t=abc123'; window.__sent=0; window.__html='';
      fieldAuthed=async(u,o)=>{ if(String(u).includes('send-report')){window.__sent++; window.__html=JSON.parse(o.body).html;} return {ok:true}; };
      awcQuoteCustomers=['cu1']; awcQuoteLines=[{description:'Pump',qty:1,price:100}];""")
    p.ev("setTimeout(()=>awcSendQuote(),0)"); p.wait(1500)
    h = p.ev("window.__html")
    check('estimate is sent once its buttons exist', p.ev("window.__sent") == 1, p.ev("window.__sent"))
    check('sent estimate has Approve and Decline links', 'a=approve' in h and 'a=deny' in h)
    check('app: no script errors', not p.errors, p.errors); p.close()


def t_app_repairs_delete_confirm(pw, site):
    """Pressing the bin on a Repairs/Replacements row asks first; Cancel keeps it, Delete removes only that row."""
    p = Page(pw, site, 'app'); p.ev("currentUser={id:'u1',name:'Me',isAdmin:true}")
    p.ev("repairsTakenFor=()=>[{name:'Pool pump & motor',photo:null,share:false},{name:'Cartridge filter',photo:null,share:true}]; setTimeout(()=>openRepairsWindow('pool',()=>{}),0)"); p.wait(500)
    rows = lambda: p.ev("document.querySelectorAll('.confirm-overlay [data-list] button[aria-label^=Delete]').length")
    check('repairs window has 2 rows', rows() == 2, rows())
    p.pg.locator('.confirm-overlay [data-list] button[aria-label^=Delete]').first.click(); p.wait(300)
    check('a confirmation appears', p.ev("[...document.querySelectorAll('.confirm-box p')].some(x=>/Delete/.test(x.innerText))"))
    p.pg.locator('#confirmCancel').click(); p.wait(300)
    check('Cancel keeps the row', rows() == 2, rows())
    p.pg.locator('.confirm-overlay [data-list] button[aria-label^=Delete]').first.click(); p.wait(300)
    p.pg.locator('#confirmOk').click(); p.wait(300)
    check('Delete removes exactly one row', rows() == 1, rows())
    check('repairs window stays open after deleting', p.ev("!!document.querySelector('.confirm-overlay [data-list]')"))
    p.close()


# ---------------------------------------------------------------- APP: jobs

def t_app_multi_customer_task_rows(pw, site):
    """A task given to several customers shows one row per customer in the day window; the bin removes only that customer."""
    p = app_admin(pw, site)
    p.ev("""customers=[{id:'c1',name:'Lee, Pat',active:true},{id:'c2',name:'Roe, Sam',active:true},{id:'c3',name:'Kim, Ann',active:true}]; lsSet('customers',customers);
      const t=[{id:'tk1',title:'Check pump',date:'2026-12-03',technicianId:'',customerIds:['c1','c2','c3'],done:false},{id:'tk2',title:'Solo',date:'2026-12-03',technicianId:'',customerIds:['c1'],done:false}];
      lsSet('tasks',t); tasks=t; acalMode='calendar'; acalSel='2026-12-03'; acalTech='';""")
    rows = p.ev("acalOnDays()['2026-12-03'].tk.map(x=>x.cid)")
    check('4 rows for the day (3 customers + the solo task)', len(rows) == 4, rows)
    p.ev("setTimeout(()=>{const d=acalOnDays(); document.body.appendChild(acalDayWindow(d['2026-12-03']));},0)"); p.wait(500)
    names = p.ev("[...document.querySelectorAll('#acalDay')].pop().innerText")
    check('all three customers are listed in the day window', all(n in names for n in ['Lee', 'Roe', 'Kim']), names[:200])
    p.ev("[...document.querySelectorAll('#acalDay')].pop().querySelectorAll('button[title^=\"Take this\"]')[0].click()"); p.wait(300)
    p.pg.locator('#confirmOk').click(); p.wait(500)
    left = p.ev("lsGet('tasks').filter(t=>t.id==='tk1').map(t=>(t.customerIds||[]).length)")
    check('the bin removed ONE customer from the task, not the whole task', left == [2], left)
    check('app: no script errors', not p.errors, p.errors); p.close()


def _fill_job_world(p):
    p.ev("""customers=[{id:'c1',name:'Lee, Pat',email:'pat@x.com',active:true},{id:'c2',name:'Roe, Sam',email:'sam@x.com',active:true,drainEmailCustomer:false}];
      lsSet('customers',customers); lsSet('jobSubmissions',[]); lsSet('jobEmailsToSend',[]); const d=todayDateStr();
      lsSet('tasks',[{id:'tk1',title:'Check pump',date:d,customerIds:['c1'],technicianId:'u1',emailCustomer:false},
                     {id:'tk2',title:'Clean & refill',date:d,customerIds:['c1'],technicianId:'u1',refillOf:'e9'},
                     {id:'tk3',title:'Clean & refill',date:d,customerIds:['c2'],technicianId:'u1',refillOf:'e8'}]);
      lsSet('scheduledWorkOrders',[{id:'w1',status:'scheduled',date:d,customerId:'c1',technicianId:'u1',title:'Pump',lineItems:[{description:'Pump',qty:1,price:10}],emailCustomer:true}]);
      lsSet('scheduledFilterCleans',[{id:'f1',status:'scheduled',date:d,customerId:'c1',technicianId:'u1',emailCustomer:true}]);
      lsSet('scheduledPoolDrains',[{id:'p1',status:'scheduled',date:d,customerId:'c2',technicianId:'u1',bodyKey:'pool'}]);
      tasks=lsGet('tasks');""")


def _submit_job(p, cid, key, tick_send=None, photo=None):
    p.ev("""([cid,key])=>{const c=customers.find(x=>x.id===cid); const j=routeJobsFor(cid,todayDateStr(),'u1').find(x=>x.key===key); j.dayISO=todayDateStr(); setTimeout(()=>openJobPage(c,j),0);}""", [cid, key]); p.wait(500)
    box = p.ev("""()=>{const l=[...document.querySelectorAll('label')].filter(x=>x.innerText.trim()==='Send report to customer' && x.offsetParent); return l.length ? l[l.length-1].querySelector('input').checked : null}""")
    if photo:
        p.pg.locator('input[type=file]').last.set_input_files(photo); p.wait(1200)
    if tick_send:
        p.ev("""()=>{const l=[...document.querySelectorAll('label')].filter(x=>x.innerText.trim()==='Send report to customer' && x.offsetParent); l[l.length-1].querySelector('input').click()}""")
    p.ev("()=>{[...document.querySelectorAll('input[type=checkbox]')].filter(x=>x.offsetParent && !x.checked && !/Send report/.test((x.closest('label')||{innerText:''}).innerText)).forEach(x=>x.click())}"); p.wait(200)
    p.ev("()=>{const b=[...document.querySelectorAll('button')].filter(x=>/^Submit/.test(x.innerText.trim()) && x.offsetParent); b[b.length-1].click()}"); p.wait(1500)
    return box


JOBS = [('c1', 'work order:w1'), ('c1', 'filter clean:f1'), ('c2', 'pool drain:p1'), ('c1', 'task:tk1:c1'), ('c1', 'task:tk2:c1'), ('c2', 'task:tk3:c2')]


def _emails(p, sent):
    """Subjects of the customer emails a job produced: already handed to the (stand-in) email service, or still waiting."""
    waiting = p.ev("(lsGet('jobEmailsToSend')||[]).map(x=>x.subject)")
    return [b.get('subject', '') for b in sent] + waiting


def t_app_send_report_checkbox_admin(pw, site):
    """Admin app: every job's report has "Send report to customer", starting from the setting made with the job; ticking it overrides."""
    sent = []
    p = app_admin(pw, site, send_log=sent); _fill_job_world(p)
    start = {}
    for cid, key in JOBS:
        start[key] = _submit_job(p, cid, key, tick_send=(key == 'task:tk1:c1'))
    check('work order box starts ticked (job said email)', start['work order:w1'] is True, start)
    check('filter clean box starts ticked', start['filter clean:f1'] is True, start)
    check('pool drain box starts unticked (customer has drain emails off)', start['pool drain:p1'] is False, start)
    check('plain task box starts unticked', start['task:tk1:c1'] is False, start)
    check('clean & refill box starts ticked (customer allows)', start['task:tk2:c1'] is True, start)
    check('clean & refill box starts unticked when customer turned drain emails off', start['task:tk3:c2'] is False, start)
    p.wait(1500); q = _emails(p, sent)
    check('ticking the box on report sends a task email even though the task started unticked', any(s.startswith('Check pump') for s in q), q)
    check('work order, filter clean and clean & refill each emailed once', sum(1 for s in q if s.startswith(('Work order', 'Filter clean', 'Clean & refill'))) == 3, q)
    check('pool drain with box unticked sends nothing', not any('rain' in s for s in q), q)
    check('app: no script errors', not p.errors, p.errors); p.close()


def t_app_send_report_checkbox_technician(pw, site):
    """A technician login does NOT see the "Send report to customer" box; the creation-time setting still decides."""
    sent = []
    p = Page(pw, site, 'app', send_log=sent); p.ev("currentUser={id:'u1',name:'Me',isAdmin:false}"); _fill_job_world(p)
    seen = [_submit_job(p, cid, key) for cid, key in JOBS]
    check('technician sees no Send report box on any job', all(s is None for s in seen), seen)
    p.wait(1500); q = _emails(p, sent)
    check('technician: creation-time settings still decide (work order, filter clean, refill sent; plain task not)',
          sorted(s.split(' completed')[0] for s in q) == ['Clean & refill', 'Filter clean', 'Work order'], q)
    p.close()


def t_app_task_and_refill_photos(pw, site):
    """Photos taken on a task or Clean & refill are saved on the finished job (so they sync), and an already-submitted job gets them back."""
    try:
        from PIL import Image
        Image.new('RGB', (60, 40), (30, 120, 200)).save(PNG_JPEG)
    except Exception as e:
        check('PIL available to make a test photo', False, e); return
    p = app_admin(pw, site); _fill_job_world(p)
    for key in ['task:tk1:c1', 'task:tk2:c1']:
        _submit_job(p, 'c1', key, photo=PNG_JPEG)
    done = p.ev("lsGet('tasks').filter(t=>t.id==='tk1'||t.id==='tk2').map(t=>t.id+':'+(t.done?'done':'open')+':'+(t.donePhoto?'photo':'nophoto'))")
    check('task and clean & refill are done and carry their photo', sorted(done) == ['tk1:done:photo', 'tk2:done:photo'], done)
    check('photo fields are in the task sync list', p.ev("SYNC_TASK_FIELDS.includes('donePhoto') && SYNC_TASK_FIELDS.includes('donePhotoMore')"))
    p.ev("""()=>{const ts=lsGet('tasks'); ts.forEach(t=>{delete t.donePhoto; delete t.donePhotoMore}); lsSet('tasks',ts); taskMediaFromSubmissions();}""")
    back = p.ev("lsGet('tasks').filter(t=>t.id==='tk1'||t.id==='tk2').map(t=>!!t.donePhoto)")
    check('a job submitted before the fix gets its photo back from the phone submissions', back == [True, True], back)
    check('app: no script errors', not p.errors, p.errors); p.close()


def t_app_job_other_photos_saved(pw, site):
    """Work order, filter clean and pool drain also keep their photo on the job and sync it."""
    try:
        from PIL import Image
        Image.new('RGB', (60, 40), (30, 120, 200)).save(PNG_JPEG)
    except Exception as e:
        check('PIL available to make a test photo', False, e); return
    p = app_admin(pw, site); _fill_job_world(p)
    for cid, key in [('c1', 'work order:w1'), ('c1', 'filter clean:f1'), ('c2', 'pool drain:p1')]:
        _submit_job(p, cid, key, photo=PNG_JPEG)
    got = p.ev("""[(lsGet('scheduledWorkOrders')||[])[0], (lsGet('scheduledFilterCleans')||[])[0], (lsGet('scheduledPoolDrains')||[])[0]].map(j=>!!(j&&j.donePhoto))""")
    check('work order, filter clean and pool drain each keep their photo', got == [True, True, True], got)
    p.close()


def t_app_refill_labels(pw, site):
    """Every spelling of Clean & refill is recognized as a refill in the app."""
    p = Page(pw, site, 'app')
    r = p.ev("""['Clean & refill','Clean and refill','Clean &amp; refill','clean & Refill ','Clean & refill - Smith','Check pump','Cleaning'].map(t=>isRefillJob({title:t}))""")
    check('refill spellings are refills, ordinary tasks are not', r == [True, True, True, True, True, False, False], r)
    check('a task with refillOf is a refill whatever its title', p.ev("isRefillJob({title:'Whatever',refillOf:'e1'})") is True)
    p.close()


# ---------------------------------------------------------------- EMAIL (app + website)

EMAIL_CASES = [
    ({'email': 'maribelkeech1@gmail.com', 'extraEmails': ['edwardkeech@gmail.com']}, ['maribelkeech1@gmail.com', 'edwardkeech@gmail.com']),
    ({'email': 'a@x.com, b@y.com'}, ['a@x.com', 'b@y.com']),
    ({'email': 'Bill Smith <bill@x.com>', 'extraEmails': ['bill@x']}, ['bill@x.com']),
    ({'email': 'a@x.com;b@x.com b@x.com'}, ['a@x.com', 'b@x.com']),
    ({'email': 'a@x.com', 'extraEmails': ['n/a', '@', 'b@@y.com', 'c@y.co.uk.']}, ['a@x.com', 'c@y.co.uk']),
    ({'email': ' '}, []),
]


def _email_checks(kind, pw, site):
    sent = []
    p = Page(pw, site, kind, send_log=sent, send_status=lambda b: 400 if str(b.get('to', '')).startswith('bad') else 200)
    for c, want in EMAIL_CASES:
        got = p.ev("(c)=>customerEmailList(c)", c)
        check('%s: customerEmailList(%s) -> %s' % (kind, json.dumps(c)[:70], want), got == want, got)
    # several addresses are sent one email each
    def go(to):
        sent.clear()
        st = p.ev("""async (to)=>{ const r=await fetch('https://abc.supabase.co/functions/v1/send-report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({to:to,subject:'s',html:'h'})}); return r.status}""", to)
        return st, [b['to'] for b in sent]
    st, tos = go('maribelkeech1@gmail.com, edwardkeech@gmail.com')
    check(kind + ': two addresses = two emails, one address each', tos == ['maribelkeech1@gmail.com', 'edwardkeech@gmail.com'] and st == 200, (st, tos))
    st, tos = go('a@x.com; b@x.com; c@x.com')
    check(kind + ': three addresses = three emails', tos == ['a@x.com', 'b@x.com', 'c@x.com'], tos)
    st, tos = go('solo@x.com')
    check(kind + ': one address = one email', tos == ['solo@x.com'] and st == 200, (st, tos))
    st, tos = go('bad@x.com, ok@x.com')
    check(kind + ': one refused address does not stop the other (counts as sent)', st == 200 and len(tos) == 2, (st, tos))
    st, tos = go('bad@x.com, bad2@x.com')
    check(kind + ': every address refused -> a failure is reported', st == 400, (st, tos))
    check(kind + ': no script errors', not p.errors, p.errors); p.close()


def t_app_email_addresses(pw, site): _email_checks('app', pw, site)
def t_web_email_addresses(pw, site): _email_checks('web', pw, site)


# ---------------------------------------------------------------- WEBSITE

def t_web_loads_clean(pw, site):
    """The website opens with no script errors."""
    p = Page(pw, site, 'web'); check('website: no script errors on load', not p.errors, p.errors); p.close()
    p = Page(pw, site, 'app'); check('app: no script errors on load', not p.errors, p.errors); p.close()


REFILL_SEED = """
(()=>{
 customers=[{id:'c1',name:'Lee, Pat',active:true,drainOvernight:true,drainCleanDays:1,technicianId:'t1'},{id:'c2',name:'Roe, Sam',active:true,drainOvernight:true,drainCleanDays:1,technicianId:'t1'}];
 lsSet('drainCalendar',[{id:'e1',customerId:'c1',date:'2026-11-20',pushed:{pool:'r1'}},{id:'e2',customerId:'c2',date:'2026-11-20',pushed:{pool:'r2'}}]);
 lsSet('scheduledPoolDrains',[{id:'r1',customerId:'c1',date:'2026-11-30',calendarId:'e1',bodyKey:'pool',status:'scheduled'},{id:'r2',customerId:'c2',date:'2026-11-30',calendarId:'e2',bodyKey:'pool',status:'scheduled'}]);
 tasks=[
  {id:'task_refill_e1',title:'Clean & refill',date:'2026-12-01',customerIds:['c1'],refillOf:'e1',done:false,technicianId:'t1'},
  {id:'task_refill_e2',title:'Clean & refill',date:'2026-11-21',customerIds:['c2'],refillOf:'e2',done:false,technicianId:'t1'}
 ];
 saveTasks(); pdToday=()=> '2026-11-19';
 calFollowRoute();
 return {byHand: tasks.find(t=>t.id==='task_refill_e1').date, following: tasks.find(t=>t.id==='task_refill_e2').date};
})()
"""
REFILL_SETTINGS = """
(()=>{
 customers=[{id:'c1',name:'Lee, Pat',active:true,drainOvernight:true,drainCleanDays:1,technicianId:'t1'}];
 lsSet('drainCalendar',[{id:'e1',customerId:'c1',date:'2026-11-30',pushed:{pool:'r1'}}]);
 lsSet('scheduledPoolDrains',[{id:'r1',customerId:'c1',date:'2026-11-30',calendarId:'e1',bodyKey:'pool',status:'scheduled'}]);
 tasks=[{id:'task_refill_e1',title:'Clean & refill',date:'2026-12-05',customerIds:['c1'],refillOf:'e1',done:false,technicianId:'t1',refillMade:true}];
 saveTasks(); pdToday=()=> '2026-11-19';
 pdApplyDrainSettings(['c1']);
 const afterOther = tasks[0].date;
 pdApplyDrainSettings(['c1'], {c1: 1});
 const afterByHand = tasks[0].date;
 tasks[0].date='2026-12-01'; customers[0].drainCleanDays=3;
 pdApplyDrainSettings(['c1'], {c1: 1});
 return {afterOther, afterByHand, following: tasks[0].date};
})()
"""


def t_web_refill_stays_where_placed(pw, site):
    """A Clean & refill moved by hand stays put (it once jumped +10 days); one still on its automatic spot follows the drain."""
    p = Page(pw, site, 'web')
    r = p.ev(REFILL_SEED)
    check('moving the drain route leaves a hand-placed refill alone', r['byHand'] == '2026-12-01', r)
    check('a refill still on its automatic spot follows the drain', r['following'] != '2026-11-21', r)
    s = p.ev(REFILL_SETTINGS)
    check('saving other drain settings does not move the refill', s['afterOther'] == '2026-12-05', s)
    check('changing the cleaning day does not move a hand-placed refill', s['afterByHand'] == '2026-12-05', s)
    check('changing the cleaning day moves a refill that was on the automatic spot', s['following'] != '2026-12-01', s)
    check('website: no script errors', not p.errors, p.errors); p.close()


def t_web_task_badges_and_photos(pw, site):
    """Jobs tab: every spelling of Clean & refill gets the Clean & refill badge (not Task); a finished task's report shows its photos."""
    p = Page(pw, site, 'web')
    r = p.ev("""async ()=>{
      const px='data:image/gif;base64,R0lGODlhAQABAIAAAAUEBAAAACwAAAAAAQABAAACAkQBADs=';
      resolvePhoto = async v => v==='gone' ? null : px;
      customers=[{id:'c1',name:'Lee, Pat'}];
      tasks=[{id:'a',title:'Clean & refill',customerIds:['c1'],date:'2026-12-01',done:true,doneAt:'2026-12-01T10:00:00',donePhoto:'p1',donePhotoMore:['p2']},
             {id:'b',title:'Check pump',customerIds:['c1'],date:'2026-12-02',done:true,doneAt:'2026-12-02T10:00:00',donePhoto:'p1'},
             {id:'c',title:'Clean and refill',customerIds:['c1'],date:'2026-12-03'},
             {id:'d',title:'Late',customerIds:['c1'],date:'2026-12-04',done:true,doneAt:'2026-12-04T10:00:00',donePhoto:'gone'},
             {id:'e',title:'No photo',customerIds:['c1'],date:'2026-12-05',done:true,doneAt:'2026-12-05T10:00:00'},
             {id:'f',title:'Clean &amp; refill',customerIds:['c1'],date:'2026-12-06'}];
      const out={};
      for(const e of qoEntriesFor('c1').filter(x=>x.kind==='task')){
        const d=qoBodyInner(e,'c1'); document.body.appendChild(d); await new Promise(r=>setTimeout(r,200));
        out[e.t.id]={tag:e.tag, imgs:d.querySelectorAll('.report-photos img').length, notYet:/haven.t reached/.test(d.innerText)}; d.remove();
      }
      return out;}""")
    tag = lambda i: r[i]['tag']
    check('Clean & refill -> Clean & refill badge', 'refill' in tag('a').lower(), r['a'])
    check('"Clean and refill" -> Clean & refill badge', 'refill' in tag('c').lower(), r['c'])
    check('"Clean &amp; refill" -> Clean & refill badge', 'refill' in tag('f').lower(), r['f'])
    check('an ordinary task keeps the Task badge', tag('b') == 'Task', r['b'])
    check('report shows both photos of a finished refill', r['a']['imgs'] == 2, r['a'])
    check('report shows the photo of a finished task', r['b']['imgs'] == 1, r['b'])
    check('photo not yet on the server -> says so, no broken image', r['d']['imgs'] == 0 and r['d']['notYet'], r['d'])
    check('finished task with no photo -> no photo section', r['e']['imgs'] == 0 and not r['e']['notYet'], r['e'])
    check('website: no script errors', not p.errors, p.errors); p.close()


def t_web_estimate_preview_buttons(pw, site):
    """The website's estimate email preview shows Approve / Decline / Download / Send a message."""
    p = Page(pw, site, 'web')
    p.ev("document.getElementById('btnQePreview').click()"); p.wait(600)
    r = p.ev("""()=>{const fs=[...document.querySelectorAll('iframe')];const f=fs[fs.length-1];const t=f.contentDocument.body.innerText;
      return {a:t.includes('Approve'),d:t.includes('Decline'),dl:t.includes('Download'),m:t.includes('Send a message')}}""")
    check('website estimate preview has all four buttons', all(r.values()), r)
    p.close()


def t_web_route_arrow_keys(pw, site):
    """On Today's Route, the left/right arrow keys step through the days (not while typing in the date box)."""
    p = Page(pw, site, 'web')
    p.ev("technicians=[{id:'t1',name:'A One'},{id:'t2',name:'B Two'}]; switchView('technicians')"); p.wait(400)
    p.ev("document.querySelector('#techMainTabs .history-type-btn[data-techmain=route]').click()"); p.wait(500)
    p.ev("document.activeElement && document.activeElement.blur()")
    d = [p.ev("twDateISO")]
    for k in ['ArrowRight', 'ArrowRight', 'ArrowLeft']:
        p.pg.keyboard.press(k); p.wait(250); d.append(p.ev("twDateISO"))
    check('right, right, left moves +1, +2, +1 day', d[1] > d[0] and d[2] > d[1] and d[3] == d[1], d)
    p.pg.focus('#twDateInput'); before = p.ev("twDateISO"); p.pg.keyboard.press('ArrowRight'); p.wait(200)
    check('arrows inside the date box do not change the day', p.ev("twDateISO") == before)
    p.ev("document.activeElement.blur(); document.querySelector('#techMainTabs .history-type-btn[data-techmain=list]').click()"); p.wait(300)
    b2 = p.ev("twDateISO"); p.pg.keyboard.press('ArrowRight'); p.wait(200)
    check('arrows do nothing to the route day on the other tab', p.ev("twDateISO") == b2)
    check('website: no script errors', not p.errors, p.errors); p.close()


# ---------------------------------------------------------------- PROBLEMS LOG

def _problems_checks(kind, pw, site):
    p = Page(pw, site, kind)
    if kind == 'app': p.ev("currentUser={id:'u1',name:'Me',isAdmin:true}")
    p.wait(1800)
    check(kind + ': a fresh page has logged no problems', p.ev("weirProblemsLoad().length") == 0, p.ev("weirProblemsLoad()"))
    check(kind + ': no warning line when nothing is wrong', p.ev("!document.getElementById('weirProblemsLine')"))
    # a failed save is recorded (and the step still behaves as before)
    p.ev("const _s=Storage.prototype.setItem; Storage.prototype.setItem=function(k,v){ if(String(k).indexOf('zzprobe')!==-1) throw new Error('disk full'); return _s.apply(this,arguments); }; lsSet('zzprobe', {a:1});")
    p.wait(1900)
    log = p.ev("weirProblemsLoad().map(r=>r.area+': '+r.msg)")
    check(kind + ': a failed save is written to the log', any(x.startswith('save zzprobe') for x in log), log)
    check(kind + ': a warning line appears with a See details button', p.ev("!!document.querySelector('#weirProblemsLine button')"))
    p.ev("document.querySelector('#weirProblemsLine button').click()"); p.wait(300)
    check(kind + ': the details window lists it', 'save zzprobe' in p.ev("(document.getElementById('weirProblemsWindow')||{innerText:''}).innerText"))
    p.ev("document.getElementById('wpClear').click()"); p.wait(300)
    check(kind + ': Clear list empties it and removes the warning', p.ev("weirProblemsLoad().length") == 0 and p.ev("!document.getElementById('weirProblemsLine')"))
    # an error nobody caught is recorded too
    p.ev("setTimeout(()=>{ throw new Error('uncaught probe') },0)"); p.wait(1900)
    check(kind + ': an uncaught error is recorded', any('uncaught probe' in x for x in p.ev("weirProblemsLoad().map(r=>r.msg)")))
    # the same problem many times is one row with a count, not a flood
    p.ev("weirProblemsMem=[]; for(let i=0;i<50;i++) weirProblem('sync push','refused')")
    check(kind + ': 50 identical problems are one row', p.ev("weirProblemsLoad().length") == 1 and p.ev("weirProblemsLoad()[0].count") == 50)
    p.close()


def t_app_problems_log(pw, site): _problems_checks('app', pw, site)
def t_web_problems_log(pw, site): _problems_checks('web', pw, site)


def t_app_photo_fallback_is_logged(pw, site):
    """When the phone's photo database refuses a photo, the photo is still kept (inside the record) AND the failure is logged."""
    p = app_admin(pw, site)
    r = p.ev("""async ()=>{ savePhotoData = async()=>{ throw new Error('database unavailable'); };
      const out = await storePhoto('data:image/jpeg;base64,AAAA','probe'); return out; }""")
    check('the photo is kept inline instead of being lost', r == 'data:image/jpeg;base64,AAAA', r)
    p.wait(1900)
    log = p.ev("weirProblemsLoad().map(r=>r.area)")
    check('the failure is logged as a photo problem', 'photo save' in log, log)
    p.close()


def t_app_normal_job_logs_nothing(pw, site):
    """Doing ordinary work (submitting jobs) logs no problems, so a line on the Sync card always means something."""
    p = app_admin(pw, site); _fill_job_world(p)
    for cid, key in JOBS: _submit_job(p, cid, key)
    p.wait(2200)
    log = p.ev("weirProblemsLoad().map(r=>r.area+': '+r.msg)")
    check('no problems were logged while submitting six jobs', not log, log)
    p.close()


def t_shared_file_loaded_by_both(pw, site):
    """Both the app and the website load weir-shared.js, and neither shows the 'missing file' banner."""
    for kind in ('app', 'web'):
        p = app_admin(pw, site) if kind == 'app' else Page(pw, site, 'web')
        v = p.ev("typeof WEIR_SHARED_VERSION !== 'undefined' && typeof weirIsRefill === 'function' && typeof customerEmailList === 'function'")
        check('%s: the shared file is loaded' % kind, v is True, v)
        banner = p.ev("document.body.innerText.includes('missing one of its files')")
        check('%s: no missing-file banner' % kind, banner is False, banner)
        p.close()


def t_shared_rules_agree(pw, site):
    """The refill rule and the email rules give identical answers in the app and on the website."""
    probes = """()=>({
      refill: [{title:'Clean & refill'},{title:'Clean &amp; refill pool'},{title:'Clean and refill'},{refillOf:'x',title:'Task'},{title:'Weekly clean'},null].map(t=>isRefill(t)),
      emails: customerEmailList({email:'maribelkeech1@gmail.com and edwardkeech@gmail.com', extraEmails:['<a@b.com>','a@b.com']}),
      to: customerEmailTo({email:'x@y.com', extraEmails:['z@y.com']}),
      clean: cleanEmailTo('Bad, ok@x.com; ok@x.com')
    })"""
    out = {}
    for kind in ('app', 'web'):
        p = app_admin(pw, site) if kind == 'app' else Page(pw, site, 'web')
        fn = 'isRefillJob' if kind == 'app' else 'calIsRefill'
        out[kind] = p.ev(probes.replace('isRefill(', fn + '('))
        p.close()
    check('the app and the website agree on every refill and email answer', out['app'] == out['web'], out)
    check('refill spellings are recognized', out['app']['refill'] == [True, True, True, True, False, False], out['app']['refill'])
    check('two addresses typed on one line are two addresses', out['app']['emails'][:2] == ['maribelkeech1@gmail.com', 'edwardkeech@gmail.com'], out['app']['emails'])


def t_shared_not_written_out_again(pw, site):
    """None of the shared functions is written out again inside either page."""
    import re
    shared = open(os.path.join(ROOT[0], 'weir-shared.js'), encoding='utf-8').read()
    names = set(re.findall(r'^(?:async\s+)?function\s+([A-Za-z0-9_$]+)', shared, re.M)) | set(re.findall(r'^const\s+([A-Za-z0-9_$]+)', shared, re.M))
    for label, path in (('app', site.tmp + '/Weir-Beta/app.html'), ('website', site.tmp + '/web/index.html')):
        d = os.path.dirname(path); src = open(path, encoding='utf-8').read()
        for f in sorted(os.listdir(d)):
            if f.endswith('.js') and f.startswith('app-' if label == 'app' else 'web-'): src += '\n' + open(os.path.join(d, f), encoding='utf-8').read()
        again = sorted(n for n in names if re.search(r'^(?:async\s+)?function\s+' + re.escape(n) + r'\s*\(', src, re.M)
                       or re.search(r'^const\s+' + re.escape(n) + r'\s*=', src, re.M))
        check('%s has no second copy of a shared rule' % label, not again, again)
    check('there are shared rules to protect', len(names) > 80, len(names))


def t_parts_listed_and_in_order(pw, site):
    """Every split-out script file the pages load exists, is in the offline list (sw.js), and loads in numbered order."""
    import re
    root = ROOT[0]
    sw = open(os.path.join(root, 'sw.js'), encoding='utf-8').read() if os.path.exists(os.path.join(root, 'sw.js')) else None
    for label, page in (('app', 'app.html'), ('website', 'customer-intake.html')):
        src = open(os.path.join(root, page), encoding='utf-8').read()
        parts = re.findall(r'<script src="((?:app|web)-\d+-[^"]+\.js)"', src)
        check('%s loads its parts' % label, len(parts) >= 5, parts)
        check('%s parts are in numbered order' % label, parts == sorted(parts), parts)
        check('%s parts all exist' % label, all(os.path.exists(os.path.join(root, x)) for x in parts), parts)
        if sw is not None: check('%s parts are all in sw.js' % label, all("'./%s'" % x in sw for x in parts), [x for x in parts if "'./%s'" % x not in sw])


def t_layout_rules(pw, site):
    """The script files keep their layout rules: shared first, functions-only files, one start-up file last, no name declared twice."""
    import subprocess
    tool = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'tools', 'check_layout.js')
    if not os.path.exists(tool):
        tool = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'check_layout.js')
    if not os.path.exists(tool) or subprocess.run(['node', '-v'], capture_output=True).returncode:
        print('   (skipped: needs node and tools/check_layout.js)'); return
    r = subprocess.run(['node', tool, ROOT[0]], capture_output=True, text=True)
    out = json.loads(r.stdout or '{}')
    if out.get('skipped'): print('   (skipped: %s)' % out['skipped']); return
    check('no layout problems', not out.get('problems'), out.get('problems'))


def t_app_route_row_send_report_dropdown(pw, site):
    """Technicians > route (admin): tapping an unfinished job row opens a "Send report to customer" drop-down that sets the job's tick;
    finished jobs have none; the report page then starts from it."""
    p = app_admin(pw, site); _fill_job_world(p)
    p.ev("""()=>{ adminTechnicians=[{id:'u1',name:'Tech One'}]; lsSet('technicians',adminTechnicians); switchView('technicians'); openTechRoute(adminTechnicians[0]); }"""); p.wait(600)
    rows = lambda: p.ev("""()=>[...document.querySelectorAll('#techRouteList [data-reorder-key^="job:"]')].map(r=>({key:r.dataset.reorderKey, hasPanel:!!r.querySelector('.job-send-panel'),
        open:!!r.querySelector('.job-send-panel') && getComputedStyle(r.querySelector('.job-send-panel')).display!=='none',
        text:(r.querySelector('.job-send-panel')||{innerText:''}).innerText.trim(), checked:r.querySelector('.job-send-panel input')?r.querySelector('.job-send-panel input').checked:null}))""")
    r = rows()
    check('every unfinished job row has a drop-down (6 jobs)', len(r) == 6 and all(x['hasPanel'] for x in r), r)
    check('they start closed', not any(x['open'] for x in r), r)
    check('worded exactly like the report page', all(x['text'] == 'Send report to customer' for x in r), [x['text'] for x in r])
    start = {x['key']: x['checked'] for x in r}
    check('start from the job\'s own setting (pump check off, work order on, refill on)',
          start.get('job:task:tk1:c1') is False and start.get('job:work order:w1') is True and start.get('job:task:tk2:c1') is True, start)
    # tap a row: its drop-down opens (and only that one)
    p.ev("""()=>{ document.querySelector('#techRouteList [data-reorder-key="job:task:tk1:c1"] .cust-name').click() }"""); p.wait(300)
    r = rows(); check('tapping the row opens its drop-down only', [x['key'] for x in r if x['open']] == ['job:task:tk1:c1'], [x['key'] for x in r if x['open']])
    # tick it
    p.ev("""()=>{ document.querySelector('#techRouteList [data-reorder-key="job:task:tk1:c1"] .job-send-panel input').click() }"""); p.wait(300)
    rec = p.ev("()=>lsGet('tasks').find(t=>t.id==='tk1').emailCustomer")
    check('ticking it sets the job to send', rec is True, rec)
    # survives a redraw while open
    p.ev("()=>renderTechRoute()"); p.wait(300)
    r = rows(); check('stays open and ticked after the list redraws', any(x['key']=='job:task:tk1:c1' and x['open'] and x['checked'] for x in r), r)
    # work order: untick
    p.ev("""()=>{ document.querySelector('#techRouteList [data-reorder-key="job:work order:w1"] .cust-name').click() }"""); p.wait(250)
    p.ev("""()=>{ document.querySelector('#techRouteList [data-reorder-key="job:work order:w1"] .job-send-panel input').click() }"""); p.wait(250)
    wo = p.ev("()=>lsGet('scheduledWorkOrders').find(t=>t.id==='w1').emailCustomer")
    check('unticking a work order sets it not to send', wo is False, wo)
    # the report page starts from what was set
    seen = p.ev("""async()=>{ const out={}; for(const [cid,key] of [['c1','task:tk1:c1'],['c1','work order:w1']]){ const c=customers.find(x=>x.id===cid); const j=routeJobsFor(cid,todayDateStr(),'u1').find(x=>x.key===key); out[key]=j.emailCustomer; } return out; }""")
    check('the report page would start ticked / unticked to match', seen.get('task:tk1:c1') is True and seen.get('work order:w1') is False, seen)
    # tapping Reschedule still opens its window, and doesn't toggle the drop-down
    before = [x['open'] for x in rows()]
    p.ev("""()=>{ document.querySelector('#techRouteList [data-reorder-key="job:task:tk2:c1"] button').click() }"""); p.wait(300)
    modal = p.ev("()=>!!document.querySelector('.confirm-overlay')")
    check('Reschedule still opens its own window', modal is True, modal)
    check('and leaves the drop-downs as they were', [x['open'] for x in rows()] == before, rows())
    # a finished job has no drop-down
    p.ev("""()=>{ document.querySelector('.confirm-overlay [data-cancel]').click(); const t=lsGet('tasks'); t.find(x=>x.id==='tk3').done=true; t.find(x=>x.id==='tk3').doneAt=new Date().toISOString(); lsSet('tasks',t); renderTechRoute(); }"""); p.wait(300)
    r = rows(); done = [x for x in r if x['key'].startswith('job:task:tk3')]
    check('a finished job has no drop-down', done and not done[0]['hasPanel'], done)
    geo = p.ev("""()=>[...document.querySelectorAll('#techRouteList [data-reorder-key^="job:"]')].filter(r=>r.querySelector('button')).map(r=>{const b=r.querySelector('button').getBoundingClientRect(); const rb=r.getBoundingClientRect(); return [r.dataset.reorderKey, b.left>rb.left+rb.width/2]})""")
    check('Reschedule stays on the right of every row (long names too)', all(g[1] for g in geo), geo)
    check('app: no script errors', not p.errors, p.errors); p.close()


def t_app_route_row_dropdown_end_to_end(pw, site):
    """A tick made in the route row's drop-down is what happens when the job is submitted (email goes out with no tick on the report page);
    a technician login has no drop-down."""
    sent = []
    p = app_admin(pw, site, send_log=sent); _fill_job_world(p)
    p.ev("""()=>{ adminTechnicians=[{id:'u1',name:'Tech One'}]; lsSet('technicians',adminTechnicians); switchView('technicians'); openTechRoute(adminTechnicians[0]); }"""); p.wait(500)
    queued = p.ev("()=>JSON.stringify(Object.keys(window).filter(k=>/queue/i.test(k)).length>=0)")
    p.ev("""()=>{ document.querySelector('#techRouteList [data-reorder-key="job:task:tk1:c1"] .cust-name').click(); document.querySelector('#techRouteList [data-reorder-key="job:task:tk1:c1"] .job-send-panel input').click() }"""); p.wait(300)
    _submit_job(p, 'c1', 'task:tk1:c1'); p.wait(1500)
    subjects = _emails(p, sent)
    check('the job ticked in the drop-down sent its email', len(subjects) == 1, subjects)
    p.close()
    p = Page(pw, site, 'app'); _fill_job_world(p)
    p.ev("()=>{ currentUser={id:'u1',name:'Tech',isAdmin:false}; }")
    has = p.ev("""()=>{ adminTechnicians=[{id:'u1',name:'Tech One'}]; try{ switchView('technicians'); openTechRoute(adminTechnicians[0]); }catch(e){} return !!document.querySelector('.job-send-panel') }""")
    check('a technician login gets no drop-down', has is False, has)
    p.close()


# A job the office placed "after" a stop keeps its place in Today's list as the stops are finished (Dec 2)
_PLACE_SETUP = """()=>{
  const dayName=DAYS_OF_WEEK[new Date().getDay()]; const d=todayDateStr();
  const mk=(id,nm,day)=>({id:id,name:nm,day:day,active:true,technicianId:'u1',email:id+'@x.com'});
  customers=[mk('c1','S One',dayName),mk('c2','S Two',dayName),mk('c3','S Three',dayName),mk('c4','Off Route','Never'),mk('c5','Other Off','Never')];
  lsSet('customers',customers); lsSet('jobSubmissions',[]);
  lsSet('tasks',[
    {id:'tA',title:'AFTER LAST',date:d,technicianId:'u1',customerIds:[],placeAfter:'c3'},
    {id:'tB',title:'ALSO AFTER LAST',date:d,technicianId:'u1',customerIds:[],placeAfter:'c3'},
    {id:'tC',title:'AFTER FIRST',date:d,technicianId:'u1',customerIds:['c5'],placeAfter:'c1'},
    {id:'tD',title:'AFTER MIDDLE',date:d,technicianId:'u1',customerIds:[],placeAfter:'c2'},
    {id:'tE',title:'AFTER A TASK',date:d,technicianId:'u1',customerIds:[],placeAfter:'job:task:tA:none'}]);
  lsSet('scheduledWorkOrders',[
    {id:'w1',status:'scheduled',date:d,customerId:'c1',technicianId:'u1',title:'UNDER FIRST',lineItems:[{description:'x',qty:1,price:1}]},
    {id:'w2',status:'scheduled',date:d,customerId:'c4',technicianId:'u1',title:'NEXT JOB',lineItems:[{description:'x',qty:1,price:1}]}]);
}"""
_PLACE_ROWS = """()=>[...document.querySelectorAll('#homeCustomerList > [data-customer-row], #homeCustomerList > [data-job-key]')].map(e=>({k:e.dataset.customerRow||('job:'+e.dataset.jobKey), job:!e.dataset.customerRow}))"""


def _place_check(pw, site, who):
    p = app_admin(pw, site) if who == 'admin' else Page(pw, site, 'app')
    if who == 'tech': p.ev("()=>{ currentUser={id:'u1',name:'Tech',isAdmin:false,canReorderRoute:true}; }")
    if who == 'tech-fixed': p.ev("()=>{ currentUser={id:'u1',name:'Tech',isAdmin:false}; }")   # no permission to move rows
    p.ev(_PLACE_SETUP); p.ev("()=>{ switchView('home'); renderHomeList(); }"); p.wait(500)
    first = p.ev(_PLACE_ROWS)
    jobs0 = [r['k'] for r in first if r['job']]
    check('%s: all 7 jobs are on the list to start' % who, len(jobs0) == 7, jobs0)
    stops0 = [r['k'] for r in first if not r['job']]
    check('%s: the three stops are on the list' % who, stops0 == ['c1', 'c2', 'c3'], stops0)
    # each placed job starts straight after the stop it was placed after
    idx = {r['k']: i for i, r in enumerate(first)}
    check('%s: AFTER LAST starts right after the last stop' % who, idx['job:task:tA:none'] == idx['c3'] + 1, first)
    for seq in (['c1', 'c2', 'c3'], ['c3', 'c1', 'c2'], ['c2', 'c3', 'c1']):
        p.ev(_PLACE_SETUP); p.ev("()=>{ switchView('home'); renderHomeList(); }"); p.wait(300)
        for n in range(1, 4):
            done = seq[:n]
            p.ev("""(done)=>{ const d=todayDateStr(); customers.forEach(c=>{ if(done.indexOf(c.id)!==-1){ c.lastServicedDate=d; c.lastServicedAt=new Date().toISOString(); } }); lsSet('customers',customers); renderHomeList(); }""", done); p.wait(300)
            rows = p.ev(_PLACE_ROWS)
            jobs = [r['k'] for r in rows if r['job']]
            check('%s: stops done %s -> the jobs are still in the same order' % (who, '+'.join(done)), jobs == jobs0, {'now': jobs, 'was': jobs0})
    # finishing jobs, one at a time, never moves the others
    for order in (['job:task:tA:none', 'job:work order:w1', 'job:task:tD:none'], ['job:work order:w2', 'job:task:tC:c5', 'job:task:tB:none']):
        p.ev(_PLACE_SETUP); p.ev("()=>{ switchView('home'); renderHomeList(); }"); p.wait(300)
        gone = []
        for k in order:
            gone.append(k)
            p.ev("""(k)=>{ const parts=k.slice(4).split(':'); const kind=parts[0], id=parts[1];
                const key = kind==='task'?'tasks':'scheduledWorkOrders'; const l=lsGet(key); const r=l.find(x=>x.id===id);
                if(kind==='task'){ r.done=true; r.doneAt=new Date().toISOString(); } else { r.status='done'; r.doneAt=new Date().toISOString(); }
                lsSet(key,l); renderHomeList(); }""", k); p.wait(300)
            rows = p.ev(_PLACE_ROWS); jobs = [r['k'] for r in rows if r['job']]
            want = [j for j in jobs0 if j not in gone]
            check('%s: finishing %s leaves the other jobs where they were' % (who, k.split(':')[2]), jobs == want, {'now': jobs, 'want': want})
    check('%s: no script errors' % who, not p.errors, p.errors); p.close()


def t_app_placed_jobs_keep_place_admin(pw, site):
    """Admin Today: a job placed after a stop keeps its place when that stop (and the others) are finished."""
    _place_check(pw, site, 'admin')


def t_app_placed_jobs_keep_place_technician(pw, site):
    """Technician Today: the same."""
    _place_check(pw, site, 'tech')


def t_app_placed_jobs_keep_place_technician_cannot_reorder(pw, site):
    """A technician who cannot move rows sees placed jobs in their placed spots too, and they stay put."""
    _place_check(pw, site, 'tech-fixed')


# Moving a pool drain also asks which day its Clean & refill goes on (Dec 2)
_RF_APP_SEED = """(withRefill)=>{
  const d=todayDateStr(); const dr=weirAddDaysISO(d,3);
  customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1',hasPool:true,drainOvernight:true}];
  lsSet('customers',customers);
  acalOffice = acalOffice || {}; acalOffice.drainCalendar=[{id:'e1',customerId:'c1',date:dr,pushed:{pool:'r1'}}];
  lsSet('scheduledPoolDrains',[{id:'r1',customerId:'c1',date:dr,calendarId:'e1',bodyKey:'pool',status:'scheduled',technicianId:'u1'}]);
  lsSet('tasks', withRefill==='none' ? [] : [{id:'task_refill_e1',title:'Clean & refill',date:weirAddDaysISO(d,4),customerIds:['c1'],refillOf:'e1',done:withRefill==='done',technicianId:'u1'}]); tasks=lsGet('tasks');
  acalPushOffice=async()=>true; acalFetchOffice=async()=>true;
  switchView('home'); showHomeTab('calendar'); acalMonth=dr.slice(0,7); acalSel=dr; acalDraw();
  return {drain:dr, refill:weirAddDaysISO(d,4), today:d};
}"""


def t_app_calendar_drain_move_asks_refill_day(pw, site):
    """App calendar: moving a drain that has an open Clean & refill asks which day the refill goes on."""
    p = app_admin(pw, site); info = p.ev(_RF_APP_SEED, 'open'); p.wait(500)
    p.ev("()=>document.querySelector('#acalDay button[title=\"Move to another day\"]').click()"); p.wait(300)
    q = p.ev("()=>{ const q=document.querySelector('.confirm-box [data-refill-q]'); return q?{text:q.innerText, date:q.querySelector('input').value}:null }")
    check('the Move window asks for the Clean & refill day', q is not None and 'Clean & refill day' in q['text'], q)
    want = p.ev("(i)=>weirAddDaysISO(weirAddDaysISO(i.drain,1),1)", info)   # the drain's new day (tomorrow's pick) + the set 1 day
    check('it starts on the set number of days after the drain\'s new day', q and q['date'] == want, [q and q['date'], want])
    # an invalid pick (the refill on or before the drain day) blocks Move
    drain_to = p.ev("()=>document.querySelector('.confirm-box [data-date]').value")
    p.ev("""(v)=>{ const i=document.querySelector('.confirm-box [data-refill-date]'); i.value=v; i.dispatchEvent(new Event('input',{bubbles:true})); }""", drain_to); p.wait(200)
    blocked = p.ev("()=>({dis:document.querySelector('.confirm-box [data-go]').disabled, err:getComputedStyle(document.querySelector('.confirm-box [data-refill-err]')).display})")
    check('a refill day on or before the drain day cannot be moved to', blocked['dis'] is True and blocked['err'] != 'none', blocked)
    # pick a day of my own and move
    mine = p.ev("(i)=>weirAddDaysISO(i.drain,6)", info)
    p.ev("""(v)=>{ const i=document.querySelector('.confirm-box [data-refill-date]'); i.value=v; i.dispatchEvent(new Event('input',{bubbles:true})); }""", mine); p.wait(200)
    # changing the drain's day afterwards leaves a day I picked alone
    p.ev("""(v)=>{ const i=document.querySelector('.confirm-box [data-date]'); i.value=v; i.dispatchEvent(new Event('input',{bubbles:true})); }""", p.ev("(i)=>weirAddDaysISO(i.drain,2)", info)); p.wait(200)
    kept = p.ev("()=>document.querySelector('.confirm-box [data-refill-date]').value")
    check('a Clean & refill day I picked stays when the drain day changes', kept == mine, [kept, mine])
    p.ev("()=>document.querySelector('.confirm-box [data-go]').click()"); p.wait(800)
    r = p.ev("()=>({task:lsGet('tasks').find(t=>t.id==='task_refill_e1').date, drain:lsGet('scheduledPoolDrains').find(x=>x.id==='r1').date, q:JSON.stringify(lsGet('officeWorkQueue')||lsGet('syncQueue')||lsGet('workQueue')||[])})")
    check('the Clean & refill is on the day I picked', r['task'] == mine, r)
    check('and the drain moved to its new day', r['drain'] == p.ev("(i)=>weirAddDaysISO(i.drain,2)", info), r)
    check('app: no script errors', not p.errors, p.errors); p.close()


def t_app_calendar_drain_move_one_press(pw, site):
    """One press of Move puts the Clean & refill the set number of days after the drain's new day (the customer's Cleaning
    setting, or the drain's own), wherever the refill was before."""
    for label, tweak, gap in (('next day', "()=>{}", 1), ('customer set to 3 days', "()=>{ customers[0].drainCleanDays=3; lsSet('customers',customers); }", 3),
                              ('this drain set to 2 days', "()=>{ acalOffice.drainCalendar[0].cleanDays=2; }", 2)):
        p = app_admin(pw, site); info = p.ev(_RF_APP_SEED, 'open'); p.ev(tweak); p.ev("()=>acalDraw()"); p.wait(400)
        p.ev("()=>document.querySelector('#acalDay button[title=\"Move to another day\"]').click()"); p.wait(300)
        shown = p.ev("()=>document.querySelector('.confirm-box [data-refill-date]').value")
        p.ev("()=>document.querySelector('.confirm-box [data-go]').click()"); p.wait(800)
        r = p.ev("()=>({task:lsGet('tasks').find(t=>t.id==='task_refill_e1').date, drain:lsGet('scheduledPoolDrains').find(x=>x.id==='r1').date})")
        want = p.ev("([d,g])=>weirAddDaysISO(d,g)", [r['drain'], gap])
        check('%s: one press puts the refill %d day(s) after the drain' % (label, gap), r['task'] == want and shown == want, [r, shown, want])
        p.close()


def t_app_calendar_drain_move_no_question_without_refill(pw, site):
    """No question when the drain has no Clean & refill, or its refill is already done."""
    for kind in ('none', 'done'):
        p = app_admin(pw, site); p.ev(_RF_APP_SEED, kind); p.wait(500)
        p.ev("()=>document.querySelector('#acalDay button[title=\"Move to another day\"]').click()"); p.wait(300)
        has = p.ev("()=>!!document.querySelector('.confirm-box [data-refill-q]')")
        enabled = p.ev("()=>!document.querySelector('.confirm-box [data-go]').disabled")
        check('drain with %s refill: no refill question, Move works' % kind, has is False and enabled is True, [has, enabled])
        p.close()


def t_photo_viewer_download(pw, site):
    """The enlarged photo has a Download photo button above "Tap the photo to close", and it doesn't shut the viewer."""
    p = Page(pw, site, 'app'); p.ev("currentUser={id:'u1',name:'Me',isAdmin:true}")
    PX = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k="
    p.ev("(px)=>{ window.__dl=[]; openPhotoFullSize(px); }", PX); p.wait(400)
    btns = p.ev("""()=>[...document.querySelectorAll('.confirm-overlay button')].map(b=>b.textContent)""")
    check('the viewer has a Download photo button', 'Download photo' in btns, btns)
    check('no Delete photo when nothing can be deleted', 'Delete photo' not in btns, btns)
    pos = p.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const b=[...o.querySelectorAll('button')].find(x=>x.textContent==='Download photo');
      const h=[...o.querySelectorAll('div')].find(x=>x.textContent==='Tap the photo to close');
      return {btn:Math.round(b.getBoundingClientRect().top), hint:Math.round(h.getBoundingClientRect().top)}; }""")
    check('it sits above "Tap the photo to close"', pos['btn'] < pos['hint'], pos)
    p.pg.get_by_text('Download photo', exact=True).last.click(); p.wait(500)
    check('pressing it leaves the photo open', p.ev("()=>document.querySelectorAll('.confirm-overlay').length") == 1)
    check('it says the photo was downloaded', 'download' in (p.ev("()=>{const t=document.querySelector('.toast,#toast');return t?t.textContent:''}") or '').lower())
    # The viewer still closes on a real tap on the photo
    p.pg.locator('.confirm-overlay img').last.click(); p.wait(400)
    check('tapping the photo still closes the viewer', p.ev("()=>document.querySelectorAll('.confirm-overlay').length") == 0)
    p.ev("(px)=>openPhotoFullSize(px, ()=>{ window.__gone=true; })", PX); p.wait(400)
    order = p.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      return [...o.querySelectorAll('button')].map(b=>b.textContent); }""")
    check('Delete photo comes first, then Download photo', order == ['Delete photo', 'Download photo'], order)
    check('no script errors', not p.errors, p.errors); p.close()


def t_job_report_buttons(pw, site):
    """A finished job's report has the service report's buttons, and they work; both bins match and sit centered in the row."""
    sent = []
    p = Page(pw, site, 'app', send_log=sent); p.ev("currentUser={id:'u1',name:'Me',isAdmin:true}")
    PX = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/yQALCAABAAEBAREA/8wABgAQEAX/2gAIAQEAAD8A0s8g/9k="
    p.ev("""(px)=>{ deviceSet('session',{access_token:'t',refresh_token:'r'}); const d=todayDateStr();
      customers=[{id:'c1',name:'Lee, Pat',address:'1 Main St',email:'pat@example.com',active:true,hasPool:true}]; lsSet('customers',customers);
      lsSet('scheduledWorkOrders',[{id:'w1',status:'done',date:d,customerId:'c1',technicianId:'u1',title:'Pump',workOrderNumber:7,lineItems:[{description:'Pump',qty:1,price:10}],doneAt:new Date().toISOString(),doneBy:'u1',donePhoto:px,doneNotes:'secret note'}]);
      lsSet('tasks',[{id:'t1',done:true,customerId:'c1',customerIds:['c1'],title:'Check gate',date:d,doneAt:new Date().toISOString(),doneBy:'u1'}]);
      switchView('report'); setReportMode('reports'); }""", PX); p.wait(300)
    for key, what in [('wo:w1', 'work order'), ('tk:t1', 'task')]:
        p.ev("async (k)=>{ await renderDateReport('c1', k); }", key); p.wait(700)
        gone = p.ev("()=>['btnCopyReport','btnDownloadReport','btnDownloadPhoto'].filter(id=>document.getElementById(id))")
        check(what + ': Copy report text, Download .txt and Download photo are gone', gone == [], gone)
        vis = p.ev("""()=>['btnSharePhoto','btnEmailReport','btnDeleteReport'].map(id=>{const b=document.getElementById(id); const r=b.getBoundingClientRect(); return [id, getComputedStyle(b).display!=='none' && r.width>0, Math.round(r.top+r.height/2)]})""")
        shown = {v[0]: v[1] for v in vis}
        check(what + ': Resend shown', shown['btnEmailReport'], vis)
        if what == 'work order':
            check(what + ': Share report + photo shown even where the device cannot share',
                  shown['btnSharePhoto'], vis)
        if what == 'work order':
            check(what + ': bin shown', shown['btnDeleteReport'], vis)
            by = {v[0]: v[2] for v in vis}
            check(what + ': the bin is centered with the button beside it', abs(by['btnDeleteReport'] - by['btnEmailReport']) <= 1, vis)
            isbin = p.ev("()=>document.querySelector('#btnDeleteReport > svg.weir-bin')!==null && document.getElementById('btnDeleteReport').getBoundingClientRect().width<40")
            check(what + ': the delete is the shared bin icon', isbin)
        else:
            check(what + ': no bin on a task (nothing to delete there)', not shown['btnDeleteReport'], vis)
        txt = p.ev("()=>currentReportText")
        check(what + ': the report text is right and leaves out the technician\u2019s note', ('Lee, Pat' in txt) and 'secret' not in txt, txt)
        sent.clear()
        p.ev("()=>document.getElementById('btnEmailReport').click()"); p.wait(1200)
        check(what + ': Resend emails the customer', len(sent) == 1 and sent[0].get('to') == 'pat@example.com' and 'completed' in sent[0].get('subject', ''), sent)
        if what == 'work order':
            check(what + ': the photo goes with it', len(sent[0].get('photos', [])) == 1, [len(x.get('photos', [])) for x in sent])
            check(what + ': the email has no technician note', 'secret' not in sent[0].get('html', ''))
    # a service report afterwards: its own delete is back and still the bin
    p.ev("""async ()=>{ lsSet('readings:c1',[]); await renderDateReport('c1','2020-01-01'); }"""); p.wait(300)
    p.ev("()=>{ document.getElementById('reportActions').dataset.type='combined'; document.getElementById('reportActions').style.display='flex'; }")
    back = p.ev("()=>{const b=document.getElementById('btnDeleteReport'); return getComputedStyle(b).display!=='none' && b.querySelector('svg.weir-bin')!==null}")
    check('service report: its bin is shown again and is the shared bin', back)
    check('no script errors', not p.errors, p.errors); p.close()


def t_history_day_opens_report(pw, site):
    """Tapping a day in a visit's service history table opens that day's report; Back and the Today tab return to the visit."""
    p = app_admin(pw, site)
    p.ev("""()=>{ const d=n=>{const x=new Date(); x.setDate(x.getDate()-n); return x.toISOString().slice(0,10)+'T10:00:00.000Z';};
      customers=[{id:'c1',name:'Lee, Pat',address:'1 Main St',active:true,hasPool:true,technicianId:'u1'}]; lsSet('customers',customers);
      lsSet('readings:c1',[{id:'r1',date:d(3),chlorine:'3',ph:'7.4'},{id:'r2',date:d(10),chlorine:'2',ph:'7.6'},{id:'r3',date:d(17),chlorine:'4',ph:'7.2'}]);
      for(const k of Object.keys(readingsCache||{})) delete readingsCache[k];
      openVisit('c1'); }"""); p.wait(1500)
    heads = p.ev("()=>[...document.querySelectorAll('#poolRecentReadings th[data-report-key]')].map(t=>t.dataset.reportKey)")
    check('the history table has tappable days', len(heads) == 3, heads)
    p.ev("()=>{ const e=document.getElementById(fieldId('pool','chem','chlorine')); e.value='5.5'; e.dispatchEvent(new Event('input',{bubbles:true})); }"); p.wait(300)
    p.ev("()=>{ const c=document.querySelector('#poolRecentReadings td.rt-val[data-report-key]'); window.__key=c.dataset.reportKey; c.click(); }"); p.wait(1500)
    st = p.ev("()=>({view:currentViewName, open:reportOpenKey, mode:reportMode, cust:document.getElementById('reportCustomerSelect').value, shown:(()=>{const d=document.querySelector('#reportOutput'); return !!d && d.offsetParent!==null && d.innerText.length>20;})(), key:window.__key})")
    check('tapping a day goes to Reports with that day open', st['view'] == 'report' and st['open'] == st['key'] and st['cust'] == 'c1' and st['shown'], st)
    # Back returns to the visit
    p.ev("()=>window.dispatchEvent(new PopStateEvent('popstate'))"); p.wait(1500)
    check('Back returns to the visit', p.ev("()=>currentViewName+'|'+currentVisitCustomerId") == 'visit|c1')
    check('what was typed in the visit is still there', p.ev("()=>document.getElementById(fieldId('pool','chem','chlorine')).value") == '5.5')
    # again, then the Today tab
    p.ev("()=>{ document.querySelector('#poolRecentReadings th[data-report-key]').click(); }"); p.wait(1500)
    check('opened again', p.ev("()=>currentViewName") == 'report')
    p.pg.evaluate("()=>document.querySelector('.tab[data-view=\"home\"]').click()"); p.wait(1500)
    check('the Today tab returns to the visit', p.ev("()=>currentViewName+'|'+currentVisitCustomerId") == 'visit|c1')
    check('no script errors', not p.errors, p.errors); p.close()
    # a technician login doesn't get the tap
    t = Page(pw, site, 'app'); t.ev("currentUser={id:'u1',name:'Tech',isAdmin:false}")
    t.ev("""()=>{ const d=n=>{const x=new Date(); x.setDate(x.getDate()-n); return x.toISOString().slice(0,10)+'T10:00:00.000Z';};
      customers=[{id:'c1',name:'Lee, Pat',active:true,hasPool:true,technicianId:'u1'}]; lsSet('customers',customers);
      lsSet('readings:c1',[{date:d(3),chlorine:'3',ph:'7.4'}]); for(const k of Object.keys(readingsCache||{})) delete readingsCache[k]; openVisit('c1'); }"""); t.wait(1500)
    check('a technician\u2019s table is not tappable', t.ev("()=>document.querySelectorAll('#poolRecentReadings th[data-report-key]').length") == 0)
    t.close()


def t_history_day_spa_fountain(pw, site):
    """The spa and fountain history tables open a day's report the same way as the pool table."""
    p = app_admin(pw, site)
    p.ev("""()=>{ const d=n=>{const x=new Date(); x.setDate(x.getDate()-n); return x.toISOString().slice(0,10)+'T10:00:00.000Z';};
      customers=[{id:'c1',name:'Lee, Pat',address:'1 Main St',active:true,hasPool:true,hasSpa:true,technicianId:'u1',fountains:[{id:'f1',name:'Front fountain'}]}]; lsSet('customers',customers);
      lsSet('readings:c1',[{id:'r1',date:d(3),chlorine:'3',ph:'7.4'}]);
      lsSet('spaReadings:c1',[{id:'s1',date:d(5),chlorine:'4',ph:'7.5'},{id:'s2',date:d(12),chlorine:'3',ph:'7.3'}]);
      lsSet('fountainReadings:c1:f1',[{id:'f1r',date:d(6),chlorine:'2',ph:'7.1'},{id:'f2r',date:d(13),chlorine:'3',ph:'7.2'}]);
      for(const k of Object.keys(readingsCache||{})) delete readingsCache[k]; openVisit('c1'); }"""); p.wait(1500)
    for sec, box in [('spa', 'spaRecentReadings'), ('f1', 'fountainRecentReadings')]:
        p.ev("(sec)=>showVisitSection(sec)", sec); p.wait(1200)
        keys = p.ev("(b)=>[...document.querySelectorAll('#'+b+' th[data-report-key]')].map(t=>t.dataset.reportKey)", box)
        check(sec + ': the history table has tappable days', len(keys) == 2, keys)
        p.ev("(b)=>{ const c=document.querySelector('#'+b+' th[data-report-key]'); window.__key=c.dataset.reportKey; c.click(); }", box); p.wait(1500)
        st = p.ev("()=>({view:currentViewName, open:reportOpenKey, key:window.__key, doc:!!document.querySelector('.report-doc'), none:/No report found/.test(document.getElementById('reportOutput').innerText)})")
        check(sec + ': tapping a day opens that day\u2019s report', st['view'] == 'report' and st['open'] == st['key'] and st['doc'] and not st['none'], st)
        p.ev("()=>window.dispatchEvent(new PopStateEvent('popstate'))"); p.wait(1500)
        check(sec + ': Back returns to the visit', p.ev("()=>currentViewName+'|'+currentVisitCustomerId") == 'visit|c1')
    check('no script errors', not p.errors, p.errors); p.close()


_FC_CUST = "[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1',hasPool:true}]"

def t_filter_clean_not_doubled_from_app(pw, site):
    """A filter clean added in the app calendar stays one clean when the website hears of its group before the clean itself."""
    p = app_admin(pw, site)
    app = p.ev("""async()=>{ const d=weirAddDaysISO(todayDateStr(),2); customers=%s; lsSet('customers',customers);
      acalOffice=acalOffice||{}; acalOffice.filterGroups=[]; lsSet('scheduledFilterCleans',[]); const pushed=[];
      acalPushOffice=async(k,i)=>{pushed.push(JSON.parse(JSON.stringify(i))); return true;}; acalFetchOffice=async()=>true;
      await acalAddFilterCleans(d,['c1'],'u1',true,true);
      return {date:d, group:pushed[0], cleans:lsGet('scheduledFilterCleans')}; }""" % _FC_CUST)
    check('app: one clean on the phone', len(app['cleans']) == 1, app['cleans'])
    check('no script errors (app)', not p.errors, p.errors); p.close()
    w = Page(pw, site, 'web')
    out = w.ev("""(a)=>{ customers=%s; technicians=[{id:'u1',name:'Me'}]; lsSet('scheduledFilterCleans',[]);
      filterGroups=[a.group]; lsSet('filterGroups',filterGroups); renderFilterGroups();
      const made=lsGet('scheduledFilterCleans')||[];
      lsSet('scheduledFilterCleans', made.concat(a.cleans.filter(c=>!made.some(m=>m.id===c.id)))); renderFilterGroups();
      return {made:made.map(c=>c.id), all:(lsGet('scheduledFilterCleans')||[]).map(c=>c.id)}; }""" % _FC_CUST, app)
    check('website: the group arriving first makes the same clean, not another', out['made'] == [app['cleans'][0]['id']], out)
    check('website: still one clean once the phone\u2019s arrives', len(out['all']) == 1, out)
    check('no script errors (website)', not w.errors, w.errors); w.close()


def t_filter_clean_not_doubled_from_website(pw, site):
    """A filter clean added on the website calendar stays one clean, there and on a second office computer."""
    w = Page(pw, site, 'web')
    web = w.ev("""()=>{ const d=pdAddDays(pdToday(),2); customers=%s; technicians=[{id:'u1',name:'Me'}]; lsSet('scheduledFilterCleans',[]); filterGroups=[];
      const g=fgSoloFor(d); g.customerIds.push('c1'); g.custTech={c1:'u1'}; g.finalized=true; g.scheduledAt=new Date().toISOString(); saveFilterGroups(); renderFilterGroups(); renderFilterGroups();
      const one=(lsGet('scheduledFilterCleans')||[]).map(c=>c.id);
      // taken off and put back in the same round: one again
      g.customerIds=[]; lsSet('filterGroups',filterGroups); fgSyncScheduled(); const none=(lsGet('scheduledFilterCleans')||[]).length;
      g.customerIds=['c1']; fgSyncScheduled();
      return {group:JSON.parse(JSON.stringify(g)), cleans:lsGet('scheduledFilterCleans'), one:one, none:none}; }""" % _FC_CUST)
    check('website: one clean after adding', len(web['one']) == 1, web['one'])
    check('website: off, then back on, is one clean again', web['none'] == 0 and len(web['cleans']) == 1, [web['none'], web['cleans']])
    check('no script errors', not w.errors, w.errors); w.close()
    w2 = Page(pw, site, 'web')
    out = w2.ev("""(a)=>{ customers=%s; technicians=[{id:'u1',name:'Me'}]; lsSet('scheduledFilterCleans',[]);
      filterGroups=[a.group]; lsSet('filterGroups',filterGroups); renderFilterGroups();
      const made=lsGet('scheduledFilterCleans')||[];
      lsSet('scheduledFilterCleans', made.concat(a.cleans.filter(c=>!made.some(m=>m.id===c.id)))); renderFilterGroups();
      return (lsGet('scheduledFilterCleans')||[]).map(c=>c.id); }""" % _FC_CUST, web)
    check('second computer: one clean, the same one', out == [web['cleans'][0]['id']], out)
    # a whole group sent to a route, then seen elsewhere before its cleans
    g2 = w2.ev("""()=>{ customers=[{id:'c1',name:'A',active:true,technicianId:'u1'},{id:'c2',name:'B',active:true,technicianId:'u1'}]; lsSet('scheduledFilterCleans',[]);
      const g={id:'fg_1',name:'North',date:pdAddDays(pdToday(),3),technicianId:'u1',customerIds:['c1','c2']}; filterGroups=[g]; scheduleFilterGroup(g); lsSet('filterGroups',filterGroups);
      const first=(lsGet('scheduledFilterCleans')||[]).map(c=>c.id).sort();
      lsSet('scheduledFilterCleans',[]); fgSyncScheduled();
      return {first:first, again:(lsGet('scheduledFilterCleans')||[]).map(c=>c.id).sort()}; }""")
    check('a sent group: made again elsewhere, its cleans get the same ids', len(g2['first']) == 2 and g2['first'] == g2['again'], g2)
    check('no script errors (second)', not w2.errors, w2.errors); w2.close()


def t_equipment_photo_delete_survives_sync(pw, site):
    """Equipment tab: a photo deleted (then Done pressed at once) while a sync is waiting on the server stays deleted."""
    p = app_admin(pw, site)
    p.ev("""()=>{ const px='data:image/gif;base64,R0lGODlhAQABAAAAACw=';
      const cust={id:'c1',name:'Lee, Pat',active:true,hasPool:true,technicianId:'u1',
        equipment:[{id:'e1',type:'Pump',photos:[{id:'ph1',dataUrl:px,caption:''},{id:'ph2',dataUrl:px,caption:''}]}]};
      customers=[cust]; lsSet('customers',customers);
      window.__server=JSON.parse(JSON.stringify(cust));
      window.__state=loadFieldSyncState(); syncScanCustomers(window.__state);
      const st=window.__state.customers; st.known['c1']={u:'t1',d:false,f:syncFieldHashes(cust)}; st.seen['c1']=syncFieldHashes(cust); delete st.edits['c1'];
      window.__server.notes='office note';
      window.__gate=new Promise(r=>window.__open=r);
      fieldAuthed=async(u)=>{ if(u.indexOf('select=id,updated_at')!==-1) return {ok:true,body:[{id:'c1',updated_at:'t2',deleted:false}]};
        await window.__gate; return {ok:true,body:[{id:'c1',data:window.__server,deleted:false,updated_at:'t2'}]}; };
      openVisit('c1'); }"""); p.wait(1200)
    p.ev("()=>showVisitSection('equipment')"); p.wait(500)
    p.ev("()=>{ syncScanCustomers(window.__state); window.__pull=syncPullCustomers(window.__state); }"); p.wait(200)
    p.ev("()=>openEquipmentPhotoModal(currentEquipmentItems.find(i=>i.id==='e1'))"); p.wait(300)
    p.pg.click("#equipmentPhotoModalBody button:has-text('Remove')"); p.wait(100)
    p.pg.click("#confirmOk"); p.pg.click("#equipmentPhotoModalDone")
    check('deleted and saved the moment Done is pressed', p.ev("()=>lsGet('customers')[0].equipment[0].photos.length") == 1)
    p.ev("async()=>{ window.__open(); await window.__pull; }"); p.wait(500)
    after = p.ev("()=>({saved:lsGet('customers')[0].equipment[0].photos.map(x=>x.id), shown:currentEquipmentItems[0].photos.length, note:lsGet('customers')[0].notes, pending:!!(window.__state.customers.edits['c1'])})")
    check('still deleted once the sync finishes', after['saved'] == ['ph2'] and after['shown'] == 1, after)
    check('the office\u2019s own change still comes in', after['note'] == 'office note', after)
    check('the deletion is waiting to go to the server', after['pending'], after)
    check('no script errors', not p.errors, p.errors); p.close()


def t_filter_tab_tech_menu_without_groups(pw, site):
    """Website filter clean tab: the technician menu lists every technician even with no groups."""
    w = Page(pw, site, 'web')
    r = w.ev("""()=>{ technicians=[{id:'u2',name:'Zed'},{id:'u1',name:'Amy'}]; filterGroups=[]; lsSet('filterGroups',[]); renderFilterGroups();
      const none=[...document.getElementById('filterGroupTech').options].map(o=>o.textContent);
      filterGroups=[{id:'g1',name:'North',technicianId:'u1',customerIds:[]}]; renderFilterGroups();
      document.getElementById('filterGroupTech').value='u1'; renderFilterGroups();
      const kept=document.getElementById('filterGroupTech').value;
      const some=[...document.getElementById('filterGroupTech').options].map(o=>o.textContent);
      filterGroups=[]; renderFilterGroups();
      return {none:none, some:some, kept:kept, after:document.getElementById('filterGroupTech').value, msg:document.getElementById('filterGroupList').innerText}; }""")
    want = ['All technicians', 'Amy', 'Zed', 'No technician']
    check('no groups: every technician is in the menu', r['none'] == want, r['none'])
    check('with groups: the same menu, and it keeps its choice', r['some'] == want and r['kept'] == 'u1' and r['after'] == 'u1', r)
    check('no groups: the empty message still shows', 'No groups yet' in r['msg'], r['msg'])
    check('no script errors', not w.errors, w.errors); w.close()


_FG_SEED = """()=>{ technicians=[{id:'u1',name:'Amy'}];
  customers=[{id:'c1',name:'A, A',active:true,technicianId:'u1'}]; lsSet('customers',customers);
  const g={id:'g1',name:'North',technicianId:'u1',customerIds:['c1'],custTech:{c1:'u1'},finalized:true,
    date:pdAddDays(pdToday(),2),scheduledAt:new Date().toISOString()};
  filterGroups=[g]; lsSet('filterGroups',filterGroups); renderFilterGroups();
  switchView('workcenter'); applyWorkCenterMode('filters');
  window.__clean=(lsGet('scheduledFilterCleans')||[])[0];
  return !!window.__clean; }"""


_FGF_SEED = """()=>{ technicians=[{id:'u1',name:'Amy'}];
  const filt=(t,sz)=>({id:'e_'+t,type:t,filterSize:sz});
  customers=[{id:'c1',name:'Alvarez, Maria',active:true,technicianId:'u1',
      equipment:[filt('Filter','Cart 150'),filt('Filter 2','DE 60'),filt('Filter 3','Spa 25')]},
    {id:'c2',name:'Brooks, Dale',active:true,technicianId:'u1',equipment:[filt('Filter','Cart 200')]}];
  lsSet('customers',customers); const day=pdAddDays(pdToday(),3);
  const g={id:'g1',name:'North',technicianId:'u1',customerIds:['c1','c2'],date:day};
  filterGroups=[g]; lsSet('filterGroups',filterGroups); lsSet('scheduledFilterCleans',[]);
  scheduleFilterGroup(g); saveFilterGroups();
  switchView('workcenter'); applyWorkCenterMode('filters'); openFilterGroupIds.add('g1'); renderFilterGroups();
  return day; }"""


def _fgf(w, label):
    return w.ev("(t)=>{ const l=[...document.querySelectorAll('#filterGroupList label')].find(x=>x.textContent.trim()===t); if(!l) return false; l.querySelector('input').click(); return true; }", label)


def t_group_card_filter_dropdown(pw, site):
    """A customer with several filters shows how many, opens to the list, and what is turned off goes gray and comes off the app."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_FGF_SEED); w.wait(600)
    start = w.ev("""()=>({ tog:[...document.querySelectorAll('#filterGroupList [data-fg-filters]')].map(b=>b.textContent.replace(/\\s+/g,' ').trim()),
       shown:document.querySelectorAll('#filterGroupList [data-fg-filter]').length,
       cleans:(lsGet('scheduledFilterCleans')||[]).length })""")
    check('only the customer with several filters gets the drop-down', len(start['tog']) == 1, start)
    check('it says how many filters they have', start['tog'][0].startswith('3 filters'), start)
    check('their filters stay hidden until it is opened', start['shown'] == 0, start)
    check('four filter cleans to start (three and one)', start['cleans'] == 4, start)
    w.pg.click('#filterGroupList [data-fg-filters]'); w.wait(500)
    open_now = w.ev("""()=>({ n:document.querySelectorAll('#filterGroupList [data-fg-filter]').length,
      labels:[...document.querySelectorAll('#filterGroupList label')].map(l=>l.textContent.trim()).filter(t=>/Cart 150|DE 60|Spa 25/.test(t)),
      aria:document.querySelector('#filterGroupList [data-fg-filters]').getAttribute('aria-expanded') })""")
    check('it opens to their three filters', open_now['n'] == 3 and len(open_now['labels']) == 3, open_now)
    check('the drop-down reads as open', open_now['aria'] == 'true', open_now)
    check('a filter was unticked', _fgf(w, 'DE 60')); w.wait(600)
    off = w.ev("""()=>{ const l=[...document.querySelectorAll('#filterGroupList label')].find(x=>x.textContent.trim()==='DE 60');
      const st=getComputedStyle(l);
      return {color:st.color, line:st.textDecorationLine, ticked:l.querySelector('input').checked,
        cleans:(lsGet('scheduledFilterCleans')||[]).map(c=>c.filterLabel||'only').sort(),
        pick:JSON.stringify((lsGet('filterGroups')||[])[0].filterPick||null),
        tog:document.querySelector('#filterGroupList [data-fg-filters]').textContent.replace(/\\s+/g,' ').trim(),
        still:document.querySelectorAll('#filterGroupList [data-fg-filter]').length}; }""")
    check('the one turned off is not crossed through', 'line-through' not in off['line'], off)
    check('it goes gray instead', off['color'] != 'rgb(0, 0, 0)' and off['ticked'] is False, off)
    check('its filter clean comes off the app', off['cleans'] == ['Cart 150', 'Spa 25', 'only'], off)
    check('the group remembers which are on', 'Filter 2' not in off['pick'] and 'Filter 3' in off['pick'], off)
    check('the drop-down now says 2 of 3', off['tog'].startswith('2 of 3 filters'), off)
    check('it stays open after a change', off['still'] == 3, off)
    # it sticks: scheduling again, and a sync that replaces the groups list
    w.ev("()=>{ scheduleFilterGroup(filterGroups[0]); saveFilterGroups(); filterGroups=JSON.parse(JSON.stringify(lsGet('filterGroups')||[])); renderFilterGroups(); fgSyncScheduled(); }"); w.wait(500)
    after = w.ev("()=>({cleans:(lsGet('scheduledFilterCleans')||[]).map(c=>c.filterLabel||'only').sort(), pick:JSON.stringify((lsGet('filterGroups')||[])[0].filterPick||null)})")
    check('it is still off after scheduling again and a sync', after['cleans'] == ['Cart 150', 'Spa 25', 'only'] and 'Filter 2' not in after['pick'], after)
    check('ticking it back on puts its clean back', _fgf(w, 'DE 60')); w.wait(600)
    back = w.ev("()=>(lsGet('scheduledFilterCleans')||[]).map(c=>c.filterLabel||'only').sort()")
    check('all four cleans are back', back == ['Cart 150', 'DE 60', 'Spa 25', 'only'], back)
    w.pg.click('#filterGroupList [data-fg-filters]'); w.wait(400)
    check('it closes again', w.ev("()=>document.querySelectorAll('#filterGroupList [data-fg-filter]').length") == 0)
    check('no script errors', not w.errors, w.errors); w.close()


def t_group_badge_counts_cleans(pw, site):
    """The SCHEDULED badge counts filter cleans, so a customer with three filters counts as three."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_FGF_SEED); w.wait(600)
    w.ev("()=>{ const l=lsGet('scheduledFilterCleans')||[]; const one=l.find(x=>x.filterLabel==='Cart 150'); one.status='done'; one.doneAt=new Date().toISOString(); lsSet('scheduledFilterCleans',l); renderFilterGroups(); }"); w.wait(500)
    b = w.ev("""()=>{ const el=[...document.querySelectorAll('#filterGroupList span')].find(x=>/SCHEDULED/.test(x.textContent)); return el?{t:el.textContent.replace(/\\s+/g,' ').trim(), title:el.title}:null; }""")
    check('the badge counts cleans, not customers', b and '3/4' in b['t'], b)
    check('its tooltip says filter cleans', b and 'filter clean' in (b['title'] or ''), b)
    check('no script errors', not w.errors, w.errors); w.close()


def t_calendar_filter_tick_removes_from_app(pw, site):
    """On the calendar day window, unticking a filter takes its clean off the app; a finished one stays."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    day = w.ev(_FGF_SEED); w.wait(500)
    w.ev("(d)=>{ applyWorkCenterMode('calendar'); openWorkCalendar(d); }", day); w.wait(900)
    tick = "(t)=>{ const l=[...document.querySelectorAll('[data-cal-panel] label')].find(x=>x.textContent.trim()===t); if(!l) return false; l.querySelector('input').click(); return true; }"
    check('the day window shows their filters as ticks',
          w.ev("()=>[...document.querySelectorAll('[data-cal-panel] label')].map(l=>l.textContent.trim()).filter(t=>/Cart 150|DE 60|Spa 25/.test(t)).length") == 3)
    check('a filter was unticked', w.ev(tick, 'DE 60')); w.wait(800)
    check('its filter clean comes off the app',
          w.ev("()=>(lsGet('scheduledFilterCleans')||[]).map(c=>c.filterLabel||'only').sort()") == ['Cart 150', 'Spa 25', 'only'])
    w.ev("(d)=>{ const l=lsGet('scheduledFilterCleans')||[]; const one=l.find(x=>x.filterLabel==='Cart 150'); one.status='done'; one.doneAt=new Date().toISOString(); lsSet('scheduledFilterCleans',l); openWorkCalendar(d); }", day); w.wait(800)
    w.ev(tick, 'Cart 150'); w.wait(800)
    check('a finished one is not thrown away',
          'Cart 150' in w.ev("()=>(lsGet('scheduledFilterCleans')||[]).filter(c=>c.status==='done').map(c=>c.filterLabel)"))
    check('the group and the calendar agree on what is on',
          w.ev("()=>{ const g=(lsGet('filterGroups')||[])[0]; return JSON.stringify(g.filterPick||null); }").find('Filter 2') == -1)
    check('no script errors', not w.errors, w.errors); w.close()


_REPL_SEED = """()=>{ technicians=[{id:'u1',name:'Amy Chen'},{id:'u2',name:'Rob Diaz'}];
  customers=[{id:'c1',name:'Maria Alvarez',active:true,technicianId:'u1'},
             {id:'c2',name:'Dale Brooks',active:true,technicianId:'u1'},
             {id:'c4',name:'Ed Doyle',active:true,technicianId:'u2',
               neededParts:[{id:'np1',items:['O-ring','Drain plug'],addedAt:new Date().toISOString()}]}];
  lsSet('customers',customers); const d=pdAddDays(pdToday(),-2);
  filterGroups=[{id:'g1',name:'North Loop',technicianId:'u1',customerIds:['c1','c2']}];
  lsSet('filterGroups',filterGroups);
  lsSet('scheduledFilterCleans',[
    {id:'fc1',groupId:'g1',groupName:'North Loop',customerId:'c1',technicianId:'u1',date:d,status:'done',
      doneAt:new Date().toISOString(),doneBy:'u1',doneReplacements:['Cartridges','O-ring','Air relief valve']},
    {id:'fc2',groupId:'g1',groupName:'North Loop',customerId:'c2',technicianId:'u1',date:d,status:'done',
      doneAt:new Date().toISOString(),doneBy:'u1',doneReplacements:['Clamp band']}]);
  replUndo=[]; switchView('workcenter'); applyWorkCenterMode('filters');
  updateFilterReplacementsButton(); openFilterReplacements(); }"""

_REPL_TICK = """(a)=>{ const r=[...document.querySelectorAll('[data-frow]')].find(x=>x.innerText.indexOf(a[0])!==-1);
  if(!r) return 'no row for '+a[0];
  const l=[...r.querySelectorAll('label[data-fpart]')].find(x=>x.dataset.fpart===a[1] && !x.querySelector('input').disabled);
  if(!l) return 'no '+a[1]; l.querySelector('input').click(); return 'ok'; }"""

_REPL_ROW = """(who)=>{ const r=[...document.querySelectorAll('[data-frow]')].find(x=>x.innerText.indexOf(who)!==-1);
  if(!r) return null; const b=r.querySelector('[data-fundo]');
  return {undo:b?b.textContent:null, title:b?b.title:'',
    parts:[...r.querySelectorAll('label[data-fpart]')].map(l=>l.dataset.fpart+(l.querySelector('input').checked?'*':'')) }; }"""


def t_replacements_undo_per_customer(pw, site):
    """Ticking a part puts an Undo on that customer's own line, and the part stays in view until it is used."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_REPL_SEED); w.wait(700)
    start = w.ev("()=>document.querySelectorAll('label[data-fpart]').length")
    check('nothing to undo before anything is ticked', w.ev("()=>document.querySelectorAll('[data-fundo]').length") == 0)
    check('a part was ticked', w.ev(_REPL_TICK, ['Alvarez', 'Cartridges']) == 'ok'); w.wait(800)
    r = w.ev(_REPL_ROW, 'Alvarez')
    check('an Undo appears on that customer\u2019s line', r['undo'] == 'Undo', r)
    check('it says which part it puts back', 'Cartridges' in r['title'], r)
    check('the ticked part stays in view, ticked', 'Cartridges*' in r['parts'], r)
    check('their other parts are untouched', 'O-ring' in r['parts'] and 'Air relief valve' in r['parts'], r)
    check('nobody else gets one', w.ev("()=>document.querySelectorAll('[data-fundo]').length") == 1)
    check('the other customer is unchanged', w.ev(_REPL_ROW, 'Brooks')['undo'] is None)
    check('a second part was ticked', w.ev(_REPL_TICK, ['Alvarez', 'O-ring']) == 'ok'); w.wait(800)
    check('the button counts them', w.ev(_REPL_ROW, 'Alvarez')['undo'] == 'Undo (2)')
    # putting them back
    w.ev("""()=>{ const r=[...document.querySelectorAll('[data-frow]')].find(x=>x.innerText.indexOf('Alvarez')!==-1); r.querySelector('[data-fundo]').click(); }"""); w.wait(800)
    mid = w.ev("()=>{ const f=(lsGet('scheduledFilterCleans')||[]).find(x=>x.id==='fc1'); return f.replacedItems||[]; }")
    check('one press puts back the last one only', mid == ['Cartridges'], mid)
    check('the button counts down', w.ev(_REPL_ROW, 'Alvarez')['undo'] == 'Undo')
    w.ev("""()=>{ const r=[...document.querySelectorAll('[data-frow]')].find(x=>x.innerText.indexOf('Alvarez')!==-1); r.querySelector('[data-fundo]').click(); }"""); w.wait(800)
    end = w.ev("""()=>({saved:((lsGet('scheduledFilterCleans')||[]).find(x=>x.id==='fc1').replacedItems||[]),
      parts:document.querySelectorAll('label[data-fpart]').length, buttons:document.querySelectorAll('[data-fundo]').length})""")
    check('everything is back where it started', end['saved'] == [] and end['parts'] == start and end['buttons'] == 0, end)
    check('no script errors', not w.errors, w.errors); w.close()


def t_replacements_undo_keeps_finished_row(pw, site):
    """A customer whose last part is ticked stays on the list so their Undo is still there, and it restores the whole request."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_REPL_SEED); w.wait(700)
    start = w.ev("()=>document.querySelectorAll('label[data-fpart]').length")
    w.ev(_REPL_TICK, ['Doyle', 'O-ring']); w.wait(800)
    w.ev(_REPL_TICK, ['Doyle', 'Drain plug']); w.wait(800)
    gone = w.ev("()=>JSON.stringify((((lsGet('customers')||[]).find(c=>c.id==='c4')||{}).neededParts)||[])")
    check('the office request is cleared once its last part is ticked', gone == '[]', gone)
    r = w.ev(_REPL_ROW, 'Doyle')
    check('their row is still on the list', r is not None and r['undo'] == 'Undo (2)', r)
    check('both parts show as ticked', r and sorted(r['parts']) == ['Drain plug*', 'O-ring*'], r)
    for _ in range(2):
        w.ev("""()=>{ const r=[...document.querySelectorAll('[data-frow]')].find(x=>x.innerText.indexOf('Doyle')!==-1); r.querySelector('[data-fundo]').click(); }"""); w.wait(800)
    back = w.ev("""()=>({mem:JSON.stringify((customers.find(c=>c.id==='c4').neededParts||[]).map(n=>({i:n.items,r:n.replacedItems||[]}))),
      saved:JSON.stringify((((lsGet('customers')||[]).find(c=>c.id==='c4')||{}).neededParts||[]).map(n=>({i:n.items,r:n.replacedItems||[]}))),
      parts:document.querySelectorAll('label[data-fpart]').length})""")
    want = '[{"i":["O-ring","Drain plug"],"r":[]}]'
    check('undoing brings the whole request back', back['mem'] == want, back)
    check('and it is saved that way', back['saved'] == want, back)
    check('the list is back to what it was', back['parts'] == start, back)
    check('no script errors', not w.errors, w.errors); w.close()


def t_replacements_window_lines_up(pw, site):
    """The Replacements window: tick box in its own column, space before the part, nothing clipped, and it survives filtering."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Maria Alvarez',active:true,technicianId:'u1'},
                 {id:'c2',name:'Dale Brooks',active:true,technicianId:'u1'}];
      lsSet('customers',customers); const d=pdAddDays(pdToday(),-2);
      filterGroups=[{id:'g1',name:'North Loop',technicianId:'u1',customerIds:['c1','c2']}];
      lsSet('filterGroups',filterGroups);
      lsSet('scheduledFilterCleans',[
        {id:'fc1',groupId:'g1',groupName:'North Loop',customerId:'c1',technicianId:'u1',date:d,status:'done',
          doneAt:new Date().toISOString(),doneBy:'u1',doneReplacements:['Cartridges','O-ring','Air relief valve']},
        {id:'fc2',groupId:'g1',groupName:'North Loop',customerId:'c2',technicianId:'u1',date:d,status:'done',
          doneAt:new Date().toISOString(),doneBy:'u1',doneReplacements:['O-ring']}]);
      switchView('workcenter'); applyWorkCenterMode('filters');
      updateFilterReplacementsButton(); openFilterReplacements(); }"""); w.wait(700)
    m = w.ev("""()=>{ const lab=document.querySelector('label[data-fpart]'); const cb=lab.querySelector('input'); const sp=lab.querySelector('span');
      const C=cb.getBoundingClientRect(), S=sp.getBoundingClientRect(), L=document.querySelector('[data-list]').getBoundingClientRect();
      return {display:getComputedStyle(lab).display, gap:Math.round(S.x-(C.x+C.width)),
        offCenter:Math.abs((C.y+C.height/2)-(S.y+S.height/2)), clipped:Math.round(C.x-L.x)}; }""")
    check('each part is laid out in columns', m['display'] == 'grid', m)
    check('there is real space between the box and the part', m['gap'] >= 8, m)
    check('the box and the part are centered on each other', m['offCenter'] <= 1.5, m)
    check('the box is not against the scrolling edge', m['clipped'] >= 2, m)
    xs = w.ev("()=>[...document.querySelectorAll('label[data-fpart]')].map(l=>Math.round(l.querySelector('span').getBoundingClientRect().x))")
    check('every part in a column starts at the same place', len(set(xs)) <= 2, xs)
    # the filter used to wipe the layout: this is the regression guard
    w.ev("()=>{ const s=document.querySelector('select[data-fpart]'); s.value='O-ring'; s.dispatchEvent(new Event('change')); }"); w.wait(400)
    after = w.ev("""()=>{ const l=[...document.querySelectorAll('label[data-fpart]')].filter(x=>x.style.display!=='none');
      const one=l[0], cb=one.querySelector('input'), sp=one.querySelector('span');
      return {n:l.length, display:getComputedStyle(one).display, gap:Math.round(sp.getBoundingClientRect().x-(cb.getBoundingClientRect().x+cb.getBoundingClientRect().width))}; }""")
    check('filtering by one part keeps the columns', after['display'] == 'grid' and after['gap'] >= 8, after)
    check('filtering still filters', after['n'] == 2, after)
    check('no script errors', not w.errors, w.errors); w.close()


def t_replacements_sorted_by_current_group(pw, site):
    """Replacements rows sit under the group the customer is in now; no office heading; groupless under No group."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Maria Alvarez',active:true,technicianId:'u1'},
                 {id:'c2',name:'Dale Brooks',active:true,technicianId:'u1'},
                 {id:'c3',name:'Lee Park',active:true,technicianId:'u1',
                  neededParts:[{id:'np1',items:['Pressure gauge'],addedAt:new Date().toISOString()}]},
                 {id:'c4',name:'Rosa Vega',active:true,technicianId:'u1',
                  neededParts:[{id:'np2',items:['Drain plug'],addedAt:new Date().toISOString()}]}];
      lsSet('customers',customers); const d=pdAddDays(pdToday(),-2);
      // c1 and c3 are in the group; c3's part came from the office, c1's clean was written
      // before any group existed, c4 is in no group at all
      filterGroups=[{id:'g1',name:'North Loop',technicianId:'u1',customerIds:['c1','c3']}];
      lsSet('filterGroups',filterGroups);
      lsSet('scheduledFilterCleans',[
        {id:'fc1',customerId:'c1',technicianId:'u1',date:d,status:'done',
          doneAt:new Date().toISOString(),doneBy:'u1',doneReplacements:['Cartridges']},
        {id:'fc2',groupId:'g1',groupName:'North Loop',customerId:'c2',technicianId:'u1',date:d,status:'done',
          doneAt:new Date().toISOString(),doneBy:'u1',doneReplacements:['O-ring']}]);
      switchView('workcenter'); applyWorkCenterMode('filters');
      updateFilterReplacementsButton(); openFilterReplacements(); }"""); w.wait(700)
    heads = w.ev("()=>[...document.querySelectorAll('[data-fhead]')].map(h=>h.textContent)")
    check('no office heading left', 'Added by the office' not in heads, heads)
    check('no work order heading left', 'Work orders' not in heads, heads)
    check('only the group and no-group headings', sorted(heads) == ['No group', 'North Loop'], heads)
    rows = w.ev("""()=>{ const o={}; document.querySelectorAll('[data-frow]').forEach(r=>{
        const n=r.querySelector('span').textContent; o[n]=(document.querySelector('[data-fhead="'+r.dataset.frow+'"]')||{}).textContent; });
      return o; }""")
    check('a clean written with no group follows the customer into the group',
          rows.get('Alvarez, Maria') == 'North Loop', rows)
    check('a part the office added lands in the customer\u2019s group',
          rows.get('Park, Lee') == 'North Loop', rows)
    check('a customer in no group lands under No group', rows.get('Vega, Rosa') == 'No group', rows)
    check('a customer who left the group no longer sits under it',
          rows.get('Brooks, Dale') == 'No group', rows)
    order = w.ev("""()=>[...document.querySelector('[data-list]').children]
      .filter(e=>e.dataset.fhead!==undefined).map(e=>e.textContent)""")
    check('No group is listed last', order[-1] == 'No group', order)
    opts = w.ev("()=>[...document.querySelector('select[data-fgroup]').options].map(o=>o.textContent)")
    check('the group menu matches the headings', opts == ['All groups', 'North Loop', 'No group'], opts)
    w.ev("()=>{ const s=document.querySelector('select[data-fgroup]'); s.value=[...s.options].find(o=>o.textContent==='No group').value; s.dispatchEvent(new Event('change')); }")
    w.wait(300)
    seen = w.ev("""()=>[...document.querySelectorAll('[data-frow]')].filter(r=>r.style.display!=='none')
      .map(r=>r.querySelector('span').textContent)""")
    check('filtering to No group shows only those customers', sorted(seen) == ['Brooks, Dale', 'Vega, Rosa'], seen)
    check('no script errors', not w.errors, w.errors); w.close()


_FSTYLE_SEED = """(kind)=>{
  customers=[{id:'c1',name:'Lee, Pat',active:true,
    equipment:[{id:'e1',type:'Filter',filterTypeChoice:kind}]}];
  lsSet('customers',customers);
  lsSet('equipmentChoices',{});
  editingId='c1';
  currentEquipmentItems=JSON.parse(JSON.stringify(customers[0].equipment));
  currentEquipmentTypeOptions=['Filter'];
  renderEquipmentTypeList();
  openStyleWindow('Filter'); }"""


def _fs(w):
    """What the filter style window is showing right now."""
    return w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop(); if(!o) return null;
      return {heads:[...o.querySelectorAll('[data-fm-head]')].map(h=>h.dataset.fmHead),
              picks:[...o.querySelectorAll('[data-fm-pick]')].map(b=>b.dataset.fmPick),
              count:(o.querySelector('#fmCount')||{}).textContent||'',
              brands:[...(o.querySelector('#fmBrand')||{options:[]}).options].map(x=>x.value),
              chips:(o.querySelector('#fmChips')||{}).style ? o.querySelector('#fmChips').style.display : null}; }""")


def t_filter_style_window_by_kind(pw, site):
    """A filter's Style window lists only models of its own kind, and Other gets them all."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_FSTYLE_SEED, 'Cartridge'); w.wait(700)
    c = _fs(w)
    check('the window opened', c is not None)
    check('it lists the cartridge models', len(c['picks']) > 300, len(c['picks']))
    check('and says so in the count', 'Cartridge' in c['count'], c['count'])
    check('no sand or DE model is offered',
          not any(x.startswith('Pentair Tagelus') or x.startswith('Hayward Perflex') for x in c['picks']))
    check('a cartridge model is', 'Hayward SwimClear C4030' in c['picks'])
    check('the type chips are hidden when the filter already says what it is', c['chips'] == 'none', c['chips'])
    check('the brand menu only has brands that make cartridges', 'Anthony' not in c['brands'], c['brands'][:6])
    w.ev("()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop(); o.remove(); }")
    w.ev(_FSTYLE_SEED, 'DE'); w.wait(700)
    d = _fs(w)
    check('a DE filter gets the DE models', 'Hayward Perflex EC65' in d['picks'] and len(d['picks']) == 101, len(d['picks']))
    check('regenerative DE is in with the DE models', 'Hayward RegenX regenerative' in d['picks'])
    check('no cartridge model is offered', 'Hayward SwimClear C4030' not in d['picks'])
    w.ev("()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop(); o.remove(); }")
    w.ev(_FSTYLE_SEED, 'Other'); w.wait(700)
    o = _fs(w)
    check('Other gets every model', len(o['picks']) == 599, len(o['picks']))
    check('and the type chips to narrow it', o['chips'] != 'none', o['chips'])
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_style_window_pick_and_search(pw, site):
    """Searching narrows it, and pressing a model saves brand and model on the filter."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_FSTYLE_SEED, 'Cartridge'); w.wait(700)
    w.ev("()=>{ const q=document.querySelector('#fmQ'); q.value='swimclear'; q.dispatchEvent(new Event('input')); }"); w.wait(400)
    f = _fs(w)
    check('searching narrows to that model line', len(f['picks']) == 24, len(f['picks']))
    check('it is grouped under the brand', f['heads'] == ['Hayward'], f['heads'])
    w.ev("()=>{ const q=document.querySelector('#fmQ'); q.value='hayward c4030'; q.dispatchEvent(new Event('input')); }"); w.wait(400)
    check('searching brand and model together works', _fs(w)['picks'] == ['Hayward SwimClear C4030'], _fs(w)['picks'])
    w.ev("()=>document.querySelector('[data-fm-pick=\"Hayward SwimClear C4030\"]').click()"); w.wait(500)
    check('the window closes when one is picked', w.ev("()=>document.querySelectorAll('.confirm-overlay').length") == 0)
    check('the brand and model are saved on the filter',
          w.ev("()=>currentEquipmentItems[0].filterSize") == 'Hayward SwimClear C4030')
    check('picking one does not add it to the company list',
          w.ev("()=>((lsGet('equipmentChoices')||{}).__filterSizes||[]).length") == 0)
    check('it takes the place of the Style button on the row',
          w.ev("""()=>{ const box=document.getElementById('icEquipmentList'); if(!box) return 'no list';
            const txt=box.textContent||''; const still=[...box.querySelectorAll('button')].some(b=>b.textContent.trim()==='Style');
            return (txt.indexOf('Hayward SwimClear C4030')!==-1 && !still) ? 'ok' : (still?'Style button still there':'not shown'); }""") == 'ok')
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_style_favorites(pw, site):
    """A star puts a model at the top for every customer, and only where its kind fits."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_FSTYLE_SEED, 'Cartridge'); w.wait(700)
    check('no favorites heading before anything is starred', 'Favorites' not in _fs(w)['heads'])
    w.ev("()=>document.querySelector('[data-fm-star=\"Hayward SwimClear C4030\"]').click()"); w.wait(500)
    a = _fs(w)
    check('a favorites heading appears', a['heads'][0] == 'Favorites', a['heads'][:3])
    check('the starred model is the first button', a['picks'][0] == 'Hayward SwimClear C4030', a['picks'][:2])
    check('it is also still under its own brand', a['picks'].count('Hayward SwimClear C4030') == 2, a['picks'][:3])
    check('and Hayward is still a heading', 'Hayward' in a['heads'], a['heads'][:4])
    check('the count says how many', '1 favorite' in a['count'], a['count'])
    check('it is kept for the whole company',
          w.ev("()=>((lsGet('equipmentChoices')||{}).__filterFavs||[])") == ['Hayward SwimClear C4030'])
    # a different customer's cartridge filter sees it at the top
    w.ev("()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop(); o.remove();\n"
         "  customers=[{id:'c2',name:'Vega, Rosa',active:true,equipment:[{id:'e9',type:'Filter',filterTypeChoice:'Cartridge'}]}];\n"
         "  lsSet('customers',customers); currentEquipmentItems=JSON.parse(JSON.stringify(customers[0].equipment));\n"
         "  openStyleWindow('Filter'); }"); w.wait(700)
    b = _fs(w)
    check('another customer opens on the same favorite', b['heads'][0] == 'Favorites' and b['picks'][0] == 'Hayward SwimClear C4030', b['picks'][:2])
    # a DE filter should not see a cartridge favorite
    w.ev("()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop(); o.remove();\n"
         "  currentEquipmentItems=[{id:'e9',type:'Filter',filterTypeChoice:'DE'}]; openStyleWindow('Filter'); }"); w.wait(700)
    check('a DE filter is not shown a cartridge favorite', 'Favorites' not in _fs(w)['heads'], _fs(w)['heads'][:3])
    # starring off again
    w.ev("()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop(); o.remove();\n"
         "  currentEquipmentItems=[{id:'e9',type:'Filter',filterTypeChoice:'Cartridge'}]; openStyleWindow('Filter'); }"); w.wait(700)
    w.ev("()=>document.querySelector('[data-fm-star=\"Hayward SwimClear C4030\"]').click()"); w.wait(500)
    check('pressing the star again takes it off the top', 'Favorites' not in _fs(w)['heads'], _fs(w)['heads'][:3])
    check('and clears it for the company', w.ev("()=>((lsGet('equipmentChoices')||{}).__filterFavs||[])") == [])
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_style_own_entries(pw, site):
    """A style typed in is kept for the company, sits in its own section, and can be deleted."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_FSTYLE_SEED, 'Cartridge'); w.wait(700)
    w.ev("()=>{ const i=document.querySelector('#fmOwn'); i.value='Rainbow RDC-50'; document.querySelector('#fmAdd').click(); }"); w.wait(500)
    a = _fs(w)
    check('it goes in its own section above the models', a['heads'][0] == 'Your own', a['heads'][:3])
    check('and is the first button', a['picks'][0] == 'Rainbow RDC-50', a['picks'][:2])
    check('it is kept for the company',
          w.ev("()=>((lsGet('equipmentChoices')||{}).__filterSizes||[])") == ['Rainbow RDC-50'])
    w.ev("()=>{ const i=document.querySelector('#fmOwn'); i.value='Hayward SwimClear C4030'; document.querySelector('#fmAdd').click(); }"); w.wait(400)
    check('typing in one that is already a model is refused',
          w.ev("()=>((lsGet('equipmentChoices')||{}).__filterSizes||[])") == ['Rainbow RDC-50'])
    check('a typed-in style can be starred too',
          w.ev("()=>!!document.querySelector('[data-fm-star=\"Rainbow RDC-50\"]')"))
    check('a published model has no delete ×',
          w.ev("""()=>{ const b=document.querySelector('[data-fm-pick="Hayward SwimClear C4030"]');
            return ![...b.querySelectorAll('span')].some(s=>s.textContent==='×'); }"""))
    check('a typed-in one does',
          w.ev("""()=>{ const b=document.querySelector('[data-fm-pick="Rainbow RDC-50"]');
            return [...b.querySelectorAll('span')].some(s=>s.textContent==='×'); }"""))
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_style_window_leaves_others_alone(pw, site):
    """Equipment that is not a filter keeps the plain style window it always had."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ customers=[{id:'c1',name:'Lee, Pat',active:true,equipment:[{id:'e1',type:'Heater',heaterTypeChoice:'Gas'}]}];
      lsSet('customers',customers); lsSet('equipmentChoices',{});
      currentEquipmentItems=JSON.parse(JSON.stringify(customers[0].equipment));
      openStyleWindow('Heater'); }"""); w.wait(600)
    check('a heater still gets the old window',
          w.ev("()=>!!document.querySelector('#fsGrid') && !document.querySelector('#fmList')"))
    check('with no filter models in it', w.ev("()=>document.querySelectorAll('[data-fm-pick]').length") == 0)
    check('no script errors', not w.errors, w.errors); w.close()


def t_equipment_buttons_width(pw, site):
    """Equipment buttons are the wider size, and Style matches the chosen button above it."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}#equipmentPhotosCard{display:block !important}')
    w.ev("""()=>{ customers=[{id:'c1',name:'Lee, Pat',active:true,
        equipment:[{id:'e1',type:'Filter',filterTypeChoice:'Cartridge',photos:[]},
                   {id:'e2',type:'Pump',photos:[]}]}];
      lsSet('customers',customers); lsSet('equipmentChoices',{}); editingId='c1';
      currentEquipmentItems=JSON.parse(JSON.stringify(customers[0].equipment));
      currentEquipmentTypeOptions=['Filter','Pump'];
      renderEquipmentTypeList(); }"""); w.wait(700)
    m = w.ev("""()=>{ const box=document.getElementById('icEquipmentList');
      const chosen=[...box.querySelectorAll('div')].find(d=>d.style.width==='280px' && (d.textContent||'').indexOf('Cartridge')!==-1);
      const style=[...box.querySelectorAll('button')].find(b=>b.textContent.trim()==='Style');
      const opt=[...box.querySelectorAll('button')].find(b=>b.textContent.trim()==='Other');
      return {chosen:chosen?Math.round(chosen.getBoundingClientRect().width):null,
              style:style?Math.round(style.getBoundingClientRect().width):null,
              opt:opt?Math.round(opt.getBoundingClientRect().width):null}; }""")
    check('the chosen type button is the wider size', m['chosen'] == 280, m)
    check('the Style button is just as wide as it', m['style'] == m['chosen'], m)
    check('an unchosen option button is wider too', m['opt'] and m['opt'] >= 140, m)
    # once a style is chosen the pill takes the same width
    w.ev("""()=>{ currentEquipmentItems[0].filterSize='Hayward SwimClear C4030'; renderEquipmentTypeList(); }"""); w.wait(500)
    after = w.ev("""()=>{ const box=document.getElementById('icEquipmentList');
      const pill=[...box.querySelectorAll('div')].find(d=>(d.textContent||'').indexOf('Hayward SwimClear C4030')!==-1 && d.style.width);
      const style=[...box.querySelectorAll('button')].find(b=>b.textContent.trim()==='Style');
      return {pill:pill?Math.round(pill.getBoundingClientRect().width):null, styleGone:!style}; }""")
    check('the chosen style pill is the same width', after['pill'] == 280, after)
    check('and the Style button is gone once one is set', after['styleGone'], after)
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_name_scrolls_and_centers(pw, site):
    """A filter name too wide to fit slides across, in the style window and on the equipment row, and sits centered."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}#equipmentPhotosCard{display:block !important}')
    LONG = 'Neptune-Benson / Evoqua Defender regenerative media'
    w.ev("""(long)=>{ customers=[{id:'c1',name:'Lee, Pat',active:true,
        equipment:[{id:'e1',type:'Filter',filterTypeChoice:'DE',filterSize:long,photos:[]}]}];
      lsSet('customers',customers); lsSet('equipmentChoices',{}); editingId='c1';
      currentEquipmentItems=JSON.parse(JSON.stringify(customers[0].equipment));
      currentEquipmentTypeOptions=['Filter'];
      renderEquipmentTypeList(); }""", LONG); w.wait(800)
    row = w.ev("""()=>{ const box=document.getElementById('icEquipmentList');
      const el=[...box.querySelectorAll('span')].find(x=>(x.textContent||'').indexOf('Defender regenerative')!==-1
        && x.classList.contains('marquee-inner'));
      if(!el) return {found:false};
      const host=el.parentElement;
      return {found:true, on:host.classList.contains('marquee-on'),
              align:getComputedStyle(host).textAlign,
              wider: el.scrollWidth > host.clientWidth,
              shift:host.style.getPropertyValue('--marquee-shift')}; }""")
    check('the long name is wrapped for scrolling on the equipment row', row['found'], row)
    check('it is wider than its button', row.get('wider'), row)
    check('so it scrolls', row.get('on') and row.get('shift', '').startswith('-'), row)
    check('and it is centered in the button', row.get('align') == 'center', row)
    # a short one must not scroll
    w.ev("()=>{ currentEquipmentItems[0].filterSize='Jandy CS100'; renderEquipmentTypeList(); }"); w.wait(600)
    short = w.ev("""()=>{ const box=document.getElementById('icEquipmentList');
      const el=[...box.querySelectorAll('.marquee-inner')].find(x=>(x.textContent||'').indexOf('CS100')!==-1);
      return el ? el.parentElement.classList.contains('marquee-on') : 'missing'; }""")
    check('a short name does not scroll', short is False, short)
    # the same in the style window
    w.ev("()=>{ currentEquipmentItems[0].filterSize=''; renderEquipmentTypeList(); openStyleWindow('Filter'); }"); w.wait(900)
    w.ev("()=>{ const q=document.querySelector('#fmQ'); q.value='defender regenerative'; q.dispatchEvent(new Event('input')); }"); w.wait(700)
    win = w.ev("""()=>{ const b=document.querySelector('[data-fm-pick]'); if(!b) return {found:false};
      const host=[...b.children].find(c=>c.classList && c.classList.contains('marquee-on'))
        || [...b.children].find(c=>c.querySelector && c.querySelector('.marquee-inner'));
      if(!host) return {found:false};
      const names=[...b.children].map(c=>c.tagName+':'+Math.round(c.getBoundingClientRect().width));
      const bb=b.getBoundingClientRect(), hb=host.getBoundingClientRect();
      return {found:true, on:host.classList.contains('marquee-on'), align:getComputedStyle(host).textAlign,
              kids:names, leftGap:Math.round(hb.left-bb.left), rightGap:Math.round(bb.right-hb.right)}; }""")
    check('the window wraps the long name too', win['found'], win)
    check('it scrolls there as well', win.get('on'), win)
    check('it is centered there', win.get('align') == 'center', win)
    check('the space either side of the name is equal, so it really is centered',
          win.get('found') and abs(win['leftGap'] - win['rightGap']) <= 2, win)
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_style_recent(pw, site):
    """The ten most recently chosen filter styles sit above Favorites, newest first, and can be starred."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}#equipmentPhotosCard{display:block !important}')
    w.ev(_FSTYLE_SEED, 'Cartridge'); w.wait(700)
    check('no Recent heading before anything has been chosen', 'Recent' not in _fs(w)['heads'])
    # choose three, one at a time; the window closes each time so reopen it
    for name in ['Hayward SwimClear C4030', 'Pentair Predator 100', 'Waterway Pro-Clean 150']:
        w.ev("(n)=>{ const b=document.querySelector('[data-fm-pick=\"'+n+'\"]'); b.click(); }", name); w.wait(400)
        w.ev("()=>openStyleWindow('Filter')"); w.wait(600)
    a = _fs(w)
    check('Recent is the first heading, above Favorites', a['heads'][0] == 'Recent', a['heads'][:3])
    check('newest first', a['picks'][:3] == ['Waterway Pro-Clean 150', 'Pentair Predator 100', 'Hayward SwimClear C4030'], a['picks'][:4])
    check('the count is right', w.ev("()=>((lsGet('equipmentChoices')||{}).__filterRecent||[]).length") == 3)
    check('it is kept for the whole company',
          w.ev("()=>((lsGet('equipmentChoices')||{}).__filterRecent||[])")[0] == 'Waterway Pro-Clean 150')
    check('each one is still under its own brand too', a['picks'].count('Hayward SwimClear C4030') == 2, a['picks'][:6])
    # choosing one again moves it to the front rather than repeating it
    w.ev("()=>{ const b=document.querySelector('[data-fm-pick=\"Hayward SwimClear C4030\"]'); b.click(); }"); w.wait(400)
    w.ev("()=>openStyleWindow('Filter')"); w.wait(600)
    again = w.ev("()=>((lsGet('equipmentChoices')||{}).__filterRecent||[])")
    check('picking one again moves it to the front, no duplicate',
          again == ['Hayward SwimClear C4030', 'Waterway Pro-Clean 150', 'Pentair Predator 100'], again)
    # a recent one can be starred from where it sits
    w.ev("()=>{ const b=[...document.querySelectorAll('[data-fm-star]')][0]; b.click(); }"); w.wait(500)
    starred = w.ev("()=>((lsGet('equipmentChoices')||{}).__filterFavs||[])")
    check('a recent one can be starred', starred == ['Hayward SwimClear C4030'], starred)
    b = _fs(w)
    check('and it then shows under Recent and Favorites both',
          b['heads'][:2] == ['Recent', 'Favorites'] and b['picks'].count('Hayward SwimClear C4030') == 3, b['picks'][:6])
    # it never grows past ten
    w.ev("""()=>{ const s=lsGet('equipmentChoices')||{};
      s.__filterRecent=['Pentair Predator 50','Pentair Predator 75','Pentair Predator 100','Pentair Predator 150',
        'Pentair Predator 200','Pentair Quantum 240','Pentair Quantum 320','Pentair Quantum 420','Pentair Quantum 520',
        'Pentair Commander 100'];
      lsSet('equipmentChoices',s); const o=[...document.querySelectorAll('.confirm-overlay')].pop(); o.remove();
      openStyleWindow('Filter'); }"""); w.wait(700)
    w.ev("()=>{ const b=document.querySelector('[data-fm-pick=\"Hayward SwimClear C4030\"]'); b.click(); }"); w.wait(500)
    cap = w.ev("()=>((lsGet('equipmentChoices')||{}).__filterRecent||[])")
    check('it stops at ten', len(cap) == 10, len(cap))
    check('the newest is in and the oldest dropped off',
          cap[0] == 'Hayward SwimClear C4030' and 'Pentair Commander 100' not in cap, cap)
    # a DE filter is not shown cartridge recents
    w.ev("()=>{ currentEquipmentItems=[{id:'e9',type:'Filter',filterTypeChoice:'DE',photos:[]}]; openStyleWindow('Filter'); }"); w.wait(700)
    check('a DE filter is not shown cartridge recents', 'Recent' not in _fs(w)['heads'], _fs(w)['heads'][:3])
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_email_editor_buttons_fixed(pw, site):
    """Save, Reset to default and Cancel stay at the bottom of the email window while it scrolls."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Lee, Pat',active:true,email:'p@e.com',technicianId:'u1'}];
      lsSet('customers',customers);
      filterGroups=[{id:'g1',name:'North Loop',technicianId:'u1',customerIds:['c1']}];
      lsSet('filterGroups',filterGroups);
      switchView('workcenter'); applyWorkCenterMode('filters'); }"""); w.wait(600)
    w.ev("()=>openFilterEmailEditor()"); w.wait(800)
    before = w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const card=o.firstElementChild;
      const row=card.querySelector('.btn-row');
      const sc=[...card.children].find(c=>c!==row);
      return {rowBottom:Math.round(row.getBoundingClientRect().bottom),
              cardBottom:Math.round(card.getBoundingClientRect().bottom),
              rowIsLast: card.lastElementChild===row,
              scrollable: sc && sc.scrollHeight > sc.clientHeight + 1,
              cardOverflow:getComputedStyle(card).overflowY,
              scrollTop0: sc ? sc.scrollTop : null,
              btns:[...row.querySelectorAll('button')].map(b=>b.textContent.trim())}; }""")
    check('the three buttons are there', before['btns'] == ['Save', 'Reset to default', 'Cancel'], before['btns'])
    check('the button row is the last thing in the card', before['rowIsLast'], before)
    check('the card itself no longer scrolls', before['cardOverflow'] == 'hidden', before)
    check('the part above the buttons does', before['scrollable'], before)
    check('the buttons sit at the bottom edge of the card',
          abs(before['rowBottom'] - before['cardBottom']) <= 22, before)
    # scroll the window right down and the buttons must not have moved
    w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const card=o.firstElementChild; const row=card.querySelector('.btn-row');
      const sc=[...card.children].find(c=>c!==row); sc.scrollTop = sc.scrollHeight; }"""); w.wait(400)
    after = w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const card=o.firstElementChild; const row=card.querySelector('.btn-row');
      const sc=[...card.children].find(c=>c!==row);
      return {rowBottom:Math.round(row.getBoundingClientRect().bottom),
              rowTop:Math.round(row.getBoundingClientRect().top),
              scrolled: sc.scrollTop > 10}; }""")
    check('the window really scrolled', after['scrolled'], after)
    check('the buttons did not move with it', after['rowBottom'] == before['rowBottom'], (before, after))
    check('and they are still on screen', after['rowTop'] < w.ev("()=>window.innerHeight"), after)
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_clean_alert_does_not_repeat(pw, site):
    """The "not scheduled yet" alert raises once, once more a week on, and never comes back from a status change."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    def seed(day_offset, records):
        w.ev("""([off,recs])=>{ technicians=[{id:'u1',name:'Amy'}];
          customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1'},
                     {id:'c2',name:'Vega, Rosa',active:true,technicianId:'u1'}];
          lsSet('customers',customers);
          const d=pdAddDays(pdToday(),off);
          filterGroups=[{id:'g1',name:'North',technicianId:'u1',customerIds:['c1','c2'],date:d}];
          lsSet('filterGroups',filterGroups);
          lsSet('scheduledFilterCleans', recs.map((r,i)=>({id:'fc'+i,groupId:'g1',customerId:r.cid,
            date:d,status:r.status,doneAt:r.status==='done'?new Date().toISOString():null})));
          lsSet('alertsSeen',{}); lsSet('alertsGone',{}); lsSet('alertsArrived',{}); }""", [day_offset, records])
        w.wait(300)
        return w.ev("()=>collectAlerts().filter(a=>a.remind==='filters').map(a=>a.id)")
    ids = seed(2, [])
    check('an unscheduled group coming up raises one alert', ids == ['remfc:g1:' + w.ev("()=>pdAddDays(pdToday(),2)")], ids)
    ids = seed(-2, [])
    check('two days past it is still just the one', len([i for i in ids if i.startswith('remfc:')]) == 1, ids)
    check('and no week-later one yet', not any(i.startswith('remfcwk:') for i in ids), ids)
    ids = seed(-7, [])
    check('a week past it raises the follow-up', any(i.startswith('remfcwk:') for i in ids), ids)
    check('and that is the last one', len(ids) == 2, ids)
    ids = seed(-20, [])
    check('nothing further is added later on', len(ids) == 2, ids)
    # the real complaint: a group that was scheduled must never be called unscheduled
    ids = seed(-5, [{'cid': 'c1', 'status': 'done'}, {'cid': 'c2', 'status': 'done'}])
    check('a group whose cleans were all done raises no "not scheduled" alert',
          not any(i.startswith('remfc:') or i.startswith('remfcwk:') for i in ids), ids)
    # now change a customer's status, which used to resurrect the old alert
    w.ev("()=>{ customers.push({id:'c3',name:'Brooks, Dale',active:true,technicianId:'u1'});\n"
         "  filterGroups[0].customerIds.push('c3'); lsSet('customers',customers); lsSet('filterGroups',filterGroups); }"); w.wait(300)
    after = w.ev("()=>collectAlerts().filter(a=>a.remind==='filters').map(a=>a.id)")
    check('adding a customer to a finished group does not resurrect it',
          not any(i.startswith('remfc:') or i.startswith('remfcwk:') for i in after), after)
    # a group put on the calendar but not finished is still not "unscheduled"
    ids = seed(-5, [{'cid': 'c1', 'status': 'scheduled'}, {'cid': 'c2', 'status': 'done'}])
    check('a scheduled but unfinished group is not called unscheduled',
          not any(i.startswith('remfc:') or i.startswith('remfcwk:') for i in ids), ids)
    check('but it still gets the day-after not-done alert', any(i.startswith('remfcmiss:') for i in ids), ids)
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_group_row_shows_paused(pw, site):
    """A group row says how many of its customers are paused."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1'},
                 {id:'c2',name:'Vega, Rosa',active:true,technicianId:'u1'},
                 {id:'c3',name:'Brooks, Dale',active:true,technicianId:'u1'}];
      lsSet('customers',customers);
      filterGroups=[{id:'g1',name:'North',technicianId:'u1',customerIds:['c1','c2','c3']},
                    {id:'g2',name:'South',technicianId:'u1',customerIds:['c1','c2']}];
      lsSet('filterGroups',filterGroups);
      switchView('workcenter'); applyWorkCenterMode('filters'); renderFilterGroups(); }"""); w.wait(700)
    def subs():
        return w.ev("""()=>[...document.querySelectorAll('#filterGroupList div')]
          .map(d=>(d.textContent||'').trim()).filter(t=>/customer.*Amy Chen/.test(t) && t.length<60)""")
    a = subs()
    check('with nobody paused the row says nothing about it', all('paused' not in t for t in a), a)
    w.ev("()=>{ filterGroups[0].pausedIds=['c2']; saveFilterGroups(); renderFilterGroups(); }"); w.wait(500)
    b = subs()
    check('one paused is counted on that row', any('3 customers · 1 paused · Amy Chen' in t for t in b), b)
    check('the other group is left alone', any(t.startswith('2 customers · Amy Chen') for t in b), b)
    w.ev("()=>{ filterGroups[0].pausedIds=['c2','c3']; saveFilterGroups(); renderFilterGroups(); }"); w.wait(500)
    c = subs()
    check('two paused reads as plural', any('3 customers · 2 paused · Amy Chen' in t for t in c), c)
    check('the total still counts everyone in the group', any(t.startswith('3 customers') for t in c), c)
    w.ev("()=>{ filterGroups[0].pausedIds=[]; saveFilterGroups(); renderFilterGroups(); }"); w.wait(500)
    check('unpausing takes it off again', all('paused' not in t for t in subs()), subs())
    check('no script errors', not w.errors, w.errors); w.close()


def t_email_history_one_row_open(pw, site):
    """Only one customer's emails are open at a time, and changing page closes everything."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ const now=new Date();
      const ym=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
      const iso=now.toISOString();
      customers=[]; emailHistRows=[];
      for(let i=1;i<=14;i++){
        customers.push({id:'c'+i,name:'Name'+String(i).padStart(2,'0')+', A',active:true,email:'c'+i+'@e.com'});
        emailHistRows.push({id:'e'+i, customer_id:'c'+i, to_address:'c'+i+'@e.com', subject:'Service report',
          kind:'report', sent_at:iso, delivered_at:iso});
      }
      lsSet('customers',customers);
      emailHistMonthValue=ym; emailHistLoadedFor=ym; emailHistError='';
      emailHistTerm=''; emailHistKindValue=''; emailHistStatusValue=''; emailHistPage=1;
      openEmailHistKeys.clear();
      switchView('history'); renderEmailHistory(); }"""); w.wait(700)
    heads = w.ev("()=>document.querySelectorAll('#emailHistList .cust-row').length")
    check('a page of customers is listed', heads == 10, heads)
    w.ev("()=>document.querySelectorAll('#emailHistList .cust-row')[0].click()"); w.wait(400)
    check('one opens', w.ev("()=>openEmailHistKeys.size") == 1)
    w.ev("()=>document.querySelectorAll('#emailHistList .cust-row')[1].click()"); w.wait(400)
    n = w.ev("()=>openEmailHistKeys.size")
    check('opening a second closes the first', n == 1, n)
    check('and it is the one just pressed', w.ev("()=>[...openEmailHistKeys][0]") == 'c:c2', w.ev("()=>[...openEmailHistKeys][0]"))
    check('only one list of emails is on screen',
          w.ev("()=>document.querySelectorAll('#emailHistList .cust-row').length") == 10)
    w.ev("()=>document.querySelectorAll('#emailHistList .cust-row')[1].click()"); w.wait(400)
    check('pressing the open one closes it', w.ev("()=>openEmailHistKeys.size") == 0)
    # changing page closes whatever was open
    w.ev("()=>document.querySelectorAll('#emailHistList .cust-row')[2].click()"); w.wait(400)
    check('something is open before turning the page', w.ev("()=>openEmailHistKeys.size") == 1)
    w.ev("""()=>{ const b=[...document.querySelectorAll('[data-email-hist-page]')]
      .find(x=>x.dataset.emailHistPage==='2'); b.click(); }"""); w.wait(500)
    check('the page changed', w.ev("()=>emailHistPage") == 2)
    check('and nothing is left open', w.ev("()=>openEmailHistKeys.size") == 0)
    check('no script errors', not w.errors, w.errors); w.close()


def t_american_spelling_in_templates(pw, site):
    """No British spellings in the shipped email templates, and a saved copy with the old one is updated."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    BRIT = ['favour', 'colour', 'behaviour', 'centre', 'organis', 'recognis', 'customis', 'authoris',
            'analys', 'cancelled', 'labelled', 'licence', 'defence', 'offence', 'practis', 'programme',
            'whilst', 'amongst', 'judgement', 'acknowledgement', 'enrolment', 'fulfilment', 'instalment']
    w.ev("()=>{ lsSet('broadcastTemplates', null); }"); w.wait(200)
    text = w.ev("""()=>loadBroadcastTemplates().map(t=>t.name+' '+t.subject+' '+t.body).join(' ').toLowerCase()""")
    bad = [b for b in BRIT if b in text]
    check('the shipped templates read as American English', bad == [], bad)
    check('the storm one says favor', 'a quick favor for your pool' in text, text[:120])
    # a saved copy carrying the old spelling, untouched by the business, is brought up to date
    w.ev("""()=>{ const shipped = DEFAULT_BROADCAST_TEMPLATES.find(t=>t.id==='bt_storm');
      const old = OLD_BROADCAST_DEFAULTS.filter(t=>t.id==='bt_storm').pop();
      lsSet('broadcastTemplates', [Object.assign({}, shipped, {subject: old.subject, body: old.body})]); }"""); w.wait(300)
    up = w.ev("()=>loadBroadcastTemplates()[0].subject")
    check('a saved copy nobody edited picks up the new spelling', 'favor for your pool' in up and 'favour' not in up, up)
    # one the business edited is left exactly as it is
    w.ev("""()=>{ lsSet('broadcastTemplates', [{id:'bt_storm',category:'Weather',name:'Storm warning',
      subject:'Our own storm note', body:'We wrote this ourselves.'}]); }"""); w.wait(300)
    mine = w.ev("()=>loadBroadcastTemplates()[0]")
    check('a template the business wrote is left alone',
          mine['subject'] == 'Our own storm note' and mine['body'] == 'We wrote this ourselves.', mine)
    check('no script errors', not w.errors, w.errors); w.close()


_WCAL_SEED = """(iso)=>{ technicians=[{id:'u1',name:'Amy Chen'}];
  customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1',address:'1 Main St'}];
  lsSet('customers',customers);
  lsSet('scheduledWorkOrders',[]); lsSet('tasks',[]); lsSet('workOrderCounter',41);
  switchView('workcenter'); applyWorkCenterMode('calendar'); }"""


def t_calendar_work_order_window(pw, site):
    """New work order: bin for a line, the number on the title line, and the buttons pinned to the bottom."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_WCAL_SEED); w.wait(600)
    w.ev("()=>wcalOpenForm('Work Order', pdToday(), null, null)"); w.wait(900)
    head = w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const h=o.querySelector('h3'); const kids=[...h.children];
      const hb=h.getBoundingClientRect();
      return {text:kids.map(k=>k.textContent.trim()),
              sameLine: kids.length===2 && Math.abs(kids[0].getBoundingClientRect().top-kids[1].getBoundingClientRect().top)<=6,
              numAtRight: kids.length===2 && Math.abs(kids[1].getBoundingClientRect().right-hb.right)<=2}; }""")
    check('the heading says New work order', head['text'][0] == 'New work order', head)
    check('the number it will get is beside it', head['text'][1] == '#0042', head)
    check('on the same line', head['sameLine'], head)
    check('over at the far right', head['numAtRight'], head)
    dup = w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const n=o.querySelectorAll('*'); let hits=0;
      n.forEach(e=>{ if(e.children.length===0 && /#\\d{3,}/.test(e.textContent||'')
        && getComputedStyle(e).display!=='none' && e.getBoundingClientRect().width>0) hits++; });
      const own=document.getElementById('wcQuoteNumber');
      return {hits, ownHidden: !own || getComputedStyle(own).display==='none'}; }""")
    check('the number is shown once, not twice', dup['hits'] == 1, dup)
    check('the form\u2019s own copy is out of the way', dup['ownHidden'], dup)
    # the bin on a line item
    w.ev("()=>{ const b=document.getElementById('btnAddLineItem'); if(b) b.click(); }"); w.wait(400)
    rem = w.ev("""()=>{ const r=document.querySelector('#wcLineItems .fountain-remove');
      if(!r) return null;
      return {bin: !!r.querySelector('svg.weir-bin'), text: r.textContent.trim(), label: r.getAttribute('aria-label')}; }""")
    check('a line item has a remove control', rem is not None, rem)
    check('it is the shared bin, not an ×', rem and rem['bin'] and rem['text'] == '', rem)
    check('and it says what it does', rem and 'Remove' in (rem['label'] or ''), rem)
    # buttons pinned
    pinned = w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const panel=o.firstElementChild;
      const row=[...panel.children].find(c=>c.classList && c.classList.contains('btn-row'));
      if(!row) return null;
      const sc=[...panel.children].find(c=>getComputedStyle(c).overflowY==='auto');
      return {rowIsLast: panel.lastElementChild===row,
              panelOverflow: getComputedStyle(panel).overflowY,
              hasScroller: !!sc,
              rowBottom: Math.round(row.getBoundingClientRect().bottom),
              panelBottom: Math.round(panel.getBoundingClientRect().bottom)}; }""")
    check('the button row sits outside the scrolling part', pinned and pinned['rowIsLast'], pinned)
    check('the window itself no longer scrolls', pinned and pinned['panelOverflow'] == 'hidden', pinned)
    check('the form between them does', pinned and pinned['hasScroller'], pinned)
    check('the buttons are at the bottom of the window',
          pinned and abs(pinned['rowBottom'] - pinned['panelBottom']) <= 22, pinned)
    w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const panel=o.firstElementChild;
      const sc=[...panel.children].find(c=>getComputedStyle(c).overflowY==='auto');
      sc.scrollTop = sc.scrollHeight; }"""); w.wait(400)
    moved = w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const panel=o.firstElementChild;
      const row=[...panel.children].find(c=>c.classList && c.classList.contains('btn-row'));
      return Math.round(row.getBoundingClientRect().bottom); }""")
    check('scrolling the form does not move them', moved == pinned['rowBottom'], (pinned, moved))
    # closing puts the form back the way it was
    w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      [...o.querySelectorAll('button')].find(b=>b.textContent.trim()==='Cancel').click(); }"""); w.wait(500)
    back = w.ev("""()=>{ const card=document.getElementById('wcQuotesSection');
      const btn=document.getElementById('btnSendWorkOrder');
      return {inCard: !!(card && btn && card.contains(btn)), overlays: document.querySelectorAll('.confirm-overlay').length}; }""")
    check('the window closed', back['overlays'] == 0, back)
    check('and the buttons went back into the form', back['inCard'], back)
    check('no script errors', not w.errors, w.errors); w.close()


def t_calendar_day_window_text_scrolls(pw, site):
    """A job description too long for its column slides across in the day window."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    LONG = 'Replace cartridge filter housing, backwash valve, pressure gauge and all unions'
    w.ev("""(long)=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1',address:'1 Main St'}];
      lsSet('customers',customers);
      const d=pdToday();
      lsSet('scheduledWorkOrders',[{id:'w1',date:d,customerId:'c1',technicianId:'u1',title:long,
        workOrderNumber:7,lineItems:[{description:long,qty:1,price:100}],status:'scheduled'}]);
      lsSet('tasks',[]);
      switchView('workcenter'); applyWorkCenterMode('calendar'); openWorkCalendar(d); }""", LONG); w.wait(1200)
    r = w.ev("""()=>{ const p=[...document.querySelectorAll('.pd-scroll-name')]
        .filter(e=>(e.textContent||'').indexOf('backwash valve')!==-1);
      if(!p.length) return {found:false};
      const host=p[0].classList.contains('marquee-on')?p[0]:p[0].closest('.marquee-on')||p[0];
      const inner=host.querySelector('.marquee-inner');
      return {found:true, on:host.classList.contains('marquee-on'),
              clipped:getComputedStyle(host).textOverflow,
              wider: inner ? inner.scrollWidth > host.clientWidth : null,
              shift: host.style.getPropertyValue('--marquee-shift')}; }""")
    check('the long description is in the day window', r['found'], r)
    check('it is wider than its column', r.get('wider'), r)
    check('so it scrolls', r.get('on') and str(r.get('shift', '')).startswith('-'), r)
    check('it is not cut with dots instead', r.get('clipped') != 'ellipsis', r)
    check('no script errors', not w.errors, w.errors); w.close()


def t_line_item_takes_new_product_price(pw, site):
    """A price typed into Add a product or service lands on the line item it was opened from."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1'}];
      lsSet('customers',customers); lsSet('productsServices',[]);
      switchView('workcenter'); applyWorkCenterMode('quotes');
      currentLineItems=[{description:'',qty:1,price:''}]; renderLineItems(); }"""); w.wait(700)
    w.ev("""()=>{ const d=document.querySelector('#wcLineItems input');
      d.value='Cartridge element'; d.dispatchEvent(new Event('input',{bubbles:true})); }"""); w.wait(400)
    check('the add-to-products button is offered', w.ev("()=>!!document.querySelector('.line-add-ps')"))
    w.ev("()=>document.querySelector('.line-add-ps').click()"); w.wait(700)
    check('the product window opened', w.ev("()=>!!document.getElementById('psSave')"))
    w.ev("""()=>{ const p=[...document.querySelectorAll('.confirm-overlay input')]
        .find(i=>/price/i.test(i.placeholder||'') || /price/i.test((i.closest('.field')||{}).textContent||''));
      if(p){ p.value='148.50'; p.dispatchEvent(new Event('input',{bubbles:true})); }
      return !!p; }"""); w.wait(300)
    w.ev("()=>document.getElementById('psSave').click()"); w.wait(700)
    got = w.ev("()=>({price: currentLineItems[0].price, shown: (document.querySelectorAll('#wcLineItems input')[2]||{}).value})")
    check('the price goes onto the line', str(got['price']) == '148.50', got)
    check('and is showing in the price box', str(got['shown']) == '148.50', got)
    total = w.ev("()=>document.getElementById('wcTotal').textContent")
    check('the total picked it up', '148.50' in total, total)
    check('no script errors', not w.errors, w.errors); w.close()


def t_calendar_windows_use_bins(pw, site):
    """Every control that removes something in a calendar job window is the bin, and the close stays an x."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1',address:'1 Main St'},
                 {id:'c2',name:'Vega, Rosa',active:true,technicianId:'u1',address:'2 Oak Ave'}];
      lsSet('customers',customers); const d=pdToday();
      lsSet('scheduledWorkOrders',[{id:'w1',date:d,customerId:'c1',technicianId:'u1',title:'Pump swap',
        workOrderNumber:7,lineItems:[{description:'Pump',qty:1,price:400}],status:'scheduled',
        extraWork:[{description:'Union',qty:2}]}]);
      lsSet('tasks',[]);
      switchView('workcenter'); applyWorkCenterMode('calendar'); openWorkCalendar(d); }"""); w.wait(1200)
    day = w.ev("""()=>{ const p=[...document.querySelectorAll('.confirm-overlay')].pop() || document;
      const tag=p.querySelector('.pd-xtag-x');
      const close=[...document.querySelectorAll('button')].find(b=>(b.getAttribute('aria-label')||'')==='Close'
        && b.getBoundingClientRect().width>0);
      const drawn = close ? (close.dataset.xDrawn || '') : '';
      return {tagBin: !!(tag && tag.querySelector('svg.weir-bin')), tagText: tag ? tag.textContent.trim() : null,
              closeIsX: !!close && drawn !== 'bin' && !close.querySelector('svg.weir-bin')}; }""")
    check('an extra item on a job carries the bin', day['tagBin'], day)
    check('with no × text left on it', day['tagText'] == '', day)
    check('but the window’s own close stays an ×', day['closeIsX'], day)
    # the New task window's customer chips
    w.ev("()=>{ document.querySelectorAll('.confirm-overlay').forEach(o=>o.remove()); wcalOpenForm('Task', pdToday(), null, null); }"); w.wait(900)
    w.ev("()=>{ taskPicked.clear(); taskPicked.add('c1'); taskPicked.add('c2'); renderTaskChips(); }"); w.wait(400)
    chips = w.ev("""()=>{ const o=[...document.querySelectorAll('.confirm-overlay')].pop();
      const btns=[...o.querySelectorAll('span button')].filter(b=>/off this task/.test(b.title||''));
      return {n:btns.length, bins:btns.filter(b=>b.querySelector('svg.weir-bin')).length,
              text:btns.map(b=>b.textContent.trim()).join('')}; }""")
    check('both customer chips on a task have a remove control', chips['n'] == 2, chips)
    check('and both are bins with no ×', chips['bins'] == 2 and chips['text'] == '', chips)
    check('no script errors', not w.errors, w.errors); w.close()


def t_report_sits_below_its_row(pw, site):
    """The opened report and its buttons are spaced off the row by the same gap the rows use."""
    p = Page(pw, site, 'app'); p.ev("currentUser={id:'u1',name:'Amy',isAdmin:true}")
    p.ev("""()=>{ deviceSet('session',{access_token:'t',refresh_token:'r'});
      const d=todayDateStr(); const iso=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
      customers=[{id:'c1',name:'Lee, Pat',address:'1 Main St',email:'p@e.com',active:true,hasPool:true}];
      lsSet('customers',customers);
      lsSet('scheduledWorkOrders',[1,2,3].map(i=>({id:'w'+i,status:'done',date:iso(-(i-1)*6),customerId:'c1',
        technicianId:'u1',title:'Pump swap '+i,workOrderNumber:i,
        lineItems:[{description:'Pump',qty:1,price:420}],
        doneAt:new Date(Date.now()-(i-1)*6*864e5).toISOString(),doneBy:'u1'})));
      lsSet('tasks',[]); switchView('report'); setReportMode('reports');
      const sel=document.getElementById('reportCustomerSelect');
      if(sel){ sel.value='c1'; sel.dispatchEvent(new Event('change')); } }"""); p.wait(700)
    p.ev("()=>{ const r=document.querySelector('#reportRows [data-report-key]'); if(r) r.click(); }"); p.wait(1100)
    m = p.ev("""()=>{ const out=document.getElementById('reportOutput'), acts=document.getElementById('reportActions');
      const rows=[...document.querySelectorAll('#reportRows [data-report-key]')];
      const r0=rows[0].getBoundingClientRect(), r1=rows[1] ? rows[1].getBoundingClientRect() : null;
      const o=out.getBoundingClientRect(), a=acts.getBoundingClientRect();
      return {rowToReport:Math.round(o.top-r0.bottom), reportToButtons:Math.round(a.top-o.bottom),
              buttonsToNextRow:r1?Math.round(r1.top-a.bottom):null}; }""")
    check('the report is 8px below the row it opened from', m['rowToReport'] == 8, m)
    check('its buttons are 8px below the report', m['reportToButtons'] == 8, m)
    check('matching the gap already under the buttons', m['buttonsToNextRow'] == 8, m)
    # nothing added when no report is open
    p.ev("()=>{ const b=document.getElementById('btnBackFromReport'); if(b) b.click(); }"); p.wait(600)
    closed = p.ev("""()=>{ const out=document.getElementById('reportOutput');
      return {empty: out.innerHTML.trim()==='', h: Math.round(out.getBoundingClientRect().height)}; }""")
    check('an empty report box takes up no room', (not closed['empty']) or closed['h'] == 0, closed)
    check('no script errors', not p.errors, p.errors); p.close()


def t_add_to_products_sits_below_line(pw, site):
    """The Add to Products & Services bubble is under the line, not on top of what was typed."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1'}];
      lsSet('customers',customers);
      productsServices=[{name:'Chlorine tablets',price:'42.00'}];
      lsSet('productsServices',productsServices);
      switchView('workcenter'); applyWorkCenterMode('quotes');
      currentLineItems=[{description:'',qty:1,price:''}]; renderLineItems(); }"""); w.wait(700)
    check('nothing shows before a name is typed',
          w.ev("()=>{ const b=document.querySelector('.line-add-ps'); return !b || getComputedStyle(b).display==='none'; }"))
    w.ev("""()=>{ const d=document.querySelector('#wcLineItems input');
      d.value='Pressure gauge'; d.dispatchEvent(new Event('input',{bubbles:true})); }"""); w.wait(500)
    g = w.ev("""()=>{ const b=document.querySelector('.line-add-ps');
      const d=document.querySelector('#wcLineItems input');
      const q=document.querySelectorAll('#wcLineItems input')[1];
      const bb=b.getBoundingClientRect(), db=d.getBoundingClientRect(), qb=q.getBoundingClientRect();
      const over=(x,y)=>!(x.right<=y.left||x.left>=y.right||x.bottom<=y.top||x.top>=y.bottom);
      return {shown:getComputedStyle(b).display!=='none', pos:getComputedStyle(b).position,
              below: Math.round(bb.top-db.bottom), overName:over(bb,db), overQty:over(bb,qb),
              leftAligned: Math.abs(bb.left-db.left)<=2,
              pad: d.style.paddingRight || '',
              bg: getComputedStyle(b).backgroundColor}; }""")
    check('the bubble appears', g['shown'], g)
    check('it is below the description box', g['below'] >= 0 and g['below'] < 20, g)
    check('it no longer sits on top of the name', not g['overName'], g)
    check('nor over the quantity', not g['overQty'], g)
    check('it lines up under the box', g['leftAligned'], g)
    check('the box is not padded to make room any more', g['pad'] == '', g)
    check('the bubble keeps its pale teal', g['bg'] not in ('rgba(0, 0, 0, 0)', 'transparent'), g)
    w.ev("""()=>{ const d=document.querySelector('#wcLineItems input');
      d.value='Chlorine tablets'; d.dispatchEvent(new Event('input',{bubbles:true})); }"""); w.wait(400)
    check('it hides again for something already in Products & Services',
          w.ev("()=>getComputedStyle(document.querySelector('.line-add-ps')).display") == 'none')
    check('no script errors', not w.errors, w.errors); w.close()


def t_extra_work_suggestions(pw, site):
    """Extra work has its own suggestion list with prices, not the browser's datalist."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'}];
      customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1'}];
      lsSet('customers',customers);
      productsServices=[{name:'Filter cartridge replacement',price:'145.00'},
        {name:'Filter o-ring',price:'12.50'},{name:'Filter clean',price:'95.00'},
        {name:'Pump basket',price:'34.00'},{name:'Tile brushing',price:''},
        {name:'Chlorine tabs',price:'20.00',category:'chemicals'}];
      lsSet('productsServices',productsServices);
      switchView('workcenter'); applyWorkCenterMode('calendar');
      pdOpenExtraWork({id:'w1',extraWork:[{description:'Pump basket',qty:1,price:'34.00'}]}, 'Lee, Pat', ()=>{}); }"""); w.wait(800)
    check('the browser datalist is gone', w.ev("()=>!document.getElementById('pdExtraSuggestions')"))
    check('and the box is not bound to one', w.ev("()=>!document.querySelector('[data-new]').getAttribute('list')"))
    w.ev("()=>{ const i=document.querySelector('[data-new]'); i.focus(); i.dispatchEvent(new Event('focus')); }"); w.wait(400)
    open_all = w.ev("""()=>{ const s=document.querySelector('[data-sug]');
      return {shown:getComputedStyle(s).display!=='none',
              names:[...s.children].map(c=>c.dataset.sugItem)}; }""")
    check('it opens on focus with what is available', open_all['shown'], open_all)
    check('a chemical is left out', 'Chlorine tabs' not in open_all['names'], open_all)
    check('something already on the job is left out', 'Pump basket' not in open_all['names'], open_all)
    w.ev("""()=>{ const i=document.querySelector('[data-new]');
      i.value='filter'; i.dispatchEvent(new Event('input',{bubbles:true})); }"""); w.wait(400)
    f = w.ev("""()=>{ const s=document.querySelector('[data-sug]');
      return {rows:[...s.children].map(c=>({name:c.dataset.sugItem, text:c.textContent}))}; }""")
    names = [r['name'] for r in f['rows']]
    check('typing narrows it to the matches', names == ['Filter cartridge replacement', 'Filter clean', 'Filter o-ring'], names)
    check('each row shows its price', all('$' in r['text'] for r in f['rows']), f['rows'])
    check('the price is the real one', '$145' in f['rows'][0]['text'], f['rows'][0])
    # one with no price says so
    w.ev("""()=>{ const i=document.querySelector('[data-new]');
      i.value='tile'; i.dispatchEvent(new Event('input',{bubbles:true})); }"""); w.wait(400)
    check('one with no price set says No price',
          'No price' in w.ev("()=>document.querySelector('[data-sug]').textContent"))
    # arrow keys and Enter
    w.ev("""()=>{ const i=document.querySelector('[data-new]');
      i.value='filter'; i.dispatchEvent(new Event('input',{bubbles:true})); }"""); w.wait(400)
    w.pg.keyboard.press('ArrowDown'); w.wait(200)
    w.pg.keyboard.press('ArrowDown'); w.wait(200)
    w.pg.keyboard.press('Enter'); w.wait(300)
    check('arrow keys and Enter pick one',
          w.ev("()=>document.querySelector('[data-new]').value") == 'Filter clean')
    check('and the list closes', w.ev("()=>getComputedStyle(document.querySelector('[data-sug]')).display") == 'none')
    # clicking one, then Add, puts it on the job
    w.ev("""()=>{ const i=document.querySelector('[data-new]');
      i.value=''; i.dispatchEvent(new Event('input',{bubbles:true})); i.focus(); }"""); w.wait(400)
    w.ev("""()=>{ const o=[...document.querySelectorAll('[data-sug] > div')]
        .find(c=>c.dataset.sugItem==='Filter o-ring');
      o.dispatchEvent(new MouseEvent('mousedown',{bubbles:true})); }"""); w.wait(300)
    check('clicking one fills the box', w.ev("()=>document.querySelector('[data-new]').value") == 'Filter o-ring')
    w.ev("()=>document.querySelector('[data-add]').click()"); w.wait(400)
    check('Add puts it on the job',
          'Filter o-ring' in w.ev("()=>[...document.querySelectorAll('.confirm-box [data-list] span')].map(s=>s.textContent).join('|')"))
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_clean_day_technician(pw, site):
    """Adding a filter clean from the calendar lets each customer's technician be changed, starting on their own."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy Chen'},{id:'u2',name:'Rob Diaz'}];
      customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'u1'},
                 {id:'c2',name:'Vega, Rosa',active:true,technicianId:'u2'},
                 {id:'c3',name:'Brooks, Dale',active:true,technicianId:''}];
      lsSet('customers',customers); filterGroups=[]; lsSet('filterGroups',filterGroups);
      lsSet('scheduledFilterCleans',[]);
      switchView('workcenter'); applyWorkCenterMode('calendar');
      fcPickCustomersForDay(pdToday(), ()=>{ saveFilterGroups(); }); }"""); w.wait(900)
    start = w.ev("""()=>[...document.querySelectorAll('[data-row-tech]')]
      .map(s=>({id:s.dataset.rowTech, val:s.value, n:s.options.length}))""")
    check('every row has a technician menu', len(start) == 3, start)
    check('each starts on that customer’s own',
          {r['id']: r['val'] for r in start} == {'c1': 'u1', 'c2': 'u2', 'c3': ''}, start)
    check('the menu lists No technician plus both of them', start[0]['n'] == 3, start)
    # changing one ticks that customer
    w.ev("""()=>{ const s=document.querySelector('[data-row-tech="c1"]');
      s.value='u2'; s.dispatchEvent(new Event('change',{bubbles:true})); }"""); w.wait(400)
    check('changing a technician ticks that customer',
          w.ev("()=>document.querySelector('[data-row-tech=\"c1\"]').closest('label').querySelector('input').checked"))
    # tick a second, left on its own technician
    w.ev("""()=>{ const rows=[...document.querySelectorAll('[data-row-tech]')];
      const r=rows.find(x=>x.dataset.rowTech==='c2').closest('label').querySelector('input');
      if(!r.checked) r.click(); }"""); w.wait(300)
    w.ev("()=>document.querySelector('.confirm-box [data-go]').click()"); w.wait(700)
    saved = w.ev("""()=>{ const g=(lsGet('filterGroups')||[]).find(x=>x && x.solo);
      return g ? {ids:(g.customerIds||[]).slice().sort(), tech:g.custTech||{}} : null; }""")
    check('both went onto the day', saved and saved['ids'] == ['c1', 'c2'], saved)
    check('the one moved to another technician is recorded',
          saved and saved['tech'].get('c1') == 'u2', saved)
    check('the one left alone records nothing, so it follows the customer',
          saved and 'c2' not in saved['tech'], saved)
    check('and the app agrees on who does it',
          w.ev("""()=>{ const g=(lsGet('filterGroups')||[]).find(x=>x && x.solo);
            return [fgCustTech(g,'c1'), fgCustTech(g,'c2')]; }""") == ['u2', 'u2'])
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_group_schedule_goes_to_calendar(pw, site):
    """Pressing Schedule and picking a day puts the group on the calendar, not in the not-in-a-group list."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev("""()=>{ technicians=[{id:'u1',name:'Amy'}];
      customers=[{id:'c1',name:'A, A',active:true,technicianId:'u1'},{id:'c2',name:'B, B',active:true,technicianId:'u1'}];
      lsSet('customers',customers);
      filterGroups=[{id:'g1',name:'North',technicianId:'u1',customerIds:['c1','c2']}];
      lsSet('filterGroups',filterGroups); lsSet('scheduledFilterCleans',[]);
      switchView('workcenter'); applyWorkCenterMode('filters'); renderFilterGroups(); }"""); w.wait(500)
    w.pg.click('.fg-head button:has-text("Schedule")'); w.wait(400)
    # a sync arrives while the day picker is open and replaces the groups list
    w.ev("()=>{ filterGroups = JSON.parse(JSON.stringify(lsGet('filterGroups')||[])); }")
    w.pg.click('[title^="Put North on"]'); w.wait(600)
    r = w.ev("""()=>{ const cl=lsGet('scheduledFilterCleans')||[]; const g=(lsGet('filterGroups')||[])[0];
      return {n:cl.length, date:g.date||'', fin:!!g.finalized, stray:strayFilterCleans().length,
              onCal:cl.length?pdDayJobs(cl[0].date).FC.length:0, badge:!!document.querySelector('[aria-label="Remove this group from the schedule"]')}; }""")
    check('two filter cleans were made', r['n'] == 2, r)
    check('the group keeps its day and its SCHEDULED mark', r['date'] and r['fin'] and r['badge'], r)
    check('they are on the calendar that day', r['onCal'] == 2, r)
    check('none are listed as not in a group', r['stray'] == 0, r)
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_group_unschedule_sticks(pw, site):
    """Taking a group off the schedule works first time, even while a sync is waiting on the server."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    check('a clean was scheduled to start with', w.ev(_FG_SEED)); w.wait(400)
    w.ev("""()=>{ window.__state={}; const r=syncRecordState(window.__state);
      const key=syncRecordKey('filter_clean', window.__clean.id);
      r.known[key]={u:'t1',d:false,f:syncFieldHashes(window.__clean)}; r.seen[key]=syncFieldHashes(window.__clean);
      window.__gate=new Promise(res=>window.__open=res);
      const rows=[{kind:'filter_clean',id:window.__clean.id,data:window.__clean,deleted:false,updated_at:'t2'}];
      let n=0; syncCall=async()=>{ await window.__gate; n++; return {ok:true, body:n===1?rows:[]}; };
      window.__sync=syncRecords(window.__state,'co'); }"""); w.wait(200)
    w.pg.hover('.fg-head span[title*="still to do"]'); w.wait(200)   # the \u00d7 only shows then
    w.pg.click('[aria-label="Remove this group from the schedule"]'); w.wait(200)
    w.pg.click('#confirmOk'); w.wait(300)
    now = w.ev("()=>({cleans:(lsGet('scheduledFilterCleans')||[]).length, fin:filterGroups[0].finalized, date:filterGroups[0].date})")
    check('off the schedule the moment Remove is pressed', now['cleans'] == 0 and not now['fin'] and now['date'] == '', now)
    w.ev("async()=>{ window.__open(); await window.__sync; }"); w.wait(500)
    w.ev("()=>renderFilterGroups()"); w.wait(300)
    after = w.ev("()=>({cleans:(lsGet('scheduledFilterCleans')||[]).length, badge:!!document.querySelector('[aria-label=\"Remove this group from the schedule\"]')})")
    check('still off once the sync finishes', after['cleans'] == 0 and not after['badge'], after)
    check('no script errors', not w.errors, w.errors); w.close()


def t_filter_group_row_does_not_blink(pw, site):
    """The group list is not rebuilt under the pointer, so a hovered row's highlight stays solid."""
    w = Page(pw, site, 'web')
    w.pg.add_style_tag(content='#loginScreen{display:none !important}')
    w.ev(_FG_SEED); w.wait(400)
    w.ev("()=>{ window.__n=0; const o=renderFilterGroups; renderFilterGroups=function(){window.__n++; return o.apply(this,arguments);}; }")
    box = w.pg.query_selector('.fg-head').bounding_box()
    w.pg.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2); w.wait(200)
    lit = w.ev("()=>getComputedStyle(document.querySelector('.fg-head')).backgroundColor")
    w.ev("()=>{ for(let i=0;i<4;i++) syncOfficeListArrived('job'); }"); w.wait(1500)
    check('no redraw while the pointer is over a group', w.ev("()=>window.__n") == 0)
    check('the row is still the same element, still lit', w.ev("(l)=>getComputedStyle(document.querySelector('.fg-head')).backgroundColor===l", lit), lit)
    w.pg.mouse.move(5, 5); w.wait(900)
    check('the redraw happens once the pointer leaves', w.ev("()=>window.__n") >= 1)
    check('no script errors', not w.errors, w.errors); w.close()


def t_move_window_quick_buttons(pw, site):
    """The Move window's three buttons are Today, Tomorrow and Next week, counted from today and showing their dates."""
    p = app_admin(pw, site); info = p.ev(_RF_APP_SEED, 'none'); p.wait(500)   # the drain is 3 days away
    p.ev("()=>document.querySelector('#acalDay button[title=\"Move to another day\"]').click()"); p.wait(300)
    chips = p.ev("""()=>[...document.querySelectorAll('.confirm-box [data-chips] button')].map(b=>({t:b.innerText.replace(/\\s+/g,' ').trim(), iso:b.dataset.iso}))""")
    t = info['today']
    want = [('Today', t), ('Tomorrow', p.ev("(t)=>weirAddDaysISO(t,1)", t)), ('Next week', p.ev("(t)=>weirAddDaysISO(t,7)", t))]
    check('app: the buttons are Today, Tomorrow, Next week', [c['t'].split(' ')[0] + (' week' if c['t'].startswith('Next') else '') for c in chips] == [w[0] for w in want], chips)
    check('app: counted from today, not from the job\'s day', [c['iso'] for c in chips] == [w[1] for w in want], [chips, want])
    check('app: each button shows its date', all(any(ch.isdigit() for ch in c['t']) for c in chips), chips)
    p.ev("()=>document.querySelectorAll('.confirm-box [data-chips] button')[0].click()"); p.wait(150)
    got = p.ev("()=>document.querySelector('.confirm-box [data-date]').value")
    check('app: pressing Today puts today in the date box', got == t, got)
    p.ev("()=>document.querySelectorAll('.confirm-box [data-chips] button')[2].click()"); p.wait(150)
    got = p.ev("()=>document.querySelector('.confirm-box [data-date]').value")
    check('app: pressing Next week puts 7 days from today in the date box', got == want[2][1], got)
    p.close()
    w = Page(pw, site, 'web')
    wi = w.ev("""()=>{ const d=pdToday(); customers=[{id:'c1',name:'Lee, Pat',active:true,technicianId:'t1'}];
      lsSet('drainCalendar',[{id:'e1',customerId:'c1',date:pdAddDays(d,3),pushed:{pool:'r1'}}]);
      lsSet('scheduledPoolDrains',[{id:'r1',customerId:'c1',date:pdAddDays(d,3),calendarId:'e1',bodyKey:'pool',status:'scheduled',technicianId:'t1'}]);
      tasks=[]; saveTasks(); twJobReschedule({key:'pool drain:r1',kind:'pool drain',customerId:'c1'}, customers[0]); return {today:d}; }"""); w.wait(400)
    wc = w.ev("""()=>[...document.querySelectorAll('.confirm-box [data-chips] button')].map(b=>({t:b.innerText.replace(/\\s+/g,' ').trim(), iso:b.dataset.iso}))""")
    wt = wi['today']
    check('website: Today, Tomorrow, Next week from today', [c['iso'] for c in wc] == [wt, w.ev("(t)=>pdAddDays(t,1)", wt), w.ev("(t)=>pdAddDays(t,7)", wt)] and [c['t'].split(' ')[0] for c in wc] == ['Today', 'Tomorrow', 'Next'], wc)
    check('website: each button shows its date', all(any(ch.isdigit() for ch in c['t']) for c in wc), wc)
    w.ev("()=>document.querySelectorAll('.confirm-box [data-chips] button')[0].click()"); w.wait(150)
    check('website: pressing Today puts today in the date box', w.ev("()=>document.querySelector('.confirm-box [data-date]').value") == wt)
    check('no script errors', not w.errors and not p.errors, [w.errors, p.errors]); w.close()


def t_refill_gap_rules_agree(pw, site):
    """The app's set number of days after the drain is the same rule the website uses."""
    p = Page(pw, site, 'web')
    bad = p.ev("""()=>{ const out=[]; for(const e of [null,{},{cleanDays:2},{cleanDays:0},{cleanDays:99},{cleanDays:'x'}]) for(const c of [null,{},{drainCleanDays:3},{drainCleanDays:0},{drainCleanDays:45},{drainCleanDays:'2'}])
        if(weirRefillGap(e,c)!==pdEntryCleanDays(e,c)) out.push([e,c,weirRefillGap(e,c),pdEntryCleanDays(e,c)]); return out; }""")
    check('app and website agree on the set days after the drain', not bad, bad); p.close()


def t_web_drain_move_asks_refill_day(pw, site):
    """Website: Today's Route and the calendar ask the Clean & refill day when moving a drain."""
    p = Page(pw, site, 'web')
    info = p.ev("""()=>{
      const d=pdToday(); const dr=pdAddDays(d,3), rf=pdAddDays(d,4);
      customers=[{id:'c1',name:'Lee, Pat',active:true,drainOvernight:true,drainCleanDays:1,technicianId:'t1'}];
      lsSet('drainCalendar',[{id:'e1',customerId:'c1',date:dr,pushed:{pool:'r1'}}]);
      lsSet('scheduledPoolDrains',[{id:'r1',customerId:'c1',date:dr,calendarId:'e1',bodyKey:'pool',status:'scheduled',technicianId:'t1'}]);
      tasks=[{id:'task_refill_e1',title:'Clean & refill',date:rf,customerIds:['c1'],refillOf:'e1',done:false,technicianId:'t1'}]; saveTasks();
      twJobReschedule({key:'pool drain:r1',kind:'pool drain',customerId:'c1'}, customers[0]);
      return {dr:dr, rf:rf}; }"""); p.wait(400)
    q = p.ev("()=>{ const q=document.querySelector('.confirm-box [data-refill-q]'); return q?{text:q.innerText,date:q.querySelector('input').value}:null }")
    check('website (Today\'s Route): the window asks for the Clean & refill day', q is not None and 'Clean & refill day' in q['text'], q)
    want = p.ev("(i)=>pdAddDays(pdAddDays(i.dr,1),1)", info)
    check('website: it starts on the set number of days after the drain\'s new day', q and q['date'] == want, [q and q['date'], want])
    mine = p.ev("(i)=>pdAddDays(i.dr,8)", info)
    p.ev("""(v)=>{ const i=document.querySelector('.confirm-box [data-refill-date]'); i.value=v; i.dispatchEvent(new Event('input',{bubbles:true})); }""", mine); p.wait(150)
    p.ev("()=>document.querySelector('.confirm-box [data-go]').click()"); p.wait(500)
    r = p.ev("()=>({task:tasks.find(t=>t.id==='task_refill_e1').date, cal:pdCal().find(e=>e.id==='e1').date})")
    check('website: the Clean & refill is on the day I picked', r['task'] == mine, r)
    check('website: the drain moved', r['cal'] == p.ev("(i)=>pdAddDays(i.dr,1)", info), r)
    check('website: no script errors', not p.errors, p.errors); p.close()


def t_web_calendar_drain_move_asks_refill_day(pw, site):
    """Website calendar day window: the drain's Move button asks the Clean & refill day, and the refill follows the pick."""
    p = Page(pw, site, 'web')
    info = p.ev("""()=>{
      const d=pdToday(); const dr=pdAddDays(d,3), rf=pdAddDays(d,4);
      customers=[{id:'c1',name:'Lee, Pat',active:true,drainOvernight:true,drainCleanDays:1,technicianId:'t1'}];
      lsSet('drainCalendar',[{id:'e1',customerId:'c1',date:dr,pushed:{pool:'r1'}}]);
      lsSet('scheduledPoolDrains',[{id:'r1',customerId:'c1',date:dr,calendarId:'e1',bodyKey:'pool',status:'scheduled',technicianId:'t1'}]);
      tasks=[{id:'task_refill_e1',title:'Clean & refill',date:rf,customerIds:['c1'],refillOf:'e1',done:false,technicianId:'t1'}]; saveTasks();
      openWorkCalendar(dr);
      return {dr:dr, rf:rf}; }"""); p.wait(600)
    n = p.ev("()=>document.querySelectorAll('[data-cal-panel] .cal-move-btn').length")
    check('the calendar day window shows the drain\'s Move button', n >= 1, n)
    p.ev("()=>document.querySelector('[data-cal-panel] .cal-move-btn').click()"); p.wait(300)
    q = p.ev("()=>{ const q=document.querySelector('.confirm-box [data-refill-q]'); return q?{text:q.innerText,date:q.querySelector('input').value}:null }")
    check('website calendar: the Move window asks the Clean & refill day', q is not None and 'Clean & refill day' in q['text'], q)
    mine = p.ev("(i)=>pdAddDays(i.dr,9)", info)
    p.ev("""(v)=>{ const i=document.querySelector('.confirm-box [data-refill-date]'); i.value=v; i.dispatchEvent(new Event('input',{bubbles:true})); }""", mine); p.wait(150)
    p.ev("()=>document.querySelector('.confirm-box [data-go]').click()"); p.wait(500)
    r = p.ev("()=>({task:tasks.find(t=>t.id==='task_refill_e1').date, cal:pdCal().find(e=>e.id==='e1').date})")
    check('website calendar: the Clean & refill is on the day I picked', r['task'] == mine, r)
    check('website calendar: the drain moved', r['cal'] == p.ev("(i)=>pdAddDays(i.dr,1)", info), r)
    check('website: no script errors', not p.errors, p.errors); p.close()


# ---------------------------------------------------------------- runner

ROOT = ['']


def header(name, fn):
    return '\n' + name + ' -- ' + ((fn.__doc__ or '').strip().split('\n')[0])


def run_serial(tests, folder):
    """The tests one after another, in this process. --jobs 1, and what each worker does."""
    site = Site(folder)
    try:
        with sync_playwright() as pw:
            for name, fn in tests:
                CURRENT[0] = name
                print(header(name, fn), flush=True)
                try:
                    fn(pw, site)
                except Exception as e:
                    check('test ran to the end', False, ''.join(traceback.format_exception_only(type(e), e)).strip())
            close_browser()
    finally:
        site.close()


def run_parallel(tests, a):
    """The same tests, several processes at once, each running run_serial on its own share.

    A worker is this same file with --only and --jobs 1, so the tests themselves run
    through exactly the code they always have. Results come back as JSON and are printed
    in test order, so the output can be compared with a one-at-a-time run line for line.
    """
    jobs = max(1, min(a.jobs, len(tests)))
    shares = [[] for _ in range(jobs)]
    for i, (name, _) in enumerate(tests):
        shares[i % jobs].append(name)        # round-robin, so the long tests spread out
    out_dir = tempfile.mkdtemp(prefix='weirtest_out_')
    running = []
    for i, names in enumerate(shares):
        out = os.path.join(out_dir, 'worker%d.json' % i)
        cmd = [sys.executable, os.path.abspath(__file__), '--dir', a.dir, '--jobs', '1',
               '--only', ','.join(names), '--json', out]
        running.append((subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True), out, names))
    got = []
    for proc, out, names in running:
        try:
            chatter = proc.communicate(timeout=WORKER_LIMIT_S)[0] or ''
        except subprocess.TimeoutExpired:
            proc.kill()
            chatter = proc.communicate()[0] or ''
            got.append(('(workers)', 'every test finished in time', False,
                        'one worker was still going after %d minutes: %s' % (WORKER_LIMIT_S // 60, ', '.join(names))))
        if os.path.exists(out):
            try:
                got += [tuple(r) for r in json.load(open(out, encoding='utf-8'))]
                continue
            except Exception as e:
                chatter += '\n' + str(e)
        got.append(('(workers)', 'every worker reported back', False,
                    'nothing came back from the worker running %s. Its last words: %s'
                    % (', '.join(names), chatter.strip()[-400:])))
    shutil.rmtree(out_dir, ignore_errors=True)
    by_test = {}
    for t, n, ok, d in got:
        by_test.setdefault(t, []).append((n, ok, d))
    for name, fn in tests:
        print(header(name, fn))
        for n, ok, d in by_test.pop(name, []):
            print(('  PASS  ' if ok else '  FAIL  ') + n + ('' if ok else '   <- ' + str(d)[:300]))
    for t in list(by_test):                   # anything a worker reported that is not a test
        print('\n' + t)
        for n, ok, d in by_test.pop(t):
            print(('  PASS  ' if ok else '  FAIL  ') + n + ('' if ok else '   <- ' + str(d)[:300]))
    RESULTS.extend(got)


WORKER_LIMIT_S = 1800


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', default=os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    ap.add_argument('-k', default='', help='only run tests whose name contains this')
    ap.add_argument('--jobs', type=int, default=4, help='how many to run at once (1 = one at a time)')
    ap.add_argument('--only', default='', help=argparse.SUPPRESS)   # a worker\'s own share
    ap.add_argument('--json', default='', help=argparse.SUPPRESS)   # where a worker writes its results
    a = ap.parse_args(); ROOT[0] = a.dir
    for f in ('app.html', 'customer-intake.html', 'weir-shared.js'):
        if not os.path.exists(os.path.join(a.dir, f)):
            sys.exit('Cannot find %s in %s (use --dir)' % (f, a.dir))
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith('t_') and callable(f) and a.k in n]
    if a.only:
        mine = set(a.only.split(','))
        missing = sorted(mine - {n for n, _ in tests})
        tests = [(n, f) for n, f in tests if n in mine]
        CURRENT[0] = '(workers)'
        for n in missing:
            check('there is a test called %s' % n, False, 'it was given to a worker but is not here')
    if not tests and not a.only:
        sys.exit('No tests match %r' % a.k)

    if a.jobs > 1 and not a.only and len(tests) > 1:
        run_parallel(tests, a)
    else:
        run_serial(tests, a.dir)

    bad = [r for r in RESULTS if not r[2]]
    if a.json:
        with open(a.json, 'w', encoding='utf-8') as fh:
            json.dump([list(r) for r in RESULTS], fh)
    else:
        print('\n' + '=' * 60)
        print('%d checks, %d passed, %d FAILED' % (len(RESULTS), len(RESULTS) - len(bad), len(bad)))
        for t, n, ok, d in bad:
            print('  FAILED  [%s] %s  %s' % (t, n, d))
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    main()
