#!/usr/bin/env python3
"""
An index of every function in the Weir files, so a name can be found in one look
instead of searching seventeen files.

    python3 tools/index.py                 # files in the folder above tools/
    python3 tools/index.py --dir /path     # files somewhere else
    python3 tools/index.py --find weirRefill   # print matching lines, index not rewritten

Writes tools/function-index.txt: one line per definition, name first, sorted by
name, with the file and line it is on. A name defined in both the app and the
website shows up as two lines, which is itself worth knowing before changing one.

Nothing here reads or writes the app or the website; it only reads them.
"""
import argparse, os, re, sys

DECL = re.compile(r'^(?:async\s+)?function\s+([A-Za-z0-9_$]+)\s*\(', re.M)
VALUE = re.compile(r'^(?:const|let|var)\s+([A-Za-z0-9_$]+)\s*=', re.M)
# Only the files the two pages load
WANTED = lambda f: f.endswith('.js') and (f == 'weir-shared.js' or f.startswith('app-') or f.startswith('web-'))


def scan(folder):
    """[(name, kind, file, line)] for every top-level function and value."""
    out = []
    for f in sorted(os.listdir(folder)):
        if not WANTED(f):
            continue
        src = open(os.path.join(folder, f), encoding='utf-8').read()
        for rx, kind in ((DECL, 'function'), (VALUE, 'value')):
            for m in rx.finditer(src):
                line = src.count('\n', 0, m.start()) + 1
                out.append((m.group(1), kind, f, line))
    out.sort(key=lambda r: (r[0].lower(), r[2], r[3]))
    return out


def side(f):
    return 'shared' if f == 'weir-shared.js' else ('app' if f.startswith('app-') else 'web')


def write_index(folder, rows, path):
    both = {}
    for name, kind, f, line in rows:
        both.setdefault(name, set()).add(side(f))
    with open(path, 'w', encoding='utf-8') as fh:
        fh.write('# Every function and top-level value in the Weir files.\n')
        fh.write('# Rebuild with: python3 tools/index.py\n')
        fh.write('# name  kind  file:line  [app+web = a pair that has to be changed together]\n\n')
        for name, kind, f, line in rows:
            pair = '  app+web' if {'app', 'web'} <= both[name] else ''
            fh.write('%-42s %-9s %s:%d%s\n' % (name, kind, f, line, pair))
    pairs = sorted(n for n, s in both.items() if {'app', 'web'} <= s)
    return len(rows), pairs


def main():
    here = os.path.dirname(os.path.abspath(__file__))
    ap = argparse.ArgumentParser()
    ap.add_argument('--dir', default=os.path.dirname(here))
    ap.add_argument('--find', default='', help='print matching lines instead of rewriting the index')
    ap.add_argument('--out', default=os.path.join(here, 'function-index.txt'))
    a = ap.parse_args()
    if not os.path.exists(os.path.join(a.dir, 'weir-shared.js')):
        sys.exit('Cannot find weir-shared.js in %s (use --dir)' % a.dir)
    rows = scan(a.dir)
    if a.find:
        want = a.find.lower()
        hit = [r for r in rows if want in r[0].lower()]
        for name, kind, f, line in hit:
            print('%-42s %-9s %s:%d' % (name, kind, f, line))
        if not hit:
            print('nothing named like "%s"' % a.find)
        return
    n, pairs = write_index(a.dir, rows, a.out)
    print('%d definitions in the index (%s)' % (n, a.out))
    print('%d names in both the app and the website' % len(pairs))


if __name__ == '__main__':
    main()
