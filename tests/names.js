const acorn=require('/tmp/ac/node_modules/acorn');const fs=require('fs');
// all top-level declared names across every inline script and local script file of a page
const [,,page,dir]=process.argv;const html=fs.readFileSync(dir+'/'+page,'utf8');
const srcs=[];const re=/<script([^>]*)>/g;let m;
while((m=re.exec(html))){const a=m[1];const sm=a.match(/\bsrc="([^"]+)"/);
  if(sm){ if(!sm[1].startsWith('http')) srcs.push(fs.readFileSync(dir+'/'+sm[1],'utf8')); }
  else{const e=html.indexOf('</script>',m.index);srcs.push(html.slice(m.index+m[0].length,e));}}
const out={fn:[],v:[]};
for(const c of srcs){const ast=acorn.parse(c,{ecmaVersion:'latest',allowReturnOutsideFunction:true});
 for(const n of ast.body){ if(n.type==='FunctionDeclaration')out.fn.push(n.id.name);
  else if(n.type==='VariableDeclaration')for(const d of n.declarations){const f=x=>x.type==='Identifier'?[x.name]:x.type==='ObjectPattern'?x.properties.flatMap(p=>f(p.value||p.argument)):x.type==='ArrayPattern'?x.elements.filter(Boolean).flatMap(f):[];out.v.push(...f(d.id));}}}
const dup=a=>a.filter((x,i)=>a.indexOf(x)!==i);
console.log(JSON.stringify({fn:out.fn.sort(),v:out.v.sort(),dupFn:dup(out.fn),dupV:dup(out.v)}));
