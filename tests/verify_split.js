const acorn=require('/tmp/ac/node_modules/acorn');const fs=require('fs');
const [,,orig,list,dir]=process.argv;
const html=fs.readFileSync(orig,'utf8');const re=/<script(?![^>]*\bsrc\b)[^>]*>/g;let m,best=null;
while((m=re.exec(html))){const s=m.index+m[0].length,e=html.indexOf('</script>',s);if(!best||e-s>best.e-best.s)best={s,e};}
const code=html.slice(best.s,best.e);
const nodes=c=>acorn.parse(c,{ecmaVersion:'latest',allowReturnOutsideFunction:true}).body.map(n=>({t:n.type,x:c.slice(n.start,n.end)}));
const o=nodes(code);const oF=o.filter(n=>n.t==='FunctionDeclaration').map(n=>n.x).sort();const oS=o.filter(n=>n.t!=='FunctionDeclaration').map(n=>n.x);
const names=fs.readFileSync(list,'utf8').split('\n');let nF=[],nS=[];
for(const n of names){const c=fs.readFileSync(dir+'/'+n,'utf8');const b=nodes(c);for(const x of b)(x.t==='FunctionDeclaration'?nF:nS).push(x.x);}
nF.sort();
console.log('functions identical:',JSON.stringify(oF)===JSON.stringify(nF),oF.length,'| start-up statements identical and in order:',JSON.stringify(oS)===JSON.stringify(nS),oS.length);
// all functions come before all start-up statements in file order
let seenStart=false,bad=false;for(const n of names){const b=nodes(fs.readFileSync(dir+'/'+n,'utf8'));for(const x of b){if(x.t!=='FunctionDeclaration')seenStart=true;else if(seenStart)bad=true;}}
console.log('functions all load before start-up code:',!bad);
