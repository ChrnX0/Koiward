from lib import P
# Ajustes vistos nas fotos v7.
p=P('completo.html')
# ?tema na URL vale junto com ?paleta e não grava por cima do tema salvo do usuário
p.rep("if(qs.get('tema'))ST.tema=qs.get('tema');","window.TEMA0=ST.tema;if(qs.get('tema')){ST.tema=qs.get('tema');window.TEMAURL=1}")
p.rep("if(qs.get('paleta')){ST.tema='dark';ST.paleta=","if(qs.get('paleta')){if(!qs.get('tema'))ST.tema='dark';ST.paleta=")
p.rep("tema:ST.tema,lang:","tema:window.TEMAURL?window.TEMA0:ST.tema,lang:")
# selo de credencial numa linha própria, acima do texto
p.rep("<p class=\"small\" style=\"margin-top:10px\">${g.sel?`<span class=\"tag live\">${ic('check')}credencial conferida</span> `:''}${g.cred}</p>",
      "${g.sel?`<div style=\"margin-top:10px\"><span class=\"tag live\">${ic('check')}credencial conferida</span></div>`:''}<p class=\"small\" style=\"margin-top:8px\">${g.cred}</p>")
# quem não tem credencial só tem aulas
p.rep("data-open=\"guru\" data-x=\"${g.id}\">Ver ideias e aulas</button>","data-open=\"guru\" data-x=\"${g.id}\">${g.sel?'Ver ideias e aulas':'Ver aulas'}</button>")
p.save('completo.html');print('ok p26')
