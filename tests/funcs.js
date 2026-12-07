// Lists every top-level function declaration in a page's inline scripts, with exact file offsets.
const acorn = require('/tmp/ac/node_modules/acorn');
const fs = require('fs');
const file = process.argv[2];
const html = fs.readFileSync(file, 'utf8');
const out = [];
const re = /<script(?![^>]*\bsrc\b)[^>]*>/g;
let m;
while((m = re.exec(html))){
  const start = m.index + m[0].length;
  const end = html.indexOf('</script>', start);
  const code = html.slice(start, end);
  const comments = [];
  const ast = acorn.parse(code, {ecmaVersion: 'latest', sourceType: 'script', onComment: comments, allowReturnOutsideFunction: true});
  const funcs = [];
  for(const node of ast.body){
    if(node.type !== 'FunctionDeclaration') continue;
    // contiguous comment lines straight above the function belong to it
    let s = node.start;
    for(let i = comments.length - 1; i >= 0; i--){
      const c = comments[i];
      if(c.end > s) continue;
      const between = code.slice(c.end, s);
      if(/^\s*$/.test(between) && (between.match(/\n/g) || []).length <= 1){ s = c.start; } else break;
    }
    // back to the beginning of that line
    while(s > 0 && code[s - 1] !== '\n') s--;
    funcs.push({name: node.id.name, start: start + s, end: start + node.end, nodeStart: start + node.start, async: node.async});
  }
  out.push({blockStart: start, blockEnd: end, funcs});
}
console.log(JSON.stringify(out));
