// Configuração do app Tickwell (o que muda entre ambientes fica só aqui).
// Nada disto é segredo: a configuração web do Firebase é pública por natureza,
// e quem protege os dados é o Worker, que confere o login em cada pedido.
window.TICKWELL_CONFIG = {
  // Motor de dados na Cloudflare
  api: "https://tickwell.sofalyapp.workers.dev",
  // Firebase: preencher com o "firebaseConfig" do app web do projeto do Tickwell.
  // Enquanto estiver vazio, o app abre no modo de exemplo e o botão do Google avisa.
  firebase: {
    apiKey: "",
    authDomain: "",
    projectId: "",
    appId: "",
  },
  // Versão do SDK do Firebase servido pelo Google (gstatic)
  firebaseVersao: "13.4.0",
};
