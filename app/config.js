// Configuração do app Koiward (o que muda entre ambientes fica só aqui).
// Nada disto é segredo: a configuração web do Firebase é pública por natureza,
// e quem protege os dados é o Worker, que confere o login em cada pedido.
window.KOIWARD_CONFIG = {
  // Motor de dados na Cloudflare
  api: "https://api.koiward.com",
  // Firebase: preencher com o "firebaseConfig" do app web do projeto do Koiward.
  // Enquanto estiver vazio, o app abre no modo de exemplo e o botão do Google avisa.
  firebase: {
    apiKey: "AIzaSyCRtb3E411m_pDg4YjB45UDyGl8JWirmAw",
    authDomain: "koiward.firebaseapp.com",
    projectId: "koiward",
    appId: "1:103694925972:web:f0fcad721d273a3094f481",
  },
  // Versão do SDK do Firebase servido pelo Google (gstatic)
  firebaseVersao: "13.4.0",
  // Chave PÚBLICA dos avisos no celular (VAPID). A privada fica só no Worker.
  // Vazia: o app não oferece avisos no celular.
  vapidPublica: "BLramkG_y61vgd22pui9JLn76b7Fx3rJxTI0lvuYGAL20kgPdRswJtvAfymSkvWH1QykQxNTsMTlhuFyXqGHcvk",
};
