# Music — Instrumentales rap

Application web statique pour fabriquer des instrumentales rap avec des instruments virtuels synthétisés. Chaque son est généré à partir d’une fréquence et d’un rythme, sans samples audio.

## Utilisation

1. **Nouvelle instrumental** — donner un titre, choisir le tempo en BPM et le nombre de mesures.
2. **Grille rythmique** — cliquer sur les pas pour activer ou désactiver Kick, Snare, Hi-hat, Basse et Lead. Pour la basse et le lead, choisir la note jouée par les pas actifs.
3. **Texte de rap** — coller le texte avec une ligne par mesure. La ligne correspondante s’affiche pendant la lecture.
4. **Lecteur live** — lancer la lecture avec la boucle activée ou non. Le canvas affiche la timeline des pas et les fréquences audio en direct.
5. **Création en direct** — cliquer sur la grille du lecteur pendant la lecture pour activer ou désactiver des pas et changer les notes. Les modifications sont prises en compte pour les prochains pas programmés.
6. **Version live** — enregistrer la version modifiée comme une nouvelle instrumental, sans écraser l’originale.
7. **Exporter en WAV** — générer un fichier audio téléchargeable depuis l’écran de lecture.

## Synthèse sonore

| Piste | Synthèse |
|---|---|
| Kick | Oscillateur sine avec chute de fréquence de 150 Hz à 45 Hz |
| Snare | Bruit filtré avec un corps triangulaire à 180 Hz |
| Hi-hat | Bruit passe-haut à 7000 Hz |
| Basse | Oscillateur triangulaire passe-bas à 800 Hz |
| Lead | Oscillateur carré passe-bas à 2400 Hz |

La grille contient 16 pas par mesure, correspondant à des doubles croches en 4/4.

## Fichiers

- `index.html` — structure des écrans accueil, éditeur, bibliothèque et lecteur live
- `style.css` — interface sobre et responsive
- `app.js` — navigation, grilles, textes, visualisation canvas, lecture et sauvegarde
- `audio.js` — séquenceur temps réel, synthèse Web Audio, analyseur audio et export WAV
- `tests/audio.test.js` — tests unitaires du moteur audio

## Tests

Aucun build ni dépendance n’est nécessaire. Avec Node.js :

```bash
node --test tests/audio.test.js
```

## Déploiement GitHub Pages

Le site est 100 % statique. Depuis l’interface GitHub : **Settings → Pages → Deploy from a branch → main / (root)**.

Ou avec la CLI :

```bash
gh api repos/praecursator-tech/music/pages -X POST -f "source[branch]=main" -f "source[path]=/"
```

## Limites du MVP

- Une seule note par piste tonale Basse ou Lead.
- Les modifications live affectent les pas pas encore programmés dans l’avance audio.
- Sauvegarde locale uniquement, sans synchronisation en ligne.
- Export WAV stéréo 16 bits à 44100 Hz.
