// AdvancePocket — catalogue de jeux homebrew gratuits et libres
// Uniquement des jeux dont les auteurs autorisent la libre distribution (licences vérifiées
// dans leurs dépôts). Les ROM ne sont pas incluses : chaque entrée renvoie vers la page
// de téléchargement officielle de l'auteur.

export const JEUX_CATALOGUE = [
  {
    id: 'ucity-advance',
    motif: /ucity.?adv/i, // reconnaît le fichier une fois importé
    titre: 'µCity Advance',
    auteur: 'Antonio Niño Díaz',
    systeme: 'GBA',
    genre: 'Gestion / city-builder',
    annee: 2021,
    description: "Construisez et gérez votre ville : zones résidentielles, commerces, industries, transports, budget et catastrophes. Un SimCity-like complet et soigné.",
    licence: 'GPL-3.0 (code), CC BY-NC-SA 4.0 (graphismes)',
    page: 'https://codeberg.org/SkyLyrac/ucity-advance/releases',
    source: 'https://github.com/AntonioND/ucity-advance',
    couleurs: ['#2f7d4a', '#7fcf6b'],
    icone: '🏙️',
  },
  {
    id: 'skyland',
    motif: /skyland/i, // reconnaît le fichier une fois importé
    titre: 'Skyland',
    auteur: 'Evan Bowman',
    systeme: 'GBA',
    genre: 'Stratégie / roguelike',
    annee: 2023,
    description: "Pilotez une forteresse volante : construisez des salles, gérez l'équipage et affrontez d'autres îles dans des combats tactiques en temps réel pausable.",
    licence: 'MPL-2.0',
    page: 'https://github.com/evanbowman/skyland-beta/releases',
    source: 'https://github.com/evanbowman/skyland',
    couleurs: ['#3a4a8c', '#8fb3ff'],
    icone: '🏝️',
  },
  {
    id: 'blind-jump',
    motif: /blind.?jump/i, // reconnaît le fichier une fois importé
    titre: 'Blind Jump',
    auteur: 'Evan Bowman',
    systeme: 'GBA',
    genre: 'Action / roguelike',
    annee: 2020,
    description: "Jeu d'action en vue de dessus : explorez des niveaux générés aléatoirement, combattez des robots et fuyez d'une planète à l'autre.",
    licence: 'MIT (code) — ROM GBA sous GPL',
    page: 'https://github.com/evanbowman/blind-jump-portable/releases',
    source: 'https://github.com/evanbowman/blind-jump-portable',
    couleurs: ['#5a2a6e', '#e07bd8'],
    icone: '🚀',
  },
  {
    id: 'ucity',
    motif: /^ucity(?!.?adv).*\.gbc$/i, // reconnaît le fichier une fois importé
    titre: 'µCity',
    auteur: 'Antonio Niño Díaz',
    systeme: 'GBC',
    genre: 'Gestion / city-builder',
    annee: 2017,
    description: "La version Game Boy Color originale de µCity : un city-builder étonnamment profond pour la console portable.",
    licence: 'GPL-3.0 (code), CC BY-SA 4.0 (graphismes et musique)',
    page: 'https://codeberg.org/SkyLyrac/ucity/releases',
    source: 'https://github.com/AntonioND/ucity',
    couleurs: ['#1f6f78', '#6fd3c9'],
    icone: '🏘️',
  },
  {
    id: 'tobu-tobu-girl',
    motif: /tobu/i, // reconnaît le fichier une fois importé
    titre: 'Tobu Tobu Girl',
    auteur: 'Tangram Games',
    systeme: 'GB',
    genre: 'Plateformes / arcade',
    annee: 2017,
    description: "Aidez Tobu à grimper toujours plus haut en rebondissant sur des ennemis pour rattraper son chat. Nerveux, mignon et très bien fini.",
    licence: 'MIT (code), CC BY 4.0 (graphismes, sons, musique)',
    page: 'https://github.com/SimonLarsen/tobutobugirl/releases',
    source: 'https://github.com/SimonLarsen/tobutobugirl',
    couleurs: ['#8a6d1f', '#f4d35e'],
    icone: '🐱',
  },
  {
    id: 'libbet',
    motif: /libbet/i, // reconnaît le fichier une fois importé
    titre: 'Libbet and the Magic Floor',
    auteur: 'Damian Yerrick',
    systeme: 'GB',
    genre: 'Réflexion',
    annee: 2018,
    description: "Faites rouler Libbet pour colorier chaque case du sol magique. Un casse-tête simple à comprendre et redoutable à maîtriser.",
    licence: 'zlib',
    page: 'https://github.com/pinobatch/libbet/releases',
    source: 'https://github.com/pinobatch/libbet',
    couleurs: ['#6b3a2a', '#f29e7c'],
    icone: '🧩',
  },
];

// Annuaires pour découvrir d'autres jeux homebrew
export const AUTRES_SOURCES = [
  {
    titre: 'Homebrew Hub (gbdev)',
    description: 'Des centaines de jeux homebrew Game Boy et Game Boy Color, classés par genre.',
    url: 'https://hh.gbdev.io',
  },
];
