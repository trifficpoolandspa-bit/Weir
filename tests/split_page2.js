// node split_page2.js in.html out.html outdir prefix funcKB startKB
// Moves every top-level function (hoisted anyway) into "functions" files, and the remaining top-level
// statements, in their original order, into "start-up" files that run after them.
const acorn=require('/tmp/ac/node_modules/acorn');const fs=require('fs');const path=require('path');
const [,, inF, outF, outDir, prefix, fKB, sKB]=process.argv;
const html=fs.readFileSync(inF,'utf8');
const re=/<script(?![^>]*\bsrc\b)[^>]*>/g;let m,best=null;
while((m=re.exec(html))){const s=m.index+m[0].length,e=html.indexOf('</script>',s);if(!best||e-s>best.e-best.s)best={ts:m.index,s,e,tagEnd:e+9};}
const code=html.slice(best.s,best.e);
if(/^\s*['"]use strict['"]/.test(code)) throw new Error('strict mode block');
const comments=[];
const ast=acorn.parse(code,{ecmaVersion:'latest',sourceType:'script',allowReturnOutsideFunction:true,onComment:comments});
if(ast.body.some(n=>n.type==='ClassDeclaration')) throw new Error('class at top level (not hoisted)');
// banners -> section titles by position
const banners=[];const lre=/^\/\/ -{5,} (.+?) -{5,}\s*$|^\/\/ ={5,} (.+?) ={5,}\s*$/gm;let lm;
while((lm=lre.exec(code)))banners.push({pos:lm.index,title:(lm[1]||lm[2])});
const sectionAt=p=>{let t='start';for(const b of banners){if(b.pos<=p)t=b.title;else break;}return t;};
// attach contiguous comments above a function
function attachedStart(node){let s=node.start;
  for(let i=comments.length-1;i>=0;i--){const c=comments[i];if(c.end>s)continue;
    const between=code.slice(c.end,s);
    if(/^[ \t]*\r?\n?[ \t]*$/.test(between)&&(between.match(/\n/g)||[]).length<=1){ if(/^\/\/ [-=]{5,}/.test(code.slice(c.start,c.end))) break; s=c.start; } else break;}
  while(s>0&&code[s-1]!=='\n'&&/[ \t]/.test(code[s-1]))s--;return s;}
const funcs=[],startup=[];let pos=0;
for(const n of ast.body){
  if(n.type==='FunctionDeclaration'){const s=attachedStart(n);
    if(s>pos)startup.push(code.slice(pos,s)); funcs.push({text:code.slice(s,n.end),sec:sectionAt(n.start),name:n.id.name}); pos=n.end;}
  else{startup.push(code.slice(pos,n.end));pos=n.end;}}
startup.push(code.slice(pos));
// tidy: collapse blank-line runs left behind
const startText=startup.join('');
const slug=t=>t.split(/[:,]| - /)[0].split(/\s+/).slice(0,4).join(' ').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,40);
// function chunks: cut at the first function of a new section once the chunk is big enough
const fchunks=[];let cur=null;
for(const f of funcs){ if(!cur||(cur.size>=(+fKB)*1024&&f.sec!==cur.lastSec)){cur={sec:f.sec,items:[],size:0,lastSec:f.sec};fchunks.push(cur);} cur.items.push(f.text);cur.size+=f.text.length;cur.lastSec=f.sec;}
// start-up chunks: cut between lines at statement boundaries — recompute via parsing is costly; cut at the blank-line boundaries that parse
function splitStart(text,target){const parts=[];let from=0;
  while(text.length-from>target*1.3){let at=text.indexOf('\n\n',from+target);
    // find a cut where both halves parse
    let ok=false;while(at!==-1&&at<text.length){try{acorn.parse(text.slice(from,at),{ecmaVersion:'latest',allowReturnOutsideFunction:true});ok=true;break;}catch(e){at=text.indexOf('\n\n',at+2);}}
    if(!ok)break;parts.push(text.slice(from,at+2));from=at+2;}
  parts.push(text.slice(from));return parts;}
const schunks=splitStart(startText,(+sKB)*1024);
fs.mkdirSync(outDir,{recursive:true});
const who=path.basename(inF)==='app-new.html'?'the phone app':'the website';
const files=[];let i=0;const total=fchunks.length+schunks.length;
const put=(kind,label,body)=>{i++;const n=`${prefix}-${String(i).padStart(2,'0')}-${kind}${label?'-'+label:''}.js`;
  const header=`// ${n}\n// Part ${i} of ${total} of ${who}'s code. ${kind==='functions'?'Only functions: they are available everywhere as soon as this file loads.':'Start-up code: sets things up, using the functions from the files above.'}\n// The parts load in numbered order and share one set of names, as they did when they were a single block. Keep that order in the page and in sw.js.\n\n`;
  if(body.includes('</script'))throw new Error('script close in chunk');
  fs.writeFileSync(path.join(outDir,n),header+body);files.push(n);};
fchunks.forEach(c=>put('functions',slug(c.sec),c.items.join('\n\n')+'\n'));
schunks.forEach((c,k)=>put('startup',schunks.length>1?String(k+1):'',c));
fs.writeFileSync(outF,html.slice(0,best.ts)+files.map(n=>`<script src="${n}"></script>\n`).join('')+html.slice(best.tagEnd));
fs.writeFileSync(outDir+'/'+prefix+'.list',files.join('\n'));
console.log(files.map(n=>n+' '+Math.round(fs.statSync(path.join(outDir,n)).size/1024)+'KB').join('\n'));
console.log('functions',funcs.length,'startup chars',startText.length);
