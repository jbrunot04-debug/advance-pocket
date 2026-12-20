import { svgIcone } from './icones.js';

// AdvancePocket — utilitaires d'interface : éléments, toasts, panneaux, vibrations, partage

/** Crée un élément DOM : el('button', {class:'x', onclick}, ['texte', autreElement]) */
export function el(tag, attrs = {}, enfants = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(e.style, v);
    else if (k === 'html') e.innerHTML = v;
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(enfants)) {
    if (c === null || c === undefined || c === false) continue;
    e.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return e;
}

// ---------- Toast ----------
let minuteurToast = null;
export function toast(message, { action, surAction, duree = 2200 } = {}) {
  const t = document.getElementById('toast');
  t.replaceChildren(el('span', {}, message));
  if (action) {
    t.append(el('button', {
      class: 'toast-action',
      onclick: () => { t.classList.remove('visible'); surAction?.(); },
    }, action));
  }
  t.classList.add('visible');
  clearTimeout(minuteurToast);
  minuteurToast = setTimeout(() => t.classList.remove('visible'), action ? Math.max(duree, 4500) : duree);
}

// ---------- Panneaux (bottom sheets) empilables ----------
const pile = [];
let surFermeture = null;

function rendrePanneau() {
  const fond = document.getElementById('sheet-backdrop');
  const panneau = document.getElementById('sheet');
  if (!pile.length) {
    fond.classList.remove('visible');
    document.body.classList.remove('panneau-ouvert');
    return;
  }
  const page = pile[pile.length - 1];
  const entete = el('div', { class: 'sheet-header' }, [
    el('div', { class: 'sheet-poignee', 'aria-hidden': 'true' }),
    pile.length > 1
      ? el('button', { class: 'sheet-back', onclick: () => retourPanneau(), html: `${svgIcone('retour', 20)}<span>Retour</span>` })
      : el('span'),
    el('h2', { id: 'titre-panneau' }, page.titre),
    el('button', { class: 'sheet-close', 'aria-label': 'Fermer', onclick: () => fermerPanneau(), html: svgIcone('fermer', 16) }),
  ]);
  const corps = el('div', { class: 'sheet-body' });
  corps.append(typeof page.contenu === 'function' ? page.contenu() : page.contenu);
  panneau.replaceChildren(entete, corps);
  panneau.setAttribute('aria-labelledby', 'titre-panneau');
  document.body.classList.add('panneau-ouvert');
  fond.classList.add('visible');
}

/** Ouvre un panneau (remplace la pile). */
export function ouvrirPanneau(titre, contenu, { onClose } = {}) {
  pile.length = 0;
  pile.push({ titre, contenu });
  surFermeture = onClose || null;
  rendrePanneau();
}

/** Empile une sous-page dans le panneau ouvert. */
export function pousserPanneau(titre, contenu) {
  pile.push({ titre, contenu });
  rendrePanneau();
}

/** Redessine la page courante (après modification de données). */
export function rafraichirPanneau() {
  if (pile.length) rendrePanneau();
}

export function retourPanneau() {
  pile.pop();
  if (!pile.length) return fermerPanneau();
  rendrePanneau();
}

export function fermerPanneau() {
  pile.length = 0;
  rendrePanneau();
  const f = surFermeture;
  surFermeture = null;
  f?.();
}

export const panneauOuvert = () => pile.length > 0;

export function initialiserPanneaux() {
  const fond = document.getElementById('sheet-backdrop');
  const panneau = document.getElementById('sheet');
  fond.addEventListener('click', (e) => { if (e.target === fond) fermerPanneau(); });

  // Glisser l'en-tête vers le bas pour fermer (comme les panneaux iOS)
  let depart = null;
  panneau.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.sheet-header') || e.target.closest('button')) return;
    depart = { y: e.clientY, t: performance.now() };
    panneau.setPointerCapture(e.pointerId);
    panneau.style.transition = 'none';
  });
  panneau.addEventListener('pointermove', (e) => {
    if (!depart) return;
    const dy = Math.max(0, e.clientY - depart.y);
    panneau.style.transform = `translateY(${dy}px)`;
  });
  const fin = (e) => {
    if (!depart) return;
    const dy = e.clientY - depart.y;
    const vitesse = dy / Math.max(1, performance.now() - depart.t);
    depart = null;
    panneau.style.transition = '';
    panneau.style.transform = '';
    if (dy > 120 || (dy > 40 && vitesse > 0.6)) fermerPanneau();
  };
  panneau.addEventListener('pointerup', fin);
  panneau.addEventListener('pointercancel', fin);
}

// ---------- Retour haptique ----------
// Safari iOS 18+ : un clic sur un <input type=checkbox switch> déclenche une vibration légère.
let etiquetteHaptique = null;
export function vibrer() {
  try {
    if (navigator.vibrate) { navigator.vibrate(12); return; }
    if (!etiquetteHaptique) {
      const entree = el('input', { type: 'checkbox', switch: true, 'aria-hidden': 'true', tabindex: '-1' });
      etiquetteHaptique = el('label', { class: 'haptic-hidden', 'aria-hidden': 'true' }, [entree]);
      document.body.append(etiquetteHaptique);
    }
    etiquetteHaptique.click();
  } catch (e) { /* non disponible */ }
}

// ---------- Partage / téléchargement de fichiers ----------
export async function partagerFichier(blob, nom) {
  const fichier = new File([blob], nom, { type: blob.type || 'application/octet-stream' });
  if (navigator.canShare && navigator.canShare({ files: [fichier] })) {
    try {
      await navigator.share({ files: [fichier], title: nom });
      return;
    } catch (e) {
      if (e.name === 'AbortError') return;
    }
  }
  const url = URL.createObjectURL(blob);
  const a = el('a', { href: url, download: nom });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/** Ouvre le sélecteur de fichiers et renvoie les fichiers choisis. */
export function choisirFichiers({ multiple = false } = {}) {
  return new Promise((resolve) => {
    const entree = el('input', { type: 'file', class: 'hidden-input' });
    if (multiple) entree.multiple = true;
    entree.addEventListener('change', () => {
      resolve([...entree.files]);
      entree.remove();
    }, { once: true });
    document.body.append(entree);
    entree.click();
  });
}

// ---------- Formatage ----------
export function tailleLisible(octets) {
  if (octets < 1024) return `${octets} o`;
  if (octets < 1024 * 1024) return `${(octets / 1024).toFixed(1)} Ko`;
  if (octets < 1024 ** 3) return `${(octets / 1024 / 1024).toFixed(1)} Mo`;
  return `${(octets / 1024 ** 3).toFixed(2)} Go`;
}

export function dateRelative(horodatage) {
  if (!horodatage) return 'Jamais joué';
  const s = (Date.now() - horodatage) / 1000;
  if (s < 60) return "À l'instant";
  if (s < 3600) return `Il y a ${Math.floor(s / 60)} min`;
  if (s < 86400) return `Il y a ${Math.floor(s / 3600)} h`;
  if (s < 86400 * 7) return `Il y a ${Math.floor(s / 86400)} j`;
  return new Date(horodatage).toLocaleDateString('fr-FR');
}

export function dureeLisible(secondes) {
  if (!secondes) return '0 min';
  const h = Math.floor(secondes / 3600);
  const m = Math.floor((secondes % 3600) / 60);
  return h ? `${h} h ${String(m).padStart(2, '0')}` : `${m} min`;
}
