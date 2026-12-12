from lib import P
# Ajustes vistos nas fotos v8: login sem a coluna lateral, koi da nota de queda dentro do quadro, marca do topo maior.
p=P('completo.html')
p.rep(".koimark{width:1.3em;height:1.3em;flex:none;margin-left:-.12em}",".koimark{width:1.6em;height:1.6em;flex:none;margin:-.15em 0 -.15em -.2em}")
p.rep(".crisenote{position:relative}.masc-c{float:right;width:84px;margin:-6px -6px 0 10px}",".masc-c{display:block;width:64px;margin:-2px 0 4px -6px}")
p.rep(".nologin .nav,.nologin .side,.nologin .top .ib,.nologin #live{display:none!important}",
      ".nologin .nav,.nologin .side,.nologin .top,.nologin #live{display:none!important}.nologin .app{grid-template-columns:minmax(0,1fr)!important}")
p.save('completo.html');print('ok p28')
