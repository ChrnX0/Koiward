// Ponte entre a planilha "Ações: fontes e acompanhamento" e o vigia na Cloudflare.
// Cole este arquivo em Extensões > Apps Script, dentro da própria planilha.
//
// Antes de usar, guarde dois valores em Configurações do projeto > Propriedades do script:
//   PONTE_URL   = endereço do vigia, por exemplo https://vigia-acoes.SEU-SUBDOMINIO.workers.dev
//   PONTE_CHAVE = a mesma chave secreta que você guardou no vigia como PONTE_CHAVE
// Assim a chave não fica escrita no código.

function config_() {
  const p = PropertiesService.getScriptProperties();
  const url = p.getProperty('PONTE_URL');
  const chave = p.getProperty('PONTE_CHAVE');
  if (!url || !chave) throw new Error('Falta PONTE_URL ou PONTE_CHAVE nas propriedades do script.');
  return { url: url.replace(/\/+$/, ''), chave: chave, props: p };
}

// Menu "Vigia" na planilha
function onOpen() {
  SpreadsheetApp.getUi().createMenu('Vigia')
    .addItem('Buscar alertas agora', 'puxarAlertas')
    .addItem('Enviar gatilhos da aba Ativos', 'enviarGatilhos')
    .addSeparator()
    .addItem('Ligar a busca a cada 5 minutos', 'instalar')
    .addToUi();
}

// Cria o gatilho de tempo que busca os alertas a cada 5 minutos
function instalar() {
  ScriptApp.getProjectTriggers()
    .filter(function (t) { return t.getHandlerFunction() === 'puxarAlertas'; })
    .forEach(function (t) { ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('puxarAlertas').timeBased().everyMinutes(5).create();
  puxarAlertas();
}

// Busca no vigia os alertas novos e o estado das conexões
function puxarAlertas() {
  const c = config_();
  const desde = Number(c.props.getProperty('ULTIMO_ALERTA') || 0);
  const resp = UrlFetchApp.fetch(c.url + '/ponte/alertas?desde=' + desde, {
    headers: { 'x-ponte-chave': c.chave },
    muteHttpExceptions: true,
  });
  if (resp.getResponseCode() !== 200) throw new Error('O vigia respondeu ' + resp.getResponseCode() + ': ' + resp.getContentText());
  const dados = JSON.parse(resp.getContentText());
  const planilha = SpreadsheetApp.getActive();

  // Aba Alertas: uma linha por alerta novo
  const aba = planilha.getSheetByName('Alertas');
  if (aba.getRange('G1').getValue() !== 'Texto') aba.getRange('G1').setValue('Texto').setFontWeight('bold');
  if (dados.alertas.length) {
    const linhas = dados.alertas.map(function (a) {
      return [new Date(a.ts).toISOString(), a.ticker || '', a.regra || '', a.preco == null ? '' : a.preco,
        a.limite == null ? '' : a.limite, 'vigia', a.texto];
    });
    aba.getRange(aba.getLastRow() + 1, 1, linhas.length, 7).setValues(linhas);
    c.props.setProperty('ULTIMO_ALERTA', String(dados.alertas[dados.alertas.length - 1].id));
  }

  // Aba Status: estado agora e porcentagens das últimas 24 horas
  const status = planilha.getSheetByName('Status') || planilha.insertSheet('Status');
  const linhas = [['Conexão', 'Estado agora', 'Estado nas últimas 24 h', 'Minutos', '%']];
  Object.keys(dados.conexoes).forEach(function (feed) {
    const estados = dados.estatisticas_dia[feed] || {};
    const nomes = Object.keys(estados);
    if (!nomes.length) linhas.push([feed, dados.conexoes[feed], '', '', '']);
    nomes.forEach(function (e) {
      linhas.push([feed, dados.conexoes[feed], e, estados[e].minutos, estados[e].porcentagem]);
    });
  });
  status.clearContents();
  status.getRange(1, 1, linhas.length, 5).setValues(linhas);
  status.getRange('G1').setValue('Atualizado em (UTC)');
  status.getRange('G2').setValue(new Date().toISOString());
}

// Lê a aba Ativos e manda os gatilhos de EUA e Cripto para o vigia.
// Atenção: substitui os gatilhos que estão no vigia, inclusive os editados no painel.
function enviarGatilhos() {
  const c = config_();
  const aba = SpreadsheetApp.getActive().getSheetByName('Ativos');
  const ultima = aba.getLastRow();
  if (ultima < 3) throw new Error('A aba Ativos está vazia.');
  const valores = aba.getRange(3, 1, ultima - 2, 9).getValues();
  const lista = valores
    .filter(function (l) { return String(l[0]).trim() && (l[1] === 'EUA' || l[1] === 'Cripto'); })
    .map(function (l) { return { ticker: String(l[0]).trim(), mercado: l[1], acima: l[6], abaixo: l[7] }; });
  const resp = UrlFetchApp.fetch(c.url + '/ponte/gatilhos', {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-ponte-chave': c.chave },
    payload: JSON.stringify(lista),
    muteHttpExceptions: true,
  });
  const texto = resp.getContentText();
  if (resp.getResponseCode() !== 200) throw new Error('O vigia recusou: ' + texto);
  SpreadsheetApp.getActive().toast('Gatilhos enviados: ' + JSON.parse(texto).total + '. Ações da B3 ficam de fora do tempo real.');
}
