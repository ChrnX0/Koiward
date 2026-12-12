// Ajustes depois da primeira foto: números em Geist com algarismos tabulares, tela Hoje mais curta, gráfico mais baixo.
const fs=require('fs');const p='C:/vigia-acoes/design/unslop/index.html';let s=fs.readFileSync(p,'utf8');
const R=[['.m{font-family:var(--mono);font-variant-numeric:tabular-nums;letter-spacing:0}','.m{font-variant-numeric:tabular-nums}'],
['.chart{position:relative;margin-top:16px;height:120px}','.chart{position:relative;margin-top:12px;height:104px}'],
['.lbl{font-size:13px;color:var(--mut);padding:24px 20px 8px}','.lbl{font-size:13px;color:var(--mut);padding:16px 20px 8px}'],
['.ask{margin:20px 16px 0;','.ask{margin:16px 16px 0;'],
['.it{display:flex;align-items:center;gap:12px;height:56px;','.it{display:flex;align-items:center;gap:12px;height:52px;'],
['.chart .tag{position:absolute;left:308px;','.chart .tag{position:absolute;left:312px;'],
['.edge{position:absolute;left:0;right:0;bottom:0;height:112px;','.edge{position:absolute;left:0;right:0;bottom:0;height:96px;'],
['<svg class="ln" id="ln" width="300" height="104" viewBox="0 0 300 104"></svg>','<svg class="ln" id="ln" width="300" height="88" viewBox="0 0 300 88"></svg>'],
['<div class="list" style="margin-top:16px">\n  <div class="it"><span class="tile">PE</span>','<div class="list" style="margin-top:8px">\n  <div class="it"><span class="tile">PE</span>'],
['A <span class="m">R$ 37,42</span> cada','A R$ 37,42 cada'],
['const cw=300,ch=104,','const cw=300,ch=88,']];
for(const [a,b] of R){const n=s.split(a).length-1;if(n!==1)throw new Error('trecho achado '+n+' vezes: '+a);s=s.replace(a,b);}
fs.writeFileSync(p,s);console.log('ok');
