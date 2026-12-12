const fs=require('fs');const f=process.argv[2];let s=fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
const R=[
["t.replace(/\\d+$/,'').slice(0,3)","t.replace(/\\d+$/,'').slice(0,2)"],
["<div class=\"list\">${L.itens.map(t=>rowItem(t,L)).join('')}</div><button class=\"btn sm q\" data-open=\"add\"","<div class=\"list\">${L.itens.map(t=>rowItem(t,null)).join('')}</div><button class=\"btn sm q\" data-open=\"add\""],
["series(t.length*97+(a.p|0),a.d/400,a.s/60,130)","series(t.length*97+(a.p|0),a.w/1500,a.s/70,130)"],
["<span>${k}${out?` <span class=\"fora\">fora da margem</span>`:''}</span><span><b>${nf(w,0)}%</b> <span class=\"sub small\">de ${al}%</span></span>","<span>${k}</span><span style=\"text-align:right\"><b>${nf(w,0)}%</b> <span class=\"sub small\">de ${al}%</span>${out?`<span class=\"fora\" style=\"display:block\">fora da margem</span>`:''}</span>"],
["style=\"width:116px;min-height:38px;padding:6px 10px\"","style=\"width:128px;min-height:38px;padding:6px 10px;font-size:15px\""],
["<b style=\"width:62px;text-align:right\">","<b style=\"width:74px;text-align:right;white-space:nowrap\">"],
["input[type=range]{accent-color:var(--ink);width:150px}","input[type=range]{accent-color:var(--ink);width:min(150px,26vw)}"],
["</div>\n <div class=\"chartwrap\">","</div></div><div class=\"hchart\">\n <div class=\"chartwrap\">"],
["\n </div><div><div class=\"blocks","\n </div></div><div><div class=\"blocks"],
["Arrumar esta tela</button>`}</div></div></div>`;","Arrumar esta tela</button>`}</div></div>`;"],
[".homegrid{display:grid;grid-template-columns:minmax(0,1.55fr) minmax(0,1fr);gap:28px;align-items:start}\n .blocks{margin-top:0}",".homegrid{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.4fr);gap:44px;align-items:end;margin-bottom:8px}\n .homegrid .chartwrap{margin-top:0}\n .blocks{margin-top:30px;grid-template-columns:repeat(2,minmax(0,1fr));align-items:start}"],
[".frame .homegrid,.frame .g2,.frame .g3{",".frame .homegrid,.frame .blocks,.frame .g2,.frame .g3{"],
[".obmode .nav{display:none}",".obmode .nav,.obmode #live,.obmode #eye{display:none!important}"]];
let bad=0;for(const[a,b]of R){const n=s.split(a).length-1;if(n!==1){console.log('FALHOU ('+n+'x):',a.slice(0,60));bad++}else s=s.replace(a,()=>b)}
fs.writeFileSync(f,s);console.log(bad?bad+' falhas':'ok, '+R.length+' trocas');
