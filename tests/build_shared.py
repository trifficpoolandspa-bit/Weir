#!/usr/bin/env python3
"""Moves the code both pages have identical copies of into weir-shared.js, and makes both pages load it."""
import sys, re
sys.path.insert(0, '/home/claude/work/tools')
from lib import *

SRC_APP, SRC_WEB = sys.argv[1], sys.argv[2]
OUT_APP, OUT_WEB, OUT_SHARED = sys.argv[3], sys.argv[4], sys.argv[5]
A, W = Page(SRC_APP), Page(SRC_WEB)

def u16(s, i): return len(s[:i].encode('utf-16-le')) // 2

def block(page, text, begin, end_marker):
    """UTF-16 [start,end) of the text from the line holding `begin` through the end of the line holding end_marker after it."""
    i = text.index(begin); i = text.rfind('\n', 0, i) + 1
    j = text.index(end_marker, i); j = text.index('\n', j) + 1
    return (u16(text, i), u16(text, j)), text[i:j]

problem_names = {'weirProblemsLoad', 'weirProblem', 'weirProblemsShow', 'weirProblemsText', 'weirProblemsOpen'}
shared = [n for n in A.count if n in W.count and A.count[n] == 1 and W.count[n] == 1]
same = [n for n in shared if norm(A.get(n)['text']) == norm(W.get(n)['text']) and n not in problem_names]
# the order they sit in the app, so related things stay together
same.sort(key=lambda n: A.get(n)['start'])

# the one pair that differs only by a constant: the website's wording (it names the limit)
text_a, text_w = A.sl(0, len(A.u) // 2), W.sl(0, len(W.u) // 2)
cel_a, cel_w = A.get('customerEmailList'), W.get('customerEmailList')
assert norm(cel_a['text']).replace('3', 'MAX') == norm(cel_w['text']).replace('MAX_CUSTOMER_EMAILS', 'MAX'), 'customerEmailList differs by more than the limit'

out = {}
for tag, P, text in (('app', A, text_a), ('web', W, text_w)):
    cuts = []
    (pa, pb), ptxt = block(P, text, '// ================== PROBLEMS LOG (Dec 1)', '// ================== end of problems log')
    cuts.append((pa, pb)); out[tag + '_problems'] = ptxt
    # the "one email per address" wrapper (an immediately-run function)
    s = text.index('// Several addresses go one email each (Nov 30)'); s = text.rfind('\n', 0, s) + 1
    e = text.index('\n})();\n', s) + len('\n})();\n')
    cuts.append((u16(text, s), u16(text, e))); out[tag + '_wrapper'] = text[s:e]
    for n in same + ['customerEmailList']:
        f = P.get(n); cuts.append((f['start'], f['end']))
    if tag == 'web':
        c = text.index('const MAX_CUSTOMER_EMAILS = 3;'); c = text.rfind('\n', 0, c) + 1; d = text.index('\n', c) + 1
        cuts.append((u16(text, c), u16(text, d)))
    out[tag + '_cuts'] = cuts
assert norm(out['app_problems']) == norm(out['web_problems']), 'problems log differs'
assert norm(out['app_wrapper']) == norm(out['web_wrapper']), 'send-each wrapper differs'

body = [W.get('customerEmailList')['full']] + [A.get(n)['full'] for n in same]
shared_js = """// weir-shared.js
//
// The rules the phone app (app.html) and the website (customer-intake.html) both use, kept in ONE place.
// Both pages load this file before their own code. Fix a rule here and it is fixed in both.
//
// Only code that is the same on both sides lives here. Anything that works with a page's own screens stays in
// that page. If a rule is needed on both sides, add it here; do not copy it into a page again.
// (tests/run_tests.py checks that none of these functions is written out again inside either page.)
//
// Everything here is read at the moment it runs, so it can use the page's own globals (lsGet, customers, ...).
// This file is listed in sw.js so it is available offline.

const WEIR_SHARED_VERSION = '1';

// ---- The rules ----
// A Clean & refill is a task that came from a pool drain (refillOf), or one titled "Clean & refill" however it was
// typed ("Clean and refill", "Clean &amp; refill", with extra words after). Everything that has to know whether a
// task is a refill asks this, so the app and the website can never disagree.
function weirIsRefill(t){
  return !!(t && (t.refillOf || /^clean\\s*(?:&amp;|&|and)\\s*refill\\b/i.test(String(t.title || '').trim())));
}

// The most email addresses kept for one customer
const MAX_CUSTOMER_EMAILS = 3;

""" + out['app_problems'] + "\n" + out['app_wrapper'] + "\n// ---- Shared functions ----\n\n" + "\n\n".join(t.strip('\n') for t in body) + "\n"
assert '</script' not in shared_js
open(OUT_SHARED, 'w', encoding='utf-8').write(shared_js)

TAG = '<script src="weir-shared.js"></script>\n<script>\n// If the shared file did not load, say so plainly instead of failing in odd ways\nif(typeof WEIR_SHARED_VERSION === \'undefined\'){\n  document.addEventListener(\'DOMContentLoaded\', function(){\n    var d = document.createElement(\'div\');\n    d.style.cssText = \'position:fixed;left:0;right:0;top:0;z-index:99999;background:#B4532A;color:#fff;padding:12px 16px;font:600 14px sans-serif;\';\n    d.textContent = \'Weir is missing one of its files (weir-shared.js). Reload the page. If this stays, check your connection.\';\n    document.body.appendChild(d);\n  });\n}\n</script>\n'

for tag, P, outpath in (('app', A, OUT_APP), ('web', W, OUT_WEB)):
    s = P.remove(out[tag + '_cuts'])
    # the two refill checks now ask the shared rule
    if tag == 'app':
        old = re.search(r"function isRefillJob\(t\)\{[^\n]*\n", s); assert old
        s = s.replace(old.group(0), "function isRefillJob(t){ return weirIsRefill(t); }\n")
    else:
        old = re.search(r"function calIsRefill\(t\)\{[^\n]*\n", s); assert old
        s = s.replace(old.group(0), "function calIsRefill(t){ return weirIsRefill(t); }\n")
    m = re.search(r'<script(?![^>]*\bsrc\b)[^>]*>', s)
    s = s[:m.start()] + TAG + s[m.start():]
    open(outpath, 'w', encoding='utf-8').write(s)
print('moved %d identical functions + customerEmailList, the problems log and the one-email-per-address wrapper' % len(same))
