// AdvancePocket — application principale
// Émulateur Game Boy Advance (et GB/GBC) pour iPhone, basé sur le cœur mGBA (WebAssembly).

import mGBA from '../core/mgba.wrapper.js';
import { Reglages, Bibliotheque, Triches } from './storage.js';
import { ManetteTactile, ManettesPhysiques } from './controls.js';
import { creerZip, lireZip } from './zip.js';
import { JEUX_CATALOGUE, AUTRES_SOURCES } from './catalogue.js';
import { svgIcone, iconeExiste } from './icones.js';
import {
  el, toast, ouvrirPanneau, pousserPanneau, fermerPanneau, rafraichirPanneau, panneauOuvert,
  initialiserPanneaux, partagerFichier, choisirFichiers, tailleLisible, dateRelative, dureeLisible,
} from './ui.js';

const VERSION_APP = '1.2.0';
const EXTENSIONS_ROM = ['gba', 'gb', 'gbc', 'zip', '7z'];
const EXTENSIONS_PATCH = ['ips', 'ups', 'bps'];
const NB_EMPLACEMENTS = 8;          // emplacements de sauvegarde instantanée 1 → 8
const EMPLACEMENT_RAPIDE = 0;       // sauvegarde rapide (bouton ⤓)
const EMPLACEMENT_SECOURS = 9;      // permet d'annuler un chargement

let Module = null;
let manette = null;
let manettesPhysiques = null;

const etat = {
  jeu: null,            // nom de fichier de la ROM en cours
  base: null,           // nom sans extension
  enPause: false,
  vitesse: 1,
  avanceActive: false,
  rembobinage: false,
  debutSegment: 0,      // pour le temps de jeu
  menuOuvert: false,
  tri: 'recents',
  recherche: '',
};

const $ = (s) => document.querySelector(s);

// =====================================================================
// Utilitaires
// =====================================================================
const extension = (nom) => (nom.split('.').pop() || '').toLowerCase();
const nomDeBase = (nom) => nom.replace(/\.[^.]+$/, '');
const titreDepuisFichier = (nom) => nomDeBase(nom).replace(/\s*[([][^)\]]*[)\]]/g, '').replace(/_/g, ' ').trim() || nomDeBase(nom);

function existe(chemin) {
  try { return Module.FS.analyzePath(chemin).exists; } catch { return false; }
}

function supprimerSiExiste(chemin) {
  try { if (existe(chemin)) Module.FS.unlink(chemin); } catch (e) { console.warn('Suppression impossible', chemin, e); }
}

function lireDossier(dossier) {
  try { return Module.FS.readdir(dossier).filter((n) => n !== '.' && n !== '..'); } catch { return []; }
}

const urlsImages = new Map();
function urlImage(chemin) {
  if (!existe(chemin)) return null;
  const mtime = +Module.FS.stat(chemin).mtime;
  const cache = urlsImages.get(chemin);
  if (cache && cache.mtime === mtime) return cache.url;
  if (cache) URL.revokeObjectURL(cache.url);
  const url = URL.createObjectURL(new Blob([Module.FS.readFile(chemin)], { type: 'image/png' }));
  urlsImages.set(chemin, { url, mtime });
  return url;
}

let minuteurSynchro = null;
function planifierSynchro(delai = 1500) {
  clearTimeout(minuteurSynchro);
  minuteurSynchro = setTimeout(() => synchroniser(), delai);
}

async function synchroniser() {
  clearTimeout(minuteurSynchro);
  try { await Module?.FSSync(); } catch (e) { console.error(e); }
}

function erreur(message, e) {
  console.error(message, e);
  toast(`${message}${e?.message ? ` : ${e.message}` : ''}`, { duree: 4000 });
}

// =====================================================================
// PHASE 1 — Isolation cross-origin (nécessaire aux threads du cœur)
// =====================================================================
async function assurerIsolation() {
  if ('serviceWorker' in navigator) {
    try {
      const enregistrement = await navigator.serviceWorker.register('./sw.js');
      enregistrement.update().catch(() => {});
    } catch (e) {
      console.warn('Service worker non enregistré', e);
    }
  }
  if (window.crossOriginIsolated) {
    sessionStorage.removeItem('ap.rechargement');
    return true;
  }
  if (!('serviceWorker' in navigator) || sessionStorage.getItem('ap.rechargement')) return false;
  await navigator.serviceWorker.ready;
  sessionStorage.setItem('ap.rechargement', '1');
  location.reload();
  return new Promise(() => {});
}

// =====================================================================
// PHASE 2 — Démarrage du cœur mGBA
// =====================================================================
async function demarrerCoeur() {
  Module = await mGBA({ canvas: $('#ecran') });
  await Module.FSInit();
  Module.toggleInput(false);
  Module.addCoreCallbacks({
    saveDataUpdatedCallback: () => planifierSynchro(),
    autoSaveStateCapturedCallback: () => planifierSynchro(4000),
    coreCrashedCallback: () => {
      toast("Le cœur d'émulation a planté. Retour à la bibliothèque.", { duree: 5000 });
      quitterJeu({ sansSauvegarde: true });
    },
  });
  window.AdvancePocket = { Module, etat }; // débogage
}

function reglagesCoeur() {
  const r = Reglages.tous();
  return {
    frameSkip: r.sautImages,
    rewindEnable: r.rembobinage,
    rewindBufferCapacity: r.capaciteRembobinage,
    rewindBufferInterval: r.intervalleRembobinage,
    autoSaveStateEnable: r.sauvegardeAuto,
    autoSaveStateTimerIntervalSeconds: r.intervalleSauvegardeAuto,
    restoreAutoSaveStateOnLoad: r.reprendreAuto,
    showFpsCounter: r.afficherFps,
    allowOpposingDirections: r.directionsOpposees,
    highResolutionScale: r.echelleHauteResolution,
  };
}

function appliquerReglagesCoeur() {
  try { Module.setCoreSettings(reglagesCoeur()); } catch (e) { console.warn(e); }
  if (etat.jeu) {
    try { Module.setVolume(Reglages.get('muet') ? 0 : Reglages.get('volume')); } catch (e) { console.warn(e); }
  }
}

function appliquerShader() {
  if (!etat.jeu) return;
  try {
    const shader = Reglages.get('shader');
    if (shader) Module.loadShader(`${Module.filePaths().shaderPath}/${shader}`);
    else Module.unloadShader();
  } catch (e) { console.warn('Shader', e); }
}

function reprendreAudio() {
  try {
    const ctx = Module?.SDL2?.audioContext;
    if (ctx && ctx.state !== 'running') ctx.resume();
  } catch { /* rien */ }
}

// =====================================================================
// PHASE 3 — Bibliothèque de jeux
// =====================================================================
function listeJeux() {
  return lireDossier(Module.filePaths().gamePath).filter((n) => EXTENSIONS_ROM.includes(extension(n)));
}

function infosJeu(nom) {
  const meta = Bibliotheque.get(nom) || {};
  return {
    nom,
    base: nomDeBase(nom),
    titre: meta.titre || titreDepuisFichier(nom),
    dernierLancement: meta.dernierLancement || 0,
    ajoute: meta.ajoute || 0,
    tempsJeu: meta.tempsJeu || 0,
    favori: !!meta.favori,
    systeme: { gb: 'GB', gbc: 'GBC' }[extension(nom)] || 'GBA',
  };
}

function rendreBibliotheque() {
  const grille = $('#grille-jeux');
  const vide = $('#bibliotheque-vide');
  let jeux = listeJeux().map(infosJeu);
  const total = jeux.length;

  const recherche = etat.recherche.trim().toLowerCase();
  if (recherche) jeux = jeux.filter((j) => j.titre.toLowerCase().includes(recherche) || j.nom.toLowerCase().includes(recherche));
  if (etat.tri === 'favoris') jeux = jeux.filter((j) => j.favori);
  if (etat.tri === 'nom') jeux.sort((a, b) => a.titre.localeCompare(b.titre, 'fr'));
  else jeux.sort((a, b) => (b.dernierLancement || b.ajoute) - (a.dernierLancement || a.ajoute));

  document.querySelectorAll('.puce-tri').forEach((p) => p.classList.toggle('active', p.dataset.tri === etat.tri));
  vide.hidden = total > 0;
  $('#barre-recherche').hidden = total === 0;

  const dossierCaptures = Module.filePaths().screenshotsPath;
  grille.replaceChildren(...jeux.map((j) => {
    const couverture = urlImage(`${dossierCaptures}/${j.base}.cover.png`);
    return el('article', { class: 'carte-jeu' }, [
      el('button', { class: 'carte-jaquette', 'aria-label': `Jouer à ${j.titre}`, onclick: () => lancerJeu(j.nom) }, [
        couverture
          ? el('img', { src: couverture, alt: '' })
          : el('div', { class: 'jaquette-vide' }, [el('span', {}, j.titre.slice(0, 2).toUpperCase())]),
        el('span', { class: `badge-systeme ${j.systeme.toLowerCase()}` }, j.systeme),
        j.favori ? el('span', { class: 'badge-favori', 'aria-label': 'Favori', html: svgIcone('etoile_pleine', 16) }) : null,
      ]),
      el('div', { class: 'carte-infos' }, [
        el('div', { class: 'carte-texte' }, [
          el('div', { class: 'carte-titre' }, j.titre),
          el('div', { class: 'carte-sous-titre' }, j.dernierLancement ? `${dateRelative(j.dernierLancement)} · ${dureeLisible(j.tempsJeu)}` : 'Nouveau'),
        ]),
        el('button', { class: 'carte-options', 'aria-label': 'Options du jeu', onclick: () => ouvrirOptionsJeu(j.nom), html: svgIcone('plus_options') }),
      ]),
    ]);
  }));
  if (total && !jeux.length) grille.append(el('p', { class: 'aucun-resultat' }, 'Aucun jeu ne correspond.'));
}

async function importerFichiers(fichiers) {
  if (!fichiers.length) return;
  const jeux = listeJeux();
  const parBase = new Map(jeux.map((n) => [nomDeBase(n).toLowerCase(), n]));
  const rapport = { roms: 0, sauvegardes: 0, patchs: 0, ignores: [] };
  const P = Module.filePaths();

  for (const fichier of fichiers) {
    try {
      const ext = extension(fichier.name);
      const donnees = new Uint8Array(await fichier.arrayBuffer());
      if (EXTENSIONS_ROM.includes(ext)) {
        Module.FS.writeFile(`${P.gamePath}/${fichier.name}`, donnees);
        Bibliotheque.maj(fichier.name, { ajoute: Date.now() });
        rapport.roms++;
      } else if (ext === 'sav' || EXTENSIONS_PATCH.includes(ext)) {
        const cible = parBase.get(nomDeBase(fichier.name).toLowerCase());
        if (!cible) { rapport.ignores.push(`${fichier.name} (aucun jeu du même nom)`); continue; }
        if (ext === 'sav') {
          Module.FS.writeFile(`${P.savePath}/${nomDeBase(cible)}.sav`, donnees);
          supprimerSiExiste(`${P.autosave}/${nomDeBase(cible)}_auto.ss`);
          rapport.sauvegardes++;
        } else {
          Module.FS.writeFile(`${P.patchPath}/${nomDeBase(cible)}.${ext}`, donnees);
          rapport.patchs++;
        }
      } else {
        rapport.ignores.push(`${fichier.name} (format non pris en charge)`);
      }
    } catch (e) {
      rapport.ignores.push(`${fichier.name} (${e.message})`);
    }
  }
  await synchroniser();
  rendreBibliotheque();

  const parties = [];
  if (rapport.roms) parties.push(`${rapport.roms} jeu${rapport.roms > 1 ? 'x' : ''}`);
  if (rapport.sauvegardes) parties.push(`${rapport.sauvegardes} sauvegarde${rapport.sauvegardes > 1 ? 's' : ''}`);
  if (rapport.patchs) parties.push(`${rapport.patchs} patch${rapport.patchs > 1 ? 's' : ''}`);
  if (parties.length) toast(`Importé : ${parties.join(', ')}`);
  if (rapport.ignores.length) {
    setTimeout(() => alert(`Fichiers ignorés :\n\n${rapport.ignores.join('\n')}\n\nFormats acceptés : .gba .gb .gbc .zip .7z, ainsi que .sav et .ips/.ups/.bps portant le même nom qu'un jeu.`), 300);
  }
}

// =====================================================================
// PHASE 3 bis — Catalogue de jeux homebrew libres + import depuis un lien
// =====================================================================
function ouvrirLien(url) {
  // En mode « écran d'accueil », iOS ouvre le lien dans une vue Safari par-dessus l'app
  window.open(url, '_blank', 'noopener');
}

function pageCatalogue() {
  const installes = listeJeux();
  const cartes = JEUX_CATALOGUE.map((jeu) => {
    const fichier = installes.find((n) => jeu.motif.test(n));
    return el('article', { class: 'carte-catalogue' }, [
      el('div', { class: 'catalogue-visuel', style: { background: `linear-gradient(135deg, ${jeu.couleurs[0]}, ${jeu.couleurs[1]})` } }, [
        el('span', { class: 'catalogue-icone' }, jeu.icone),
        el('span', { class: `badge-systeme ${jeu.systeme.toLowerCase()}` }, jeu.systeme),
      ]),
      el('div', { class: 'catalogue-corps' }, [
        el('h4', {}, jeu.titre),
        el('div', { class: 'catalogue-meta' }, `${jeu.genre} · ${jeu.auteur} · ${jeu.annee}`),
        el('p', {}, jeu.description),
        el('div', { class: 'catalogue-licence' }, `Licence : ${jeu.licence}`),
        el('div', { class: 'catalogue-boutons' }, [
          fichier
            ? el('button', { class: 'primaire', onclick: () => { fermerPanneau(); lancerJeu(fichier); } }, [ico('jouer', 16), 'Jouer'])
            : el('button', { class: 'primaire', onclick: () => ouvrirLien(jeu.page) }, [ico('telecharger', 16), 'Télécharger']),
          el('button', { onclick: () => ouvrirLien(jeu.source) }, [ico('code', 16), 'Code source']),
        ]),
        fichier ? el('div', { class: 'catalogue-installe' }, [ico('coche', 14), 'Dans votre bibliothèque']) : null,
      ]),
    ]);
  });

  const champLien = el('input', {
    type: 'url', class: 'champ', placeholder: 'https://…/jeu.gba', autocapitalize: 'off', autocorrect: 'off', spellcheck: false,
  });

  return el('div', { class: 'page-catalogue' }, [
    el('p', { class: 'aide intro-catalogue' }, 'Jeux homebrew gratuits, créés par des indépendants qui autorisent leur libre distribution.'),
    el('details', { class: 'mode-emploi' }, [
      el('summary', {}, 'Comment installer un jeu du catalogue ?'),
      el('ol', {}, [
        el('li', {}, ['Touchez ', el('b', {}, 'Télécharger'), ' : la page officielle du jeu s\'ouvre.']),
        el('li', {}, ['Touchez le fichier ', el('b', {}, '.gba'), ', ', el('b', {}, '.gbc'), ', ', el('b', {}, '.gb'), ' ou ', el('b', {}, '.zip'), ' de la dernière version, puis « Télécharger ».']),
        el('li', {}, ['Revenez dans AdvancePocket, touchez ', el('b', {}, '＋ Ajouter'), ' puis choisissez le fichier dans ', el('b', {}, 'Téléchargements'), ' (app Fichiers).']),
      ]),
      el('p', {}, 'Astuce : appui long sur le fichier → « Copier le lien », puis collez-le ci-dessous pour l\'importer directement.'),
    ]),
    el('div', { class: 'grille-catalogue' }, cartes),
    el('h3', {}, 'Importer depuis un lien'),
    el('div', { class: 'groupe-lien' }, [
      champLien,
      el('button', { class: 'bouton-large primaire', onclick: () => importerDepuisLien(champLien.value) }, 'Télécharger et ajouter'),
    ]),
    el('p', { class: 'aide' }, 'Certains sites bloquent le téléchargement direct depuis une app web. Dans ce cas, téléchargez le fichier avec Safari puis utilisez « ＋ Ajouter ».'),
    el('h3', {}, "Trouver d'autres jeux"),
    el('div', { class: 'liste-actions' }, AUTRES_SOURCES.map((src) => el('button', { class: 'action', onclick: () => ouvrirLien(src.url) }, [
      el('span', { class: 'action-icone' }, ico('externe')),
      el('span', { class: 'action-texte' }, [el('strong', {}, src.titre), el('br'), el('small', { class: 'aide' }, src.description)]),
    ]))),
    el('p', { class: 'aide' }, 'Les jeux commerciaux (Pokémon, Zelda, Mario…) ne sont pas proposés : importez uniquement des copies de jeux que vous possédez.'),
  ]);
}

function nomDepuisReponse(reponse, url) {
  const disposition = reponse.headers.get('content-disposition') || '';
  const m = /filename\*?=(?:UTF-8'')?"?([^";]+)"?/i.exec(disposition);
  if (m) return decodeURIComponent(m[1]);
  try {
    const dernier = decodeURIComponent(new URL(reponse.url || url).pathname.split('/').pop());
    if (dernier) return dernier;
  } catch { /* rien */ }
  return 'jeu.gba';
}

async function importerDepuisLien(brut) {
  const url = (brut || '').trim();
  if (!/^https?:\/\//i.test(url)) return toast('Collez un lien commençant par https://');
  toast('Téléchargement…', { duree: 60000 });
  try {
    const reponse = await fetch(url, { mode: 'cors', credentials: 'omit' });
    if (!reponse.ok) throw new Error(`erreur HTTP ${reponse.status}`);
    const blob = await reponse.blob();
    let nom = nomDepuisReponse(reponse, url);
    if (!EXTENSIONS_ROM.includes(extension(nom)) && blob.size > 0) {
      // Pas d'extension reconnue : on la devine d'après l'en-tête du fichier
      const entete = new Uint8Array(await blob.slice(0, 0x150).arrayBuffer());
      const estZip = entete[0] === 0x50 && entete[1] === 0x4b;
      const estGba = entete.length > 0xb2 && entete[0xb2] === 0x96;
      const estGbc = entete.length > 0x143 && (entete[0x143] === 0x80 || entete[0x143] === 0xc0);
      nom = `${nomDeBase(nom) || 'jeu'}.${estZip ? 'zip' : estGba ? 'gba' : estGbc ? 'gbc' : 'gb'}`;
    }
    if (blob.size > 64 * 1024 * 1024) throw new Error('fichier trop volumineux pour une ROM');
    await importerFichiers([new File([blob], nom)]);
    rafraichirPanneau();
  } catch (e) {
    console.warn('Import depuis un lien', e);
    toast("Ce site n'autorise pas le téléchargement direct. Téléchargez le fichier dans Safari, puis « ＋ Ajouter ».", { duree: 6000 });
  }
}

function ouvrirOptionsJeu(nom) {
  const j = infosJeu(nom);
  const P = Module.filePaths();
  const cheminSauvegarde = `${P.savePath}/${j.base}.sav`;
  const cheminReprise = `${P.autosave}/${j.base}_auto.ss`;
  const patch = EXTENSIONS_PATCH.map((e) => `${P.patchPath}/${j.base}.${e}`).find(existe);

  const contenu = () => el('div', { class: 'liste-actions' }, [
    el('div', { class: 'infos-jeu' }, [
      el('span', {}, `${j.nom} · ${tailleLisible(Module.FS.stat(`${P.gamePath}/${nom}`).size)}`),
      el('span', {}, `Temps de jeu : ${dureeLisible(j.tempsJeu)}${patch ? ' · Patch actif' : ''}`),
    ]),
    action('jouer', 'Jouer', () => { fermerPanneau(); lancerJeu(nom); }, 'primaire'),
    action(j.favori ? 'etoile_pleine' : 'etoile', j.favori ? 'Retirer des favoris' : 'Ajouter aux favoris', () => {
      Bibliotheque.maj(nom, { favori: !j.favori }); fermerPanneau(); rendreBibliotheque();
    }),
    action('renommer', 'Renommer', () => {
      const titre = prompt('Nouveau nom du jeu :', j.titre);
      if (titre && titre.trim()) { Bibliotheque.maj(nom, { titre: titre.trim() }); fermerPanneau(); rendreBibliotheque(); }
    }),
    action('triches', 'Codes de triche', () => pousserPanneau('Codes de triche', () => pageTriches(j.base, false))),
    action('exporter', 'Exporter la sauvegarde (.sav)', () => {
      if (!existe(cheminSauvegarde)) return toast('Aucune sauvegarde pour ce jeu.');
      partagerFichier(new Blob([Module.FS.readFile(cheminSauvegarde)]), `${j.base}.sav`);
    }),
    action('importer', 'Importer une sauvegarde (.sav)', async () => {
      const [f] = await choisirFichiers();
      if (!f) return;
      if (extension(f.name) !== 'sav' && !confirm(`« ${f.name} » n'a pas l'extension .sav. L'importer quand même ?`)) return;
      if (existe(cheminSauvegarde) && !confirm('Remplacer la sauvegarde existante ?')) return;
      Module.FS.writeFile(cheminSauvegarde, new Uint8Array(await f.arrayBuffer()));
      supprimerSiExiste(cheminReprise);
      await synchroniser();
      toast('Sauvegarde importée.');
    }),
    action('patch', patch ? 'Remplacer le patch (IPS/UPS/BPS)' : 'Appliquer un patch (IPS/UPS/BPS)', async () => {
      const [f] = await choisirFichiers();
      if (!f) return;
      const ext = extension(f.name);
      if (!EXTENSIONS_PATCH.includes(ext)) return toast('Format de patch non reconnu (.ips, .ups ou .bps).');
      EXTENSIONS_PATCH.forEach((e) => supprimerSiExiste(`${P.patchPath}/${j.base}.${e}`));
      Module.FS.writeFile(`${P.patchPath}/${j.base}.${ext}`, new Uint8Array(await f.arrayBuffer()));
      await synchroniser();
      toast('Patch enregistré : il sera appliqué au lancement.');
      fermerPanneau();
    }),
    patch ? action('effacer', 'Retirer le patch', async () => {
      EXTENSIONS_PATCH.forEach((e) => supprimerSiExiste(`${P.patchPath}/${j.base}.${e}`));
      await synchroniser(); toast('Patch retiré.'); fermerPanneau();
    }) : null,
    existe(cheminReprise) ? action('redemarrer', 'Effacer le point de reprise automatique', async () => {
      if (!confirm('Le jeu démarrera depuis sa dernière sauvegarde en jeu au lieu de reprendre exactement où vous étiez. Continuer ?')) return;
      supprimerSiExiste(cheminReprise);
      await synchroniser(); toast('Point de reprise effacé.'); fermerPanneau();
    }) : null,
    action('supprimer', 'Supprimer le jeu', async () => {
      if (!confirm(`Supprimer « ${j.titre} » de la bibliothèque ?`)) return;
      const aussiDonnees = confirm('Supprimer aussi ses sauvegardes, états et codes de triche ?\n\nOK = tout supprimer\nAnnuler = garder les sauvegardes');
      supprimerSiExiste(`${P.gamePath}/${nom}`);
      supprimerSiExiste(`${P.screenshotsPath}/${j.base}.cover.png`);
      if (aussiDonnees) {
        supprimerSiExiste(cheminSauvegarde);
        supprimerSiExiste(cheminReprise);
        supprimerSiExiste(`${P.cheatsPath}/${j.base}.cheats`);
        EXTENSIONS_PATCH.forEach((e) => supprimerSiExiste(`${P.patchPath}/${j.base}.${e}`));
        for (let n = 0; n <= EMPLACEMENT_SECOURS; n++) {
          supprimerSiExiste(`${P.saveStatePath}/${j.base}.ss${n}`);
          supprimerSiExiste(`${P.screenshotsPath}/${j.base}.ss${n}.png`);
        }
        Triches.definir(j.base, []);
      }
      Bibliotheque.supprimer(nom);
      await synchroniser();
      fermerPanneau();
      rendreBibliotheque();
      toast('Jeu supprimé.');
    }, 'danger'),
  ]);
  ouvrirPanneau(j.titre, contenu);
}

/** Icône SVG (nom du jeu d'icônes) ou texte de secours. */
function ico(nom, taille) {
  return iconeExiste(nom) ? el('span', { class: 'ico-conteneur', html: svgIcone(nom, taille) }) : el('span', {}, nom);
}

function action(icone, texte, surClic, classe = '') {
  return el('button', { class: `action ${classe}`, onclick: surClic }, [
    el('span', { class: 'action-icone' }, ico(icone)),
    el('span', { class: 'action-texte' }, texte),
  ]);
}

// =====================================================================
// PHASE 4 — Lancement et cycle de vie d'une partie
// =====================================================================
async function lancerJeu(nom) {
  try {
    reprendreAudio();
    if (etat.jeu) await quitterJeu({ silencieux: true });
    const P = Module.filePaths();
    const base = nomDeBase(nom);
    ecrireFichierTriches(base);
    appliquerReglagesCoeur();

    afficherVue('jeu');
    mettreAJourMiseEnPage();

    const ok = Module.loadGame(`${P.gamePath}/${nom}`);
    if (!ok) {
      afficherVue('bibliotheque');
      toast("Impossible de charger ce jeu (fichier corrompu ou format non pris en charge).", { duree: 4500 });
      return;
    }
    Object.assign(etat, {
      jeu: nom, base, enPause: false, vitesse: 1, avanceActive: false, rembobinage: false, debutSegment: Date.now(),
    });
    Module.toggleInput(true);
    try { Module.autoLoadCheats(); } catch (e) { console.warn(e); }
    appliquerReglagesCoeur();
    appliquerShader();
    Module.setFastForwardMultiplier(1);
    Bibliotheque.maj(nom, { dernierLancement: Date.now() });
    mettreAJourMiseEnPage();
    mettreAJourOSD();
    reprendreAudio();

    // Jaquette automatique : capture quelques secondes après le démarrage si absente
    if (!existe(`${P.screenshotsPath}/${base}.cover.png`)) {
      setTimeout(() => { if (etat.jeu === nom && !etat.enPause) capturerJaquette(); }, 6000);
    }
  } catch (e) {
    afficherVue('bibliotheque');
    erreur('Erreur au lancement du jeu', e);
  }
}

function capturerJaquette() {
  try {
    if (Module.screenshot(`${etat.base}.cover.png`)) planifierSynchro();
  } catch (e) { console.warn('Jaquette', e); }
}

function cumulerTempsJeu() {
  if (!etat.jeu || !etat.debutSegment) return;
  const secondes = Math.round((Date.now() - etat.debutSegment) / 1000);
  etat.debutSegment = 0;
  if (secondes > 0 && secondes < 12 * 3600) {
    const meta = Bibliotheque.get(etat.jeu) || {};
    Bibliotheque.maj(etat.jeu, { tempsJeu: (meta.tempsJeu || 0) + secondes });
  }
}

function mettreEnPause() {
  if (!etat.jeu || etat.enPause) return;
  cumulerTempsJeu();
  manette?.toutRelacher();
  if (etat.rembobinage) basculerRembobinage(false);
  Module.pauseGame();
  etat.enPause = true;
}

function reprendre() {
  if (!etat.jeu || !etat.enPause) return;
  Module.resumeGame();
  reprendreAudio();
  etat.enPause = false;
  etat.debutSegment = Date.now();
}

async function quitterJeu({ silencieux = false, sansSauvegarde = false } = {}) {
  if (!etat.jeu) return;
  try {
    cumulerTempsJeu();
    if (!sansSauvegarde) {
      if (Reglages.get('sauvegardeAuto')) Module.forceAutoSaveState();
      capturerJaquette();
    }
    Module.quitGame();
  } catch (e) { console.warn('Arrêt du jeu', e); }
  Module.toggleInput(false);
  manette?.toutRelacher();
  etat.jeu = null;
  etat.base = null;
  etat.enPause = false;
  await synchroniser();
  if (!silencieux) {
    afficherVue('bibliotheque');
    rendreBibliotheque();
  }
}

/** Recharge le jeu en conservant la position exacte (via la sauvegarde automatique). */
async function relancerEnGardantPosition() {
  const nom = etat.jeu;
  if (!nom) return;
  const P = Module.filePaths();
  const reprise = Reglages.get('reprendreAuto');
  cumulerTempsJeu();
  Module.forceAutoSaveState();
  Module.quitGame();
  ecrireFichierTriches(etat.base);
  Module.setCoreSettings({ ...reglagesCoeur(), restoreAutoSaveStateOnLoad: true });
  Module.loadGame(`${P.gamePath}/${nom}`);
  try { Module.autoLoadCheats(); } catch (e) { console.warn(e); }
  if (!reprise) Module.setCoreSettings(reglagesCoeur());
  appliquerReglagesCoeur();
  appliquerShader();
  Module.setFastForwardMultiplier(etat.vitesse);
  etat.enPause = false;
  etat.debutSegment = Date.now();
}

function afficherVue(vue) {
  $('#vue-bibliotheque').hidden = vue !== 'bibliotheque';
  $('#vue-jeu').hidden = vue !== 'jeu';
  document.body.dataset.vue = vue;
  if (vue === 'jeu') manettesPhysiques?.demarrer();
}

// =====================================================================
// PHASE 5 — Mise en page de l'écran et de la manette
// =====================================================================
function margesSures() {
  const sonde = $('#sonde-safe-area');
  const s = getComputedStyle(sonde);
  return {
    haut: parseFloat(s.paddingTop) || 0,
    droite: parseFloat(s.paddingRight) || 0,
    bas: parseFloat(s.paddingBottom) || 0,
    gauche: parseFloat(s.paddingLeft) || 0,
  };
}

function mettreAJourMiseEnPage() {
  const vue = $('#vue-jeu');
  const canvas = $('#ecran');
  const L = window.innerWidth;
  const H = window.innerHeight;
  const paysage = L > H;
  const m = margesSures();
  // Le cœur agrandit le canvas (résolution interne × densité d'écran) : on déduit le système du ratio.
  const ratioCanvas = (canvas.width || 240) / (canvas.height || 160);
  const gameBoy = ratioCanvas < 1.3; // GB/GBC : 160×144, GBA : 240×160
  const largeurNative = gameBoy ? 160 : 240;
  const ratio = gameBoy ? 160 / 144 : 240 / 160;
  const dpr = window.devicePixelRatio || 1;

  let largeur;
  let hauteur;
  let x;
  let y;
  if (paysage) {
    const dispoH = H - m.haut - m.bas;
    const dispoL = L - m.gauche - m.droite;
    hauteur = dispoH;
    largeur = hauteur * ratio;
    if (largeur > dispoL) { largeur = dispoL; hauteur = largeur / ratio; }
  } else {
    const dispoL = L - m.gauche - m.droite;
    largeur = dispoL;
    hauteur = largeur / ratio;
    if (hauteur > H * 0.5) { hauteur = H * 0.5; largeur = hauteur * ratio; }
  }
  if (Reglages.get('echelleEntiere')) {
    const k = Math.max(1, Math.floor((largeur * dpr) / largeurNative));
    largeur = (k * largeurNative) / dpr;
    hauteur = largeur / ratio;
  }
  if (paysage) {
    x = (L - largeur) / 2;
    y = m.haut + (H - m.haut - m.bas - hauteur) / 2;
  } else {
    x = (L - largeur) / 2;
    y = m.haut + 6;
  }

  canvas.style.width = `${Math.round(largeur)}px`;
  canvas.style.height = `${Math.round(hauteur)}px`;
  canvas.style.imageRendering = Reglages.get('filtre') === 'pixel' ? 'pixelated' : 'auto';
  vue.style.setProperty('--ecran-x', `${Math.round(x)}px`);
  vue.style.setProperty('--ecran-y', `${Math.round(y)}px`);
  vue.style.setProperty('--ecran-l', `${Math.round(largeur)}px`);
  vue.style.setProperty('--ecran-h', `${Math.round(hauteur)}px`);
  vue.style.setProperty('--controles-haut', paysage ? '0px' : `${Math.round(y + hauteur + 4)}px`);
  vue.classList.toggle('paysage', paysage);
  manette?.appliquerDisposition(paysage ? 'paysage' : 'portrait');
}

function mettreAJourOSD() {
  const osd = $('#osd');
  const morceaux = [];
  if (etat.rembobinage) morceaux.push('◀◀ Rembobinage');
  else if (etat.vitesse !== 1) morceaux.push(etat.vitesse > 1 ? `▶▶ ×${etat.vitesse}` : `Ralenti ×1/${Math.abs(etat.vitesse)}`);
  osd.textContent = morceaux.join('  ');
  osd.hidden = !morceaux.length;
}

// =====================================================================
// PHASE 6 — Actions de jeu (vitesse, rembobinage, états)
// =====================================================================
function definirVitesse(v) {
  etat.vitesse = v;
  etat.avanceActive = v > 1;
  try { Module.setFastForwardMultiplier(v); } catch (e) { console.warn(e); }
  mettreAJourOSD();
}

function basculerRembobinage(actif) {
  if (actif && !Reglages.get('rembobinage')) {
    toast('Le rembobinage est désactivé dans les réglages.');
    return;
  }
  etat.rembobinage = actif;
  try { Module.toggleRewind(actif); } catch (e) { console.warn(e); }
  mettreAJourOSD();
}

function gererAction(nom, enfonce) {
  if (!etat.jeu) return;
  switch (nom) {
    case 'menu':
      if (enfonce) ouvrirMenuJeu();
      break;
    case 'avance':
      if (Reglages.get('modeAvance') === 'maintien') definirVitesse(enfonce ? Reglages.get('multiplicateurAvance') : 1);
      else if (enfonce) definirVitesse(etat.vitesse === 1 ? Reglages.get('multiplicateurAvance') : 1);
      break;
    case 'avanceMaintien':
      definirVitesse(enfonce ? Reglages.get('multiplicateurAvance') : 1);
      break;
    case 'rembobiner':
      basculerRembobinage(enfonce);
      break;
    case 'sauverRapide':
      if (enfonce) sauverEtat(EMPLACEMENT_RAPIDE);
      break;
    case 'chargerRapide':
      if (enfonce) chargerEtat(EMPLACEMENT_RAPIDE);
      break;
    default:
      break;
  }
}

const cheminEtat = (base, n) => `${Module.filePaths().saveStatePath}/${base}.ss${n}`;
const cheminMiniature = (base, n) => `${Module.filePaths().screenshotsPath}/${base}.ss${n}.png`;

function sauverEtat(n, { silencieux = false } = {}) {
  try {
    if (!Module.saveState(n)) throw new Error('échec');
    Module.screenshot(`${etat.base}.ss${n}.png`);
    planifierSynchro(300);
    if (!silencieux) toast(n === EMPLACEMENT_RAPIDE ? 'Sauvegarde rapide effectuée' : `État sauvegardé dans l'emplacement ${n}`);
    return true;
  } catch (e) {
    erreur("Impossible de sauvegarder l'état", e);
    return false;
  }
}

function chargerEtat(n) {
  if (!existe(cheminEtat(etat.base, n))) {
    toast(n === EMPLACEMENT_RAPIDE ? 'Aucune sauvegarde rapide.' : 'Emplacement vide.');
    return false;
  }
  try {
    // Filet de sécurité : on garde l'état actuel pour pouvoir annuler
    Module.saveState(EMPLACEMENT_SECOURS);
    if (!Module.loadState(n)) throw new Error('échec');
    toast(n === EMPLACEMENT_RAPIDE ? 'Sauvegarde rapide chargée' : `État ${n} chargé`, {
      action: 'Annuler',
      surAction: () => { Module.loadState(EMPLACEMENT_SECOURS); toast('Chargement annulé'); },
    });
    return true;
  } catch (e) {
    erreur("Impossible de charger l'état", e);
    return false;
  }
}

// =====================================================================
// PHASE 7 — Menu en jeu
// =====================================================================
function ouvrirMenuJeu() {
  if (!etat.jeu) return;
  mettreEnPause();
  etat.menuOuvert = true;
  const j = infosJeu(etat.jeu);
  ouvrirPanneau(j.titre, () => el('div', { class: 'menu-jeu' }, [
    el('div', { class: 'grille-menu' }, [
      tuile('jouer', 'Reprendre', () => fermerPanneau(), 'primaire'),
      tuile('sauver', 'Sauv. rapide', () => { sauverEtat(EMPLACEMENT_RAPIDE); fermerPanneau(); }),
      tuile('charger', 'Charg. rapide', () => { if (chargerEtat(EMPLACEMENT_RAPIDE)) fermerPanneau(); }),
      tuile('etats', 'États', () => pousserPanneau('États sauvegardés', pageEtats)),
      tuile('vitesse', 'Vitesse', () => pousserPanneau('Vitesse', pageVitesse)),
      tuile('triches', 'Triches', () => pousserPanneau('Codes de triche', () => pageTriches(etat.base, true))),
      tuile('capture', 'Capture', () => partagerCapture()),
      tuile('disposition', 'Disposition', () => editerDisposition()),
      tuile('reglages', 'Réglages', () => pousserPanneau('Réglages', pageReglages)),
      tuile('redemarrer', 'Redémarrer', () => {
        if (!confirm('Redémarrer le jeu ? La progression non sauvegardée en jeu sera perdue (un état sera créé dans l\'emplacement de secours).')) return;
        Module.saveState(EMPLACEMENT_SECOURS);
        Module.quickReload();
        fermerPanneau();
      }),
      tuile('quitter', 'Quitter', async () => {
        etat.menuOuvert = false;
        fermerPanneau();
        await quitterJeu();
      }, 'danger'),
    ]),
    el('p', { class: 'aide' }, `Temps de jeu : ${dureeLisible(j.tempsJeu)} · La partie est enregistrée automatiquement quand vous quittez.`),
  ]), { onClose: () => { etat.menuOuvert = false; if (etat.jeu && !manette.edition) reprendre(); } });
}

function tuile(icone, texte, surClic, classe = '') {
  return el('button', { class: `tuile ${classe}`, onclick: surClic }, [
    el('span', { class: 'tuile-icone' }, ico(icone, 24)),
    el('span', { class: 'tuile-texte' }, texte),
  ]);
}

function pageEtats() {
  const base = etat.base;
  const cartes = [];
  for (let n = 1; n <= NB_EMPLACEMENTS; n++) {
    const chemin = cheminEtat(base, n);
    const present = existe(chemin);
    const miniature = present ? urlImage(cheminMiniature(base, n)) : null;
    const date = present ? new Date(Module.FS.stat(chemin).mtime) : null;
    cartes.push(el('div', { class: `carte-etat ${present ? '' : 'vide'}` }, [
      el('div', { class: 'etat-miniature' }, miniature ? el('img', { src: miniature, alt: '' }) : el('span', {}, present ? `État ${n}` : 'Vide')),
      el('div', { class: 'etat-infos' }, [
        el('strong', {}, `Emplacement ${n}`),
        el('span', {}, date ? date.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—'),
      ]),
      el('div', { class: 'etat-boutons' }, [
        el('button', {
          onclick: () => {
            if (present && !confirm(`Écraser l'emplacement ${n} ?`)) return;
            if (sauverEtat(n)) rafraichirPanneau();
          },
        }, 'Sauver'),
        el('button', {
          class: 'primaire', disabled: !present,
          onclick: () => { if (chargerEtat(n)) fermerPanneau(); },
        }, 'Charger'),
        present ? el('button', {
          'aria-label': 'Exporter', onclick: () => partagerFichier(new Blob([Module.FS.readFile(chemin)]), `${base}.ss${n}`),
        }, '⤒') : null,
      ]),
    ]));
  }
  return el('div', {}, [
    el('div', { class: 'grille-etats' }, cartes),
    el('div', { class: 'liste-actions' }, [
      existe(cheminEtat(base, EMPLACEMENT_SECOURS))
        ? action('annuler', 'Revenir à l\'état de secours (avant le dernier chargement)', () => {
          Module.loadState(EMPLACEMENT_SECOURS); fermerPanneau(); toast('État de secours chargé');
        }) : null,
      action('importer', 'Importer un état (.ss1 à .ss8)', async () => {
        const [f] = await choisirFichiers();
        if (!f) return;
        const m = /\.ss([1-8])$/i.exec(f.name);
        const n = m ? +m[1] : +prompt('Dans quel emplacement (1 à 8) ?', '1');
        if (!(n >= 1 && n <= NB_EMPLACEMENTS)) return;
        Module.FS.writeFile(cheminEtat(base, n), new Uint8Array(await f.arrayBuffer()));
        supprimerSiExiste(cheminMiniature(base, n));
        planifierSynchro(200);
        rafraichirPanneau();
        toast(`État importé dans l'emplacement ${n}`);
      }),
    ]),
    el('p', { class: 'aide' }, 'Un appui sur « Annuler » après un chargement vous ramène à l\'instant précédent.'),
  ]);
}

function pageVitesse() {
  const vitesses = [[-2, '×½'], [1, '×1'], [2, '×2'], [3, '×3'], [4, '×4'], [8, '×8'], [16, '×16']];
  return el('div', {}, [
    el('h3', {}, 'Vitesse actuelle'),
    el('div', { class: 'segments' }, vitesses.map(([v, t]) => el('button', {
      class: etat.vitesse === v ? 'actif' : '',
      onclick: () => { definirVitesse(v); rafraichirPanneau(); },
    }, t))),
    el('h3', {}, 'Bouton avance rapide'),
    ligneChoix('Multiplicateur', 'multiplicateurAvance', [[2, '×2'], [3, '×3'], [4, '×4'], [6, '×6'], [8, '×8'], [16, '×16']]),
    ligneChoix('Comportement', 'modeAvance', [['bascule', 'Appui = bascule'], ['maintien', 'Maintenir']]),
    el('p', { class: 'aide' }, 'Avec une manette : Y/△ = avance rapide (maintenir), X/□ = rembobiner (maintenir).'),
  ]);
}

// ---------- Codes de triche ----------
function ecrireFichierTriches(base) {
  const P = Module.filePaths();
  const actives = Triches.liste(base).filter((t) => t.actif && t.code.trim());
  const chemin = `${P.cheatsPath}/${base}.cheats`;
  if (!actives.length) { supprimerSiExiste(chemin); return; }
  const texte = actives.map((t) => `# ${t.nom.replace(/\n/g, ' ')}\n${t.code.trim().toUpperCase()}\n`).join('\n');
  Module.FS.writeFile(chemin, texte);
}

function pageTriches(base, enJeu) {
  const liste = Triches.liste(base);
  const appliquer = async () => {
    if (enJeu && etat.jeu) {
      await relancerEnGardantPosition();
      mettreEnPause();
      toast('Codes appliqués');
    } else {
      ecrireFichierTriches(base);
      planifierSynchro(200);
    }
  };
  const nomEntree = el('input', { type: 'text', placeholder: 'Nom (ex. Argent infini)', class: 'champ' });
  const codeEntree = el('textarea', {
    class: 'champ code', rows: 3, autocapitalize: 'characters', spellcheck: false,
    placeholder: 'Code(s) GameShark, Action Replay ou CodeBreaker\nex. 82025840 03E7',
  });
  return el('div', { class: 'page-triches' }, [
    liste.length ? el('div', { class: 'liste-triches' }, liste.map((t, i) => el('div', { class: 'triche' }, [
      el('label', { class: 'interrupteur' }, [
        el('input', {
          type: 'checkbox', checked: t.actif,
          onchange: async (e) => { liste[i].actif = e.target.checked; Triches.definir(base, liste); await appliquer(); },
        }),
        el('span', { class: 'glissiere' }),
      ]),
      el('div', { class: 'triche-texte' }, [el('strong', {}, t.nom), el('code', {}, t.code.split('\n')[0] + (t.code.includes('\n') ? ' …' : ''))]),
      el('button', {
        class: 'icone-danger', 'aria-label': 'Supprimer',
        onclick: async () => { if (!confirm(`Supprimer « ${t.nom} » ?`)) return; liste.splice(i, 1); Triches.definir(base, liste); await appliquer(); rafraichirPanneau(); },
      }, '🗑'),
    ]))) : el('p', { class: 'aide' }, 'Aucun code pour ce jeu.'),
    el('h3', {}, 'Ajouter un code'),
    nomEntree,
    codeEntree,
    el('button', {
      class: 'bouton-large primaire',
      onclick: async () => {
        const code = codeEntree.value.trim();
        if (!code) return toast('Saisissez un code.');
        if (!/^[0-9A-Fa-f\s:+-]+$/.test(code)) return toast('Le code ne doit contenir que des caractères hexadécimaux.');
        liste.push({ nom: nomEntree.value.trim() || `Code ${liste.length + 1}`, code, actif: true });
        Triches.definir(base, liste);
        await appliquer();
        rafraichirPanneau();
      },
    }, 'Ajouter et activer'),
    el('button', {
      class: 'bouton-large',
      onclick: async () => {
        const [f] = await choisirFichiers();
        if (!f) return;
        const texte = await f.text();
        const ajoutes = analyserFichierTriches(texte);
        if (!ajoutes.length) return toast('Aucun code trouvé dans ce fichier.');
        liste.push(...ajoutes);
        Triches.definir(base, liste);
        await appliquer();
        rafraichirPanneau();
        toast(`${ajoutes.length} code(s) importé(s)`);
      },
    }, 'Importer un fichier .cheats / .cht'),
    el('p', { class: 'aide' }, 'Le type de code est détecté automatiquement. Activer ou désactiver un code recharge le jeu à l\'endroit exact où vous êtes.'),
  ]);
}

/** Lit un fichier de triches mGBA (.cheats) ou un texte simple « # Nom » + codes. */
function analyserFichierTriches(texte) {
  const resultat = [];
  let courant = null;
  for (const brute of texte.split(/\r?\n/)) {
    const ligne = brute.trim();
    if (!ligne || ligne.startsWith('!')) continue;
    if (ligne.startsWith('#')) {
      if (courant?.code) resultat.push(courant);
      courant = { nom: ligne.slice(1).trim() || `Code ${resultat.length + 1}`, code: '', actif: true };
    } else if (/^[0-9A-Fa-f\s:+-]+$/.test(ligne)) {
      if (!courant) courant = { nom: `Code ${resultat.length + 1}`, code: '', actif: true };
      courant.code += (courant.code ? '\n' : '') + ligne;
    }
  }
  if (courant?.code) resultat.push(courant);
  return resultat;
}

async function partagerCapture() {
  try {
    const nom = `${etat.base}-${new Date().toISOString().replace(/[:.]/g, '-')}.png`;
    if (!Module.screenshot(nom)) throw new Error('échec');
    const chemin = `${Module.filePaths().screenshotsPath}/${nom}`;
    const donnees = Module.FS.readFile(chemin);
    Module.FS.unlink(chemin);
    await partagerFichier(new Blob([donnees], { type: 'image/png' }), nom);
  } catch (e) {
    erreur("Capture d'écran impossible", e);
  }
}

function editerDisposition() {
  etat.menuOuvert = false;
  fermerPanneau();
  mettreEnPause();
  manette.entrerEdition();
}

// =====================================================================
// PHASE 8 — Réglages
// =====================================================================
function ligneInterrupteur(libelle, cle, aide) {
  return el('label', { class: 'ligne-reglage' }, [
    el('div', { class: 'ligne-texte' }, [el('span', {}, libelle), aide ? el('small', {}, aide) : null]),
    el('span', { class: 'interrupteur' }, [
      el('input', { type: 'checkbox', checked: !!Reglages.get(cle), onchange: (e) => Reglages.set(cle, e.target.checked) }),
      el('span', { class: 'glissiere' }),
    ]),
  ]);
}

function ligneCurseur(libelle, cle, min, max, pas, format) {
  const valeur = el('span', { class: 'valeur' }, format(Reglages.get(cle)));
  return el('div', { class: 'ligne-reglage colonne' }, [
    el('div', { class: 'ligne-texte ligne-entete' }, [el('span', {}, libelle), valeur]),
    el('input', {
      type: 'range', min, max, step: pas, value: Reglages.get(cle),
      oninput: (e) => { valeur.textContent = format(+e.target.value); Reglages.set(cle, +e.target.value); },
    }),
  ]);
}

function ligneChoix(libelle, cle, options, aide) {
  const actuel = Reglages.get(cle);
  return el('label', { class: 'ligne-reglage' }, [
    el('div', { class: 'ligne-texte' }, [el('span', {}, libelle), aide ? el('small', {}, aide) : null]),
    el('select', {
      onchange: (e) => {
        const brut = e.target.value;
        const option = options.find(([v]) => String(v) === brut);
        Reglages.set(cle, option ? option[0] : brut);
      },
    }, options.map(([v, t]) => el('option', { value: String(v), selected: String(v) === String(actuel) }, t))),
  ]);
}

function nomShaderLisible(n) {
  const noms = {
    'gba-color.shader': 'Couleurs GBA (correction)', 'nso-gba-color.shader': 'Couleurs GBA (NSO)',
    'agb001.shader': 'Écran GBA original', 'ags001.shader': 'Écran GBA SP', 'lcd.shader': 'Grille LCD',
    'scanlines.shader': 'Lignes de balayage', 'xbr-lv2.shader': 'xBR niveau 2 (lissage)', 'xbr-lv3.shader': 'xBR niveau 3 (lissage)',
    'hq2x.shader': 'HQ2x', 'omniscale.shader': 'OmniScale', 'scale2x.shader': 'Scale2x', 'scale4x.shader': 'Scale4x',
    'mmpx.shader': 'MMPX', 'motion_blur.shader': 'Flou de mouvement (rémanence)', 'tv-mode.shader': 'Mode TV',
    'vignette.shader': 'Vignettage', 'soften.shader': 'Adoucir', 'pixelate.shader': 'Pixeliser', 'vba_pixelate.shader': 'Pixeliser (VBA)',
    'gbc-color.shader': 'Couleurs GBC', 'gbc-lcd.shader': 'LCD GBC', 'gb-micro-color.shader': 'Couleurs GB Micro',
    'dslite-color.shader': 'Couleurs DS Lite', 'nds-color.shader': 'Couleurs DS', 'sp101-color.shader': 'Couleurs GBA SP AGS-101',
    'nso-gbc-color.shader': 'Couleurs GBC (NSO)', 'wiiu.shader': 'Wii U VC', 'fish.shader': 'Fish-eye',
  };
  return noms[n] || n.replace('.shader', '');
}

function pageReglages() {
  let shaders = [];
  try { shaders = Module.listShaders().filter((n) => n.endsWith('.shader')); } catch { /* rien */ }
  const sec = (titre, enfants) => el('section', { class: 'section-reglages' }, [el('h3', {}, titre), el('div', { class: 'groupe' }, enfants)]);

  return el('div', { class: 'page-reglages' }, [
    sec('Audio', [
      ligneCurseur('Volume', 'volume', 0, 2, 0.05, (v) => `${Math.round(v * 100)} %`),
      ligneInterrupteur('Couper le son', 'muet'),
    ]),
    sec('Vidéo', [
      ligneChoix('Rendu', 'filtre', [['pixel', 'Pixels nets'], ['lisse', 'Lissé']]),
      ligneChoix('Filtre / shader', 'shader', [['', 'Aucun'], ...shaders.map((s) => [s, nomShaderLisible(s)])],
        'Correction des couleurs, grille LCD, xBR…'),
      ligneChoix('Résolution interne', 'echelleHauteResolution', [[1, '×1 (native)'], [2, '×2'], [3, '×3'], [4, '×4']],
        'Augmentez-la si un shader (grille LCD…) est peu visible. Appliquée au prochain lancement.'),
      ligneInterrupteur('Mise à l\'échelle entière', 'echelleEntiere', 'Pixels parfaitement réguliers, image un peu plus petite'),
      ligneInterrupteur('Afficher les FPS', 'afficherFps'),
      ligneChoix('Saut d\'images', 'sautImages', [[0, 'Aucun'], [1, '1'], [2, '2'], [3, '3']], 'Pour les appareils plus anciens'),
    ]),
    sec('Vitesse et rembobinage', [
      ligneChoix('Avance rapide', 'multiplicateurAvance', [[2, '×2'], [3, '×3'], [4, '×4'], [6, '×6'], [8, '×8'], [16, '×16']]),
      ligneChoix('Bouton avance rapide', 'modeAvance', [['bascule', 'Appui = bascule'], ['maintien', 'Maintenir']]),
      ligneInterrupteur('Rembobinage', 'rembobinage', 'Maintenez le bouton ◀◀ pour remonter le temps'),
      ligneChoix('Durée de rembobinage', 'capaciteRembobinage', [[300, '≈ 5 s'], [600, '≈ 10 s'], [1200, '≈ 20 s'], [3600, '≈ 60 s']],
        'Plus long = plus de mémoire'),
    ]),
    sec('Sauvegarde', [
      ligneInterrupteur('Sauvegarde automatique', 'sauvegardeAuto', 'Un point de reprise est enregistré régulièrement et en quittant'),
      ligneChoix('Fréquence', 'intervalleSauvegardeAuto', [[10, 'Toutes les 10 s'], [30, 'Toutes les 30 s'], [60, 'Chaque minute'], [120, 'Toutes les 2 min']]),
      ligneInterrupteur('Reprendre où j\'en étais', 'reprendreAuto', 'Au lancement, revenir exactement au dernier point de reprise'),
    ]),
    sec('Manette tactile', [
      ligneCurseur('Opacité', 'opaciteManette', 0.1, 1, 0.05, (v) => `${Math.round(v * 100)} %`),
      ligneCurseur('Taille', 'tailleManette', 0.7, 1.4, 0.05, (v) => `${Math.round(v * 100)} %`),
      ligneChoix('Thème', 'theme', [['indigo', 'Indigo (GBA)'], ['glace', 'Glacier'], ['corail', 'Corail'], ['noir', 'Noir'], ['vert', 'Rétro vert'], ['transparent', 'Transparent']]),
      ligneInterrupteur('Retour haptique', 'vibrations', 'Légère vibration à chaque appui (iOS 18+)'),
      ligneInterrupteur('Boutons de sauvegarde rapide', 'afficherSauvegardeRapide'),
      ligneInterrupteur('Boutons turbo (tir auto)', 'afficherTurbo'),
      ligneInterrupteur('Directions opposées simultanées', 'directionsOpposees', 'Gauche+Droite en même temps (certains glitchs)'),
      etat.jeu ? el('button', { class: 'bouton-large', onclick: () => editerDisposition() }, 'Modifier la disposition des boutons…')
        : el('p', { class: 'aide' }, 'Pour déplacer ou redimensionner les boutons : en jeu, Menu → Disposition (portrait et paysage séparément).'),
    ]),
    sec('Données', [
      el('button', { class: 'bouton-large', onclick: () => pousserPanneau('Données et sauvegardes', pageDonnees) }, 'Sauvegarde complète, restauration, stockage…'),
    ]),
    sec('À propos', [
      el('div', { class: 'a-propos' }, [
        el('p', {}, [el('strong', {}, `AdvancePocket ${VERSION_APP}`), ` — cœur ${Module.version?.projectName || 'mGBA'} ${Module.version?.projectVersion || ''}`]),
        el('p', {}, 'Émulation basée sur mGBA (Mozilla Public License 2.0), compilé en WebAssembly. Aucun jeu ni BIOS n\'est fourni : utilisez uniquement des copies de jeux que vous possédez.'),
        el('p', {}, 'Manette : B = bas, A = droite, L1/L2 = L, R1/R2 = R, X = rembobiner, Y = avance rapide. Clavier : flèches, X = A, Z = B, A = L, S = R, Entrée = Start, Retour = Select, Échap = menu.'),
      ]),
      el('button', {
        class: 'bouton-large',
        onclick: () => { if (confirm('Rétablir tous les réglages par défaut (y compris la disposition de la manette) ?')) { Reglages.reinitialiser(); rafraichirPanneau(); } },
      }, 'Rétablir les réglages par défaut'),
    ]),
  ]);
}

function pageDonnees() {
  const infos = el('p', { class: 'aide' }, 'Calcul de l\'espace utilisé…');
  if (navigator.storage?.estimate) {
    navigator.storage.estimate().then(({ usage, quota }) => {
      infos.textContent = `Espace utilisé : ${tailleLisible(usage || 0)} sur ${tailleLisible(quota || 0)} disponibles.`;
    });
  }
  const avecRoms = el('input', { type: 'checkbox' });
  return el('div', { class: 'page-reglages' }, [
    infos,
    el('section', { class: 'section-reglages' }, [
      el('h3', {}, 'Sauvegarde complète'),
      el('div', { class: 'groupe' }, [
        el('label', { class: 'ligne-reglage' }, [
          el('div', { class: 'ligne-texte' }, [el('span', {}, 'Inclure les jeux (ROMs)'), el('small', {}, 'Fichier beaucoup plus lourd')]),
          el('span', { class: 'interrupteur' }, [avecRoms, el('span', { class: 'glissiere' })]),
        ]),
      ]),
      el('button', { class: 'bouton-large primaire', onclick: () => exporterTout(avecRoms.checked) }, 'Exporter vers Fichiers / iCloud Drive'),
      el('button', { class: 'bouton-large', onclick: () => importerSauvegardeComplete() }, 'Restaurer une sauvegarde complète (.zip)'),
      el('p', { class: 'aide' }, 'Contient sauvegardes en jeu, états, points de reprise, codes, patchs, jaquettes et réglages. Pensez à exporter régulièrement : Safari peut effacer les données d\'un site peu utilisé.'),
    ]),
    el('section', { class: 'section-reglages' }, [
      el('h3', {}, 'Zone dangereuse'),
      el('button', {
        class: 'bouton-large danger',
        onclick: async () => {
          if (!confirm('Effacer TOUS les jeux, sauvegardes et réglages ? Cette action est irréversible.')) return;
          if (!confirm('Vraiment tout effacer ?')) return;
          await quitterJeu({ silencieux: true, sansSauvegarde: true });
          const P = Module.filePaths();
          for (const d of [P.gamePath, P.savePath, P.saveStatePath, P.cheatsPath, P.screenshotsPath, P.patchPath, P.autosave]) {
            lireDossier(d).forEach((n) => supprimerSiExiste(`${d}/${n}`));
          }
          await synchroniser();
          localStorage.clear();
          location.reload();
        },
      }, 'Tout effacer'),
    ]),
  ]);
}

async function exporterTout(avecRoms) {
  try {
    toast('Préparation de la sauvegarde…');
    if (etat.jeu) Module.forceAutoSaveState();
    const P = Module.filePaths();
    const dossiers = [P.savePath, P.saveStatePath, P.cheatsPath, P.screenshotsPath, P.patchPath, P.autosave];
    if (avecRoms) dossiers.push(P.gamePath);
    const fichiers = [];
    for (const d of dossiers) {
      for (const n of lireDossier(d)) {
        const chemin = `${d}/${n}`;
        if (Module.FS.isDir(Module.FS.stat(chemin).mode)) continue;
        fichiers.push({ nom: chemin.replace(/^\//, ''), donnees: Module.FS.readFile(chemin) });
      }
    }
    const meta = { version: VERSION_APP, date: new Date().toISOString(), reglages: Reglages.exporter(), bibliotheque: Bibliotheque.tous(), triches: Triches.tous() };
    fichiers.push({ nom: 'advance-pocket.json', donnees: new TextEncoder().encode(JSON.stringify(meta, null, 2)) });
    const date = new Date().toISOString().slice(0, 10);
    await partagerFichier(creerZip(fichiers), `AdvancePocket-sauvegarde-${date}.zip`);
  } catch (e) {
    erreur('Export impossible', e);
  }
}

async function importerSauvegardeComplete() {
  const [f] = await choisirFichiers();
  if (!f) return;
  try {
    const fichiers = await lireZip(await f.arrayBuffer());
    const meta = fichiers.find((x) => x.nom === 'advance-pocket.json');
    if (!meta) throw new Error("ce fichier n'est pas une sauvegarde AdvancePocket");
    if (!confirm(`Restaurer ${fichiers.length - 1} fichier(s) ? Les fichiers portant le même nom seront remplacés.`)) return;
    await quitterJeu({ silencieux: true });
    const P = Module.filePaths();
    const racinesAutorisees = [P.gamePath, P.savePath, P.saveStatePath, P.cheatsPath, P.screenshotsPath, P.patchPath, P.autosave];
    let n = 0;
    for (const x of fichiers) {
      if (x === meta) continue;
      const chemin = `/${x.nom}`;
      const dossier = chemin.slice(0, chemin.lastIndexOf('/'));
      if (!racinesAutorisees.includes(dossier) || chemin.includes('..')) continue;
      Module.FS.writeFile(chemin, x.donnees);
      n++;
    }
    const donnees = JSON.parse(new TextDecoder().decode(meta.donnees));
    if (donnees.reglages) Reglages.importer(donnees.reglages);
    if (donnees.bibliotheque) Bibliotheque.importer(donnees.bibliotheque);
    if (donnees.triches) Triches.importer(donnees.triches);
    await synchroniser();
    fermerPanneau();
    afficherVue('bibliotheque');
    rendreBibliotheque();
    toast(`${n} fichier(s) restauré(s).`);
  } catch (e) {
    erreur('Restauration impossible', e);
  }
}

// =====================================================================
// PHASE 9 — Événements globaux et démarrage
// =====================================================================
function brancherEvenements() {
  $('#bouton-importer').addEventListener('click', async () => importerFichiers(await choisirFichiers({ multiple: true })));
  $('#bouton-importer-vide').addEventListener('click', async () => importerFichiers(await choisirFichiers({ multiple: true })));
  $('#bouton-reglages').addEventListener('click', () => ouvrirPanneau('Réglages', pageReglages));
  $('#bouton-catalogue').addEventListener('click', () => ouvrirPanneau('Catalogue de jeux', pageCatalogue));
  $('#bouton-catalogue-vide').addEventListener('click', () => ouvrirPanneau('Catalogue de jeux', pageCatalogue));
  $('#recherche').addEventListener('input', (e) => { etat.recherche = e.target.value; rendreBibliotheque(); });
  document.querySelectorAll('.puce-tri').forEach((p) => p.addEventListener('click', () => { etat.tri = p.dataset.tri; rendreBibliotheque(); }));

  // Glisser-déposer (iPad / ordinateur)
  document.addEventListener('dragover', (e) => e.preventDefault());
  document.addEventListener('drop', (e) => {
    e.preventDefault();
    if (!etat.jeu && e.dataTransfer?.files?.length) importerFichiers([...e.dataTransfer.files]);
  });

  // Débloque l'audio iOS au premier contact
  document.addEventListener('pointerdown', reprendreAudio, { passive: true });

  window.addEventListener('resize', () => { manette?.toutRelacher(); mettreAJourMiseEnPage(); });
  new MutationObserver(() => mettreAJourMiseEnPage()).observe($('#ecran'), { attributes: true, attributeFilter: ['width', 'height'] });

  // Mise en arrière-plan : point de reprise + synchronisation
  const enArrierePlan = () => {
    if (!etat.jeu) return;
    try { if (Reglages.get('sauvegardeAuto')) Module.forceAutoSaveState(); } catch (e) { console.warn(e); }
    mettreEnPause();
    synchroniser();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) enArrierePlan();
    else if (etat.jeu && etat.enPause && !panneauOuvert() && !manette.edition) ouvrirMenuJeu();
  });
  window.addEventListener('pagehide', enArrierePlan);

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && etat.jeu) {
      if (panneauOuvert()) fermerPanneau();
      else ouvrirMenuJeu();
    }
  });

  Reglages.ecouter((cle) => {
    const coeur = ['sautImages', 'rembobinage', 'capaciteRembobinage', 'intervalleRembobinage', 'sauvegardeAuto',
      'intervalleSauvegardeAuto', 'reprendreAuto', 'afficherFps', 'directionsOpposees', 'volume', 'muet', 'echelleHauteResolution'];
    if (cle === '*' || coeur.includes(cle)) appliquerReglagesCoeur();
    if (cle === '*' || cle === 'shader') appliquerShader();
    mettreAJourMiseEnPage();
  });
}

function afficherAideInstallation() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const installe = window.navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  if (!ios || installe || localStorage.getItem('ap.aideInstallationMasquee')) return;
  const banniere = $('#banniere-installation');
  banniere.hidden = false;
  banniere.querySelector('button').addEventListener('click', () => {
    banniere.hidden = true;
    localStorage.setItem('ap.aideInstallationMasquee', '1');
  });
}

async function demarrer() {
  const statut = $('#statut-demarrage');
  try {
    if (typeof WebAssembly !== 'object') throw new Error('WebAssembly n\'est pas pris en charge par ce navigateur.');
    statut.textContent = 'Préparation…';
    const isole = await assurerIsolation();
    if (!isole || typeof SharedArrayBuffer === 'undefined') {
      throw new Error('Isolation cross-origin indisponible. Ouvrez l\'app dans Safari (iOS 15.2 ou plus récent) depuis son adresse https, puis rechargez la page.');
    }
    // iOS 17+ : le son fonctionne même avec le bouton silencieux activé
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch { /* rien */ }
    navigator.storage?.persist?.().catch(() => {});

    statut.textContent = 'Chargement du cœur mGBA…';
    await demarrerCoeur();

    initialiserPanneaux();
    manette = new ManetteTactile($('#controles'), {
      appuyer: (t) => Module.buttonPress(t),
      relacher: (t) => Module.buttonUnpress(t),
      action: gererAction,
      finEdition: () => { mettreAJourMiseEnPage(); ouvrirMenuJeu(); },
    });
    manettesPhysiques = new ManettesPhysiques({
      appuyer: (t) => etat.jeu && !etat.enPause && Module.buttonPress(t),
      relacher: (t) => etat.jeu && Module.buttonUnpress(t),
      action: (nom, enfonce) => {
        if (nom === 'menu' && enfonce && etat.jeu) { if (panneauOuvert()) fermerPanneau(); else ouvrirMenuJeu(); return; }
        if (!etat.enPause) gererAction(nom, enfonce);
      },
      connexion: (id, connectee) => toast(connectee ? `Manette connectée : ${id.split('(')[0].trim()}` : 'Manette déconnectée'),
      utilisation: () => $('#vue-jeu').classList.add('manette-physique'),
    });
    $('#controles').addEventListener('pointerdown', () => $('#vue-jeu').classList.remove('manette-physique'), { capture: true });

    brancherEvenements();
    afficherVue('bibliotheque');
    rendreBibliotheque();
    afficherAideInstallation();
    $('#demarrage').classList.add('termine');
    setTimeout(() => $('#demarrage').remove(), 400);
  } catch (e) {
    console.error(e);
    statut.textContent = '';
    $('#erreur-demarrage').hidden = false;
    $('#erreur-demarrage').textContent = e.message || String(e);
  }
}

demarrer();
