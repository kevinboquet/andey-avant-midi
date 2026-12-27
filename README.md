# Andey avant midi

Un jeu de ski de rando en 3D, dans le navigateur. On monte à la Pointe d’Andey (1877 m, Haute-Savoie), du parking des Chavannes à la Vierge du sommet, pendant que le redoux fait fondre la neige, puis on redescend sur ce qu’il en reste.

**Jouer : https://kevinboquet.github.io/andey-avant-midi/**

Il faut un navigateur récent, sur ordinateur ou sur téléphone. Sur téléphone, on joue à l’horizontale. Le premier chargement pèse environ 7 Mo.

## Commandes

| | Clavier | Au doigt |
|---|---|---|
| Tourner | ← → | pouce gauche |
| Accélérer | ↑ | pouce droit, « Accélérer » |
| Souffler, ou freiner à la descente | ↓ | pouce droit, « Souffler » ou « Freiner » |
| Conversion à la montée, saut à la descente | Espace | « Conversion » ou « Sauter » |
| Déchausser, rechausser | E | « Déchausser » ou « Rechausser » |
| Recommencer | R | appui tenu sur « Recommencer » |
| Au sommet, le coup de génépi | O ou N | « Oui » ou « Non » |
| Film de la partie | F | « Film » |
| Couper le son | M | « Son » |
| Masquer les commandes | H | |

ZQSD remplace les flèches. Pour une conversion, tenir la touche, puis relâcher quand le trait passe dans la zone jaune.

Le film dure une minute et enchaîne les meilleurs moments de la partie. On peut l’enregistrer en MP4.

## Chez soi

La page a besoin d’un serveur, même tout simple. Dans ce dossier :

    python3 -m http.server 8000

Puis ouvrir http://localhost:8000.

Le jeu n’envoie rien : ni compte, ni statistiques, ni fichier pris sur un autre site. Le meilleur temps et les réglages restent dans le navigateur.

## Relief et bibliothèque

Relief : © IGN, LiDAR HD et RGE ALTI®, téléchargés le 26 décembre 2026, [Licence Ouverte Etalab 2.0](https://www.etalab.gouv.fr/licence-ouverte-open-licence/). Hors de France : SRTM (NASA/NGA). Le relief est réduit à 30 % dans les trois dimensions, donc les pentes sont exactes. Une seule retouche : un trou creusé sous le sommet, à 1855 m.

Itinéraire : la voie normale du versant est, d’après la trace de randonnée à ski publiée par l’IGN et le topo n° 421 de Skitour. Elle s’en écarte de 10 m au plus, au petit ressaut de 1720 m. Chalets : places et orientations de la BD TOPO® de l’IGN, teinte des toits lue sur la BD ORTHO®. Ils sont agrandis, parfois écartés de la trace ou de la route, et il en manque. Leur façade est imaginée. Routes : la D186A, que la trace traverse aux Nants, et la route des Chavannes, d’après la BD TOPO®, élargies.

Rendu 3D : [three.js](https://threejs.org/), licence MIT. Détails dans [LICENCES.md](LICENCES.md).

Code généré avec l’aide de Claude (Anthropic).
