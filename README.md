# Music — Instrumentales rap

Application web statique pour fabriquer des instrumentales rap avec des instruments virtuels synthétisés. Chaque son est généré à partir d’une fréquence et d’un rythme, sans samples audio.

## Utilisation

1. **Nouvelle instrumental** — donner un titre, choisir le tempo en BPM et jusqu’à 128 mesures.
2. **Grille rythmique** — choisir la mesure affichée, puis cliquer sur les pas pour activer ou désactiver Kick, Snare, Hi-hat, Basse, Lead et Formule. Pour la basse et le lead, choisir la note jouée par les pas actifs.
3. **Copier un pattern** — copier la mesure affichée, la coller sur une autre mesure ou appliquer son pattern à toutes les mesures. Ces outils sont disponibles dans l’éditeur et dans le lecteur live.
4. **Texte de rap** — coller le texte avec une ligne par mesure. La ligne correspondante s’affiche pendant la lecture.
5. **Plage de lecture** — dans le lecteur, choisir la mesure de début et la mesure de fin pour travailler entre deux mesures particulières. La boucle porte sur cette plage.
6. **Lecteur live** — la timeline et les fréquences sont affichées dans le canvas principal. Un second canvas présente le morceau entier en temps réel.
7. **Formules du son** — renseigner `f(t)`, `A(t)` et `Fc(t)` dans l’éditeur ou le lecteur live. Activer des pas sur la piste Formule pour déclencher la voix synthétisée. Utiliser **« Tester la formule »** dans le lecteur pour entendre une note immédiate. Les événements Formule sont surlignés en orange dans la timeline et la vue d’ensemble.
8. **Création en direct** — cliquer sur la grille du lecteur pendant la lecture pour activer ou désactiver des pas et changer les notes ou les formules. Les modifications sont prises en compte pour les prochains pas programmés.
9. **Version live** — enregistrer la version modifiée comme une nouvelle instrumental, sans écraser l’originale.
10. **Exporter en WAV** — générer un fichier audio du morceau complet depuis l’écran de lecture.

## Musique Géométrique

La page `geometry.html` est un mode séparé accessible depuis l’accueil de Music.

- Choisir un objet : sphère, cube ou tore, puis ses paramètres.
- Choisir un mapping : Espace 3D, Angle → rythme ou Rayon → timbre.
- Générer une instrumental de quatre mesures à partir des points de l’objet.
- Visualiser la projection animée de l’objet et la position de lecture.
- Sauvegarder le résultat dans « Mes géométries » avec le stockage local.
- Exporter l’instrumentale en WAV.

Les mappings associent les coordonnées ou les angles aux notes, au panoramique, au temps, à l’amplitude et au filtre. La graine rend la génération reproductible.

## Synthèse sonore

| Piste | Synthèse |
|---|---|
| Kick | Oscillateur sine avec chute de fréquence de 150 Hz à 45 Hz |
| Snare | Bruit filtré avec un corps triangulaire à 180 Hz |
| Hi-hat | Bruit passe-haut à 7000 Hz |
| Basse | Oscillateur triangulaire passe-bas à 800 Hz |
| Lead | Oscillateur carré passe-bas à 2400 Hz |
| Formule | Oscillateur sine avec filtre passe-bas, piloté par `f(t)`, `A(t)` et `Fc(t)` via AudioWorklet |

La grille contient 16 pas par mesure, correspondant à des doubles croches en 4/4.

## Formules acceptées

- Variable : `t`, temps en secondes depuis le début de la note.
- Constantes : `pi`, `e`.
- Fonctions : `sin`, `cos`, `tan`, `exp`, `log`, `ln`, `sqrt`, `abs`, `floor`, `ceil`, `round`, `pow`, `min`, `max`.
- Opérations : `+`, `-`, `*`, `/`, `^` et parenthèses.

Les expressions sont analysées par un parseur sécurisé, sans `eval`. Elles sont validées avant la lecture et l’export.

## Fichiers

- `index.html` — structure des écrans accueil, éditeur, bibliothèque et lecteur live
- `style.css` — interface sobre et responsive
- `app.js` — navigation, grilles par mesure, formules, copie de patterns, visualisations et sauvegarde
- `audio.js` — séquenceur temps réel avec plage, synthèse Web Audio et export WAV
- `formula.js` — parseur et validateur d’expressions mathématiques
- `formula-worklet.js` — génération audio des voix Formule via AudioWorklet
- `geometry.html` — page séparée Musique Géométrique
- `geometry.js` — génération des objets géométriques et mappings audio
- `geometry-app.js` — interface, lecture, sauvegarde et export de la page géométrique
- `tests/audio.test.js` — tests unitaires du moteur audio
- `tests/formula.test.js` — tests unitaires du parseur de formules
- `tests/geometry.test.js` — tests de génération géométrique

## Tests

Aucun build ni dépendance n’est nécessaire. Avec Node.js :

```bash
node --test tests/*.test.js
```

## Déploiement GitHub Pages

Le site est 100 % statique. Depuis l’interface GitHub : **Settings → Pages → Deploy from a branch → main / (root)**.

Ou avec la CLI :

```bash
gh api repos/praecursator-tech/music/pages -X POST -f "source[branch]=main" -f "source[path]=/"
```

## Limites du MVP

- La piste Formule nécessite AudioWorklet pour la lecture et l’export.
- Une seule note par piste tonale Basse ou Lead.
- Une mesure est affichée à la fois dans la grille pour garder une interface fluide jusqu’à 128 mesures.
- Les modifications live affectent les pas pas encore programmés dans l’avance audio.
- La page géométrique génère quatre mesures par instrumental.
- Sauvegarde locale uniquement, sans synchronisation en ligne.
- Export WAV stéréo 16 bits à 44100 Hz du morceau complet.
