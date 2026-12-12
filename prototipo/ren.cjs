const fs=require('fs');const f=process.argv[2];let s=fs.readFileSync(f,'utf8');
s=s.replace(/Vigia de ações: protótipo/g,'Tickwell: protótipo').replace(/BRAND='Vigia'/,"BRAND='Tickwell'").replace(/<div class="brand">Vigia<\/div>/g,'<div class="brand">Tickwell</div>').replace(/Vigia sem contato/g,'Tickwell sem contato').replace(/com o vigia há/g,'com o Tickwell há').replace(/Seu vigia está montado/g,'Seu Tickwell está montado');
fs.writeFileSync(f,s);console.log((s.match(/[Vv]igia/g)||[]).length,'restantes',s.split('\n').length,'linhas');
