// Bühne (seit v61, Mark teilt beim Jahresrückblick den Laptop-Bildschirm: „nicht die Lösung da verraten“):
// Mit der Adresse …/#praesentation zeigt die Seite statt der App nur einen schwarzen Bildschirm mit dem Knopf
// „Präsentation starten“. So steht beim Teilen des Bildschirms nie die App mit ihren Zahlen da, weder vor dem Start noch
// nach dem Ende der Präsentation. Dieses Skript läuft im Kopf der Seite, bevor irgendetwas gezeichnet wird, und setzt
// nur die Klasse; den Bildschirm selbst baut praesentation.js, die App darunter blendet style.css aus.
(function () {
  'use strict';
  if (window.location.hash === '#praesentation') document.documentElement.classList.add('buehne');
  // #praesentation in einem schon offenen Tab angehängt: Die Seite lädt dabei nicht von selbst neu, die App stünde weiter
  // da. Deshalb neu laden, dann sitzt die Klasse wieder vor dem ersten Zeichnen (Codex v61).
  window.addEventListener('hashchange', function () {
    if (window.location.hash === '#praesentation' && !document.documentElement.classList.contains('buehne')) window.location.reload();
  });
})();
