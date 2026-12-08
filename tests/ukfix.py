# British -> American in text people read. Only inside string literals and HTML
# text; never identifiers, property names, storage keys or CSS custom properties.
import re, sys, os, io

MAP = [
 ('favour','favor'),('colour','color'),('behaviour','behavior'),('neighbour','neighbor'),
 ('honour','honor'),('labour','labor'),('flavour','flavor'),('humour','humor'),
 ('rumour','rumor'),('harbour','harbor'),('odour','odor'),('vapour','vapor'),('armour','armor'),
 ('centre','center'),('metre','meter'),('litre','liter'),('theatre','theater'),('fibre','fiber'),
 ('organise','organize'),('organised','organized'),('organising','organizing'),('organisation','organization'),
 ('recognise','recognize'),('recognised','recognized'),('recognising','recognizing'),
 ('apologise','apologize'),('apologised','apologized'),('apologising','apologizing'),
 ('realise','realize'),('realised','realized'),('realising','realizing'),
 ('customise','customize'),('customised','customized'),('customising','customizing'),
 ('authorise','authorize'),('authorised','authorized'),('authorising','authorizing'),
 ('prioritise','prioritize'),('prioritised','prioritized'),('prioritising','prioritizing'),
 ('minimise','minimize'),('maximise','maximize'),('summarise','summarize'),('summarised','summarized'),
 ('analyse','analyze'),('analysed','analyzed'),('analysing','analyzing'),
 ('cancelled','canceled'),('cancelling','canceling'),('travelled','traveled'),('travelling','traveling'),
 ('labelled','labeled'),('labelling','labeling'),('modelled','modeled'),('modelling','modeling'),
 ('fuelled','fueled'),('marvellous','marvelous'),('skilful','skillful'),('wilful','willful'),
 ('enrolment','enrollment'),('fulfil','fulfill'),('fulfils','fulfills'),('fulfilment','fulfillment'),
 ('instalment','installment'),('licence','license'),('defence','defense'),('offence','offense'),
 ('practise','practice'),('practised','practiced'),('practising','practicing'),
 ('grey','gray'),('aluminium','aluminum'),('cheque','check'),('programme','program'),
 ('storey','story'),('storeys','stories'),('tyre','tire'),('kerb','curb'),('plough','plow'),
 ('draught','draft'),('mould','mold'),('moulds','molds'),('mouldy','moldy'),('smoulder','smolder'),
 ('whilst','while'),('amongst','among'),('learnt','learned'),('spelt','spelled'),
 ('dreamt','dreamed'),('burnt','burned'),('leapt','leaped'),('judgement','judgment'),
 ('acknowledgement','acknowledgment'),('ageing','aging'),('sulphur','sulfur'),
 ('speciality','specialty'),('specialities','specialties'),('gaol','jail'),('kerbside','curbside'),
]
MAP.sort(key=lambda p: -len(p[0]))

# Never touched: fingerprints of text already saved in people's data
PROTECT = ['Uncategorised']

def case_like(src, repl):
    if src.isupper(): return repl.upper()
    if src[0].isupper(): return repl[0].upper() + repl[1:]
    return repl

WORD = re.compile('|'.join(r'\b%s\b' % a for a, _ in MAP), re.I)
LOOK = {a.lower(): b for a, b in MAP}

def fix_text(txt, protect_spans=None):
    hits = []
    def rep(m):
        w = m.group(0)
        low = w.lower()
        if low not in LOOK: return w
        # a CSS custom property or a chained identifier is not prose
        i, j = m.start(), m.end()
        before = txt[max(0, i-2):i]
        after = txt[j:j+1]
        if before.endswith('-') or before.endswith('.') or before.endswith('_'): return w
        if after in ('_',) or (after == '-' and low in ('colour','grey')): return w
        out = case_like(w, LOOK[low])
        hits.append((w, out))
        return out
    return WORD.sub(rep, txt), hits

STR = re.compile(r"""('(?:[^'\\\n]|\\.)*')|("(?:[^"\\\n]|\\.)*")|(`(?:[^`\\]|\\.)*`)""")

def process_js(src):
    changes = []
    def on_str(m):
        lit = m.group(0)
        inner = lit[1:-1]
        if any(p in inner for p in PROTECT): return lit
        # a bare key or identifier-ish string is not prose
        if ' ' not in inner and not inner.startswith('<'): return lit
        new, hits = fix_text(inner)
        if hits: changes.extend(hits)
        return lit[0] + new + lit[-1]
    return STR.sub(on_str, src), changes

TAG = re.compile(r'<[^>]+>')

def process_html(src):
    changes = []
    out = []
    pos = 0
    style_blocks = [(m.start(), m.end()) for m in re.finditer(r'<style\b.*?</style>', src, re.S | re.I)]
    script_blocks = [(m.start(), m.end()) for m in re.finditer(r'<script\b.*?</script>', src, re.S | re.I)]
    def in_block(i, blocks): return any(a <= i < b for a, b in blocks)
    for m in TAG.finditer(src):
        text = src[pos:m.start()]
        if text and not in_block(pos, style_blocks) and not in_block(pos, script_blocks):
            new, hits = fix_text(text); changes.extend(hits); out.append(new)
        else: out.append(text)
        tag = m.group(0)
        if not in_block(m.start(), style_blocks) and not in_block(m.start(), script_blocks):
            def attr(a):
                val = a.group(2)
                if any(p in val for p in PROTECT): return a.group(0)
                if ' ' not in val: return a.group(0)
                new, hits = fix_text(val); changes.extend(hits)
                return a.group(1) + new + a.group(3)
            tag = re.sub(r'((?:placeholder|title|aria-label|alt|value|content)\s*=\s*")([^"]*)(")', attr, tag, flags=re.I)
        out.append(tag)
        pos = m.end()
    tail = src[pos:]
    if tail and not in_block(pos, style_blocks) and not in_block(pos, script_blocks):
        new, hits = fix_text(tail); changes.extend(hits); out.append(new)
    else: out.append(tail)
    return ''.join(out), changes

d = sys.argv[1]
apply = '--apply' in sys.argv
total = {}
for name in sorted(os.listdir(d)):
    if not (name.endswith('.js') or name.endswith('.html')): continue
    p = os.path.join(d, name)
    src = io.open(p, encoding='utf-8').read()
    if name.endswith('.html'):
        new, hits = process_html(src)
        js_part, hits2 = process_js(new)
        new, hits = js_part, hits + hits2
    else:
        new, hits = process_js(src)
    if hits:
        for a, b in hits: total[(a, b)] = total.get((a, b), 0) + 1
        print('%-52s %d' % (name, len(hits)))
        if apply: io.open(p, 'w', encoding='utf-8').write(new)
print('---')
for (a, b), n in sorted(total.items(), key=lambda kv: -kv[1]):
    print('%5d  %s -> %s' % (n, a, b))
