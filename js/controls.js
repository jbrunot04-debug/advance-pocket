// AdvancePocket — manette tactile (multi-touch, glissement entre boutons, disposition éditable)
// et manettes physiques (MFi, Xbox, PlayStation… via l'API Gamepad).

import { Reglages } from './storage.js';
import { el, vibrer } from './ui.js';
import { svgIcone } from './icones.js';

// ---------- Définition des contrôles ----------
// l/h : taille de base en px ; touches : boutons GBA ; action : fonction de l'app ; turbo : bouton GBA en tir automatique
export const CONTROLES = [
  { id: 'dpad', type: 'dpad', l: 156, h: 156, libelle: 'Croix directionnelle' },
  { id: 'a', touches: ['A'], l: 74, h: 74, forme: 'rond', texte: 'A', libelle: 'A' },
  { id: 'b', touches: ['B'], l: 74, h: 74, forme: 'rond', texte: 'B', libelle: 'B' },
  { id: 'l', touches: ['L'], l: 100, h: 42, forme: 'epaule', texte: 'L', libelle: 'L' },
  { id: 'r', touches: ['R'], l: 100, h: 42, forme: 'epaule', texte: 'R', libelle: 'R' },
  { id: 'select', touches: ['Select'], l: 72, h: 30, forme: 'pilule', texte: 'SELECT', libelle: 'Select' },
  { id: 'start', touches: ['Start'], l: 72, h: 30, forme: 'pilule', texte: 'START', libelle: 'Start' },
  { id: 'menu', action: 'menu', l: 46, h: 46, forme: 'outil', icone: 'menu', libelle: 'Menu' },
  { id: 'rembobiner', action: 'rembobiner', l: 46, h: 46, forme: 'outil', icone: 'rembobiner', libelle: 'Rembobiner (maintenir)' },
  { id: 'avance', action: 'avance', l: 46, h: 46, forme: 'outil', icone: 'avance', libelle: 'Avance rapide' },
  { id: 'sauverRapide', action: 'sauverRapide', l: 46, h: 46, forme: 'outil', icone: 'sauver', libelle: 'Sauvegarde rapide', option: 'afficherSauvegardeRapide' },
  { id: 'chargerRapide', action: 'chargerRapide', l: 46, h: 46, forme: 'outil', icone: 'charger', libelle: 'Chargement rapide', option: 'afficherSauvegardeRapide' },
  { id: 'turboA', turbo: 'A', l: 50, h: 50, forme: 'rond petit', texte: 'A·T', libelle: 'Turbo A', option: 'afficherTurbo' },
  { id: 'turboB', turbo: 'B', l: 50, h: 50, forme: 'rond petit', texte: 'B·T', libelle: 'Turbo B', option: 'afficherTurbo' },
];

// Positions par défaut : centre du contrôle en fraction de la zone de contrôle
export const DISPOSITIONS_DEFAUT = {
  portrait: {
    l: { x: 0.15, y: 0.08 }, r: { x: 0.85, y: 0.08 },
    rembobiner: { x: 0.37, y: 0.08 }, menu: { x: 0.5, y: 0.08 }, avance: { x: 0.63, y: 0.08 },
    dpad: { x: 0.26, y: 0.46 },
    a: { x: 0.85, y: 0.38 }, b: { x: 0.66, y: 0.52 },
    turboA: { x: 0.88, y: 0.62 }, turboB: { x: 0.69, y: 0.74 },
    select: { x: 0.38, y: 0.86 }, start: { x: 0.62, y: 0.86 },
    sauverRapide: { x: 0.12, y: 0.88 }, chargerRapide: { x: 0.88, y: 0.88 },
  },
  paysage: {
    l: { x: 0.08, y: 0.1 }, r: { x: 0.92, y: 0.1 },
    rembobiner: { x: 0.06, y: 0.3 }, avance: { x: 0.94, y: 0.3 },
    menu: { x: 0.5, y: 0.93 },
    dpad: { x: 0.11, y: 0.6 },
    a: { x: 0.93, y: 0.52 }, b: { x: 0.84, y: 0.67 },
    turboA: { x: 0.95, y: 0.72 }, turboB: { x: 0.86, y: 0.86 },
    select: { x: 0.06, y: 0.93 }, start: { x: 0.94, y: 0.93 },
    sauverRapide: { x: 0.2, y: 0.93 }, chargerRapide: { x: 0.8, y: 0.93 },
  },
};

const DIRECTIONS = ['Right', 'Down', 'Left', 'Up'];

export class ManetteTactile {
  /**
   * @param {HTMLElement} conteneur
   * @param {{appuyer:(t:string)=>void, relacher:(t:string)=>void, action:(nom:string, enfonce:boolean)=>void}} rappels
   */
  constructor(conteneur, rappels) {
    this.conteneur = conteneur;
    this.rappels = rappels;
    this.elements = new Map();
    this.rects = [];
    this.pointeurs = new Map();      // pointerId -> Set(clés)
    this.compteurs = new Map();      // clé -> nombre de doigts
    this.turbos = new Map();         // bouton -> intervalle
    this.orientation = 'portrait';
    this.edition = false;
    this.selection = null;
    this.construire();
    this.ecouter();
  }

  construire() {
    this.conteneur.replaceChildren();
    for (const def of CONTROLES) {
      let element;
      if (def.type === 'dpad') {
        element = el('div', { class: 'ctl dpad', 'aria-label': def.libelle }, [
          el('div', { class: 'dpad-croix' }, [
            el('span', { class: 'dpad-fleche haut' }), el('span', { class: 'dpad-fleche bas' }),
            el('span', { class: 'dpad-fleche gauche' }), el('span', { class: 'dpad-fleche droite' }),
          ]),
        ]);
      } else {
        element = def.icone
          ? el('div', { class: `ctl bouton ${def.forme}`, 'aria-label': def.libelle, html: svgIcone(def.icone, 20) })
          : el('div', { class: `ctl bouton ${def.forme}`, 'aria-label': def.libelle }, def.texte);
      }
      element.dataset.id = def.id;
      this.elements.set(def.id, element);
      this.conteneur.append(element);
    }
    this.barreEdition = el('div', { class: 'barre-edition' }, [
      el('div', { class: 'barre-edition-titre' }, 'Glissez les boutons pour les déplacer'),
      el('div', { class: 'barre-edition-boutons' }, [
        el('button', { onclick: () => this.redimensionnerSelection(-0.1) }, 'Taille −'),
        el('button', { onclick: () => this.redimensionnerSelection(0.1) }, 'Taille +'),
        el('button', { onclick: () => this.basculerMasqueSelection() }, 'Masquer/Afficher'),
        el('button', { onclick: () => this.reinitialiserDisposition() }, 'Réinitialiser'),
        el('button', { class: 'primaire', onclick: () => this.quitterEdition() }, 'Terminé'),
      ]),
    ]);
    this.conteneur.append(this.barreEdition);
  }

  // ---------- Disposition ----------
  dispositionCourante() {
    const perso = Reglages.get('dispositions')[this.orientation] || {};
    const defaut = DISPOSITIONS_DEFAUT[this.orientation];
    const resultat = {};
    for (const def of CONTROLES) resultat[def.id] = { s: 1, masque: false, ...defaut[def.id], ...perso[def.id] };
    return resultat;
  }

  appliquerDisposition(orientation = this.orientation) {
    this.orientation = orientation;
    const disposition = this.dispositionCourante();
    const echelleGlobale = Reglages.get('tailleManette');
    this.conteneur.style.setProperty('--opacite', Reglages.get('opaciteManette'));
    this.conteneur.dataset.theme = Reglages.get('theme');

    for (const def of CONTROLES) {
      const e = this.elements.get(def.id);
      const p = disposition[def.id];
      const optionActive = !def.option || Reglages.get(def.option);
      const visible = optionActive && !p.masque;
      const echelle = p.s * echelleGlobale;
      e.style.left = `${p.x * 100}%`;
      e.style.top = `${p.y * 100}%`;
      e.style.width = `${def.l * echelle}px`;
      e.style.height = `${def.h * echelle}px`;
      e.style.fontSize = `${Math.round(Math.min(def.l, def.h) * echelle * (def.forme === 'pilule' ? 0.4 : def.forme?.includes('petit') ? 0.3 : 0.4))}px`;
      e.classList.toggle('masque', !visible);
      e.classList.toggle('masque-option', !optionActive);
      e.classList.toggle('selectionne', this.edition && this.selection === def.id);
    }
    requestAnimationFrame(() => this.mettreEnCacheRects());
  }

  mettreEnCacheRects() {
    this.rects = [];
    for (const def of CONTROLES) {
      const e = this.elements.get(def.id);
      if (e.classList.contains('masque')) continue;
      const r = e.getBoundingClientRect();
      if (!r.width) continue;
      // Zone de contact légèrement agrandie pour plus de confort
      const marge = def.type === 'dpad' ? r.width * 0.18 : Math.min(r.width, r.height) * 0.16;
      this.rects.push({ def, r, marge, cx: r.left + r.width / 2, cy: r.top + r.height / 2 });
    }
  }

  // ---------- Détection des touches ----------
  clesAuPoint(x, y) {
    const cles = new Set();
    for (const { def, r, marge, cx, cy } of this.rects) {
      if (x < r.left - marge || x > r.right + marge || y < r.top - marge || y > r.bottom + marge) continue;
      if (def.type === 'dpad') {
        const dx = x - cx;
        const dy = y - cy;
        const rayon = r.width / 2;
        if (Math.hypot(dx, dy) < rayon * 0.16) continue; // zone morte centrale
        // 8 secteurs : les diagonales donnent deux directions
        const angle = (Math.atan2(dy, dx) * 180) / Math.PI; // 0 = droite, 90 = bas
        const secteur = Math.round(((angle + 360) % 360) / 45) % 8;
        const principal = DIRECTIONS[Math.floor(secteur / 2)];
        cles.add(`gba:${principal}`);
        if (secteur % 2 === 1) cles.add(`gba:${DIRECTIONS[(Math.floor(secteur / 2) + 1) % 4]}`);
      } else if (def.touches) {
        def.touches.forEach((t) => cles.add(`gba:${t}`));
      } else if (def.action) {
        cles.add(`action:${def.action}`);
      } else if (def.turbo) {
        cles.add(`turbo:${def.turbo}`);
      }
    }
    return cles;
  }

  appliquerCles(idPointeur, nouvelles) {
    const anciennes = this.pointeurs.get(idPointeur) || new Set();
    let vibration = false;
    for (const c of anciennes) if (!nouvelles.has(c)) this.decrementer(c);
    for (const c of nouvelles) if (!anciennes.has(c)) { this.incrementer(c); vibration = true; }
    if (nouvelles.size) this.pointeurs.set(idPointeur, nouvelles);
    else this.pointeurs.delete(idPointeur);
    if (vibration && Reglages.get('vibrations')) vibrer();
  }

  incrementer(cle) {
    const n = (this.compteurs.get(cle) || 0) + 1;
    this.compteurs.set(cle, n);
    if (n === 1) this.declencher(cle, true);
  }

  decrementer(cle) {
    const n = (this.compteurs.get(cle) || 0) - 1;
    if (n <= 0) { this.compteurs.delete(cle); this.declencher(cle, false); }
    else this.compteurs.set(cle, n);
  }

  declencher(cle, enfonce) {
    const [type, nom] = cle.split(':');
    if (type === 'gba') enfonce ? this.rappels.appuyer(nom) : this.rappels.relacher(nom);
    else if (type === 'action') this.rappels.action(nom, enfonce);
    else if (type === 'turbo') this.basculerTurbo(nom, enfonce);
    this.mettreAJourVisuel();
  }

  basculerTurbo(bouton, actif) {
    clearInterval(this.turbos.get(bouton));
    this.turbos.delete(bouton);
    if (!actif) { this.rappels.relacher(bouton); return; }
    let enfonce = false;
    this.turbos.set(bouton, setInterval(() => {
      enfonce = !enfonce;
      enfonce ? this.rappels.appuyer(bouton) : this.rappels.relacher(bouton);
    }, 34));
  }

  mettreAJourVisuel() {
    const actifs = new Set(this.compteurs.keys());
    for (const def of CONTROLES) {
      const e = this.elements.get(def.id);
      if (def.type === 'dpad') {
        e.classList.toggle('haut', actifs.has('gba:Up'));
        e.classList.toggle('bas', actifs.has('gba:Down'));
        e.classList.toggle('gauche', actifs.has('gba:Left'));
        e.classList.toggle('droite', actifs.has('gba:Right'));
      } else {
        const cle = def.touches ? `gba:${def.touches[0]}` : def.action ? `action:${def.action}` : `turbo:${def.turbo}`;
        e.classList.toggle('enfonce', actifs.has(cle));
      }
    }
  }

  /** Relâche tout (changement d'orientation, ouverture du menu…). */
  toutRelacher() {
    for (const id of [...this.pointeurs.keys()]) this.appliquerCles(id, new Set());
    this.compteurs.clear();
    for (const b of [...this.turbos.keys()]) this.basculerTurbo(b, false);
    this.mettreAJourVisuel();
  }

  ecouter() {
    const c = this.conteneur;
    const gerer = (e) => {
      if (this.edition) return this.gererEdition(e);
      if (e.target.closest('.barre-edition')) return;
      e.preventDefault();
      if (e.type === 'pointerup' || e.type === 'pointercancel') {
        this.appliquerCles(e.pointerId, new Set());
      } else {
        if (e.type === 'pointerdown' && !this.rects.length) this.mettreEnCacheRects();
        this.appliquerCles(e.pointerId, this.clesAuPoint(e.clientX, e.clientY));
      }
    };
    ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'].forEach((t) => c.addEventListener(t, gerer, { passive: false }));
    c.addEventListener('contextmenu', (e) => e.preventDefault());
    // Empêche le zoom / la sélection de texte sur iOS
    c.addEventListener('touchstart', (e) => { if (!e.target.closest('.barre-edition')) e.preventDefault(); }, { passive: false });
    window.addEventListener('blur', () => this.toutRelacher());
  }

  // ---------- Mode édition de la disposition ----------
  entrerEdition() {
    this.toutRelacher();
    this.edition = true;
    this.selection = null;
    this.conteneur.classList.add('edition');
    this.appliquerDisposition();
  }

  quitterEdition() {
    this.edition = false;
    this.selection = null;
    this.glisser = null;
    this.conteneur.classList.remove('edition');
    this.appliquerDisposition();
    this.rappels.finEdition?.();
  }

  sauverControle(id, champs) {
    const dispositions = structuredClone(Reglages.get('dispositions'));
    dispositions[this.orientation] = dispositions[this.orientation] || {};
    const actuel = this.dispositionCourante()[id];
    dispositions[this.orientation][id] = { x: actuel.x, y: actuel.y, s: actuel.s, masque: actuel.masque, ...champs };
    Reglages.set('dispositions', dispositions);
  }

  gererEdition(e) {
    if (e.target.closest('.barre-edition')) return;
    e.preventDefault();
    const zone = this.conteneur.getBoundingClientRect();
    if (e.type === 'pointerdown') {
      const cible = e.target.closest('.ctl');
      if (!cible) { this.selection = null; this.appliquerDisposition(); return; }
      const id = cible.dataset.id;
      const p = this.dispositionCourante()[id];
      this.selection = id;
      this.glisser = {
        id, pointeur: e.pointerId,
        decalageX: e.clientX - (zone.left + p.x * zone.width),
        decalageY: e.clientY - (zone.top + p.y * zone.height),
      };
      this.appliquerDisposition();
    } else if (e.type === 'pointermove' && this.glisser && e.pointerId === this.glisser.pointeur) {
      const x = Math.min(1, Math.max(0, (e.clientX - this.glisser.decalageX - zone.left) / zone.width));
      const y = Math.min(1, Math.max(0, (e.clientY - this.glisser.decalageY - zone.top) / zone.height));
      const element = this.elements.get(this.glisser.id);
      element.style.left = `${x * 100}%`;
      element.style.top = `${y * 100}%`;
      this.glisser.x = x;
      this.glisser.y = y;
    } else if ((e.type === 'pointerup' || e.type === 'pointercancel') && this.glisser) {
      if (this.glisser.x !== undefined) this.sauverControle(this.glisser.id, { x: this.glisser.x, y: this.glisser.y });
      this.glisser = null;
      this.appliquerDisposition();
    }
  }

  redimensionnerSelection(delta) {
    if (!this.selection) return;
    const s = this.dispositionCourante()[this.selection].s;
    this.sauverControle(this.selection, { s: Math.min(2.2, Math.max(0.5, +(s + delta).toFixed(2))) });
    this.appliquerDisposition();
  }

  basculerMasqueSelection() {
    if (!this.selection) return;
    this.sauverControle(this.selection, { masque: !this.dispositionCourante()[this.selection].masque });
    this.appliquerDisposition();
  }

  reinitialiserDisposition() {
    const dispositions = structuredClone(Reglages.get('dispositions'));
    dispositions[this.orientation] = {};
    Reglages.set('dispositions', dispositions);
    this.selection = null;
    this.appliquerDisposition();
  }
}

// ---------- Manettes physiques (API Gamepad, disposition « standard ») ----------
const CORRESPONDANCE_MANETTE = {
  0: 'gba:B', 1: 'gba:A', 2: 'action:rembobiner', 3: 'action:avanceMaintien',
  4: 'gba:L', 5: 'gba:R', 6: 'gba:L', 7: 'gba:R',
  8: 'gba:Select', 9: 'gba:Start',
  12: 'gba:Up', 13: 'gba:Down', 14: 'gba:Left', 15: 'gba:Right',
  16: 'action:menu',
};

export class ManettesPhysiques {
  constructor(rappels) {
    this.rappels = rappels;
    this.etat = new Set();
    this.actif = false;
    window.addEventListener('gamepadconnected', (e) => {
      this.rappels.connexion?.(e.gamepad.id, true);
      this.demarrer();
    });
    window.addEventListener('gamepaddisconnected', (e) => this.rappels.connexion?.(e.gamepad.id, false));
  }

  demarrer() {
    if (this.actif) return;
    this.actif = true;
    const boucle = () => {
      if (!this.actif) return;
      this.lire();
      requestAnimationFrame(boucle);
    };
    requestAnimationFrame(boucle);
  }

  arreter() {
    this.actif = false;
    for (const c of this.etat) this.emettre(c, false);
    this.etat.clear();
  }

  lire() {
    const manettes = navigator.getGamepads ? [...navigator.getGamepads()].filter(Boolean) : [];
    if (!manettes.length) return;
    const actuel = new Set();
    for (const m of manettes) {
      m.buttons.forEach((b, i) => {
        if ((b.pressed || b.value > 0.5) && CORRESPONDANCE_MANETTE[i]) actuel.add(CORRESPONDANCE_MANETTE[i]);
      });
      const [ax = 0, ay = 0] = m.axes;
      if (ax < -0.5) actuel.add('gba:Left');
      if (ax > 0.5) actuel.add('gba:Right');
      if (ay < -0.5) actuel.add('gba:Up');
      if (ay > 0.5) actuel.add('gba:Down');
    }
    for (const c of this.etat) if (!actuel.has(c)) this.emettre(c, false);
    for (const c of actuel) if (!this.etat.has(c)) this.emettre(c, true);
    if (actuel.size && !this.etat.size) this.rappels.utilisation?.();
    this.etat = actuel;
  }

  emettre(cle, enfonce) {
    const [type, nom] = cle.split(':');
    if (type === 'gba') enfonce ? this.rappels.appuyer(nom) : this.rappels.relacher(nom);
    else this.rappels.action(nom, enfonce);
  }
}
