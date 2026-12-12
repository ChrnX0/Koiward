// Ajustes da auditoria (better-interface, audit-ai-design-slop): contraste de gráficos e texto apagado, rótulos do gráfico separados.
const fs=require('fs');const p=process.argv[2];let s=fs.readFileSync(p,'utf8');
const R=[
["document.getElementById('tc').style.top=(pc[pc.length-1][1]-9)+'px';\ndocument.getElementById('td').style.top=(pd[pd.length-1][1]-9)+'px';","const yc=pc[pc.length-1][1]-9,yd=Math.max(pd[pd.length-1][1]-9,yc+18);\ndocument.getElementById('tc').style.top=yc+'px';document.getElementById('td').style.top=yd+'px';"],
['.chart .tag{position:absolute;left:312px;','.chart .tag{position:absolute;left:310px;'],
['--sec:#a3a9b0;--mut:#80878e;','--sec:#a3a9b0;--mut:#8a9198;'],
['.top span{font:12px var(--mono);color:#80878e}','.top span{font:12px var(--mono);color:#8a9198}'],
["'#f5c542':(m>=-1.6&&m<=1.6?'#646b73':'#363b42')","'#f5c542':(m>=-1.6&&m<=1.6?'#8b929a':'#5f666e')"],
['.al .f{position:absolute;left:0;top:0;bottom:0;border-radius:3px;background:#646b73}','.al .f{position:absolute;left:0;top:0;bottom:0;border-radius:3px;background:#757c84}'],
['border-radius:4px;background:#3a4047}','border-radius:4px;background:#6a7179}'],
['<rect x="1" y="4" width="20" height="6" rx="3" fill="#3a4047"/>','<rect x="1" y="4" width="20" height="6" rx="3" fill="#6a7179"/>']];
for(const [a,b] of R){const n=s.split(a).length-1;if(n!==1)throw new Error('trecho achado '+n+' vezes: '+a);s=s.replace(a,b);}
fs.writeFileSync(p,s);console.log('ok');
