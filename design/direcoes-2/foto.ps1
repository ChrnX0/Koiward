# Tira a foto da página das 3 direções com o Edge sem janela, usando o perfil separado de fotos.
param([string]$saida = "lado-a-lado.png", [string]$tam = "1340,1160")
$e = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
$d = 'C:\vigia-acoes\design\direcoes-2'
& $e --headless=new --disable-gpu --hide-scrollbars --no-first-run --allow-file-access-from-files --user-data-dir=C:\vigia-acoes\prototipo\edge-perfil-fotos --virtual-time-budget=8000 "--window-size=$tam" "--screenshot=$d\$saida" "file:///C:/vigia-acoes/design/direcoes-2/index.html" 2>$null
Start-Sleep 5
(Get-FileHash "$d\index.html").Hash
(Get-Item "$d\$saida").Length
