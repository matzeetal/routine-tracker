/* Notbremse: läuft vor allen anderen Skripten. */
  // Notbremse: Ist die App nach 12 Sekunden nicht gestartet, „Neu laden“ anbieten.
  setTimeout(function () {
    var a = document.getElementById('ansicht');
    if (window.appGestartet || !a || !/Wird geladen/.test(a.textContent)) return;
    a.innerHTML = '<section class="karte"><h2>Die App startet nicht</h2><p class="hinweis">Bitte einmal neu laden. Hilft das nicht, gib Claude Bescheid.</p><button class="riesig">Neu laden</button></section>';
    a.querySelector('button').addEventListener('click', function () { location.reload(); });
  }, 12000);
