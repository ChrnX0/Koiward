param([string]$arquivo='antes',[string]$rotas='inicio,listas,carteira,dados',[string]$tamanhos='390x1700,1280x1100',[string]$extra='')
# Tira fotos do protótipo com o Edge sem janela, num perfil separado (não toca no seu Edge).
$edge='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$dir='C:\vigia-acoes\prototipo'
$perfil="$dir\edge-perfil-fotos"
foreach($r in $rotas.Split(',')){
 foreach($t in $tamanhos.Split(',')){
  $w,$h=$t.Split('x')
  $nome="$dir\fotos\$arquivo-$r-$w.png"
  New-Item -ItemType Directory -Force "$dir\fotos" | Out-Null
  $url="file:///C:/vigia-acoes/prototipo/$arquivo.html$extra#$r"
  & $edge --headless=new --disable-gpu --hide-scrollbars --no-first-run --user-data-dir=$perfil --virtual-time-budget=4000 --window-size=$w,$h --screenshot=$nome $url 2>$null | Out-Null
  Start-Sleep -Milliseconds 300
  if(Test-Path $nome){"ok $nome"}else{"FALHOU $nome"}
 }
}
