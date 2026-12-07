const acorn=require('/tmp/ac/node_modules/acorn');const fs=require('fs');
const html=fs.readFileSync(process.argv[2],'utf8');
const re=/<script(?![^>]*\bsrc\b)[^>]*>/g;let m,best=null;
while((m=re.exec(html))){const s=m.index+m[0].length,e=html.indexOf('</script>',s);if(!best||e-s>best.e-best.s)best={s,e};}
const code=html.slice(best.s,best.e);const ast=acorn.parse(code,{ecmaVersion:'latest',sourceType:'script',allowReturnOutsideFunction:true});
const t={};const sz={};const names={};
for(const n of ast.body){let k=n.type+(n.type==='VariableDeclaration'?':'+n.kind:'');t[k]=(t[k]||0)+1;sz[k]=(sz[k]||0)+n.end-n.start;
 if(n.type==='FunctionDeclaration'){names[n.id.name]=(names[n.id.name]||0)+1}}
console.log(t,sz,'dupFns',Object.entries(names).filter(e=>e[1]>1).map(e=>e[0]),'total',code.length);
