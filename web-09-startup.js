// web-09-startup.js
// Part 9 of 9 of the website's code. Start-up code: sets things up, using the functions from the files above.
// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.



// The Alerts bubble shows its last count the moment the page runs, so a
// reload doesn't blink it off while everything else starts (Oct 3)
(function(){ try{
  var n = parseInt(localStorage.getItem('weirAlertsCount') || '0', 10);
  var b = document.getElementById('alertsBadge');
  if(b && n > 0){ b.textContent = String(n); b.style.display = 'inline-flex'; }
}catch(e){} })();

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
const APP_VERSION = 'website-2026-09-11';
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
let keepProfileTab = false;   // true while stepping between customers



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

const PHOTO_KEEP_VISITS = 4;
let storageWarningShown = false;
const DAYS_OF_WEEK = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];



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





// Saves of anything the phones need are noticed here, whichever screen made
// them, so nothing has to remember to tell sync about a change.
const SYNCED_RECORD_KEYS = ['technicians', 'settings', 'tasks', 'rescheduledVisits',
  'scheduledFilterCleans', 'scheduledPoolDrains', 'scheduledWorkOrders', 'chemConfig', 'customChemConfig',
  'customBodyOrder', 'routeOrders', 'reportEmailStyle', 'companyName', 'ownerName',
  'licenseNumber', 'serviceArea', 'accountEmail', 'accountPhone', 'businessAddress',
  'businessCity', 'businessState', 'businessZip', 'businessWebsite', 'quoteCounter', 'workOrderCounter',
  'inventory', 'shoppingList', 'shoppingStores', 'cleaningDefaults'];





// ---------- The owner account ----------
// Separate from technicians on purpose. This is the login for the office site,
// where customers, routes, pricing and settings live. Technicians sign in to
// the field apps with their own accounts and cannot open the site at all.
//
// Seeded once on a device that has no owner set, then changed under
// Account > Plan. Remove this starter before any real launch.
const STARTER_OWNER = {name: 'Owner', username: 'poollog', password: 'letmein'};

(function seedOwnerAccount(){
  try{
    const existing = lsGet('ownerAccount');
    if(existing && existing.username) return;
    lsSet('ownerAccount', Object.assign({}, STARTER_OWNER));
  }catch(e){ weirProblem('lsSet', e); }
})();




let customers = lsGet('customers') || [];

const DAY_COLORS = {
  'Sunday':'#B8492E', 'Monday':'#C68A17', 'Tuesday':'#3E8F5F', 'Wednesday':'#1F8A8C',
  'Thursday':'#4A6FA5', 'Friday':'#8A5FB8', 'Saturday':'#B85F9E'
};
const NO_DAY_COLOR = '#8A9A97';

let routeMapInstance = null;
let routeMapMarkers = [];
let selectedMapDay = DAYS_OF_WEEK[new Date().getDay()];







let addressSearchTimeout = null;
let selectedAddressCoords = null;









document.getElementById('icAddress').addEventListener('input', (e)=>{
  selectedAddressCoords = null;
  const query = e.target.value.trim();
  clearTimeout(addressSearchTimeout);
  if(query.length < 4){
    hideAddressSuggestions();
    return;
  }
  addressSearchTimeout = setTimeout(async ()=>{
    const results = await searchAddressSuggestions(query);
    renderAddressSuggestions(results);
  }, 550);
});

document.getElementById('icAddress').addEventListener('blur', ()=>{
  setTimeout(hideAddressSuggestions, 150);
});





document.getElementById('btnGeocodeAll').addEventListener('click', async ()=>{
  const toLocate = customers.filter(c => c.active !== false && c.address && c.address.trim() && (c.lat === undefined || c.lat === null));
  if(toLocate.length === 0){
    showToast('Every customer with an address is already located');
    return;
  }
  const btn = document.getElementById('btnGeocodeAll');
  const status = document.getElementById('geocodeStatus');
  btn.disabled = true;
  let found = 0;
  for(let i = 0; i < toLocate.length; i++){
    const c = toLocate[i];
    status.textContent = 'Locating ' + (i + 1) + ' of ' + toLocate.length + '...';
    const coords = await geocodeAddress(fullAddressFor(c));
    if(coords){
      c.lat = coords.lat;
      c.lng = coords.lng;
      found++;
    }
    saveCustomers();
    renderRouteMapPins();
    if(i < toLocate.length - 1) await wait(1100);
  }
  btn.disabled = false;
  status.textContent = '';
  showToast('Located ' + found + ' of ' + toLocate.length + ' addresses');
});

let routes = lsGet('routes') || [];
let routeOrders = lsGet('routeOrders') || {};
let draggedCustomerId = null;
let selectedRoute = null;
let currentRouteDetailId = null;








































// ---- How often a customer is serviced (Oct 9) ----
// On the customer: frequency '' (every week), 'every2' / 'every3' / 'every4'
// (with freqStart, the Monday of a week they're serviced), 'monthly' (with
// freqMonthWeek 1 to 4 or 'last': which of that weekday in the month) or
// 'oncall' (never on the regular route; only a moved visit brings them).
// Only the regular service list follows it: work orders, filter cleans and
// tasks are their own items.
const FREQ_LABELS = {'': 'Every week', every2: 'Every other week', every3: 'Every 3 weeks', every4: 'Every 4 weeks',
  monthly: 'Once a month', oncall: 'On call'};



const OW_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];









// Drawn whenever the route list is (a day or technician picked, a reorder)
(function(){
  const draw = renderRouteOrderList;
  renderRouteOrderList = function(){
    draw.apply(this, arguments);
    try{ markOffWeekRoute(); }catch(e){}
    try{ renderOffWeeks(); }catch(e){}
  };
})();







document.getElementById('btnAddRoute').addEventListener('click', ()=>{
  const route = {id: 'route_' + Date.now(), name: 'New Route'};
  routes.push(route);
  saveRoutes();
  renderRoutesList();
  openRouteDetail(route);
});







document.getElementById('routeDetailNameInput').addEventListener('input', (e)=>{
  const route = routes.find(r => r.id === currentRouteDetailId);
  if(!route) return;
  route.name = e.target.value;
  saveRoutes();
  document.getElementById('routeDetailName').textContent = route.name || 'Route';
});

document.getElementById('backToRoutes').addEventListener('click', (e)=>{
  e.preventDefault();
  currentRouteDetailId = null;
  switchView('map');
  renderRoutesList();
  renderRouteFilter();
  renderRouteOrderList();
  renderRouteMapPins();
});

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
      {key:'acid', label:'Acid', unit:'oz'},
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
      {key:'acid', label:'Acid', unit:'oz'},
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
      {key:'acid', label:'Acid', unit:'oz'},
      {key:'shock', label:'Shock', unit:'lbs'},
      {key:'soda', label:'Sodium bicarbonate', unit:'lbs'},
      {key:'algaecide', label:'Algaecide', unit:'oz'},
      {key:'phosphate', label:'Phosphate remover', unit:'oz'}
    ]
  }
};


// ---------- Quick button colours ----------
// A button is either a plain number (default blue) or {v: value, c: colourKey}

// ---------- Touch-friendly reordering ----------
// HTML5 drag events barely fire on phones, so this handles touch directly.
// Use it for every draggable list — pass the grab handle, the row it moves,
// its container, and a callback that receives the new order of keys.

// Tooltips are hover-based, which doesn't exist on a phone — a tap on the row
// shows them instead, and tapping elsewhere puts them away.
document.addEventListener('touchstart', (e)=>{
  const row = e.target.closest('.access-row');
  document.querySelectorAll('.access-row.tip-open').forEach(r=>{
    if(r !== row) r.classList.remove('tip-open');
  });
  if(row && row.querySelector('.access-tip')) row.classList.add('tip-open');
}, {passive:true});


// ---------- Smooth drag reordering ----------
// The dragged row is lifted out of the flow and follows the finger exactly,
// while a placeholder holds its gap and the other rows glide out of the way.
// Reordering only happens when the finger passes a neighbour's midpoint, so
// nothing jitters back and forth.
// A row being dragged anywhere on the page. A sync that would redraw these
// lists waits until it's dropped: a redraw mid-drag swapped the rows for new
// ones while the drag still held the old one, which either errored ("reading
// 'insertBefore'") or dropped the old row back in beside the new — a copy.
let reorderInProgress = false;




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

// A setup saved before Free chlorine gained its 2 keeps the old six buttons,
// and the filling-in below only helps a field with none at all. So the missing
// one is put back, but only where the set is otherwise untouched: anyone who
// has arranged their own buttons keeps exactly what they chose.
const OLD_CHLORINE_SET = [0, 1, 3, 5, 7.5, 10];





// Housekeeping the page does by itself as it loads (filling in missing
// buttons, starter products) only changes the lists in use on this page; it is
// never stored. Stored, it differed from the server's copy, so sync sent it as
// the newest edit and it replaced lists changed elsewhere: a Sodium Bicarbonate
// added to the spa kept vanishing the day after a page load somewhere saved an
// older or default copy. A real edit saves the lists as they are on the page.

// ---------- Seasons ----------
// Up to four seasons, each with its own whole setup (chemicals, dosages,
// labels, units, dosage rules and quick buttons), used between two dates every
// year. Kept apart from year-round's lists (chemSeasons): changing a season
// never changes year-round or another season. On days outside every season
// the year-round setup is used. The phone apps pick the season for the day
// they're used on.
const MAX_SEASONS = 4;
const SEASON_FIELDS = ['doseRules', 'doseRulesFrom', 'buttons'];
const SEASON_BODIES = ['pool', 'spa', 'fountain'];
const SEASON_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
// Which season the Readings and dosages page is showing; null is year-round.
// A var because the lists below are loaded before this line is reached.
var selectedSeasonId = null;


let chemSeasons = loadChemSeasons();



























let chemConfig = loadChemConfig();
let selectedChemConfigType = 'pool';










const DEFAULT_SETTINGS = { showPoolSizeInProfile: true, showGatePhoto: true, pushToTalkEnabled: true, micSide: 'right', showDosageSuggestions: true, showBeforePhotos: true, showAfterPhotos: true, allowRouteReorder: true, showWaterBalance: false, autoNotifyAll: false, autoNotifyAllLead: 2, requireSkipReason: false, requireSkipPhoto: false, applyPoolChemicalsToAll: false, applyPoolDosagesToAll: false };
let appSettings = Object.assign({}, DEFAULT_SETTINGS, lsGet('settings') || {});










document.getElementById('settingShowDosageSuggestions').addEventListener('change', (e)=>{
  appSettings.showDosageSuggestions = e.target.checked;
  saveSettings();
  showToast(appSettings.showDosageSuggestions ? 'Quick buttons turned on' : 'Quick buttons turned off');
});






document.querySelectorAll('#micSideRow [data-micside]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    appSettings.micSide = btn.dataset.micside;
    saveSettings();
    renderMicSideButtons();
    showToast('Microphone moved to the ' + btn.dataset.micside);
  });
});

// The account button carries the company name, so it needs drawing at startup
renderAccountButton();

// Move any equipment photos still held in localStorage across to the database.
// Runs once, in the background, so a large library doesn't delay the page.
setTimeout(async ()=>{
  const r = await migrateEquipmentPhotos();
  if(r && r.moved) showToast('Moved ' + r.moved + ' equipment photo' + (r.moved === 1 ? '' : 's') + ' to larger storage');
  renderStorageMeter();
}, 800);

document.getElementById('settingPushToTalk').addEventListener('change', (e)=>{
  appSettings.pushToTalkEnabled = e.target.checked;
  saveSettings();
  showToast(appSettings.pushToTalkEnabled ? 'Voice entry button on' : 'Voice entry button off');
});








document.getElementById('settingShowPoolSize').addEventListener('change', (e)=>{
  appSettings.showPoolSizeInProfile = e.target.checked;
  saveSettings();
  applyPoolGallonsFieldVisibility();
  showToast(appSettings.showPoolSizeInProfile ? 'Water body sizes will show on profiles' : 'Water body sizes hidden on profiles');
  if(editingId){
    const c = customers.find(x => x.id === editingId);
    if(c && document.getElementById('customerProfileCard').style.display !== 'none'){
      viewCustomer(c);
    }
  }
});

let productsServices = lsGet('productsServices') || [];
let shoppingList = lsGet('shoppingList') || [];   // Dec 23: what to buy, kept on the server like inventory
let shoppingStores = lsGet('shoppingStores') || [];   // stores typed in and kept, to pick from
let shopStoreNew = '';                            // the store chosen for the item about to be added
let shopPicked = null;                            // the product or chemical chosen from the suggestions
let inventory = lsGet('inventory') || [];   // Dec 8: what is on hand, kept on the server like the list above
// Inventory's filters and page (Dec 8); declared this early so nothing that runs sooner can reach them first
let invType = 'all';
let invSearchTerm = '';
let invBrandValue = '';
let invStockValue = 'all';
let invPage = 1;
let invTotalPagesNow = 1;

// Standard chemicals, added once so the Chemicals tab isn't empty on day one
const DEFAULT_CHEMICAL_PRODUCTS = [
  {name:'Chlorine tabs',      unit:'tab'},
  {name:'Muriatic acid',      unit:'gal'},
  {name:'Sodium bicarbonate', unit:'lb'},
  {name:'Soda ash',           unit:'lb'},
  {name:'Shock',              unit:'lb'},
  {name:'Phosphate remover',  unit:'oz'},
  {name:'Algaecide',          unit:'oz'}
];

const DEFAULT_REPAIR_PRODUCTS = [
  'Acid wash',
  'Filter clean',
  'Pool drain',
  'Salt cell cleaning',
  'Trip charge',
  'Vacuuming charge'
];

(function seedChemicalProducts(){
  if(lsGet('chemProductsSeeded')) return;
  DEFAULT_CHEMICAL_PRODUCTS.forEach((ch, i)=>{
    const exists = productsServices.some(p =>
      (p.name || '').trim().toLowerCase() === ch.name.toLowerCase());
    if(exists) return;
    productsServices.push({
      key: 'ps_chem_' + i + '_' + Math.random().toString(36).slice(2,7),
      name: ch.name,
      price: '',
      unit: ch.unit,
      category: 'chemicals',
      extraCharge: false
    });
  });
  // On the page only (see above)
})();

(function seedRepairProducts(){
  if(lsGet('repairProductsSeeded')) return;
  DEFAULT_REPAIR_PRODUCTS.forEach((name, i)=>{
    const exists = productsServices.some(p =>
      (p.name || '').trim().toLowerCase() === name.toLowerCase());
    if(exists) return;
    productsServices.push({
      key: 'ps_rep_' + i + '_' + Math.random().toString(36).slice(2,7),
      name,
      price: '',
      unit: '',
      category: 'repairs',
      extraCharge: false
    });
  });
  // On the page only (see above)
})();





// Changed in another tab of the website: this tab picks it up (Oct 10)
window.addEventListener('storage', e=>{
  if(e.key === STORAGE_PREFIX + 'inventory'){ try{ invRefreshFromSync(); }catch(err){} return; }
  if(e.key === STORAGE_PREFIX + 'shoppingList'){ try{ shopRefreshFromSync(); }catch(err){} return; }
  if(e.key !== STORAGE_PREFIX + 'productsServices') return;
  try{ refreshSyncedWorkingCopy('productsServices'); }catch(err){}
});

let psCategory = 'all';
let psSearchTerm = '';
let psPage = 1;
let psTotalPagesNow = 1;
// The keyboard's left and right arrows turn the Products and Services pages
// (Oct 2), unless a box is being typed in or a window is open
document.addEventListener('keydown', e=>{
  if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const page = document.getElementById('view-productsservices');
  // Inventory (Dec 8) turns its own pages when it is the one showing
  const invCardEl = document.getElementById('invCard');
  const onInv = !!invCardEl && invCardEl.style.display !== 'none';
  const total = onInv ? invTotalPagesNow : psTotalPagesNow;
  if(!page || !page.classList.contains('active') || total < 2) return;
  const el = document.activeElement;
  if(el && (/^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable)) return;
  if(document.querySelector('.confirm-overlay')) return;
  const next = (onInv ? invPage : psPage) + (e.key === 'ArrowRight' ? 1 : -1);
  if(next < 1 || next > total) return;
  e.preventDefault();
  if(onInv){ invPage = next; renderInventoryList(); }
  else { psPage = next; renderProductsServicesList(); }
});

document.getElementById('psSearch').addEventListener('input', (e)=>{
  psSearchTerm = e.target.value;
  psPage = 1;
  document.getElementById('psSearchClear').style.display = e.target.value ? 'flex' : 'none';
  renderProductsServicesList();
});

document.getElementById('psSearchClear').addEventListener('click', ()=>{
  const inp = document.getElementById('psSearch');
  inp.value = '';
  psSearchTerm = '';
  psPage = 1;
  document.getElementById('psSearchClear').style.display = 'none';
  renderProductsServicesList();
  inp.focus();
});

const PS_CATEGORIES = [
  {key:'repairs', label:'Repair'},
  {key:'chemicals', label:'Chemical'},
  // Oct 13: their own tabs too
  {key:'products', label:'Product'},
  {key:'services', label:'Service'}
];

document.querySelectorAll('#psCategoryControl .history-type-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    psCategory = btn.dataset.pscat;
    psPage = 1;
    document.querySelectorAll('#psCategoryControl .history-type-btn')
      .forEach(b => b.classList.toggle('active', b.dataset.pscat === psCategory));
    renderProductsServicesList();
  });
});




document.getElementById('btnAddProductService').addEventListener('click', ()=>{
  openProductServiceModal();
});

// ---------- Inventory (Dec 8) ----------
document.querySelectorAll('#piTypeControl .history-type-btn').forEach(b =>
  b.addEventListener('click', ()=> setProductsPane(b.dataset.pi)));

// The sidebar's Products/Inventory sections press the page's own (hidden) strip
(function piNavSubs(){
  const subs = document.querySelectorAll('#piNavSubs .nav-sub');
  const pageBtn = key => document.querySelector('#piTypeControl .history-type-btn[data-pi="' + key + '"]');
  const mirror = ()=> subs.forEach(b=>{ const p = pageBtn(b.dataset.pi); b.classList.toggle('active', !!p && p.classList.contains('active')); });
  subs.forEach(b => b.addEventListener('click', ()=>{
    const page = document.getElementById('view-productsservices');
    const tab = document.querySelector('nav .tab[data-view="productsservices"]');
    if(!page || !page.classList.contains('active') || !(tab && tab.classList.contains('active'))) switchView('productsservices');
    const p = pageBtn(b.dataset.pi);
    if(p) p.click();
    mirror();
  }));
  document.querySelectorAll('#piTypeControl .history-type-btn').forEach(p =>
    new MutationObserver(mirror).observe(p, {attributes: true, attributeFilter: ['class']}));
  mirror();
})();

document.querySelectorAll('#invTypeControl .history-type-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    invType = btn.dataset.invtype;
    invPage = 1;
    document.querySelectorAll('#invTypeControl .history-type-btn')
      .forEach(b => b.classList.toggle('active', b.dataset.invtype === invType));
    renderInventoryList();
  });
});
// Shopping list (Dec 23)
document.getElementById('btnShopAdd').addEventListener('click', shopAdd);
document.getElementById('shopQtyHost').appendChild(shopStepper(1, null, 'shopQty'));
document.getElementById('btnShopStore').addEventListener('click', ()=> openShoppingStoreWindow(shopStoreNew, name => { shopStoreNew = name; shopDrawStoreButton(); }));
document.getElementById('btnShopChoose').addEventListener('click', openShoppingChooseWindow);
document.getElementById('btnShopClear').addEventListener('click', ()=>{
  shopSave(shopLoad().filter(x => x && !x.done));
  renderShoppingList();
});
document.getElementById('shopItem').addEventListener('input', ()=>{
  // Typing again drops a choice that no longer matches what is in the box
  if(shopPicked && shopPicked.name !== document.getElementById('shopItem').value) shopPicked = null;
  shopDrawSuggest(); shopDrawStock();
});
document.getElementById('shopItem').addEventListener('blur', ()=> setTimeout(shopHideSuggest, 150));
['shopItem', 'shopNote'].forEach(id => document.getElementById(id).addEventListener('keydown', e=>{
  if(e.key === 'Enter'){ e.preventDefault(); shopAdd(); }
  if(e.key === 'Escape') shopHideSuggest();
}));
document.getElementById('invBrandFilter').addEventListener('change', e=>{ invBrandValue = e.target.value; invPage = 1; renderInventoryList(); });
document.getElementById('invStockFilter').addEventListener('change', e=>{ invStockValue = e.target.value; invPage = 1; renderInventoryList(); });
document.getElementById('invSearch').addEventListener('input', e=>{
  invSearchTerm = e.target.value;
  invPage = 1;
  document.getElementById('invSearchClear').style.display = e.target.value ? 'flex' : 'none';
  renderInventoryList();
});
document.getElementById('invSearchClear').addEventListener('click', ()=>{
  document.getElementById('invSearch').value = '';
  invSearchTerm = '';
  invPage = 1;
  document.getElementById('invSearchClear').style.display = 'none';
  renderInventoryList();
});
document.getElementById('btnAddInventory').addEventListener('click', ()=>{ openInventoryAddWindow(); });

// Products and Services: pressing into a box selects everything in it, so
// typing replaces it (Oct 2) — names, prices and units, on the page and in
// the Add product or service window. A second press puts the cursor where
// it's pressed, as usual.
(function psSelectAllOnPress(){
  const inPS = el => el && el.tagName === 'INPUT' && el.type !== 'checkbox'
    && !!el.closest('#view-productsservices, .ps-window');
  let justFocused = null;
  document.addEventListener('focusin', e=>{
    if(!inPS(e.target)) return;
    justFocused = e.target;
    try{ e.target.select(); }catch(err){}
  });
  // The mouse let go just after: don't let it undo the selection
  document.addEventListener('mouseup', e=>{
    if(justFocused && e.target === justFocused){ e.preventDefault(); }
    justFocused = null;
  }, true);

  // A quick second press (Dec 13): the browser reads two fast presses as a
  // double-click and highlights a word, so the cursor only went where you
  // pressed after a pause. The cursor now goes straight to the spot pressed,
  // however fast the presses come. (Number boxes can't be placed this way, so
  // they are left as they were.)
  let measure = null;
  const caretFromX = (el, clientX)=>{
    const cs = getComputedStyle(el);
    if(!measure) measure = document.createElement('canvas').getContext('2d');
    measure.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    const box = el.getBoundingClientRect();
    const x = clientX - box.left - parseFloat(cs.borderLeftWidth) - parseFloat(cs.paddingLeft) + el.scrollLeft;
    const text = el.value;
    let best = 0, bestGap = Infinity;
    for(let i = 0; i <= text.length; i++){
      const gap = Math.abs(measure.measureText(text.slice(0, i)).width - x);
      if(gap < bestGap){ bestGap = gap; best = i; }
    }
    return best;
  };
  // On letting go: if it was a press (not a drag) on a box that was already
  // open, and the whole text is still highlighted or the browser took the fast
  // presses for a double-click, the cursor goes to the spot pressed
  let down = null, pressedEl = null;   // pressedEl: the box that has had its first press since it was opened
  document.addEventListener('focusin', e=>{ if(e.target !== pressedEl) pressedEl = null; });
  document.addEventListener('mousedown', e=>{
    const el = e.target;
    down = (e.button === 0 && inPS(el) && el.type !== 'number')
      ? {el: el, x: e.clientX, y: e.clientY, was: pressedEl === el, n: e.detail} : null;
  }, true);
  document.addEventListener('mouseup', e=>{
    const d = down; down = null;
    if(d) pressedEl = d.el;
    if(!d || e.target !== d.el || Math.abs(e.clientX - d.x) > 4 || Math.abs(e.clientY - d.y) > 4) return;
    const el = d.el;
    setTimeout(()=>{
      try{
        const all = el.selectionStart === 0 && el.selectionEnd === el.value.length && el.value.length > 0;
        const word = el.selectionStart !== el.selectionEnd;
        if((d.was && all) || d.n >= 2 && word){ const at = caretFromX(el, d.x); el.setSelectionRange(at, at); }
      }catch(err){}
    }, 0);
  }, true);
})();





// ---------- WorkCenter: shared EmailJS setup ----------
const EMAILJS_PUBLIC_KEY = 'bfwHISvPYiHm3NP4i';
const EMAILJS_SERVICE_ID = 'service_6i1y90b';
const EMAILJS_TEMPLATE_ID = 'template_j8bfwfn';





setInterval(takeEmailBounces, 60000);
setTimeout(takeEmailBounces, 5000);




// ---------- WorkCenter: customer select helper ----------


// A different sub-tab anywhere in the WorkCenter starts at the top (Oct 30):
// a section on the left, the strip at the top, Quote / Work Order / Task,
// Current, Groups / Records and the like. Pressing the one already open
// leaves the page where it is.
(function wcSubtabToTop(){
  const sig = ()=>{
    try{
      const page = document.getElementById('view-workcenter');
      if(!page || !page.classList.contains('active')) return '';
      const on = Array.from(page.querySelectorAll('.history-type-btn.active, .seg-control .btn-primary, #wcTypeToggle .btn-primary, #wcTypeToggle .active'))
        .filter(b => b.offsetParent).map(b => b.textContent.trim()).join('|');
      return [typeof workCenterMode !== 'undefined' ? workCenterMode : '', typeof wcView !== 'undefined' ? wcView : '',
              (document.getElementById('wcType') || {}).value || '', on].join('#');
    }catch(e){ return ''; }
  };
  const isTab = el => el && el.closest && el.closest('#view-workcenter .history-type-btn, #view-workcenter .seg-control button, #wcTypeToggle button, #wcNavSubs .nav-sub, #view-workcenter [data-wctype], #view-workcenter [data-pdtab], #view-workcenter [data-fgtab]');
  let before = null;
  document.addEventListener('click', e=>{ before = isTab(e.target) ? sig() : null; }, true);
  document.addEventListener('click', e=>{
    if(before === null || !isTab(e.target)) return;
    const was = before; before = null;
    setTimeout(()=>{ const now = sig(); if(now && now !== was) window.scrollTo({top: 0, behavior: 'auto'}); }, 0);
  });
})();

// ---------- WorkCenter: tab switching (Quotes vs Service Calls) ----------
let workCenterMode = 'calendar';

document.querySelectorAll('#workCenterTypeControl .history-type-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    const cameFrom = workCenterMode;
    applyWorkCenterMode(btn.dataset.type);
    // (Back to Quote / Work Order / Task: what was held comes back, now done
    // in applyWorkCenterMode so the sidebar does it too, Oct 20)
  });
});

// Reason box starts small and grows to fit what's typed
(function(){
  const ta = document.getElementById('scReason');
  if(!ta) return;
  function autoGrow(){
    ta.style.height = '52px';
    if(ta.scrollHeight > 52) ta.style.height = ta.scrollHeight + 'px';
  }
  ta.addEventListener('input', autoGrow);
  ta.addEventListener('focus', autoGrow);
})();

// ---------- Global service report history ----------
let globalHistPage = 1;
let globalHistSearch = '';
let globalHistDate = '';
let openGlobalHistIds = new Set();





// ---------- Billing ----------
let billingPage = 1;
let billingSearchTerm = '';
let billingTechId = '';
let billingExtraOnly = false;
let billingMonthValue = '';
let openBillingIds = new Set();







document.getElementById('billingSearch').addEventListener('input', (e)=>{
  billingSearchTerm = e.target.value;
  billingPage = 1;
  document.getElementById('billingSearchClear').style.display = e.target.value ? 'flex' : 'none';
  renderBilling();
});

document.getElementById('billingSearchClear').addEventListener('click', ()=>{
  const inp = document.getElementById('billingSearch');
  inp.value = '';
  billingSearchTerm = '';
  billingPage = 1;
  document.getElementById('billingSearchClear').style.display = 'none';
  renderBilling();
  inp.focus();
});



document.getElementById('billingExtraOnly').addEventListener('change', (e)=>{
  billingExtraOnly = e.target.checked;
  renderBilling();
});

// Left and right step through the pages of a list. Ignored while something is
// being typed into, so arrowing along a line of text still works.
document.addEventListener('keydown', (e)=>{
  if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  if(e.metaKey || e.ctrlKey || e.altKey) return;
  const el = document.activeElement;
  if(el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
  const step = e.key === 'ArrowLeft' ? -1 : 1;

  const onView = id => {
    const v = document.getElementById(id);
    return !!(v && v.classList.contains('active'));
  };

  // The bill
  if(onView('view-history')){
    const pages = document.querySelectorAll('[data-billing-page]').length;
    if(pages < 2) return;
    const before = billingPage;
    billingPage = Math.min(pages, Math.max(1, billingPage + step));
    if(billingPage !== before){ e.preventDefault(); renderBilling(); }
    return;
  }

  // The customer list, and only while the list is what is on show. With a
  // profile open the arrows step between customers instead.
  if(onView('view-customers')){
    const profile = document.getElementById('customerProfileCard');
    if(profile && profile.style.display !== 'none') return;
    const pages = document.querySelectorAll('[data-customer-page]').length;
    if(pages < 2) return;
    const before = customerPage;
    customerPage = Math.min(pages, Math.max(1, customerPage + step));
    if(customerPage !== before){
      e.preventDefault();
      renderList();
    }
  }
});

document.getElementById('billingMonthPrev').addEventListener('click', ()=> shiftBillingMonth(-1));
document.getElementById('billingMonthNext').addEventListener('click', ()=> shiftBillingMonth(1));

document.getElementById('billingTech').addEventListener('change', (e)=>{
  billingTechId = e.target.value;
  billingPage = 1;
  openBillingIds.clear();
  renderBilling();
});

document.getElementById('billingMonth').addEventListener('change', (e)=>{
  billingMonthValue = e.target.value;
  billingPage = 1;
  openBillingIds.clear();
  renderBilling();
});

// ---------- Email history (Oct 18) ----------
// History / Billing's second section: every email the server sent to a
// customer (email_log, snippet 35), by customer A to Z, each with where it got
// to: Sent, Delivered, Viewed, Delayed, Bounced, Marked as spam or Failed.
// Emails that never went out (no connection, or refused) come from the same
// list Alerts → Emails uses, as Not sent. Read from the server, so every
// computer sees the same.
let historyPane = 'service';
let emailHistMonthValue = '';
let emailHistKindValue = '';
let emailHistStatusValue = '';
let emailHistTerm = '';
let emailHistPage = 1;
const openEmailHistKeys = new Set();
let emailHistRows = null;         // what the server sent, for emailHistLoadedFor
let emailHistLoadedFor = '';
let emailHistError = '';
let emailHistAsked = 0;

const EH_KINDS = {
  report: ['Report', 'var(--teal-pale)', 'var(--ink)'],
  quote: ['Estimate', '#F1E8F3', '#6B3E78'],
  workorder: ['Work order', '#E9EEF0', '#3E5560'],
  clean: ['Filter clean', '#FBF1DD', '#8A5E0B'],
  drain: ['Pool drain', '#C3DEF3', '#174C78'],
  onmyway: ['On my way', '#E4F0F8', '#1F5E86'],
  email: ['Email', 'var(--surface-alt)', 'var(--muted)']
};
if(CB_ON){ [['workorder', 'WO'], ['clean', 'FC'], ['drain', 'PD']].forEach(([k, K])=>{ EH_KINDS[k][1] = CB_JOB[K][0]; EH_KINDS[k][2] = CB_JOB[K][1]; }); }
const EH_STATUS = {unsent: 'NOT SENT', sent: 'SENT', delivered: 'DELIVERED', viewed: 'VIEWED',
  delayed: 'DELAYED', bounced: 'BOUNCED', complained: 'SPAM', failed: 'FAILED'};
const EH_PROBLEM = {bounced: 'bounced', complained: 'marked as spam', failed: 'failed'};







// Everything for the month: the server's emails, plus ones that never went out
// Only Not sent, Sent, Delivered and Viewed are shown (Oct 20): Delayed,
// Bounced, Spam and Failed show as the furthest of those the email reached
const EH_SHOWN = ['unsent', 'sent', 'delivered', 'viewed'];








document.querySelectorAll('#historyTypeControl .history-type-btn').forEach(b =>
  b.addEventListener('click', ()=> setHistoryPane(b.dataset.hist)));
// The sidebar's History sections press the page's own (hidden) tabs, and
// follow whichever is showing
(function histNavSubs(){
  const subs = document.querySelectorAll('#histNavSubs .nav-sub');
  const pageBtn = key => document.querySelector('#historyTypeControl .history-type-btn[data-hist="' + key + '"]');
  const mirror = ()=> subs.forEach(b=>{ const p = pageBtn(b.dataset.hist); b.classList.toggle('active', !!p && p.classList.contains('active')); });
  subs.forEach(b => b.addEventListener('click', ()=>{
    const page = document.getElementById('view-history');
    if(!page || !page.classList.contains('active')) switchView('history');
    const p = pageBtn(b.dataset.hist);
    if(p) p.click();
    mirror();
  }));
  document.querySelectorAll('#historyTypeControl .history-type-btn').forEach(p =>
    new MutationObserver(mirror).observe(p, {attributes: true, attributeFilter: ['class']}));
  mirror();
})();


document.getElementById('emailHistMonthPrev').addEventListener('click', ()=> shiftEmailHistMonth(-1));
document.getElementById('emailHistMonthNext').addEventListener('click', ()=> shiftEmailHistMonth(1));
document.getElementById('emailHistMonth').addEventListener('change', e=>{
  if(!e.target.value) return;
  emailHistMonthValue = e.target.value;
  emailHistPage = 1;
  openEmailHistKeys.clear();
  renderEmailHistory();
  loadEmailHistory(emailHistMonthValue);
});
document.getElementById('emailHistKind').addEventListener('change', e=>{
  emailHistKindValue = e.target.value; emailHistPage = 1; renderEmailHistory();
});
document.getElementById('emailHistStatus').addEventListener('change', e=>{
  emailHistStatusValue = e.target.value; emailHistPage = 1; renderEmailHistory();
});
document.getElementById('emailHistorySearch').addEventListener('input', e=>{
  emailHistTerm = e.target.value;
  emailHistPage = 1;
  document.getElementById('emailHistorySearchClear').style.display = e.target.value ? 'flex' : 'none';
  renderEmailHistory();
});
document.getElementById('emailHistorySearchClear').addEventListener('click', ()=>{
  const inp = document.getElementById('emailHistorySearch');
  inp.value = '';
  emailHistTerm = '';
  emailHistPage = 1;
  document.getElementById('emailHistorySearchClear').style.display = 'none';
  renderEmailHistory();
  inp.focus();
});
// Fresh while it's on screen: statuses move on as customers open their emails
setInterval(()=>{
  const page = document.getElementById('view-history');
  if(historyPane === 'email' && page && page.classList.contains('active') && !document.hidden
     && emailHistMonthValue && !document.querySelector('.confirm-overlay')) loadEmailHistory(emailHistMonthValue);
}, 60000);

// ---------- Filter clean groups ----------
let filterGroups = lsGet('filterGroups') || [];





// ---------- No scheduling on past days (Nov 14) ----------
// A job can't be given a day before today: the picker greys past days out, and a
// past day typed in goes back to what the box held before. Only boxes that set a
// job's day carry the mark; a date for something already done (a drain done last
// week) is left alone.
(function noPastDays(){
  const SEL = '#twMoveDate,#wcDate,#taskDate,#scDate,#schDate,#sfcDate,[data-nopast]';
  const todayISO = ()=>{ const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  const isMine = el => !!(el && el.matches && el.matches(SEL));
  const arm = el => { if(isMine(el)){ try{ el.min = todayISO(); }catch(e){} } };
  const sweep = root => { if(!root) return; if(root.querySelectorAll) root.querySelectorAll(SEL).forEach(arm); arm(root); };
  const check = el => {
    if(!isMine(el) || !el.value || el.value >= todayISO() || el.value === el.dataset.lastOk) return;
    el.value = el.dataset.lastOk || '';
    try{ el.dispatchEvent(new Event('input', {bubbles: true})); el.dispatchEvent(new Event('change', {bubbles: true})); }catch(e){}
    try{ showToast('Jobs can\u2019t be scheduled on a past day'); }catch(e){}
  };
  sweep(document);
  try{ new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => { if(n.nodeType === 1) sweep(n); }))).observe(document.documentElement, {childList: true, subtree: true}); }catch(e){}
  document.addEventListener('focusin', e => { if(isMine(e.target)){ arm(e.target); e.target.dataset.lastOk = e.target.value; } }, true);
  document.addEventListener('focusout', e => check(e.target), true);
  document.addEventListener('keydown', e => { if(e.key === 'Enter') check(e.target); }, true);
})();

// ---------- No typed-history suggestions in search boxes (Oct 25) ----------
// A customer search only ever suggests customers: the browser's memory of
// what was typed before, and the phone keyboard's word suggestions, are kept
// out of every search box. Each box gets a fresh name each time the page
// opens, so nothing typed into it before can be offered again.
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

// ---------- + Single filter clean (Oct 25) ----------

document.getElementById('btnSingleFilterClean').addEventListener('click', openSingleFilterClean);

let openFilterGroupIds = new Set();
let fgOpenFilters = new Set();
let replUndo = [];                  // parts ticked in the Replacements window this sitting (Dec 6)      // "groupId|customerId" of the filter lists opened (Dec 5)



// The business's own name, used wherever a message is signed. Falls back to a
// neutral phrase so a template never goes out reading "undefined".





// ---------- Message all customers ----------
// Opens the message in the user's own email app rather than sending from a
// server. Nothing to pay for, and it arrives from their own address.

// Shipped as a starting point. Once saved they live in storage and can be
// edited, added to, or removed like any other.
const DEFAULT_BROADCAST_TEMPLATES = [
  {
    id: 'bt_storm', category: 'Weather', name: 'Storm warning',
    subject: 'Storm warning — a quick favor for your pool',
    body: 'Hi there,\n\n'
      + 'The weather coming through is putting an unusual amount of debris into pools, '
      + 'which can pull the chemistry out of balance quickly.\n\n'
      + 'If you have a moment before your next service, please do two things:\n\n'
      + '1. Turn your system on and leave it running. The skimmer catches most debris '
      + 'while it is still floating.\n'
      + '2. Empty your skimmer and pump baskets. A full basket stops the skimmer working '
      + 'at all, and anything that sinks has to be vacuumed or skimmed out by hand.\n\n'
      + 'This makes a real difference to how clear your water stays and keeps the '
      + 'chemistry where it should be.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_freeze', category: 'Weather', name: 'Freeze warning',
    subject: 'Freezing weather — please leave your system running',
    body: 'Hi there,\n\n'
      + 'Temperatures are expected to drop below freezing, so please leave your pump running '
      + 'continuously until the cold passes. Moving water is far less likely to freeze, '
      + 'and a frozen line or pump can be an expensive repair.\n\n'
      + 'If you have a heater, setting it low will also help protect your equipment.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_winterize', category: 'Seasonal', name: 'Winterizing',
    subject: 'Getting your pool ready for winter',
    body: 'Hi there,\n\n'
      + 'As the season turns, we wanted to reach out about winterizing your pool.\n\n'
      + 'A pool that is properly closed down costs less to run and comes back far more '
      + 'easily in the spring. Left as it is through the cold months, water sitting in '
      + 'the lines and equipment can freeze and crack them, and that’s a repair '
      + 'we’d like to help you avoid.\n\n'
      + 'Winterizing covers the things that protect your equipment and keep the water '
      + 'healthy over the winter — balancing the chemistry so it holds, clearing '
      + 'the lines and equipment of water, and getting the pool covered.\n\n'
      + 'If you’d like us to take care of this, please reply to this email and we’ll find a time '
      + 'that suits you. If you’d rather keep the pool running through winter, that’s '
      + 'completely fine — please just let us know and we’ll carry on as normal.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_openpool', category: 'Seasonal', name: 'Opening for the season',
    subject: 'Ready to open your pool for the season?',
    body: 'Hi there,\n\n'
      + 'The weather is warming up, which means it’s almost time to open your pool back up.\n\n'
      + 'Opening usually goes more smoothly when it’s done a little earlier than feels '
      + 'necessary. Water that has sat covered all winter takes time to clear, and '
      + 'starting a couple of weeks before you want to swim means it’s ready '
      + 'and waiting for you.\n\n'
      + 'Please reply to this email whenever it’s convenient, and we’ll get you scheduled.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_holiday', category: 'Scheduling', name: 'Holiday schedule',
    subject: 'Service schedule over the holiday',
    body: 'Hi there,\n\n'
      + 'Please note that your regular service day may shift '
      + 'slightly over the coming holiday. We’ll still take care of your pool, just possibly a day before or after '
      + 'the usual.\n\n'
      + 'Thank you for your patience,\n' + '{company}'
  },
  {
    id: 'bt_priceincrease', category: 'Announcements', name: 'Rate change',
    subject: 'A note about your service rate',
    body: 'Hi there,\n\n'
      + 'We wanted to let you know about a change to your service rate, effective from '
      + '[date]. Your new rate will be [amount] per month.\n\n'
      + '[Reason for the change.]\n\n'
      + 'If you have any questions, please don’t hesitate to reach out.\n\n'
      + 'Thank you for your business,\n' + '{company}'
  }
];
// The wording these shipped with before (Oct 11). A saved template still
// word-for-word the same takes the new, friendlier default; any the
// business has edited are left exactly as they are.
const OLD_BROADCAST_DEFAULTS = [
  {
    // What bt_storm shipped with from Oct 11 until Dec 7: the same message, with
    // the British spelling in the subject line
    id: 'bt_storm', category: 'Weather', name: 'Storm warning',
    subject: 'Storm warning \u2014 a quick favour for your pool',
    body: 'Hi there,\n\n'
      + 'The weather coming through is putting an unusual amount of debris into pools, '
      + 'which can pull the chemistry out of balance quickly.\n\n'
      + 'If you have a moment before your next service, please do two things:\n\n'
      + '1. Turn your system on and leave it running. The skimmer catches most debris '
      + 'while it is still floating.\n'
      + '2. Empty your skimmer and pump baskets. A full basket stops the skimmer working '
      + 'at all, and anything that sinks has to be vacuumed or skimmed out by hand.\n\n'
      + 'This makes a real difference to how clear your water stays and keeps the '
      + 'chemistry where it should be.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_storm', category: 'Weather', name: 'Storm warning',
    subject: 'Storm warning \u2014 a quick favour for your pool',
    body: 'Hi there,\n\n'
      + 'The weather coming through is putting an unusual amount of debris into pools, '
      + 'which can pull the chemistry out of balance quickly.\n\n'
      + 'If you get the chance before your next service, two things help enormously:\n\n'
      + '1. Turn your system on and leave it running. The skimmer catches most debris '
      + 'while it is still floating.\n'
      + '2. Empty your skimmer and pump baskets. A full basket stops the skimmer working '
      + 'at all, and anything that sinks has to be vacuumed or skimmed out by hand.\n\n'
      + 'Doing this makes a real difference to how clear your water stays and keeps the '
      + 'chemistry where it should be.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_freeze', category: 'Weather', name: 'Freeze warning',
    subject: 'Freezing weather \u2014 please leave your system running',
    body: 'Hi there,\n\n'
      + 'Temperatures are due to drop below freezing. Please leave your pump running '
      + 'continuously until the cold passes \u2014 moving water is far less likely to freeze, '
      + 'and a frozen line or pump can be an expensive repair.\n\n'
      + 'If you have a heater, setting it low will also help protect the equipment.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_winterize', category: 'Seasonal', name: 'Winterizing',
    subject: 'Getting your pool ready for winter',
    body: 'Hi there,\n\n'
      + 'The season is turning, so this is a good moment to talk about winterizing.\n\n'
      + 'A pool that is properly closed down costs less to run and comes back far more '
      + 'easily in the spring. Left as it is through the cold months, water sitting in '
      + 'the lines and equipment can freeze and crack them, and that is the kind of '
      + 'repair nobody wants to be told about in March.\n\n'
      + 'Winterizing covers the things that protect the equipment and keep the water '
      + 'from turning over the winter \u2014 balancing the chemistry so it holds, clearing '
      + 'the lines and equipment of water, and getting the pool covered.\n\n'
      + 'If you would like this booked in, reply to this email and we will find a time '
      + 'that suits. If you would rather keep the pool running through winter, that is '
      + 'completely fine \u2014 just let us know and we will carry on as normal.\n\n'
      + 'Either way, it is worth deciding before the first hard freeze rather than after.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_openpool', category: 'Seasonal', name: 'Opening for the season',
    subject: 'Ready to open your pool for the season?',
    body: 'Hi there,\n\n'
      + 'The weather is turning, which means it is about time to open the pool back up.\n\n'
      + 'Opening usually goes more smoothly when it is done a little earlier than feels '
      + 'necessary. Water that has sat covered all winter takes time to clear, and '
      + 'starting a couple of weeks before you actually want to swim means it is ready '
      + 'when you are rather than green when you are.\n\n'
      + 'Reply to this email and we will get you booked in.\n\n'
      + 'Thank you,\n' + '{company}'
  },
  {
    id: 'bt_holiday', category: 'Scheduling', name: 'Holiday schedule',
    subject: 'Service schedule over the holiday',
    body: 'Hi there,\n\n'
      + 'A quick note about service over the coming holiday. Your regular day may shift '
      + 'slightly that week \u2014 we will still service your pool, just possibly a day either '
      + 'side of the usual.\n\n'
      + 'Thank you for your patience,\n' + '{company}'
  },
  {
    id: 'bt_priceincrease', category: 'Announcements', name: 'Rate change',
    subject: 'A note about your service rate',
    body: 'Hi there,\n\n'
      + 'I wanted to let you know about a change to your service rate, effective from '
      + '[date]. Your new rate will be [amount] per month.\n\n'
      + '[Reason for the change.]\n\n'
      + 'Thank you for your business \u2014 please get in touch with any questions.\n\n'
      + '{company}'
  }
];

let broadcastCategory = 'All';
let broadcastSelectedId = null;











// Whoever is ticked in the list. Select all is the quick route to everyone.
const broadcastPicked = new Set();







// ---------- Email filters (Oct 26) ----------
// Within a section a customer matches any ticked item; across sections they
// must match every section with something ticked. Cities are typed in.
var bfPicked = {};            // section -> Set of keys
var bfCities = [];









var BF_SECTIONS = [['group', 'Filter clean group'], ['drain', 'Pool drains'], ['fc', 'Filter cleans'],
  ['equip', 'Pool & equipment'], ['jobs', 'Estimates & jobs'], ['cust', 'Customer']];










document.getElementById('wcRecipientFilter').addEventListener('click', e=>{ e.stopPropagation(); bfOpenPanel(); });
























document.getElementById('wcRecipientSearch').addEventListener('input', renderRecipientPicker);
document.getElementById('wcRecipientTech').addEventListener('change', renderRecipientPicker);
document.getElementById('wcRecipientDay').addEventListener('change', renderRecipientPicker);
document.getElementById('wcRecipientAll').addEventListener('click', ()=>{
  // Everyone shown, or (once they all are) nobody shown (Oct 20)
  const shown = broadcastShown();
  const allOn = shown.length && shown.every(c => broadcastPicked.has(c.id));
  shown.forEach(c => { if(allOn) broadcastPicked.delete(c.id); else broadcastPicked.add(c.id); });
  renderRecipientPicker();
  updateBroadcastCount();
});
document.getElementById('wcRecipientNone').addEventListener('click', ()=>{
  broadcastPicked.clear();
  renderRecipientPicker();
  updateBroadcastCount();
});



document.getElementById('wcBroadcastSave').addEventListener('click', async ()=>{
  const subject = document.getElementById('wcBroadcastSubject').value.trim();
  const body = document.getElementById('wcBroadcastBody').value;
  if(!body.trim()){ showToast('Write a message first'); return; }

  // One window (Oct 10): the name, and which category it goes in, picked from
  // the ones there are or a new one made right here
  const picked = await askNewTemplateDetails();
  if(!picked) return;
  const name = picked.name, category = picked.category;

  const list = loadBroadcastTemplates();
  const t = {
    id: 'bt_' + Date.now() + '_' + Math.random().toString(36).slice(2,7),
    name: name.trim(),
    category: (category || '').trim() || 'Uncategorized',
    subject, body
  };
  list.push(t);
  saveBroadcastTemplates(list);
  broadcastCategory = t.category;
  loadBroadcastIntoForm(t);
  renderBroadcast();
  showToast('Saved to ' + t.category);
});

document.getElementById('wcBroadcastUpdate').addEventListener('click', ()=>{
  if(!broadcastSelectedId) return;
  const list = loadBroadcastTemplates();
  const t = list.find(x => x.id === broadcastSelectedId);
  if(!t){ showToast('That template is no longer saved'); return; }
  t.subject = document.getElementById('wcBroadcastSubject').value.trim();
  t.body = document.getElementById('wcBroadcastBody').value;
  saveBroadcastTemplates(list);
  showToast('"' + t.name + '" updated');
});

document.getElementById('wcBroadcastDelete').addEventListener('click', async ()=>{
  if(!broadcastSelectedId) return;
  const list = loadBroadcastTemplates();
  const t = list.find(x => x.id === broadcastSelectedId);
  if(!t) return;
  const ok = await confirmDialog('Delete the "' + t.name + '" template? This cannot be undone.', 'Delete');
  if(!ok) return;
  saveBroadcastTemplates(list.filter(x => x.id !== t.id));
  loadBroadcastIntoForm(null);
  renderBroadcast();
  showToast('"' + t.name + '" deleted');
});

// Where a broadcast can be opened. "Your email app" is whatever the computer
// hands email links to, which is nothing at all on a browser with no mail app
// set up. Gmail and Outlook open their own compose page in a new tab, so they
// work either way. Everyone goes in Bcc on every route.
const BROADCAST_ROUTES = {
  app: {
    name: 'your email app', maxLink: 1800,   // mail apps refuse long links
    link: (bcc, subject, body)=> 'mailto:?bcc=' + encodeURIComponent(bcc)
      + '&subject=' + encodeURIComponent(subject)
      + '&body=' + encodeURIComponent(body)
  },
  gmail: {
    name: 'Gmail', maxLink: 7000,
    // authuser opens Gmail as the business email on the Account page (Oct 10),
    // not whichever Google account the browser happens to be on
    link: (bcc, subject, body)=> 'https://mail.google.com/mail/?authuser=' + encodeURIComponent(accountEmail()) + '&view=cm&fs=1&bcc='
      + encodeURIComponent(bcc)
      + '&su=' + encodeURIComponent(subject)
      + '&body=' + encodeURIComponent(body)
  },
  outlook: {
    name: 'Outlook', maxLink: 7000,
    link: (bcc, subject, body)=> 'https://outlook.office.com/mail/deeplink/compose?login_hint=' + encodeURIComponent(accountEmail()) + '&bcc='
      + encodeURIComponent(bcc)
      + '&subject=' + encodeURIComponent(subject)
      + '&body=' + encodeURIComponent(body)
  }
};



// Batches still to open after the first, and which route they go by
let lastBroadcastRemaining = null;


let lastMailAppLink = '';





// Whichever way the owner last opened a broadcast comes first, as the filled
// button; the other two follow, outlined. Kept on this device, since it is
// about this computer's email setup.
const BROADCAST_BUTTONS = {app: 'wcBroadcastOpen', gmail: 'wcBroadcastGmail', outlook: 'wcBroadcastOutlook'};






document.addEventListener('DOMContentLoaded', ()=>{
  // The rest of a long list, one batch per press, by the route the first went
  const more = document.getElementById('wcBroadcastMore');
  if(more) more.addEventListener('click', async ()=>{
    const r = lastBroadcastRemaining;
    if(!r || !r.batches.length) return;
    const route = BROADCAST_ROUTES[r.via];
    const batch = r.batches.shift();
    if(r.via === 'outlook') await copyBroadcastAddresses(batch);
    openMailApp(route.link(batch.join(','), r.subject, r.body));
    const note = document.getElementById('wcBroadcastNote');
    if(!r.batches.length){
      more.style.display = 'none';
      lastBroadcastRemaining = null;
      if(note) note.textContent = 'That was the last batch. Press send in each one.';
    } else if(note){
      const left = r.batches.reduce((n, b)=> n + b.length, 0);
      note.textContent = 'Opened ' + batch.length + ' more; ' + left + ' still to go.';
    }
  });

  // For anyone whose email will not take a link at all
  const copy = document.getElementById('wcBroadcastCopy');
  if(copy) copy.addEventListener('click', async ()=>{
    const chosen = broadcastCandidates().filter(c => broadcastPicked.has(c.id));
    const addresses = chosen.flatMap(c => customerEmailList(c)).filter((a, i, arr) => arr.indexOf(a) === i);
    if(!addresses.length){ showToast('Nobody chosen has an email address'); return; }
    try{
      await navigator.clipboard.writeText(addresses.join(', '));
      showToast(addresses.length + ' address' + (addresses.length === 1 ? '' : 'es') + ' copied');
    }catch(e){ showToast('Could not copy — select the list and copy it by hand'); }
  });
});

document.getElementById('wcBroadcastOpen').addEventListener('click', ()=> startBroadcast('app'));
document.getElementById('wcBroadcastGmail').addEventListener('click', ()=> startBroadcast('gmail'));
document.getElementById('wcBroadcastOutlook').addEventListener('click', ()=> startBroadcast('outlook'));
arrangeBroadcastButtons();



// The sidebar's Technicians sections press the page's own (hidden) tabs, and
// follow whichever is showing
(function techNavSubs(){
  const subs = document.querySelectorAll('#techNavSubs .nav-sub');
  const pageBtn = key => document.querySelector('#techMainTabs .history-type-btn[data-techmain="' + key + '"]');
  const mirror = ()=> subs.forEach(b=>{ const p = pageBtn(b.dataset.techmain); b.classList.toggle('active', !!p && p.classList.contains('active')); });
  subs.forEach(b => b.addEventListener('click', ()=>{
    const page = document.getElementById('view-technicians');
    if(!page || !page.classList.contains('active')) switchView('technicians');
    const p = pageBtn(b.dataset.techmain);
    if(p) p.click();
    mirror();
  }));
  document.querySelectorAll('#techMainTabs .history-type-btn').forEach(p =>
    new MutationObserver(mirror).observe(p, {attributes: true, attributeFilter: ['class']}));
  mirror();
})();

// The sidebar's Readings and Dosages sections press the page's own (hidden)
// Pool / Spa / Extra, and follow whichever is showing
(function chemNavSubs(){
  const subs = document.querySelectorAll('#chemNavSubs .nav-sub');
  const pageBtn = key => document.querySelector('#chemConfigTypeControl .history-type-btn[data-type="' + key + '"]');
  const mirror = ()=> subs.forEach(b=>{ const p = pageBtn(b.dataset.type); b.classList.toggle('active', !!p && p.classList.contains('active')); });
  subs.forEach(b => b.addEventListener('click', ()=>{
    const page = document.getElementById('view-chemconfig');
    const tab = document.querySelector('nav .tab[data-view="chemconfig"]');
    if(!page || !page.classList.contains('active') || !(tab && tab.classList.contains('active'))) switchView('chemconfig');
    const p = pageBtn(b.dataset.type);
    if(p) p.click();
    mirror();
  }));
  // The heading says which body of water is showing: "Readings and Dosages — Spa"
  // (Oct 2). Not on Customer Customization, which shares the page.
  const heading = ()=>{
    const h = document.getElementById('chemConfigHeading');
    const seg = document.getElementById('chemConfigTypeControl');
    if(!h || !seg || seg.style.display === 'none') return;
    const on = seg.querySelector('.history-type-btn.active');
    h.textContent = 'Readings and Dosages' + (on ? ' \u2014 ' + on.textContent.trim() : '');
  };
  const both = ()=>{ mirror(); heading(); };
  document.querySelectorAll('#chemConfigTypeControl .history-type-btn').forEach(p =>
    new MutationObserver(both).observe(p, {attributes: true, attributeFilter: ['class']}));
  // Customer Customization hands the page back: the heading is set again
  const segEl = document.getElementById('chemConfigTypeControl');
  if(segEl) new MutationObserver(heading).observe(segEl, {attributes: true, attributeFilter: ['style']});
  const hEl = document.getElementById('chemConfigHeading');
  if(hEl) new MutationObserver(()=>{ if(hEl.textContent === 'Readings and Dosages') heading(); }).observe(hEl, {childList: true});
  both();
})();

// The sidebar's WorkCenter sections: to WorkCenter if not there, then that section
document.querySelectorAll('#wcNavSubs .nav-sub').forEach(b => b.addEventListener('click', ()=>{
  const page = document.getElementById('view-workcenter');
  const from = page && page.classList.contains('active') ? workCenterMode : null;
  if(!page || !page.classList.contains('active')) switchView('workcenter');
  applyWorkCenterMode(b.dataset.type);
  // A different section starts at the top of the page (Oct 19)
  if(from && from !== b.dataset.type) window.scrollTo({top: 0, behavior: 'smooth'});
}));











document.getElementById('btnRemoveStrayCleans').addEventListener('click', async ()=>{
  const stray = strayFilterCleans();
  if(!stray.length) return;
  const ok = await confirmDialog('Take all ' + stray.length + (stray.length === 1 ? ' of these filter cleans' : ' of these filter cleans')
    + ' off the technicians\u2019 routes?', 'Remove all');
  if(!ok) return;
  const ids = new Set(stray.map(x => x.id));
  lsSet('scheduledFilterCleans', (lsGet('scheduledFilterCleans') || []).filter(y => !ids.has(y.id)));
  renderStrayFilterCleans();
  showToast('Removed');
});



// Away from the filter clean groups for over a minute (another page, tab or
// window): coming back finds every group closed
// (var, so they exist from the moment the page starts, whichever runs first)
var filtersLeftAt = null;
var FILTERS_CLOSE_MS = 60 * 1000;

document.addEventListener('visibilitychange', ()=>{
  if(!onFilterGroupsPage()) return;
  if(document.hidden){ filtersLeftAt = Date.now(); return; }
  const wasAway = filtersLeftAt && Date.now() - filtersLeftAt > FILTERS_CLOSE_MS;
  closeGroupsIfAway();
  if(wasAway) renderFilterGroups();
});



// The same parts the app's Replacements window lists (Oct 10)
const FILTER_REPLACEMENT_ITEMS = ['Cartridges', 'O-ring', 'Air relief valve', 'Drain plug', 'Clamp band', 'Spring barrel nut assembly'];



document.getElementById('btnFilterReplacements').addEventListener('click', ()=>{ window.__replFilter = null; openFilterReplacements(); });









const FILTER_GROUPS_PER_PAGE = 10;
let filterGroupPage = 1;







// The replacements a customer still needs (Oct 13), from the Replacements list:
// their filter cleans and work orders, and any the office added
let fgPartsCache = null;








// Shift-click (Oct 18): the tick just pressed and every one between it and the
// last one pressed in the same column, as shown, take the same value
let fgTickShift = false;
let fgTickAnchor = null;









// ---------- Pool drains (Oct 8) ----------
// Each customer's drains are kept on the customer themselves (c.drains, a list
// of {date, groupId}), so they travel with the customer to every computer.
// How often pools are drained is a company setting (3 years to start, the
// Arizona norm), with a per-customer choice for the odd pool that differs.
// Drain groups work like filter clean groups: customers, a date, a technician.
const DRAIN_EVERY_CHOICES = [6, 12, 18, 24, 36, 48, 60];
const DRAIN_SOON_MONTHS = 6;

          // "Due soon" looks this far ahead
let drainGroups = lsGet('drainGroups') || [];

let openDrainBuckets = new Set();   // all closed on arrival (Oct 11)
const drainBucketPage = {};          // each list's page, ten to a page (Oct 11)
// How each list is sorted (Oct 25), each its own; A-Z to start
const drainBucketSort = {};
const DRAIN_SORTS = [['sched', 'Scheduled first'], ['unsched', 'Not scheduled first'], ['name', 'Name A\u2013Z'],
  ['due', 'Most overdue first'], ['last', 'Last drained, longest ago first'], ['tech', 'Technician'],
  ['area', 'City or area'], ['size', 'Pool size, largest first']];



let openDrainGroupIds = new Set();


const drainPicked = new Set();        // customers ticked in the lists above

























const DRAIN_BUCKETS = [
  {key: 'overdue', label: 'Overdue',              tone: 'var(--rust)'},
  {key: 'soon',    label: 'Due in the next 6 months', tone: 'var(--gold)'},
  {key: 'never',   label: 'No drain on record',   tone: 'var(--muted)'},
  {key: 'later',   label: 'Up to date',           tone: 'var(--green)'},
  {key: 'self',    label: 'Drained by customer',  tone: '#9AA9A6'}
];

let pdKeepHeight = false;





const PD_COL_HELP = {
  photo: ['Drain', 'The technician has to take a photo before they can submit the drain in the app.'],
  cleanphoto: ['Cleaning', 'The technician has to take a photo before they can submit the Clean & refill visit, the day after an overnight drain.'],
  email: ['Email', 'The customer gets an email with the drain report when the drain is done.']
};

const PD_COL_WORDS = {photo: 'Drain photo required', cleanphoto: 'Cleaning photo required', email: 'Email customer'};



// Shift-click a run (Oct 19), as on the filter clean groups: the box pressed
// and every one between it and the last pressed in the same column and list
let pdTickShift = false, pdTickAnchor = null;





// The bar of things to do with the ticked customers
// ---------- Several customers' drains at once (Nov 1) ----------


// ---------- Overnight drains (Nov 1) ----------

















// Every drain on the calendar from today on, for an overnight customer, gets
// its Clean & refill (Nov 2): drains scheduled before overnight drains
// existed, ones put on from the app's calendar, imported ones, and any that
// came in from another computer. Runs when the website opens, every minute,
// and when the calendar opens.
let pdRefillSweeping = false;


// The calendar follows the route (Nov 2): a filter clean or drain moved to
// another day in the app (or made again from Serviced) shows on that day here
// too. A filter clean comes out of its group onto its own that day, as Move
// does; a drain's calendar day moves with it, and its Clean & refill too.
let calFollowing = false;

setTimeout(()=>{ try{ calFollowRoute(); pdEnsureRefills(); }catch(e){} }, 3000);
setInterval(()=>{ try{ calFollowRoute(); pdEnsureRefills(); }catch(e){} }, 60000);


// ---------- Calendar check (Nov 14) ----------





















// The pool drain's drawing (F1), as on the phone
let poolDrainIconN = 0;










document.getElementById('btnScheduleDrainGroups').addEventListener('click', openDrainGroupScheduler);

// ---- The drain calendar (Oct 11) ----
// A month at a time. Each day holds the customers to drain that day; Select
// then tick days sends a pool drain row to the app for everyone on them.
// Entries: {id, date, customerId, bodyKinds, pushed: {kind: app job id}}
// (older ones: bodyKind, pushedId). Kept like drain groups
// were, on this computer.
const PD_KIND_LABEL = {pool: 'Pool drain', spa: 'Spa drain', fountain: 'Fountain drain', extra: 'Extra body drain'};












// ---------- Extra work on a drain (Oct 13) ----------








var PD_DAY_KINDS = [['PD', 'Drains'], ['CR', 'Clean & refill'], ['FC', 'Filter cleans'], ['WO', 'Work orders'], ['TK', 'Tasks']];






// A calendar name (Oct 18): the Jobs badge colours, white text. Not sent the
// Expired grey, in the app the Pending gold, done the Approved green with a
// tick. ty is what it is: FC, PD, WO or TK.
// Each job's own color (Oct 28), as on Today and in the app's calendar: filter
// clean gold, drain blue, work order grey, task green
const CAL_JOB_COLOURS = {FC: ['#FBF1DD', '#8A5E0B'], PD: ['#C3DEF3', '#174C78'], CR: ['#8EC5F5', '#0D3A66'], WO: ['#E9EEF0', '#3E5560'], TK: ['#C9EBC3', '#24601F']};

const CAL_STATE_COLOURS = {done: '#2E8B57', app: '#C68A17', '': '#8A9795'};
if(CB_ON){ Object.assign(CAL_JOB_COLOURS, CB_JOB); Object.assign(CAL_STATE_COLOURS, CB_STATE); }






// ---------- The WorkCenter calendar (Oct 18) ----------
// One calendar for everything on a day: filter cleans, pool drains, work
// orders and tasks. It took over from the two calendars that sat on the
// Filter cleans and Drains tabs; what their day windows did, this one does.
const WCAL_TAGS = {
  fc: ['FC', 'Filter cleans', '#FBF1DD', '#8A5E0B'],
  pd: ['PD', 'Drains', '#C3DEF3', '#174C78'],
  cr: ['CR', 'Clean & refill', '#8EC5F5', '#0D3A66'],   // right under the drains (Nov 3)
  wo: ['WO', 'Work orders', '#E9EEF0', '#3E5560'],
  tk: ['TK', 'Tasks', '#C9EBC3', '#24601F']
};
if(CB_ON){ Object.keys(WCAL_TAGS).forEach(k=>{ const c = CB_JOB[WCAL_TAGS[k][0]]; if(c){ WCAL_TAGS[k][2] = c[0]; WCAL_TAGS[k][3] = c[1]; } }); }
// ---------- Calendar export (Nov 2) ----------
// The calendar as an Excel spreadsheet, kept in case anything is ever lost:
// one tab a month laid out as a calendar, each day's jobs one to a line
// (FC, PD, CR, WO, TK and the customer, with the technician in brackets).
const CAL_EXPORT_TYPES = [['FC', 'Filter clean', '8A5E0B', 'FBF1DD'], ['PD', 'Drain', '174C78', 'C3DEF3'], ['CR', 'Clean & refill', '0D3A66', '8EC5F5'], ['WO', 'Work order', '3E5560', 'E9EEF0'], ['TK', 'Task', '24601F', 'C9EBC3']];








// ---------- Pool drain emails (Oct 11) ----------
// Two emails, written like the filter clean one: "drain coming up", sent to
// customers picked from the Drains page's lists, and "drain scheduled", sent
// to customers picked on the drain calendar. {body} is the body of water,
// {due} the month it's due, {date} the day they're on, {company} the company.
const DRAIN_EMAIL_DEFAULTS = {
  soon: {
    subject: 'A friendly reminder: your {body} drain is coming up',
    body: 'Hi there,\n\n'
      + 'Please note that your {body} is due for a drain and refill around {due}.\n\n'
      + 'Over time, minerals and dissolved solids slowly build up in the water until it becomes hard to keep balanced. '
      + 'A fresh drain and refill keeps your water clear, comfortable, and gentle on your equipment.\n\n'
      + 'Please reply to this email at your convenience, and we’ll find a day that works best for you.\n\n'
      + 'Thank you,\n{company}'
  },
  sched: {
    subject: 'Your {body} drain is scheduled for {date}',
    body: 'Hi there,\n\n'
      + 'Your {body} drain is scheduled for {date}.\n\n'
      + 'On that day, we’ll drain the water, clean the surfaces, and refill. To help everything go smoothly, '
      + 'please make sure any gates are unlocked and the hose bib is easy to reach.\n\n'
      + 'If that day isn’t convenient for you, please reply to this email and we’ll find another time.\n\n'
      + 'Thank you,\n{company}'
  }
};
const DRAIN_EMAIL_KEYS = {soon: 'drainEmailSoon', sched: 'drainEmailScheduled'};









document.getElementById('btnDrainEmail').addEventListener('click', openDrainEmail);


// ---- Import drains from a spreadsheet (Oct 10) ----
// Any row naming a pool drain, spa drain, fountain drain or extra body drain
// is logged on that customer, for that body of water, on the row's date. A
// date of two numbers (6/24, 06/2024) is a month and a year.
const PD_IMPORT_KINDS = [
  {re: /pool\s*drain/i, kind: 'pool'},
  {re: /spa\s*drain/i, kind: 'spa'},
  {re: /fountain\s*drain/i, kind: 'fountain'},
  {re: /extra\s*body(\s*of\s*water)?\s*drain/i, kind: 'extra'}
];






// Pressing Import drains first shows how the spreadsheet needs to be laid out (Oct 10)
// The search box: the lists narrow as you type (Oct 10)
(function(){
  const box = document.getElementById('drainSearch'), clr = document.getElementById('drainSearchClear');
  if(!box) return;
  box.addEventListener('input', ()=>{ clr.style.display = box.value ? 'flex' : 'none'; renderPoolDrains(); });
  clr.addEventListener('click', ()=>{ box.value = ''; clr.style.display = 'none'; renderPoolDrains(); box.focus(); });
})();
document.getElementById('btnImportDrains').addEventListener('click', ()=>{
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const cell = 'padding:5px 8px;border:1px solid var(--line);font-size:12px;white-space:nowrap;';
  const head = cell + 'background:var(--teal-pale);font-weight:700;color:var(--ink);';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:600px;width:100%;max-height:88vh;overflow-y:auto;">'
    + '<h3 style="font-size:16px;margin:0 0 4px;">Import drains</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">Your spreadsheet needs a heading row, then one row per customer, like this:</p>'
    + '<div style="overflow-x:auto;margin:0 0 12px;"><table style="border-collapse:collapse;">'
    + '<tr><td style="' + head + '">Name</td><td style="' + head + '">Address</td><td style="' + head + '">Pool Drain</td><td style="' + head + '">Spa Drain</td></tr>'
    // Some with one drain, some with several over the years (Oct 25)
    + '<tr><td style="' + cell + '">Ana Rivera</td><td style="' + cell + '">123 W Main St, Goodyear, AZ</td><td style="' + cell + '">12/23, 6/20, 4/16</td><td style="' + cell + '"></td></tr>'
    + '<tr><td style="' + cell + '">James Okafor</td><td style="' + cell + '">45 S Elm Dr, Buckeye, AZ</td><td style="' + cell + '">3/24</td><td style="' + cell + '">3/24</td></tr>'
    + '<tr><td style="' + cell + '">Maria Chen</td><td style="' + cell + '">9 N Palm Ln, Avondale, AZ</td><td style="' + cell + '">8/22, 5/17, 7/2009</td><td style="' + cell + '">8/22, 2/19</td></tr>'
    + '<tr><td style="' + cell + '">Rivera, Luis</td><td style="' + cell + '">310 E Oak Rd, Litchfield Park, AZ</td><td style="' + cell + '">1/21</td><td style="' + cell + '"></td></tr>'
    + '<tr><td style="' + cell + '">Dana Brooks</td><td style="' + cell + '">77 W Sage Ct, Buckeye, AZ</td><td style="' + cell + '">10/24, 3/19, 11/13, 6/98</td><td style="' + cell + '"></td></tr>'
    + '</table></div>'
    + '<ul style="font-size:12.5px;color:var(--ink);margin:0 0 14px;padding-left:18px;line-height:1.55;">'
    + '<li><b>Name</b> matches each row to a customer here, written either way (Ana Rivera or Rivera, Ana).</li>'
    + '<li><b>Address</b> is optional; it picks the right customer when two share a name.</li>'
    + '<li>Drain columns headed <b>Pool Drain</b>, <b>Spa Drain</b>, <b>Fountain Drain</b> or <b>Extra Body Drain</b> &mdash; any you have.</li>'
    + '<li>Dates as month/year (<b>12/23</b> is December 2023) or a full date (<b>12/5/23</b>). Leave a cell empty if there’s no drain.</li>'
    + '<li>If a customer has had several drains over the years, put every date in the same cell, separated by commas (<b>12/23, 6/20, 4/16</b>). Older years can have four digits (<b>7/2009</b>); <b>6/98</b> is 1998.</li>'
    + '<li>A drain already on record isn’t added twice, and the most recent one sets when the next is due.</li>'
    + '<li>Any other columns are ignored. Save it as a <b>CSV</b> file (in Google Sheets: File → Download → Comma-separated values).</li>'
    + '</ul>'
    + '<div class="btn-row"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button>'
    + '<button type="button" class="btn btn-primary" data-pick>Choose file</button></div></div>';
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  overlay.querySelector('[data-pick]').addEventListener('click', ()=>{
    close();
    const inp = document.getElementById('importDrainsInput');
    inp.value = '';
    inp.click();
  });
});
document.getElementById('importDrainsInput').addEventListener('change', async e=>{
  const file = e.target.files && e.target.files[0];
  if(!file) return;
  let text = '';
  try{ text = await file.text(); }catch(err){ showToast('That file couldn’t be read'); return; }
  const res = pdImportRead(text);
  const people = new Set(res.found.map(x => x.c.id));
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  const box = document.createElement('div');
  box.className = 'confirm-box';
  box.style.cssText = 'max-width:460px;width:100%;max-height:82vh;display:flex;flex-direction:column;';
  const kindWord = {pool: 'Pool', spa: 'Spa', fountain: 'Fountain', extra: 'Extra body'};
  box.innerHTML = '<h3 style="font-size:16px;margin:0 0 4px;">Import drains</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 10px;">' + esc(file.name) + '</p>'
    + '<div style="font-size:13.5px;margin:0 0 10px;">' + (res.found.length
        ? '<b>' + res.found.length + (res.found.length === 1 ? ' drain' : ' drains') + '</b> for <b>' + people.size + (people.size === 1 ? ' customer' : ' customers') + '</b>.'
        : 'No pool, spa, fountain or extra body drains with a date were found.') + '</div>'
    + '<div data-list style="flex:1;overflow-y:auto;border:1px solid var(--line);border-radius:10px;padding:2px 10px;' + (res.found.length ? '' : 'display:none;') + '"></div>'
    + (res.missing.length ? '<div style="font-size:12.5px;color:var(--rust);margin:10px 0 0;"><b>No customer found for:</b> '
        + res.missing.map(([n, k]) => esc(n) + (k > 1 ? ' (' + k + ')' : '')).join(', ') + '. These are left out.</div>' : '')
    + (res.noDate ? '<div style="font-size:12.5px;color:var(--rust);margin:6px 0 0;">' + res.noDate + (res.noDate === 1 ? ' drain has' : ' drains have') + ' no date I could read, and ' + (res.noDate === 1 ? 'is' : 'are') + ' left out.</div>' : '')
    + '<div class="btn-row" style="margin-top:14px;"><button type="button" class="btn btn-ghost" data-cancel>Cancel</button>'
    + (res.found.length ? '<button type="button" class="btn btn-primary" data-go>Import</button>' : '') + '</div>';
  const list = box.querySelector('[data-list]');
  res.found.slice().sort((a, b) => sortKeyName(a.c.name).localeCompare(sortKeyName(b.c.name)) || b.date.localeCompare(a.date)).forEach(x=>{
    const r = document.createElement('div');
    r.style.cssText = 'display:flex;gap:10px;padding:7px 0;border-bottom:1px solid var(--line);font-size:13px;';
    const bodyLabel = (pdBodies(x.c).find(b => b.key === x.body) || {}).label || kindWord[x.kind];
    r.innerHTML = '<span style="flex:1;font-weight:600;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(displayName(x.c.name)) + '</span>'
      + '<span style="color:var(--muted);flex-shrink:0;">' + esc(bodyLabel) + '</span>'
      + '<span style="flex:0 0 96px;text-align:right;flex-shrink:0;">' + esc(pdDate(x.date)) + '</span>';
    list.appendChild(r);
  });
  overlay.appendChild(box);
  document.body.appendChild(overlay);
  const close = ()=> overlay.remove();
  box.querySelector('[data-cancel]').addEventListener('click', close);
  const go = box.querySelector('[data-go]');
  if(go) go.addEventListener('click', ()=>{
    // Drains already on record for that day and body aren't doubled
    // One save per date and body of water, not one per row
    const batches = new Map();
    res.found.forEach(x=>{
      const k = x.date + '|' + x.body;
      if(!batches.has(k)) batches.set(k, {date: x.date, body: x.body, ids: []});
      if(batches.get(k).ids.indexOf(x.c.id) === -1) batches.get(k).ids.push(x.c.id);
    });
    batches.forEach(b => pdRecord(b.ids, b.date, undefined, b.body));
    close();
    renderPoolDrains();
    showToast('Imported ' + res.found.length + (res.found.length === 1 ? ' drain' : ' drains'));
  });
});
setTimeout(()=>{ try{ pdReconcileDone(); }catch(e){} }, 0);

document.getElementById('btnNewDrainGroup').addEventListener('click', async ()=>{
  if(await pdNewGroup()) renderPoolDrains();
});
document.getElementById('drainTech').addEventListener('change', renderPoolDrains);
document.getElementById('drainEvery').addEventListener('change', async e=>{
  let m = Number(e.target.value);
  if(e.target.value === 'custom'){
    m = await pdAskCustomEvery();
    if(!m){ pdFillEveryMenu(e.target, pdCompanyEvery()); return; }
  }
  appSettings.drainEveryMonths = m || 36;
  saveSettings();
  renderPoolDrains();
  showToast('Pools drained every ' + pdEveryText(appSettings.drainEveryMonths));
});


// ---------- Emailing a filter clean group ----------


// The editable message. {dates} is filled in per customer, so one wording
// serves everybody however many groups they are in.
const FILTER_EMAIL_PLACEHOLDER = '{dates}';

const DEFAULT_FILTER_EMAIL = {
  subject: 'Your filter clean is coming up',
  body: 'Hi there,\n\n'
    + 'Just a quick note to let you know your filter clean is scheduled for {dates}.\n\n'
    + 'The cost for the clean is {price}.\n\n'
    + 'A clean filter keeps your water clear and helps your pump run easily, '
    + 'so we’re glad to be taking care of it for you.\n\n'
    + 'There’s nothing you need to do, but if you can make sure the equipment pad is '
    + 'easy to reach and any gates are unlocked, it helps the visit go smoothly.\n\n'
    + 'Thanks so much,\n{company}'
};
// The wording shipped on Nov 6 before this one, kept so a copy saved
// unchanged still takes the new default
const OLD_FILTER_EMAIL_NOV6 = {
  subject: 'A friendly reminder: your filter clean is coming up',
  body: 'Hi there,\n\n'
    + 'Please note that your filter clean is scheduled for {dates}.\n\n'
    + 'The cost for your filter clean is {price}.\n\n'
    + 'A clean filter keeps your water clear and helps your pump run easily, '
    + 'so it’s well worth having done on time.\n\n'
    + 'Nothing is needed from you, but if you could please make sure the equipment pad is '
    + 'easy to reach and any gates are unlocked, it would help the visit go smoothly.\n\n'
    + 'Thank you,\n{company}'
};
// The wording it shipped with before (Oct 11): a saved copy still exactly
// that takes the friendlier default
const OLD_FILTER_EMAIL = {
  subject: 'Your filter clean is coming up',
  body: 'Hi there,\n\n'
    + 'Your filter clean is scheduled for {dates}.\n\n'
    + 'A clean filter is what keeps your water clear and stops your pump working harder '
    + 'than it needs to, so it is worth having done on time.\n\n'
    + 'Nothing is needed from you \u2014 but if you can make sure the equipment pad is '
    + 'reachable and any gates are unlocked, it makes the visit much quicker.\n\n'
    + 'Thank you,\n{company}'
};









// ---------- Filter prices (Nov 6) ----------



const fpKey = s => String(s || '').trim().toLowerCase();























// ---------- How the emailed report looks ----------
// Stored as one object so the field apps can read it with a single lookup.
const EMAIL_STYLE_DEFAULTS = {
  colour: '#134E4A',
  greeting: '',
  signoff: 'Thank you for your business.',
  showContact: true,
  showReadings: true
};







// The header colour is no longer chosen here (Oct 23)
[['acctEmailGreeting','greeting'], ['acctEmailSignoff','signoff']]
  .forEach(([id, key])=>{
    const el = document.getElementById(id);
    if(!el) return;
    el.addEventListener('change', ()=>{
      const s = loadEmailStyle();
      s[key] = el.value;
      saveEmailStyle(s);
      showToast('Saved');
    });
  });

[['acctEmailContact','showContact'], ['acctEmailReadings','showReadings']]
  .forEach(([id, key])=>{
    const el = document.getElementById(id);
    if(!el) return;
    el.addEventListener('change', ()=>{
      const s = loadEmailStyle();
      s[key] = el.checked;
      saveEmailStyle(s);
      showToast('Saved');
    });
  });

document.getElementById('btnEmailReset').addEventListener('click', async ()=>{
  const ok = await confirmDialog('Put the report email back to its default look?', 'Reset');
  if(!ok) return;
  saveEmailStyle(Object.assign({}, EMAIL_STYLE_DEFAULTS));
  renderAccountEmail();
  showToast('Reset to default');
});

document.getElementById('btnEmailPreview').addEventListener('click', ()=>{
  const html = previewReportEmail();
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,46,0.55);'
    + 'display:flex;align-items:center;justify-content:center;z-index:200;padding:18px;';

  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;border-radius:14px;padding:16px;max-width:640px;'
    + 'width:100%;max-height:86vh;display:flex;flex-direction:column;';
  card.innerHTML = '<h2 style="margin:0 0 10px;">What your customer sees</h2>';

  const frame = document.createElement('iframe');
  frame.style.cssText = 'flex:1;min-height:420px;width:100%;border:1px solid var(--line);'
    + 'border-radius:10px;background:#F4F6F5;';
  card.appendChild(frame);

  const row = document.createElement('div');
  row.className = 'btn-row';
  row.style.marginTop = '14px';
  const close = document.createElement('button');
  close.className = 'btn btn-primary';
  close.style.width = 'auto';
  close.textContent = 'Close';
  row.appendChild(close);
  card.appendChild(row);

  overlay.appendChild(card);
  document.body.appendChild(overlay);

  // Written after the frame is attached, or the document is not there yet
  const doc = frame.contentDocument || frame.contentWindow.document;
  doc.open(); doc.write(html); doc.close();

  const shut = ()=>{ if(overlay.parentNode) document.body.removeChild(overlay); };
  close.addEventListener('click', shut);
});




// ---------- Account ----------
// One place for who the business is, rather than business details scattered
// through Settings alongside app behaviour.
const ACCOUNT_FIELDS = [
  ['acctCompanyName', 'companyName'],
  ['acctOwnerName',   'ownerName'],
  ['acctLicense',     'licenseNumber'],
  ['acctServiceArea', 'serviceArea'],
  ['acctEmail',       'accountEmail'],
  ['acctPhone',       'accountPhone'],
  ['acctAddress',     'businessAddress'],
  ['acctCity',        'businessCity'],
  ['acctState',       'businessState'],
  ['acctZip',         'businessZip'],
  ['acctWebsite',     'businessWebsite']
];

let accountTab = 'business';





// ---------- Office site sign-in ----------
// The site holds every customer, route and setting, so it is not left open.
// It uses the same accounts as the field apps: whatever a technician signs in
// with there works here. The session is shared too, so signing in on one does
// not mean signing in again on the other.
let siteUser = null;

document.addEventListener('DOMContentLoaded', ()=>{
  const forgot = document.getElementById('btnForgotPassword');
  if(forgot) forgot.addEventListener('click', openForgotBox);
  const send = document.getElementById('btnSendReset');
  if(send) send.addEventListener('click', sendPasswordReset);
  const cancel = document.getElementById('btnCancelForgot');
  if(cancel) cancel.addEventListener('click', closeForgotBox);
  const typed = document.getElementById('forgotEmail');
  if(typed) typed.addEventListener('keydown', e=>{ if(e.key === 'Enter'){ e.preventDefault(); sendPasswordReset(); } });
  const box = document.getElementById('forgotScreen');
  // Arriving from the emailed link: set a password before anything else
  try{ startPasswordReset(); }catch(e){ weirProblem('renderAccountButton', e); }
});





// ---------- Supabase ----------
// The office site signs in against a real server, so accounts are genuine:
// one password, any device, and a reset that works. The field apps keep their
// local sign-in, because a technician in a back yard with no signal still has
// to be able to start a visit.
//
// Both values below are meant to be public — the publishable key only ever
// grants what the database's own security rules allow, which is nothing until
// somebody signs in.
const SUPABASE_URL = WEIR_SERVER_URL;
const SUPABASE_KEY = WEIR_SERVER_KEY;
















// ---------- Forgotten password ----------














// ---------- Save my login ----------
// The box keeps the email on this computer so it is already typed next time. The
// password is never kept by the page: the browser's own password manager offers
// that, and the sign-in stays until Sign out. Kept outside the synced data.
const SITE_SAVED_LOGIN_KEY = 'weirdevice:siteSavedLogin';







document.addEventListener('DOMContentLoaded', ()=>{
  const btn = document.getElementById('btnSiteLogin');
  const pass = document.getElementById('sitePassword');
  // The sign-in is a real form, so the Sign in button and Enter both submit it, and the
  // browser's own password manager can offer to keep the password
  const form = document.getElementById('siteLoginForm');
  if(form) form.addEventListener('submit', (e)=>{ e.preventDefault(); attemptSiteLogin(); });
  siteFillSavedLogin();
  guardSiteSession();
});


// ---------- Customer sync ----------
// Customers move between devices through the server. The device stays the
// source of truth: everything is saved here first and works with no signal,
// and the server is a copy that catches up.
//
// Merging is per field. A technician and the owner can edit the same customer
// on the same day, so each field (gate code, service day, notes, equipment…)
// keeps its own newest edit and both people keep their change. Only when two
// people change the same field does the newer edit win; the value it replaced
// is kept on the server (push_customer_fields, snippets 04 and 05). Equipment,
// dogs and fountains merge one item at a time, so adding a pump on one device
// and removing a filter on another both survive. A delete only wins
// if it is newer than every edit, and an edit made after a delete undoes it.
//
// Safeguards, each deliberate:
//  1. A device that has never synced only pulls. Nothing is uploaded until one
//     full pull has finished, so an empty or reinstalled app can never wipe the
//     server — it is treated as not knowing anything yet.
//  2. Nothing is really deleted. A deleted customer is marked on the server and
//     keeps its details.
//  3. More than SYNC_MASS_DELETE customers disappearing at once, in either
//     direction, stops and asks. Real use almost never looks like that; a bug
//     always does. Answering Keep keeps them.
//  4. A value that loses to a newer edit is kept on the server.
//  5. Each customer is sent on its own, so a dropped signal leaves the rest
//     waiting for next time rather than half-written.
//  6. Before the first sync on a device, a full backup is kept in the browser's
//     database, separate from everything sync touches.
//
// Edits are dated by this device's clock. Sync state lives under its own
// prefix, not STORAGE_PREFIX, so a downloaded backup never carries it and
// restoring one never rewinds it.
const SYNC_PREFIX = 'weirsync:' + WEIR_STORE;
const SYNC_MASS_DELETE = 5;
// Every 20 seconds while the website is on screen (Oct 3; was a minute), so
// work finished in the field shows up sooner. Nothing runs while it's hidden.
const SYNC_INTERVAL_MS = 20000;
const SYNC_PAGE = 500;
// Pulls look a little before the last change seen, so a save that committed a
// moment late is never skipped. Applying the same row twice changes nothing.
const SYNC_OVERLAP_MS = 5000;
const SYNC_GONE = '__gone__';











// Lists merged one item at a time rather than as a whole
const SYNC_LIST_FIELDS = ['equipment', 'dogs', 'fountains'];
const SYNC_SEP = '\u0001';          // field + SEP + item id; never typed by anyone
const SYNC_ORDER = '__order';













// Safeguard 6: kept in its own database, never written again once it exists
const SYNC_BACKUP_DB = 'poollog-sync-backups';













// Redrawing the list closes whatever is open on top of it — a dropdown being
// picked from, a row being edited. So the redraw waits until that is finished.
let syncRedrawWanted = false;



// A customer's equipment that arrived from another device shows on their open
// profile (Oct 2). The profile keeps its own copy of the equipment from when
// it opened: before, it never saw the new piece, and its next equipment
// change wrote the old list back over it. Waits while equipment is being
// edited (a box in it, or a window open).
let equipmentRefreshWanted = false;

['focusout', 'click'].forEach(evt=>{
  document.addEventListener(evt, ()=>{
    if(!equipmentRefreshWanted) return;
    setTimeout(refreshOpenEquipment, 0);
  }, true);
});



// Once whatever was open is finished with, the list catches up
['focusout', 'change', 'click'].forEach(evt=>{
  document.addEventListener(evt, ()=>{
    if(!syncRedrawWanted) return;
    setTimeout(()=>{
      if(!syncRedrawWanted || syncSomethingIsOpen()) return;
      syncRedrawWanted = false;
      try{ if(typeof renderList === 'function') renderList(); }catch(e){ weirProblem('syncShowList', e); }
    }, 0);
  }, true);
});

let syncRunning = false;
// Set while a backup is being restored. A sync that was already running when
// the restore began finished afterwards and wrote its results over the
// restored data, so a restore waits for it and no new one starts.
var restoringBackup = false;

let syncAgain = false;
let syncTimer = null;










// ---- One company's data per browser ----
// This browser keeps a copy of the signed-in company's customers, technicians
// and settings, and sync sends that copy up. Signing in as a different company
// used to send the previous company's copy into the new one (Sept 30: Triffic's
// test customers ended up in Affinity Pools). Now the copy is marked with its
// company; signing in as another company clears it first (after making sure
// nothing of the previous company's is still waiting to go up) and starts the
// new company fresh from the server. How this browser is signed in stays.
const SITE_DATA_COMPANY_KEY = 'dataCompany';
const SITE_KEEP_KEYS = ['sbSession', 'ownerSession', SITE_DATA_COMPANY_KEY];








// ---------- Technician sign-ins ----------
// Each technician can have a sign-in for the field apps: a username, unique
// within the company, and a password. Supabase accounts need an email, so each
// one gets a made-up address on a reserved domain that can never receive mail;
// nobody sees or types it. The rules — who may create, rename, reset or remove —
// are enforced by the database (snippet 06); this only asks.
const TECH_ACCOUNT_DOMAIN = 'accounts.weir.invalid';
let techAccounts = null;   // technician id -> {username, is_admin}; null until loaded















document.addEventListener('DOMContentLoaded', ()=>{
  const change = document.getElementById('btnChangeCompanyCode');
  const edit = document.getElementById('techCompanyCodeEdit');
  const input = document.getElementById('techCompanyCodeInput');
  if(change) change.addEventListener('click', ()=>{
    edit.style.display = 'block';
    input.value = (siteUser && siteUser.companyCode) || '';
    input.focus();
  });
  const cancel = document.getElementById('btnCancelCompanyCode');
  if(cancel) cancel.addEventListener('click', ()=>{ edit.style.display = 'none'; });
  const save = document.getElementById('btnSaveCompanyCode');
  if(save) save.addEventListener('click', async ()=>{
    const code = input.value.trim().toUpperCase();
    if(!/^[A-Z0-9]{4,12}$/.test(code)){ showToast('Company codes are 4 to 12 letters or numbers'); return; }
    if(siteUser && code === siteUser.companyCode){ edit.style.display = 'none'; return; }
    const ok = await confirmDialog('Change your company code to ' + code + '? New phones will need the new code or link. Phones already set up keep working.', 'Change');
    if(!ok) return;
    const res = await techRpc('set_company_code', {p_code: code});
    if(!res.ok){ showToast(techErrorMessage(res, 'Could not change the code')); return; }
    if(siteUser) siteUser.companyCode = res.body;
    edit.style.display = 'none';
    renderCompanySignIn();
    showToast('Company code is now ' + res.body);
  });
  const copy = document.getElementById('btnCopySetupLink');
  if(copy) copy.addEventListener('click', async ()=>{
    const code = siteUser && siteUser.companyCode;
    if(!code){ showToast('Connect to the internet to get your setup link'); return; }
    const link = companySetupLink(code);
    try{
      await navigator.clipboard.writeText(link);
      showToast('Setup link copied');
    }catch(e){
      const range = document.createRange();
      range.selectNodeContents(document.getElementById('techSetupLink'));
      const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
      showToast('Select and copy the link shown');
    }
  });
});


// ---------- Company records sync ----------
// Everything a phone needs from the company besides customers: technician
// profiles, company details, setup, and the company-wide settings. Same rules
// as customer sync — saved here first, sent when there is a connection, merged
// field by field, and nothing is ever really deleted (snippet 07).
//
// Settings are split deliberately: how the business operates is company-wide,
// while anything about a phone itself — its camera, its storage, who is signed
// in on it, which tabs that person wants — stays on that phone.
const SYNC_SETUP_KEYS = ['chemConfig', 'customChemConfig', 'customBodyOrder', 'routeOrders',
                         // Seasons' dosage rules and quick buttons
                         'chemSeasons',
                         'reportEmailStyle', 'customerGroups', 'photoDefaults', 'photoEveryone',
                         // Kept only in the browser they were typed into until
                         // now, so prices set on one device never reached another
                         'productsServices',
                         // What is on hand of the products and chemicals (Dec 8)
                         'inventory',
                         // What to buy (Dec 23)
                         'shoppingList', 'shoppingStores',
                         // Weeks between salt cell cleanings and backwashes (Dec 26)
                         'cleaningDefaults',
                         // What goes at the top and bottom of a quote email
                         'quoteEmailStyle',
                         // The last quote / work order numbers used, so numbering carries on from any computer
                         'quoteCounter', 'workOrderCounter',
                         // Just today route orders set on Today's Route (the phones use them)
                         'routeOrdersOnce',
                         // The order of the Technicians list, which the phones follow
                         'technicianOrder',
                         // Saved tasks, shared with the app's WorkCenter (Oct 2)
                         'taskTemplates',
                         // Equipment quick buttons, so every office computer has them (Oct 2)
                         'equipmentChoices',
                         // Alerts seen and deleted, cleared on every office computer and
                         // phone at once (Oct 3; they were kept per computer)
                         'alertsSeen', 'alertsDismissed',
                         // Starred alerts, the same on every office computer (Nov 1)
                         'alertsFavs',
                         // When each alert first showed up, for its place in the list (Oct 10)
                         'alertsArrived',
                         // Emails that didn't go out, from any computer or phone (Oct 8)
                         'emailFailures',
                         // After photo's defaults given once, company-wide (Oct 3)
                         'photoDefaultsSeeded',
                         // Oct 14: kept only in the browser they were typed into until
                         // now: the filter clean, drain and mass email wording
                         'filterCleanEmail', 'drainEmailSoon', 'drainEmailScheduled',
                         // What a filter clean costs by filter style (Nov 6)
                         'filterPrices',
                         'broadcastTemplates', 'broadcastCategories',
                         // The WorkCenter ticks last chosen, shared with the app (Oct 20)
                         'workCenterTicks'];
const SYNC_COMPANY_SETTINGS = ['showBeforePhotos', 'showAfterPhotos', 'showGatePhoto',
  // The "Last 3 months" readings table on the phones' visits, and its chemicals added rows
  'showRecentReadings', 'showRecentDosages',
  'requireSkipPhoto', 'requireSkipReason', 'allowRouteReorder', 'showDosageSuggestions',
  'showWaterBalance', 'autoNotifyAll', 'autoNotifyAllLead', 'showPoolSizeInProfile',
  'applyPoolDosagesToAll', 'applyPoolChemicalsToAll'];
// Kept on the phone it belongs to: storePhotos is that device's storage,
// voiceModeEnabled / pushToTalkEnabled / micSide are how that person uses it,
// showTechniciansTab is which tabs they want to see.



// Lists of work kept one item per record, so a technician ticking a task off
// and the office changing another do not collide
const SYNC_RECORD_LISTS = [
  ['tasks', 'task'],
  ['scheduledFilterCleans', 'filter_clean'],
  ['scheduledPoolDrains', 'pool_drain'],
  ['scheduledWorkOrders', 'work_order'],
  ['rescheduledVisits', 'reschedule'],
  // Oct 14: kept only in the browser they were made in until now, so another
  // computer never saw them. One record each (snippet 33), office only, so
  // two computers' changes are kept side by side.
  ['filterGroups', 'filter_group'],
  ['drainCalendar', 'drain_entry'],
  ['workOrders', 'quote'],
  ['serviceCalls', 'service_call']
];



// Put a record from the server back where this device keeps it
// Picks up a synced setting in the page's working copy, and redraws the lists
// that show it. Not while someone is typing in those lists: the redraw waits
// until they leave the box, so it never swallows a keystroke.
let syncRedrawWaiting = false;
// A window editing these lists (dosage rules, quick buttons, a customer's
// setup...) holds the objects it was opened with. Swapping in a fresh copy under
// it sent every change after that to a copy nobody saves: a rule's dosage went
// back to the first in the list. So while any window is open the fresh copy
// waits, and it's taken in as soon as the window closes.
const syncCopiesWaiting = new Set();
const syncCopiesArrived = {};
let syncCopiesTimer = null;









// Another computer's change to the office's own lists (Oct 14): the page's
// working copy takes it, and what's on screen is redrawn, once
let syncOfficeRedrawTimer = null;
const syncOfficeRedraw = new Set();
// A press in progress: a redraw then swaps the row out from under it, and the
// press does nothing (Oct 18: rows and ticks sometimes ignored a click)
let pressDown = false, pressDownAt = 0;
document.addEventListener('pointerdown', ()=>{ pressDown = true; pressDownAt = Date.now(); }, true);
document.addEventListener('pointerup', ()=>{ pressDown = false; pressDownAt = Date.now(); }, true);
document.addEventListener('pointercancel', ()=>{ pressDown = false; }, true);






// Records that can be removed from this device, and so deleted on the server
const SYNC_REMOVABLE_KINDS = ['technician', 'task', 'filter_clean', 'pool_drain', 'work_order', 'reschedule',
  'filter_group', 'drain_entry', 'quote', 'service_call'];



// The last thing that went wrong sending technicians, setup or settings
let lastRecordTrouble = null;









// ---- Photos taken in the field ----
// The files live in the office's own storage. This keeps a note of which photo
// belongs to which visit, hangs it on the reading so the history shows it, and
// fetches the image itself only when something actually needs to show it.
const SYNC_PHOTO_BUCKET = 'visit-photos';







// Photos older than three years go, matching what the phones do. The office
// does this, because only the office is allowed to delete the files. It runs
// at most once a day and takes a batch at a time, so it never holds anything up.
const SYNC_PHOTO_PURGE_BATCH = 50;





// ---------- Deleted customers ----------
// Every customer deleted since sync went live is still on the server, marked
// deleted with all its details. This lists them and brings one back. Restoring
// is an ordinary edit ("not deleted", dated now), so it follows the same merge
// rules and reaches every device at their next sync.













document.addEventListener('DOMContentLoaded', ()=>{
  const now = document.getElementById('btnSyncNow');
  if(now) now.addEventListener('click', ()=> syncCustomers());
  const restore = document.getElementById('btnRestoreCustomers');
  if(restore) restore.addEventListener('click', openDeletedCustomers);
  const dl = document.getElementById('btnSyncBackup');
  if(dl) dl.addEventListener('click', async ()=>{
    if(!siteUser || !siteUser.companyId){ showToast('Sign in first'); return; }
    let payload = null;
    try{ payload = await loadFirstSyncBackup(siteUser.companyId); }catch(e){ weirProblem('openDeletedCustomers', e); }
    if(!payload){ showToast('No pre-sync backup on this device yet'); return; }
    const blob = new Blob([JSON.stringify(payload, null, 2)], {type:'application/json'});
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'weir-before-first-sync-' + String(payload.createdAt || '').slice(0,19).replace(/[:T]/g,'-') + '.json';
    a.click();
    URL.revokeObjectURL(a.href);
  });
});




// ---------- Who is signed in ----------










ACCOUNT_FIELDS.forEach(([elId, key])=>{
  const el = document.getElementById(elId);
  if(!el) return;
  el.addEventListener('change', ()=>{
    const wasCompany = key === 'companyName' ? (lsGet('companyName') || '') : null;
    lsSet(key, el.value.trim());
    if(key === 'companyName'){
      renderAccountButton();
      refreshBroadcastSignoff(wasCompany);
    }
    showToast('Saved');
  });

  // Kept as it is typed, so a sync that arrives a moment later has the new
  // value to send rather than the old one to put back
  let typingTimer = null;
  el.addEventListener('input', ()=>{
    clearTimeout(typingTimer);
    typingTimer = setTimeout(()=>{
      if(document.activeElement !== el) return;
      lsSet(key, el.value.trim());
      if(key === 'companyName') renderAccountButton();
    }, 600);
  });
});

document.querySelectorAll('#accountTabControl .history-type-btn').forEach(b=>{
  b.addEventListener('click', ()=> applyAccountTab(b.dataset.acct));
});

document.getElementById('btnAccount').addEventListener('click', ()=> switchView('account'));

document.getElementById('btnAcctRestore').addEventListener('click', ()=>{
  const btn = document.getElementById('btnBackupRestore');
  if(btn) btn.click();
  else showToast('Restore is on the Settings page');
});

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


















// ---------- Tasks ----------
// Anything a technician needs to do that is not a normal service. Lands on
// their route for the chosen day, either against a customer or on its own.
let tasks = lsGet('tasks') || [];





let editingTaskId = null;

// Customers chosen for the task being written, shown as chips exactly as a
// work order does. Empty means the task belongs to the day, not to a stop.
const taskPicked = new Set();









// The number box allows up to a year in either unit
(function wireTaskRepeatUnit(){
  const unit = document.getElementById('taskRepeatUnit');
  const box = document.getElementById('taskRepeatWeeks');
  if(unit && box) unit.addEventListener('change', ()=>{ box.max = unit.value === 'days' ? '365' : '52'; });
})();

// ---------- Choosing technicians for a task or work order ----------





// ---------- The window ----------
let techPickFor = null;





// Wired straight away, like the rest of the page's buttons: the window's
// markup comes before this script
(function wireTechPickWindow(){
  const list = document.getElementById('techPickList');
  // Unassigned and the technicians rule each other out, and the list is never
  // left with nothing ticked. Nothing redraws on a tick.
  if(list) list.addEventListener('change', (e)=>{
    const hit = e.target;
    if(!hit || hit.type !== 'checkbox') return;
    const all = Array.from(list.querySelectorAll('input[type=checkbox]'));
    const un = all.find(i => i.value === '');
    if(!un) return;
    if(hit === un && un.checked) all.forEach(i=>{ if(i !== un) i.checked = false; });
    else if(hit !== un && hit.checked) un.checked = false;
    if(!all.some(i => i.checked)) un.checked = true;
  });
  const save = document.getElementById('btnSaveTechPick');
  if(save) save.addEventListener('click', ()=>{
    if(!techPickFor) return closeTechPickWindow();
    const ids = Array.from(list.querySelectorAll('input[type=checkbox]:checked'))
      .map(i => i.value).filter(v => v !== '');
    setPickedTechIds(techPickFor, ids);
    closeTechPickWindow();
  });
  const cancel = document.getElementById('btnCancelTechPick');
  if(cancel) cancel.addEventListener('click', closeTechPickWindow);

  // Everyone, or nobody. Only the ticks change; Save still decides.
  const boxes = ()=> Array.from(list.querySelectorAll('input[type=checkbox]'));
  const all = document.getElementById('btnTechPickAll');
  if(all) all.addEventListener('click', ()=>{
    boxes().forEach(i=>{ i.checked = i.value !== ''; });
  });
  const none = document.getElementById('btnTechPickNone');
  if(none) none.addEventListener('click', ()=>{
    boxes().forEach(i=>{ i.checked = i.value === ''; });
  });
})();







[['wcPhotoRequired', 'woPhoto'], ['wcVideoRequired', 'woVideo'], ['wcEmailCustomer', 'woEmail'], ['wcEmailPrices', 'woPrices'],
 ['taskPhotoRequired', 'taskPhoto'], ['taskVideoRequired', 'taskVideo'], ['taskEmailCustomer', 'taskEmail']].forEach(([id, key])=>{
  const el = document.getElementById(id);
  if(!el) return;
  el.addEventListener('change', ()=>{
    const t = lsGet('workCenterTicks') || {};
    t[key] = el.checked;
    lsSet('workCenterTicks', t);
  });
});



document.getElementById('taskCustomerSearch').addEventListener('input', (e)=>{
  renderTaskSuggest(e.target.value);
});
document.getElementById('taskCustomerSearch').addEventListener('blur', ()=>{
  setTimeout(()=> renderTaskSuggest(''), 150);
});
document.getElementById('taskRepeat').addEventListener('change', applyTaskRepeat);



document.getElementById('btnSaveTask').addEventListener('click', ()=>{
  const title = document.getElementById('taskTitle').value.trim();
  // Like a work order, a task needs at least one technician
  const techIds = pickedTechIds(document.getElementById('taskTechnician'));
  const date = document.getElementById('taskDate').value;
  // What it needs, all marked at once (Oct 21): a date, the task and a technician
  const tDate = document.getElementById('taskDate');
  if(!jobHasAll(document.getElementById('wcTaskSection'), [
    [!date, tDate, 'Set a date first.', tDate.parentNode],
    [!title, document.getElementById('taskTitle'), 'Say what needs doing.'],
    [!techIds.length, document.getElementById('taskTechnician'), 'Choose a technician.']
  ])) return;
  const placeAfter = rpTask ? rpTask.value() : undefined;
  const placed = placeAfter !== undefined ? {placeAfter: placeAfter} : {};

  const details = document.getElementById('taskDetails').value.trim();
  const customerIds = Array.from(taskPicked);
  const everyDays = taskRepeatDays();
  // Kept for anything that reads weeks; 0 when the gap isn't whole weeks
  const everyWeeks = everyDays && everyDays % 7 === 0 ? everyDays / 7 : 0;
  const until = document.getElementById('taskRepeatUntil').value;

  if(editingTaskId){
    // This copy goes to the first technician ticked; anyone else ticked gets
    // their own copy of this one date
    const t = tasks.find(x => x.id === editingTaskId);
    if(t){
      Object.assign(t, {title, details, technicianId: techIds[0], date,
                        customerIds, everyWeeks, everyDays, until, done: false,
                        photoRequired: document.getElementById('taskPhotoRequired').checked, videoRequired: document.getElementById('taskVideoRequired').checked, emailCustomer: document.getElementById('taskEmailCustomer').checked});
      if(placeAfter !== undefined) t.placeAfter = placeAfter; else delete t.placeAfter;
      techIds.slice(1).forEach(techId=>{
        tasks.push({
          id: 'task_' + Date.now() + '_' + Math.random().toString(36).slice(2,9),
          title, details, technicianId: techId, date, customerIds,
          everyWeeks: 0, seriesId: '', done: false,
          photoRequired: document.getElementById('taskPhotoRequired').checked, videoRequired: document.getElementById('taskVideoRequired').checked, emailCustomer: document.getElementById('taskEmailCustomer').checked,
          createdAt: new Date().toISOString()
        });
      });
    }
    saveTasks();
    clearTaskForm();
    renderTaskList();
    showToast((calIsRefill({title: title}) ? 'Clean & refill' : 'Task') + ' updated');
    return;
  }

  // Editing one from Current: the dates still to come are replaced (Oct 2)
  const editedSeries = wcEditSeries && wcEditSeries.kind === 'task' ? wcEditSeries : null;
  const skipDates = new Set(editedSeries && editedSeries.skip ? editedSeries.skip : []);
  if(editedSeries){
    const gone = new Set(editedSeries.ids);
    tasks = tasks.filter(t => !gone.has(t.id));
    wcEditSeries = null;
  }

  // A repeating task is stored as the dates it actually falls on, so a
  // technician's route never has to work out a schedule in the field.
  const dates = [date];
  if(everyDays > 0){
    const stop = until ? new Date(until + 'T12:00:00').getTime() : null;
    let d = new Date(date + 'T12:00:00');
    // A year ahead unless told otherwise — far enough to be useful, short
    // enough that a mistake is not thousands of entries (a daily task is 366)
    const horizon = stop || (d.getTime() + 365 * 86400000);
    for(let i = 0; i < 400; i++){
      d = new Date(d.getTime() + everyDays * 86400000);
      if(d.getTime() > horizon) break;
      dates.push(new Date(d.getTime() - d.getTimezoneOffset() * 60000)
        .toISOString().slice(0, 10));
    }
  }

  // Dates taken off while it was open stay off
  if(skipDates.size){
    for(let i = dates.length - 1; i >= 0; i--) if(skipDates.has(dates[i])) dates.splice(i, 1);
    if(!dates.length){ saveTasks(); clearTaskForm(); renderTaskList(); showToast('No dates left'); return; }
  }

  // Made for several technicians at once, or edited as part of such a group:
  // they share a group, so Current shows them as one (Oct 2)
  const taskGroupId = (editedSeries && editedSeries.groupId)
    || (techIds.length > 1 ? 'tgroup_' + Date.now() + '_' + Math.random().toString(36).slice(2,7) : '');

  // Each technician has their own copy, and their own series if it repeats
  techIds.forEach(techId=>{
    const series = everyDays > 0
      ? 'series_' + Date.now() + '_' + Math.random().toString(36).slice(2,7)
      : '';
    dates.forEach(dt=>{
      tasks.push(Object.assign({
        id: 'task_' + Date.now() + '_' + Math.random().toString(36).slice(2,9),
        title, details,
        technicianId: techId,
        date: dt,
        customerIds,
        everyWeeks,
        everyDays,
        seriesId: series,
        taskGroupId,
        photoRequired: document.getElementById('taskPhotoRequired').checked, videoRequired: document.getElementById('taskVideoRequired').checked, emailCustomer: document.getElementById('taskEmailCustomer').checked,
        done: false,
        createdAt: new Date().toISOString()
      }, placed));
    });
  });

  saveTasks();
  clearTaskForm();
  renderTaskList();
  const who = techIds.length === 1 ? 'the route' : techNamesFor(techIds) + '\u2019s routes';
  if(editedSeries){
    // Back to Current, where it was opened from
    document.getElementById('wcType').value = 'Task';
    wcView = 'current';
    applyWorkOrderType();
    showToast((calIsRefill({title: title}) ? 'Clean & refill' : 'Task') + ' saved \u2014 ' + dates.length + (dates.length === 1 ? ' date' : ' dates') + ' on ' + who);
    return;
  }
  showToast(dates.length === 1
    ? (calIsRefill({title: title}) ? 'Clean & refill' : 'Task') + ' added to ' + who
    : 'Added ' + dates.length + ' times to ' + who + ', every ' + repeatWords(everyDays));
});

document.getElementById('btnClearTask').addEventListener('click', clearTaskForm);

document.getElementById('btnSaveTaskTemplate').addEventListener('click', async ()=>{
  const title = document.getElementById('taskTitle').value.trim();
  if(!title){ showToast('Write the task first'); return; }
  // The task's name is already in the box: Save keeps it, typing replaces it
  const name = await promptDialog('Name this saved task', title, title, 'Save');
  if(!name || !name.trim()) return;

  const list = loadTaskTemplates();
  const entry = {name: name.trim(), title, details: document.getElementById('taskDetails').value.trim()};
  // One saved task per name: the same name again asks to overwrite
  const same = list.findIndex(x => (x.name || '').trim().toLowerCase() === entry.name.toLowerCase());
  if(same !== -1){
    const ok = await confirmDialog('A saved task called "' + list[same].name + '" already exists. Overwrite it?', 'Overwrite');
    if(!ok) return;
    list[same] = Object.assign({id: list[same].id}, entry);
    saveTaskTemplates(list);
    showToast('Overwrote "' + entry.name + '"');
    return;
  }
  list.push(Object.assign({id: 'tt_' + Date.now() + '_' + Math.random().toString(36).slice(2,7)}, entry));
  saveTaskTemplates(list);
  showToast('Saved \u2014 find it under Saved tasks');
});

document.getElementById('btnTaskTemplates').addEventListener('click', ()=>{
  const list = loadTaskTemplates();
  if(!list.length){
    showToast('Nothing saved yet \u2014 write a task and press Save for reuse');
    return;
  }

  // z-index 300 like the calendar's New task window it can open from, and added
  // after it so it sits on top; at 200 it hid behind that window (Nov 9)
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.style.cssText = 'position:fixed;inset:0;background:rgba(15,46,46,0.45);'
    + 'display:flex;align-items:center;justify-content:center;z-index:300;padding:18px;';

  const card = document.createElement('div');
  card.style.cssText = 'background:#fff;border-radius:14px;padding:20px;max-width:480px;'
    + 'width:100%;max-height:82vh;overflow-y:auto;';
  card.innerHTML = '<h2 style="margin:0 0 6px;">Saved tasks</h2>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 14px;">'
    + 'Pick one to fill the form, then choose a technician and a day.</p>';

  const close = ()=>{ if(overlay.parentNode) document.body.removeChild(overlay); };

  list.forEach(t=>{
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 0;'
      + 'border-bottom:1px solid var(--line);';

    const pick = document.createElement('button');
    pick.className = 'btn btn-ghost';
    pick.style.cssText = 'flex:1;text-align:left;width:auto;padding:8px 12px;font-size:13px;';
    pick.innerHTML = '<strong>' + t.name + '</strong>'
      + (t.details ? '<br><span style="font-size:11.5px;color:var(--muted);">'
          + t.details.slice(0, 60) + (t.details.length > 60 ? '\u2026' : '') + '</span>' : '');
    pick.addEventListener('click', ()=>{
      document.getElementById('taskTitle').value = t.title;
      document.getElementById('taskDetails').value = t.details || '';
      // A saved task is a template, not a customer's job — clear whoever was
      // picked so it never goes out against the wrong person by accident
      taskPicked.clear();
      document.getElementById('taskCustomerSearch').value = '';
      renderTaskChips();
      renderTaskSuggest('');
      close();
      showToast('Filled from "' + t.name + '"');
    });
    row.appendChild(pick);

    // The square bin, as in the app's Saved tasks (Tyrus, Oct 2)
    const del = binButton('Delete this saved task');
    del.addEventListener('click', async ()=>{
      const ok = await confirmDialog('Delete the saved task "' + t.name + '"?', 'Delete');
      if(!ok) return;
      saveTaskTemplates(loadTaskTemplates().filter(x => x.id !== t.id));
      close();
      showToast('Deleted');
    });
    row.appendChild(del);

    card.appendChild(row);
  });

  const btnRow = document.createElement('div');
  btnRow.className = 'btn-row';
  btnRow.style.marginTop = '16px';
  const cancel = document.createElement('button');
  cancel.className = 'btn btn-ghost';
  cancel.style.width = 'auto';
  cancel.textContent = 'Close';
  cancel.addEventListener('click', close);
  btnRow.appendChild(cancel);
  card.appendChild(btnRow);

  overlay.appendChild(card);
  document.body.appendChild(overlay);
});

// ---------- Scheduling filter clean groups ----------









// ---------- Move a job to another day (Nov 1) ----------
// From a day's window on the calendar: quick picks or any date, and the same
// technician or another. opts: name, what, fromIso, techId, note, onMove(iso,
// techId) (returns true when moved), after().
var CAL_MOVE_SVG = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/><path d="M10 15h6M13.5 12.5L16 15l-2.5 2.5"/></svg>';



document.getElementById('filterGroupTech').addEventListener('change', ()=>{ filterGroupPage = 1; renderFilterGroups(); });
// Customer search on Filter cleans (Nov 10): each match says which group the
// customer is in and where in it, or that they're not in a group. Pressing a
// result opens that group. Clicking anywhere else closes the list.
(function fgFindSetup(){
  const input = document.getElementById('fgFind'), res = document.getElementById('fgFindResults');
  if(!input || !res) return;
  const hide = ()=>{ res.style.display = 'none'; };
  const draw = ()=>{
    const q = input.value.trim().toLowerCase();
    res.innerHTML = '';
    if(!q){ hide(); return; }
    const hits = customers.filter(c => c && !c.deleted && !c.oneTime && c.active !== false
      && (String(c.name || '') + ' ' + displayName(c.name) + ' ' + String(c.address || '')).toLowerCase().indexOf(q) !== -1)
      .sort((x, y) => displayName(x.name).localeCompare(displayName(y.name))).slice(0, 40);
    if(!hits.length){
      res.innerHTML = '<div style="padding:9px 12px;font-size:13px;color:var(--muted);">No customer matches.</div>';
      res.style.display = 'block';
      return;
    }
    hits.forEach(c=>{
      const where = [];
      filterGroups.forEach(g=>{
        if(!g || g.solo) return;
        const i = (g.customerIds || []).findIndex(id => String(id) === String(c.id));
        if(i !== -1) where.push({g, n: i + 1, of: (g.customerIds || []).length});
      });
      const addRow = (g, txt)=>{
        const r = document.createElement('div');
        r.className = 'press-row';
        r.style.cssText = 'display:flex;align-items:center;gap:10px;padding:9px 12px;border-bottom:1px solid var(--line);font-size:13.5px;' + (g ? 'cursor:pointer;' : '');
        const nm = document.createElement('b'); nm.style.cssText = 'flex:1;min-width:0;'; nm.textContent = displayName(c.name);
        const sp = document.createElement('span');
        sp.style.cssText = g ? 'font-size:12px;color:var(--teal-deep);font-weight:600;' : 'font-size:12px;color:var(--muted);font-style:italic;';
        sp.textContent = txt;
        r.appendChild(nm); r.appendChild(sp);
        if(g) r.addEventListener('click', ()=>{
          hide();
          openFilterGroupIds.add(g.id);
          renderFilterGroups();
          setTimeout(()=>{ try{ const card = document.querySelector('#filterGroupList [data-reorder-key="' + g.id + '"]'); if(card) card.scrollIntoView({block: 'center', behavior: 'smooth'}); }catch(e){} }, 60);
        });
        res.appendChild(r);
      };
      if(!where.length) addRow(null, 'Not in a group');
      where.forEach(x => addRow(x.g, x.g.name + ' \u00b7 Stop ' + x.n + ' of ' + x.of));
    });
    res.style.display = 'block';
  };
  input.addEventListener('input', draw);
  input.addEventListener('focus', draw);
  document.addEventListener('click', e=>{ if(!e.target.closest('#fgFindWrap')) hide(); });
})();




document.getElementById('btnEmailFilterGroups').addEventListener('click', openFilterGroupEmail);

document.getElementById('btnNewFilterGroup').addEventListener('click', async ()=>{
  const name = await promptDialog('Name this group', 'e.g. Tuesday north route');
  if(!name) return;
  // Showing one technician's groups: the new group is theirs to start with (Oct 3)
  const shownTech = (document.getElementById('filterGroupTech') || {}).value || '';
  filterGroups.push({
    id: 'fg_' + Date.now() + '_' + Math.random().toString(36).slice(2,7),
    name,
    customerIds: [],
    date: '',
    technicianId: shownTech && shownTech !== 'none' ? shownTech : '',
    finalized: false
  });
  saveFilterGroups();
  filterGroupPage = 'last';      // a new group is last: show its page (Oct 10)
  renderFilterGroups();
});

// ---------- Work Orders & Quotes ----------
let workOrders = lsGet('workOrders') || [];
let currentLineItems = [];










document.getElementById('btnAddFilterClean').addEventListener('click', ()=>{
  const list = filterCleanProducts();
  if(list.length <= 1){ addFilterCleanLines([{product: list[0] || null, count: 1}]); return; }
  const counts = list.map(()=> 0);
  const overlay = document.createElement('div');
  overlay.className = 'confirm-overlay';
  overlay.innerHTML = '<div class="confirm-box" style="max-width:420px;width:100%;">'
    + '<h3 style="font-size:16px;margin:0 0 4px;">Filter cleans</h3>'
    + '<p style="font-size:12.5px;color:var(--muted);margin:0 0 12px;">How many of each? Each one is its own line.</p>'
    + '<div data-list></div>'
    + '<div class="btn-row" style="margin-top:14px;gap:8px;">'
    + '<button type="button" class="btn btn-ghost" data-cancel style="flex:1;">Cancel</button>'
    + '<button type="button" class="btn btn-primary" data-add style="flex:1;">Add</button></div></div>';
  const box = overlay.querySelector('[data-list]');
  const addBtn = overlay.querySelector('[data-add]');
  const total = ()=> counts.reduce((a, b) => a + b, 0);
  const sayTotal = ()=>{ const n = total(); addBtn.textContent = n ? 'Add ' + n : 'Add'; addBtn.disabled = !n; addBtn.style.opacity = n ? '' : '0.5'; };
  list.forEach((pr, i)=>{
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 0;'
      + (i < list.length - 1 ? 'border-bottom:1px solid var(--line);' : '');
    const name = document.createElement('div');
    name.style.cssText = 'font-size:14px;font-weight:600;min-width:0;';
    name.textContent = pr.name;
    if(pr.price != null && pr.price !== ''){
      const price = document.createElement('div');
      price.style.cssText = "font-size:12.5px;font-weight:500;color:var(--muted);font-family:'JetBrains Mono',monospace;";
      price.textContent = '$' + (Number(pr.price) || 0).toFixed(2);
      name.appendChild(price);
    }
    const step = document.createElement('div');
    step.style.cssText = 'display:flex;align-items:center;gap:6px;flex-shrink:0;';
    const minus = document.createElement('button'); minus.type = 'button'; minus.className = 'btn btn-ghost';
    minus.style.cssText = 'width:34px;height:34px;padding:0;font-size:18px;line-height:1;'; minus.textContent = '\u2212';
    const num = document.createElement('span');
    num.style.cssText = "min-width:26px;text-align:center;font-family:'JetBrains Mono',monospace;font-size:15px;font-weight:600;";
    num.textContent = '0';
    const plus = document.createElement('button'); plus.type = 'button'; plus.className = 'btn btn-ghost';
    plus.style.cssText = minus.style.cssText; plus.textContent = '+';
    const draw = ()=>{ num.textContent = String(counts[i]); minus.disabled = !counts[i]; minus.style.opacity = counts[i] ? '' : '0.4'; sayTotal(); };
    minus.addEventListener('click', ()=>{ if(counts[i]){ counts[i]--; draw(); } });
    plus.addEventListener('click', ()=>{ counts[i]++; draw(); });
    step.appendChild(minus); step.appendChild(num); step.appendChild(plus);
    row.appendChild(name); row.appendChild(step);
    box.appendChild(row);
    draw();
  });
  const close = ()=>{ if(overlay.parentNode) overlay.parentNode.removeChild(overlay); };
  overlay.querySelector('[data-cancel]').addEventListener('click', close);
  addBtn.addEventListener('click', ()=>{
    if(!total()) return;
    addFilterCleanLines(list.map((product, i) => ({product, count: counts[i]})).filter(x => x.count));
    close();
  });
  document.body.appendChild(overlay);
});
document.getElementById('btnAddLineItem').addEventListener('click', ()=>{
  currentLineItems.push({description:'', qty:1, price:''});
  renderLineItems();
  // The cursor straight into the new line's Item box (Nov 1), found by its row
  const rows = document.querySelectorAll('#wcLineItems .fountain-row');
  const box = rows.length ? rows[rows.length - 1].querySelector('input') : null;
  if(box){ box.focus(); try{ box.scrollIntoView({block: 'nearest'}); }catch(e){} }
});



document.getElementById('btnClearWorkOrder').addEventListener('click', resetWorkOrderForm);

document.getElementById('wcCurrentTech').addEventListener('change', ()=>{ wcCurrentPage = 1; renderCurrentList(document.getElementById('wcType').value); });
document.getElementById('wcCurrentSearch').addEventListener('input', ()=>{ wcCurrentPage = 1; renderCurrentList(document.getElementById('wcType').value); });

document.querySelectorAll('#wcViewControl [data-wcview]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    wcCurrentPage = 1; wcHistoryPage = 1; wcSubmittedPage = 1;
    // Customers' latest answers to quotes, straight away
    if(btn.dataset.wcview !== 'main' && typeof takeQuoteAnswers === 'function') setTimeout(takeQuoteAnswers, 0);
    wcView = btn.dataset.wcview;
    applyWorkOrderType();
  });
});

let wcHistorySearchTerm = '';

let wcHistoryPage = 1;



document.getElementById('wcHistoryDate').addEventListener('change', ()=>{ wcHistoryPage = 1; renderWorkOrderHistory(); });
document.getElementById('wcHistoryOutcome').addEventListener('change', ()=>{ wcHistoryPage = 1; renderWorkOrderHistory(); });
// Work Order and Task History filters
['wcSubmittedSearch', 'wcSubmittedTech', 'wcSubmittedDate'].forEach(id=>{
  document.getElementById(id).addEventListener(id === 'wcSubmittedSearch' ? 'input' : 'change', ()=>{
    wcSubmittedPage = 1;
    const k = document.getElementById('wcType').value;
    renderSubmittedHistory(k === 'Task' ? 'task' : 'work order');
  });
});
document.getElementById('wcHistorySearch').addEventListener('input', ()=>{ wcHistoryPage = 1; });
document.getElementById('wcHistorySearch').addEventListener('input', (e)=>{
  wcHistorySearchTerm = e.target.value;
  document.getElementById('wcHistorySearchClear').style.display = e.target.value ? 'block' : 'none';
  renderWorkOrderHistory();
});

document.getElementById('wcHistorySearchClear').addEventListener('click', ()=>{
  const inp = document.getElementById('wcHistorySearch');
  inp.value = '';
  wcHistorySearchTerm = '';
  document.getElementById('wcHistorySearchClear').style.display = 'none';
  renderWorkOrderHistory();
  inp.focus();
});

// Work Order shows scheduling fields and finalizes; Quote just emails
// ---------- Selecting several to delete at once ----------
// A list gets a bar: "Select" puts a tick on each row; then "Select all",
// "Delete N selected" (one confirmation) and "Done". The single delete
// buttons on each row keep working as before.
const listSelections = {};





// Shift-click (Oct 3): with Shift held, a click ticks every row from the last
// one clicked to this one, as in a file list
let selShiftHeld = false;
document.addEventListener('mousedown', e=>{
  selShiftHeld = !!e.shiftKey;
  // No text highlighted by the Shift-click while ticking rows
  if(e.shiftKey && Object.keys(listSelections || {}).some(k => listSelections[k] && listSelections[k].on)) e.preventDefault();
}, true);
document.addEventListener('click', e=>{ selShiftHeld = !!e.shiftKey; }, true);
// Shift-click on any list of tick boxes (Nov 1): Pool drains, filter clean
// groups, Email recipients, the customer pickers and the rest. Tick one, hold
// Shift and tick another further down (or up): every box in between is set
// the same way, each as if pressed, so the page's own handling runs for it.
// Only boxes in the same column of the same list count: their nearest shared
// container holds them, and their own row and the row around it look alike.
// Lists with ranges of their own (Select multiple, the Photo and Email
// columns) are left to those.
// Every window on the website (Nov 1): while one is open, the page behind it
// doesn't scroll; only the window does. Watches for windows coming and going,
// so new ones are covered too.
(function lockPageUnderWindows(){
  const check = ()=>{
    const open = Array.from(document.querySelectorAll('.confirm-overlay')).some(o => o.getClientRects().length && getComputedStyle(o).display !== 'none');
    document.documentElement.classList.toggle('weir-win-open', open);
    // A group's names card goes with the window it was over
    if(!open){ ['groupNamesTip', 'dayJobsTip'].forEach(id => { const tip = document.getElementById(id); if(tip) tip.remove(); }); }
  };
  let queued = false;
  const queue = ()=>{ if(!queued){ queued = true; requestAnimationFrame(()=>{ queued = false; check(); }); } };
  const start = ()=>{
    try{ new MutationObserver(queue).observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class']}); }catch(e){}
    check();
  };
  if(document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
(function shiftTickRanges(){
  let last = null, shiftAtDown = false, busy = false;
  const own = b => b.dataset.selTick || b.dataset.ownShift;
  const shape = b => [b.parentElement, b.parentElement && b.parentElement.parentElement]
    .map(x => x ? x.tagName + '.' + (x.className || '') : '').join('/');
  const usable = b => !b.disabled && b.getClientRects().length;
  document.addEventListener('pointerdown', e=>{
    shiftAtDown = !!e.shiftKey;
    // No text highlighted by a Shift-click on a tick box or its words
    const t = e.target;
    if(e.shiftKey && t && t.closest && (t.matches('input[type=checkbox]') || (t.closest('label') && t.closest('label').querySelector('input[type=checkbox]')))) e.preventDefault();
  }, true);
  document.addEventListener('click', e=>{
    const box = e.target;
    if(busy || !box || box.tagName !== 'INPUT' || box.type !== 'checkbox' || own(box)) return;
    const shift = e.shiftKey || shiftAtDown;
    shiftAtDown = false;
    const prev = last;
    last = box;
    if(!shift || !prev || prev === box || !prev.isConnected || shape(prev) !== shape(box)) return;
    // Their nearest shared container
    let common = box.parentElement;
    while(common && !common.contains(prev)) common = common.parentElement;
    if(!common || common === document.body || common === document.documentElement) return;
    const all = Array.from(common.querySelectorAll('input[type=checkbox]')).filter(b => !own(b) && shape(b) === shape(box) && usable(b));
    const a = all.indexOf(prev), z = all.indexOf(box);
    if(a === -1 || z === -1) return;
    const want = box.checked;
    const between = all.slice(Math.min(a, z), Math.max(a, z) + 1).filter(b => b !== box && b.checked !== want);
    if(!between.length) return;
    // After this press has been handled, the rest pressed one by one
    setTimeout(()=>{
      busy = true;
      try{ between.forEach(b=>{ if(b.isConnected && b.checked !== want) b.click(); }); }
      finally{ busy = false; last = box.isConnected ? box : null; }
    }, 0);
  }, true);
})();


// ---------- Current: what's still to be done, and removing what isn't needed ----------
let wcCurrentPage = 1;

// ---------- Opening a task or work order from Current (Oct 2) ----------
// Click a row: it opens in its form with every date still to come, and saving
// replaces those dates. Done ones are left as they are.
var wcEditSeries = null;   // {kind: 'task'|'wo', ids, workOrderId, number}





// ---------- Several technicians on one work order or task (Oct 2) ----------


// The bin drawing; a button holding it is styled as the square pale red bin
var WEIR_BIN_SVG = '<svg class="weir-bin" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-12M9 7V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v3" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"/></svg>';














// Changing Quote / Work Order / Task, or its tabs, or leaving the page, ends
// an edit, so a later Finalize or Add to route can't replace that series
document.addEventListener('click', e=>{
  if(!wcEditSeries) return;
  if(e.target.closest && e.target.closest('#wcTypeToggle [data-wctype], #wcViewControl [data-wcview], nav .tab')){
    wcEditSeries = null;
    try{ renderEditDates(); }catch(err){}
  }
}, true);

// ---------- Changing one from Current (Oct 19) ----------
// Pressing a work order or task row on Current opens it underneath: its date,
// ticks, technician, and line items and notes (a work order) or what it is and
// its details (a task). Save changes updates that one visit or task straight
// away, on the route too; Cancel closes it unchanged.
let wcCurOpen = null;



// The first tab or History, for whichever of Quote / Work Order / Task is chosen.
// var, not let: this is read as the page first loads.
var wcView = 'main';

// Field submissions of one kind only, so a work order never lands in the task
// history or the other way round. Kept on the phone for now; once they are
// stored on the server they arrive here under 'jobSubmissions'.
let wcSubmittedPage = 1;










// ---------- Where a job goes in the route (Oct 23) ----------


// The work order and task forms' pickers
var rpWo = null, rpTask = null;

['wcDate', 'taskDate'].forEach(id=>{
  const d = document.getElementById(id);
  if(d){ d.addEventListener('change', routePlaceRefresh); d.addEventListener('input', routePlaceRefresh); }
});





document.getElementById('wcType').addEventListener('change', applyWorkOrderType);

// ---------- Quote, Work Order and Task each keep their own entries ----------
// Nothing is saved. Leaving a tab holds what was typed for one minute; come back
// within it and it's all still there, after that the form starts blank. Held
// only in this page, so a reload clears it too. Quote and Work Order share one
// set of boxes, which is why each needs its own held copy.
const WC_DRAFT_MS = 30 * 1000;             // 30 seconds (Sept 30)
const wcDrafts = {};









document.querySelectorAll('#wcTypeToggle [data-wctype]').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    const leaving = document.getElementById('wcType').value;
    const arriving = btn.dataset.wctype;
    // Each kind keeps its own entries: hold this one's, start the next afresh
    // or with what it held a moment ago
    if(arriving !== leaving){ captureWcDraft(leaving); clearWcForm(leaving); }
    // Coming to Task from another kind starts with nobody chosen
    if(btn.dataset.wctype === 'Task' && document.getElementById('wcType').value !== 'Task'){
      setPickedTechIds(document.getElementById('taskTechnician'), []);
    }
    // Coming to any of the three from another starts on today's date, and on
    // its own tab rather than its History
    if(btn.dataset.wctype !== document.getElementById('wcType').value){ resetScheduleDates(); wcView = 'main'; wcCurrentPage = 1; wcHistoryPage = 1; wcSubmittedPage = 1; }
    document.getElementById('wcType').value = btn.dataset.wctype;
    applyWorkOrderType();
    if(arriving !== leaving){ restoreWcDraft(arriving); applyWorkOrderType(); }
  });
});

document.getElementById('wcCustomUnit').addEventListener('change', (e)=>{
  document.getElementById('wcCustomEvery').max = e.target.value === 'days' ? '365' : '52';
});
document.getElementById('wcRepeat').addEventListener('change', (e)=>{
  const box = document.getElementById('wcCustomRepeat');
  if(box) box.style.display = e.target.value === 'custom' ? 'flex' : 'none';
  const until = document.getElementById('wcRepeatUntilWrap');
  if(until) until.style.display = e.target.value === 'none' ? 'none' : 'block';
});




// ---------- Work order customer picker (multi-select search) ----------
let wcSelectedCustomerIds = [];











document.getElementById('wcCustomerSearch').addEventListener('focus', (e)=> renderWcSuggest(e.target.value));
document.getElementById('wcCustomerSearch').addEventListener('input', (e)=> renderWcSuggest(e.target.value));
document.getElementById('wcCustomerSearch').addEventListener('blur', ()=> setTimeout(hideWcSuggest, 150));

document.getElementById('btnSendWorkOrder').addEventListener('click', async ()=>{
  const picked = wcSelectedCustomerIds
    .map(id => customers.find(c => c.id === id))
    .filter(Boolean);
  const validItems = currentLineItems.filter(item => item.description && item.description.trim());
  // Everything it needs, all marked at once (Oct 21): a date, a customer and a
  // line item, and for a work order a technician. A name and notes can wait.
  {
    const isWOnow = document.getElementById('wcType').value === 'Work Order';
    const dateEl = document.getElementById('wcDate');
    const firstLine = document.querySelector('#wcLineItems .fountain-row input');
    const addLine = document.getElementById('btnAddLineItem');
    const ok = jobHasAll(document.getElementById('wcQuotesSection'), [
      [isWOnow && !dateEl.value, dateEl, 'Set a date first.', dateEl.parentNode],
      [picked.length === 0, document.getElementById('wcCustomerSearch'), 'Add a customer.'],
      [validItems.length === 0, firstLine || addLine, 'Add a line item.', firstLine ? firstLine.closest('#wcLineItems') : addLine.parentNode],
      [isWOnow && !pickedTechIds(document.getElementById('wcTechnician')).length, document.getElementById('wcTechnician'), 'Choose a technician.']
    ]);
    if(!ok) return;
  }

  const type = document.getElementById('wcType').value;
  const notes = document.getElementById('wcNotes').value.trim();
  const total = recalcWorkOrderTotal();

  // Work orders get finalized onto a technician's route instead of emailed
  if(type === 'Work Order'){
    const date = document.getElementById('wcDate').value;
    const techIds = pickedTechIds(document.getElementById('wcTechnician'));
    const repeat = document.getElementById('wcRepeat').value;
    if(!date || !techIds.length) return;   // marked above (Oct 21)

    let dates = workOrderDates(date, repeat,
      document.getElementById('wcCustomEvery').value,
      document.getElementById('wcCustomUnit').value);
    // Up to Until, when one is set (the first date always goes)
    const repeatUntil = repeat !== 'none' ? (document.getElementById('wcRepeatUntil').value || '') : '';
    if(repeatUntil) dates = dates.filter((d, i) => i === 0 || d <= repeatUntil);

    // Editing one from Current: its visits still to come are replaced, and
    // the first customer keeps its work order and number (Oct 2)
    const editing = wcEditSeries && wcEditSeries.kind === 'wo' ? wcEditSeries : null;
    const gone = new Set(editing ? editing.ids : []);
    // ...and it ends where it ended before (work orders have no Until date)
    if(editing && editing.lastDate && dates.length > 1){
      dates = dates.filter((d, i) => i === 0 || d <= editing.lastDate);
    }
    // Dates taken off while it was open stay off
    if(editing && editing.skip && editing.skip.length){
      dates = dates.filter(d => editing.skip.indexOf(d) === -1);
      if(!dates.length){ lsSet('scheduledWorkOrders', (lsGet('scheduledWorkOrders') || []).filter(j => !gone.has(j.id)));
        wcEditSeries = null; resetWorkOrderForm(); showToast('No visits left'); return; }
    }
    // A name-only customer goes to the job's technician, so their phone has them (Oct 26)
    { let ch = false; picked.forEach(c=>{ if(c && c.nameOnly && !c.technicianId){ c.technicianId = String(techIds[0]); ch = true; } }); if(ch) saveCustomers(); }
    const jobs = (lsGet('scheduledWorkOrders') || []).filter(j => !gone.has(j.id));
    // Where in the route, when one was assigned (Oct 23): the same for every date
    const placeAfter = rpWo ? rpWo.value() : undefined;
    const placed = placeAfter !== undefined ? {placeAfter: placeAfter} : {};
    picked.forEach((customer, ci)=>{
      const keep = editing && ci === 0 && editing.workOrderId;
      const woId = keep ? editing.workOrderId : 'wo_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
      // This work order's number: the next one up, unless it keeps its own
      const woNumber = keep && editing.number ? editing.number : nextWorkOrderNumber();
      if(!(keep && editing.number)) lsSet('workOrderCounter', woNumber);
      // A separate job for each technician, each ticked off by its own person
      techIds.forEach(techId => dates.forEach(d=>{
        jobs.push(Object.assign({
          id: 'woJob_' + Date.now() + '_' + Math.random().toString(36).slice(2,7),
          workOrderId: woId,
          workOrderNumber: woNumber,
          customerId: customer.id,
          technicianId: techId,
          date: d,
          title: validItems.map(i => i.description).join(', '),
          lineItems: validItems,
          notes,
          photoRequired: document.getElementById('wcPhotoRequired').checked, videoRequired: document.getElementById('wcVideoRequired').checked,
          emailCustomer: document.getElementById('wcEmailCustomer').checked,
          emailPrices: document.getElementById('wcEmailPrices').checked,
          status: 'scheduled'
        }, placed));
      }));
      const header = {
        number: woNumber,
        photoRequired: type === 'Work Order' && document.getElementById('wcPhotoRequired').checked,
        videoRequired: type === 'Work Order' && document.getElementById('wcVideoRequired').checked,
        emailCustomer: document.getElementById('wcEmailCustomer').checked,
        emailPrices: document.getElementById('wcEmailPrices').checked,
        id: woId, customerId: customer.id, type, lineItems: validItems, notes, total,
        technicianId: techIds[0], technicianIds: techIds, date, repeat, repeatUntil,
        createdAt: new Date().toISOString(),
        status: 'finalized'
      };
      const was = keep ? workOrders.findIndex(w => w && w.id === woId) : -1;
      if(was !== -1){
        // Edited for one technician: the others stay on it
        const others = (workOrders[was].technicianIds || []).map(String);
        header.technicianIds = Array.from(new Set(others.concat(techIds.map(String))));
        header.technicianId = header.technicianIds[0];
        workOrders[was] = Object.assign({}, workOrders[was], header, {createdAt: workOrders[was].createdAt || header.createdAt});
      }
      else workOrders.push(header);
    });
    const wasEditing = !!editing;
    wcEditSeries = null;
    lsSet('scheduledWorkOrders', jobs);
    saveWorkOrders();
    renderWorkOrderHistory();
    resetWorkOrderForm();

    const visits = dates.length * picked.length;
    showNextQuoteNumber();
    if(wasEditing){
      // Back to Current, where it was opened from
      document.getElementById('wcType').value = 'Work Order';
      wcView = 'current';
      applyWorkOrderType();
      showToast('Work order saved \u2014 ' + visits + (visits === 1 ? ' visit' : ' visits'));
      return;
    }
    showToast('Finalized — ' + visits + (visits === 1 ? ' visit' : ' visits') +
      ' added to ' + techNamesFor(techIds) + (techIds.length === 1 ? "'s route" : "'s routes"));
    return;
  }

  // Quotes are emailed to each selected customer
  // Dated the day it's sent (Oct 27: no date box on a quote)
  const quoteDate = (()=>{ const d = new Date(); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); })();
  const quoteDateText = quoteDate
    ? new Date(quoteDate + 'T12:00:00').toLocaleDateString(undefined,{month:'long', day:'numeric', year:'numeric'})
    : new Date().toLocaleDateString(undefined,{month:'long', day:'numeric', year:'numeric'});

  let sentCount = 0;
  for(const customer of picked){
    let message = `${type.toUpperCase()}\nDate: ${quoteDateText}\n${customer.name}${customer.address ? ' — ' + customer.address : ''}\n\n`;
    validItems.forEach(item=>{
      const qty = parseFloat(item.qty) || 0;
      const price = parseFloat(item.price) || 0;
      message += `${item.description}  x${qty}  $${price.toFixed(2)} each  =  $${(qty*price).toFixed(2)}\n`;
    });
    message += `\nTOTAL: $${total.toFixed(2)}`;
    if(notes) message += `\n\nNotes: ${notes}`;

    // The company's own name, not one written into the page
    const subject = type + ' from ' + companyName() + ' — ' + customer.name;
    // Approve / Deny buttons: a secret code for this quote, saved on the server
    // before sending (without it, the email just goes without the buttons)
    const quoteId = 'wo_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
    const expiresDays = type === 'Quote' ? quoteExpiresDays() : null;
    if(expiresDays) message += `\n\nThis estimate expires in ${expiresDays} ${expiresDays === 1 ? 'day' : 'days'}.`;
    // This quote's number: the next one up
    const quoteNumber = nextQuoteNumber();
    lsSet('quoteCounter', quoteNumber);
    // The breakdown kept with the code, for the email's Download quote (Oct 15)
    const details = quoteDownloadDetails(customer, type, quoteDateText, validItems, total, notes, quoteNumber, expiresDays,
      document.getElementById('wcQuoteName').value.trim());
    const respondUrl = await registerQuoteResponse(quoteId, expiresDays, details);
    const emailHtml = quoteEmailHtml(customer, type, quoteDateText, validItems, total, notes, null, respondUrl, quoteNumber, expiresDays);
    const sent = await sendQuoteEmail(customer, subject, emailHtml, message);
    if(sent) sentCount++;

    workOrders.push({
      number: quoteNumber,
      name: document.getElementById('wcQuoteName').value.trim(),
      // The email exactly as sent, to show again from Current or History
      emailHtml: emailHtml,
      emailSubject: subject,
      id: quoteId,
      customerId: customer.id,
      type,
      lineItems: validItems,
      notes,
      total,
      date: quoteDate || '',
      createdAt: new Date().toISOString(),
      // How many days the customer has to answer (quotes only)
      expiresDays: expiresDays || undefined,
      status: sent ? 'sent' : 'draft'
    });
  }

  saveWorkOrders();
  renderWorkOrderHistory();
  resetWorkOrderForm();
  showNextQuoteNumber();
  showToast(sentCount === picked.length
    ? type + ' sent to ' + sentCount + (sentCount === 1 ? ' customer' : ' customers')
    : type + ' saved — ' + sentCount + ' of ' + picked.length + ' emailed');
});


// ---------- Quotes by email, in the service report's style ----------
// Built the same way as the emailed service report: tables and inline styles,
// the company's colour and sign-off from the report settings, and the contact
// line at the foot. Sent through the same server function as reports, so it
// arrives from the company's name with replies going to the company.
// What the company set for the top and bottom of a quote email
const QUOTE_EMAIL_DEFAULTS = {
  header: '',          // blank means the company name
  subheader: '',
  body: 'Hi {first name},\nHere\u2019s your estimate. Please review it when you have a chance, and let us know if you\u2019d like us to proceed.',   // above the items (Nov 1)
  closing: 'Questions, or ready to go ahead? Just reply to this email.',
  signoff: null,       // null means the report's sign-off
  showContact: true
};








// ---------- Customize email: the window ----------


(function wireQuoteEmailWindow(){
  const overlay = document.getElementById('quoteEmailOverlay');
  const close = ()=>{ overlay.style.display = 'none'; };
  document.getElementById('btnCustomizeQuoteEmail').addEventListener('click', ()=>{
    fillQuoteEmailForm(loadQuoteEmailStyle());
    overlay.style.display = 'flex';
  });
  document.getElementById('btnCancelQuoteEmail').addEventListener('click', close);
  document.getElementById('btnSaveQuoteEmail').addEventListener('click', ()=>{
    lsSet('quoteEmailStyle', quoteEmailFormValues());
    close();
    showToast('Estimate email saved');
  });
  // Asks first: confirming puts the defaults back and saves them there and then
  document.getElementById('btnQeReset').addEventListener('click', async ()=>{
    const ok = await confirmDialog(
      'Reset the estimate email to its default? This will permanently delete your edits to the email.',
      'Reset');
    if(!ok) return;
    const defaults = Object.assign({}, QUOTE_EMAIL_DEFAULTS);
    lsSet('quoteEmailStyle', defaults);
    fillQuoteEmailForm(defaults);
    showToast('Estimate email reset to default');
  });
  // What it looks like with what's in the boxes now, before saving
  document.getElementById('btnQePreview').addEventListener('click', ()=>{
    const sample = {name: 'Sample Customer', address: '123 Example St'};
    const items = [{description: 'Acid wash', qty: 1, price: 250}, {description: 'Filter clean', qty: 2, price: 85}];
    const html = quoteEmailHtml(sample, 'Quote', new Date().toLocaleDateString(undefined, {month:'long', day:'numeric', year:'numeric'}),
      items, 420, 'Notes you add to an estimate appear here.', quoteEmailFormValues(), (()=>{
        // A sample answer link (Nov 18): the Approve, Decline, Download and Send a message buttons show, none can be pressed
        const t = '0123456789abcdef0123456789abcdef'; quoteCanDownload[t] = true;
        return new URL('quote-response.html', location.href).href.split('?')[0] + '?s=sample&t=' + t;
      })());
    const view = document.createElement('div');
    view.style.cssText = 'position:fixed;inset:0;z-index:330;background:rgba(9,32,34,0.55);display:flex;align-items:center;justify-content:center;padding:18px;';
    const card = document.createElement('div');
    card.style.cssText = 'background:var(--card);border-radius:14px;padding:16px;max-width:640px;width:100%;max-height:88vh;display:flex;flex-direction:column;';
    card.innerHTML = '<h2 style="margin:0 0 10px;">What your customer sees</h2>';
    const frame = document.createElement('iframe');
    frame.style.cssText = 'flex:1;min-height:440px;width:100%;border:1px solid var(--line);border-radius:10px;background:#F4F6F5;';
    card.appendChild(frame);
    const shut = document.createElement('button');
    shut.className = 'btn btn-primary';
    shut.style.cssText = 'width:auto;align-self:flex-end;margin-top:12px;';
    shut.textContent = 'Close';
    card.appendChild(shut);
    view.appendChild(card);
    document.body.appendChild(view);
    const doc = frame.contentDocument || frame.contentWindow.document;
    doc.open(); doc.write(quoteHtmlForLook(html)); doc.close();
    const done = ()=>{ if(view.parentNode) view.remove(); };
    shut.addEventListener('click', done);
  });
})();



// Work orders made here before the number was shared left the shared number
// behind them; the app only sees the shared one, so it's brought up to date
(function workOrderCounterCatchUp(){
  try{
    const used = (workOrders || []).filter(w => w && w.type === 'Work Order')
      .reduce((m, w) => Math.max(m, Number(w.number) || 0), 0);
    if(used > (Number(lsGet('workOrderCounter')) || 0)) lsSet('workOrderCounter', used);
  }catch(e){ weirProblem('nextWorkOrderNumber', e); }
})();

// A quote's or work order's number at the top of the form: a large number with
// a light # (Oct 2, style E). Whatever sets "#0012" here is drawn that way.
(function bigNumber(){
  const el = document.getElementById('wcQuoteNumber');
  if(!el) return;
  const draw = ()=>{
    if(el.querySelector('.num-hash')) return;
    const t = (el.textContent || '').trim();
    const m = t.match(/^#(.+)$/);
    if(!m) return;
    el.innerHTML = '<span class="num-hash">#</span>' + m[1].replace(/[<>&]/g, '');
  };
  new MutationObserver(draw).observe(el, {childList: true, characterData: true, subtree: true});
  draw();
})();










// ---------- Customers approve or deny a quote from its email ----------




// Which codes have their breakdown on the server (so the email offers Download)
var quoteCanDownload = {};


// A quote the customer hasn't answered 30 days after it was sent has expired:
// it moves from Current to History, tagged EXPIRED (grey). The customer can no
// longer answer it either (the quote-response function says it's expired).
// var: the Quote form can be emptied before this line has run
var QUOTE_ANSWER_DAYS = 30;





// Checked every minute while signed in, and on opening the WorkCenter
setInterval(takeQuoteAnswers, 60000);
// and once shortly after the page opens
setTimeout(takeQuoteAnswers, 4000);





// ---------- Quotes & work orders on a customer's profile ----------
// ---------- Quotes & Orders (Oct 3) ----------
// Everything the office has asked for at this customer, as rows like Service
// Reports': quotes, work order visits, filter cleans and tasks, each marked
// Current or Completed. Built from the same records WorkCenter uses, so
// anything removed there is gone here too. Press a row to open it.
let qoOpenId = null;











// ---------- Email to customer and Download, inside an opened job (Oct 25) ----------











let qoDateFilter = '';
let qoCustomerId = null;









document.getElementById('btnMultiQo').addEventListener('click', openMultiQoPicker);
document.getElementById('qoKindFilter').addEventListener('change', ()=>{
  qoOpenId = null;
  if(qoCustomerId) renderCustomerWorkOrders(qoCustomerId);
});

document.getElementById('qoDateClear').addEventListener('click', ()=>{
  const i = document.getElementById('qoDateFilter');
  i.value = '';
  i.dispatchEvent(new Event('change'));
});
document.getElementById('qoDateFilter').addEventListener('input', syncQoDateClear);
document.getElementById('qoDateFilter').addEventListener('change', e=>{
  syncQoDateClear();
  qoDateFilter = e.target.value || '';
  qoOpenId = null;
  if(qoCustomerId) renderCustomerWorkOrders(qoCustomerId);
});


// A pool drain's Before draining ticks (Nov 1) arrive in doneExtraWork with
// any extra work: split them out to show under their own heading
var DRAIN_CHECKS = ['Autofill valve turned off', 'Pump turned off'];

let qoLastDrawn = '';
// 10 jobs a page (Nov 1); another customer, date or kind starts on page 1
const QO_PER_PAGE = 10;
let qoPage = 1, qoPageKey = '';


// ---------- Service Calls ----------
let serviceCalls = lsGet('serviceCalls') || [];





document.getElementById('btnScheduleCall').addEventListener('click', ()=>{
  const customerId = document.getElementById('scCustomer').value;
  const customer = customers.find(c => c.id === customerId);
  if(!customer){ showToast('Select a customer first'); return; }
  const date = document.getElementById('scDate').value;
  if(!date){ showToast('Pick a date'); return; }
  const time = document.getElementById('scTime').value;
  const reason = document.getElementById('scReason').value.trim();

  serviceCalls.push({
    id: 'call_' + Date.now(),
    customerId, date, time, reason,
    status: 'scheduled',
    createdAt: new Date().toISOString()
  });
  saveServiceCalls();
  renderServiceCallsList();
  document.getElementById('scDate').value = '';
  document.getElementById('scTime').value = '';
  document.getElementById('scReason').value = '';
  document.getElementById('scReason').style.height = '52px';
  showToast('Service call scheduled for ' + customer.name);
});






// Nine-colour palette for a single quick button

// ---------- Linking a reading to a dosage ----------
// "When Free chlorine is 5, put 1 tab in" — saves the tech entering something
// they always do anyway.
const RULE_OPS = [
  {op:'eq',      label:'is exactly'},
  {op:'lte',     label:'is at or below'},
  {op:'gte',     label:'is at or above'},
  {op:'lt',      label:'is below'},
  {op:'gt',      label:'is above'},
  {op:'between', label:'is between'}
];




















let draggedButtonCtx = null;

let draggedConfigItem = null;
















wireApplyAll('chkApplyAllBodies', 'applyPoolChemicalsToAll', 'chemicals', 'chemicals');
wireApplyAll('chkApplyAllDosages', 'applyPoolDosagesToAll', 'dosages', 'dosages');


// ---------- Custom per-body configuration ----------
// Overrides live at poollog:customChemConfig => { customerId: { bodyKey: {chemicals, dosages} } }
// ---------- Custom setup per customer, per body of water ----------
// Stored as customConfig[customerId][bodyKey] = {chemicals, dosages}.
// Anything not set here falls back to the standard Pool/Spa/Extra lists.
let customConfig = lsGet('customChemConfig') || {};

// ---------- A customer's quick buttons follow the company's (Oct 15) ----------




// ---------- Groups of customers who share a setup ----------
// A group holds one setup and every member follows it. Changing the group
// writes that setup onto each member, which is what the phones already read,
// so nothing on a phone has to know groups exist.
//
// A member's own tweak does not survive: the group is what they belong to, and
// the warning when adding them says so. Taking someone out of a group clears
// their setup, so they go back to the company defaults rather than keeping a
// copy of a group they are no longer in.
let customerGroups = lsGet('customerGroups') || [];








let customCustomerId = null;
let customBodyKey = null;
let customCustHideTimer = null;
let customSnapshot = null;


// Which group's list of customers is open; one at a time
let groupOpenId = null;

// ---------- Ten to a page on this tab ----------
// Page numbers built exactly like the customer list's. `wrapStyle` places the
// block: between the groups and the section below, or under the last customer.
const CUSTOM_PER_PAGE = 10;
let groupListPage = 1;
let customSetupPage = 1;



// ---------- The group window ----------
let editingGroupId = null;
let groupPicked = new Set();











// Opens a group's setup in the editor below, the same as opening a customer
let customGroupId = null;



document.addEventListener('DOMContentLoaded', ()=>{
  const add = document.getElementById('btnNewCustomerGroup');
  if(add) add.addEventListener('click', ()=> openGroupWindow(null));
  const cancel = document.getElementById('btnCancelGroup');
  if(cancel) cancel.addEventListener('click', closeGroupWindow);
  const overlay = document.getElementById('groupOverlay');
  const search = document.getElementById('groupSearch');
  if(search) search.addEventListener('input', ()=> renderGroupPickList(search.value));

  const save = document.getElementById('btnSaveGroup');
  if(save) save.addEventListener('click', ()=>{
    const err = document.getElementById('groupError');
    const say = t => { err.textContent = t || ''; err.style.display = t ? 'block' : 'none'; };
    const name = (document.getElementById('groupName').value || '').trim();
    if(!name){ say('Give the group a name.'); return; }
    if(!groupPicked.size){ say('Choose at least one customer.'); return; }

    const chosen = Array.from(groupPicked);
    let group = customerGroups.find(g => g.id === editingGroupId);
    if(!group){
      group = {id: 'grp_' + Date.now(), name: name, customerIds: [], config: {}};
      customerGroups.push(group);
    }

    // Anyone taken out goes back to the company defaults
    (group.customerIds || []).forEach(id=>{ if(chosen.indexOf(id) === -1) clearSetupFor(id); });
    // And anyone in another group leaves that one
    customerGroups.forEach(g=>{
      if(g.id === group.id) return;
      g.customerIds = (g.customerIds || []).filter(id => chosen.indexOf(id) === -1);
    });

    group.name = name;
    group.customerIds = chosen;
    saveCustomerGroups();
    applyGroupToMembers(group);

    closeGroupWindow();
    renderGroupList();
    renderExistingCustomSetups();
    showToast('Saved \u2014 ' + chosen.length + (chosen.length === 1 ? ' customer' : ' customers') + ' in ' + name);
  });
});




// One-off tidy: earlier builds saved a customer's setup the moment you viewed
// them, so remove any that are still identical to the standard lists.
(function clearUntouchedCustomSetups(){
  if(lsGet('customSetupsTidied')) return;
  const chem = lsGet('chemConfig');
  if(!chem){ lsSet('customSetupsTidied', true); return; }
  let removed = 0;
  Object.keys(customConfig).forEach(cid=>{
    Object.keys(customConfig[cid] || {}).forEach(bodyKey=>{
      const base = bodyKey === 'pool' ? 'pool' : (bodyKey === 'spa' ? 'spa' : 'fountain');
      if(!chem[base]) return;
      const mine = JSON.stringify(customConfig[cid][bodyKey]);
      const std = JSON.stringify({chemicals: chem[base].chemicals, dosages: chem[base].dosages});
      if(mine === std){ delete customConfig[cid][bodyKey]; removed++; }
    });
    if(Object.keys(customConfig[cid]).length === 0) delete customConfig[cid];
  });
  if(removed) lsSet('customChemConfig', customConfig);
  lsSet('customSetupsTidied', true);
})();


// Shows exactly who has a custom setup, so nothing is customised invisibly



// Put the editors away without touching what was saved
// Starting one from scratch: clears whoever is loaded and puts the cursor in
// the search box, so the next thing typed is the customer's name.
document.addEventListener('DOMContentLoaded', ()=>{
  const find = document.getElementById('techAssignedSearch');
  const clear = document.getElementById('techAssignedSearchClear');
  if(find){
    find.addEventListener('input', ()=>{
      techAssignedSearchTerm = find.value;
      if(clear) clear.style.display = find.value ? 'flex' : 'none';
      techAssignedPage = 1;
      if(currentTechDetailId) renderTechAssignedList(currentTechDetailId);
    });
  }
  if(clear) clear.addEventListener('click', ()=>{
    techAssignedSearchTerm = '';
    if(find){ find.value = ''; find.focus(); }
    clear.style.display = 'none';
    if(currentTechDetailId) renderTechAssignedList(currentTechDetailId);
  });
});





document.getElementById('btnClearAllCustom').addEventListener('click', async ()=>{
  const count = Object.keys(customConfig).filter(cid => customers.some(x => x.id === cid)).length;
  if(count === 0){ showToast('Nothing to clear'); return; }
  const ok = await confirmDialog('Remove every custom setup? ' + count +
    (count === 1 ? ' customer goes' : ' customers go') +
    ' back to the standard Pool, Spa, and Extra lists. This cannot be undone.');
  if(!ok) return;
  customConfig = {};
  saveCustomConfig();
  customCustomerId = null;
  customBodyKey = null;
  const searchEl = document.getElementById('customCustSearch');
  if(searchEl) searchEl.value = '';
  const clearEl = document.getElementById('customCustClear');
  if(clearEl) clearEl.style.display = 'none';
  renderCustomBodies();
  renderExistingCustomSetups();
  renderChemConfigLists();
  showToast('All custom setups cleared');
});

// All quick button colors on Customer Customization (Oct 8): every customer
// with their own setup, and every group's setup, all bodies of water, in one
// colour. The standard lists are left alone.
document.getElementById('btnAllCustomQuickColors').addEventListener('click', async ()=>{
  const people = Object.keys(customConfig).filter(cid => customers.some(x => x.id === cid));
  if(!people.length && !customerGroups.some(g => g.config && Object.keys(g.config).length)){
    showToast('Nobody has a custom setup yet');
    return;
  }
  const pick = await pickQuickColor('Color for every customized customer\u2019s quick buttons', false);
  if(!pick) return;
  const lists = [];
  const everyone = lsGet('customChemConfig') || {};
  const addSetup = setup => Object.keys(setup || {}).forEach(k => {
    if(!setup[k] || lists.indexOf(setup[k]) !== -1) return;
    // Their buttons as they show now, so the colour goes on those (Oct 15)
    followCompanyButtons(setup[k], chemConfig[customBaseType(k)], everyone, true);
    lists.push(setup[k]);
  });
  Object.keys(customConfig).forEach(cid => addSetup(customConfig[cid]));
  customerGroups.forEach(g => addSetup(g.config));
  // A body of water open but not yet changed: its copy follows too
  if(customWorking && lists.indexOf(customWorking) === -1) lists.push(customWorking);
  let n = 0;
  lists.forEach(l=>{
    l.defaultButtonColor = pick.key;
    ['chemicals', 'dosages'].forEach(part => (l[part] || []).forEach(it=>{
      n += colorAllButtons(it, pick.key);
      if(Array.isArray(it.buttons)) it.buttonsOwn = true;   // coloured for them: theirs now
      delete it.buttonColor;
    }));
  });
  saveCustomerGroups();
  lsSet('customChemConfig', customConfig);
  renderChemConfigLists();
  showToast('Every customized customer\u2019s quick buttons now ' + QUICK_BUTTON_COLORS[pick.key].label.toLowerCase());
});



// Held in memory until something is actually changed, so simply looking at a
// customer doesn't mark them as customised.
let customWorking = null;
let customWorkingFor = null;





// Buttons for each of the customer's bodies of water





// ---------- Customer search ----------




document.getElementById('customCustSearch').addEventListener('focus', (e)=>{
  if(customCustHideTimer){ clearTimeout(customCustHideTimer); customCustHideTimer = null; }
  // Clear a chosen name so the full list shows, without touching the tap
  // itself — calling preventDefault here would stop the keyboard opening.
  if(e.target.value){
    e.target.value = '';
    const clr = document.getElementById('customCustClear');
    if(clr) clr.style.display = 'none';
  }
  renderCustomCustSuggest('');
});

// Tapping a field that already holds a name clears it and shows everyone,
// so you can either scroll the list or start typing a different name.

document.getElementById('customCustSearch').addEventListener('input', (e)=>{
  document.getElementById('customCustClear').style.display = e.target.value ? 'flex' : 'none';
  renderCustomCustSuggest(e.target.value);
});
document.getElementById('customCustSearch').addEventListener('blur', ()=>{
  customCustHideTimer = setTimeout(hideCustomCustSuggest, 150);
});
document.getElementById('customCustClear').addEventListener('click', ()=>{
  if(customCustHideTimer){ clearTimeout(customCustHideTimer); customCustHideTimer = null; }
  const inp = document.getElementById('customCustSearch');
  inp.value = '';
  customCustomerId = null;
  customBodyKey = null;
  document.getElementById('customCustClear').style.display = 'none';
  renderCustomBodies();
  renderExistingCustomSetups();
  renderChemConfigLists();
  // Leave it empty and closed — no focus, no list, no keyboard
  hideCustomCustSuggest();
  inp.blur();
});

// ---------- Undo and delete ----------
document.getElementById('btnUndoCustomConfig').addEventListener('click', async ()=>{
  if(!customCustomerId || !customBodyKey || !customSnapshot){
    showToast('Nothing to undo');
    return;
  }
  const cust = customers.find(c => c.id === customCustomerId);
  const ok = await confirmDialog('Undo every change made to this setup since you opened it?', 'Undo changes');
  if(!ok) return;
  customConfig[customCustomerId][customBodyKey] = JSON.parse(JSON.stringify(customSnapshot));
  saveCustomConfig();
  renderChemConfigLists();
  showToast('Changes undone');
});

document.getElementById('btnDeleteCustomConfig').addEventListener('click', async ()=>{
  if(!customCustomerId || !customBodyKey){
    showToast('Pick a customer and a body of water first');
    return;
  }
  const cust = customers.find(c => c.id === customCustomerId);
  const ok = await confirmDialog('Remove this custom setup? ' +
    (cust ? cust.name : 'This customer') + ' will go back to the standard lists for this body of water.');
  if(!ok) return;
  if(customConfig[customCustomerId]) delete customConfig[customCustomerId][customBodyKey];
  if(customConfig[customCustomerId] && Object.keys(customConfig[customCustomerId]).length === 0){
    delete customConfig[customCustomerId];
  }
  saveCustomConfig();
  takeCustomSnapshot();
  renderChemConfigLists();
  showToast('Custom setup removed');
});


// What a technician must photograph, on the Technicians page. Before and after
// are ticked per body of water; the gate is one photo for the whole visit, so
// it has a single tick and is kept with the pool's setup.
const PHOTO_BODIES = [['pool', 'Pool'], ['spa', 'Spa'], ['fountain', 'Extra']];

// Which step's technician list is open, if any
let photoStepOpen = null;



// ---------- Everyone ----------
// A company setting, not a shortcut: it covers every technician, including
// ones added later. {step: {pool, spa, fountain, gate, skip, optional}}.
// Until the company sets anything, the after photo is required on pools.
const PHOTO_EVERYONE_START = {after: {pool: true}};












// ---------- What a photo is for everyone, before exceptions ----------
// Three states rather than two:
//   off       the step never appears
//   optional  the step appears, and can be walked past
//   required  the step appears and must be done
//
// A technician can be raised to required or dropped to off on their own. Left
// alone, they follow the row.
const PHOTO_STATES = ['off', 'optional', 'required'];

























// The window for adding one, or changing one that exists
let photoTaskEditing = null;
const photoTaskCustomers = new Set();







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

  // The two tabs on the Technicians page
  document.querySelectorAll('#techMainTabs .history-type-btn').forEach(btn=>{
    btn.addEventListener('click', ()=>{
      document.querySelectorAll('#techMainTabs .history-type-btn')
        .forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      const photos = btn.dataset.techmain === 'photos';
      const route = btn.dataset.techmain === 'route';
      const list = document.getElementById('techListPane');
      const card = document.getElementById('photoRequireCard');
      const routeCard = document.getElementById('techRouteWebCard');
      const signIn = document.getElementById('techSignInCard');
      if(list) list.style.display = (photos || route) ? 'none' : '';
      if(card) card.style.display = photos ? 'block' : 'none';
      if(routeCard) routeCard.style.display = route ? 'block' : 'none';
      // Today's Route is about the day, not signing in (Oct 12)
      if(signIn) signIn.style.display = route ? 'none' : '';
      if(photos) renderPhotoRequirements();
      if(route){ twFillTechMenu(); renderTechRouteWeb(); }
    });
  });
});




// ---------- Per-customer heads-up settings ----------


document.getElementById('chkAutoNotify').addEventListener('change', (e)=>{
  const cust = customers.find(c => c.id === customCustomerId);
  if(!cust) return;
  cust.autoNotify = e.target.checked;
  if(cust.autoNotify && !cust.autoNotifyLead) cust.autoNotifyLead = 2;
  saveCustomers();
  renderCustomerNotify();
  showToast(cust.autoNotify
    ? 'Automatic message on for ' + displayName(cust.name)
    : 'Automatic message off');
});

document.getElementById('autoNotifyLead').addEventListener('change', (e)=>{
  const cust = customers.find(c => c.id === customCustomerId);
  if(!cust) return;
  cust.autoNotifyLead = parseInt(e.target.value, 10) || 2;
  saveCustomers();
  renderCustomerNotify();
  showToast('Set to ' + cust.autoNotifyLead + ' stop'
    + (cust.autoNotifyLead === 1 ? '' : 's') + ' before');
});



document.querySelectorAll('#chemConfigTypeControl .history-type-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    selectedChemConfigType = btn.dataset.type;
    if(selectedChemConfigType === 'custom'){
      // Always start fresh — no customer carried over from last time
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
      renderExistingCustomSetups();
    }
    renderChemConfigLists();
  });
});

document.getElementById('btnAddChemical').addEventListener('click', ()=>{
  const key = 'chem_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
  const lists = activeConfigLists();
  if(!lists){ showToast('Pick a customer and a body of water first'); return; }
  lists.chemicals.push({key, label:'', unit:'', buttons:[]});
  // The lists being edited — a customer's own on Customer Customization (Oct 8;
  // this saved the standard lists, so the customer's new row wasn't kept)
  saveActiveConfig();
  renderChemConfigLists();
  const inputs = document.querySelectorAll('#chemConfigChemicalsList input');
  if(inputs.length) inputs[inputs.length - 2].focus();
});

// All quick button colors: every chemical's and dosage's buttons on this body
// of water, or on all of them, in one colour
document.getElementById('btnAllQuickColors').addEventListener('click', async ()=>{
  const pick = await pickQuickColor('Color for every quick button', true);
  if(!pick) return;
  let lists = [];
  if(pick.allBodies){
    if(selectedChemConfigType === 'custom'){
      // This customer's own setups (bodies still on the company's follow it)
      const mine = (customCustomerId && customConfig[customCustomerId]) || {};
      const everyone = lsGet('customChemConfig') || {};
      lists = Object.keys(mine).map(k => followCompanyButtons(mine[k], chemConfig[customBaseType(k)], everyone, true));
      const here = activeConfigLists();
      if(here && lists.indexOf(here) === -1) lists.push(here);
    } else {
      lists = ['pool', 'spa', 'fountain'].map(k => chemConfig[k]).filter(Boolean);
    }
  } else {
    const here = activeConfigLists();
    if(here) lists = [here];
  }
  let n = 0;
  lists.forEach(l=>{
    l.defaultButtonColor = pick.key;      // new buttons on this body of water start in it
    ['chemicals', 'dosages'].forEach(part => (l[part] || []).forEach(it=>{
      n += colorAllButtons(it, pick.key);
      if(Array.isArray(it.buttons)) markButtonsOwn(it);   // coloured for this customer: theirs now
      delete it.buttonColor;              // the page-wide choice was just applied over them
    }));
  });
  saveActiveConfig();
  renderChemConfigLists();
  showToast(n + ' quick button' + (n === 1 ? '' : 's') + ' now ' + QUICK_BUTTON_COLORS[pick.key].label.toLowerCase()
    + (pick.allBodies ? ', on every body of water' : ''));
});

document.getElementById('btnAddDosage').addEventListener('click', ()=>{
  const key = 'dose_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
  const lists = activeConfigLists();
  if(!lists){ showToast('Pick a customer and a body of water first'); return; }
  lists.dosages.push({key, label:'', unit:'', buttons:[]});
  saveActiveConfig();      // the customer's own lists there, not the standard ones (Oct 8)
  renderChemConfigLists();
  const inputs = document.querySelectorAll('#chemConfigDosagesList input');
  if(inputs.length) inputs[inputs.length - 2].focus();
});





// The season the window is changing; null while it's adding a new one
let seasonEditingId = null;
const SEASON_ADD_INTRO = 'A season has its own chemicals, dosages, dosage rules and quick buttons, used automatically between these dates every year. It starts as a copy of your year-round ones.';






document.getElementById('btnEditSeason').addEventListener('click', openSeasonEdit);

document.getElementById('btnAddSeason').addEventListener('click', ()=> openSeasonWindow(false));
document.getElementById('btnCancelSeason').addEventListener('click', closeSeasonWindow);
// Picking the first day moves straight on to the last
document.getElementById('seasonFrom').addEventListener('change', ()=>{
  const to = document.getElementById('seasonTo');
  if(!to.value){
    to.focus();
    try{ if(typeof to.showPicker === 'function') to.showPicker(); }catch(e){}
  }
});
document.getElementById('seasonName').addEventListener('keydown', e=>{
  if(e.key === 'Enter'){ e.preventDefault(); document.getElementById('btnSaveSeason').click(); }
});

document.getElementById('btnSaveSeason').addEventListener('click', ()=>{
  const err = document.getElementById('seasonError');
  const say = msg => { err.textContent = msg; err.style.display = 'block'; };
  const name = document.getElementById('seasonName').value.trim();
  const fromVal = document.getElementById('seasonFrom').value;
  const toVal = document.getElementById('seasonTo').value;
  if(!name){ say('Give the season a name.'); return; }
  if(/^year-round$/i.test(name)){ say('Choose another name \u2014 Year-round is the rest of the year.'); return; }
  // The season being edited doesn't count against itself
  const others = chemSeasons.filter(x => x.id !== seasonEditingId);
  if(others.some(x => (x.name || '').trim().toLowerCase() === name.toLowerCase())){
    say('There is already a season called ' + name + '.'); return;
  }
  if(!fromVal || !toVal){ say('Pick the first and last day of the season.'); return; }
  if(!seasonEditingId && chemSeasons.length >= MAX_SEASONS){ say('You can have up to four seasons.'); return; }
  const season = {
    id: 'season_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
    name: name,
    start: seasonMonthDay(fromVal),
    end: seasonMonthDay(toVal),
    lists: seasonSnapshot(loadBaseChemConfig())
  };
  // One season a day: every day of a leap year is checked against the others
  const day = new Date(2024, 0, 1);
  for(let i = 0; i < 366; i++, day.setDate(day.getDate() + 1)){
    const md = String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
    if(!seasonCovers(season, md)) continue;
    const clash = others.find(x => seasonCovers(x, md));
    if(clash){ say('Those dates overlap ' + clash.name + ' (' + seasonDatesText(clash) + ').'); return; }
  }
  if(seasonEditingId){
    // Name and dates only; its rules and buttons are kept
    const kept = chemSeasons.find(x => x.id === seasonEditingId);
    if(!kept){ closeSeasonWindow(); return; }
    kept.name = name;
    kept.start = season.start;
    kept.end = season.end;
    saveChemSeasons();
    closeSeasonWindow();
    renderSeasonStrip();
    showToast(name + ' saved \u2014 ' + seasonDatesText(kept));
    return;
  }
  chemSeasons.push(season);
  saveChemSeasons();
  closeSeasonWindow();
  selectedSeasonId = season.id;
  chemConfig = loadChemConfig();
  renderSeasonStrip();
  renderChemConfigLists();
  showToast(name + ' added \u2014 its setup below is its own');
});

document.getElementById('btnRemoveSeason').addEventListener('click', async ()=>{
  const season = activeSeason();
  if(!season) return;
  const ok = await confirmDialog('Remove the ' + season.name + ' season (' + seasonDatesText(season) + ')? '
    + 'Its own chemicals, dosages, rules and buttons are removed for good, on every device, and the year-round setup is used on those dates instead.',
    'Delete season');
  if(!ok) return;
  chemSeasons = chemSeasons.filter(x => x.id !== season.id);
  saveChemSeasons();
  selectedSeasonId = null;
  chemConfig = loadChemConfig();
  renderSeasonStrip();
  renderChemConfigLists();
  showToast(season.name + ' removed');
});

document.getElementById('btnRestoreChemDefaults').addEventListener('click', async ()=>{
  const typeLabel = selectedChemConfigType.charAt(0).toUpperCase() + selectedChemConfigType.slice(1);
  const confirmed = await confirmDialog('Restore ' + typeLabel + ' chemicals and dosages to their default labels and units? Any custom ones you\'ve added or renamed here will be replaced.');
  if(!confirmed) return;
  chemConfig[selectedChemConfigType] = JSON.parse(JSON.stringify(DEFAULT_CHEM_CONFIG[selectedChemConfigType]));
  // The shipped lists carry no quick buttons of their own; they are filled in
  // when a setup is loaded. Restoring has to do the same, or a restore leaves
  // every field with no buttons at all until the next reload.
  seedButtonSets(chemConfig);
  saveChemConfig();
  renderChemConfigLists();
  showToast(typeLabel + ' restored to defaults');
});

let editingId = null;
let currentFountains = [];






document.getElementById('btnAddFountain').addEventListener('click', ()=>{
  currentFountains.push({id: 'fountain_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), name: ''});
  renderFountainFields();
  const inputs = document.querySelectorAll('#fountainList input');
  if(inputs.length) inputs[inputs.length - 1].focus();
});

let currentDogs = [];



document.getElementById('btnAddDog').addEventListener('click', ()=>{
  currentDogs.push({id: 'dog_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), name: ''});
  renderDogFields();
  const inputs = document.querySelectorAll('#dogList input');
  if(inputs.length) inputs[inputs.length - 1].focus();
});




let technicians = techniciansAlphabetical(lsGet('technicians') || []);
let editingTechId = null;
movePhotoDefaultsToTechnicians();
clearFirstOptionals();













// value (Oct 3): text already in the box, selected, e.g. a name to keep or
// type over; okLabel: the button's word (Add unless given)
// Extra charge colours (Oct 20): each extra-charge item picks its own; gold
// until one is chosen
// Eight, each one already used elsewhere on the site: gold, quote purple,
// reminder blue, green, raspberry, rust, filter clean brown, work order slate
const EXTRA_COLOURS = ['#C68A17', '#6B3E78', '#1F5E86', '#3E8F5F', '#A8386A', '#B8492E', '#8A5E0B', '#3E5560'];
// The first five picked before the colours were matched to the site's
const EXTRA_COLOUR_WAS = {'#6B4FA0': '#6B3E78', '#2563A8': '#1F5E86', '#B03A6A': '#A8386A'};






















// ---------- Time off (Oct 20) ----------




const TO_JOB_LISTS = ['scheduledWorkOrders', 'scheduledFilterCleans', 'scheduledPoolDrains'];




let toFor = null;




document.getElementById('toCancel').addEventListener('click', toClose);
document.getElementById('toSave').addEventListener('click', ()=>{
  const t = technicians.find(x => x && x.id === toFor); if(!t) return;
  const cover = document.getElementById('toCover').value;
  const from = document.getElementById('toFrom').value, back = document.getElementById('toBack').value;
  const today = twLocalISO(new Date());
  if(!cover){ toSay('Add another technician first, to cover the route.'); return; }
  if(!from || !back){ toSay('Pick the first day off and the day they’re back on.'); return; }
  if(back <= from){ toSay('The day they’re back on has to come after the first day off.'); return; }
  if(back <= today){ toSay('Those days are already over.'); return; }
  if(toDays({from, back}).length >= 120){ toSay('Time off can be up to 120 days at once.'); return; }
  if(toCurrent(t).some(o => from < o.back && o.from < back)){ toSay('They already have time off on some of those days.'); return; }
  const coverT = technicians.find(x => x && String(x.id) === cover);
  if(coverT && toCurrent(coverT).some(o => from < o.back && o.from < back)){ toSay((coverT.name || 'That technician') + ' is off on some of those days too.'); return; }
  const o = {id: 'off_' + Date.now(), coverId: cover, from, back};
  t.timeOff = toCurrent(t).concat([o]);
  saveTechnicians();
  toApply(t, o);
  toClose();
  toRefreshAfter();
  showToast((t.name || 'Their') + '’s route goes to ' + twTechName(cover) + ', ' + toLabel(from) + ' – ' + toLabel(toLastDay(o)));
});








// ---------- Technician detail: Profile / Customers tabs ----------


document.querySelectorAll('#techTabControl .history-type-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    document.querySelectorAll('#techTabControl .history-type-btn')
      .forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    if(btn.dataset.techtab === 'customers'){
      techAssignedDayFilter = '';
      if(currentTechDetailId) renderTechAssignedList(currentTechDetailId);
    }
    applyTechTab();
  });
});









let techAssignedDayFilter = '';
let techAssignedPage = 1;
// What is typed into the search above the assigned customers
let techAssignedSearchTerm = '';
let techAssignPage = 1;

document.getElementById('techAssignedDay').addEventListener('change', (e)=>{
  techAssignedDayFilter = e.target.value;
  techAssignedPage = 1;
  if(currentTechDetailId) renderTechAssignedList(currentTechDetailId);
});



let currentTechDetailId = null;




// A click outside Edit customers closes it, the same as Done (Tyrus, Oct 2:
// an exception to windows closing only from their buttons)
(function assignClosesOutside(){
  const overlay = document.getElementById('techAssignOverlay');
  if(!overlay) return;
  let downOnBackdrop = false;
  // Only a click that both starts and ends on the dark area: a drag from
  // inside the window (selecting text, a slider) never closes it
  overlay.addEventListener('mousedown', e=>{ downOnBackdrop = e.target === overlay; });
  overlay.addEventListener('click', e=>{
    if(e.target === overlay && downOnBackdrop) closeAssignOverlay();
    downOnBackdrop = false;
  });
})();

document.getElementById('btnShowAssignCustomers').addEventListener('click', openAssignOverlay);


document.getElementById('btnAssignSelectAll').addEventListener('click', async ()=>{
  if(!currentTechDetailId) return;
  const taken = customers.filter(c => c.active !== false && c.technicianId && c.technicianId !== currentTechDetailId);
  if(taken.length){
    const ok = await confirmDialog('Assign every active customer to this technician? ' + taken.length +
      (taken.length === 1 ? ' customer is' : ' customers are') + ' currently assigned to someone else and will be moved.');
    if(!ok) return;
  }
  customers.forEach(c=>{ if(c.active !== false) c.technicianId = currentTechDetailId; });
  saveCustomers();
  renderTechAssignedList(currentTechDetailId);
  renderTechAssignList(currentTechDetailId);
  updateTechDetailCount(currentTechDetailId);
  renderTechnicianList();
  renderList();
  showToast('All customers assigned');
});

document.getElementById('btnAssignSelectNone').addEventListener('click', async ()=>{
  if(!currentTechDetailId) return;
  const mine = customers.filter(c => c.technicianId === currentTechDetailId);
  if(mine.length === 0){ showToast('Nobody assigned to this technician'); return; }
  const ok = await confirmDialog('Unassign all ' + mine.length +
    (mine.length === 1 ? ' customer' : ' customers') + ' from this technician? They stay in the system, just without a technician.');
  if(!ok) return;
  mine.forEach(c => { c.technicianId = ''; });
  saveCustomers();
  renderTechAssignedList(currentTechDetailId);
  renderTechAssignList(currentTechDetailId);
  updateTechDetailCount(currentTechDetailId);
  renderTechnicianList();
  renderList();
  showToast('All customers unassigned');
});

document.getElementById('btnDoneAssigning').addEventListener('click', closeAssignOverlay);



document.getElementById('backToTechs').addEventListener('click', (e)=>{
  e.preventDefault();
  switchView('technicians');
  // Back from one technician's page means the list, not Today's Route (Nov 10)
  const listTab = document.querySelector('#techMainTabs .history-type-btn[data-techmain="list"]');
  if(listTab) listTab.click();
});





document.getElementById('btnPrevTech').addEventListener('click', ()=> stepToTechnician(-1));

// ---------- Today's Route (technician page) ----------
// The technician's route for a day, the same as their phone and the app's
// Technicians tab show it: which stops are done, the order (drag to change it,
// then just today or every week), and Move to another date or technician.
let twDateISO = null;                 // the day showing; today when the tab opens
let twPending = null;                 // a drag waiting for an answer: {techId, iso, ids}
let twShown = [];
const twLocalISO = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const twDayName = iso => DAYS_OF_WEEK[new Date(iso + 'T12:00:00').getDay()];











// Whose route Today's Route shows (Oct 12): picked from its own menu,
// remembered on this computer, the first technician to start with
let twTechId = null;

document.getElementById('twTechSel').addEventListener('change', e=>{
  twTechId = e.target.value || null;
  try{ localStorage.setItem('weir:twTechId', twTechId || ''); }catch(err){ weirProblem('twFillTechMenu', err); }
  twEndOrder();
  renderTechRouteWeb();
});








// The Reservice window's day and route spot, shared by stops and jobs
var twRsvRp = null;


// Reservice: the report stays as it is, the stop comes off the done list, and
// it goes on the chosen technician's Today list, just for today (marked as a
// reservice, so it says Just today)
let twReservicing = null;


// Reservice a finished job (Nov 17), as a stop is: what was done stays as it
// is, and a fresh copy goes on the chosen technician's Today list, just for today
let twReservicingJob = null;


document.getElementById('twReserviceCancel').addEventListener('click', twCloseReservice);
document.getElementById('twReserviceGo').addEventListener('click', ()=>{
  if(twReservicingJob){
    const tech = document.getElementById('twReserviceTech').value; if(!tech) return;
    const jDate = document.getElementById('twReserviceDate').value; if(!jDate){ showToast('Set a date first'); return; }
    const jPlace = twRsvRp ? twRsvRp.value() : undefined;
    const ok = twDoJobReservice(tech, jDate, jPlace);
    twCloseReservice();
    if(ok){ renderTechRouteWeb(); showToast('Job back on ' + twTechName(tech) + '\u2019s ' + (jDate === twLocalISO(new Date()) ? 'Today list' : 'list for ' + new Date(jDate + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'}))); }
    return;
  }
  const c = twReservicing; if(!c) return;
  const tech = document.getElementById('twReserviceTech').value;
  const live = customers.find(x => x && x.id === c.id);
  if(!live || !tech) return;
  const today = twLocalISO(new Date());
  const toDate = document.getElementById('twReserviceDate').value;
  if(!toDate){ showToast('Set a date first'); return; }
  const place = twRsvRp ? twRsvRp.value() : undefined;
  // The next report is marked a redo; that day's service comes off
  live.pendingRedo = true;
  if(Array.isArray(live.servicedFor)) live.servicedFor = live.servicedFor.filter(x => x && x.day !== twDateISO);
  const stillToday = (live.servicedFor || []).some(x => x && x.on === today);
  live.lastServicedDate = stillToday ? today : null;
  if(!stillToday){ delete live.lastServiceDurationMs; delete live.lastServicedAt; }
  saveCustomers();
  // On the chosen technician's Today, just for today, replacing any move that
  // touches today (from their usual day, as other one-off moves do)
  const all = lsGet('rescheduledVisits') || [];
  const prior = all.find(r => r && r.customerId === live.id && r.toDate === today && r.fromDate);
  const origin = prior ? prior.fromDate : today;
  const list = all.filter(r => !(r && r.customerId === live.id
    && (r.fromDate === today || r.toDate === today || r.fromDate === origin)));
  list.push({id: 'resched_' + Date.now(), customerId: live.id, fromDate: origin, toDate: toDate,
    technicianId: tech, reservice: true, createdAt: new Date().toISOString()});
  lsSet('rescheduledVisits', list);
  if(typeof place === 'string' && place !== String(live.id)) twRsvPlaceStop(live.id, tech, toDate, place);
  if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange();
  twCloseReservice();
  renderTechRouteWeb();
  showToast(displayName(live.name) + ' back on ' + twTechName(tech) + '\u2019s ' + (toDate === today ? 'Today list' : 'list for ' + new Date(toDate + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'short', month: 'short', day: 'numeric'})));
});



document.getElementById('twOrderUndo').addEventListener('click', ()=>{ twEndOrder(); renderTechRouteWeb(); });
document.getElementById('twOrderToday').addEventListener('click', ()=>{
  const p = twPending; if(!p) return;
  // The office's one-off order for that technician and date, which their phone uses
  const once = lsGet('routeOrdersOnce') || {};
  const today = twLocalISO(new Date());
  Object.keys(once).forEach(k => { if(k < today) delete once[k]; });
  once[p.iso] = once[p.iso] || {};
  once[p.iso][p.techId] = p.ids.slice();
  lsSet('routeOrdersOnce', once);
  if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange();
  twEndOrder();
  renderTechRouteWeb();
  showToast('Order kept for ' + new Date(p.iso + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'}) + ' only');
});
document.getElementById('twOrderWeek').addEventListener('click', ()=>{
  const p = twPending; if(!p) return;
  const day = twDayName(p.iso);
  const ro = lsGet('routeOrders') || {};
  if(!ro[day] || Array.isArray(ro[day]) || typeof ro[day] !== 'object') ro[day] = {};
  // Only the stops on screen swap among the places they held; the rest of the
  // week's route keeps its order
  const before = Array.isArray(ro[day][p.techId]) ? ro[day][p.techId].slice() : [];
  const onScreen = new Set(p.ids);
  const slots = []; before.forEach((id, i) => { if(onScreen.has(id)) slots.push(i); });
  const out = before.slice(); const queue = p.ids.slice();
  slots.forEach(i => { out[i] = queue.shift(); });
  ro[day][p.techId] = out.concat(queue.filter(id => !before.includes(id)));
  lsSet('routeOrders', ro);
  routeOrders = ro;
  // A Just today for that date would still win over it
  const once = lsGet('routeOrdersOnce') || {};
  if(once[p.iso] && once[p.iso][p.techId]){ delete once[p.iso][p.techId]; lsSet('routeOrdersOnce', once); }
  if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange();
  twEndOrder();
  renderTechRouteWeb();
  showToast('Order saved for every ' + day);
});
document.getElementById('twPrev').addEventListener('click', ()=>{
  const d = new Date(twDateISO + 'T12:00:00'); d.setDate(d.getDate() - 1); twDateISO = twLocalISO(d); renderTechRouteWeb();
});
document.getElementById('twNext').addEventListener('click', ()=>{
  const d = new Date(twDateISO + 'T12:00:00'); d.setDate(d.getDate() + 1); twDateISO = twLocalISO(d); renderTechRouteWeb();
});
document.getElementById('twToday').addEventListener('click', ()=>{
  twDateISO = twLocalISO(new Date());
  renderTechRouteWeb();
});
document.getElementById('twDateInput').addEventListener('change', (e)=>{
  if(e.target.value){ twDateISO = e.target.value; renderTechRouteWeb(); }
});

// The Move window, as on the app: a date, another technician, or both
let twMoving = null;


document.getElementById('twMoveCancel').addEventListener('click', twCloseMove);


document.getElementById('twMoveOnce').addEventListener('click', ()=>{
  const c = twMoving; if(!c) return;
  const fromISO = twDateISO;
  const tech = twNewTech();
  const toISO = document.getElementById('twMoveDate').value || (tech ? fromISO : '');
  if(!toISO){ twMoveSay('Pick a date or another technician first.'); return; }
  if(toISO === fromISO && !tech){ twMoveSay('That\u2019s the day they\u2019re already on.'); return; }
  // If they're only on this day because of an earlier move, the new move
  // starts from their usual day and replaces it (otherwise a copy came back
  // on the usual day). Back to the usual day with their own technician just
  // removes the move.
  const all = lsGet('rescheduledVisits') || [];
  const prior = all.find(r => r && r.customerId === c.id && r.toDate === fromISO && r.fromDate);
  const origin = prior ? prior.fromDate : fromISO;
  const list = all.filter(r => !(r && r.customerId === c.id
    && (r.fromDate === fromISO || r.toDate === fromISO || r.fromDate === origin)));
  const home = toISO === origin && !tech;
  if(!home){
    const move = {id: 'resched_' + Date.now(), customerId: c.id, fromDate: origin, toDate: toISO, createdAt: new Date().toISOString()};
    if(tech) move.technicianId = tech;
    list.push(move);
  }
  lsSet('rescheduledVisits', list);
  if(typeof syncNoteLocalChange === 'function') syncNoteLocalChange();
  twCloseMove();
  renderTechRouteWeb();
  if(home){ showToast(displayName(c.name) + ' back on their usual day'); return; }
  showToast(displayName(c.name) + ' moved to ' + new Date(toISO + 'T12:00:00').toLocaleDateString(undefined, {weekday: 'long', month: 'short', day: 'numeric'})
    + (tech ? ' with ' + twTechName(tech) : ''));
});
document.getElementById('twMoveAlways').addEventListener('click', async ()=>{
  const c = twMoving; if(!c) return;
  const tech = twNewTech();
  const toISO = document.getElementById('twMoveDate').value;
  if(!toISO && !tech){ twMoveSay('Pick a date or another technician first.'); return; }
  const newDay = toISO ? twDayName(toISO) : null;
  const parts = [];
  if(newDay) parts.push('to ' + newDay + ' every week');
  if(tech) parts.push('to ' + twTechName(tech) + '\u2019s route');
  const ok = await confirmDialog('Move ' + displayName(c.name) + ' ' + parts.join(' and ') + ' from now on?',
    tech && !newDay ? 'Change technician' : (tech ? 'Change day and technician' : 'Change day'));
  if(!ok) return;
  const live = customers.find(x => x && x.id === c.id);
  if(live){
    if(newDay) live.day = newDay;
    if(tech) live.technicianId = tech;
    // Their one-off moves no longer apply
    const kept = (lsGet('rescheduledVisits') || []).filter(r => !(r && r.customerId === live.id));
    lsSet('rescheduledVisits', kept);
    saveCustomers();
  }
  twCloseMove();
  renderTechRouteWeb();
  if(typeof renderTechAssignedList === 'function' && currentTechDetailId) renderTechAssignedList(currentTechDetailId);
  showToast(displayName(c.name) + (newDay ? ' now serviced on ' + newDay + 's' : '') + (newDay && tech ? ',' : '')
    + (tech ? ' now on ' + twTechName(tech) + '\u2019s route' : ''));
});
document.getElementById('btnNextTech').addEventListener('click', ()=> stepToTechnician(1));



document.addEventListener('keydown', (e)=>{
  if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Escape') return;
  const page = document.getElementById('view-tech-detail');
  if(!page || !page.classList.contains('active') || !currentTechDetailId) return;
  if(!profileKeysAllowed(e)) return;
  const id = e.key === 'Escape' ? 'backToTechs' : (e.key === 'ArrowRight' ? 'btnNextTech' : 'btnPrevTech');
  const btn = document.getElementById(id);
  if(!btn || btn.disabled) return;
  e.preventDefault();
  btn.click();
});

// Today's Route (Nov 30): left and right step back and forward a day, as the arrow buttons do
document.addEventListener('keydown', (e)=>{
  if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
  const btn = document.getElementById(e.key === 'ArrowRight' ? 'twNext' : 'twPrev');
  if(!btn || btn.offsetParent === null || btn.disabled) return;
  if(!profileKeysAllowed(e)) return;
  e.preventDefault();
  btn.click();
});

// Escape on a customer's profile goes back to the customer list
document.addEventListener('keydown', (e)=>{
  if(e.key !== 'Escape') return;
  const view = document.getElementById('view-customers');
  if(!view || !view.classList.contains('active') || !profileCustomerId) return;
  const back = document.getElementById('backToListCard');
  if(!back || back.style.display === 'none') return;
  if(!profileKeysAllowed(e)) return;
  e.preventDefault();
  document.getElementById('btnBackToList').click();
});

document.getElementById('btnAddTech').addEventListener('click', ()=>{
  resetTechForm();
  showTechForm();
});

document.getElementById('btnCancelTech').addEventListener('click', ()=>{
  resetTechForm();
  hideTechForm();
});

document.getElementById('btnSaveTech').addEventListener('click', async ()=>{
  const saveBtn = document.getElementById('btnSaveTech');
  if(saveBtn.disabled) return;
  const name = document.getElementById('techName').value.trim();
  const phone = document.getElementById('techPhone').value.trim();
  const email = document.getElementById('techEmail').value.trim();
  const username = document.getElementById('techUsername').value.trim();
  const password = document.getElementById('techPassword').value;
  const isAdmin = document.getElementById('techIsAdmin').checked;
  // An admin can always rearrange, whatever the box says
  const canReorderRoute = isAdmin || document.getElementById('techCanReorderRoute').checked;
  const canPhotoEquipment = isAdmin || document.getElementById('techEquipPhotoAccess').checked;
  // Kept as it was: set on the Photo requirements tab
  const requireSkipProof = editingTechId
    ? (technicians.find(t => t.id === editingTechId) || {}).requireSkipProof === true
    : false;
  // Kept as it was: the gate requirement is set on the Photo requirements tab
  const requireGatePhoto = editingTechId
    ? (technicians.find(t => t.id === editingTechId) || {}).requireGatePhoto === true
    : false;
  if(!name){ showToast('Enter a technician name'); return; }

  // Changing either of these stops the technician signing in with what they
  // have now, so it is worth being sure. Asked before anything is locked, so
  // saying no leaves the form exactly as it was.
  const prevTech = editingTechId ? technicians.find(t => t.id === editingTechId) : null;
  const hadAccount = !!(techAccounts && prevTech && techAccounts[prevTech.id]);
  if(hadAccount){
    const oldName = (techAccounts[prevTech.id] || {}).username || '';
    if(username && username.toLowerCase() !== String(oldName).toLowerCase()){
      const ok = await confirmDialog('Change ' + escapeSyncText(name) + "'s username from "
        + escapeSyncText(oldName) + ' to ' + escapeSyncText(username)
        + '? They will not be able to sign in with the old one, so tell them the new one.', 'Change it');
      if(!ok) return;
    }
    if(password){
      const ok = await confirmDialog('Set a new password for ' + escapeSyncText(name)
        + '? They are signed out of every phone straight away and cannot sign in until you give them the new one.', 'Set it');
      if(!ok) return;
    }
  }

  // The sign-in is settled on the server first. If that fails nothing is
  // saved, so the profile and the account never disagree.
  const techId = editingTechId || ('tech_' + Date.now());
  saveBtn.disabled = true;
  const prevLabel = saveBtn.textContent;
  saveBtn.textContent = 'Saving\u2026';
  let account;
  try{
    account = await saveTechnicianSignIn({techId, name, username, password, isAdmin,
      prev: prevTech ? {username: prevTech.username, isAdmin: prevTech.isAdmin} : {}});
  }finally{
    saveBtn.disabled = false;
    saveBtn.textContent = prevLabel;
  }
  if(!account.ok){ showToast(account.message); return; }

  if(editingTechId){
    const existing = technicians.find(t => t.id === editingTechId);
    if(existing){
      existing.name = name;
      existing.phone = phone;
      existing.email = email;
      existing.username = username;
      if(password) existing.password = password;
      existing.isAdmin = isAdmin;
      existing.canPhotoEquipment = canPhotoEquipment;
      existing.requireSkipProof = requireSkipProof;
      existing.requireGatePhoto = requireGatePhoto;
    }
    saveTechnicians();
    renderTechnicianList();
    populateTechnicianSelect();
    renderList();
    resetTechForm();
    hideTechForm();
    showToast(account.created ? 'Sign-in created — they can sign in as ' + account.username
            : account.passwordSet ? 'Technician updated — new password set' : 'Technician updated');
    return;
  }

  const id = techId;
  // An after photo is the proof the work was done, so every new technician
  // starts with it required on pools: the After photo row's Pool tick on
  // Photo requirements. It can be unticked per technician afterwards. (The old
  // requireAfterPhoto flag set here before Oct 2 was read by nothing.)
  technicians.push({id, name, phone, email, username, password, isAdmin,
                    canPhotoEquipment, requireSkipProof, requireGatePhoto,
                    photoRules: {after: {pool: true}}});
  saveTechnicians();
  renderTechnicianList();
  populateTechnicianSelect();
  resetTechForm();
  hideTechForm();
  showToast(account.created ? 'Technician added — they can sign in as ' + account.username : 'Technician added');
});

// Chemical lists are read live from the Readings and Dosages config, so whatever
// the user customises there drives every place readings are shown.
const CHEM_IDEALS = {
  pool: {
    chlorine:{idealLow:2, idealHigh:4},
    ph:{idealLow:7.4, idealHigh:7.6},
    alkalinity:{idealLow:80, idealHigh:120},
    cya:{idealLow:30, idealHigh:50},
    tds:{idealLow:0, idealHigh:1500}
  },
  spa: {
    chlorine:{idealLow:3, idealHigh:5},
    ph:{idealLow:7.4, idealHigh:7.6},
    alkalinity:{idealLow:80, idealHigh:100},
    cya:{idealLow:0, idealHigh:20},
    tds:{idealLow:0, idealHigh:1500}
  },
  fountain: {
    chlorine:{idealLow:2, idealHigh:4},
    ph:{idealLow:7.4, idealHigh:7.6},
    alkalinity:{idealLow:80, idealHigh:120},
    cya:{idealLow:30, idealHigh:50},
    tds:{idealLow:0, idealHigh:1500}
  }
};

// Short column headings for the built-in chemicals; custom ones use their own label
const CHEM_SHORT_LABELS = {
  chlorine:'Cl', ph:'pH', alkalinity:'TA', cya:'CYA', tds:'TDS'
};



Object.defineProperty(window, 'CHEMICALS', { get: ()=> chemListFor('pool') });
Object.defineProperty(window, 'SPA_CHEMICALS', { get: ()=> chemListFor('spa') });
Object.defineProperty(window, 'FOUNTAIN_CHEMICALS', { get: ()=> chemListFor('fountain') });





let selectedHistoryCustomerId = null;
let selectedHistoryType = null;









let historyDateFilter = '';


document.getElementById('historyDateClear').addEventListener('click', ()=>{
  const i = document.getElementById('historyDateFilter');
  i.value = '';
  i.dispatchEvent(new Event('change'));
});
document.getElementById('historyDateFilter').addEventListener('input', syncHistoryDateClear);
document.getElementById('historyDateFilter').addEventListener('change', (e)=>{
  syncHistoryDateClear();
  historyDateFilter = e.target.value;
  if(selectedHistoryCustomerId){
    const c = customers.find(x => x.id === selectedHistoryCustomerId);
    if(c) showHistory(c.id, c.name);
  }
});











document.getElementById('btnMultiReport').addEventListener('click', openMultiReportPicker);

// ---------- Backup & restore ----------

// Rough gauge — browsers don't report the real cap, so 5MB is the safe assumption

document.getElementById('btnFreeSpace').addEventListener('click', async ()=>{
  const before = storageUsage();
  const ok = await confirmDialog(
    'Remove photos from all but the four most recent visits per body of water? '
    + 'Readings, notes and service records are kept. Download a backup first if you want to keep the images.',
    'Clear old photos');
  if(!ok) return;
  const removed = stripPhotosFromOldReadings(PHOTO_KEEP_VISITS);
  const after = storageUsage();
  const savedMb = Math.max(0, (before - after) / (1024 * 1024)).toFixed(2);
  renderStorageMeter();
  showToast(removed
    ? 'Cleared ' + removed + ' photo' + (removed === 1 ? '' : 's') + ' — freed ' + savedMb + ' MB'
    : 'Nothing old enough to clear yet');
});



document.getElementById('btnClearAllPhotos').addEventListener('click', async ()=>{
  const before = storageUsage();
  const ok = await confirmDialog(
    'Remove every service report photo stored on this device, including recent ones? '
    + 'Equipment photos are kept, as are readings, notes and service records. '
    + 'Download a backup first if you want to keep the images.',
    'Clear service report photos');
  if(!ok) return;
  const removed = stripEveryPhoto();
  const after = storageUsage();
  const freed = Math.max(0, (before - after) / (1024 * 1024)).toFixed(2);
  renderStorageMeter();
  renderCustomerList();
  showToast(removed
    ? 'Cleared ' + removed + ' report photo' + (removed === 1 ? '' : 's')
      + ' \u2014 freed ' + freed + ' MB. Equipment photos kept.'
    : 'No service report photos were stored');
});

document.getElementById('settingStorePhotos').addEventListener('change', (e)=>{
  appSettings.storePhotos = e.target.checked;
  saveSettings();
  showToast(appSettings.storePhotos
    ? 'Photos will be kept on this device again'
    : 'Photos will be sent with reports but not kept');
});








document.getElementById('settingAutoNotifyAll').addEventListener('change', (e)=>{
  appSettings.autoNotifyAll = e.target.checked;
  saveSettings();
  document.getElementById('settingAutoNotifyLeadField').style.display =
    e.target.checked ? 'block' : 'none';
  showToast(appSettings.autoNotifyAll
    ? 'Every customer will get an automatic message'
    : 'Automatic messages off unless set per customer');
});

document.getElementById('settingAutoNotifyLead').addEventListener('change', (e)=>{
  appSettings.autoNotifyAllLead = parseInt(e.target.value, 10) || 2;
  saveSettings();
  showToast('Set to ' + appSettings.autoNotifyAllLead + ' stop'
    + (appSettings.autoNotifyAllLead === 1 ? '' : 's') + ' before');
});



// What is actually taking the space. Without this the meter says a number but
// gives no clue which data to deal with.

// ---------- Photo retention ----------
// Visit photos are kept for three years. Long enough to answer a dispute or an
// insurance claim; short enough that storage doesn't grow without limit.
const PHOTO_KEEP_YEARS = 3;
const PHOTO_WARN_DAYS = 60;









// Kept out of a backup file: the sign-in token. It would let anyone holding the
// file into the account, and a restore keeps this device signed in as it is.
const BACKUP_SKIP_KEYS = ['sbSession'];









document.getElementById('btnBackupDownload').addEventListener('click', async ()=>{
  const payload = collectBackup();
  if(payload.keyCount === 0){
    showToast('Nothing to back up yet');
    return;
  }
  let photos;
  try{ photos = await collectBackupPhotos(); }
  catch(e){ showToast('Could not read the photos, so no backup was made'); return; }
  const blob = backupToBlob(payload, photos);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
  a.download = `poollog-backup-${stamp}.json`;
  a.click();
  setTimeout(()=> URL.revokeObjectURL(a.href), 60000);
  const n = Object.keys(photos).length;
  document.getElementById('backupStatus').textContent =
    'Last backup downloaded ' + new Date().toLocaleString() + ' — ' + backupSummary() + ', ' + n + (n === 1 ? ' photo' : ' photos') + '.';
  showToast('Backup downloaded');
});

document.getElementById('btnBackupRestore').addEventListener('click', ()=>{
  document.getElementById('backupFileInput').click();
});

document.getElementById('backupFileInput').addEventListener('change', async (e)=>{
  const file = e.target.files[0];
  if(!file) return;
  e.target.value = '';

  let payload;
  try{
    payload = JSON.parse(await file.text());
  }catch(err){
    showToast("That file isn't a valid backup");
    return;
  }
  // A backup made before the rename still says PoolLog, and still opens
  if(!payload || (payload.app !== 'Weir' && payload.app !== 'PoolLog') || !payload.data){
    showToast("That doesn't look like a Weir backup");
    return;
  }

  const custCount = (()=>{
    try{ return (JSON.parse(payload.data.customers || '[]') || []).length; }
    catch(err){ return 0; }
  })();
  const techCount = (()=>{
    try{ return (JSON.parse(payload.data.technicians || '[]') || []).length; }
    catch(err){ return 0; }
  })();
  const made = payload.createdAt ? new Date(payload.createdAt).toLocaleString() : 'an unknown date';

  const confirmed = await confirmDialog(
    'Restore this backup from ' + made + '? It contains ' + custCount +
    (custCount === 1 ? ' customer' : ' customers') + ' and ' + techCount +
    (techCount === 1 ? ' technician' : ' technicians') +
    '. Everything currently in Weir will be replaced \u2014 here, on the server and on the phones. A copy of your current data will download first, so you can undo this.'
  );
  if(!confirmed) return;

  // Safety net: download what's here now before overwriting it
  try{
    const pre = collectBackup();
    if(pre.keyCount > 0){
      const blob = backupToBlob(pre, await collectBackupPhotos());
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      const stamp = new Date().toISOString().slice(0,19).replace(/[:T]/g,'-');
      a.download = `poollog-before-restore-${stamp}.json`;
      a.click();
      setTimeout(()=> URL.revokeObjectURL(a.href), 60000);
    }
  }catch(err){}

  // Stop syncing, and let one already running finish, before anything is written
  restoringBackup = true;
  try{ await waitForSyncToFinish(); }catch(e){ weirProblem('backupSummary', e); }

  try{
    // Photos first, all or nothing: the photo database becomes exactly what it
    // was. A backup from before photos were included leaves them alone.
    if(payload.photos && typeof payload.photos === 'object'){
      const db = await openPhotoDb();
      await new Promise((resolve, reject)=>{
        const tx = db.transaction(PHOTO_STORE, 'readwrite');
        const st = tx.objectStore(PHOTO_STORE);
        st.clear();
        Object.keys(payload.photos).forEach(id => st.put(payload.photos[id], id));
        tx.oncomplete = ()=> resolve();
        tx.onerror = ()=> reject(tx.error || new Error('photos could not be restored'));
        tx.onabort = ()=> reject(tx.error || new Error('photos could not be restored'));
      });
    }
    // This device stays signed in as it is
    const keepKeys = {};
    BACKUP_SKIP_KEYS.forEach(k=>{ const v = localStorage.getItem(STORAGE_PREFIX + k); if(v !== null) keepKeys[k] = v; });
    // Clear existing Weir keys, then write the backup in
    const toRemove = [];
    for(let i = 0; i < localStorage.length; i++){
      const k = localStorage.key(i);
      if(k && k.startsWith(STORAGE_PREFIX)) toRemove.push(k);
    }
    toRemove.forEach(k => localStorage.removeItem(k));
    Object.entries(payload.data).forEach(([k, v])=>{
      if(BACKUP_SKIP_KEYS.indexOf(k) === -1) localStorage.setItem(STORAGE_PREFIX + k, v);
    });
    Object.entries(keepKeys).forEach(([k, v])=> localStorage.setItem(STORAGE_PREFIX + k, v));
    // Restore wins: everything just put back is sent to the server and the
    // phones as the newest change, and whatever the restore took away is
    // removed there too
    try{
      if(typeof siteUser !== 'undefined' && siteUser && siteUser.companyId){
        const st = loadSyncState(siteUser.companyId);
        st.restoredAt = new Date().toISOString();
        saveSyncState(siteUser.companyId, st);
      }
    }catch(e2){ weirProblem('backupSummary', e2); }
  }catch(err){
    restoringBackup = false;
    showToast('Restore failed — your data was not changed');
    return;
  }

  document.getElementById('backupStatus').textContent =
    'Restored a backup from ' + made + '. Reloading…';
  showToast('Backup restored — reloading');
  setTimeout(()=> window.location.reload(), 900);
});

// ---------- Equipment photos for a customer, from a technician's page ----------
let techEquipPhotoTarget = null;   // {customerId, itemId}

document.getElementById('techEquipPhotoInput').addEventListener('change', async (e)=>{
  const file = e.target.files[0];
  if(!file || !techEquipPhotoTarget){ e.target.value = ''; return; }
  const {customerId, itemId, rerender} = techEquipPhotoTarget;
  const cust = customers.find(x => x.id === customerId);
  const item = cust && (cust.equipment || []).find(i => i.id === itemId);
  if(!item){ e.target.value = ''; return; }
  try{
    const dataUrl = await resizeImageFile(file, 1200, 0.7);
    const photoId = 'eqphoto_' + Date.now() + '_' + Math.random().toString(36).slice(2,7);
    await savePhotoData(photoId, dataUrl);
    item.photos.push({id: photoId, stored: true, caption: ''});
    saveCustomers();
    if(rerender) rerender();
    showToast('Photo saved to ' + cust.name);
  }catch(err){
    showToast('Could not add that photo');
  }
  e.target.value = '';
});









// Which report is open. One at a time: opening another closes it.
let historyOpenId = null;

// Ten reports to a page. A different customer, body of water or date starts
// back on page 1; opening, closing or deleting a report keeps the page.
const HISTORY_PER_PAGE = 10;
let historyPage = 1;
let historyPageKey = '';





// Reports deleted here, sent to the server (office only, snippet 08). Held
// and tried again with each sync until the server has them.
let visitDeletesSending = false;





// ---------- Service reports: one row per visit ----------
// A visit's reports are saved one per body of water, each timed as that body
// was finished. Reports for a customer on the same day, close together and
// without two for the same body, are one visit; a second pool report that day
// (a redo) starts a new one. Nothing is merged or moved in storage.
const VISIT_GAP_MS = 3 * 60 * 60 * 1000;
let historyOpenBody = null;
















// The report for one body of water, as it has always looked
// ---------- Resend a service report (Oct 14) ----------






































let isEditingCustomerForm = false;



document.querySelectorAll('#profileTabControl .history-type-btn').forEach(btn=>{
  btn.addEventListener('click', ()=>{
    // Adding a customer and going to another tab: saved first, as if Save
    // customer were pressed, then that tab of the new customer opens (Oct 2)
    if(btn.dataset.tab !== 'profile' && isEditingCustomerForm && !editingId){
      if(!document.getElementById('icName').value.trim()){ showToast('Enter a customer name first'); return; }
      const before = customers.length;
      document.getElementById('btnSave').click();
      const added = customers.length > before ? customers[customers.length - 1] : null;
      if(!added) return;
      viewCustomer(added);
      document.querySelectorAll('#profileTabControl .history-type-btn').forEach(b => b.classList.toggle('active', b === btn));
      isEditingCustomerForm = false;
      applyProfileTab();
      return;
    }
    if(btn.dataset.tab !== 'profile') isEditingCustomerForm = false;
    document.querySelectorAll('#profileTabControl .history-type-btn').forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    applyProfileTab();
  });
});



// Left and right arrows step between customers, so a whole list can be worked
// through without reaching for the mouse. Deliberately narrow: it only applies
// while a customer profile is open, and never while something is being typed
// in or a dialog is up, where the arrows mean move the cursor.
document.addEventListener('keydown', (e)=>{
  if(e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;

  // A modifier means the person wants the browser's own behaviour
  if(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;

  // Only on an open customer profile. Going by the remembered id alone meant
  // this still fired back on the list, where it opened a customer and then
  // walked through them one by one.
  const view = document.getElementById('view-customers');
  if(!view || !view.classList.contains('active')) return;
  if(!profileCustomerId) return;
  // Any of the customer's tabs (Profile, Equipment, Service Reports, Quotes
  // and Orders): the Back / Previous / Next bar shows on all of them, where
  // the profile card itself only shows on Profile
  const bar = document.getElementById('backToListCard');
  if(!bar || bar.style.display === 'none') return;
  // Nor while another window (an equipment or report window) is open
  const open = Array.from(document.querySelectorAll('[id$="Overlay"]'))
    .some(o => o.style.display && o.style.display !== 'none');
  if(open) return;

  // Not while a dialog or picker is up
  if(document.querySelector('.confirm-overlay')) return;

  // Not while typing. Arrows belong to the field in that case.
  const el = document.activeElement;
  if(el){
    const tag = (el.tagName || '').toLowerCase();
    if(tag === 'input' || tag === 'textarea' || tag === 'select') return;
    if(el.isContentEditable) return;
  }

  const btn = document.getElementById(e.key === 'ArrowRight' ? 'btnNextCustomer' : 'btnPrevCustomer');
  if(!btn || btn.disabled) return;

  e.preventDefault();
  btn.click();
});

document.getElementById('btnPrevCustomer').addEventListener('click', ()=> stepToCustomer(-1));
document.getElementById('btnNextCustomer').addEventListener('click', ()=> stepToCustomer(1));









document.getElementById('btnBackToList').addEventListener('click', hideCustomerForm);



const DEFAULT_EQUIPMENT_TYPES = ['Filter', 'Pump', 'Cleaning System', 'Chlorination', 'Heater'];

let currentEquipmentTypeOptions = [...DEFAULT_EQUIPMENT_TYPES];

// ---------- Backwashed / Salt cell cleaned, by date ----------































document.getElementById('btnResetEquipment').addEventListener('click', async ()=>{
  if(!editingId){ showToast('Open a customer first'); return; }

  const ok = await confirmDialog(
    'Put this customer\u2019s equipment back to the standard list \u2014 '
    + DEFAULT_EQUIPMENT_TYPES.join(', ') + '? '
    + 'Anything added beyond that is removed, along with its photos and notes. '
    + 'This cannot be undone.',
    'Reset to default');
  if(!ok) return;

  currentEquipmentTypeOptions = [...DEFAULT_EQUIPMENT_TYPES];
  // Keep the records for the default items so their photos and notes survive
  currentEquipmentItems = currentEquipmentItems.filter(i =>
    DEFAULT_EQUIPMENT_TYPES.includes(i.type) || i.type === 'System');

  persistCurrentEquipmentTypeOptions();
  persistCurrentEquipmentItems();
  renderEquipmentTypeList();
  showToast('Equipment reset to default');
});


// ---------- Photo storage ----------
// localStorage tops out around 5MB, which a hundred customers' equipment
// photos pass easily. IndexedDB holds hundreds of megabytes, so the image data
// lives there and only a short reference is kept on the customer record.
const PHOTO_DB = 'poollogPhotos';
const PHOTO_STORE = 'photos';
let photoDbPromise = null;








// Photos live in the database, not on the reading — the reading carries a
// reference to one. Without resolving it, the office site was setting an image
// source to a string like "idb:readings:c1_photo" and showing nothing.
const PHOTO_REF = 'idb:';









// A photo record may hold its image inline (the old way) or point at the
// database. Reading goes through here so both keep working.
// Pictures already read this visit, so opening a window again shows them at once
const photoMemory = new Map();
let photoPrefetching = false;








let draggedEquipmentType = null;



let currentEquipmentItems = [];










document.getElementById('btnNewEquipmentType').addEventListener('click', async ()=>{
  // Name, quick buttons and who gets it, all in one window (Oct 2)
  const picked = await openAddToCustomersModal('');
  if(!picked) return;
  const trimmed = picked.name;
  const ids = picked.ids;

  // A customer can have more than one of the same thing, so a repeat name
  // becomes "Filter 2", "Filter 3" and so on rather than being refused.
  let finalName = trimmed;
  if(currentEquipmentTypeOptions.includes(trimmed)){
    let n = 2;
    while(currentEquipmentTypeOptions.includes(trimmed + ' ' + n)) n++;
    finalName = trimmed + ' ' + n;
  }

  currentEquipmentTypeOptions.push(finalName);
  renderEquipmentTypeList();
  persistCurrentEquipmentTypeOptions();

  if(ids.length){
    const added = addEquipmentTypeToCustomers(finalName, ids);
    showToast(finalName + ' added to ' + (added + 1) + ' customers');
  } else {
    showToast(finalName + ' added');
  }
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



document.getElementById('btnAddCustomer').addEventListener('click', ()=>{
  resetForm();
  showCustomerForm();
});

// Every page opens as it normally does. (The Sept 29 change that brought a
// page back as it was left for 30 seconds was taken out on Sept 30. The
// WorkCenter's form still holds what was typed for a minute, as it did before.)
var webLeftEl = {}, webLeftScroll = {}, webLeftSeason = {};

// ---------- Alerts (Oct 2) ----------
// Videos technicians sent and notes left on service reports, newest first.
// Worked out from the visits already on this computer, so nothing new is kept
// on the server. Seen is per computer: marking one seen here clears it only
// here. A video shows while it still exists (7 days); a note for 30 days.
const ALERT_VIDEO_DAYS = 7;
const ALERT_NOTE_DAYS = 30;
let alertsView = 'new';      // new | seen
let alertsKind = 'all';      // all | video | note
let alertsPages = {};        // each tab's own page, 10 alerts a page (Nov 1)
const ALERTS_PER_PAGE = 10;











// A pool, fountain or extra body drain, or a spa drain, once its due date has
// come; and a filter clean group whose date is within a week (or just passed)
// and isn't scheduled yet. Each is its own alert for that due date, so the next
// time round comes up new again.
const REMINDER_GROUP_DAYS = 7;












(function wireAlerts(){
  document.querySelectorAll('#alertsSeenControl [data-alerts]').forEach(b => b.addEventListener('click', ()=>{
    alertsView = b.dataset.alerts; renderAlerts();
  }));
  document.querySelectorAll('#alertsKindControl [data-kind]').forEach(b => b.addEventListener('click', ()=>{
    alertsKind = b.dataset.kind; renderAlerts();
  }));
  const all = document.getElementById('btnAlertsAllSeen');
  if(all) all.addEventListener('click', ()=>{
    const s = alertsSeen();
    const stamp = Date.now();
    collectAlerts().forEach(a=>{ if(!s[a.id]) s[a.id] = stamp; });
    saveAlertsSeen(s);
    renderAlerts();
  });
  // Counted as soon as the page is ready (it waited a second and a half)
  try{ updateAlertsBadge(); }catch(e){}
  setTimeout(()=>{ try{ updateAlertsBadge(); }catch(e){} }, 1500);
  // Old ones drop off as they pass their days, even with nothing arriving
  setInterval(()=>{ try{
    const page = document.getElementById('view-alerts');
    if(page && page.classList.contains('active') && !document.querySelector('.confirm-overlay')) renderAlerts();
    else updateAlertsBadge();
  }catch(e){} }, 60000);
})();

// A visit, a video or a customer arriving or changing: the count follows
let alertsTimer = null;






document.querySelectorAll('nav .tab').forEach(tab=>{
  tab.addEventListener('click', ()=> switchView(tab.dataset.view));
});

// ---------- The browser's Back and Forward ----------
// Every place visited is added to the browser's history, so Back goes to
// exactly where you were before (and Forward returns): the page in the menu,
// the customer and which of their tabs was open, the technician and their
// tab, Readings and Dosages' body of water and season, the WorkCenter's
// section. Going back doesn't undo anything done there, it only goes back.
let restoringPlace = false;
let lastPlaceKey = null;





document.addEventListener('click', ()=> setTimeout(notePlace, 0));
document.addEventListener('keydown', ()=> setTimeout(notePlace, 0));
window.addEventListener('popstate', (e)=>{
  const p = e.state && e.state.weirPlace;
  if(!p) return;
  // A window open (it closes only from its own buttons): stay put
  const windowOpen = !!document.querySelector('.confirm-overlay')
    || Array.from(document.querySelectorAll('[id$="Overlay"]')).some(o => o.style.display && o.style.display !== 'none');
  if(windowOpen){
    history.pushState({weirPlace: sitePlace()}, '');
    return;
  }
  goToPlace(p);
});
// Where the page starts is the first place in its history
setTimeout(()=>{ try{ lastPlaceKey = null; notePlace(); }catch(e){} }, 0);

// The down and up arrows go to the next and previous tab in the menu on the
// left, stopping at either end. Not while typing (the arrow belongs to the
// field), with a modifier held, or while a window is open.
document.addEventListener('keydown', (e)=>{
  if(e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
  if(!profileKeysAllowed(e)) return;
  // Each tab, and in place of a tab with sections in the sidebar, each of its
  // sections, so the arrows step through those too (Oct 10)
  const subsOn = document.body.classList.contains('sidebar-subtabs');
  const stops = [];
  Array.from(document.querySelectorAll('nav .tab')).filter(t => t.style.display !== 'none').forEach(t=>{
    const subBox = t.nextElementSibling && t.nextElementSibling.classList.contains('nav-subs') ? t.nextElementSibling : null;
    const subs = subsOn && subBox ? Array.from(subBox.querySelectorAll('.nav-sub')).filter(b => b.style.display !== 'none') : [];
    if(subs.length) subs.forEach(b => stops.push({el: b, tab: t}));
    else stops.push({el: t, tab: t});
  });
  const activeTab = document.querySelector('nav .tab.active');
  let at = stops.findIndex(x => x.tab === activeTab && x.el.classList.contains('nav-sub') && x.el.classList.contains('active'));
  if(at === -1) at = stops.findIndex(x => x.tab === activeTab);
  const next = stops[at + (e.key === 'ArrowDown' ? 1 : -1)];
  if(at === -1 || !next) return;
  e.preventDefault();
  // The tab pressed before keeps the keyboard's focus, and the browser drew a
  // square round it once the arrows were used (Oct 18): let it go first
  const was = document.activeElement;
  if(was && was.closest && was.closest('nav')) was.blur();
  next.el.click();
});



// Which row a press was meant for. Opening a row saves the one already open,
// and saving rebuilds the whole profile, so the press lands on a row that no
// longer exists and nothing happens until it is pressed again. The label is
// noted as the press starts, and the rebuilt row opens itself.
let profileRowWanted = null;
let profileRowWantedAt = 0;   // when it was noted: honoured only straight after (Oct 2)

// Noted at the very start of the press, before anything else on the page
// reacts to it. The helper that makes one click leave a field closes the open
// row at that same instant, which saves and redraws the profile; noted any
// later, the pressed row was already gone and only the old row closed, so
// the new one needed a second click. Customer and technician profiles alike.
document.addEventListener('pointerdown', e=>{
  const t = e.target;
  const row = t && t.closest && t.closest('#profileMeta .profile-meta-row.editable, #techProfileMeta .profile-meta-row.editable');
  if(!row || row.dataset.editing === 'true') return;
  const lbl = row.querySelector('.profile-meta-label');
  if(lbl){ profileRowWanted = lbl.textContent; profileRowWantedAt = Date.now(); }
}, true);














// Who the "On my way" message goes to, when it isn't the customer themselves.
// Leave these blank and it goes to the customer as normal.



// Sizes live in one object keyed by body. The old single poolGallons value is
// read as the pool's size so nothing already entered is lost.
const SIZE_UNITS = ['gallons','litres','m³'];






















// Step through customers in the same order the list shows them, so Next and
// Previous match what you would see on the customer list.
let profileCustomerId = null;

















// ---------- Profile fields save when they're left (Oct 2) ----------

['mousedown', 'touchstart'].forEach(evt=>{
  document.addEventListener(evt, e=>{
    if(!e.target || !e.target.closest) return;
    // A window opened from the field (a question, a picker) belongs to it
    if(e.target.closest('.confirm-overlay')) return;
    if(!document.querySelector('.profile-meta-row[data-editing="true"]')) return;
    saveOpenProfileEdits(e.target.closest('.profile-meta-row[data-editing="true"]'));
  }, {capture: true, passive: true});
});
document.addEventListener('visibilitychange', ()=>{ if(document.hidden) saveOpenProfileEdits(); });
window.addEventListener('pagehide', ()=> saveOpenProfileEdits());











let leavingNewCustomerOk = false;
document.addEventListener('click', async e=>{
  if(leavingNewCustomerOk || !newCustomerUnsaved()) return;
  const t = e.target && e.target.closest && e.target.closest('nav .tab, nav .nav-sub, #btnBackToList, #btnPrevCustomer, #btnNextCustomer');
  if(!t) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  const ok = await confirmDialog('Leave this page? The new customer you\u2019re adding hasn\u2019t been saved and will be deleted.', 'Leave');
  if(!ok) return;
  resetForm();
  isEditingCustomerForm = false;
  leavingNewCustomerOk = true;
  try{ t.click(); } finally { leavingNewCustomerOk = false; }
}, true);
window.addEventListener('beforeunload', e=>{
  if(!newCustomerUnsaved()) return;
  e.preventDefault();
  e.returnValue = '';
});


window.addEventListener('resize', ()=>{ try{ placeProfileBin(); }catch(e){} });

// The bin on a customer's profile: asks, deletes, back to the list (Oct 2)
document.getElementById('btnDeleteProfileCustomer').addEventListener('click', async ()=>{
  const c = customers.find(x => x.id === (profileCustomerId || editingId));
  if(!c) return;
  const gone = await deleteCustomer(c);
  if(gone){
    const back = document.getElementById('btnBackToList');
    if(back) back.click();
  }
});







let customerSearchTerm = '';
// The customer filter (Dec 26): choices per heading, kept while moving between customers and tabs
const CUST_FILTER_PROPERTY = [['residential', 'Residential'], ['commercial', 'Commercial'], ['rental', 'Rental'], ['none', 'Unassigned']];
const CUST_FILTER_WEEK = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
let customerFilter = {filter: [], chlor: [], day: [], tech: [], property: [], freq: [], group: []};
let customerPage = 1;






// ---------- Importing customers from a spreadsheet ----------




const IMPORT_FIELDS = [
  {key:'name',        label:'Name',            hints:['name','customer','client']},
  {key:'address',     label:'Address',         hints:['address','street','addr']},
  {key:'city',        label:'City',            hints:['city','town']},
  {key:'state',       label:'State',           hints:['state','province']},
  {key:'zip',         label:'ZIP',             hints:['zip','postal']},
  {key:'phone',       label:'Phone',           hints:['phone','mobile','cell','tel']},
  {key:'email',       label:'Email',           hints:['email','e-mail']},
  {key:'day',         label:'Service day',     hints:['day','service day','schedule']},
  {key:'gateCode',    label:'Yard gate code',  hints:['yard gate','gate','code']},
  {key:'neighborhoodGateCode', label:'Neighborhood gate code',
    hints:['neighborhood','neighbourhood','community gate','subdivision']},
  {key:'poolGallons', label:'Pool gallons',    hints:['gallon','volume','size']},
  {key:'accessNotes', label:'Access notes',    hints:['note','access','comment']}
];




document.getElementById('btnExportCustomers').addEventListener('click', exportCustomersCsv);

document.getElementById('btnImportCustomers').addEventListener('click', ()=>{
  document.getElementById('importCsvInput').click();
});

document.getElementById('importCsvInput').addEventListener('change', async (e)=>{
  const file = e.target.files[0];
  e.target.value = '';
  if(!file) return;

  let rows;
  try{
    rows = parseCsv(await file.text());
  }catch(err){
    showToast("Couldn't read that file");
    return;
  }
  if(rows.length < 2){
    await alertDialog('That file has no rows under its header, so there is nothing to import.', 'Nothing to import');
    return;
  }

  openImportMapper(rows);
});





document.getElementById('btnCancelEdit').addEventListener('click', ()=>{
  const wasEditingId = editingId;
  resetForm();
  const c = wasEditingId ? customers.find(x => x.id === wasEditingId) : null;
  if(c){
    viewCustomer(c);
  } else {
    hideCustomerForm();
  }
});

document.getElementById('btnSave').addEventListener('click', ()=>{
  const name = document.getElementById('icName').value.trim();
  const address = document.getElementById('icAddress').value.trim();
  const city = document.getElementById('icCity').value.trim();
  const state = document.getElementById('icState').value.trim();
  const zip = document.getElementById('icZip').value.trim();
  const email = document.getElementById('icEmail').value.trim();
  const phone = document.getElementById('icPhone').value.trim();
  const day = document.getElementById('icDay').value;
  const hasPool = document.getElementById('icHasPool').checked;
  const hasSpa = document.getElementById('icHasSpa').checked;
  const poolGallons = document.getElementById('icPoolGallons').value.trim();
  const technicianId = document.getElementById('icTechnician').value;
  const gateCode = document.getElementById('icGateCode').value.trim();
  const neighborhoodGateCode = (document.getElementById('icNeighborhoodGateCode') || {value:''}).value.trim();
  const accessNotes = document.getElementById('icAccessNotes').value.trim();
  const dogs = currentDogs
    .map((d, i) => ({id: d.id, name: d.name.trim() || ('Dog ' + (i + 1))}))
    .filter(d => d.name);
  const fountains = currentFountains
    .map((f, i) => ({id: f.id, name: f.name.trim() || ('Fountain ' + (i + 1))}));
  if(!name){ showToast('Enter a customer name'); return; }

  const coordsMatchAddress = selectedAddressCoords
    && selectedAddressCoords.address === address
    && selectedAddressCoords.city === city
    && selectedAddressCoords.state === state
    && selectedAddressCoords.zip === zip;

  if(editingId){
    const existing = customers.find(c => c.id === editingId);
    if(existing){
      const addressChanged = existing.address !== address || existing.city !== city
        || existing.state !== state || existing.zip !== zip;
      existing.name = name;
      existing.address = address;
      existing.city = city;
      existing.state = state;
      existing.zip = zip;
      existing.email = email;
      existing.phone = phone;
      existing.day = day;
      existing.hasPool = hasPool;
      existing.hasSpa = hasSpa;
      existing.poolGallons = poolGallons;
      existing.technicianId = technicianId;
      existing.gateCode = gateCode;
      existing.neighborhoodGateCode = neighborhoodGateCode;
      existing.accessNotes = accessNotes;
      existing.dogs = dogs;
      existing.fountains = fountains;
      existing.equipment = currentEquipmentItems;
      existing.equipmentTypeOptions = currentEquipmentTypeOptions;
      if(existing.needsInfo) existing.needsInfo = false;   // the details were filled in (Dec 16)
      delete existing.hasCartridgePump;
      delete existing.hasCleaningSystem;
      delete existing.hasChlorinator;
      delete existing.hasHeater;
      delete existing.equipmentPhotos;
      if(coordsMatchAddress){
        existing.lat = selectedAddressCoords.lat;
        existing.lng = selectedAddressCoords.lng;
      } else if(addressChanged){
        delete existing.lat;
        delete existing.lng;
      }
    }
    saveCustomers();
    renderList();
    resetForm();
    if(existing){
      viewCustomer(existing);
    } else {
      hideCustomerForm();
    }
    showToast('Customer updated');
    return;
  }

  const id = 'cust_' + Date.now();
  const newCustomer = {id, name, address, city, state, zip, email, phone, day, hasPool, hasSpa, poolGallons, technicianId, gateCode, neighborhoodGateCode, accessNotes, dogs, fountains, equipment: currentEquipmentItems, equipmentTypeOptions: currentEquipmentTypeOptions};
  if(coordsMatchAddress){
    newCustomer.lat = selectedAddressCoords.lat;
    newCustomer.lng = selectedAddressCoords.lng;
  }
  customers.push(newCustomer);
  saveCustomers();
  renderList();
  resetForm();
  hideCustomerForm();
  showToast('Customer added');
});







// No list of past searches under the customer search (Oct 19): the browser
// files what's typed by the box's name, so the box gets a new name each time
// the page opens and nothing old matches. (Search boxes' own treatment, further
// down, sets autocomplete and keeps this name.)
(function noPastSearches(){
  const el = document.getElementById('customerSearch');
  if(!el) return;
  el.setAttribute('name', 'cs-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8));
})();
document.getElementById('btnCustFilterList').addEventListener('click', openCustomerFilterWindow);
document.getElementById('btnCustFilterProfile').addEventListener('click', openCustomerFilterWindow);
document.getElementById('customerSearch').addEventListener('input', (e)=>{
  customerSearchTerm = e.target.value;
  customerPage = 1;
  document.getElementById('btnClearCustomerSearch').style.display = customerSearchTerm ? 'block' : 'none';
  if(editingId){
    renderCustomerSearchSuggestions(customerSearchTerm.trim());
  } else {
    renderList();
  }
});

document.getElementById('customerSearch').addEventListener('blur', ()=>{
  setTimeout(hideCustomerSearchSuggestions, 150);
});

document.getElementById('btnClearCustomerSearch').addEventListener('click', ()=>{
  const input = document.getElementById('customerSearch');
  input.value = '';
  customerSearchTerm = '';
  document.getElementById('btnClearCustomerSearch').style.display = 'none';
  hideCustomerSearchSuggestions();
  if(!editingId) renderList();
  input.focus();
});

renderList();
renderTechnicianList();
populateTechnicianSelect();
renderEquipmentTypeList();
document.getElementById('settingShowPoolSize').checked = appSettings.showPoolSizeInProfile;
document.getElementById('settingStorePhotos').checked = appSettings.storePhotos !== false;
document.getElementById('settingPushToTalk').checked = appSettings.pushToTalkEnabled !== false;
renderMicSideButtons();
document.getElementById('settingShowDosageSuggestions').checked = appSettings.showDosageSuggestions;
document.getElementById('settingWaterBalance').checked = appSettings.showWaterBalance === true;
// The service history table switch lives in the app only (Nov 3)
document.getElementById('settingAutoNotifyAll').checked = appSettings.autoNotifyAll === true;
document.getElementById('settingAutoNotifyLead').value = String(appSettings.autoNotifyAllLead || 2);
document.getElementById('settingAutoNotifyLeadField').style.display =
  appSettings.autoNotifyAll === true ? 'block' : 'none';
applyPoolGallonsFieldVisibility();






document.getElementById('settingWaterBalance').addEventListener('change', (e)=>{
  appSettings.showWaterBalance = e.target.checked;
  saveSettings();
  if(typeof renderWaterBalance === 'function') renderWaterBalance();
  showToast(appSettings.showWaterBalance
    ? 'Water balance shown on visits'
    : 'Water balance hidden');
});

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



document.getElementById('btnSiteLogout').addEventListener('click', siteLogout);

// Typing filters the list and goes back to the first page — staying on page 4
// of a search that now has one result would just look empty.
document.getElementById('techAssignSearch').addEventListener('input', ()=>{
  techAssignPage = 1;
  if(currentTechDetailId) renderTechAssignList(currentTechDetailId);
});







document.addEventListener('DOMContentLoaded', attachAllPhoneFormatting);
attachAllPhoneFormatting();


document.getElementById('btnChangePassword').addEventListener('click', changeOwnPassword);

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
  // Buttons that keep their words: Remove changes, and Delete selected (Oct 3),
  // which deletes everything ticked rather than one row
  // Remove from route on the calendars keeps its words too (Oct 13)
  // Remove from schedule on the Drains page too (Nov 1)
  const KEEP_WORDS = /^(remove changes|delete selected( \(\d+\))?|remove from route( \(.*\))?|remove from schedule)$/i;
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
          if(r.width >= Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth) - 24 && r.height >= Math.min(window.innerHeight, document.documentElement.clientHeight || window.innerHeight) - 2) return true;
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
      // (the page always keeps its scrollbar's room now, so a full-screen
      // layer can stop short of the window's edge by that much)
      && r.right >= vw - 24 && r.bottom >= vh - 1;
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

// Enter in a pop-up window presses its main button (Oct 15): Save, Done, Add,
// Finalize, Send, Yes… whichever the window's solid (main) button is. Not while
// typing in a multi-line box (Enter is a new line there), not when a suggestion
// is highlighted (Enter picks it), and not when a button already has the focus
// (Enter presses that one). A window whose main button deletes or removes
// something is left alone, so Enter can never delete by accident.
(function enterPressesMainButton(){
  const coversScreen = el=>{
    try{
      const cs = getComputedStyle(el);
      if(cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      const vw = Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth);
      const vh = Math.min(window.innerHeight, document.documentElement.clientHeight || window.innerHeight);
      return r.left <= 1 && r.top <= 1 && r.right >= vw - 24 && r.bottom >= vh - 1;
    }catch(e){ return false; }
  };
  // The window in front: whatever is on top in the middle of the screen,
  // inside a full-screen layer
  const topWindow = ()=>{
    let n = document.elementFromPoint(window.innerWidth / 2, window.innerHeight / 2);
    while(n && n !== document.body && n !== document.documentElement){
      if((n.classList && n.classList.contains('confirm-overlay')) || coversScreen(n)) return n;
      n = n.parentElement;
    }
    return null;
  };
  const shown = b => !b.disabled && b.getClientRects().length > 0 && getComputedStyle(b).visibility !== 'hidden';
  const words = b => ((b.textContent || '').trim() || b.getAttribute('aria-label') || '').toLowerCase();
  const risky = /^(delete|remove|clear|discard|erase|wipe)\b/;
  const mainButton = layer=>{
    const btns = Array.from(layer.querySelectorAll('button')).filter(shown);
    const solid = btns.filter(b => b.classList.contains('btn-primary'));
    let pick = solid.length ? solid[solid.length - 1] : null;
    if(!pick){
      for(const want of [/^(done|ok|okay|save|finalize|accept|confirm|send|add|yes|continue|apply)\b/]){
        pick = btns.find(b => want.test(words(b))) || null;
      }
    }
    if(!pick || risky.test(words(pick))) return null;
    return pick;
  };
  document.addEventListener('keydown', e=>{
    if(e.key !== 'Enter' || e.isComposing || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey || e.defaultPrevented) return;
    const t = e.target;
    if(t && (t.tagName === 'TEXTAREA' || t.tagName === 'BUTTON' || t.tagName === 'A' || t.isContentEditable)) return;
    const layer = topWindow();
    if(!layer) return;
    // Typing on the page behind the window doesn't count
    if(t && t !== document.body && !layer.contains(t)) return;
    const btn = mainButton(layer);
    if(!btn) return;
    e.preventDefault();
    btn.click();
  });
})();

// Clicking a customer field empties it, so a new name can be typed straight
// away without backspacing over the old one. Click away without choosing or
// typing anything and what was there comes back. Pressing something beside the
// field (its ×, or a suggestion) counts as a choice, so nothing is put back.
// Only a click or tap empties a field; tabbing into it leaves it alone.
(function customerFieldsClearOnClick(){
  const IDS = ['customerSearch', 'techAssignedSearch', 'techAssignSearch', 'customCustSearch',
               'wcRecipientSearch', 'wcCustomerSearch', 'taskCustomerSearch', 'wcHistorySearch',
               'billingSearch', 'groupSearch', 'delEqSearch', 'addEqSearch',
               // Oct 11: the rest of the customer searches behave the same
               'wcCurrentSearch', 'wcSubmittedSearch', 'drainSearch', 'photoTaskCustSearch',
               // and Products and Services (Oct 11). Every search box added from
               // now on goes in this list too; the jump-to-date box doesn't.
               'psSearch', 'invSearch', 'emailHistorySearch'];
  // ...and any search box inside a window (the customer pickers and lists)
  // Inside a window: any full-screen fixed layer, wherever it sits on the page
  const inWindow = el=>{
    let n = el.parentElement;
    while(n && n !== document.body){
      try{
        if(getComputedStyle(n).position === 'fixed'){
          const r = n.getBoundingClientRect();
          if(r.width >= Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth) - 24 && r.height >= Math.min(window.innerHeight, document.documentElement.clientHeight || window.innerHeight) - 2) return true;
        }
      }catch(e){}
      n = n.parentElement;
    }
    return false;
  };
  const isWindowSearch = el => el && el.tagName === 'INPUT'
    && (/search/i.test(el.id || '') || /^search/i.test(el.placeholder || '')) && inWindow(el);
  const isCustomerField = el => el && el.tagName === 'INPUT' && IDS.indexOf(el.id) !== -1 && !isWindowSearch(el);
  // A search box in a window: every click empties it, for a fresh name, and
  // nothing is put back afterwards
  document.addEventListener('pointerdown', e=>{
    const inp = e.target;
    if(!isWindowSearch(inp) || !inp.value) return;
    if(document.activeElement === inp) return;   // already typing here: a normal box
    inp.value = '';
    inp.dispatchEvent(new Event('input', {bubbles: true}));
  }, true);
  const nearby = inp => inp.closest('.field') || inp.parentElement;
  // Noted at the press itself: some of these fields already empty themselves
  // when they get focus, so by then the old text would be gone
  let pressed = null;
  document.addEventListener('pointerdown', e=>{
    if(isCustomerField(e.target) && document.activeElement !== e.target){
      pressed = {el: e.target, before: e.target.value};
    }
  }, true);
  document.addEventListener('focusin', e=>{
    const inp = e.target;
    if(!pressed || inp !== pressed.el) return;
    const before = pressed.before;
    pressed = null;
    if(!before) return;
    if(inp.value){
      inp.value = '';
      inp.dispatchEvent(new Event('input', {bubbles: true}));
    }
    let choseSomething = false;
    const watch = ev=>{
      const area = nearby(inp);
      if(area && area.contains(ev.target) && ev.target !== inp) choseSomething = true;
    };
    document.addEventListener('pointerdown', watch, true);
    inp.addEventListener('blur', function onLeave(){
      inp.removeEventListener('blur', onLeave);
      setTimeout(()=>{
        document.removeEventListener('pointerdown', watch, true);
        if(choseSomething || inp.value !== '' || document.activeElement === inp) return;
        inp.value = before;
        inp.dispatchEvent(new Event('input', {bubbles: true}));
        // and any suggestion list that opened is closed again
        inp.dispatchEvent(new Event('blur'));
      }, 250);
    });
  });
})();

// ---- Page-wide touches, run last (formerly their own blocks) ----

// A window with a search box opens ready to type in: the cursor goes straight
// to its search box. Only when the window first appears, and not if something
// in it already has the cursor.
(function windowSearchReady(){
  const isSearch = el => el && el.tagName === 'INPUT' && el.type !== 'hidden'
    && (/search/i.test(el.id || '') || /^search/i.test(el.placeholder || ''));
  const shownWindows = el=>{
    try{
      const cs = getComputedStyle(el);
      if(cs.position !== 'fixed' || cs.display === 'none' || cs.visibility === 'hidden') return false;
      const r = el.getBoundingClientRect();
      return r.width >= Math.min(window.innerWidth, document.documentElement.clientWidth || window.innerWidth) - 24 && r.height >= Math.min(window.innerHeight, document.documentElement.clientHeight || window.innerHeight) - 2 && el.children.length > 0;
    }catch(e){ return false; }
  };
  let open = new Set();
  let queued = false;
  const look = ()=>{
    queued = false;
    // Windows anywhere on the page: added to it, or built into its layout
    const found = new Set(Array.from(document.body.children));
    document.querySelectorAll('.confirm-overlay, [id$="Overlay"], [id$="overlay"], [style*="position:fixed"], [style*="position: fixed"]')
      .forEach(el => found.add(el));
    const now = new Set(Array.from(found).filter(shownWindows));
    now.forEach(win=>{
      if(open.has(win)) return;
      if(win.contains(document.activeElement) && document.activeElement !== document.body) return;
      const box = Array.from(win.querySelectorAll('input')).find(i => isSearch(i) && i.offsetParent !== null);
      if(box) setTimeout(()=>{ try{ box.focus(); }catch(e){} }, 30);
    });
    open = now;
  };
  new MutationObserver(()=>{ if(!queued){ queued = true; requestAnimationFrame(look); } })
    .observe(document.body, {childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'class']});
})();

// One click outside a field leaves it. Some parts of the page stop a press from
// doing its usual thing (drag grips, rows that shouldn't select text), and a
// first click landing on one of those left the field still active, so it took
// a second click elsewhere. Pressing another field, a button, a menu or a label
// works as it always has; a drag grip keeps the field so a drag isn't cut short.
(function oneClickLeavesAField(){
  document.addEventListener('pointerdown', e=>{
    const active = document.activeElement;
    if(!active || !/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) return;
    const t = e.target;
    if(!t || t === active || (active.contains && active.contains(t))) return;
    if(t.closest && t.closest('input, textarea, select, button, a, label, [contenteditable="true"]')) return;
    try{ if(getComputedStyle(t).cursor === 'grab') return; }catch(err){}
    active.blur();
  }, true);
})();

// Search boxes show only Weir's own suggestions (customers, and products on a
// quote or work order line), never the browser's list of things typed before
(function noBrowserSuggestionsInSearch(){
  const isSearch = el => el && el.tagName === 'INPUT'
    && el.getAttribute('list') !== 'wcProductSuggestions'
    && (/search/i.test(el.id || '') || el.type === 'search'
        || /^(search|start typing)/i.test(el.placeholder || ''));
  // "off" alone isn't enough: Chrome still offers saved emails and addresses in a
  // box that mentions them ("…phone, or email"). An autocomplete value it
  // doesn't recognise turns its suggestions off, and an unfamiliar name keeps
  // it from matching the box to anything saved.
  const quiet = el=>{
    if(!isSearch(el)) return;
    if(el.getAttribute('autocomplete') !== 'weir-search') el.setAttribute('autocomplete', 'weir-search');
    if(!el.getAttribute('name')) el.setAttribute('name', 'weir-search-' + (el.id || Math.random().toString(36).slice(2, 8)));
    el.setAttribute('data-lpignore', 'true');   // password managers too
    el.setAttribute('data-1p-ignore', 'true');
  };
  const sweep = root => { if(root && root.querySelectorAll) root.querySelectorAll('input').forEach(quiet); };
  sweep(document);
  new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n=>{
    if(n.nodeType !== 1) return;
    if(n.tagName === 'INPUT') quiet(n); else sweep(n);
  }))).observe(document.body, {childList: true, subtree: true});
})();



// ---- Date boxes: click to type a new date (Oct 3) ----
// Clicking into a date box that has a date empties it, ready to type. Clicking
// away without finishing a new date puts the old one back, quietly; only a new
// date typed (or picked from the calendar) replaces it. Every date box on the
// website, windows included.
(function dateBoxesClearOnClick(){
  const isDateBox = el => el && el.tagName === 'INPUT' && el.type === 'date'
    && !el.readOnly && !el.disabled && el.style.opacity !== '0' && el.style.pointerEvents !== 'none';
  // A click anywhere on the box starts at the month, the first part, and
  // typing fills month, day, then year (Oct 3). A click on the calendar icon
  // at the right still opens the calendar.
  document.addEventListener('mousedown', e=>{
    const el = e.target;
    if(!isDateBox(el) || e.button !== 0 || document.activeElement === el) return;
    const r = el.getBoundingClientRect();
    if(e.clientX > r.right - 34) return;           // the calendar icon
    e.preventDefault();
    el.focus();                                     // lands on the month
  }, true);
  document.addEventListener('focusin', e=>{
    const el = e.target;
    if(!isDateBox(el) || !el.value) return;
    el.dataset.heldDate = el.value;
    el.value = '';
  });
  document.addEventListener('focusout', e=>{
    const el = e.target;
    if(!isDateBox(el) || el.dataset.heldDate === undefined) return;
    if(!el.value) el.value = el.dataset.heldDate;      // nothing new: back as it was
    delete el.dataset.heldDate;
  });
})();

// ---- Suggestion lists: Up, Down and Enter (Oct 3) ----
// Any box that shows a drop-down of suggestions as you type: Down and Up move
// through them (highlighted as the mouse does), Enter puts the highlighted one
// in, just as a click would. Enter with nothing highlighted does what it did.
(function suggestionKeys(){
  const listFor = input=>{
    let p = input.parentElement;
    for(let up = 0; p && up < 3; up++, p = p.parentElement){
      const found = Array.from(p.children).find(el=>{
        if(el === input || el.contains(input) || el.tagName === 'INPUT') return false;
        const cs = getComputedStyle(el);
        return cs.position === 'absolute' && cs.display !== 'none' && el.offsetParent !== null && el.children.length > 0;
      });
      if(found) return found;
    }
    return null;
  };
  const itemsOf = list => Array.from(list.children).filter(el =>
    el.offsetParent !== null && getComputedStyle(el).cursor === 'pointer');
  const paint = (items, at)=>{
    items.forEach((el, i)=>{
      if(i === at){ el.dataset.kbHi = '1'; el.style.background = 'var(--teal-pale)'; el.scrollIntoView({block: 'nearest'}); }
      else if(el.dataset.kbHi){ delete el.dataset.kbHi; el.style.background = ''; }
    });
  };
  document.addEventListener('keydown', e=>{
    const input = e.target;
    if(!input || input.tagName !== 'INPUT' || ['ArrowDown', 'ArrowUp', 'Enter'].indexOf(e.key) === -1) return;
    const list = listFor(input);
    if(!list) return;
    const items = itemsOf(list);
    if(!items.length) return;
    let at = items.findIndex(el => el.dataset.kbHi === '1');
    if(e.key === 'Enter'){
      if(at === -1) return;                       // nothing chosen: Enter as before
      e.preventDefault(); e.stopPropagation();
      const item = items[at];
      // The lists pick on press or on click; both are given
      ['mousedown', 'mouseup', 'click'].forEach(type =>
        item.dispatchEvent(new MouseEvent(type, {bubbles: true, cancelable: true, view: window})));
      return;
    }
    e.preventDefault(); e.stopPropagation();
    at = e.key === 'ArrowDown' ? Math.min(items.length - 1, at + 1) : Math.max(0, at - 1);
    paint(items, at);
  }, true);
})();

// ---- Shift-click a range of tick boxes, anywhere on the website (Oct 3) ----
// Click one tick box, hold Shift and click another in the same list, and every
// box between them is set the same way. Each is set by an ordinary click, so
// whatever that list does on a tick still happens.
(function shiftClickTickBoxes(){
  const anchors = new WeakMap();      // list -> the box last clicked in it
  let ranging = false;
  const usable = cb => cb && cb.type === 'checkbox' && !cb.disabled && !cb.dataset.selTick && cb.offsetParent !== null;
  const listOf = cb=>{
    let n = cb.parentElement;
    while(n && n !== document.body){
      if(Array.from(n.querySelectorAll('input[type=checkbox]')).filter(usable).length >= 2) return n;
      n = n.parentElement;
    }
    return null;
  };
  // No text highlighted by the Shift-click on a tick box or its row
  document.addEventListener('mousedown', e=>{
    if(!e.shiftKey) return;
    const t = e.target;
    if(t && (t.type === 'checkbox' || (t.closest && t.closest('label') && t.closest('label').querySelector('input[type=checkbox]')))) e.preventDefault();
  }, true);
  document.addEventListener('click', e=>{
    if(ranging) return;
    const cb = e.target;
    if(!usable(cb)) return;
    const list = listOf(cb);
    if(!list) return;
    const last = anchors.get(list);
    anchors.set(list, cb);
    if(!e.shiftKey || !last || last === cb || !list.contains(last)) return;
    const boxes = Array.from(list.querySelectorAll('input[type=checkbox]')).filter(usable);
    const a = boxes.indexOf(last), b = boxes.indexOf(cb);
    if(a === -1 || b === -1) return;
    const want = cb.checked;
    ranging = true;
    try{
      boxes.slice(Math.min(a, b), Math.max(a, b) + 1).forEach(x=>{
        if(x !== cb && x.isConnected && x.checked !== want) x.click();
      });
    } finally { ranging = false; }
    try{ const sel = window.getSelection(); if(sel) sel.removeAllRanges(); }catch(err){}
  });
})();

// ---- Tabs stay put (Oct 15) ----
// Pressing between tabs on a page (Alerts' kinds, WorkCenter's sections,
// Products and Services, a customer's profile tabs, and every other row of tabs)
// used to make the page jump: a shorter tab pulled everything up, and the
// scrollbar coming and going nudged it sideways. Now the page never gets shorter
// while you stay on it (only the bottom can grow), and it stays scrolled where
// it was. Going to another page starts fresh.
(function tabsStayPut(){
  const TABS = '.seg-control .history-type-btn, .nav-subs .nav-sub';
  let heldView = null;
  const release = ()=>{
    const main = document.querySelector('main');
    if(main) main.style.minHeight = '';
    heldView = null;
  };
  window.releaseTabHold = release;
  document.addEventListener('click', e=>{
    const t = e.target;
    // Only a real press: a tab pressed by the code (opening a quote from an
    // alert, say) is often followed by a scroll to the thing it opened
    if(!e.isTrusted || !t || !t.closest) return;
    // Another page: no hold
    if(t.closest('nav .tab')){ release(); return; }
    const btn = t.closest(TABS);
    if(!btn || btn.disabled) return;
    // Tabs inside a pop-up window aren't on the page
    if(btn.closest('.confirm-overlay')) return;
    // WorkCenter's sections go to the top instead (Tyrus, Nov 1)
    if(btn.closest('#view-workcenter, #wcNavSubs')){ release(); return; }
    const main = document.querySelector('main');
    const view = document.querySelector('.view.active');
    if(!main || !view || !view.contains(btn) && !btn.closest('.nav-subs')) return;
    if(heldView !== view){ main.style.minHeight = ''; heldView = view; }
    const h = main.offsetHeight;
    if((parseFloat(main.style.minHeight) || 0) < h) main.style.minHeight = h + 'px';
    const y = window.scrollY;
    const back = ()=>{ if(heldView === view && Math.abs(window.scrollY - y) > 1) window.scrollTo(0, y); };
    setTimeout(back, 0);
    requestAnimationFrame(back);
    setTimeout(back, 150);
    setTimeout(back, 400);
  }, true);
})();

// Colour-blind mode switch in Settings (Nov 1), with its colours shown under it
(function colourBlindSetting(){
  const box = document.getElementById('settingColourBlind');
  if(!box) return;
  box.checked = CB_ON;
  box.addEventListener('change', ()=>{ showToast(box.checked ? 'Color-blind mode on' : 'Color-blind mode off'); setColourBlind(box.checked); });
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
    + '.weir-datepop .dp-link:hover{background:var(--teal-pale);}'
    + '.weir-datepop .dp-head b.dp-title{cursor:pointer;border-radius:8px;padding:5px 0;}'
    + '.weir-datepop .dp-head b.dp-title:hover{background:var(--teal-pale);}'
    + '.weir-datepop .dp-ygrid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;}'
    + '.weir-datepop .dp-mgrid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;}'
    + '.weir-datepop .dp-cell{height:32px;line-height:32px;border-radius:8px;border:1px solid var(--line);font-size:13px;}'
    + '.weir-datepop .dp-cell:hover{background:var(--teal-pale);}'
    + '.weir-datepop .dp-cell.today{box-shadow:inset 0 0 0 1.5px var(--teal-deep);font-weight:700;}'
    + '.weir-datepop .dp-cell.on{background:var(--teal-deep);color:#fff;font-weight:700;border-color:var(--teal-deep);}'
    + '.weir-datepop .dp-lab{font-size:11px;font-weight:700;color:var(--muted);margin:10px 0 4px;}';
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
    let view = 'days', yStart = y - 4;
    const draw = ()=>{
      const today = iso(new Date());
      const min = input.min || '', max = input.max || '';
      pop.innerHTML = '';
      if(view === 'years'){ drawYears(today); return; }
      const head = document.createElement('div'); head.className = 'dp-head';
      const arrow = (t, d, label)=>{
        const b = document.createElement('button'); b.type = 'button'; b.className = 'dp-arrow'; b.textContent = t; b.setAttribute('aria-label', label);
        // Moving between months picks nothing
        b.addEventListener('click', e=>{ e.stopPropagation(); m += d; if(m < 0){ m = 11; y--; } if(m > 11){ m = 0; y++; } draw(); });
        return b;
      };
      const title = document.createElement('b'); title.className = 'dp-title';
      title.textContent = new Date(y, m, 1).toLocaleDateString(undefined, {month: 'long', year: 'numeric'}) + ' ▾';
      title.title = 'Pick a month and year';
      title.addEventListener('click', e=>{ e.stopPropagation(); view = 'years'; yStart = y - 4; draw(); });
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
    // Years and months: the wheel scrolls the years, a year then a month is picked
    const drawYears = today=>{
      const mkArrow = (t, label, fn)=>{
        const b = document.createElement('button'); b.type = 'button'; b.className = 'dp-arrow'; b.textContent = t; b.setAttribute('aria-label', label);
        b.addEventListener('click', e=>{ e.stopPropagation(); fn(); draw(); });
        return b;
      };
      const head = document.createElement('div'); head.className = 'dp-head';
      const t = document.createElement('b'); t.textContent = yStart + ' – ' + (yStart + 11);
      head.appendChild(mkArrow('‹', 'Earlier years', ()=>{ yStart -= 12; }));
      head.appendChild(t);
      head.appendChild(mkArrow('›', 'Later years', ()=>{ yStart += 12; }));
      pop.appendChild(head);
      const yg = document.createElement('div'); yg.className = 'dp-ygrid';
      for(let i = 0; i < 12; i++){
        const yy = yStart + i;
        const b = document.createElement('button'); b.type = 'button'; b.className = 'dp-cell' + (yy === y ? ' on' : '') + (yy === new Date().getFullYear() ? ' today' : '');
        b.textContent = yy;
        b.addEventListener('click', e=>{ e.stopPropagation(); y = yy; draw(); });
        yg.appendChild(b);
      }
      // One row of years per wheel notch
      yg.addEventListener('wheel', e=>{ e.preventDefault(); e.stopPropagation(); yStart += (e.deltaY > 0 ? 4 : -4); draw(); }, {passive: false});
      pop.appendChild(yg);
      const lab = document.createElement('div'); lab.className = 'dp-lab'; lab.textContent = 'Month in ' + y;
      pop.appendChild(lab);
      const mg = document.createElement('div'); mg.className = 'dp-mgrid';
      for(let i = 0; i < 12; i++){
        const b = document.createElement('button'); b.type = 'button'; b.className = 'dp-cell' + (i === m ? ' on' : '');
        b.textContent = new Date(2000, i, 1).toLocaleDateString(undefined, {month: 'short'});
        b.addEventListener('click', e=>{ e.stopPropagation(); m = i; view = 'days'; draw(); });
        mg.appendChild(b);
      }
      pop.appendChild(mg);
      const foot = document.createElement('div'); foot.className = 'dp-foot';
      const back = document.createElement('button'); back.type = 'button'; back.className = 'dp-link'; back.textContent = 'Back';
      back.addEventListener('click', e=>{ e.stopPropagation(); view = 'days'; draw(); });
      foot.appendChild(back);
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
