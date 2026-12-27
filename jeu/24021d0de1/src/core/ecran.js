// Téléphone ou ordinateur : un seul endroit le décide, tous les modules lisent ces constantes.
// ?tactile=1|0 force les commandes au doigt ; ?leger=1|0 force le rendu allégé (essais).
const Q = new URLSearchParams(globalThis.location?.search || '');
const media = (q) => !!globalThis.matchMedia?.(q).matches, choix = (k, d) => (Q.has(k) ? Q.get(k) !== '0' : d);
export const TACTILE = choix('tactile', media('(hover:none) and (pointer:coarse)'));   // un doigt, pas de souris : téléphone ou tablette
export const LEGER = choix('leger', TACTILE);                                          // carte graphique de téléphone : rendu allégé
export const portrait = () => TACTILE && innerHeight > innerWidth;                     // on ne joue qu'à l'horizontale : tenu debout, le jeu est en pause
