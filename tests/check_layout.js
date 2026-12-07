// node check_layout.js <dir>   -> JSON list of problems with how the pages' script files are laid out
const fs=require('fs');const dir=process.argv[2];
let acorn;try{acorn=require(process.env.ACORN||'/tmp/ac/node_modules/acorn');}catch(e){console.log(JSON.stringify({skipped:'acorn not installed'}));process.exit(0);}
const problems=[];
for(const page of ['app.html','customer-intake.html']){
  const html=fs.readFileSync(dir+'/'+page,'utf8');const parts=[...html.matchAll(/<script src="((?:app|web)-\d+-[^"]+\.js)"/g)].map(m=>m[1]);
  const shared=html.indexOf('src="weir-shared.js"'), firstPart=html.indexOf('<script src="'+parts[0]+'"');
  if(shared<0||shared>firstPart)problems.push(page+': weir-shared.js must load before the parts');
  const startups=parts.filter(p=>/-startup/.test(p));
  if(startups.length!==1||parts[parts.length-1]!==startups[0])problems.push(page+': there must be exactly one start-up file, and it must load last ('+startups+')');
  const names=new Map();const seen=[];
  const files=['weir-shared.js',...parts];
  for(const f of files){const ast=acorn.parse(fs.readFileSync(dir+'/'+f,'utf8'),{ecmaVersion:'latest',allowReturnOutsideFunction:true});
    for(const n of ast.body){
      if(/-functions-/.test(f)&&n.type!=='FunctionDeclaration')problems.push(page+': '+f+' holds something other than functions ('+n.type+' at '+n.start+') - put it in the start-up file');
      const ids=n.type==='FunctionDeclaration'?[n.id.name]:n.type==='VariableDeclaration'?n.declarations.map(d=>d.id.name).filter(Boolean):[];
      for(const id of ids){ if(names.has(id))problems.push(page+': "'+id+'" is declared in both '+names.get(id)+' and '+f); else names.set(id,f); }
    }}
}
console.log(JSON.stringify({problems}));
