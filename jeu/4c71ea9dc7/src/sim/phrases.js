// Une phrase sèche, choisie selon la partie. La première condition vraie, de la plus grave à la plus banale.
const pick = (r, l) => l[Math.floor(r.time * 7.3) % l.length];
export function phraseFor(r) {
  if (r.slabs > 1) return 'La première plaque prévient. La deuxième facture.';
  if (r.slabs === 1) return pick(r, ['La plaque était mate. Le topo aussi l’avait dit.', 'Tu as déclenché la pente avant de déclencher l’appareil photo.']);
  if (r.touches > 40) return 'Les skis sont rentrés. Les semelles sont restées là-haut.';
  if (r.falls > 5) return pick(r, ['Beaucoup de virages, dont certains sur les skis.', 'La neige est bonne. Vérifiée avec le visage.']);
  if (!r.beforeNoon && r.empties > 6) return 'Parti comme une fusée, revenu comme un étage de fusée.';
  if (r.portage > .3) return 'Belle randonnée. Les skis ont apprécié la vue depuis le sac.';
  if (!r.beforeNoon) return pick(r, ['Andey après midi. Ce n’est pas le même topo.', 'La neige avait rendez-vous à midi. Elle, elle était à l’heure.']);
  if (r.papi < 0) return pick(r, ['Devant le papi. Il dit qu’il avait un lacet défait.', 'Tu as battu un monsieur de soixante-quatorze ans. Bravo.']);
  if (r.touches > 15) return 'Bonnes conditions, d’après le vendeur de semelles.';
  if (r.empties > 3) return 'Le cardio est monté au sommet avant toi.';
  if (r.kicks > 4 && r.kicksOK < r.kicks * .5) return 'Conversions en cours de conversion.';
  if (r.papi < 12) return pick(r, ['Battu d’un rien, par un monsieur en collant.', 'Le papi t’a attendu. Il ne le dira à personne.']);
  if (r.isBest && r.best) return 'Record battu. Le parking n’a rien remarqué.';
  if (r.papi > 90) return pick(r, ['Le papi a déjà mangé. Il t’a laissé la croûte.', 'Le papi est rentré, a dormi, et te salue.']);
  if (r.touches === 0 && r.falls === 0) return pick(r, ['Rien à signaler. C’est presque vexant.', 'Propre. On va croire que c’était facile.']);
  if (r.falls === 0) return 'Rentré avant la soupe, et avant qu’elle ne soit sur la piste.';
  return pick(r, ['Neige correcte, skieur variable.', 'Vu du parking, c’était très bien.']);
}

// Ce que dit le papi, par situation (src/sim/papi.js). Une ligne, moins de 60 signes, jamais méchant, jamais essoufflé.
export const PAPI = {
  double: ['Te range pas, je passe.', 'Tu montes, ou tu visites ?', 'Fais pas attention, je m’échauffe.', 'Y a pas, c’est joli, à cette vitesse.', 'Bouge pas, je te fais la trace.', 'Salut. Faut y aller, la neige attend pas.'],
  redouble: ['Rebonjour.', 'Je t’avais laissé un peu d’avance.', 'Fallait pas t’arrêter au buffet.'],
  rattrape: ['Ah, tu suis. Bon. J’arrête de flâner.', 'Tu me marches sur les peaux, là.', 'T’es là ? Alors je mets la deuxième.', 'Souffle moins fort, tu réchauffes la neige.', 'Pas mal, pour quelqu’un d’en bas.', 'Je t’attendais. Enfin, pas longtemps.', 'Si tu colles autant, prends une corde.'],
  devant: ['Vas-y, vas-y. Je ramasserai les morceaux.', 'Tu connais le chemin ? Moi, oui.', 'À ton âge, moi aussi je partais trop vite.', 'File. Je garde la trace au chaud.', 'C’est plus raide par là. Je dis ça, je dis rien.', 'Devant, c’est bien. Faut y rester.', 'Profite. Je relace, et j’arrive.', 'Tu traces ? Volontiers. J’avais plus de mine.'],
  pied: ['Les skis, ça se met aux pieds, d’habitude.', 'À pied, c’est bien aussi. C’est long.', 'Tu portes les skis ? Ils ont mal quelque part ?', 'J’ai connu un gars qui marchait. Il marche encore.'],
  souffle: ['Respire. C’est gratuit.', 'Moi, je parle en montant. C’est à ça qu’on voit.', 'Va doucement, t’arriveras plus vite.', 'T’es parti comme un monchu.'],
  brouillard: ['On y voit rien. De toute façon, je regarde pas.', 'Suis les piquets. Ou suis-moi, c’est pareil.', 'J’ai perdu un chien ici. Il est rentré avant moi.', 'Le brouillard, c’est juste un nuage fatigué.'],
  conversion: ['Ta conversion, elle a pas la foi.', 'Talon, pivot, on pose. Comme au bal.', 'J’ai connu des portes de grange plus souples.'],
  glisse: ['Plus à plat, la trace. C’est pas une échelle.', 'Tu recules, là. C’est exprès ?', 'Moins raide, ça colle. Plus raide, ça descend.'],
  chute: ['T’as trouvé la neige ?', 'Débaroule pas jusqu’en bas, y a un portail.', 'C’était quoi, ça ? Un télémark ?', 'Beau trou. Tu reboucheras.'],
  caillou: ['Le caillou, il y était déjà hier.', 'Tes semelles, je les entends d’ici.'],
  plaque: ['Je t’avais fait une trace. À côté.', 'Quand je contourne, c’est pas pour la vue.'],
  attente: ['J’ai eu le temps de finir le thermos.', 'Prends ton temps. La neige, elle, le prend pas.', 'Midi, c’est midi.', 'J’attends pas. Je regarde le paysage.'],
  sommet: ['Le Mont-Blanc, il bouge pas. La neige, si. Allez.', 'Bon. On a vu. On descend.', 'C’est beau. C’est surtout en train de fondre.', 'On plonge. Tu fermeras la porte.'],
  descente: ['Regarde les genoux. Enfin, les miens.', 'Passe où je passe, et crie pas.', 'À gauche, à droite. C’est pas sorcier.', 'Ça ramollit. Traîne pas.'],
  croise: ['Tu montes encore ? Je t’ai gardé un peu de neige.', 'Reviens demain, on ouvre plus tôt.'],
  bavard: ['À dix heures, c’est de la soupe.', 'Le collant, c’est pour l’aérodynamisme.', 'Soixante ans que je la monte. Elle grandit pas.', 'C’est pas raide. C’est toi qui penches.', 'La peuf, c’était mardi.'],
};
