const acorn=require('/tmp/ac/node_modules/acorn');const fs=require('fs');
const html=fs.readFileSync(process.argv[2],'utf8');
const re=/<script(?![^>]*\bsrc\b)[^>]*>/g;let m,bi=0;
while((m=re.exec(html))){const s=m.index+m[0].length,e=html.indexOf('</script>',s);const code=html.slice(s,e);
 const lines=code.split('\n');let off=0;const banners=[];
 lines.forEach((l,i)=>{ if(/^\/\/ ={5,}.*={5,}\s*$/.test(l)||/^\/\/ -{5,} /.test(l)) banners.push([i+1,l.slice(0,90),off]); off+=l.length+1;});
 console.log('BLOCK',bi++,'chars',code.length,'lines',lines.length,'banners',banners.length);
 if(process.argv[3]) banners.forEach(b=>console.log(b[0],b[1]));
}
