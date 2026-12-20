// AdvancePocket — ZIP minimal (écriture sans compression, lecture stockée/deflate)
// Utilisé pour la sauvegarde/restauration complète des données.

const TABLE_CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(donnees) {
  let c = 0xffffffff;
  for (let i = 0; i < donnees.length; i++) c = TABLE_CRC[(c ^ donnees[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Crée un ZIP (méthode « stored »).
 * @param {{nom: string, donnees: Uint8Array}[]} fichiers
 * @returns {Blob}
 */
export function creerZip(fichiers) {
  const encodeur = new TextEncoder();
  const morceaux = [];
  const central = [];
  let decalage = 0;
  const d = new Date();
  const heureDos = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const dateDos = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();

  for (const f of fichiers) {
    const nom = encodeur.encode(f.nom);
    const crc = crc32(f.donnees);
    const taille = f.donnees.length;

    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);
    local.setUint16(6, 0x0800, true); // noms en UTF-8
    local.setUint16(8, 0, true);
    local.setUint16(10, heureDos, true);
    local.setUint16(12, dateDos, true);
    local.setUint32(14, crc, true);
    local.setUint32(18, taille, true);
    local.setUint32(22, taille, true);
    local.setUint16(26, nom.length, true);
    morceaux.push(local.buffer, nom, f.donnees);

    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true);
    c.setUint16(4, 20, true);
    c.setUint16(6, 20, true);
    c.setUint16(8, 0x0800, true);
    c.setUint16(12, heureDos, true);
    c.setUint16(14, dateDos, true);
    c.setUint32(16, crc, true);
    c.setUint32(20, taille, true);
    c.setUint32(24, taille, true);
    c.setUint16(28, nom.length, true);
    c.setUint32(42, decalage, true);
    central.push(c.buffer, nom);

    decalage += 30 + nom.length + taille;
  }

  const tailleCentral = central.reduce((s, b) => s + (b.byteLength ?? b.length), 0);
  const fin = new DataView(new ArrayBuffer(22));
  fin.setUint32(0, 0x06054b50, true);
  fin.setUint16(8, fichiers.length, true);
  fin.setUint16(10, fichiers.length, true);
  fin.setUint32(12, tailleCentral, true);
  fin.setUint32(16, decalage, true);

  return new Blob([...morceaux, ...central, fin.buffer], { type: 'application/zip' });
}

async function inflerBrut(donnees) {
  const flux = new Blob([donnees]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(flux).arrayBuffer());
}

/**
 * Lit un ZIP et renvoie la liste de ses fichiers.
 * @param {ArrayBuffer} tampon
 * @returns {Promise<{nom: string, donnees: Uint8Array}[]>}
 */
export async function lireZip(tampon) {
  const vue = new DataView(tampon);
  const octets = new Uint8Array(tampon);
  const decodeur = new TextDecoder();

  // Recherche de la fin du répertoire central
  let fin = -1;
  for (let i = octets.length - 22; i >= Math.max(0, octets.length - 65557); i--) {
    if (vue.getUint32(i, true) === 0x06054b50) { fin = i; break; }
  }
  if (fin < 0) throw new Error('Fichier ZIP invalide');

  const nombre = vue.getUint16(fin + 10, true);
  let p = vue.getUint32(fin + 16, true);
  const resultat = [];

  for (let n = 0; n < nombre; n++) {
    if (vue.getUint32(p, true) !== 0x02014b50) throw new Error('Répertoire ZIP corrompu');
    const methode = vue.getUint16(p + 10, true);
    const tailleCompressee = vue.getUint32(p + 20, true);
    const longNom = vue.getUint16(p + 28, true);
    const longExtra = vue.getUint16(p + 30, true);
    const longComm = vue.getUint16(p + 32, true);
    const decalageLocal = vue.getUint32(p + 42, true);
    const nom = decodeur.decode(octets.subarray(p + 46, p + 46 + longNom));
    p += 46 + longNom + longExtra + longComm;

    if (nom.endsWith('/')) continue;
    const lNom = vue.getUint16(decalageLocal + 26, true);
    const lExtra = vue.getUint16(decalageLocal + 28, true);
    const debut = decalageLocal + 30 + lNom + lExtra;
    const brut = octets.slice(debut, debut + tailleCompressee);

    let donnees;
    if (methode === 0) donnees = brut;
    else if (methode === 8) donnees = await inflerBrut(brut);
    else throw new Error(`Méthode de compression non gérée (${methode}) pour ${nom}`);
    resultat.push({ nom, donnees });
  }
  return resultat;
}
