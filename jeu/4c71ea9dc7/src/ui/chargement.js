// Écran de chargement (#attente dans index.html). Script classique, lu avant main.js : il doit parler même là où le jeu ne peut pas démarrer, d'où une syntaxe ancienne.
//   andeyChargement.etape(texte, part) : ligne et barre (part de 0 à 1, elle ne recule jamais) ; la promesse rendue est tenue une fois l'écran peint, à attendre avant un long calcul
//   andeyChargement.lire(adresse, a, b, poids) : télécharge vers un ArrayBuffer et mène la barre de a à b au fil des octets reçus, sur un total commun de « poids » octets
//   andeyChargement.fini() : fondu vers le jeu, dès que sa première image est là   |   andeyChargement.erreur(texte, revenir) : phrase claire, bouton « Réessayer » sauf si revenir vaut false
(function () {
  var e = document.getElementById('attente'), mot = e.querySelector('p'), jauge = e.querySelector('i'), barre = e.querySelector('b'), bouton = e.querySelector('button'), sobre = /[?&](freeze|s|x)(=|&|$)/.test(location.search), force = /[?&]tactile=(.)/.exec(location.search), doigt = force ? force[1] !== '0' : !!window.matchMedia && matchMedia('(hover:none) and (pointer:coarse)').matches;   // comme core/ecran.js
  var part = 0, glisse = null, clos = false, recu = 0, garde = 0, vus = 0, guet = 0, obs = null;
  // La barre prend sa place d'un coup (un calcul long peut suivre aussitôt), puis avance encore d'un rien : ce mouvement-là vit hors du fil principal et continue pendant le calcul
  function mener(v) {
    v = Math.min(1, v); if (v <= part) return; part = v; barre.style.transform = 'scaleX(' + v + ')';
    if (barre.animate) { if (glisse) glisse.cancel(); glisse = barre.animate([{ transform: 'scaleX(' + v + ')' }, { transform: 'scaleX(' + Math.min(1, v + .06) + ')' }], { duration: 5000, easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'forwards' }); }
  }
  function peint() { return new Promise(function (ok) { var t = setTimeout(ok, 80); requestAnimationFrame(function () { setTimeout(function () { clearTimeout(t); ok(); }, 0); }); }); }
  function dire(t) { if (mot.textContent !== t) mot.textContent = t; }
  function etape(t, v) { clearTimeout(garde); if (clos) return Promise.resolve(); bouton.hidden = true; jauge.hidden = false; if (obs) { obs.disconnect(); obs = null; } if (t) dire(t); if (v) mener(v); return peint(); }
  function lire(u, a, b, poids) {
    return fetch(u).then(function (r) {
      if (!r.ok) throw new Error(u); if (!r.body || !r.body.getReader) return r.arrayBuffer(); var L = [], n = 0, f = r.body.getReader();
      return f.read().then(function suite(m) { if (!m.done) { L.push(m.value); n += m.value.length; recu += m.value.length; if (poids) mener(a + (b - a) * Math.min(1, recu / poids)); return f.read().then(suite); } var o = new Uint8Array(n), k = 0; L.forEach(function (c) { o.set(c, k); k += c.length; }); return o.buffer; });
    });
  }
  function arreter() { clos = true; clearInterval(guet); clearTimeout(garde); if (obs) obs.disconnect(); }
  function fini() {
    if (clos) return; arreter(); if (sobre) return e.remove(); mener(1); var n = doigt ? 0 : 9;   // vues de test : rien ne doit rester sur l'image. Ordinateur : l'image du jeu paraît aussitôt, seul le titre s'attarde le temps que celui du jeu se pose au même endroit
    (function f() { if (n++ < 4) return requestAnimationFrame(f); e.className = doigt ? 'parti' : 'parti net'; setTimeout(function () { e.remove(); }, doigt ? 600 : 950); })();
  }
  function erreur(t, revenir) { if (clos) return; clearTimeout(garde); dire(t || 'Le jeu n’a pas pu se charger. Vérifiez la connexion, puis réessayez.'); jauge.hidden = true; bouton.hidden = revenir === false; bouton.onclick = function () { location.reload(); }; }   // si le jeu démarre malgré tout, l'écran s'efface
  window.andeyChargement = { etape: etape, lire: lire, fini: fini, erreur: erreur };

  // Ce navigateur peut-il jouer ? Sinon la phrase reste, et la page s'arrête là : main.js ne sera pas chargé
  function jamais(t) { erreur(t, false); clos = true; e.style.zIndex = 9; if (window.stop) window.stop(); }
  var S = window.HTMLScriptElement, gl = null; try { gl = window.WebGL2RenderingContext && document.createElement('canvas').getContext('webgl2'); } catch (x) { gl = null; }
  if (!window.WebGL2RenderingContext || !window.Promise || !window.fetch || !(S && S.supports && S.supports('importmap'))) return jamais('Ce navigateur est trop ancien pour le jeu. Mettez-le à jour, puis revenez.');
  if (!gl) return jamais('Ce navigateur n’affiche pas la 3D (WebGL 2). Essayez avec un autre, ou activez l’accélération graphique dans ses réglages.');
  gl = gl.getExtension('WEBGL_lose_context'); if (gl) gl.loseContext(); gl = null;   // la carte ne garde pas ce contexte d'essai

  // Avant le premier appel de main.js, la barre compte les fichiers du jeu à mesure qu'ils arrivent
  try { obs = new PerformanceObserver(function (l) { vus += l.getEntries().length; mener(.01 + .07 * Math.min(1, vus / 20)); }); obs.observe({ type: 'resource', buffered: true }); } catch (x) { obs = null; }
  e.addEventListener('pointerdown', function (x) { x.stopPropagation(); });   // un doigt posé pendant le chargement ne lance pas la partie
  // Un fichier absent arrête tout. Une erreur de script, elle, n'est fatale que si plus rien n'avance ensuite
  addEventListener('error', function (x) { if (clos) return; var c = x.target; if (c && c.tagName === 'SCRIPT') return erreur(); if (c === window || !c) douter(); }, true);
  addEventListener('unhandledrejection', function () { if (!clos) douter(); });
  function douter() { clearTimeout(garde); garde = setTimeout(function () { erreur(); }, 10000); }
  guet = setInterval(function () { if (window.andey && window.andey.ready) fini(); }, 100);
})();
