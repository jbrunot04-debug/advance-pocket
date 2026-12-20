# AdvancePocket — émulateur GBA pour iPhone

Émulateur **Game Boy Advance** (ainsi que Game Boy et Game Boy Color) qui s'installe
sur l'écran d'accueil de l'iPhone, sans App Store ni AltStore, et fonctionne hors ligne.
Le cœur est **mGBA**, l'émulateur GBA le plus fidèle, compilé en WebAssembly.

## Fonctions réunies

| Fonction | Inspirée de |
|---|---|
| Cœur mGBA, très haute compatibilité, GB/GBC inclus | mGBA |
| Bibliothèque avec jaquettes automatiques, recherche, favoris, temps de jeu | Delta |
| Reprise automatique exactement où vous en étiez | Delta / gbajs3 |
| 8 emplacements d'état avec miniatures + sauvegarde/chargement rapide | Delta / RetroArch |
| « Annuler » après un chargement d'état (emplacement de secours) | mGBA / RetroArch |
| Avance rapide ×2 à ×16 (bascule ou maintien), ralenti ×½ | Delta / Pizza Boy |
| Rembobinage en maintenant ⏪ | RetroArch / mGBA |
| Codes de triche GameShark / Action Replay / CodeBreaker (détection auto), import .cheats | mGBA / Delta |
| Patchs IPS / UPS / BPS (hacks ROM, traductions) appliqués au lancement | RetroArch |
| 28 shaders : correction des couleurs GBA, grille LCD, xBR, scanlines… | mGBA / RetroArch |
| Manette tactile multi-touch : glisser d'un bouton à l'autre, diagonales, A+B d'un pouce | Delta |
| Disposition des boutons éditable (déplacer, redimensionner, masquer), portrait et paysage | RetroArch / Pizza Boy |
| Thèmes, opacité, taille, retour haptique, boutons turbo | Delta / Pizza Boy |
| Manettes MFi / Xbox / PlayStation, clavier | Delta |
| Import/export .sav, export d'états, sauvegarde complète .zip vers Fichiers/iCloud | Delta |
| Son même avec le bouton silencieux (iOS 17+) | — |
| Catalogue de jeux homebrew libres + import depuis un lien | Delta / Pizza Boy |

## Installation sur iPhone

L'app doit être servie en **HTTPS** depuis un hébergement statique. Le plus simple est GitHub Pages (gratuit) :

1. Créez un dépôt GitHub et envoyez-y **le contenu** de ce dossier (`index.html` à la racine).
2. Dans le dépôt : **Settings → Pages → Source : Deploy from a branch**, branche `main`, dossier `/ (root)`.
3. Après une minute, ouvrez `https://<votre-nom>.github.io/<dépôt>/` dans **Safari** sur l'iPhone.
4. Touchez **Partager → « Sur l'écran d'accueil »**. Lancez ensuite l'app depuis l'icône.

Autres hébergeurs : Netlify, Cloudflare Pages, Vercel… Le fichier `_headers` y active
directement l'isolation cross-origin. Sur GitHub Pages, c'est `sw.js` qui l'ajoute
(la page se recharge une seule fois au tout premier lancement).

Configuration requise : iOS/iPadOS 16.4 ou plus récent conseillé (15.2 minimum).

## Utilisation

- **＋ Ajouter** : choisissez vos fichiers `.gba`, `.gb`, `.gbc`, `.zip` ou `.7z` (app Fichiers, iCloud Drive…).
  Les `.sav` et patchs `.ips/.ups/.bps` portant le même nom qu'un jeu lui sont associés automatiquement.
- **🛍 Catalogue** : jeux homebrew gratuits dont la licence autorise la diffusion (µCity Advance,
  Skyland, Blind Jump, µCity, Tobu Tobu Girl, Libbet). « Télécharger » ouvre la page officielle ;
  importez ensuite le fichier avec « ＋ Ajouter ». Vous pouvez aussi coller un lien direct vers une ROM
  (fonctionne si le site autorise le téléchargement depuis une autre page, via CORS).
  Pour ajouter un jeu au catalogue, modifiez `js/catalogue.js`.
- **⋯ sur un jeu** : renommer, favori, triches, importer/exporter la sauvegarde, patch, supprimer.
- **En jeu** : ☰ ouvre le menu (états, vitesse, triches, capture, disposition, réglages, quitter).
  ⏪ maintenu = rembobiner, ⏩ = avance rapide, ⤓ / ⤒ = sauvegarde / chargement rapide.
- **Manette physique** : B = bas, A = droite, L1/L2 = L, R1/R2 = R, X/□ = rembobiner,
  Y/△ = avance rapide, bouton Home = menu. La manette tactile se masque dès qu'on l'utilise.
- **Clavier** : flèches, X = A, Z = B, A = L, S = R, Entrée = Start, Retour arrière = Select, Échap = menu.

### Sauvegardes

Tout est stocké localement sur l'iPhone (IndexedDB). Safari peut effacer les données d'un site
qu'on n'ouvre plus pendant longtemps : utilisez régulièrement
**Réglages → Données → Exporter vers Fichiers / iCloud Drive**.

## Mentions légales

Aucun jeu ni BIOS n'est fourni (le BIOS n'est pas nécessaire : mGBA l'émule). Utilisez uniquement
des copies de jeux que vous possédez. Le cœur mGBA est sous licence MPL 2.0 (voir `core/LICENCE-mGBA.txt`).

## Structure

```
index.html, manifest.webmanifest, sw.js   page, manifeste PWA, service worker (hors ligne + isolation)
css/app.css                               styles
js/app.js                                 application (bibliothèque, partie, menus, réglages)
js/controls.js                            manette tactile, éditeur de disposition, manettes physiques
js/storage.js                             réglages, métadonnées, triches (localStorage)
js/catalogue.js                           catalogue de jeux homebrew libres
js/icones.js                              jeu d'icônes SVG unifié
js/zip.js                                 lecture/écriture ZIP pour la sauvegarde complète
js/ui.js                                  panneaux, toasts, haptique, partage de fichiers
core/                                     mGBA WebAssembly
```

## Tester en local

```bash
python3 -m http.server 8000   # puis http://localhost:8000
```
(`localhost` est considéré comme sécurisé : le service worker y fonctionne.)
