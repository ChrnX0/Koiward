from lib import P
p=P('completo.html')
# Botões de período no gráfico do ativo (1D, 1S, 1M, 6M, 1A) estavam sem efeito. Agora trocam o gráfico.
p.rep("per:'6M',ctab:","per:'6M',aper:'6M',ctab:")
p.rep("const raw=series(t.length*97+(a.p|0),a.w/9000,a.s/70,130),d=raw.map(v=>v/raw.at(-1)*a.p);",
 "const AP={'1D':[1,['10h','13h','agora']],'1S':[7,['seg','qua','hoje']],'1M':[30,['há 4 sem','há 2 sem','hoje']],'6M':[182,['jun','set','hoje']],'1A':[365,['dez','jun','hoje']]},ap=AP[ST.aper]?ST.aper:'6M';\n const raw=ap==='1D'?series(t.length*31+7,a.d/7800,a.s/260,78):series(t.length*97+(a.p|0),a.w/9000,a.s/70,260).slice(-({'1S':5,'1M':22,'6M':130,'1A':260}[ap])),d=raw.map(v=>v/raw.at(-1)*a.p);")
p.rep("${['1D','1S','1M','6M','1A'].map(p=>`<button aria-pressed=\"${p==='6M'}\">${p}</button>`).join('')}",
 "${['1D','1S','1M','6M','1A'].map(p=>`<button aria-pressed=\"${p===ap}\" data-aper=\"${p}\">${p}</button>`).join('')}")
p.rep("marks:notaMarks(t,d.length),","marks:notaMarks(t,d.length,AP[ap][0]),")
p.rep("x:['jun','set','hoje'],live:ST.state==='normal'&&a.m!=='B3'","x:AP[ap][1],live:ST.state==='normal'&&a.m!=='B3'")
p.rep("function notaMarks(t,n){return notasOrd(t).map((x,k)=>({k:k+1,i:n-1-Math.round(Math.max(0,diasAtras(x.d))*(n-1)/182),t:x.t})).filter(m=>m.i>=0)}",
 "function notaMarks(t,n,span=182){return notasOrd(t).map((x,k)=>({k:k+1,i:n-1-Math.round(Math.max(0,diasAtras(x.d))*(n-1)/span),t:x.t})).filter(m=>m.i>=0)}")
p.rep(" if(d.per){ST.per=d.per;render()}"," if(d.per){ST.per=d.per;render()}\n if(d.aper){ST.aper=d.aper;render()}")
p.save('completo.html')
