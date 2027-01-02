/* Leva quem abriu por http:// para https://, só quando o certificado do
   domínio já estiver valendo (antes disso o navegador mostraria um erro). */
(function () {
  if (location.protocol !== "http:" || !/(^|\.)nuvellatoucas\.com\.br$/.test(location.hostname)) return;
  var novo = "https:" + location.href.slice(5);
  fetch("https://" + location.hostname + "/robots.txt", { mode: "no-cors", cache: "no-store" })
    .then(function () { location.replace(novo); })
    .catch(function () { /* certificado ainda não saiu: segue na página */ });
})();
