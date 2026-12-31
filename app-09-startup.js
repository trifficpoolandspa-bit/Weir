// app-09-startup.js
// Part 8 of 8 of the phone app's code. Start-up code: sets things up, using the functions from the files above.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.



// ================== WHICH SERVER THIS COPY TALKS TO ==================
// The only two lines that change between one company's copy and another's.
// Both come from Supabase: Project Settings > API. The key is the publishable
// one, safe to have in a file anyone can read; it grants nothing on its own.
// ---------- Which server this copy talks to ----------
// Decided by where the app is served from, so the same file works in both
// repositories. Nothing to edit when a tested file moves to beta or back:
// copy it across as it is.
//
// Both keys are public ones, already readable by anyone who views the page.
// What keeps a company's data private is the row rules on the server, not the
// key being secret.
// Dec 13: a phone can end up with the new start-up file next to an old or missing voice file (a deploy that
// landed in two goes, or a stale copy kept by the offline cache). Then the voice functions are missing and the app
// throws. Once per session this throws the stored copies away and loads everything fresh from the server.
if(typeof vjBarTap !== 'function'){
  try{
    window.__weirSkew = true;
    if(!sessionStorage.getItem('weirHeal')){
      sessionStorage.setItem('weirHeal', String(Date.now()));
      (async ()=>{
        try{
          if(window.caches){ const ks = await caches.keys(); for(const k of ks) await caches.delete(k); }
          if(navigator.serviceWorker){ const rs = await navigator.serviceWorker.getRegistrations(); for(const r of rs) await r.unregister(); }
        }catch(e){}
        location.reload();
      })();
    }
  }catch(e){}
}

const WEIR_SERVERS = {
  'weir-beta': {url: 'https://mjjgvpejbibybhsmrdno.supabase.co',
                key: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1qamd2cGVqYmlieWJoc21yZG5vIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTAwOTIyNzgsImV4cCI6MjEwNTY2ODI3OH0.fC627DhuydW81Bie_abdlWTZ-FykNHZUMVd9RrFJSJg'},
  'live':      {url: 'https://myxxahrlmzvrbcmopwyo.supabase.co',
                key: 'sb_publishable_32m_kcK3pQpClCGAvAAogg_Ut9RBFS1'}
};



const WEIR_SERVER = weirServerHere();
const WEIR_SERVER_URL = WEIR_SERVER.url;
const WEIR_SERVER_KEY = WEIR_SERVER.key;

// Everything this copy saves on the device is kept under its own name. The
// browser shares storage across a whole domain, so without this the beta site
// would open holding the real company's customers — and push them to the beta
// server on the first sync.
const WEIR_STORE = (WEIR_SERVER === WEIR_SERVERS.live) ? '' : 'beta-';
// =====================================================================


// ---------- Error reporting ----------
// A tester who says "it froze" gives you nothing to work with. This catches
// anything that would otherwise fail silently and shows exactly what broke,
// with a button to copy the details. Kept deliberately dependency-free and
// early in the file, so it works even if the rest of the script dies.
const APP_VERSION = 'app-2026-09-27';
const ERROR_LOG_KEY = 'weir:errorLog';
const ERROR_LOG_MAX = 20;





let errorBannerUp = false;





window.addEventListener('error', (e)=>{
  // Failed images and scripts fire here too, and are not worth a banner
  if(e && e.target && e.target !== window && e.target.tagName) return;
  if(isBrowserInjectedError(e && e.message, e && e.filename)) return;
  const entry = recordError('Error', e.message, e.filename, e.lineno, e.colno,
    e.error && e.error.stack);
  showErrorBanner(entry);
});

window.addEventListener('unhandledrejection', (e)=>{
  const reason = e && e.reason;
  if(isBrowserInjectedError(reason && reason.message || reason, '')) return;
  const entry = recordError('Unhandled promise',
    (reason && reason.message) || reason || 'A background task failed',
    '', '', '', reason && reason.stack);
  showErrorBanner(entry);
});




weirRenameStoredKeys();

const STORAGE_PREFIX = 'weir:' + WEIR_STORE;



document.addEventListener('change', (e)=>{
  const el = e.target;
  if(!el || el.tagName !== 'INPUT') return;
  if(el.type !== 'number' && el.type !== 'text') return;
  const fixed = padLeadingZero(el.value);
  if(fixed !== el.value){
    el.value = fixed;
    // Let anything watching this field (dosage rules, quick buttons) react
    el.dispatchEvent(new Event('input', {bubbles:true}));
  }
}, true);

document.addEventListener('blur', (e)=>{
  const el = e.target;
  if(!el || el.tagName !== 'INPUT') return;
  if(el.type !== 'number' && el.type !== 'text') return;
  const fixed = padLeadingZero(el.value);
  if(fixed !== el.value){
    el.value = fixed;
    el.dispatchEvent(new Event('input', {bubbles:true}));
  }
}, true);

let stepBarPressedAt = 0;
let backGuardArmed = false;
let reportOpenedFrom = null;
const PHOTO_KEEP_VISITS = 4;
let storageWarningShown = false;
const DEFAULT_CHEM_CONFIG = {
  pool: {
    chemicals: [
      {key:'chlorine', label:'Free chlorine', unit:'ppm'},
      {key:'ph', label:'pH level', unit:''},
      {key:'alkalinity', label:'Total alkalinity', unit:'ppm'},
      {key:'cya', label:'Cyanuric acid', unit:'ppm'},
      {key:'tds', label:'TDS', unit:'ppm'}
    ],
    dosages: [
      {key:'tabs', label:'Chlorine tabs', unit:'count'},
      {key:'acid', label:'Acid', unit:'gal'},
      {key:'shock', label:'Shock', unit:'lbs'},
      {key:'soda', label:'Sodium bicarbonate', unit:'lbs'},
      {key:'algaecide', label:'Algaecide', unit:'oz'},
      {key:'phosphate', label:'Phosphate remover', unit:'oz'}
    ]
  },
  spa: {
    chemicals: [
      {key:'chlorine', label:'Free chlorine', unit:'ppm'},
      {key:'ph', label:'pH level', unit:''},
      {key:'alkalinity', label:'Total alkalinity', unit:'ppm'},
      {key:'cya', label:'Cyanuric acid', unit:'ppm'},
      {key:'tds', label:'TDS', unit:'ppm'}
    ],
    dosages: [
      {key:'tabs', label:'Chlorine tabs', unit:'count'},
      {key:'acid', label:'Acid', unit:'gal'},
      {key:'shock', label:'Shock', unit:'lbs'},
      {key:'soda', label:'Sodium bicarbonate', unit:'lbs'},
      {key:'algaecide', label:'Algaecide', unit:'oz'},
      {key:'phosphate', label:'Phosphate remover', unit:'oz'}
    ]
  },
  fountain: {
    chemicals: [
      {key:'chlorine', label:'Free chlorine', unit:'ppm'},
      {key:'ph', label:'pH level', unit:''},
      {key:'alkalinity', label:'Total alkalinity', unit:'ppm'},
      {key:'cya', label:'Cyanuric acid', unit:'ppm'},
      {key:'tds', label:'TDS', unit:'ppm'}
    ],
    dosages: [
      {key:'tabs', label:'Chlorine tabs', unit:'count'},
      {key:'acid', label:'Acid', unit:'gal'},
      {key:'shock', label:'Shock', unit:'lbs'},
      {key:'soda', label:'Sodium bicarbonate', unit:'lbs'},
      {key:'algaecide', label:'Algaecide', unit:'oz'},
      {key:'phosphate', label:'Phosphate remover', unit:'oz'}
    ]
  }
};


// ---------- Quick button colours ----------
// A button is either a plain number (default blue) or {v: value, c: colourKey}
const QUICK_BUTTON_COLORS = {
  blue:   {label:'Blue',   fill:'#E7F0F6', border:'#A8CBE0', text:'#0B6FA4', solid:'#0B6FA4'},
  red:    {label:'Red',    fill:'#FBEAE6', border:'#E8B5A8', text:'#B8492E', solid:'#B8492E'},
  orange: {label:'Orange', fill:'#FCEFE0', border:'#EDC79B', text:'#B5670F', solid:'#B5670F'},
  yellow: {label:'Yellow', fill:'#FBF3D8', border:'#E5D08A', text:'#8A6D0B', solid:'#C79F10'},
  green:  {label:'Green',  fill:'#E6F2EA', border:'#A9CDB6', text:'#2E7D4F', solid:'#2E7D4F'},
  purple: {label:'Purple', fill:'#EFEAF6', border:'#C0B0DC', text:'#5B3E96', solid:'#5B3E96'},
  pink:   {label:'Pink',   fill:'#FBE9F1', border:'#E9B3CB', text:'#A8386A', solid:'#A8386A'},
  brown:  {label:'Brown',  fill:'#F1EAE3', border:'#CDB79F', text:'#6B4A2A', solid:'#6B4A2A'},
  black:  {label:'Black',  fill:'#ECEDEE', border:'#B6BABD', text:'#2B3234', solid:'#2B3234'}
};





const DEFAULT_BUTTON_SETS = {
  chlorine: [0, 1, 2, 3, 5, 7.5, 10],
  ph: [6.8, 7.0, 7.2, 7.4, 7.6, 7.8, 8.0, 8.2],
  alkalinity: [60, 70, 80, 90, 100, 110, 120, 130, 140],
  cya: [0, 30, 50, 100, 200],
  tds: [],
  acid: [0.1, 0.2, 0.3, 0.4],
  algaecide: [4, 8, 16, 24],
  phosphate: [2, 4, 6, 8, 10],
  tabs: [0.5, 1, 2, 3, 4],
  shock: [0.5, 1, 2, 3, 4],
  soda: [0.5, 1, 2, 3, 4]
};


// ---------- Dosage scaling by pool size ----------
// A rule can say "2 tabs per 10,000 gallons" instead of a flat "2 tabs", so the
// same rule serves an 8,000 and a 30,000 gallon pool. Applies to any dosage —
// acid, soda ash, alkalinity increaser — not just chlorine.
const DOSE_REFERENCE_GALLONS = 10000;









// ---------- Seasons ----------
// Set on the website: up to four seasons, each with its own dosage rules and
// quick buttons between two dates every year. On a day in a season those are
// used; any other day, the year-round ones. Checked whenever the setup is
// loaded, which includes opening every visit.
const SEASON_FIELDS = ['doseRules', 'doseRulesFrom', 'buttons'];




let chemConfig = loadChemConfig();




// ---------- Reading-to-dosage rules ----------
// A chemical can carry rules like "when this is 5, put 1 tab in". They fill the
// dosage automatically; anything the tech types by hand is never overwritten.
const manuallyEditedDoses = {};

// True while the rule engine is writing. The dose fields listen for input to
// detect hand edits, and a custom property on the Event is dropped by the
// constructor — so a shared flag is the only reliable signal.
let applyingDoseRules = false;









// A rule that can't fire used to do nothing at all, which made it impossible to
// tell a broken rule from a rule that simply didn't match. Now it says so once.
let ruleProblemsShown = {};












// A dosage the technician cleared. Kept empty while the readings stay as they
// are, but released as soon as a reading changes — clearing means "not for
// this reading", not "never again this visit".
// Oct 21: only a change to the readings that dosage comes from releases it.
// Clearing chlorine's dose, then fixing the pH, brought the chlorine back.
const clearedDoses = {};
const doseSources = {};   // dosage field id -> the reading field ids whose rules fill it








// ---------- Photos the user defined themselves ----------
// Each is rendered as its own capture block, placed with the before or after
// photos depending on how it was set up. Their data rides along on the reading.
// Kept per body of water: {section: {photoId: data url}}, where the section is
// 'pool', 'spa', or 'fountain:<id>' for each extra body. One store for the
// whole visit meant a photo taken on the pool was filed on the spa and every
// extra too, and the spa counted it as already taken.
const customPhotoData = {};








// The regular before and after photo appear only where they are wanted: ticked
// or Optional for this technician, or asked for by the customer's own setup.
// A page that is only there for an extra photo, or for the gate, shows just
// that. The extra photos and the gate photo are never hidden here.
const PHOTO_PAGES = {
  pool:     {before: 'visitPoolBeforePhotoSection',     after: 'visitPoolPhotoSection'},
  spa:      {before: 'visitSpaBeforePhotoSection',      after: 'visitSpaPhotoSection'},
  fountain: {before: 'visitFountainBeforePhotoSection', after: 'visitFountainPhotoSection'}
};









// Repairs / Replacements on the After Photos page (Nov 10): what the pool,
// spa or extra body needs, typed in or picked from Products & Services, with
// up to 3 photos across the list, each beside its own item. Kept per body of
// water, like the extra photos. The photos show only beside their items.
const REPAIR_PHOTOS_MAX = 3;
const visitRepairData = {};


const REPAIR_BIN_SVG = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';










// The readings page: every visit in the last 4 weeks for this body of water,
// newest on the left, one row per reading this setup records (the same order
// as the fields below). Swipes sideways; the reading names stay put. Nothing
// shows when there were no visits in that time.
const RECENT_READINGS_DAYS = 91;











Object.defineProperty(window, 'CHEMICALS', { get: ()=> chemListFor('pool') });
Object.defineProperty(window, 'SPA_CHEMICALS', { get: ()=> chemListFor('spa') });
Object.defineProperty(window, 'FOUNTAIN_CHEMICALS', { get: ()=> chemListFor('fountain') });
Object.defineProperty(window, 'PRODUCTS', { get: ()=> productListFor('pool') });
Object.defineProperty(window, 'SPA_PRODUCTS', { get: ()=> productListFor('spa') });
Object.defineProperty(window, 'FOUNTAIN_PRODUCTS', { get: ()=> productListFor('fountain') });

let customers = [];
let readingsCache = {};




window.addEventListener('load', measureBottomBar);
window.addEventListener('resize', measureBottomBar);
window.addEventListener('orientationchange', ()=> setTimeout(measureBottomBar, 200));
// Portrait only: the installed app is locked by its manifest, and this holds it
// where the browser allows a lock (it refuses outside an installed or full screen app)
// Portrait only (Nov 15). The manifest locks the installed app; this holds it wherever the
// browser allows a lock, and tries again when the app comes back to the front or is first touched
(function(){
  const lock = ()=>{ try{ if(screen.orientation && screen.orientation.lock) screen.orientation.lock('portrait').catch(()=>{}); }catch(e){} };
  lock();
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) lock(); });
  window.addEventListener('pageshow', lock);
  window.addEventListener('orientationchange', lock);
  document.addEventListener('touchstart', lock, {once: true, passive: true});
})();
document.addEventListener('DOMContentLoaded', ()=> setTimeout(measureBottomBar, 0));










let currentViewName = 'home';


// Swallow the delayed click a phone fires after a tap, when the view has
// changed underneath it in the meantime.
let viewChangedAt = 0;

document.addEventListener('click', (e)=>{
  if(viewJustChanged()){
    e.stopPropagation();
    e.preventDefault();
  }
}, true);   // capture phase, so it runs before any row handler


// ---------- Live refresh ----------
// The browser fires a storage event when ANOTHER tab or window on this device
// changes localStorage. That keeps two tabs in step — an admin watching the
// technicians tab while a visit is submitted in another tab will see it update.
// It does NOT reach other devices: there is no server, so a technician's phone
// and an admin's computer keep entirely separate copies of the data.
let liveRefreshPending = null;



window.addEventListener('storage', (e)=>{
  if(!e.key || e.key.indexOf(STORAGE_PREFIX) !== 0) return;
  refreshFromStorage();
});

// Coming back to the tab is the other moment data may have moved on
document.addEventListener('visibilitychange', ()=>{
  if(!document.hidden) refreshFromStorage();
});



// Leaving Today for any reason — another tab, a visit or report, the app put in
// the background — closes any open row, so Today always comes back tidy
document.addEventListener('visibilitychange', ()=>{ if(document.hidden) closeRouteBriefs(); });
// The calendar comes back on the current month after the app was away (Nov 9)
document.addEventListener('visibilitychange', ()=>{
  try{
    if(document.hidden){ acalMonth = ''; acalSel = ''; acalJobMenu = false; }
    else if(acalMode === 'calendar' && currentViewName === 'home') acalDraw();
  }catch(e){}
});

// The tabs that come back as they were left, and for how long
var TAB_KEEPS = ['serviced', 'technicians', 'customers', 'report', 'options'];
var TAB_KEEP_MS = 30000;
// The Customers tab keeps the customer that was open for a minute (Oct 30)
var TAB_KEEP_MS_FOR = {customers: 60000};
var tabLeftAt = {};
var tabScrollAt = {};
// Time away from the app counts as time away from the tab it was on (Oct 2):
// coming back opens Today, and that moment used to count as leaving the tab,
// so the 30 seconds started again
var tabHiddenAt = 0, viewEnteredAt = Date.now();
// Nov 6: a day picked on Today stays for 15 seconds after leaving it (another
// tab, or out of the app), then Today goes back to the current day
var HOME_DAY_HOLD_MS = 15000, homeLeftAt = 0;

document.addEventListener('visibilitychange', ()=>{
  if(document.hidden){ tabHiddenAt = Date.now(); if(currentViewName === 'home') homeLeftAt = Date.now(); return; }
  // Oct 12: coming back to the app leaves every page exactly as it was (the
  // Customer tab used to go back to its list after 30 seconds away)
  // Oct 15: except the day on Today — coming back always shows today
  todayOnReturn();
});
// Nov 1: away from the app (home screen, another app) for 30 seconds or more
// while on any tab but Today: coming back opens Today's list. A report in
// progress, a form being filled in or a window that's up is left as it was.
var AWAY_TO_TODAY_MS = 30000;

document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) backToTodayAfterAway(); });
window.addEventListener('pageshow', e=>{ if(e.persisted) backToTodayAfterAway(); });

// (Not on focus: the phone's own date picker takes focus and gives it back,
// which would undo the day just picked)
window.addEventListener('pageshow', e=>{ if(e.persisted) todayOnReturn(); });


// Move any visit photos still held in localStorage across to the database.
// Runs once at startup — it was landing inside switchView, which meant every
// tab tap scheduled another migration and another cleanup sweep.
setTimeout(()=>{ migrateVisitPhotos(); }, 1200);

// Clear out photos past the keep window, at most once a day so it never
// slows a technician down mid-route.
setTimeout(async ()=>{
  const last = lsGet('lastPhotoCleanup');
  if(last && (Date.now() - new Date(last).getTime()) < 86400000) return;
  const n = await removeExpiredPhotos();
  if(n) showToast(n + ' photo' + (n === 1 ? '' : 's') + ' over 3 years old removed \u2014 the reports themselves are kept');
}, 4000);





// Listened for on the document rather than attached to each tab. The nav is
// re-rendered in places — hiding the Technicians tab, for one — and anything
// bound to the old elements is lost when they are replaced. That is why
// tapping Today from another tab silently did nothing.
document.addEventListener('click', (ev)=>{
  const t = ev.target && ev.target.closest ? ev.target.closest('.tab') : null;
  if(!t || !t.dataset || !t.dataset.view) return;
  (()=>{
    // Ignore a tab tapped right after the step button — the two sit close
    // together and that is a mis-tap, not a decision
    if(Date.now() - stepBarPressedAt < 500) return;

    // Already on this tab — do nothing. Tapping Today twice used to drop you
    // straight into a customer's report. A tab with two pages switches to the
    // other one instead (Oct 30); its words do that themselves.
    if(t.dataset.view === currentViewName){
      // Pressed again while open: the other page. Handled only here (Nov 2):
      // the words used to switch it too, so a press from another tab opened
      // the top page and then jumped straight to the second one
      if(t.dataset.twoWords === '1') bottomTabCycle(t.dataset.view);
      return;
    }
    // From another tab, a tab with two pages always opens on its top one
    // (Oct 30): Today, Techs, Serviced, Customers. A customer left open on
    // Customers is still there within its minute.
    // Set before the page shows (Nov 1), not just after: it used to switch a
    // moment later, so the page it was left on (the Calendar, say) flashed up
    // first
    const twoPages = t.dataset.twoWords === '1';
    if(twoPages && t.dataset.view === 'home' && typeof acalMode !== 'undefined' && acalMode === 'calendar'){
      acalMode = 'today';
      const card = document.getElementById('appCalCard'); if(card) card.style.display = 'none';
      ['homeHeaderWrap', 'homeListCard'].forEach(id=>{ const el = document.getElementById(id); if(el) el.style.display = ''; });
    }

    // Tapping Today with a report already under way goes back into that report
    // rather than the route. Leaving mid-report to check something else and
    // then having to find the customer again was the common complaint.
    //
    // It only ever happens on a deliberate tap of the Today tab — never on the
    // device Back button, which is how this used to drop people into a report
    // they were trying to leave.
    // Wrapped, because a fault in this check must never stop a tab working.
    // Being unable to leave a page is far worse than not resuming a report.
    try{
      if(t.dataset.view === 'home' && !navigatingBack && reportInProgress()){
        openVisit(visitDraft.customerId);
        return;
      }
      // Any report left open for another tab, even with nothing typed yet
      if(t.dataset.view === 'home' && !navigatingBack && reportLeftOpen()){
        openVisit(visitLeftOpenFor);
        return;
      }
    }catch(e){ /* fall through to the normal tab change */ }

    switchView(t.dataset.view);
    // Its top page straight away, in the same moment the tab opens
    if(twoPages) bottomTabPane(t.dataset.view, false);
  })();
}, true);




// ---------- Colour-blind mode (Nov 1) ----------
// This device only, from Settings. Swaps the job and status colours for a set
// that stays apart for every kind of colour blindness: gold filter cleans, sky
// drains, blue clean & refill, grey work orders, wine tasks; blue done, orange
// in the app, light grey not in the app.
var CB_ON = (function(){ try{ return localStorage.getItem(STORAGE_PREFIX + 'colourBlind') === 'true'; }catch(e){ return false; } })();
var CB_JOB = {FC: ['#FFE45C', '#3A2E00'], PD: ['#7FC4F0', '#08263D'], CR: ['#0072B2', '#FFFFFF'], WO: ['#9A9A9A', '#FFFFFF'], TK: ['#882255', '#FFFFFF']};
var CB_STATE = {done: '#0072B2', app: '#E69F00', '': '#C8C8C8'};




// Storage is capped by the browser. When it fills, setItem throws — and this
// used to swallow that quietly, so saves appeared to work but changed nothing.
// Now it says so loudly, because silent data loss is far worse than an alert.

// ---------- Keeping storage under control ----------
// Photos are by far the largest thing stored, and browsers cap this at a few
// megabytes. Readings are kept forever; their photos are not. Only the most
// recent visits keep their images — older readings keep every number, note and
// service record, just without the pictures.







// ---------- Signing in (field apps) ----------
// Technicians sign in with a username and password against the server. A phone
// learns its company once — from the owner's setup link or the company code —
// and remembers the company itself, so a later code change never locks it out.
//
// The first sign-in for a technician on a phone needs signal. After that the
// phone can sign them in with no signal at all: it keeps a scrambled copy of
// their password (PBKDF2, never the password itself) and checks against that.
// Whenever there is signal the account is checked again, and a reset, removed
// or demoted account is signed out and its scrambled copy thrown away.
//
// The phone's company and sign-in live under their own prefix, apart from the
// company's data, so they are never copied into a backup.
// Shared word for word by index.html and app.html.
const FIELD_SUPABASE_URL = WEIR_SERVER_URL;
const FIELD_SUPABASE_KEY = WEIR_SERVER_KEY;
const DEVICE_PREFIX = 'weirdevice:' + WEIR_STORE;



// ---------- One app for technicians and admins ----------


let roleShown = null;
// The admin app's bottom tabs say both things each holds (Oct 28): Today /
// Calendar, Techs / Photo, Serviced / Reports, Customers / WorkCenter, split by
// a thin line. From another tab it opens on the top page; pressed again it
// switches between the two (Oct 30). A technician's tabs stay one word.
const BOTTOM_TAB_WORDS = {home: ['Today', 'Calendar'], technicians: ['Techs', 'Photo'],
  report: ['Serviced', 'Reports'], customers: ['WorkCenter', 'Customers']};







document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) checkAccessNow(); });
// Which word of the open bottom tab is on screen: marked after any press, and checked now and then in case a page changed on its own
document.addEventListener('click', ()=>{ setTimeout(bottomTabMark, 80); });
setInterval(bottomTabMark, 400);
document.addEventListener('DOMContentLoaded', ()=>{ bottomTabMark(); });
window.addEventListener('online', ()=> checkAccessNow());








// ---- Signing in with no signal ----
// Kept per technician, so a shared phone works for whoever has signed in on it
// before. Nothing here lets anyone reach the server; it only unlocks this phone.
const FIELD_PBKDF2_ROUNDS = 150000;
const FIELD_SAVED_LOGINS = 8;





















// true when refreshed, 'offline' without signal, 'revoked' when the server
// refuses — the password was reset or the account is gone
// One refresh at a time (Nov 6). The server gives out a new refresh token each
// time and the old one stops working, so two refreshes at once (the sync and
// the account check both run the moment signal comes back) made the second
// fail, and the phone signed itself out.
let fieldRefreshInFlight = null;







const FIELD_NO_MATCH = "That username and password don't match.";




















let fieldPendingCompany = null;














// ---------- Sync (field apps) ----------
// Everything is saved on this phone first and works with no signal. Whenever
// there is a connection the phone brings down what the office changed and sends
// up what happened here.
//
// What comes down: the customers assigned to whoever is signed in (an admin
// gets all of them), their own technician profile, the company's details,
// the chemical and body-of-water setup, and the company-wide settings.
// What goes up in this version: changes to those customers, such as a visit
// being finished. Readings and photos stay on the phone until the next step.
//
// Settings about this phone — voice mode, the voice button, mic side, photo
// storage — are never touched by sync. A settings change arriving mid-visit is
// held until the visit ends, so the rules cannot change under a technician's
// feet while they are at a pool.
const SYNC_PAGE = 500;
const SYNC_OVERLAP_MS = 5000;
const SYNC_INTERVAL_MS = 60000;
const SYNC_GONE = '__gone__';
const SYNC_LIST_FIELDS = ['equipment', 'dogs', 'fountains'];
const SYNC_SEP = '\u0001';
const SYNC_ORDER = '__order';
const SYNC_COMPANY_SETTINGS = ['showBeforePhotos', 'showAfterPhotos', 'showGatePhoto',
  // The "Last 3 months" readings table on visits, and its chemicals added rows
  'showRecentReadings', 'showRecentDosages',
  'requireSkipPhoto', 'requireSkipReason', 'allowRouteReorder', 'showDosageSuggestions',
  'showWaterBalance', 'autoNotifyAll', 'autoNotifyAllLead', 'showPoolSizeInProfile',
  'applyPoolDosagesToAll', 'applyPoolChemicalsToAll'];
const SYNC_SETUP_KEYS = ['chemConfig', 'customChemConfig', 'customBodyOrder', 'routeOrders',
                         // Seasons' dosage rules and quick buttons, set on the website
                         'chemSeasons',
                         // The order of the website's Technicians list
                         'technicianOrder',
                         'reportEmailStyle', 'customerGroups', 'photoDefaults', 'photoEveryone',
                         'photoDefaultsSeeded',
                         // How many weeks between salt cell cleanings and filter backwashes (Dec 26)
                         'cleaningDefaults'];
const OFFICE_ONLY_SETUP = ['filterGroups', 'drainCalendar', 'workOrders', 'serviceCalls', 'filterCleanEmail', 'filterPrices',
  'drainEmailSoon', 'drainEmailScheduled', 'broadcastTemplates', 'broadcastCategories'];
const SYNC_COMPANY_DETAIL_KEYS = ['companyName', 'ownerName', 'licenseNumber', 'serviceArea',
  'accountEmail', 'accountPhone', 'businessAddress', 'businessCity', 'businessState',
  'businessZip', 'businessWebsite'];





















// Safeguard: a full copy of this phone's data before its first sync, kept in
// the browser's own database and untouched afterwards
const SYNC_BACKUP_DB = 'poollog-sync-backups';







// ---- Company records arriving from the office ----
let syncHeldSettings = null;     // a settings change that arrived mid-visit

















let syncRunning = false;
let syncAgain = false;
let syncTimer = null;

// ---- Visits: the readings and skips recorded on this phone ----
// Append-only on the server (snippet 08): a visit goes up once, and sending it
// again after a dropped signal changes nothing. Photos stay on this phone for
// now, so what goes up is the readings, the notes and what was done, with a
// note that photos exist here.
const SYNC_VISIT_PHOTO_FIELDS = ['photo', 'beforePhoto', 'gatePhoto', 'afterPhoto', 'customPhotos', 'video',
  'photoMore', 'beforePhotoMore', 'gatePhotoMore', 'videoMore'];
const SYNC_VISITS_PER_RUN = 40;











// ---- Work records: tasks, filter cleans, work orders and one-day moves ----
// They arrive here like the rest. Two of them go back the other way: ticking a
// task off, and moving one of this person's own visits to another day. The
// server allows exactly that and nothing else (snippet 09).
const SYNC_WORK_LISTS = [
  ['tasks', 'task'],
  ['scheduledFilterCleans', 'filter_clean'],
  ['scheduledPoolDrains', 'pool_drain'],
  ['scheduledWorkOrders', 'work_order'],
  ['rescheduledVisits', 'reschedule'],
  // Quotes (Oct 15): the website's quotes, on an owner's or admin's phone for
  // the WorkCenter's Quote tab. Made here they're sent whole (pushOfficeWork);
  // the server never gives them to a technician (snippet 33).
  ['workOrders', 'quote']
];
// Finishing a task or a work order visit goes back too: done, when, by whom
// and the notes (snippet 16 lets a technician change exactly these on their own),
// and a work order's photo and video (snippet 25, Oct 3)
const SYNC_WORK_SENDABLE = ['task', 'reschedule', 'work_order', 'filter_clean', 'pool_drain'];
// doneDurationMs: how long the job took (Oct 10, snippet 32)
// doneExtraWork: the extra work ticked off on a filter clean or pool drain (Oct 14, snippet 33)
const SYNC_FILTER_CLEAN_FIELDS = ['status', 'doneAt', 'doneBy', 'doneNotes', 'donePhoto', 'doneVideo', 'donePhotoMore', 'doneVideoMore', 'doneReplacements', 'doneDurationMs', 'doneExtraWork'];
const SYNC_TASK_FIELDS = ['done', 'doneAt', 'doneBy', 'doneNotes', 'donePhoto', 'donePhotoMore', 'doneVideo', 'doneVideoMore', 'doneDurationMs', 'doneExtraWork'];
const SYNC_WORK_ORDER_FIELDS = ['status', 'doneAt', 'doneBy', 'doneNotes', 'donePhoto', 'doneVideo', 'donePhotoMore', 'doneVideoMore', 'doneReplacements', 'doneDurationMs', 'doneExtraWork'];























// ---- Clearing a phone: after a removal, or when it changes company ----
// A phone holds customers' addresses, gate codes and notes. When the office
// removes someone, or the phone is set up for a different company, that has to
// go — but never before what the phone was holding has reached the office.
// Until it has, the phone stays signed out and keeps trying whenever it has
// signal. Nothing can be done about a phone that never connects again.
const FIELD_DEVICE_SETTINGS = ['voiceModeEnabled', 'pushToTalkEnabled', 'micSide', 'leftHanded',
  'showTechniciansTab', 'storePhotos', 'quickButtonsHere'];



















// ---- Photos: up to the office, and back again when needed ----
// Photos are taken on the phone and kept in its own database. They go up to the
// office in small batches, because they are far bigger than anything else that
// syncs. Once the office has one, the phone keeps its copy for 30 days and then
// lets it go; if a report needs it after that, it is fetched back.
const SYNC_PHOTO_BUCKET = 'visit-photos';
const SYNC_PHOTOS_PER_RUN = 6;
const SYNC_PHOTO_KEEP_DAYS = 30;















// A visit finishing, or anything else that changes a customer here
// True while sync is writing what it just brought down. Those writes are not
// somebody's change, so they must not schedule another sync — that looped every
// couple of seconds, redrawing the route under whoever was using it.
let syncApplyingRemote = false;

// Redrawing the route closes anything open on top of it — the panel that opens
// when a customer is tapped, or a dropdown being picked from. The redraw waits
// until that is finished with.
let syncRouteRedrawWanted = false;





['focusout', 'change', 'click'].forEach(evt=>{
  document.addEventListener(evt, ()=>{
    if(!syncRouteRedrawWanted) return;
    setTimeout(()=>{
      if(!syncRouteRedrawWanted || syncSomethingIsOpen()) return;
      syncRouteRedrawWanted = false;
      try{ if(typeof renderHomeList === 'function') renderHomeList(); }catch(e){ weirProblem('syncRedrawRoute', e); }
    }, 0);
  }, true);
});

















// ---------- Photo storage ----------
// Visit photos are far too large for localStorage once a route builds up, so
// the image data lives in IndexedDB and the reading keeps a short reference.
const PHOTO_DB = 'poollogPhotos';
const PHOTO_STORE = 'photos';
let photoDbPromise = null;











// A photo field holds either the image itself (older readings) or a reference
// like "idb:abc123". Everything reads through here so both keep working.
const PHOTO_REF = 'idb:';















// Moves visit photos already held in localStorage into the database. Runs once,
// in the background, so a full route's history doesn't delay the app.

// ---------- Photo retention ----------
// Photos are kept for three years, then removed. Long enough to cover a
// dispute or an insurance claim, short enough that storage doesn't grow
// without limit. Warnings start well before anything is actually deleted.
const PHOTO_KEEP_YEARS = 3;
const PHOTO_WARN_DAYS = 60;      // how long before removal the warning starts







































let dynamicFieldLabels = {};




// Save stays disabled until an after photo has been taken for that section.

// ---------- Closed gate photo ----------
































// Up to three short videos per visit, on the last body of water's after-photos
// page, when the office allows it for this technician (Photo requirements →
// Video). Kept on the phone and the server for 7 days; the office only, never
// emailed. Numbered in the order recorded.
const VISIT_VIDEO_KEEP_DAYS = 7;
const VISIT_VIDEO_MAX_BYTES = 9.5 * 1024 * 1024;     // the bucket takes up to 10 MB
const VISIT_VIDEOS_MAX = 3;
let visitVideoRefs = [];                              // "idb:<id>", in the order recorded
let visitVideoUrls = [];





document.getElementById('btnRecordVisitVideo').addEventListener('click', ()=>{ recordVisitVideo(); });








// A press on a Save report button that can't save yet: say why and blink the photo needed (Nov 16)
document.addEventListener('click', e=>{
  try{
    for(const id of ['btnSaveReading', 'btnSaveSpaReading', 'btnSaveFountainReading']){
      const b = document.getElementById(id);
      if(!b || !b.disabled || !b.offsetParent) continue;
      const r = b.getBoundingClientRect();
      if(e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) continue;
      showToast(gatePhotoRequired() && typeof gatePhotoController !== 'undefined' && !gatePhotoController.getData()
        ? 'Take a closed gate photo first' : 'Take an after photo first');
      flashRequired(visibleTakePhotoButtons());
      return;
    }
  }catch(err){ weirProblem('refreshSaveButtons', err); }
}, true);



const NUMBER_WORDS = {
  'zero':0, 'a':1, 'an':1, 'one':1, 'two':2, 'three':3, 'four':4, 'five':5,
  'six':6, 'seven':7, 'eight':8, 'nine':9, 'ten':10, 'eleven':11, 'twelve':12
};
const NUMBER_WORD_ALT = Object.keys(NUMBER_WORDS).sort((a,b)=>b.length-a.length).join('|');
const NUMBER_TOKEN = '\\b(?:\\d+(?:\\.\\d+)?|' + NUMBER_WORD_ALT + ')\\b';





const SpeechRecognitionCtor = window.SpeechRecognition || window.webkitSpeechRecognition;





const visitVoiceController = makeVisitVoiceController();

let draggedButtonCtx = null;





const DEFAULT_EQUIPMENT_TYPES = ['Filter', 'Pump', 'Cleaning System', 'Chlorination', 'Heater'];

let currentEquipmentTypeOptions = [...DEFAULT_EQUIPMENT_TYPES];







document.getElementById('btnReorderEquipment').addEventListener('click', openReorderEquipmentModal);

let draggedEquipmentType = null;




// ---------- Smooth drag reordering ----------





let currentEquipmentItems = [];

// Equipment that arrived from another device shows on the customer that's
// open here (Oct 2). This phone keeps its own copy of their equipment from when
// they were opened: before, it never saw the new piece, and its next equipment
// change wrote the old list back over it. Waits while equipment is being edited.
let equipmentRefreshWanted = false;

['focusout', 'click'].forEach(evt=>{
  document.addEventListener(evt, ()=>{
    if(!equipmentRefreshWanted) return;
    setTimeout(refreshOpenEquipment, 0);
  }, true);
});





document.getElementById('btnNewEquipmentType').addEventListener('click', async ()=>{
  const name = await promptDialog('Name this new equipment', 'e.g. Salt System');
  if(!name) return;
  const trimmed = name.trim();
  if(!currentEquipmentTypeOptions.includes(trimmed)){
    currentEquipmentTypeOptions.push(trimmed);
  }
  renderEquipmentTypeList();
  persistCurrentEquipmentTypeOptions();
});

let activeEquipmentPhotoItemId = null;








document.getElementById('icEquipmentPhotoInput').addEventListener('change', async (e)=>{
  const file = e.target.files[0];
  if(!file) return;
  const item = currentEquipmentItems.find(i => i.id === activeEquipmentPhotoItemId);
  if(!item){ e.target.value = ''; return; }
  try{
    const dataUrl = await resizeImageFile(file, 1200, 0.7);
    // Straight to the database — only a reference is kept on the customer
    const photoId = 'eqphoto_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
    try{
      await savePhotoData(photoId, dataUrl);
      item.photos.push({id: photoId, stored: true, caption: ''});
    }catch(err){
      // Database unavailable — keep it inline so the photo isn't lost
      item.photos.push({id: photoId, dataUrl, caption: ''});
    }
    persistCurrentEquipmentItems();
    if(typeof window.__renderEquipmentPhotoModalBody === 'function'){
      window.__renderEquipmentPhotoModalBody();
    }
    renderEquipmentTypeList();
  }catch(err){
    showToast('Could not add that photo');
  }
  e.target.value = '';
});




let ncFountains = [];
let ncDogs = [];





document.getElementById('btnNcAddFountain').addEventListener('click', ()=>{
  ncFountains.push({id:'fountain_'+Date.now()+'_'+Math.random().toString(36).slice(2,7), name:''});
  renderNcFountainFields();
});

document.getElementById('btnNcAddDog').addEventListener('click', ()=>{
  ncDogs.push({id:'dog_'+Date.now()+'_'+Math.random().toString(36).slice(2,7), name:''});
  renderNcDogFields();
});









// Extra service days for a customer serviced more than once a week: the
// website keeps them beside the main day as extraDays
let ncExtraDays = [];












// The clip button only makes sense where the browser can actually record
document.getElementById('btnRecordClip').addEventListener('click', recordAndShareClip);



// ---------- Short video clips ----------
// For a technician showing the office something a photo cannot explain — a pump
// making a noise, water tracking to a leak. Recorded in the app, then handed to
// the phone's own share sheet, so it goes wherever they normally send things.
// Nothing is stored in Weir: passing a clip from a phone to the office needs
// a server, and that is backend work.
const CLIP_MAX_SECONDS = 15;





// The flip button on the camera picture (Oct 22): back camera and selfie.
// Shown only when the phone has more than one camera.
const CAM_FLIP_HTML = '<button type="button" data-camflip aria-label="Switch camera" style="position:absolute;top:14px;right:14px;width:46px;height:46px;border-radius:50%;border:none;background:rgba(0,0,0,0.45);display:none;align-items:center;justify-content:center;cursor:pointer;padding:0;"><svg viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="width:24px;height:24px;"><path d="M4 9a8 8 0 0 1 14.5-3.5L20 7"/><path d="M20 3v4h-4"/><path d="M20 15a8 8 0 0 1-14.5 3.5L4 17"/><path d="M4 21v-4h4"/><circle cx="12" cy="12" r="2.6"/></svg></button>';








// ---------- In-app camera ----------








// Set while a photo is open full size, so the Back handler deals with it first
let photoViewerOpen = false;
let closePhotoViewer = null;

// Every photo step (before, after, the closed gate) takes up to three photos,
// numbered in the order taken. The first stays the step's main photo, which is
// what everything older reads; the others travel alongside it.
const PHOTOS_PER_STEP = 3;


const poolPhotoController = makePhotoController({
  onChange: ()=> refreshSaveButtons(),
  takeBtn: 'btnTakePhoto', fileInput: 'inPhoto',
  previewWrap: 'photoPreviewWrap', previewImg: 'photoPreview', removeBtn: 'btnRemovePhoto'
});

const spaPhotoController = makePhotoController({
  onChange: ()=> refreshSaveButtons(),
  takeBtn: 'btnTakePhotoSpa', fileInput: 'inPhotoSpa',
  previewWrap: 'photoPreviewWrapSpa', previewImg: 'photoPreviewSpa', removeBtn: 'btnRemovePhotoSpa'
});

const fountainPhotoController = makePhotoController({
  onChange: ()=> refreshSaveButtons(),
  takeBtn: 'btnTakePhotoFountain', fileInput: 'inPhotoFountain',
  previewWrap: 'photoPreviewWrapFountain', previewImg: 'photoPreviewFountain', removeBtn: 'btnRemovePhotoFountain'
});

const gatePhotoController = makePhotoController({
  onChange: ()=> refreshSaveButtons(),
  takeBtn: 'btnTakeGatePhoto', fileInput: 'inGatePhoto',
  previewWrap: 'gatePhotoWrap', previewImg: 'gatePhotoPreview', removeBtn: 'btnRemoveGatePhoto'
});

const poolBeforePhotoController = makePhotoController({
  onChange: ()=> refreshSaveButtons(),
  takeBtn: 'btnTakePhotoBefore', fileInput: 'inPhotoBefore',
  previewWrap: 'photoPreviewWrapBefore', previewImg: 'photoPreviewBefore', removeBtn: 'btnRemovePhotoBefore'
});

const spaBeforePhotoController = makePhotoController({
  onChange: ()=> refreshSaveButtons(),
  takeBtn: 'btnTakePhotoBeforeSpa', fileInput: 'inPhotoBeforeSpa',
  previewWrap: 'photoPreviewWrapBeforeSpa', previewImg: 'photoPreviewBeforeSpa', removeBtn: 'btnRemovePhotoBeforeSpa'
});

const fountainBeforePhotoController = makePhotoController({
  onChange: ()=> refreshSaveButtons(),
  takeBtn: 'btnTakePhotoBeforeFountain', fileInput: 'inPhotoBeforeFountain',
  previewWrap: 'photoPreviewWrapBeforeFountain', previewImg: 'photoPreviewBeforeFountain', removeBtn: 'btnRemovePhotoBeforeFountain'
});



document.getElementById('btnNewCustomerTab').addEventListener('click', ()=>{
  resetCustomerForm();
  showCustomerForm();
});

document.getElementById('adminCustomerSearch').addEventListener('input', (e)=>{
  adminCustomerSearchTerm = e.target.value;
  document.getElementById('btnClearAdminCustomerSearch').style.display = adminCustomerSearchTerm ? 'flex' : 'none';
  renderCustomerList();
});

document.getElementById('btnClearAdminCustomerSearch').addEventListener('click', ()=>{
  const input = document.getElementById('adminCustomerSearch');
  input.value = '';
  adminCustomerSearchTerm = '';
  document.getElementById('btnClearAdminCustomerSearch').style.display = 'none';
  renderCustomerList();
  input.focus();
});
document.getElementById('btnCancelCustomer').addEventListener('click', ()=>{
  editingCustomerId = null;
  hideCustomerForm();
});

document.getElementById('btnSaveCustomer').addEventListener('click', async ()=>{
  const name = document.getElementById('ncName').value.trim();
  const address = document.getElementById('ncAddress').value.trim();
  const city = document.getElementById('ncCity').value.trim();
  const state = document.getElementById('ncState').value.trim();
  const zip = document.getElementById('ncZip').value.trim();
  const email = document.getElementById('ncEmail').value.trim();
  const phone = document.getElementById('ncPhone').value.trim();
  const day = document.getElementById('ncDay').value;
  const WEEK_ORDER = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const extraDays = ncExtraDays.filter((d, i, a) => d && d !== day && a.indexOf(d) === i)
    .sort((a, b) => WEEK_ORDER.indexOf(a) - WEEK_ORDER.indexOf(b));
  const hasPool = document.getElementById('ncHasPool').checked;
  const hasSpa = document.getElementById('ncHasSpa').checked;
  const poolGallons = document.getElementById('ncPoolGallons').value.trim();
  const technicianId = document.getElementById('ncTechnician').value;
  const gateCode = document.getElementById('ncGateCode').value.trim();
  const neighborhoodGateCode = (document.getElementById('ncNeighborhoodGateCode') || {value:''}).value.trim();
  const accessNotes = document.getElementById('ncAccessNotes').value.trim();
  const fountains = ncFountains.map((f,i)=>({id:f.id, name:f.name.trim() || ('Fountain '+(i+1))}));
  const dogs = ncDogs.map((d,i)=>({id:d.id, name:d.name.trim() || ('Dog '+(i+1))})).filter(d=>d.name);
  if(!name){ showToast('Enter a customer name'); return; }

  if(editingCustomerId){
    const existing = customers.find(c => c.id === editingCustomerId);
    if(existing){
      existing.name = name;
      existing.address = address;
      existing.city = city;
      existing.state = state;
      existing.zip = zip;
      existing.email = email;
      existing.phone = phone;
      existing.day = day;
      // Only written when there are some, or there were before
      if(extraDays.length || Array.isArray(existing.extraDays)) existing.extraDays = extraDays;
      existing.hasPool = hasPool;
      existing.hasSpa = hasSpa;
      existing.poolGallons = poolGallons;
      existing.technicianId = technicianId;
      existing.gateCode = gateCode;
      existing.neighborhoodGateCode = neighborhoodGateCode;
      existing.accessNotes = accessNotes;
      existing.fountains = fountains;
      existing.dogs = dogs;
    }
    editingCustomerId = null;
    await saveCustomers();
    showToast('Customer updated');
    renderHomeList();
    renderCustomerList();
    hideCustomerForm();
    return;
  }

  const id = 'cust_' + Date.now();
  const added = {id, name, address, city, state, zip, email, phone, day, hasPool, hasSpa,
    poolGallons, technicianId, gateCode, accessNotes, fountains, dogs};
  if(extraDays.length) added.extraDays = extraDays;
  customers.push(added);
  await saveCustomers();
  resetCustomerForm();
  showToast('Customer added');
  renderHomeList();
  renderCustomerList();
  hideCustomerForm();
});

document.getElementById('btnSaveReading').addEventListener('click', async ()=>{
  if(correctionGate('btnSaveReading')) return;
  const customerId = currentVisitCustomerId;
  if(!customerId){ showToast('Open a customer from Today first'); return; }
  const reading = {
    id: 'read_' + Date.now(),
    date: visitTimestamp(),
    notes: document.getElementById('inNotes').value.trim(),
    photo: appSettings.storePhotos === false ? null : (poolPhotoController.getData() || null),
    photoMore: appSettings.storePhotos === false ? [] : poolPhotoController.getAll().slice(1),
    beforePhoto: appSettings.storePhotos === false ? null : (beforeControllerFor('pool').getData() || null),
    beforePhotoMore: appSettings.storePhotos === false ? [] : beforeControllerFor('pool').getAll().slice(1),
    isFilterClean: isFilterCleanVisit,
    isRedo: !!(customers.find(x => x.id === customerId) || {}).pendingRedo,
    customPhotos: appSettings.storePhotos === false ? {} : Object.assign({}, customPhotoData['pool'] || {}),
    repairs: repairsForSave('pool'),
    gatePhoto: appSettings.storePhotos === false ? null : (gatePhotoController.getData() || null),
    gatePhotoMore: appSettings.storePhotos === false ? [] : gatePhotoController.getAll().slice(1),
    video: (isLastSectionOfVisit() && visitVideoRefs[0]) || null,
    videoMore: isLastSectionOfVisit() ? visitVideoRefs.slice(1) : [],
    filterBackwashed: (document.getElementById('chkBackwashed') || {}).dataset ? document.getElementById('chkBackwashed').dataset.on === 'true' : false,
    saltCellCleaned: (document.getElementById('chkSaltCell') || {}).dataset ? document.getElementById('chkSaltCell').dataset.on === 'true' : false,
    // The after-photos buttons (Oct 3)
    skimmerBasketEmptied: visitTasksDone.indexOf('Skimmer basket emptied') !== -1,
    pumpBasketEmptied: visitTasksDone.indexOf('Pump basket emptied') !== -1,
    poolSkimmed: visitTasksDone.indexOf('Pool skimmed') !== -1,
    wallsBrushed: visitTasksDone.indexOf('Walls brushed') !== -1
  };
  // The fields on screen come from THIS customer's list. Reading the global
  // one meant a customer with a custom setup saved nothing at all.
  const poolLists = listsForBody(customerId, 'pool', 'pool');
  poolLists.chemicals.forEach(ch=>{
    const el = document.getElementById(fieldId('pool','chem',ch.key));
    reading[ch.key] = el ? padLeadingZero(el.value) : '';
  });
  poolLists.dosages.forEach(d=>{
    const el = document.getElementById(fieldId('pool','dose',d.key));
    reading[d.key] = el ? padLeadingZero(el.value) : '';
  });
  const anyValue = isFilterCleanVisit
    ? (reading.photo || reading.beforePhoto || reading.notes)
    : (poolLists.chemicals.some(ch => reading[ch.key] !== '')
      || poolLists.dosages.some(d => reading[d.key] !== '') || reading.photo);
  if(!anyValue){ showToast('Enter at least one reading or product'); return; }
  // Held, not saved — the whole visit is written when the last body is done
  stashSectionReading(customerId, 'pool', reading);
  visitSavedReadings.push({customerId, id: reading.id, type: 'pool'});
  poolLists.chemicals.forEach(ch=>{
    const el = document.getElementById(fieldId('pool','chem',ch.key));
    if(el) el.value = '';
  });
  poolLists.dosages.forEach(d=>{
    const el = document.getElementById(fieldId('pool','dose',d.key));
    if(el) el.value = '';
  });
  document.getElementById('inNotes').value = '';
  poolPhotoController.clear();
  gatePhotoController.clear();
  beforeControllerFor('pool').clear();
  poolServicePressed = {customerId: null, on: {}};
  visitTasksDone = []; try{ drawServiceTasks(); }catch(e){ weirProblem('beforeControllerFor', e); }
  ['chkBackwashed','chkSaltCell'].forEach(id=>{
    const el = document.getElementById(id);
    if(el){
      el.dataset.on = 'false';
      el.style.background = '#fff';
      el.style.color = 'var(--teal-deep)';
      el.style.borderColor = 'var(--teal-mid)';
    }
  });
  renderStripPreview();

  markSectionDone('pool', reading.id);
  showToast('Pool reading saved');
});

document.getElementById('btnSaveSpaReading').addEventListener('click', async ()=>{
  if(correctionGate('btnSaveSpaReading')) return;
  const customerId = currentVisitCustomerId;
  if(!customerId){ showToast('Open a customer from Today first'); return; }
  const reading = {
    id: 'spa_' + Date.now(),
    isRedo: !!(customers.find(x => x.id === customerId) || {}).pendingRedo,
    customPhotos: appSettings.storePhotos === false ? {} : Object.assign({}, customPhotoData['spa'] || {}),
    repairs: repairsForSave('spa'),
    date: visitTimestamp(),
    notes: document.getElementById('inSpaNotes').value.trim(),
    photo: appSettings.storePhotos === false ? null : (spaPhotoController.getData() || null),
    photoMore: appSettings.storePhotos === false ? [] : spaPhotoController.getAll().slice(1),
    beforePhoto: appSettings.storePhotos === false ? null : (beforeControllerFor('spa').getData() || null),
    beforePhotoMore: appSettings.storePhotos === false ? [] : beforeControllerFor('spa').getAll().slice(1),
    // The gate photo belongs to whichever body of water was serviced last
    gatePhoto: appSettings.storePhotos === false ? null : (gatePhotoController.getData() || null),
    gatePhotoMore: appSettings.storePhotos === false ? [] : gatePhotoController.getAll().slice(1),
    video: (isLastSectionOfVisit() && visitVideoRefs[0]) || null,
    videoMore: isLastSectionOfVisit() ? visitVideoRefs.slice(1) : []
  };
  // The fields on screen come from THIS customer's list. Reading the global
  // one meant a customer with a custom setup saved nothing at all.
  const spaLists = listsForBody(customerId, 'spa', 'spa');
  spaLists.chemicals.forEach(ch=>{
    const el = document.getElementById(fieldId('spa','chem',ch.key));
    reading[ch.key] = el ? padLeadingZero(el.value) : '';
  });
  spaLists.dosages.forEach(d=>{
    const el = document.getElementById(fieldId('spa','dose',d.key));
    reading[d.key] = el ? padLeadingZero(el.value) : '';
  });
  const anyValue = spaLists.chemicals.some(ch => reading[ch.key] !== '')
    || spaLists.dosages.some(d => reading[d.key] !== '') || reading.photo;
  if(!anyValue){ showToast('Enter at least one reading or product'); return; }
  stashSectionReading(customerId, 'spa', reading);
  visitSavedReadings.push({customerId, id: reading.id, type: 'spa'});
  spaLists.chemicals.forEach(ch=>{
    const el = document.getElementById(fieldId('spa','chem',ch.key));
    if(el) el.value = '';
  });
  spaLists.dosages.forEach(d=>{
    const el = document.getElementById(fieldId('spa','dose',d.key));
    if(el) el.value = '';
  });
  document.getElementById('inSpaNotes').value = '';
  spaPhotoController.clear();
  beforeControllerFor('spa').clear();
  renderSpaStripPreview();

  markSectionDone('spa', reading.id);
  showToast('Spa reading saved');
});

document.getElementById('btnSaveFountainReading').addEventListener('click', async ()=>{
  const customerId = currentVisitCustomerId;
  if(!customerId){ showToast('Open a customer from Today first'); return; }
  const fountainId = currentVisitFountainId;
  if(!fountainId){ showToast('Select which fountain this reading is for'); return; }
  const reading = {
    id: 'fountain_' + Date.now(),
    isRedo: !!(customers.find(x => x.id === customerId) || {}).pendingRedo,
    customPhotos: appSettings.storePhotos === false ? {} : Object.assign({}, customPhotoData['fountain:' + fountainId] || {}),
    repairs: repairsForSave('fountain:' + fountainId),
    date: visitTimestamp(),
    notes: document.getElementById('inFountainNotes').value.trim(),
    photo: appSettings.storePhotos === false ? null : (fountainPhotoController.getData() || null),
    photoMore: appSettings.storePhotos === false ? [] : fountainPhotoController.getAll().slice(1),
    beforePhoto: appSettings.storePhotos === false ? null : (beforeControllerFor('fountain').getData() || null),
    beforePhotoMore: appSettings.storePhotos === false ? [] : beforeControllerFor('fountain').getAll().slice(1),
    // The gate photo belongs to whichever body of water was serviced last
    gatePhoto: appSettings.storePhotos === false ? null : (gatePhotoController.getData() || null),
    gatePhotoMore: appSettings.storePhotos === false ? [] : gatePhotoController.getAll().slice(1),
    video: (isLastSectionOfVisit() && visitVideoRefs[0]) || null,
    videoMore: isLastSectionOfVisit() ? visitVideoRefs.slice(1) : []
  };
  // The fields on screen come from THIS customer's list. Reading the global
  // one meant a customer with a custom setup saved nothing at all.
  const fountainLists = listsForBody(customerId, fountainId, 'fountain');
  fountainLists.chemicals.forEach(ch=>{
    const el = document.getElementById(fieldId('fountain','chem',ch.key));
    reading[ch.key] = el ? padLeadingZero(el.value) : '';
  });
  fountainLists.dosages.forEach(d=>{
    const el = document.getElementById(fieldId('fountain','dose',d.key));
    reading[d.key] = el ? padLeadingZero(el.value) : '';
  });
  const anyValue = fountainLists.chemicals.some(ch => reading[ch.key] !== '')
    || fountainLists.dosages.some(d => reading[d.key] !== '') || reading.photo;
  if(!anyValue){ showToast('Enter at least one reading or product'); return; }
  stashSectionReading(customerId, fountainId, reading);
  fountainLists.chemicals.forEach(ch=>{
    const el = document.getElementById(fieldId('fountain','chem',ch.key));
    if(el) el.value = '';
  });
  fountainLists.dosages.forEach(d=>{
    const el = document.getElementById(fieldId('fountain','dose',d.key));
    if(el) el.value = '';
  });
  document.getElementById('inFountainNotes').value = '';
  fountainPhotoController.clear();
  beforeControllerFor('fountain').clear();
  if(currentVisitFountainId){
    delete fountainDraftValues[currentVisitFountainId];
    delete visitStepBySection[currentVisitFountainId];
  }

  markSectionDone(fountainId, reading.id);
  showToast('Fountain reading saved');
});






const DAYS_OF_WEEK = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];



// ---------- Visit reading history ----------
let visitHistoryType = 'pool';
let visitHistoryDateFilter = '';





let visitHistoryFountainId = null;





document.getElementById('visitHistoryDate').addEventListener('change', (e)=>{
  visitHistoryDateFilter = e.target.value;
  renderVisitHistory();
});
document.getElementById('btnClearVisitHistoryDate').addEventListener('click', ()=>{
  visitHistoryDateFilter = '';
  document.getElementById('visitHistoryDate').value = '';
  renderVisitHistory();
});

// ---------- Technicians ----------
let adminTechnicians = [];
let selectedTechId = null;
let editingTechId = null;
let techRouteDay = null;
const techJobSendOpen = new Set();   // jobs whose Send report drop-down is open on the technician route (Dec 1)















let techRouteWeekOffset = 0;










document.getElementById('techPrevDay').addEventListener('click', ()=> techStepDay(-1));
document.getElementById('techNextDay').addEventListener('click', ()=> techStepDay(1));

document.getElementById('techPickDay').addEventListener('click', ()=>{
  const input = document.getElementById('techPickDayInput');
  const d = techRouteDate() || new Date();
  input.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString().slice(0,10);
  if(typeof input.showPicker === 'function') input.showPicker();
  else input.click();
});

document.getElementById('techPickDayInput').addEventListener('change', (e)=>{
  if(!e.target.value) return;
  const picked = new Date(e.target.value + 'T12:00:00');
  const today = new Date();
  const startThis = new Date(today);
  startThis.setHours(0,0,0,0);
  startThis.setDate(today.getDate() - today.getDay());
  const startPicked = new Date(picked);
  startPicked.setHours(0,0,0,0);
  startPicked.setDate(picked.getDate() - picked.getDay());
  techRouteWeekOffset = Math.round((startPicked - startThis) / (7 * 86400000));
  techRouteDay = DAYS_OF_WEEK[picked.getDay()];
  renderTechRoute();
});
















document.getElementById('btnTechCustomers').addEventListener('click', openTechCustomerPicker);


document.getElementById('btnSaveTech').addEventListener('click', ()=>{
  const name = document.getElementById('tcName').value.trim();
  if(!name){ showToast('Enter a technician name'); return; }
  const t = adminTechnicians.find(x => x.id === editingTechId);
  if(t){
    t.name = name;
    t.email = document.getElementById('tcEmail').value.trim();
    t.phone = document.getElementById('tcPhone').value.trim();
    // The gate requirement is set on the website, on the Photo requirements tab
    // Set on the website, on the Photo requirements tab
    saveAdminTechnicians();
    showToast('Technician updated');
  }
  editingTechId = null;
  renderTechList();
});

document.getElementById('btnCancelTech').addEventListener('click', ()=>{
  editingTechId = null;
  renderTechList();
});

document.getElementById('btnDeleteTech').addEventListener('click', async ()=>{
  const t = adminTechnicians.find(x => x.id === editingTechId);
  if(!t) return;
  const confirmed = await confirmDialog('Are you sure you want to delete this technician? This cannot be undone.');
  if(!confirmed) return;
  const techId = t.id;
  adminTechnicians = adminTechnicians.filter(x => x.id !== techId);
  saveAdminTechnicians();
  // Any customers they were assigned to become unassigned
  let touched = false;
  customers.forEach(c=>{
    if(c.technicianId === techId){ c.technicianId = ''; touched = true; }
  });
  if(touched) await saveCustomers();
  editingTechId = null;
  selectedTechId = null;
  renderTechList();
  showToast(t.name + ' deleted');
});

document.getElementById('btnBackToTechList').addEventListener('click', ()=>{
  // A drag left unanswered is let go, as leaving Today's route does
  if(techOrderPending) endTechOrder();
  selectedTechId = null;
  renderTechList();
});




const HOME_TABS = DAYS_OF_WEEK;
let selectedHomeDay = DAYS_OF_WEEK[new Date().getDay()];
let weekOffset = 0;













document.getElementById('prevWeekBtn').addEventListener('click', ()=> stepDay(-1));
document.getElementById('nextWeekBtn').addEventListener('click', ()=> stepDay(1));

document.getElementById('pickDayBtn').addEventListener('click', ()=>{
  const input = document.getElementById('pickDayInput');
  const d = dateForWeekday(selectedHomeDay) || new Date();
  input.value = new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString().slice(0,10);
  if(typeof input.showPicker === 'function') input.showPicker();
  else input.click();
});

document.getElementById('pickDayInput').addEventListener('change', (e)=>{
  if(!e.target.value) return;
  const picked = new Date(e.target.value + 'T12:00:00');
  const today = new Date();
  // Work out how many weeks away that date's week is
  const startOfThisWeek = new Date(today);
  startOfThisWeek.setHours(0,0,0,0);
  startOfThisWeek.setDate(today.getDate() - today.getDay());
  const startOfPicked = new Date(picked);
  startOfPicked.setHours(0,0,0,0);
  startOfPicked.setDate(picked.getDate() - picked.getDay());
  weekOffset = Math.round((startOfPicked - startOfThisWeek) / (7 * 86400000));
  selectedHomeDay = DAYS_OF_WEEK[picked.getDay()];
  renderHomeList();
  window.scrollTo({top: 0, behavior: 'smooth'});
});



let fieldRouteOrder = lsGet('fieldRouteOrder') || {};
let draggedRouteCustomerId = null;











// ---------- Rescheduling ----------
























// ---------- Route order prompt ----------
let pendingOrderIds = null;
let orderBeforeDrag = null;
// Whose route is being looked at. It starts as the person signed in: being an
// admin gives access to every customer through the Customers tab, not a route
// made of everybody. Another technician's day can still be picked from the
// selector when there is a reason to look.
let adminViewTechId = '';
let adminRouteStarted = false;



document.getElementById('adminViewTech').addEventListener('change', (e)=>{
  adminViewTechId = e.target.value;
  hideOrderBanner();
  renderHomeList();
});





document.getElementById('orderTempBtn').addEventListener('click', async ()=>{
  if(techOrderPending) return techRouteOrderToday();
  if(!pendingOrderIds) return hideOrderBanner();
  const d = dateForWeekday(selectedHomeDay);
  const when = d ? d.toLocaleDateString(undefined, {weekday:'long', month:'short', day:'numeric'}) : selectedHomeDay;
  const ok = await confirmDialog('Keep this order for ' + when + ' only?', 'Yes, just today');
  if(!ok) return;
  fieldRouteOrder[orderKey(selectedHomeDay, isoForDay(selectedHomeDay))] = pendingOrderIds;
  saveFieldRouteOrder();
  hideOrderBanner();
  showToast('Order saved for this date only');
  renderHomeList();
});







// ---- The Technicians tab's order bar ----
// var: read by switchView, which can run before this line does
var techOrderPending = null;   // {techId, day, iso, ids, before}
var techOrderShown = [];














document.getElementById('orderPermBtn').addEventListener('click', ()=> techOrderPending ? techRouteOrderEveryWeek()
  : (isAdminUser() ? adminVersion_orderPerm() : techVersion_orderPerm()));



document.getElementById('orderCloseBtn').addEventListener('click', ()=> techOrderPending ? techRouteOrderPutBack()
  : (isAdminUser() ? adminVersion_orderClose() : techVersion_orderClose()));






// ---------- Water balance ----------




// Langelier Saturation Index — published water chemistry, implemented from
// the standard tables rather than anyone's branded version.
//
//   LSI = pH + temperature factor + calcium factor + alkalinity factor − TDS factor
//
// Around 0 is balanced. Below about -0.3 the water is aggressive and starts
// dissolving plaster and metal. Above about +0.3 it deposits scale.

// The accepted temperature table, in Fahrenheit. Interpolated between points
// rather than fitted to a curve, so it matches what the industry expects.
const TEMP_FACTORS = [
  [32, 0.0], [37, 0.1], [46, 0.2], [53, 0.3], [60, 0.4],
  [66, 0.5], [76, 0.6], [84, 0.7], [94, 0.8], [105, 0.9]
];


















// ---------- Tasks on the route ----------




// ---------- Tasks and work orders under their customer ----------




// The Replacements window on a filter clean (Oct 3): the usual parts to tick,
// any number of them, and a box for anything else. Done (or a tap outside)
// keeps what's ticked.
const REPLACEMENT_ITEMS = ['Cartridges', 'O-ring', 'Air relief valve', 'Drain plug', 'Clamp band', 'Spring barrel nut assembly'];











// The pool drain's own drawing (Oct 10, F1): a pool, the water low, an arrow down
let poolDrainIconN = 0;


























// ---------- The job page: a photo, notes, and Submit ----------
// Laid over the route rather than added as another screen, so Back and the
// phone's own back button keep working exactly as they do now. What's
// submitted stays on this phone for now; a place to keep submissions on the
// server comes later.
// Items to tick before Submit (Oct 20): each its own white tile with a bigger
// box and bold words; ticked, it turns pale teal with a teal border, so what's
// left stands out. The whole tile can be pressed.
// Before a pool drain (Nov 1): both ticked before Submit. They travel in
// doneExtraWork (the field the office already takes from the phones) and the
// website shows them under their own heading.
var DRAIN_CHECKS = ['Autofill valve turned off', 'Pump turned off'];
// A filter clean can't be submitted until this is ticked (Nov 16)
var FILTER_CHECKS = ['Air valve closed', 'Drain plug reinstalled'];
// The one check this was before it was split in two (Nov 16); jobs done then still show it
var FILTER_CHECK_OLD = 'Air valve closed and drain plug in place';










// A customer's service days: their main day, and any extra days for customers
// serviced more than once a week
// Which day's visit a service was for. A customer on two days (an extra day,
// or a leftover copy) used to share one "last serviced" date, so servicing one
// hid both and Reservice brought both back. Each service now notes the day it
// was for; a day hides the customer only once that day's own visit is done.
// Customers with no such note yet keep the old rule.
let visitRouteDay = null;












// ---- How often a customer is serviced (Oct 9) ----
// On the customer: frequency '' (every week), 'every2' / 'every3' / 'every4'
// (with freqStart, the Monday of a week they're serviced), 'monthly' (with
// freqMonthWeek 1 to 4 or 'last': which of that weekday in the month) or
// 'oncall' (never on the regular route; only a moved visit brings them).
// Only the regular service list follows it: work orders, filter cleans and
// tasks are their own items.
const FREQ_LABELS = {'': 'Every week', every2: 'Every other week', every3: 'Every 3 weeks', every4: 'Every 4 weeks',
  monthly: 'Once a month', oncall: 'On call'};










// ---- Which day the serviced list is showing ----
// Usually today, but a day can be stepped back through to put someone back on
// the route after the fact: a report sent on the wrong customer, or a pool
// that needs revisiting the next morning.
let servicedDayOffset = 0;              // 0 today, -1 yesterday, and so on







document.addEventListener('DOMContentLoaded', ()=>{
  const prev = document.getElementById('servicedPrevDay');
  if(prev) prev.addEventListener('click', ()=> stepServicedDay(-1));
  const next = document.getElementById('servicedNextDay');
  if(next) next.addEventListener('click', ()=> stepServicedDay(1));
});












// An admin's Serviced: whose services to show (everyone, or one technician;
// their own to start with). Returns the chosen technician's id, or '' for everyone.
var servicedTechChoice = null;

document.getElementById('servicedTechSel').addEventListener('change', (e)=>{
  servicedTechChoice = e.target.value;
  renderServicedList();
});



// ---- Corrections (Nov 8) ----
// Fixes a saved report: opens it in the normal visit pages, filled in, and saves
// the result as an EDITED entry beside the original. The visit itself (when it
// was done, how long it took, Today, the Serviced list) is not touched.
let correctionJob = null;























// The small line on an edited (or replaced) report, and the note the customer's email carries
let emailUpdateNote = '';















// ---------- Heads-up reminders ----------


// Reverses today's route — last stop becomes first. Useful when a technician
// starts from the far end of the run, or wants to come back the way they came.
// Pressing it again puts the route back, since reversing twice is the original.
document.getElementById('btnReverseRoute').addEventListener('click', ()=>{
  let route = [];
  try{ route = routeOrderToday(); }catch(e){ route = []; }
  if(route.length < 2){
    showToast('Nothing to reverse');
    return;
  }

  // Remember where the route started, so "Remove changes" can put it back —
  // the banner restores this rather than deleting the override, which would
  // fall back to some older saved order instead.
  orderBeforeDrag = route.map(c => c.id);

  const ids = orderBeforeDrag.slice().reverse();
  // Save it for this date straight away so the route on screen is the reversed
  // one, then offer the same choice a drag reorder does — keep it for today
  // only, or make it the order every week.
  fieldRouteOrder[orderKey(selectedHomeDay, isoForDay(selectedHomeDay))] = ids;
  saveFieldRouteOrder();
  // The banner goes up BEFORE the list redraws: renderHomeList resets the
  // remembered starting order unless a change is already pending, and doing it
  // the other way round left "Remove changes" with nothing to put back.
  showOrderBanner(ids);
  renderHomeList();
});

































let adminCustomerSearchTerm = '';





let editingCustomerId = null;

// ---------- Share a customer's address or contact (Oct 12, admins only) ----------




document.getElementById('ncShareBtn').addEventListener('click', ()=>{
  const c = customers.find(x => x && x.id === editingCustomerId);
  if(c) openShareCustomer(c);
});




document.getElementById('btnExportBackup').addEventListener('click', async ()=>{
  const backup = { exportedAt: new Date().toISOString(), customers: customers, readings: {}, spaReadings: {}, fountainReadings: {} };
  for(const c of customers){
    backup.readings[c.id] = await loadReadings(c.id, 'pool');
    backup.spaReadings[c.id] = await loadReadings(c.id, 'spa');
    for(const f of getValidFountains(c)){
      const key = c.id + ':' + f.id;
      backup.fountainReadings[key] = await loadFountainReadings(c.id, f.id);
    }
  }
  const blob = new Blob([JSON.stringify(backup, null, 2)], {type:'application/json'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  const dateStr = new Date().toISOString().slice(0,10);
  a.download = `poollog-backup-${dateStr}.json`;
  a.click();
  URL.revokeObjectURL(url);
  showToast('Backup downloaded');
});

document.getElementById('btnImportBackup').addEventListener('click', ()=>{
  document.getElementById('importBackupInput').click();
});

document.getElementById('importBackupInput').addEventListener('change', async (e)=>{
  const file = e.target.files[0];
  if(!file) return;
  try{
    const text = await file.text();
    const backup = JSON.parse(text);
    if(!backup || !Array.isArray(backup.customers)){
      showToast('That doesn\'t look like a valid backup file');
      e.target.value = '';
      return;
    }
    const confirmed = await confirmDialog('Restoring this backup will replace all customers and readings currently on this device. Continue?', 'Continue');
    if(!confirmed){ e.target.value = ''; return; }

    customers = backup.customers;
    await saveCustomers();
    readingsCache = {};
    const readingsData = backup.readings || {};
    for(const customerId of Object.keys(readingsData)){
      await saveReadings(customerId, readingsData[customerId], 'pool');
    }
    const spaReadingsData = backup.spaReadings || {};
    for(const customerId of Object.keys(spaReadingsData)){
      await saveReadings(customerId, spaReadingsData[customerId], 'spa');
    }
    const fountainReadingsData = backup.fountainReadings || {};
    for(const key of Object.keys(fountainReadingsData)){
      const [customerId, fountainId] = key.split(':');
      if(customerId && fountainId){
        await saveFountainReadings(customerId, fountainId, fountainReadingsData[key]);
      }
    }

    renderCustomerList();
    renderHomeList();
    showToast('Backup restored');
  }catch(err){
    showToast('Could not read that file — is it a Weir backup?');
  }
  e.target.value = '';
});




















// ---- The reports as rows (Oct 3) ----
// Like Service Reports on the website: the date, what it is, how long ago.
// Pressing a row opens the report right under it (the same report and buttons
// as before); pressing it again closes it.
const REPORT_ROWS_PAGE = 20;
let reportRowsCustomer = null, reportRowsList = [], reportRowsShown = REPORT_ROWS_PAGE, reportOpenKey = null;
let reportOpenSeq = 0, reportOpenedAt = 0;









document.getElementById('reportCustomerSelect').addEventListener('change', (e)=>{
  refreshDateSelector(e.target.value);
});
// Opening or closing a report, or choosing another customer, is a step Back
// can return to (Oct 3)
(function reportPlaces(){
  const rows = document.getElementById('reportRows');
  if(rows) rows.addEventListener('click', ()=> rememberPlace(), true);
  const search = document.getElementById('reportCustomerSuggestions');
  if(search) search.addEventListener('mousedown', ()=> rememberPlace(), true);
})();

let reportMode = 'serviced';   // the Report tab opens here by default



document.getElementById('btnReportModeReports').addEventListener('click', ()=> setReportMode('reports'));
document.getElementById('btnReportModeServiced').addEventListener('click', ()=> setReportMode('serviced'));







document.getElementById('reportCustomerSearch').addEventListener('focus', (e)=>{
  renderReportCustomerSuggestions(e.target.value);
});
document.getElementById('reportCustomerSearch').addEventListener('input', (e)=>{
  document.getElementById('btnClearReportCustomer').style.display = e.target.value ? 'flex' : 'none';
  renderReportCustomerSuggestions(e.target.value);
});
document.getElementById('reportCustomerSearch').addEventListener('blur', ()=>{
  setTimeout(hideReportCustomerSuggestions, 150);
});
document.getElementById('btnClearReportCustomer').addEventListener('click', ()=>{
  const input = document.getElementById('reportCustomerSearch');
  input.value = '';
  document.getElementById('reportCustomerSelect').value = '';
  document.getElementById('btnClearReportCustomer').style.display = 'none';
  hideReportCustomerSuggestions();
  // No customer, no reports: the rows, the open report and the date bar empty (Oct 3)
  reportRowsCustomer = null; reportRowsList = []; reportOpenKey = null;
  putReportBackHome();
  const rowsBox = document.getElementById('reportRows');
  if(rowsBox) rowsBox.innerHTML = '';
  const dateSel = document.getElementById('reportReadingSelect');
  if(dateSel) dateSel.innerHTML = '<option value="">mm/dd/yyyy</option>';
  availableReportDates = []; reportDateDays = [];
  document.getElementById('reportDateHint').style.display = 'none';
  input.focus();
});


let availableReportDates = [];
// Each report's calendar day, for the date picker (a work order's key isn't a date)
let reportDateDays = [];

document.getElementById('btnReportDatePicker').addEventListener('click', ()=>{
  const custId = document.getElementById('reportCustomerSelect').value;
  if(!custId){ showToast('Pick a customer first'); return; }
  if(availableReportDates.length === 0){ showToast('No reports for this customer yet'); return; }
  const input = document.getElementById('reportDateInput');
  const days = reportDateDays.map(x => x.day).filter(Boolean).sort();
  input.min = days[0];
  input.max = days[days.length - 1];
  const on = reportDateDays.find(x => x.key === document.getElementById('reportReadingSelect').value);
  input.value = on ? on.day : days[days.length - 1];
  if(typeof input.showPicker === 'function'){
    input.showPicker();
  } else {
    input.style.position = 'static';
    input.style.opacity = '1';
    input.style.width = 'auto';
    input.style.height = 'auto';
    input.style.pointerEvents = 'auto';
    input.focus();
  }
});

document.getElementById('reportDateInput').addEventListener('change', (e)=>{
  const picked = e.target.value;
  const custId = document.getElementById('reportCustomerSelect').value;
  const hint = document.getElementById('reportDateHint');
  const hit = reportDateDays.find(x => x.day === picked);
  if(hit){
    document.getElementById('reportReadingSelect').value = hit.key;
    hint.style.display = 'none';
    renderDateReport(custId, hit.key);
  } else {
    hint.textContent = 'No report on that date — the list above shows every date with a report.';
    hint.style.display = 'block';
  }
});

document.getElementById('reportKindFilter').addEventListener('change', ()=>{
  reportOpenKey = null; reportRowsShown = REPORT_ROWS_PAGE;
  const s0 = document.getElementById('reportReadingSelect'); if(s0) s0.value = '';
  putReportBackHome(); drawReportRows();
});
document.getElementById('reportReadingSelect').addEventListener('change', (e)=>{
  const custId = document.getElementById('reportCustomerSelect').value;
  // Back to "Pick a date": the open report closes (Oct 3)
  if(!e.target.value){ reportOpenKey = null; putReportBackHome(); drawReportRows(); return; }
  renderDateReport(custId, e.target.value);
});

let currentReportText = '';
let currentReportHtml = '';
let currentJobDelete = null;    // deletes the job report on screen, from the bin in the buttons (Dec 2)
let currentReportMeta = null;   // a job report's email subject and kind (Dec 2)
let currentReportPhotos = [];
let currentVisitCustomerId = null;

let visitTimerStart = null;
let visitTimerRunning = false;






let currentVisitFountainId = null;
let pendingVisit = null;
// pendingVisit shape: { customerId, neededSections: [ids], doneSections: { sectionId: readingId } }
// sectionId is 'pool', 'spa', or a fountain's id

// Extensible app-wide settings (Settings tab). Add new keys/defaults here as new options are built.
const DEFAULT_SETTINGS = { voiceModeEnabled: false, pushToTalkEnabled: true, micSide: 'right', showGatePhoto: true, showBeforePhotos: true, showAfterPhotos: true, allowRouteReorder: true, showWaterBalance: false, showTechniciansTab: true };
let appSettings = Object.assign({}, DEFAULT_SETTINGS, lsGet('settings') || {});


// Voice entry has been removed — the browser chimed on every restart and that
// sound can't be muted from a web app.
appSettings.voiceModeEnabled = false;







// Signing out with changes not yet at the office asks first (from the technician app)
document.getElementById('btnLogout').addEventListener('click', async ()=>{
  const pending = (typeof fieldPendingCount === 'function') ? fieldPendingCount() : 0;
  if(pending){
    const ok = await confirmDialog(pending + (pending === 1 ? ' change has' : ' changes have')
      + ' not reached the office yet. They stay on this phone and go up next time you sign in. Sign out anyway?',
      'Sign out');
    if(!ok) return;
  }
  adminLogout();
});




document.querySelectorAll('#micSideRow [data-micside]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    appSettings.micSide = btn.dataset.micside;
    saveSettings();
    renderMicSideButtons();
    if(typeof syncStepChrome === 'function') syncStepChrome();
    showToast('Microphone moved to the ' + btn.dataset.micside);
  });
});

document.getElementById('settingPushToTalk').addEventListener('change', (e)=>{
  appSettings.pushToTalkEnabled = e.target.checked;
  saveSettings();
  if(typeof syncStepChrome === 'function') syncStepChrome();
  showToast(appSettings.pushToTalkEnabled ? 'Voice entry button on' : 'Voice entry button off');
});











document.getElementById('settingTechniciansTab').addEventListener('change', (e)=>{
  appSettings.showTechniciansTab = e.target.checked;
  saveSettings();
  applyTechniciansTabVisibility();
  if(!appSettings.showTechniciansTab){
    const active = document.querySelector('.view.active');
    if(active && active.id === 'view-technicians') switchView('home');
  }
  showToast(appSettings.showTechniciansTab ? 'Technicians tab turned on' : 'Technicians tab turned off');
});


document.getElementById('settingQuickButtonsHere').addEventListener('change', (e)=>{
  appSettings.quickButtonsHere = e.target.checked;
  saveSettings();
  try{ renderAllConfigFields(); }catch(err){ weirProblem('renderMicSideButtons', err); }
  showToast(appSettings.quickButtonsHere ? 'Quick buttons on for this phone' : 'Quick buttons off for this phone');
});

document.getElementById('settingLeftHanded').addEventListener('change', (e)=>{
  appSettings.leftHanded = e.target.checked;
  appSettings.micSide = e.target.checked ? 'left' : 'right';
  saveSettings();
  if(typeof renderMicSideButtons === 'function') renderMicSideButtons();
  if(typeof syncStepChrome === 'function') syncStepChrome();
  applyLeftHanded();
  showToast(appSettings.leftHanded ? 'Left-handed mode on' : 'Left-handed mode off');
});

document.getElementById('settingRecentDosages').addEventListener('change', (e)=>{
  appSettings.showRecentDosages = e.target.checked;
  saveSettings();
  try{ renderAllConfigFields(); }catch(err){ weirProblem('renderMicSideButtons', err); }
  showToast(appSettings.showRecentDosages ? 'Chemicals added shown in the readings history' : 'Chemicals added hidden');
});

document.getElementById('settingRecentReadings').addEventListener('change', (e)=>{
  appSettings.showRecentReadings = e.target.checked;
  // Chemicals added follows it, on or off (Oct 2)
  appSettings.showRecentDosages = e.target.checked;
  const doses = document.getElementById('settingRecentDosages');
  if(doses) doses.checked = e.target.checked;
  saveSettings();
  try{ renderAllConfigFields(); }catch(err){ weirProblem('renderMicSideButtons', err); }
  showToast(appSettings.showRecentReadings ? 'Service history table shown on visits' : 'Service history table hidden on visits');
});

document.getElementById('settingWaterBalance').addEventListener('change', (e)=>{
  appSettings.showWaterBalance = e.target.checked;
  saveSettings();
  if(typeof renderWaterBalance === 'function') renderWaterBalance();
  showToast(appSettings.showWaterBalance
    ? 'Water balance shown on visits'
    : 'Water balance hidden');
});

document.getElementById('settingVoiceMode').addEventListener('change', (e)=>{
  appSettings.voiceModeEnabled = e.target.checked;
  saveSettings();
  applyVoiceModeSetting();
  showToast(appSettings.voiceModeEnabled ? 'Voice entry mode turned on' : 'Voice entry mode turned off');
});





let isFilterCleanVisit = false;











// Which service buttons are pressed on the visit open now. Kept here, not only
// on the buttons, because the buttons are rebuilt whenever the report is
// reopened — leaving for another tab and coming back used to un-press them, so
// the visit saved as not done, the report left it out and "last done" never
// moved. Cleared when the pool is saved or the report is cancelled.
let poolServicePressed = {customerId: null, on: {}};











let currentVisibleSection = null;





let currentVisitStep = 1;


// When "require readings" is on, every chemical field on the readings step
// must be filled before a tech can move forward.
// A field blocks progress if it's ticked Required on the website, or if the
// blanket "require readings" setting is switched on.




















// Labels for the fixed bottom bar, by step

















// ---------- Push to talk ----------
// One tap, one listen, one chime. Fills chemical readings and dosages for the
// current section wherever they live, so you can speak them from any step.
let pttRecognition = null;
let pttHolding = false;   // true while the mic button is held down
let pttListening = false;
let pttHeardSoFar = '';




// What people actually say out loud, mapped to the standard item keys.
// Custom items still match on their own label, so nothing is lost.
const SPOKEN_ALIASES = {
  chlorine:   ['free chlorine', 'free chloride', 'free cl', 'chlorine level', 'chlorine reading',
               'chlorine', 'chloride', 'chlorin', 'chlorene', 'clorine', 'chlor', 'f c', 'fc'],
  ph:         ['ph level', 'ph reading', 'ph balance', 'p h level', 'p h reading',
               'ph', 'p h', 'pee h', 'p age', 'peach', 'ph value'],
  alkalinity: ['total alkalinity', 'total alkaline', 'alkalinity level', 'alkalinity reading',
               'alkalinity', 'alkaline', 'alkalinty', 'alkalinety', 'alk', 'total alk',
               't a', 'ta level'],
  cya:        ['cyanuric acid', 'cyanuric', 'c y a', 'cya', 'stabilizer', 'stabiliser',
               'conditioner', 'cyanic acid', 'cynuric', 'sigh anuric', 'stab', 'cyan uric'],
  tds:        ['total dissolved solids', 't d s', 'tds', 'dissolved solids',
               'total solids', 'tee d s', 'dissolved solid', 'solids'],
  calcium:    ['calcium hardness', 'calcium hardness level', 'calcium', 'hardness',
               'hardness level', 'c h', 'calcium level', 'cal hardness', 'water hardness'],
  acid:       ['muriatic acid', 'muriatic', 'hydrochloric acid', 'hydrochloric',
               'acid', 'acid added', 'm a', 'mureatic', 'meriatic', 'muratic', 'acid demand'],
  tabs:       ['chlorine tabs', 'chlorine tablets', 'chlorine tab', 'tablets', 'tablet',
               'tabs', 'tab', 'pucks', 'puck', 'sticks', 'stick', 'three inch tabs',
               'trichlor tabs'],
  shock:      ['calcium hypochlorite', 'cal hypo', 'cal hypochlorite', 'shock treatment',
               'shock', 'shocked', 'di chlor', 'dichlor', 'tri chlor', 'trichlor',
               'granular shock', 'pool shock', 'shock added'],
  soda:       ['soda ash', 'sodium carbonate', 'ph up', 'ph increaser', 'ph riser',
               'soda', 'ash', 'sodash', 'increaser'],
  bicarb:     ['sodium bicarbonate', 'sodium bicarb', 'bicarbonate', 'bicarb',
               'baking soda', 'alkalinity up', 'alk up', 'alkalinity increaser',
               'buffer', 'bi carb'],
  algaecide:  ['algaecide', 'algecide', 'algicide', 'algae cide', 'algae side',
               'algae killer', 'algae treatment', 'algae', 'algy side', 'skillet',
               'sixty percent', 'polyquat'],
  phosphate:  ['phosphate remover', 'phosphate free', 'phosphates', 'phosphate',
               'phos free', 'phosfree', 'p r ten thousand', 'pr ten thousand',
               'p r 10000', 'pr 10000', 'p o four', 'po4', 'phosphate treatment',
               'remover'],
  salt:       ['salt level', 'salt reading', 'sodium chloride', 'salt cell reading',
               'salt', 'saline', 'salinity'],
  chlorinator:['liquid chlorine', 'sodium hypochlorite', 'liquid chlor', 'bleach',
               'liquid', 'chlorine liquid', 'jugs', 'gallons of chlorine', 'hypochlorite']
};







// ---- Voice-to-text for notes ----
var NOTE_MIC_QUIET_MS = 6000;          // this long with no speech heard: it stops
var noteMic = null;                    // the one listening now: {ta, btn, rec, lastHeard, timer}
var NOTE_MIC_SVG = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="22"/></svg>';
(function noteMicStyle(){
  const st = document.createElement('style');
  st.textContent = '.note-mic-wrap{position:relative;display:block;}'
    + '.note-mic-wrap > textarea{padding-right:46px;}'
    + '.note-mic{position:absolute;right:8px;bottom:10px;width:34px;height:34px;border-radius:50%;'
    + 'border:1.5px solid #A8CBE0;background:#fff;color:#0B6FA4;display:flex;align-items:center;justify-content:center;'
    + 'padding:0;cursor:pointer;-webkit-tap-highlight-color:transparent;}'
    + '.note-mic.on{background:#0B6FA4;border-color:#0B6FA4;color:#fff;animation:noteMicPulse 1.4s ease-in-out infinite;}'
    + '@keyframes noteMicPulse{0%,100%{box-shadow:0 0 0 0 rgba(11,111,164,0.45);}50%{box-shadow:0 0 0 7px rgba(11,111,164,0);}}';
  document.head.appendChild(st);
})();

// Spoken words tidied into written ones (Oct 2): "comma", "period", "question
// mark" and "new line" become the marks; "i" becomes "I"; each sentence
// starts with a capital; and a pause ends the sentence with a full stop
// unless it already has a mark. Phones' speech-to-text gives none of this.
const NOTE_MIC_MARKS = [
  [/\s*\b(full stop|period)\b\s*/gi, '. '],
  [/\s*\bcomma\b\s*/gi, ', '],
  [/\s*\bquestion mark\b\s*/gi, '? '],
  [/\s*\bexclamation (point|mark)\b\s*/gi, '! '],
  [/\s*\b(colon)\b\s*/gi, ': '],
  [/\s*\b(new line|next line)\b\s*/gi, '\n']
];





document.addEventListener('DOMContentLoaded', ()=> attachNoteMics(document));
setTimeout(()=> attachNoteMics(document), 0);
// Note boxes the app makes later (jobs, skips, customers) get one too
new MutationObserver(list => {
  for(const rec of list){
    rec.addedNodes.forEach(n => {
      if(n.nodeType !== 1) return;
      if(n.tagName === 'TEXTAREA') attachNoteMic(n);
      else if(n.querySelectorAll) attachNoteMics(n);
    });
  }
}).observe(document.documentElement, {childList: true, subtree: true});
// Leaving the app (or the screen locking) stops listening
document.addEventListener('visibilitychange', ()=>{ if(document.hidden) stopNoteMic(); });




// ---- Customer tab: WorkCenter (owners and admins) — Oct 2 ----
// Work orders and tasks made here are the same records the website's WorkCenter
// makes, sent to the office through pushOfficeWork. Quotes come later: they
// aren't kept on the server yet.
(function appWcStyle(){
  const st = document.createElement('style');
  st.textContent =
    '.seg-control{display:flex;background:var(--surface-alt, #EAF3F1);border-radius:9px;padding:3px;gap:2px;margin-bottom:14px;}'
  + '.history-type-btn{flex:1;border:1px solid transparent;background:transparent;color:var(--muted);padding:8px 10px;border-radius:7px;font-size:13px;font-weight:600;cursor:pointer;font-family:\'Inter\',sans-serif;}'
  + '.history-type-btn.active{background:#fff;color:var(--teal-deep);box-shadow:0 2px 5px rgba(11,36,34,0.18), 0 1px 1px rgba(11,36,34,0.10);border:1px solid rgba(11,36,34,0.07);}'
  + '#awc .inline-check{display:inline-flex;align-items:center;gap:7px;font-size:14px;font-weight:500;color:var(--ink);cursor:pointer;margin:0;white-space:nowrap;'
  // Plain text, as in the previews (Oct 19): inside a field these took the
  // field heading's small capitals, which ran them off the phone
  + 'font-family:\'Inter\',sans-serif;text-transform:none;letter-spacing:0;}'
  // Section headings in a light teal tag with black text, and no teal words,
  // as the website has had since Oct 20 (Oct 26: the WorkCenter only)
  + '#awc .field label:not(.inline-check){display:table;background:var(--teal-pale);color:var(--ink);padding:3px 9px;border-radius:6px;font-size:13px;margin-bottom:7px;}'
  + '#awc .btn-ghost,#awc .btn-secondary{color:var(--ink);}'
  + '#awc .awc-chip{display:inline-flex;align-items:center;gap:6px;padding:5px 6px 5px 11px;border-radius:999px;background:var(--teal-pale);color:var(--ink);font-size:13.5px;font-weight:600;}'
  + '#awc .awc-chip button{border:none;background:none;color:var(--rust);font-size:16px;line-height:1;width:24px;height:24px;padding:0;cursor:pointer;}'
  + '#awc .awc-suggest{display:none;position:absolute;left:0;right:0;z-index:40;background:#fff;border:1px solid var(--line);border-radius:10px;margin-top:4px;box-shadow:0 4px 14px rgba(15,46,46,0.14);max-height:240px;overflow-y:auto;}'
  + '#awc .awc-suggest div{padding:10px 12px;font-size:13.5px;cursor:pointer;border-bottom:1px solid var(--line);}'
  + '#awc .awc-line{display:flex;gap:6px;margin-bottom:6px;align-items:center;}'
  + '#awc .awc-line input{min-width:0;}'
  + '#awc .awc-x{border:none;background:none;color:var(--rust);font-size:18px;width:28px;height:28px;flex-shrink:0;padding:0;cursor:pointer;}'
  + '#awc .awc-row{padding:11px 2px;border-bottom:1px solid var(--line);}'
  + '#awc .awc-row:last-child{border-bottom:none;}'
  + '#awc .awc-small{width:auto;padding:5px 10px;font-size:12px;}'
  // The number as on the website: large, with a light # (Oct 2, style E)
  + '#awc .awc-num{display:inline-block;font-family:\'Space Grotesk\',\'Inter\',sans-serif;font-size:22px;font-weight:700;color:var(--ink);letter-spacing:-0.01em;white-space:nowrap;line-height:1;margin-left:auto;}'
  + '#awc .awc-num .num-hash{color:#A9BCB9;font-weight:500;}'
  + '.awc-pick-row{display:flex;align-items:center;gap:10px;padding:11px 8px;border-bottom:1px solid var(--line);font-size:14.5px;cursor:pointer;}'
  + '.awc-pick-row:last-child{border-bottom:none;}';
  document.head.appendChild(st);
})();

var awcKind = 'Quote';           // or 'Work Order' or 'Task'; opens on Estimate (Oct 15)
var awcView = 'main';            // main | current | history
var awcWoCustomers = [];         // customer ids on the work order
var awcTaskCustomers = [];       // customer ids on the task (optional)
var awcLineItems = [{description: '', qty: '', price: ''}];
var awcPickFilterCleans = function(){};
var awcQuoteCustomers = [];      // customer ids on the estimate (Oct 15)
var awcQuoteLines = [{description: '', qty: '', price: ''}];
var awcWoTechs = [];             // technician ids ticked
var awcTaskTechs = [];
var awcShown = 20;               // rows shown on Current / History before "Show more"
// Editing a task or work order opened from Current (Oct 2): its dates still to
// come, replaced on save. {kind: 'task'|'wo', ids, workOrderId, number, lastDate}
var awcEdit = null;





















// A different sub-tab in the WorkCenter starts at the top (Oct 30): Quote /
// Work Order / Task, Work Order / Current. The one already open stays put.
(function awcSubtabToTop(){
  let before = null;
  const sig = ()=> { try{ return awcKind + '|' + awcView; }catch(e){ return ''; } };
  const isTab = el => el && el.closest && el.closest('#awcKindRow button, #awcViewRow button');
  document.addEventListener('click', e=>{ before = isTab(e.target) ? sig() : null; }, true);
  document.addEventListener('click', e=>{
    if(before === null || !isTab(e.target)) return;
    const was = before; before = null;
    setTimeout(()=>{ if(sig() !== was) window.scrollTo({top: 0, behavior: 'auto'}); }, 0);
  });
})();











// ---------- Add a product or service from the app (Nov 1) ----------
// The website's Add line item window: category first, then a price and a
// description for repairs, products and services (and uncategorised), or a
// price, a unit and Extra charge chemical (abbreviation and colour) for
// chemicals. Saved into Products & Services and sent to the office.
var AWC_EXTRA_COLOURS = ['#C68A17', '#6B3E78', '#1F5E86', '#3E8F5F', '#A8386A', '#B8492E', '#8A5E0B', '#3E5560'];




// ---------- Quote (Oct 15) ----------






var AWC_QUOTE_ANSWER_DAYS = 30;

var AWC_QUOTE_EMAIL_DEFAULTS = {
  header: '', subheader: '',
  body: 'Hi {first name},\nHere\u2019s your estimate. Please review it when you have a chance, and let us know if you\u2019d like us to proceed.',   // above the items (Nov 1)
  closing: 'Questions, or ready to go ahead? Just reply to this email.',
  signoff: null, showContact: true
};



// Which quote codes have their breakdown on the server (so the email offers Download)
var awcQuoteCanDownload = {};














// Customers' answers, straight from the server, so the Quote tab is up to date
// even with no office computer open. Each answer is sent on to the office too.
var awcAnswersAt = 0;


















// ---------- Where a job goes in the route (Oct 23) ----------



var awcRpWo = null, awcRpTask = null;














































// Current: what's still on the routes, soonest first
// ---- Changing one from Current (Oct 19) ----
// Pressing a single work order or task on Current opens it underneath to
// change: the date, the ticks, the technician, and line items and notes (a
// work order) or what it is and its details (a task). Save changes updates that
// one visit or task, on the route and at the office; Cancel leaves it as it was.
let awcCurOpen = null;











// ---------- No typed-history suggestions in search boxes (Oct 25) ----------
// A customer search only ever suggests customers: the browser's memory of
// what was typed before, and the phone keyboard's word suggestions, are kept
// out of every search box. Each box gets a fresh name each time the page
// opens, so nothing typed into it before can be offered again.
// An empty date box says mm/dd/yyyy, as on a computer (Oct 27): an iPhone
// leaves it blank. A grey overlay, gone once there's a date, however the date
// was set.
(function datePlaceholders(){
  // Every date box you can see (Nov 2), not just the WorkCenter's two
  const isBox = el => el && el.tagName === 'INPUT' && el.type === 'date' && !/opacity:\s*0(?![.\d])|(^|[;\s])width:\s*0(?![.\d%a-z])|display:\s*none/.test(el.getAttribute('style') || '');
  const desc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  // Only where the phone draws nothing itself: a computer shows its own
  const own = !/iPhone|iPad|iPod|Android/i.test(navigator.userAgent) && !(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const wireOne = el=>{
    if(own || !isBox(el) || el.dataset.ph) return;
    el.dataset.ph = '1';
    const wrap = document.createElement('span');
    // As wide as the box was meant to be: a full-width box keeps the full width
    const auto = /width:\s*auto/.test(el.getAttribute('style') || '');
    const inFlexRow = el.parentElement && getComputedStyle(el.parentElement).display.indexOf('flex') !== -1 && getComputedStyle(el.parentElement).flexDirection.indexOf('row') === 0;
    wrap.style.cssText = 'position:relative;vertical-align:top;max-width:100%;'
      + (auto ? 'display:inline-flex;' : inFlexRow ? 'display:flex;flex:1 1 auto;min-width:0;' : 'display:flex;width:100%;');
    if(el.style.flex){ wrap.style.flex = el.style.flex; }
    el.parentNode.insertBefore(wrap, el);
    wrap.appendChild(el);
    const ph = document.createElement('span');
    ph.className = 'date-ph';
    ph.textContent = 'mm/dd/yyyy';
    ph.setAttribute('aria-hidden', 'true');
    // Covers the box up to its calendar icon, so nothing a phone draws shows through
    ph.style.cssText = 'position:absolute;left:2px;top:2px;bottom:2px;right:44px;display:flex;align-items:center;padding-left:11px;color:var(--muted);font-size:15px;pointer-events:none;background:#fff;border-radius:8px;';
    wrap.appendChild(ph);
    const show = ()=>{
      ph.style.display = desc.get.call(el) ? 'none' : 'flex';
      // Over the box itself, not any space below it
      if(el.offsetHeight){ ph.style.top = (el.offsetTop + 2) + 'px'; ph.style.bottom = 'auto'; ph.style.height = (el.offsetHeight - 4) + 'px'; }
    };
    Object.defineProperty(el, 'value', {configurable: true, get(){ return desc.get.call(el); }, set(v){ desc.set.call(el, v); show(); }});
    ['input', 'change', 'blur'].forEach(ev => el.addEventListener(ev, show));
    show();
    // Sized once it's on screen
    if(window.ResizeObserver){ try{ new ResizeObserver(show).observe(el); }catch(e){} }
  };
  const wire = ()=> document.querySelectorAll('input[type=date]').forEach(wireOne);
  // The WorkCenter is built the first time it's opened; windows come and go
  window.wireDatePlaceholders = wire;
  if(!own){
    const start = ()=>{
      wire();
      try{ new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n=>{
        if(n.nodeType !== 1) return;
        if(n.tagName === 'INPUT') wireOne(n); else if(n.querySelectorAll) n.querySelectorAll('input[type=date]').forEach(wireOne);
      }))).observe(document.body, {childList: true, subtree: true}); }catch(e){}
    };
    if(document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  }
})();
(function noTypedHistory(){
  const isSearch = el => el && el.tagName === 'INPUT' && /^(text|search)?$/i.test(el.getAttribute('type') || '')
    && (/search/i.test(el.id || '') || el.hasAttribute('data-search') || el.classList.contains('pdp-search')
        || /search|start typing|type a name|customer/i.test(el.getAttribute('placeholder') || ''));
  const fix = el=>{
    if(!isSearch(el) || el.dataset.noHistory) return;
    el.dataset.noHistory = '1';
    // "off" alone isn't enough for Chrome; a value it doesn't know turns its list off
    el.setAttribute('autocomplete', 'weir-search');
    el.setAttribute('autocorrect', 'off');
    el.setAttribute('autocapitalize', 'off');
    el.setAttribute('spellcheck', 'false');
    el.setAttribute('name', 'q' + Math.random().toString(36).slice(2, 10));
    el.setAttribute('data-lpignore', 'true');
    el.setAttribute('data-form-type', 'other');
  };
  const sweep = root => { if(root && root.querySelectorAll) root.querySelectorAll('input').forEach(fix); };
  sweep(document);
  document.addEventListener('DOMContentLoaded', ()=> sweep(document));
  try{
    new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n=>{
      if(n.nodeType !== 1) return;
      if(n.tagName === 'INPUT') fix(n); else sweep(n);
    }))).observe(document.documentElement, {childList: true, subtree: true});
  }catch(e){}
  // Caught as it's used too, for any box made some other way
  document.addEventListener('focusin', e => fix(e.target), true);
})();

// ---------- Calendar on the admin app's Today tab (Oct 25) ----------
// Today | Calendar at the top, like the Customers | WorkCenter row. The month
// mirrors the website's Calendar: filter cleans, pool drains, work orders and
// tasks on each day, coloured by where they're up to (grey not in the app,
// gold in the app, green done), for everyone or one technician. A phone is too
// narrow for names in each day, so each day shows a tag per kind with a count;
// a tap opens the day underneath with every name. The website's filter clean
// groups and drain calendar are read from the server for this (the phones
// don't otherwise keep them).
var acalMode = 'today', acalMonth = '', acalSel = '', acalTech = '', acalPick = false, acalPickYear = 0, acalJobMenu = false;
var acalSlide = 0, acalSwipedAt = 0;   // which way the month just moved by a swipe (1 next, -1 before), and when
var acalOffice = {filterGroups: null, drainCalendar: null, at: 0};
const ACAL_TAGS = {fc: ['FC', 'Filter cleans', '#FBF1DD', '#8A5E0B'], pd: ['PD', 'Drains', '#C3DEF3', '#174C78'],
  cr: ['CR', 'Clean & refill', '#8EC5F5', '#0D3A66'],   // overnight drain's second day (Nov 1)
  wo: ['WO', 'Work orders', '#E9EEF0', '#3E5560'], tk: ['TK', 'Tasks', '#C9EBC3', '#24601F']};
const ACAL_STATES = {'': ['Not in app', '#8A9795'], app: ['In the app', '#C68A17'], done: ['Done', '#2E8B57']};
if(CB_ON){ Object.keys(ACAL_TAGS).forEach(k=>{ const c = CB_JOB[ACAL_TAGS[k][0]]; if(c){ ACAL_TAGS[k][2] = c[0]; ACAL_TAGS[k][3] = c[1]; } }); Object.keys(ACAL_STATES).forEach(k=>{ ACAL_STATES[k][1] = CB_STATE[k]; }); }
















// ---------- Extra work on a job, from the calendar (Nov 3) ----------



// ---------- Move a job to another day (Nov 1) ----------





(function wireHomeTabs(){
  const a = document.getElementById('btnHomeTabToday'), b = document.getElementById('btnHomeTabCal');
  if(a) a.addEventListener('click', ()=> showHomeTab('today'));
  if(b) b.addEventListener('click', ()=> showHomeTab('calendar'));
})();


(function wireCustomerPanes(){
  const a = document.getElementById('btnCustPaneList'), b = document.getElementById('btnCustPaneWork');
  if(!a || !b) return;
  a.addEventListener('click', ()=> showCustomerPane('list'));
  b.addEventListener('click', ()=>{
    // Pressing WorkCenter always opens on Quote (Oct 15), unless something
    // opened from Current is being changed there
    const already = document.getElementById('custPaneWork');
    const showing = already && already.style.display !== 'none';
    if(!showing && !(typeof awcEdit !== 'undefined' && awcEdit)){ awcKind = 'Quote'; awcView = 'main'; awcShown = 20; }
    showCustomerPane('work');
  });
  // Opening a customer's form from anywhere brings the Customers side back
  const form = document.getElementById('newCustomerCard');
  if(form) new MutationObserver(()=>{
    if(form.style.display !== 'none') showCustomerPane('list');
  }).observe(form, {attributes: true, attributeFilter: ['style']});
})();


(function leftHandedStyle(){
  const st = document.createElement('style');
  st.textContent =
    'body.left-handed #btnReverseRoute{order:0;margin-left:0 !important;}'
  // The camera (Oct 28): Cancel on the right, Flash on the left, the switch
  // camera button at the top left; the same for recording a video
  + 'body.left-handed #camCancel{order:3;}body.left-handed #camShutter{order:2;}body.left-handed #camFlash{order:1;}'
  + 'body.left-handed #clipCancel{order:3;}body.left-handed #clipTimer{order:2;}body.left-handed #clipGo{order:1;}'
  + 'body.left-handed [data-camflip]{right:auto !important;left:14px !important;}'
  + 'body.left-handed #homeDayHeading{order:1;margin-left:auto;}'
  + 'body.left-handed #voiceModeIndicator{order:2;}'
  + 'body.left-handed #homeDateRow #prevWeekBtn,body.left-handed #techDateRow #techPrevDay{order:0;}'
  + 'body.left-handed #homeDateRow #nextWeekBtn,body.left-handed #techDateRow #techNextDay{order:1;}'
  + 'body.left-handed #homeDateRow #pickDayBtn,body.left-handed #techDateRow #techPickDay{order:2;}'
  + 'body.left-handed #homeDateRow #weekLabel,body.left-handed #techDateRow #techDayLabel{order:3;}'
  + 'body.left-handed #btnBackToTechList{order:0;}'
  + 'body.left-handed #techRouteCounts{order:1;justify-content:flex-end;}'
  + 'body.left-handed #servicedDayRow #servicedPrevDay{order:0;}'
  + 'body.left-handed #servicedDayRow #servicedNextDay{order:1;}'
  + 'body.left-handed #servicedDayRow #servicedDayLabel{order:2;}'
  + 'body.left-handed [data-step-head],body.left-handed [data-step-head-solo]{direction:rtl;}'
  + 'body.left-handed [data-step-head] > *,body.left-handed [data-step-head-solo] > *{direction:ltr;}'
  // The headings themselves right up against the right edge (Oct 1)
  + 'body.left-handed [data-step-head] > h2{text-align:right;justify-self:stretch !important;flex:1 1 auto;min-width:0;}'
  // The dates stay centred in the space right of their buttons; the day name
  // on Today's top row goes right against the right edge
  + 'body.left-handed #homeDayHeading{order:2 !important;margin-left:auto !important;text-align:right;}'
  + 'body.left-handed #voiceModeIndicator{order:1 !important;}'
  // Task tab (Nov 19): Clear left and Save for reuse right; left-handed keeps Save for reuse left
  + 'body.left-handed #awcSaveTemplate{order:0;}body.left-handed #awcTaskClear{order:1;}';
  document.head.appendChild(st);
})();

applyLeftHanded();

(function joinedCardStyle(){
  const st = document.createElement('style');
  st.textContent =
    // The thin line between parts is the upper card's own bottom edge, so the
    // tabs (which stay put while the page scrolls) keep a clean edge
    '#view-visit .card.join-top{border-bottom-left-radius:0;border-bottom-right-radius:0;margin-bottom:0;}'
  + '#visitTabsWrap.joined{margin-bottom:0;}'
  + '#view-visit > .card.join-mid{border-radius:0;border-top:none;margin-top:0;margin-bottom:0;box-shadow:none;}'
  + '#view-visit > .card.join-bottom{border-top-left-radius:0;border-top-right-radius:0;border-top:none;margin-top:0;}';
  document.head.appendChild(st);
})();

// Whenever a card on the visit appears or goes, the joins follow
(function watchVisitCards(){
  const view = document.getElementById('view-visit');
  if(!view) return;
  let pending = false;
  const again = ()=>{
    if(pending) return;
    pending = true;
    requestAnimationFrame(()=>{ pending = false; joinVisitCards(); });
  };
  new MutationObserver(again).observe(view, {attributes: true, attributeFilter: ['style'], subtree: false, childList: true});
  Array.from(view.children).forEach(ch =>
    new MutationObserver(again).observe(ch, {attributes: true, attributeFilter: ['style']}));
  again();
})();





(function wirePushToTalk(){
  const mic = document.getElementById('btnPushToTalk');
  if(!mic) return;

  // Stops the browser turning a long press into a text selection or callout
  mic.style.touchAction = 'none';
  mic.style.webkitUserSelect = 'none';
  mic.style.userSelect = 'none';
  mic.style.webkitTouchCallout = 'none';

  mic.addEventListener('touchstart', (e)=>{
    e.preventDefault();
    startPushToTalk();
  }, {passive:false});

  ['touchend','touchcancel'].forEach(ev=>{
    mic.addEventListener(ev, (e)=>{
      e.preventDefault();
      stopPushToTalk();
    }, {passive:false});
  });

  // Mouse equivalent so it behaves the same on a desktop
  mic.addEventListener('mousedown', (e)=>{
    e.preventDefault();
    startPushToTalk();
  });
  document.addEventListener('mouseup', ()=>{
    if(pttListening) stopPushToTalk();
  });

  // A click would fire after touchend and restart it, so swallow it
  mic.addEventListener('click', (e)=> e.preventDefault());
})();

// Never keep listening once the screen goes off or a visit ends
document.addEventListener('visibilitychange', ()=>{
  if(document.hidden && pttListening) stopPushToTalk();
});

document.getElementById('stepBarNext').addEventListener('click', ()=>{
  stepBarPressedAt = Date.now();
  const total = currentVisibleSection ? visitStepCardsFor(currentVisibleSection).length : 1;

  const photoMsg = missingRequiredPhoto();
  if(photoMsg){ showToast(photoMsg); flashRequired(visibleTakePhotoButtons()); return; }

  // On the last step the bar saves instead of advancing
  if(currentVisitStep >= total){
    const saveId = currentVisibleSection === 'pool' ? 'btnSaveReading'
      : (currentVisibleSection === 'spa' ? 'btnSaveSpaReading' : 'btnSaveFountainReading');
    const btn = document.getElementById(saveId);
    if(btn && !btn.disabled) btn.click();
    else if(btn){ showToast(gatePhotoRequired() && !gatePhotoController.getData()
      ? 'Take a closed gate photo first'
      : 'Take an after photo first'); flashRequired(visibleTakePhotoButtons()); }

    return;
  }
  const missing = missingReadingFields();
  if(missing.length){
    showToast(missing.length === 1
      ? 'Enter a reading for ' + missing[0].label + ' first'
      : missing.length + ' readings still needed');
    flagMissingReadings(missing);
    return;
  }
  goToVisitStep(currentVisitStep + 1);
});




// Remembers which step you were on for each section, so switching tabs and
// coming back returns you where you left off instead of restarting.
let visitStepBySection = {};

// All fountains share one set of input IDs, so a fountain's in-progress values
// are stashed here when you switch away and restored when you come back.
let fountainDraftValues = {};












let visitWakeLock = null;





document.addEventListener('visibilitychange', async ()=>{
  if(document.visibilityState === 'visible'
     && currentVisitCustomerId
     && appSettings.voiceModeEnabled
     && document.getElementById('view-visit').classList.contains('active')
     && !visitWakeLock){
    await requestVisitWakeLock();
  }
});


// ---------- Keeping a part-finished visit alive ----------
// Field values live only in the DOM, so leaving the visit view and coming back
// would otherwise lose them. Stash them on the way out, put them back on return.
let visitDraft = {customerId: null, values: {}, section: null, step: 1};
let visitLeftOpenFor = null;   // a report open when another tab was tapped




// ---------- A report in progress kept through the phone closing the app (Oct 14) ----------
// Tyrus took an after photo, turned the phone off, and the photo was gone. The
// phone had closed the app while it was off (phones do that to save power, and
// after the camera), and everything not yet saved lived only on screen. Now the
// report being done — what's typed, which step, and every photo taken — is kept
// on the phone as it changes, and brought back when the app opens again the
// same day. It's let go once the report is submitted or cancelled.
const VIP_DB = 'weirVisitInProgress', VIP_STORE = 'v', VIP_KEY = 'current';
let vipDbPromise = null, vipLastSig = '', vipRestoring = false, vipTimer = null;





// Kept as it changes: every couple of seconds while a report is open, and the
// moment the app is put away or the screen goes off
setInterval(()=>{ if(currentVisitCustomerId && currentViewName === 'visit') saveVisitInProgress(); }, 2000);
document.addEventListener('visibilitychange', ()=>{ if(document.hidden) saveVisitInProgress(); });
window.addEventListener('pagehide', ()=>{ saveVisitInProgress(); });
document.addEventListener('change', e=>{
  if(!currentVisitCustomerId) return;
  const v = document.getElementById('view-visit');
  if(v && e.target && v.contains(e.target)){ clearTimeout(vipTimer); vipTimer = setTimeout(saveVisitInProgress, 600); }
}, true);



document.addEventListener('visibilitychange', ()=>{
  if(document.hidden) return;
  setTimeout(()=>{
    try{
      if(currentViewName === 'home' && !vipRestoring && !busyForOpenOnToday()) restoreKeptReport(2);
    }catch(e){}
  }, 700);
});










// Readings saved during the visit currently open. A technician can save the
// pool, move on to the spa, then decide to cancel — and the pool reading is
// already in storage by then. Cancelling has to take those back out, or the
// customer ends up with half a report they were never meant to have.
let visitSavedReadings = [];






// ---------- Phone back button ----------
// Without a history entry to consume, Android's back gesture closes the app
// mid-visit. Keep one armed so back steps through the visit instead.
// Exactly ONE guard entry is kept in history at a time. Pushing on every view
// change piled up hundreds of entries, and browsers throttle pushState — once
// throttled the pushes silently failed, the stack ran dry, and Back closed the
// app. Tracking whether a guard is already armed keeps this to a handful of
// calls per session.
// Every Back press is answered by pushing a replacement entry, unconditionally.
// Counting entries was the weak point: if a push was ever refused the count
// drifted, the stack ran dry and the browser left the page. Pushing on every
// popstate means there is always exactly one entry waiting, whatever happened
// before, so Back can never close the app.
// A cushion of history entries, not one. Two fast Back presses are processed
// by the browser before our handler can push a replacement, so a single entry
// is consumed and the page is left. The cushion absorbs a burst; each Back
// press then tops it back up.
// How many places back the app remembers. Past this, Back does nothing.
const NAV_STACK_LIMIT = 40;     // Oct 3: places, not just tabs, so more of them

// Guard entries that Chrome will actually honour.
//
// Chrome's history manipulation intervention marks any history entry added
// WITHOUT a user gesture as skippable, and the hardware back button jumps
// straight past it. Pushing a replacement inside the popstate handler is not a
// gesture, so the guard was being ignored and the second Back press walked out
// of the app to the sign-in screen.
//
// A user gesture clears that flag for every same-document entry, so the guard
// has to be topped up during a real tap. That is what armBackButton does on
// pointerdown. Note this cannot be tested with history.back(), which ignores
// the intervention entirely — only the real button skips.
const GUARD_TARGET = 8;      // presses with no tap in between still have
                             // somewhere to land
let guardDepth = 0;





// Every tap re-arms the guard, and the gesture also un-marks entries Chrome
// had flagged as skippable. Capture phase, so it runs even where a handler
// stops propagation.
['pointerdown','touchstart','mousedown','keydown'].forEach(evt=>{
  document.addEventListener(evt, ()=>{ armBackButton(); }, true);
});

// Where the technician has actually been, so Back retraces their steps rather
// than guessing. Each entry is a place in the app they can be returned to.
const navStack = [];

// While Back is being handled, switching views must not record a new place —
// otherwise going back adds the place you just left, and Back bounces between
// two views forever instead of running out.
let navigatingBack = false;


const samePlace = (a, b) => !!a && !!b && JSON.stringify(a) === JSON.stringify(b);






let backPromptOpen = false;

// Coming back to the app is another chance to make sure there is something
// for Back to consume — a suspended tab can lose its history entry.
document.addEventListener('visibilitychange', ()=>{
  if(!document.hidden) armBackButton();
});
window.addEventListener('focus', ()=> armBackButton());
window.addEventListener('pageshow', ()=> armBackButton());

window.addEventListener('popstate', async ()=>{
  // One guard was just consumed. Do NOT push a replacement here: this is not a
  // user gesture, so Chrome would mark the new entry skippable and jump past it
  // on the next press — while guardDepth counted it as real. That mismatch is
  // exactly why the second press kept escaping to the sign-in screen. Just
  // count the loss honestly; the next tap tops the guard back up.
  guardDepth = Math.max(0, guardDepth - 1);
  navigatingBack = true;
  setTimeout(()=>{ navigatingBack = false; }, 0);

  // A photo open full size closes first. Falling through to the visit meant
  // Back reached the cancel-this-report prompt and threw the visit away.
  if(photoViewerOpen && typeof closePhotoViewer === 'function'){
    closePhotoViewer();
    return;
  }

  // The camera or video recorder open (Dec 31): Back is Cancel, and goes back to the
  // page it was opened from. It used to step the report back behind the camera.
  {
    const camCancel = document.getElementById('camCancel') || document.getElementById('clipCancel');
    if(camCancel && camCancel.isConnected){ camCancel.click(); return; }
  }

  // Picking several customers on Today: Back puts the list back to normal (Nov 6)
  if(typeof window.mselBack === 'function' && window.mselBack()) return;

  // The phone's Back in a correction is Cancel correction (Nov 16): the same
  // question as the on-screen button, on a job's page or a service report
  {
    const jp = openJobPage.open;
    if(jp && jp.isConnected && jp.style.display !== 'none' && jp.dataset.correcting === '1' && jp._cancelBtn){
      jp._cancelBtn.click();
      return;
    }
    if(currentViewName === 'visit' && correctionJob && correctionJob.customerId === currentVisitCustomerId){
      if(backPromptOpen) return;
      backPromptOpen = true;
      try{ await correctionAskCancel(); } finally { backPromptOpen = false; }
      armBackButton();
      return;
    }
  }

  if(currentViewName === 'visit'){
    if(currentVisitStep > 1){
      goToVisitStep(currentVisitStep - 1);
      return;
    }
    {
      const hereKey = currentVisibleSection === 'fountain' ? currentVisitFountainId : currentVisibleSection;
      const order = (pendingVisit && pendingVisit.customerId === currentVisitCustomerId
        && Array.isArray(pendingVisit.neededSections)) ? pendingVisit.neededSections : [];
      const at = order.indexOf(hereKey);
      if(at > 0){ showVisitSection(order[at - 1]); return; }
    }

    // Nothing entered means nothing to lose, so just leave — same as the
    // on-screen Return to route button.
    if(visitHasAnything()){
      if(backPromptOpen) return;
      backPromptOpen = true;
      let ok = false;
      try{
        ok = await confirmDialog(
          "This will remove all readings taken. Are you sure you'd like to cancel the report?",
          'Cancel report');
      } finally {
        backPromptOpen = false;
      }
      if(!ok){
        armBackButton();     // they stayed, so make sure a guard is ready
        return;
      }
      await discardVisitInProgress();
    }
    visitDraft = {customerId: null, values: {}, section: null, step: 1}; forgetVisitInProgress();
  visitLeftOpenFor = null;
    switchView('home');
    return;
  }

  // Back from a customer's profile always lands on the Customers list (Oct 16),
  // wherever the profile was opened from. It used to retrace past the list to
  // WorkCenter, because the list and the profile were remembered as one place.
  {
    const form = document.getElementById('newCustomerCard');
    if(currentViewName === 'customers' && form && form.style.display !== 'none'){
      editingCustomerId = null;
      hideCustomerForm();
      showCustomerPane('list');
      return;
    }
  }

  // A report opened from a visit's service history table goes back to that visit (Dec 3)
  if(currentViewName === 'report' && reportOpenedFrom && reportOpenedFrom.view === 'visit'){
    const from = reportOpenedFrom;
    reportOpenedFrom = null;
    if(customers.some(c => c.id === from.customerId)){ openVisit(from.customerId); return; }
  }

  // A report opened from a technician's route goes back to that route
  if(currentViewName === 'report' && reportOpenedFrom
     && reportOpenedFrom.view === 'technicians'){
    const tech = technicians.find(t => t.id === reportOpenedFrom.techId);
    const from = reportOpenedFrom;
    reportOpenedFrom = null;
    switchView('technicians');
    if(tech && typeof openTechRoute === 'function'){
      techRouteDay = from.day;
      techRouteWeekOffset = from.weekOffset || 0;
      openTechRoute(tech);
    }
    return;
  }

  // Anywhere else, retrace to wherever they came from. Falling back to the
  // route only when there is no history left to walk.
  reportOpenedFrom = null;
  const place = goBackOnePlace();
  if(place && place.view){
    await restorePlace(place);
    return;
  }

  // Nothing recorded left to go back to. Land on the route if they are
  // somewhere else, and otherwise do nothing at all — pressing Back on the
  // route should never sign them out.
  if(currentViewName !== 'home') switchView('home');
});

armBackButton();


// Is the day currently being viewed actually today? Visits can only be logged
// against the real date — browsing ahead or back is for planning, not working.










// Which bodies of water this customer already had serviced today. A visit
// reopened later in the day must not treat those as still outstanding —
// otherwise finishing the spa throws the technician back into the pool.
//
// Deliberately synchronous: readings come straight from localStorage, and
// making openVisit await here left pendingVisit unset for anything that
// called it without awaiting.










// ---------- Skipping a body of water ----------
// A spa drained for repairs, a fountain switched off for winter. The visit
// should carry on to the rest of the property rather than forcing a reading
// that is not there. Nothing is recorded for a skipped body — it simply does
// not appear in the report.





// Which skipped body the Skipped screen is showing (null when it isn't up).
// var: hideAllVisitSections can run before this line does.
var skippedScreenFor = null;






document.getElementById('btnSkippedRetake').addEventListener('click', async ()=>{
  if(!skippedScreenFor) return;
  const id = skippedScreenFor;
  // The app's own camera, straight back here; the phone's camera app only if it can't open
  try{
    const data = await captureFromCamera(900, 0.5);
    if(!data) return;
    saveSkipProofEntry(id, {photo: data});
    if(skippedScreenFor === id){
      renderSkippedPhoto(skipProofEntry(id));
      if(!skippedProofMissing(id)) document.getElementById('skippedNeed').style.display = 'none';
    }
  }catch(err){
    document.getElementById('skippedPhotoFile').click();
  }
});
document.getElementById('skippedPhotoFile').addEventListener('change', async (ev)=>{
  const f = ev.target.files && ev.target.files[0];
  ev.target.value = '';
  if(!f || !skippedScreenFor) return;
  try{
    const data = await resizeImageFile(f, 1200, 0.7);
    saveSkipProofEntry(skippedScreenFor, {photo: data});
    renderSkippedPhoto(skipProofEntry(skippedScreenFor));
    if(!skippedProofMissing(skippedScreenFor)) document.getElementById('skippedNeed').style.display = 'none';
  }catch(err){ showToast('That photo could not be read. Try again.'); }
});
document.getElementById('btnSkippedRemovePhoto').addEventListener('click', ()=>{
  if(!skippedScreenFor) return;
  saveSkipProofEntry(skippedScreenFor, {photo: null});
  renderSkippedPhoto(skipProofEntry(skippedScreenFor));
});
// The note saves as it's typed
document.getElementById('skippedNote').addEventListener('input', (ev)=>{
  if(!skippedScreenFor) return;
  saveSkipProofEntry(skippedScreenFor, {note: ev.target.value});
  if(!skippedProofMissing(skippedScreenFor)) document.getElementById('skippedNeed').style.display = 'none';
});
// Unskip: one tap puts it back on the report, at its first step
document.getElementById('btnUnskip').addEventListener('click', ()=>{
  const id = skippedScreenFor;
  if(!id || !pendingVisit) return;
  delete pendingVisit.doneSections[id];
  const kept = (lsGet('skipProof:' + currentVisitCustomerId) || []).filter(s => s.section !== id);
  if(kept.length) lsSet('skipProof:' + currentVisitCustomerId, kept);
  else lsRemove('skipProof:' + currentVisitCustomerId);
  skippedScreenFor = null;
  visitStepBySection[id] = 1;
  renderVisitSectionButtons();
  showVisitSection(id);
  const label = skippedLabel(id);
  showToast(label.charAt(0).toUpperCase() + label.slice(1) + ' back on the report');
});







// ---------- The visit package ----------














// Set by Save report: this visit is finished like any other, but no report
// goes to the customer
let visitSaveOnly = false;










// Every photo taken on this visit, in the order a customer would expect to see
// them. EmailJS takes several attachments — each is its own Variable Attachment
// in the template — so there is no reason to send only one.



// Ten photos to a report. Past that a report becomes a slideshow nobody
// scrolls through, and the email grows for no benefit. The office says so when
// more were taken than were sent.
const MAX_REPORT_PHOTOS = 15;     // up to three per step now

// What the visit had, against what could be read back off this phone. A photo
// whose stored copy will not come back is skipped in silence otherwise, which
// is how a seven-photo visit turned into a four-photo report.
let lastPhotoTally = {taken: 0, missing: []};
// Photos a reading holds that this phone can no longer produce
let photosNotOnThisPhone = [];









// The phone's position when the report is started and when its last page is
// reached, kept with the visit and saved on each of its reports. Asked for in
// the background so nothing waits on it; no permission or no fix just means
// that point is missing.
let visitLocation = {customerId: null, start: null, end: null};










// Fill these in with your EmailJS values (see setup instructions), then true one-press sending
// (no share sheet, no manual "To" field) will happen automatically instead of the fallbacks below.
const EMAILJS_PUBLIC_KEY = 'bfwHISvPYiHm3NP4i';
const EMAILJS_SERVICE_ID = 'service_6i1y90b';
const EMAILJS_TEMPLATE_ID = 'template_j8bfwfn';









// ---------- The emailed report ----------
















let jobEmailsSending = false;









let reportEmailsSending = false;

window.addEventListener('online', ()=>{ setTimeout(()=>{ try{ sendHeldReportEmails(); }catch(e){ weirProblem('sendHeldReportEmails', e); } }, 1500); });
setInterval(()=>{ try{ sendHeldReportEmails(); }catch(e){ weirProblem('sendHeldReportEmails', e); } }, 30000);









document.getElementById('btnEmailReport').addEventListener('click', async ()=>{
  const actions = document.getElementById('reportActions');
  await attemptAutoSend(actions.dataset.customerId, actions.dataset.type || 'pool', true);
});

document.getElementById('btnSharePhoto').addEventListener('click', async ()=>{
  const actions = document.getElementById('reportActions');
  if(!navigator.share){
    showToast('Sharing isn\'t supported on this device — open the photo and use Download photo');
    return;
  }
  if(!actions.dataset.photo){
    showToast('No photo on this reading');
    return;
  }
  await attemptAutoSend(actions.dataset.customerId, actions.dataset.type || 'pool', true);
});

document.getElementById('btnDeleteReport').addEventListener('click', async ()=>{
  const actions = document.getElementById('reportActions');
  if(actions.dataset.type === 'job'){ if(currentJobDelete) await currentJobDelete(); return; }
  const customerId = actions.dataset.customerId;
  const readingId = actions.dataset.readingId;
  const type = actions.dataset.type || 'combined';
  if(!customerId || !readingId) return;
  const confirmed = await confirmDialog(
    type === 'skipped'
      ? 'Delete this skipped-service record? This can\'t be undone.'
      : 'Delete this report? This will remove every reading included in it and can\'t be undone.'
  );
  if(!confirmed) return;

  if(type === 'skipped'){
    const skipList = await loadSkippedVisits(customerId);
    await saveSkippedVisits(customerId, skipList.filter(r => r.id !== readingId));
    showToast('Skipped-service record deleted');
    await refreshDateSelector(customerId);
    return;
  }

  const poolReadingId = actions.dataset.poolReadingId;
  const spaReadingId = actions.dataset.spaReadingId;
  let fountainReadings = [];
  try{ fountainReadings = JSON.parse(actions.dataset.fountainReadings || '[]'); }catch(e){ fountainReadings = []; }

  if(poolReadingId){
    const poolList = await loadReadings(customerId, 'pool');
    await saveReadings(customerId, poolList.filter(r => r.id !== poolReadingId), 'pool');
  }
  if(spaReadingId){
    const spaList = await loadReadings(customerId, 'spa');
    await saveReadings(customerId, spaList.filter(r => r.id !== spaReadingId), 'spa');
  }
  for(const ref of fountainReadings){
    const fList = await loadFountainReadings(customerId, ref.fountainId);
    await saveFountainReadings(customerId, ref.fountainId, fList.filter(r => r.id !== ref.readingId));
  }
  showToast('Report deleted');
  await refreshDateSelector(customerId);
});


let currentUser = null;
















init();








// ---------- Offline readiness ----------
// The point of this is that you can SEE the app is safe to use without signal,
// rather than finding out in front of a customer that it isn't.
let offlineReady = false;





window.addEventListener('online', showOfflineState);
window.addEventListener('offline', showOfflineState);

if('serviceWorker' in navigator){
  navigator.serviceWorker.ready.then(()=>{
    offlineReady = true;
    showOfflineState();
  }).catch(()=>{});
}



if('serviceWorker' in navigator){
  window.addEventListener('load', ()=>{
    navigator.serviceWorker.register('./sw.js').catch(()=>{});
  });
}







document.addEventListener('DOMContentLoaded', addPasswordReveals);
addPasswordReveals();








document.addEventListener('DOMContentLoaded', attachAllPhoneFormatting);
attachAllPhoneFormatting();


['Pool','Spa','Fountain'].forEach(T=>{
  const b = document.getElementById('btn' + T + 'Skip');
  if(b) b.addEventListener('click', ()=> skipBodyOfWater(T.toLowerCase()));
});

// Any button whose only content is a typed "×" is given a drawn × instead, now
// and whenever one is added later. It takes the button's own colour and scales
// with its text size, so it looks the same, just centred.
(function drawCloseMarks(){
  const SVG = '<svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1.6 1.6 L8.4 8.4 M8.4 1.6 L1.6 8.4" '
    + 'stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/></svg>';
  // A red × (one that removes or deletes something) is drawn as a bin instead
  // (Tyrus, Oct 2). Grey ×s that only clear a search box stay ×s.
  const BIN = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true" style="width:1.1em;height:1.1em;display:block;">'
    + '<path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" '
    + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';
  const isRed = btn=>{
    try{
      const m = getComputedStyle(btn).color.match(/\d+(\.\d+)?/g);
      if(!m) return false;
      const [r, g, b] = m.map(Number);
      return r > 140 && g < 120 && b < 100 && r - g > 60;
    }catch(e){ return false; }
  };
  // Every Delete / Remove button shows just the red bin too (Tyrus, Oct 2,
  // option C). Its words stay as the tooltip and the screen-reader label.
  // "Remove changes" undoes a reorder rather than removing anything, so it
  // keeps its words; so do Clear and Unassign all.
  const WORD = /^(delete|remove)(\s|$)/i;
  const KEEP_WORDS = /^remove changes$/i;
  const filled = btn=>{
    try{
      const bg = getComputedStyle(btn).backgroundColor;
      const m = bg.match(/[\d.]+/g);
      if(!m) return false;
      const [r, g, b, a] = m.map(Number);
      if(a === 0 || (m.length === 4 && a < 0.1)) return false;
      return !(r > 240 && g > 240 && b > 240);
    }catch(e){ return false; }
  };
  // In a pop-up window: a .confirm-overlay, or any full-screen fixed layer
  // holding a window (Edit customers, groups and the like)
  const inPopUp = btn=>{
    let n = btn && btn.parentElement;
    while(n && n !== document.body){
      if(n.classList && n.classList.contains('confirm-overlay')) return true;
      try{
        const cs = getComputedStyle(n);
        if(cs.position === 'fixed'){
          const r = n.getBoundingClientRect();
          const vw = Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth);
          const vh = Math.min(window.innerHeight, document.documentElement.clientHeight || window.innerHeight);
          if(r.width >= vw - 2 && r.height >= vh - 2) return true;
          // A window built into the page is hidden until opened, so it can't
          // be measured then: a fixed layer stacked over the page counts too
          if((parseInt(cs.zIndex, 10) || 0) >= 100) return true;
        }
      }catch(e){}
      n = n.parentElement;
    }
    return false;
  };
  // Small bins go inside tags (a chosen customer) and very tight spots
  const markBinSize = btn=>{
    // Only inside a tag (a chosen customer); everywhere else the full size,
    // whatever the button's own size was (Oct 2)
    const inTag = btn.parentElement && btn.parentElement.tagName === 'SPAN';
    if(inTag) btn.dataset.binSize = 's';
    else delete btn.dataset.binSize;
  };
  const convertWord = btn=>{
    if(!btn || btn.dataset.binWord === '1') return false;
    const words = (btn.textContent || '').replace(/\s+/g, ' ').trim();
    if(!WORD.test(words) || KEEP_WORDS.test(words)) return false;
    // Inside any pop-up window everything keeps its own words (Tyrus, Oct 2):
    // bins are for the pages and tabs only
    if(inPopUp(btn)) return false;
    btn.setAttribute('aria-label', words);
    btn.title = words;
    btn.innerHTML = BIN;
    btn.dataset.xDrawn = 'bin';
    btn.dataset.binWord = '1';
    markBinSize(btn);
    return true;
  };
  // A bin button given new words later (a label that changes) is checked again
  const wordsChanged = btn=>{
    if(btn && btn.dataset.binWord === '1' && btn.querySelector('svg') === null){
      delete btn.dataset.binWord;
      delete btn.dataset.xDrawn;
    }
  };
  const convert = btn=>{
    if(!btn) return;
    wordsChanged(btn);
    if(convertWord(btn)) return;
    if(btn.dataset.xDrawn || btn.childElementCount !== 0) return;
    if((btn.textContent || '').trim() !== '\u00d7') return;
    if(!btn.getAttribute('aria-label')) btn.setAttribute('aria-label', btn.title || 'Remove');
    const red = isRed(btn) && !inPopUp(btn);
    btn.innerHTML = red ? BIN : SVG;
    btn.dataset.xDrawn = red ? 'bin' : '1';
    if(red) markBinSize(btn);
  };
  const sweep = root => { if(root && root.querySelectorAll) root.querySelectorAll('button').forEach(convert); };
  sweep(document);
  new MutationObserver(list=>{
    list.forEach(m=>{
      if(m.type === 'characterData'){
        const host = m.target.parentElement && m.target.parentElement.closest ? m.target.parentElement.closest('button') : null;
        convert(host || m.target.parentElement); return;
      }
      if(m.target && m.target.tagName === 'BUTTON') convert(m.target);
      m.addedNodes.forEach(n=>{
        if(n.nodeType !== 1) return;
        if(n.tagName === 'BUTTON') convert(n); else sweep(n);
      });
    });
  }).observe(document.body, {childList: true, subtree: true, characterData: true});
})();

// Every window closes on a click outside it (Tyrus, Oct 2: the default from
// now on; replaces "windows close only from their own buttons"). The click on
// the dark area presses the window's own way out — Cancel, Close, Not now,
// or Done — so it behaves exactly as that button does. Only a click that
// starts and ends on the dark area counts: a drag from inside the window
// (selecting text) never closes it. A full-screen layer with no way out of
// its own (the sign-in screen) is left alone.
(function windowsCloseOnOutsideClick(){
  const isBackdrop = el=>{
    if(!el || el === document.body || el === document.documentElement) return false;
    const cs = getComputedStyle(el);
    if(cs.position !== 'fixed') return false;
    const r = el.getBoundingClientRect();
    // Measured against the page's visible area, not the window: on a computer
    // the scrollbar takes some width, so a full-screen layer is that much
    // narrower than window.innerWidth (Oct 2: outside clicks did nothing)
    const vw = Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth);
    const vh = Math.min(window.innerHeight, document.documentElement.clientHeight || window.innerHeight);
    const coversScreen = r.left <= 1 && r.top <= 1
      && r.right >= vw - 1 && r.bottom >= vh - 1;
    return coversScreen && el.children.length > 0;
  };
  const wayOut = layer=>{
    const btns = Array.from(layer.querySelectorAll('button')).filter(b => b.offsetParent !== null && !b.disabled);
    const words = b => ((b.textContent || '').trim() || b.getAttribute('aria-label') || '').toLowerCase();
    for(const want of [/^cancel$/, /^close$/, /^not now$/, /^back$/, /^done$/]){
      const hit = btns.find(b => want.test(words(b)));
      if(hit) return hit;
    }
    return null;
  };
  let downOn = null;
  ['mousedown', 'touchstart'].forEach(evt=>{
    document.addEventListener(evt, e=>{ downOn = isBackdrop(e.target) ? e.target : null; }, {capture: true, passive: true});
  });
  document.addEventListener('click', e=>{
    const layer = e.target;
    if(!isBackdrop(layer)) return;
    // A picture or video viewer, and Edit customers, close themselves
    if(layer.dataset && layer.dataset.closesOutside === '1') return;
    e.stopPropagation(); e.preventDefault();
    // The On my way windows only close by their own buttons (Oct 3)
    if(layer.dataset && layer.dataset.stayOpen === '1'){ downOn = null; return; }
    if(downOn !== layer){ downOn = null; return; }
    downOn = null;
    const way = wayOut(layer);
    if(way){ way.click(); return; }
    // A plain window with no button of its own: it simply goes
    if(layer.classList.contains('confirm-overlay')){
      if(layer.id) layer.style.display = 'none'; else layer.remove();
    }
  }, true);
})();


window.addEventListener('resize', setStickyTop);
setStickyTop();




document.addEventListener('visibilitychange', ()=>{ if(document.hidden) rememberLastPage(); });
window.addEventListener('pagehide', rememberLastPage);




// ---- Picking a suggestion puts the keyboard away (Oct 3) ----
// Anywhere a box offers suggestions as you type: once one is picked, the
// keyboard closes. Covers the drop-down lists (customer, address, WorkCenter
// customers) and the phone's own suggestion list on a box.
(function keyboardAwayOnPick(){
  const isList = el => el && el.closest && el.closest('[id*="uggest"], .awc-suggest');
  // After the list's own handler has run (some put the cursor back in the box)
  const away = ()=> setTimeout(()=>{
    const a = document.activeElement;
    if(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA')) a.blur();
  }, 60);
  // Some lists pick on press, some on release
  document.addEventListener('mousedown', e=>{ if(isList(e.target)) away(); }, true);
  document.addEventListener('click', e=>{ if(isList(e.target)) away(); }, true);
  document.addEventListener('input', e=>{ if(e.inputType === 'insertReplacementText') away(); }, true);
})();



// ---- Photo requirements in the app (Oct 3) ----
// The website's Photo requirements tab, brought across as it is (kept in its
// own scope so its names can't collide with the app's), working on the same
// technician records and company setup the website uses. Every change is sent
// to the office straight away; with no signal it's held and sent as soon as it
// can be, so the website and the phones follow within moments.
(function photoRequirementsInTheApp(){
  let technicians = [];
  let chemConfig = {};
  const reload = ()=>{
    technicians = lsGet('technicians') || [];
    chemConfig = lsGet('chemConfig') || {};
    ['pool', 'spa', 'fountain'].forEach(k=>{ if(!chemConfig[k]) chemConfig[k] = {chemicals: [], dosages: []}; });
  };
  reload();
  const displayName = n => String(n || '');
  const fullAddressFor = c => [c.address, c.city, c.state, c.zip].filter(Boolean).join(', ');
  function escapeSyncText(s){
    return String(s).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  }
  function nameWithAddress(el, c){
    const addr = fullAddressFor(c || {});
    el.innerHTML = '<span>' + esc(displayName((c && c.name) || '')) + '</span>'
      + '<span style="display:block;font-size:11.5px;font-weight:400;color:var(--muted);margin-top:1px;">'
      + esc(addr || 'No address on file') + '</span>';
  }
  function sortKeyName(name){ return displayName(name).toLowerCase(); }

  // ---- Sending to the office ----
  const TECH_FIELDS = ['photoOptional', 'photoRules', 'requireGatePhoto', 'requireSaltCellPhoto', 'requireSkipProof', 'requireSkipJobProof', 'allowVideo'];
  const SETUP_KEYS = ['photoEveryone', 'photoDefaults', 'chemConfig'];
  let seen = null;                       // what was last agreed with the office
  const snapshot = ()=>{
    const s = {techs: {}, setup: {}};
    (lsGet('technicians') || []).forEach(t=>{
      if(!t || !t.id) return;
      const f = {}; TECH_FIELDS.forEach(k => { f[k] = t[k] === undefined ? null : t[k]; });
      s.techs[t.id] = JSON.stringify(f);
    });
    SETUP_KEYS.forEach(k => { s.setup[k] = JSON.stringify(lsGet(k) === undefined ? null : lsGet(k)); });
    return s;
  };
  const queue = ()=> lsGet('photoReqToSend') || {techs: {}, setup: {}};
  // What changed here since it was last agreed: noted to send
  const noteChanges = ()=>{
    if(!seen) seen = snapshot();
    const now = snapshot(), q = queue();
    Object.keys(now.techs).forEach(id=>{
      if(now.techs[id] === seen.techs[id]) return;
      const a = JSON.parse(now.techs[id]), b = seen.techs[id] ? JSON.parse(seen.techs[id]) : {};
      q.techs[id] = q.techs[id] || [];
      TECH_FIELDS.forEach(k=>{ if(JSON.stringify(a[k]) !== JSON.stringify(b[k]) && q.techs[id].indexOf(k) === -1) q.techs[id].push(k); });
    });
    SETUP_KEYS.forEach(k=>{ if(now.setup[k] !== seen.setup[k]) q.setup[k] = true; });
    lsSet('photoReqToSend', q);
    seen = now;
  };
  let sending = false;
  async function sendPhotoRequirements(){
    if(sending || !deviceGet('session')) return;
    const q = queue();
    const techIds = Object.keys(q.techs || {}), keys = Object.keys(q.setup || {});
    if(!techIds.length && !keys.length) return;
    sending = true;
    const stamp = new Date().toISOString();
    try{
      for(const k of keys){
        const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {method: 'POST',
          body: JSON.stringify({p_kind: 'setup', p_id: k, p_changes: {value: {t: stamp, v: lsGet(k)}}, p_base: null})});
        if(!(res && res.ok)) return;
        const q2 = queue(); delete q2.setup[k]; lsSet('photoReqToSend', q2);
      }
      for(const id of techIds){
        const t = (lsGet('technicians') || []).find(x => x && String(x.id) === String(id));
        const q2 = queue();
        if(!t){ delete q2.techs[id]; lsSet('photoReqToSend', q2); continue; }
        const changes = {};
        (q2.techs[id] || []).forEach(k => { changes[k] = {t: stamp, v: t[k] === undefined ? null : t[k]}; });
        const res = await fieldAuthed('/rest/v1/rpc/push_record_fields', {method: 'POST',
          body: JSON.stringify({p_kind: 'technician', p_id: String(id), p_changes: changes, p_base: null})});
        if(!(res && res.ok)) return;
        const q3 = queue(); delete q3.techs[id]; lsSet('photoReqToSend', q3);
      }
    } catch(e){
    } finally { sending = false; }
  }
  let sendTimer = null;
  const sendSoon = ()=>{ clearTimeout(sendTimer); sendTimer = setTimeout(sendPhotoRequirements, 250); };
  function saveTechnicians(){
    lsSet('technicians', technicians);
    try{ loadAdminTechnicians(); }catch(e){ weirProblem('reloadAppChemConfig', e); }
    noteChanges(); sendSoon();
  }
  function saveChemConfig(){
    lsSet('chemConfig', chemConfig);
    try{ reloadAppChemConfig(); }catch(e){ weirProblem('reloadAppChemConfig', e); }
    noteChanges(); sendSoon();
  }
const PHOTO_BODIES = [['pool', 'Pool'], ['spa', 'Spa'], ['fountain', 'Extra']];

// Which step's technician list is open, if any
let photoStepOpen = null;

// A technician's own photo requirements: which step, for which body of water.
// Kept on their profile, which is what the phones already read.
function photoRuleFor(tech, step, bodyKey){
  const rules = tech && tech.photoRules;
  return !!(rules && rules[step] && rules[step][bodyKey] === true);
}

// ---------- Everyone ----------
// A company setting, not a shortcut: it covers every technician, including
// ones added later. {step: {pool, spa, fountain, gate, skip, optional}}.
// Until the company sets anything, the after photo is required on pools.
const PHOTO_EVERYONE_START = {after: {pool: true}};
function photoEveryone(){
  const saved = lsGet('photoEveryone');
  return saved && typeof saved === 'object' ? saved : JSON.parse(JSON.stringify(PHOTO_EVERYONE_START));
}
function photoEveryoneOn(step, key){
  const all = photoEveryone();
  return !!(all[step] && all[step][key] === true);
}
var setPhotoEveryone = function(step, key, on){
  const all = photoEveryone();
  all[step] = all[step] || {};
  if(step === 'skipjob') all[step][key] = !!on;      // on by default, so "off" is written down
  else if(on) all[step][key] = true; else delete all[step][key];
  lsSet('photoEveryone', all);
};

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

// ---------- What a photo is for everyone, before exceptions ----------
// Three states rather than two:
//   off       the step never appears
//   optional  the step appears, and can be walked past
//   required  the step appears and must be done
//
// A technician can be raised to required or dropped to off on their own. Left
// alone, they follow the row.
const PHOTO_STATES = ['off', 'optional', 'required'];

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

    // One line (Oct 3): a long name fades out before the count rather than
    // pushing it down a line
    const head = document.createElement('div');
    head.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;'
      + 'flex-wrap:nowrap;padding:4px 0;';

    const left = document.createElement('div');
    left.style.cssText = 'display:flex;align-items:center;gap:8px;min-width:0;flex:1 1 auto;';
    const name = document.createElement('div');
    const fade = 'linear-gradient(to right, #000 calc(100% - 26px), transparent)';
    name.style.cssText = 'font-size:14px;font-weight:600;color:var(--ink);white-space:nowrap;overflow:hidden;'
      + 'min-width:0;flex:1 1 auto;-webkit-mask-image:' + fade + ';mask-image:' + fade + ';'
      + (entry.task ? 'cursor:pointer;' : '');
    name.textContent = entry.label;
    if(!entry.task) name.title = entry.label;
    setTimeout(()=> marqueeIfCut(name), 0);      // scrolls if it's cut off (Oct 3)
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
      edit.style.cssText = 'width:auto;padding:5px 10px;font-size:12px;flex-shrink:0;';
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
      x.style.cssText = 'width:24px;height:26px;font-size:13px;border-radius:7px;flex-shrink:0;';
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

// The window for adding one, or changing one that exists
let photoTaskEditing = null;
const photoTaskCustomers = new Set();

function renderPhotoTaskCustomers(){
  const box = document.getElementById('photoTaskCustList');
  const count = document.getElementById('photoTaskCustCount');
  if(!box) return;
  if(count) count.textContent = photoTaskCustomers.size ? photoTaskCustomers.size + ' chosen' : 'All customers';
  const term = (document.getElementById('photoTaskCustSearch').value || '').trim().toLowerCase();
  const list = customers.filter(c => c.active !== false && !c.oneTime)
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

// Saving from the window, and the buttons around it
document.addEventListener('DOMContentLoaded', ()=>{
  const add = document.getElementById('btnAddCustomPhoto');
  if(add) add.addEventListener('click', ()=> openPhotoTask(null));

  // Before or after the readings, not both: ticking one clears the other
  const beforeBox = document.getElementById('photoTaskBefore');
  const afterBox = document.getElementById('photoTaskAfter');
  if(beforeBox && afterBox){
    beforeBox.addEventListener('change', ()=>{ if(beforeBox.checked) afterBox.checked = false; });
    afterBox.addEventListener('change', ()=>{ if(afterBox.checked) beforeBox.checked = false; });
  }

  const cancel = document.getElementById('btnCancelPhotoTask');
  if(cancel) cancel.addEventListener('click', closePhotoTask);
  const custSearch = document.getElementById('photoTaskCustSearch');
  if(custSearch) custSearch.addEventListener('input', renderPhotoTaskCustomers);
  const overlay = document.getElementById('photoTaskOverlay');

  // Enter saves, the same as pressing the button
  const typed = document.getElementById('photoTaskLabel');
  if(typed) typed.addEventListener('keydown', e=>{
    if(e.key === 'Enter'){
      e.preventDefault();
      const btn = document.getElementById('btnSavePhotoTask');
      if(btn) btn.click();
    }
  });

  const save = document.getElementById('btnSavePhotoTask');
  if(save) save.addEventListener('click', ()=>{
    const err = document.getElementById('photoTaskError');
    const say = t => { err.textContent = t || ''; err.style.display = t ? 'block' : 'none'; };
    const label = (document.getElementById('photoTaskLabel').value || '').trim();
    const when = {before: document.getElementById('photoTaskBefore').checked,
                  after: document.getElementById('photoTaskAfter').checked};
    const bodies = {pool: document.getElementById('photoTaskPool').checked,
                    spa: document.getElementById('photoTaskSpa').checked,
                    fountain: document.getElementById('photoTaskExtra').checked};
    if(!label){ say('Give it a name, so the technician knows what to photograph.'); return; }
    if(!when.before && !when.after){ say('Choose whether it comes before or after the readings.'); return; }
    if(!bodies.pool && !bodies.spa && !bodies.fountain){ say('Choose at least one body of water.'); return; }

    const task = photoTaskEditing || {id: 'cp_' + Date.now()};
    task.label = label;
    task.when = when;
    task.bodies = bodies;
    // Only the customers ticked; none ticked means everyone
    task.customerIds = Array.from(photoTaskCustomers);
    savePhotoTask(task);

    // A body of water no longer ticked should not leave requirements behind
    technicians.forEach(t=>{
      if(!t.photoRules || !t.photoRules[task.id]) return;
      PHOTO_BODIES.forEach(([key])=>{ if(!bodies[key]) delete t.photoRules[task.id][key]; });
    });
    saveTechnicians();

    closePhotoTask();
    renderPhotoRequirements();
    showToast(photoTaskEditing ? 'Saved' : 'Added \u2014 now choose who has to take it');
  });

});

// Switches the Readings and Dosages screen between its two roles: the default
// lists every customer inherits, and one customer's own setup.

  // Everyone and the old defaults are saved with lsSet: noted after each change
  const _setPhotoEveryone = setPhotoEveryone;
  setPhotoEveryone = function(step, key, on){ _setPhotoEveryone(step, key, on); noteChanges(); sendSoon(); };

  const _render = renderPhotoRequirements;
  function show(){
    if(!lsGet('photoReqToSend') || !Object.keys((lsGet('photoReqToSend') || {}).techs || {}).length) seen = snapshot();
    reload();
    _render();
    lastDrawn = JSON.stringify([lsGet('technicians'), lsGet('photoEveryone'), lsGet('chemConfig')]);
  }
  let lastDrawn = '';
  window.renderAppPhotoRequirements = show;

  // The two tabs on the Technicians page
  // Styled as the app's other sub-tabs: the chosen one solid, the other outlined
  document.querySelectorAll('#techMainTabs [data-techmain]').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      document.querySelectorAll('#techMainTabs [data-techmain]').forEach(b => { b.className = 'btn ' + (b === btn ? 'btn-primary' : 'btn-ghost'); });
      const photos = btn.dataset.techmain === 'photos';
      const card = document.getElementById('photoRequireCard');
      document.getElementById('view-technicians').classList.toggle('photos-mode', photos);
      if(photos){
        ['techListCard', 'techFormCard', 'techRouteCard'].forEach(id=>{ const el = document.getElementById(id); if(el) el.style.display = 'none'; });
        if(card) card.style.display = 'block';
        show();
      } else {
        if(card) card.style.display = 'none';
        try{ renderTechList(); }catch(e){ weirProblem('closePhotoTask', e); }
      }
    });
  });

  // Sent as soon as there's signal; and while the tab is open, what the office
  // changes shows up here too
  setInterval(()=>{
    sendPhotoRequirements();
    const card = document.getElementById('photoRequireCard');
    if(!card || card.style.display === 'none' || !card.offsetParent) return;
    if(document.getElementById('photoTaskOverlay').style.display === 'flex') return;
    const q = lsGet('photoReqToSend') || {};
    if(Object.keys(q.techs || {}).length || Object.keys(q.setup || {}).length) return;
    const now = JSON.stringify([lsGet('technicians'), lsGet('photoEveryone'), lsGet('chemConfig')]);
    if(now !== lastDrawn) show();
  }, 3000);
  window.addEventListener('online', sendPhotoRequirements);
})();

// ---- What was done at the pool (Oct 3) ----
// Thin wide buttons: tap what was done; tapped ones go into the report. Pool
// only. They sit just under the After Photos heading — or, when this
// technician has no after photo, at the top of the pool's last page, just
// under the tabs.
const SERVICE_TASKS = ['Skimmer basket emptied', 'Pump basket emptied', 'Pool skimmed', 'Walls brushed'];
const SERVICE_TASK_FIELDS = {'Skimmer basket emptied': 'skimmerBasketEmptied', 'Pump basket emptied': 'pumpBasketEmptied',
  'Pool skimmed': 'poolSkimmed', 'Walls brushed': 'wallsBrushed'};
let visitTasksDone = [];
let poolSaltCellEl = null;
let speechDeviceReady = false;
setTimeout(()=>{ try{ speechPrepareDevice(); }catch(e){} }, 3000);
window.addEventListener('online', ()=>{ try{ speechPrepareDevice(); }catch(e){} });
let lastNonVisitView = 'home';


// ---- Notes above the after photos (Oct 3) ----
// On a body of water's last page, its notes sit between what's at the top
// (the pool's service buttons) and the after photos, which come last. With no
// after photos on that page they stay where they are, under the buttons.
const NOTES_PLACES = [['pool', 'inNotes', 'visitPoolPhotoSection', 'visitPoolSaveSection'],
  ['spa', 'inSpaNotes', 'visitSpaPhotoSection', 'visitSpaSaveSection'],
  ['fountain', 'inFountainNotes', 'visitFountainPhotoSection', 'visitFountainSaveSection']];



// Nov 1: anywhere in the app, a line cut off with dots slides the same way:
// job rows on Technicians and Today, addresses, the drop-downs, lists in
// windows. Checked shortly after anything on the page changes, after a press,
// when the phone turns, and on coming back to the app. A line only moves while
// it doesn't fit.
(function slideCutTextEverywhere(){
  let queued = false;
  const pass = ()=>{
    queued = false;
    document.querySelectorAll('[style*="ellipsis"]').forEach(el=>{
      try{
        if(!el.clientWidth || !el.getClientRects().length) return;      // not on screen
        if(el.matches('input, textarea, select') || el.querySelector('input, textarea, select, button')) return;
        const inner = el.querySelector(':scope > .marquee-inner');
        const w = inner ? inner.scrollWidth : el.scrollWidth;
        const sig = el.clientWidth + ':' + w + ':' + (el.textContent || '').length;
        if(el.dataset.mqSig === sig) return;                            // nothing changed
        el.dataset.mqSig = sig;
        if(w > el.clientWidth + 1 || el.classList.contains('marquee-on')){
          el.classList.add('mq-auto');
          marqueeIfCut(el);
        }
      }catch(e){}
    });
  };
  const queue = ()=>{ if(!queued){ queued = true; setTimeout(pass, 150); } };
  const start = ()=>{
    try{ new MutationObserver(queue).observe(document.body, {childList: true, subtree: true, characterData: true}); }catch(e){}
    queue();
  };
  if(document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  window.addEventListener('resize', queue);
  document.addEventListener('click', ()=> setTimeout(queue, 60), true);
  document.addEventListener('visibilitychange', ()=>{ if(!document.hidden) queue(); });
})();


// Colour-blind mode switch in Settings (Nov 1), with its colours shown under it
(function colourBlindSetting(){
  const box = document.getElementById('settingColourBlind');
  if(!box) return;
  box.checked = CB_ON;
  box.addEventListener('change', ()=>{ try{ showToast(box.checked ? 'Color-blind mode on' : 'Color-blind mode off'); }catch(e){} setColourBlind(box.checked); });
  const key = document.getElementById('colourBlindKey');
  if(key) [['FC', 'Filter clean'], ['PD', 'Drain'], ['CR', 'Clean & refill'], ['WO', 'Work order'], ['TK', 'Task']].forEach(([t, w])=>{
    const c = CB_JOB[t];
    const s = document.createElement('span');
    s.style.cssText = 'font-size:11.5px;font-weight:700;padding:3px 8px;border-radius:6px;background:' + c[0] + ';color:' + c[1] + ';';
    s.textContent = w;
    key.appendChild(s);
  });
})();

// ---------- Our own little calendar for date boxes (Nov 1) ----------
// The browser's own calendar filled in the 1st of each month as you moved
// between months, and anything watching the box acted on it. This one only
// picks a date when a day is pressed. On a computer (a mouse), the calendar
// icon in every date box opens it, and so does anything that asked for the
// browser's calendar. Phones keep their own date picker. Typing a date into
// the box works as before.
(function weirDatePopup(){
  let fine = false;
  try{ fine = window.matchMedia('(pointer: fine)').matches; }catch(e){}
  if(!fine) return;
  const css = document.createElement('style');
  css.textContent = 'input[type=date]::-webkit-calendar-picker-indicator{pointer-events:none;}'
    + '.weir-datepop{position:fixed;z-index:2147483000;width:252px;background:var(--card,#fff);border:1px solid var(--line);border-radius:12px;'
    + 'box-shadow:0 12px 30px rgba(14,74,77,.22);padding:10px;font-family:Inter,system-ui,sans-serif;color:var(--ink);user-select:none;}'
    + '.weir-datepop .dp-head{display:flex;align-items:center;gap:6px;margin-bottom:6px;}'
    + '.weir-datepop .dp-head b{flex:1;text-align:center;font-size:14px;}'
    + '.weir-datepop button{all:unset;box-sizing:border-box;cursor:pointer;text-align:center;}'
    + '.weir-datepop .dp-arrow{width:30px;height:30px;border-radius:8px;border:1px solid var(--line);font-size:17px;line-height:28px;}'
    + '.weir-datepop .dp-arrow:hover{background:var(--teal-pale);}'
    + '.weir-datepop .dp-grid{display:grid;grid-template-columns:repeat(7,1fr);gap:2px;}'
    + '.weir-datepop .dp-wd{font-size:10.5px;font-weight:700;color:var(--muted);text-align:center;padding:3px 0;}'
    + '.weir-datepop .dp-day{height:31px;border-radius:8px;font-size:13px;line-height:31px;}'
    + '.weir-datepop .dp-day:hover{background:var(--teal-pale);}'
    + '.weir-datepop .dp-day.today{box-shadow:inset 0 0 0 1.5px var(--teal-deep);font-weight:700;}'
    + '.weir-datepop .dp-day.on{background:var(--teal-deep);color:#fff;font-weight:700;}'
    + '.weir-datepop .dp-day.off{color:#C2CFCC;cursor:default;background:none;}'
    + '.weir-datepop .dp-foot{display:flex;justify-content:space-between;margin-top:8px;padding-top:8px;border-top:1px solid var(--line);}'
    + '.weir-datepop .dp-link{font-size:12.5px;font-weight:700;color:var(--teal-deep);padding:4px 6px;border-radius:6px;}'
    + '.weir-datepop .dp-link:hover{background:var(--teal-pale);}';
  (document.head || document.documentElement).appendChild(css);
  const pad = n => String(n).padStart(2, '0');
  const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  let pop = null, forInput = null, swallow = false;
  const close = ()=>{ if(pop){ pop.remove(); pop = null; forInput = null; } };
  window.weirCloseDatePopup = close;
  function open(input){
    close();
    forInput = input;
    const val = /^\d{4}-\d{2}-\d{2}$/.test(input.value) ? input.value : '';
    const start = val ? new Date(val + 'T12:00:00') : new Date();
    let y = start.getFullYear(), m = start.getMonth();
    pop = document.createElement('div');
    pop.className = 'weir-datepop';
    const draw = ()=>{
      const today = iso(new Date());
      const min = input.min || '', max = input.max || '';
      pop.innerHTML = '';
      const head = document.createElement('div'); head.className = 'dp-head';
      const arrow = (t, d, label)=>{
        const b = document.createElement('button'); b.type = 'button'; b.className = 'dp-arrow'; b.textContent = t; b.setAttribute('aria-label', label);
        // Moving between months picks nothing
        b.addEventListener('click', e=>{ e.stopPropagation(); m += d; if(m < 0){ m = 11; y--; } if(m > 11){ m = 0; y++; } draw(); });
        return b;
      };
      const title = document.createElement('b');
      title.textContent = new Date(y, m, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'});
      head.appendChild(arrow('‹', -1, 'Previous month')); head.appendChild(title); head.appendChild(arrow('›', 1, 'Next month'));
      pop.appendChild(head);
      const grid = document.createElement('div'); grid.className = 'dp-grid';
      ['S', 'M', 'T', 'W', 'T', 'F', 'S'].forEach(w=>{ const c = document.createElement('div'); c.className = 'dp-wd'; c.textContent = w; grid.appendChild(c); });
      const first = new Date(y, m, 1).getDay();
      for(let i = 0; i < first; i++) grid.appendChild(document.createElement('div'));
      const days = new Date(y, m + 1, 0).getDate();
      for(let d = 1; d <= days; d++){
        const day = y + '-' + pad(m + 1) + '-' + pad(d);
        const b = document.createElement('button'); b.type = 'button';
        const off = (min && day < min) || (max && day > max);
        b.className = 'dp-day' + (day === today ? ' today' : '') + (day === input.value ? ' on' : '') + (off ? ' off' : '');
        b.textContent = d;
        if(!off) b.addEventListener('click', e=>{ e.stopPropagation(); pick(day); });
        grid.appendChild(b);
      }
      pop.appendChild(grid);
      const foot = document.createElement('div'); foot.className = 'dp-foot';
      const clear = document.createElement('button'); clear.type = 'button'; clear.className = 'dp-link'; clear.textContent = 'Clear';
      clear.addEventListener('click', e=>{ e.stopPropagation(); pick(''); });
      const now = document.createElement('button'); now.type = 'button'; now.className = 'dp-link'; now.textContent = 'Today';
      const tOff = (min && today < min) || (max && today > max);
      if(tOff) now.style.visibility = 'hidden';
      now.addEventListener('click', e=>{ e.stopPropagation(); if(!tOff) pick(today); });
      if(input.required) clear.style.visibility = 'hidden';
      foot.appendChild(clear); foot.appendChild(now);
      pop.appendChild(foot);
    };
    const pick = v=>{
      const inp = forInput;
      close();
      if(!inp) return;
      if(inp.value !== v){
        inp.value = v;
        inp.dispatchEvent(new Event('input', {bubbles: true}));
        inp.dispatchEvent(new Event('change', {bubbles: true}));
      }
      // (Not focused afterwards: a date box emptied on focus, ready to type)
    };
    draw();
    document.body.appendChild(pop);
    // Under the box, kept on screen; above it when there's no room below
    const r = input.getBoundingClientRect();
    const h = pop.offsetHeight, w = pop.offsetWidth;
    let top = r.bottom + 6;
    if(top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6);
    pop.style.top = top + 'px';
    pop.style.left = Math.min(Math.max(8, r.right - w), window.innerWidth - w - 8) + 'px';
  }
  window.weirOpenDatePopup = open;
  // The calendar icon: the right-hand end of a date box
  const onIcon = (input, e)=>{
    const r = input.getBoundingClientRect();
    return e.clientX >= r.right - 34 && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
  };
  document.addEventListener('mousedown', e=>{
    const t = e.target;
    if(pop && !pop.contains(t)){
      const sameBox = t === forInput && onIcon(t, e);
      close();
      // That press only closes the calendar, not a window behind it
      if(!sameBox && !(t && t.matches && t.matches('input[type=date]'))) swallow = true;
      if(sameBox){ e.preventDefault(); swallow = true; return; }
    }
    if(t && t.matches && t.matches('input[type=date]') && !t.disabled && !t.readOnly && onIcon(t, e)){
      e.preventDefault();
      open(t);
    }
  }, true);
  document.addEventListener('click', e=>{
    if(swallow){ swallow = false; if(!(e.target && e.target.matches && e.target.matches('input[type=date]'))){ e.stopPropagation(); e.preventDefault(); } return; }
    // The browser's own calendar never opens from a click on the icon
    if(e.target && e.target.matches && e.target.matches('input[type=date]') && onIcon(e.target, e)) e.preventDefault();
  }, true);
  document.addEventListener('keydown', e=>{ if(pop && e.key === 'Escape'){ e.stopPropagation(); close(); } }, true);
  window.addEventListener('resize', close);
  document.addEventListener('scroll', e=>{ if(pop && !pop.contains(e.target)) close(); }, true);
  // Code that asked for the browser's calendar gets this one
  try{
    const orig = HTMLInputElement.prototype.showPicker;
    HTMLInputElement.prototype.showPicker = function(){
      if(this.type === 'date'){ open(this); return; }
      if(orig) return orig.apply(this, arguments);
    };
  }catch(e){}
})();

// ---------- Taps with wet fingers (Nov 2) ----------
// A wet fingertip often slides a little or smudges, and the phone then treats
// the touch as the start of a scroll and drops the tap, so the button never
// hears it. Here a touch that lifts close to where it started, quickly, with
// nothing scrolled, still presses what was under the finger, if the phone
// didn't press it itself. Real scrolls, drags and long presses are left alone.
(function wetFingerTaps(){
  const PRESSABLE = 'button, a[href], label, .press-row, .tab, .cust-row, .route-job, .rp-gap, .awc-pick-row, [role="button"], input[type="checkbox"], input[type="radio"], summary';
  const SKIP = 'input:not([type="checkbox"]):not([type="radio"]), textarea, select, [contenteditable="true"], .route-grip, [data-no-wet-tap]';
  const SLIDE = 24;          // how far the finger may slide, in screen points
  const QUICK = 700;         // a longer press is a hold, not a tap
  let t = null;
  const scrollers = el=>{
    const out = [];
    for(let n = el; n && n !== document.body; n = n.parentElement){
      if(n.scrollHeight > n.clientHeight + 1 || n.scrollWidth > n.clientWidth + 1) out.push([n, n.scrollTop, n.scrollLeft]);
    }
    return out;
  };
  document.addEventListener('touchstart', e=>{
    t = null;
    if(!e.touches || e.touches.length !== 1) return;
    const target = e.target;
    if(!target || !target.closest || target.closest(SKIP)) return;
    const el = target.closest(PRESSABLE);
    if(!el || el.disabled) return;
    const p = e.touches[0];
    t = {el: el, x: p.clientX, y: p.clientY, at: Date.now(), sy: window.scrollY, sx: window.scrollX, boxes: scrollers(target), pressed: false};
  }, {capture: true, passive: true});
  document.addEventListener('touchmove', e=>{
    if(!t || !e.touches || e.touches.length !== 1) return;
    const p = e.touches[0];
    if(Math.abs(p.clientX - t.x) > SLIDE || Math.abs(p.clientY - t.y) > SLIDE) t = null;   // a real swipe or scroll
  }, {capture: true, passive: true});
  document.addEventListener('touchcancel', ()=>{ /* the phone gave up on it: the lift decides */ }, {capture: true, passive: true});
  // The phone pressed it itself: nothing for us to do
  document.addEventListener('click', e=>{
    if(t && !t.synthetic && e.isTrusted && (t.el === e.target || t.el.contains(e.target) || (e.target.contains && e.target.contains(t.el)))) t.pressed = true;
  }, true);
  document.addEventListener('touchend', e=>{
    const s = t;
    if(!s) return;
    const p = e.changedTouches && e.changedTouches[0];
    if(!p) return;
    const moved = Math.max(Math.abs(p.clientX - s.x), Math.abs(p.clientY - s.y));
    if(moved > SLIDE || Date.now() - s.at > QUICK) return;
    // Anything scrolled at all: that was a scroll
    if(Math.abs(window.scrollY - s.sy) > 1 || Math.abs(window.scrollX - s.sx) > 1) return;
    if(s.boxes.some(([n, top, left]) => Math.abs(n.scrollTop - top) > 1 || Math.abs(n.scrollLeft - left) > 1)) return;
    // Give the phone its moment to press it the normal way first
    setTimeout(()=>{
      if(s.pressed || t !== s || !s.el.isConnected || s.el.disabled) return;
      s.synthetic = true;
      try{ s.el.click(); }catch(err){}
    }, 260);
  }, {capture: true, passive: true});
})();

// Jobs on the calendar (Dec 9): the window's state and fixed lists
var vjState = {st: null, said: '', spoken: null, lf: null, manual: false, fillMsg: '', rec: null, token: 0};
const VJ_JOBS = ['Filter clean', 'Pool drain', 'Clean & refill', 'Work order', 'Task'];
const VJ_REPEATS = [['none', 'Just once'], ['1', 'Every week'], ['2', 'Every 2 weeks'], ['3', 'Every 3 weeks'], ['4', 'Every 4 weeks']];
const VJ_WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const VJ_MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const VJ_MIC = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="2" width="6" height="11" rx="3"></rect><path d="M5 11a7 7 0 0 0 14 0M12 18v3"></path></svg>';
(function(){
  const btn = document.getElementById('btnVoiceJobs');
  if(btn) btn.addEventListener('click', ()=>{ if(typeof vjBarTap === 'function') vjBarTap(); });
  // Shown only on the calendar page
  setInterval(vjSyncBar, 300);
})();

// The calendar voice's change/delete lookup (Dec 13)
var VJ_SILENCE_MS = 2000;
var VJ_FIRST_VOICE_MS = 3000;   // how long the microphone waits for a voice to start (Dec 30)
var acalReg = null, acalAutoYes = false, acalPicked = {}, acalPickedIso = '';
var VJ_MOVE_RE = /\b(change|changing|move|moving|reschedule|re-?schedule|rebook|re-?book|shift|push|pushing|pushed|bump|bumping|postpone|delay|put off|pull up|pull forward|pulled up|switch|swap|update|adjust|edit|modify|reset|relocate|transfer)\b/;
var VJ_DEL_RE = /\b(delete|deleting|remove|removing|cancel|canceling|cancelling|take off|take (?:[a-z]+ ){0,5}?off|scratch|erase|get rid of|scrap|nix|call off|do away with|wipe)\b/;
var VJ_SOFT_RE = /\b(should be on|should be|is now|are now|now on|now the|instead|rather)\b/;
