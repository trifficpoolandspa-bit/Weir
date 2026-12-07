// node split_page.js in.html out.html outdir prefix targetKB
const acorn=require('/tmp/ac/node_modules/acorn');const fs=require('fs');const path=require('path');
const [,, inF, outF, outDir, prefix, targetKB]=process.argv;
const html=fs.readFileSync(inF,'utf8');
const re=/<script(?![^>]*\bsrc\b)[^>]*>/g;let m,best=null;
while((m=re.exec(html))){const s=m.index+m[0].length,e=html.indexOf('</script>',s);if(!best||e-s>best.e-best.s)best={ts:m.index,s,e,tagEnd:e+9};}
const code=html.slice(best.s,best.e);
if(/^\s*['"]use strict['"]/.test(code)) throw new Error('main block is strict mode; splitting would change it');
const ast=acorn.parse(code,{ecmaVersion:'latest',sourceType:'script',allowReturnOutsideFunction:true});
const starts=ast.body.map(n=>n.start), ends=ast.body.map(n=>n.end);
// a banner is a cut candidate if it sits on its own line between two top-level statements
const cands=[];const lre=/^\/\/ -{5,} (.+?) -{5,}\s*$|^\/\/ ={5,} (.+?) ={5,}\s*$/gm;let lm;
while((lm=lre.exec(code))){const pos=lm.index;
  // previous node must end before pos, next node start after pos
  let k=starts.findIndex(s=>s>=pos); if(k<=0)continue; if(ends[k-1]>pos)continue;
  // leave attached comment lines above a banner with that banner: move cut up over contiguous comment lines
  cands.push({pos,title:(lm[1]||lm[2]).replace(/\s*\(.*$/,'')});}
const target=(+targetKB)*1024;const cuts=[{pos:0,title:'start'}];
for(const c of cands){ if(c.pos-cuts[cuts.length-1].pos>=target) cuts.push(c); }
if(code.length-cuts[cuts.length-1].pos<target/3 && cuts.length>1) cuts.pop();
const slug=t=>t.split(/[:,]| - /)[0].split(/\s+/).slice(0,4).join(' ').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40);
fs.mkdirSync(outDir,{recursive:true});
const names=[];let tags='';
cuts.forEach((c,i)=>{const end=i+1<cuts.length?cuts[i+1].pos:code.length;
  const body=code.slice(c.pos,end);
  if(body.includes('</script')) throw new Error('script close inside chunk');
  const first=i===0?'start':slug(c.title);
  const n=`${prefix}-${String(i+1).padStart(2,'0')}-${i===0?'start-up-and-settings':first}.js`;
  const header=`// ${n}\n// Part ${i+1} of ${cuts.length} of ${path.basename(inF)==='app-new.html'?'the phone app':'the website'}'s code. These files load in order and share one set of names,\n// exactly as when they were a single block. Keep the order in the page and in sw.js.\n`;
  fs.writeFileSync(path.join(outDir,n),header+body);names.push(n);tags+=`<script src="${n}"></script>\n`;});
fs.writeFileSync(outF,html.slice(0,best.ts)+tags+html.slice(best.tagEnd));
console.log(names.map((n,i)=>n+' '+Math.round(fs.statSync(path.join(outDir,n)).size/1024)+'KB').join('\n'));
fs.writeFileSync(outDir+'/'+prefix+'.list',names.join('\n'));
