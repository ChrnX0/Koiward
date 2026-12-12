# Tira a foto do protótipo grafite com o Edge sem janela, usando o perfil separado de fotos.
param([string]$saida = "grafite.png", [string]$tam = "440,1000")
$e = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$d = 'C:\vigia-acoes\prototipo'
& $e --headless=new --disable-gpu --hide-scrollbars --no-first-run --allow-file-access-from-files --user-data-dir=C:\vigia-acoes\prototipo\edge-perfil-fotos --virtual-time-budget=8000 "--window-size=$tam" "--screenshot=$d\$saida" "file:///C:/vigia-acoes/prototipo/grafite.html" 2>$null
Start-Sleep 6
(Get-FileHash "$d\grafite.html").Hash
(Get-Item "$d\$saida").Length
