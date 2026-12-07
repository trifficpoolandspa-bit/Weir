import json,re,subprocess,collections,difflib
class Page:
    """A page's source with exact function boundaries. Offsets are UTF-16 (what the parser reports)."""
    def __init__(self, path):
        self.path=path
        self.u=open(path,encoding='utf-8').read().encode('utf-16-le')
        raw=subprocess.run(['node','/home/claude/work/tools/funcs.js',path],capture_output=True,text=True,check=True).stdout
        self.blocks=json.loads(raw)
        self.funcs=[]
        for b in self.blocks:
            for f in b['funcs']:
                f['text']=self.sl(f['nodeStart'],f['end']); f['full']=self.sl(f['start'],f['end']); self.funcs.append(f)
        self.count=collections.Counter(f['name'] for f in self.funcs)
    def sl(self,a,b): return self.u[2*a:2*b].decode('utf-16-le')
    def get(self,name):
        c=[f for f in self.funcs if f['name']==name]; return c[0] if len(c)==1 else None
    def remove(self, ranges):
        """Cut out [start,end) ranges (UTF-16 offsets), keeping the rest."""
        out=bytearray(); pos=0
        for a,b in sorted(ranges):
            out+=self.u[pos*2:a*2]; pos=b
        out+=self.u[pos*2:]
        return out.decode('utf-16-le')
norm=lambda t:re.sub(r'\s+','',t)
