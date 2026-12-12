from lib import P
p=P('completo.html')
# para fotos e demonstração: ?sh=lanc&t=PETR4&tp=o abre a folha já no tipo escolhido
p.rep("chrome();route();", "chrome();route();if(qs.get('sh'))setTimeout(()=>{sheet(qs.get('sh'),qs.get('t'));const b=qs.get('tp')&&document.querySelector('[data-tp=\"'+qs.get('tp')+'\"]');b&&b.click()},60);")
p.save('completo.html')
print('ok p10')
