// AdvancePocket — réglages et métadonnées de la bibliothèque (localStorage)

const CLE_REGLAGES = 'ap.reglages.v1';
const CLE_BIBLIOTHEQUE = 'ap.bibliotheque.v1';
const CLE_TRICHES = 'ap.triches.v1';

export const REGLAGES_PAR_DEFAUT = {
  // Audio
  volume: 1,            // 0 → 2 (0 % → 200 %)
  muet: false,
  // Vitesse
  multiplicateurAvance: 3,
  modeAvance: 'bascule', // 'bascule' | 'maintien'
  rembobinage: true,
  capaciteRembobinage: 600,
  intervalleRembobinage: 1,
  // Sauvegarde
  sauvegardeAuto: true,
  intervalleSauvegardeAuto: 30,
  reprendreAuto: true,
  // Vidéo
  filtre: 'pixel',      // 'pixel' | 'lisse'
  shader: '',           // chemin d'un shader mGBA, '' = aucun
  echelleEntiere: false,
  afficherFps: false,
  sautImages: 0,
  echelleHauteResolution: 1,
  // Manette tactile
  opaciteManette: 0.55,
  tailleManette: 1,
  vibrations: true,
  theme: 'indigo',
  afficherTurbo: false,
  afficherSauvegardeRapide: true,
  directionsOpposees: false,
  dispositions: { portrait: {}, paysage: {} },
};

function lireJSON(cle, defaut) {
  try {
    const brut = localStorage.getItem(cle);
    return brut ? JSON.parse(brut) : defaut;
  } catch (e) {
    console.warn('Lecture impossible', cle, e);
    return defaut;
  }
}

function ecrireJSON(cle, valeur) {
  try {
    localStorage.setItem(cle, JSON.stringify(valeur));
  } catch (e) {
    console.warn('Écriture impossible', cle, e);
  }
}

// ---------- Réglages ----------
let reglages = { ...REGLAGES_PAR_DEFAUT, ...lireJSON(CLE_REGLAGES, {}) };
reglages.dispositions = { portrait: {}, paysage: {}, ...(reglages.dispositions || {}) };
const ecouteurs = new Set();

export const Reglages = {
  get: (cle) => reglages[cle],
  tous: () => reglages,
  set(cle, valeur) {
    reglages[cle] = valeur;
    ecrireJSON(CLE_REGLAGES, reglages);
    ecouteurs.forEach((f) => f(cle, valeur));
  },
  reinitialiser() {
    reglages = JSON.parse(JSON.stringify(REGLAGES_PAR_DEFAUT));
    ecrireJSON(CLE_REGLAGES, reglages);
    ecouteurs.forEach((f) => f('*'));
  },
  ecouter(f) { ecouteurs.add(f); return () => ecouteurs.delete(f); },
  exporter: () => reglages,
  importer(obj) {
    reglages = { ...REGLAGES_PAR_DEFAUT, ...obj };
    ecrireJSON(CLE_REGLAGES, reglages);
    ecouteurs.forEach((f) => f('*'));
  },
};

// ---------- Bibliothèque (métadonnées des jeux) ----------
let bibliotheque = lireJSON(CLE_BIBLIOTHEQUE, {});

export const Bibliotheque = {
  tous: () => bibliotheque,
  get: (fichier) => bibliotheque[fichier],
  maj(fichier, champs) {
    bibliotheque[fichier] = { ...(bibliotheque[fichier] || {}), ...champs };
    ecrireJSON(CLE_BIBLIOTHEQUE, bibliotheque);
  },
  supprimer(fichier) {
    delete bibliotheque[fichier];
    ecrireJSON(CLE_BIBLIOTHEQUE, bibliotheque);
  },
  importer(obj) {
    bibliotheque = { ...bibliotheque, ...obj };
    ecrireJSON(CLE_BIBLIOTHEQUE, bibliotheque);
  },
};

// ---------- Codes de triche (par jeu, nom de base) ----------
let triches = lireJSON(CLE_TRICHES, {});

export const Triches = {
  liste: (base) => triches[base] || [],
  definir(base, liste) {
    triches[base] = liste;
    ecrireJSON(CLE_TRICHES, triches);
  },
  tous: () => triches,
  importer(obj) {
    triches = { ...triches, ...obj };
    ecrireJSON(CLE_TRICHES, triches);
  },
};
