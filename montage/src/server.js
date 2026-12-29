// Verbindung zur Tourenplanung (Supabase). Gleiche Anmeldung und gleiche Verbindungsdaten wie in der Tourenplanung.
import { createClient } from '@supabase/supabase-js';
let sb = null;
const lies = () => { try { return JSON.parse(localStorage.getItem('tp_cfg') || 'null'); } catch { return null; } };
const mitZeit = (p, ms = 25000) => { let t; return Promise.race([p, new Promise((_, x) => { t = setTimeout(() => x(new Error('Keine Verbindung zum Server.')), ms); })]).finally(() => clearTimeout(t)); };
export const verbunden = () => !!sb;
export async function start() {
  let c = lies();
  if (!c?.url && /^https?:$/.test(location.protocol)) {
    try { const r = await mitZeit(fetch('/tp-config.json', { cache: 'no-store' }), 5000); if (r.ok) { const j = await r.json(); if (/^https:\/\/\S+$/.test(j.url || '') && j.key) { c = { url: j.url, key: j.key }; localStorage.setItem('tp_cfg', JSON.stringify(c)); } } } catch { /* ohne Verbindung weiter */ }
  }
  if (c?.url && c.key) sb = createClient(c.url, c.key);
  return !!sb;
}
export async function sitzung() { if (!sb) return null; const { data } = await sb.auth.getSession(); return data.session; }
export async function anmelden(email, password) {
  const { error } = await mitZeit(sb.auth.signInWithPassword({ email, password }));
  if (error) throw new Error(/invalid login/i.test(error.message) ? 'E-Mail oder Passwort stimmt nicht.' : /fetch|network|load failed/i.test(error.message) ? 'Keine Verbindung zum Server.' : error.message);
}
// Nur dieses Gerät abmelden: ohne „local“ meldet Supabase dieselbe Person auf allen Geräten ab
export const abmelden = () => sb?.auth.signOut({ scope: 'local' });
export const ABGEMELDET = 'Du bist nicht mehr angemeldet.';
// Ohne Anmeldung nichts übertragen, sonst lehnt der Server die Fotos mit einer unverständlichen Meldung ab
async function braucheSitzung() {
  const { data, error } = await mitZeit(sb.auth.getSession());
  if (!data.session) throw new Error(!navigator.onLine || /fetch|network|load failed/i.test(error?.message || '') ? 'Keine Verbindung zum Server.' : ABGEMELDET);
}
async function rpc(name, args) {
  const { data, error } = await mitZeit(sb.rpc(name, args), 60000);
  if (error) throw new Error(/Could not find the function|does not exist/i.test(error.message) ? 'Der Server ist für die Montage-App noch nicht eingerichtet.' : /fetch|network|load failed/i.test(error.message) ? 'Keine Verbindung zum Server.' : error.message);
  return data;
}
export const ich = () => rpc('montage_ich');
export const auftraege = nr => rpc('montage_auftraege', { p_monteur: nr });
export const stammdaten = () => rpc('montage_stammdaten');
export const heizkoerper = () => rpc('montage_heizkoerper');
export const setzeStammdaten = d => rpc('montage_stammdaten_setzen', { p_daten: d });
let kopieren = true;
// Schon gesicherte Fotos kopiert der Server selbst, das spart die zweite Übertragung über das Handynetz
async function kopiere(nr, f, ziel) {
  if (!kopieren) return false;
  const { error } = await mitZeit(sb.storage.from('montage-fotos').copy('sicherung/' + nr + '/' + f, ziel)).catch(e => ({ error: e }));
  if (error && !/exist|duplicate/i.test(error.message || '')) { if (!/not.?found|Verbindung|fetch|network/i.test(error.message || '')) kopieren = false; return false; }
  return !error;
}
export async function sende(rueck, holeFoto) {
  await braucheSitzung();
  const ordner = rueck.datei.replace(/\.XML$/i, '');
  for (const f of [...rueck.fotos, ...(rueck.unterschriften || []).map(u => u.f)]) {
    if (rueck.hoch?.includes(f)) continue;
    if (rueck.gesichert?.includes(f) && await kopiere(rueck.mitaNr, f, ordner + '/' + f)) { (rueck.hoch ||= []).push(f); continue; }
    const x = await holeFoto(f);
    if (!x) throw new Error('Foto ' + f + ' fehlt auf diesem Gerät.');
    const { error } = await mitZeit(sb.storage.from('montage-fotos').upload(ordner + '/' + f, x.blob, { contentType: 'image/jpeg', upsert: false }), 120000);
    if (error && !/exist|duplicate/i.test(error.message)) throw new Error('Foto-Übertragung: ' + error.message);
    (rueck.hoch ||= []).push(f);
  }
  return rpc('montage_abgeben', { p_auftrag_id: rueck.serverId ?? null, p_datei: rueck.datei, p_inhalt: rueck.xml, p_fotos: rueck.fotos, p_monteur: rueck.mitaNr, p_teil: !!rueck.teil, p_rest: rueck.rest || null, p_pruefung: rueck.pruefung || [], p_erf: rueck.erf || null, p_unterschriften: rueck.unterschriften || [] });
}
export const rueckstand = nr => rpc('montage_rueckstand', { p_monteur: nr });

// ───────── Laufende Sicherung und gemeinsame Artikel ─────────
export async function fotoSichern(nr, f, blob) {
  await braucheSitzung();
  const { error } = await mitZeit(sb.storage.from('montage-fotos').upload('sicherung/' + nr + '/' + f, blob, { contentType: 'image/jpeg', upsert: false }), 120000);
  if (error && !/exist|duplicate/i.test(error.message)) throw new Error('Foto-Sicherung: ' + error.message);
}
export async function fotoLaden(nr, f) { const { data, error } = await mitZeit(sb.storage.from('montage-fotos').download('sicherung/' + nr + '/' + f), 120000); if (error || !data) throw new Error('Foto ' + f + ' konnte nicht geladen werden.'); return data; }
export const sichern = o => rpc('montage_sichern', { p_monteur: o.nr, p_auftrag_id: o.auftragId, p_datei: o.datei, p_geraet: o.geraet, p_basis: o.basis || 0, p_xml: o.xml, p_erf: o.erf, p_fotos: o.fotos, p_teilfix: !!o.teilFix, p_zwang: !!o.zwang });
export const sicherungen = nr => rpc('montage_sicherungen', { p_monteur: nr });
export const sicherungHolen = (nr, datei) => rpc('montage_sicherung_holen', { p_monteur: nr, p_datei: datei });
export const artikelAbgleich = (ops, anlagen) => rpc('montage_artikel_abgleich', { p_ops: ops, p_anlagen: anlagen });

// ───────── Funkschlüssel ─────────
export const funkSetzen = (l, ersetzen) => rpc('montage_funk_setzen', { p_liste: l, p_ersetzen: !!ersetzen });
export const funkListe = q => rpc('montage_funk_liste', { p_suche: q || '' });
export const funkWeg = id => rpc('montage_funk_weg', { p_id: id });
export const funkBund = nrn => rpc('montage_funk_bund', { p_nrn: nrn });

// ───────── Heizraum und Nutzergruppen ─────────
export const gruppen = anlagen => rpc('montage_gruppen', { p_anlagen: anlagen });
export const gruppeSetzen = g => rpc('montage_gruppe_setzen', { p_id: g.id ?? null, p_anlage: g.a, p_adr: g.adr || '', p_art: g.art, p_bez: g.bez || '', p_nr: g.nr || '' });
export const gruppeWeg = id => rpc('montage_gruppe_weg', { p_id: id });
export const heizungSetzen = h => rpc('montage_heizung_setzen', { p_anlage: h.a, p_adr: h.adr || '', p_gk_hz: h.gk_hz ?? null, p_gk_ww: h.gk_ww ?? null, p_beginn: h.beginn || null });
export const gruppeKlaeren = (rueck, nr, g) => rpc('montage_gruppe_klaeren', { p_rueck: rueck, p_nr: nr, p_gruppe: g.id ?? null, p_art: g.art, p_bez: g.bez || '' });

// ───────── Messstellen ohne Zähler ─────────
export const ohneListe = () => rpc('montage_ohne_liste', {});
export const ohneAngelegt = (rueck, ne, nr, da) => rpc('montage_ohne_angelegt', { p_rueck: rueck, p_ne: ne, p_nr: nr, p_da: da });

// ───────── Büro ─────────
const SPALTEN = 'id,auftrag_id,auftrag_nr,datei,monteur_nr,teil,status,ohne_xml,pruefung,notiz,fehler,erstellt_am,entschieden_am,geschrieben_am,eingelesen_am,verschoben_am';
// Zahl am Umschalter der Montage-App
export async function wartend() { const { count, error } = await mitZeit(sb.from('montage_rueck').select('id', { count: 'exact', head: true }).eq('status', 'pruefung')); if (error) throw new Error(error.message); return count; }
export async function rueckListe() {
  const { data, error } = await mitZeit(sb.from('montage_rueck').select(SPALTEN).order('id', { ascending: false }).limit(300)); if (error) throw new Error(error.message);
  // Wartende dürfen nie aus der Liste fallen, auch wenn sie alt sind
  const w = await mitZeit(sb.from('montage_rueck').select(SPALTEN).in('status', ['pruefung', 'offen']).order('id').limit(1000)); if (w.error) throw new Error(w.error.message);
  return [...new Map([...w.data, ...data].map(x => [x.id, x])).values()];
}
export async function rueckDetail(id) {
  const { data, error } = await mitZeit(sb.from('montage_rueck').select('id,inhalt,erf,fotos,unterschriften,auftrag_id,xml_eingang(inhalt)').eq('id', id).single()); if (error) throw new Error(error.message); return data;
}
export async function fotoLinks(datei, fotos) {
  if (!fotos.length) return new Map(); const o = datei.replace(/\.XML$/i, '') + '/', { data, error } = await mitZeit(sb.storage.from('montage-fotos').createSignedUrls(fotos.map(f => o + f), 3600));
  if (error) throw new Error(error.message); return new Map(data.map((x, i) => [fotos[i], x.signedUrl]).filter(x => x[1]));
}
export const altListe = () => rpc('montage_alt_liste', {});
export const altEingelesen = id => rpc('montage_alt_eingelesen', { p_id: id });
export const entscheide = (id, was, notiz) => rpc('montage_entscheiden', { p_id: id, p_was: was, p_notiz: notiz || '' });
// Nachtermine
export const terminLage = (nr, auftragId) => rpc('montage_termin_lage', { p_monteur: nr, p_auftrag_id: auftragId });
export const nachterminBuchen = x => rpc('montage_nachtermin_buchen', { p_monteur: x.nr, p_auftrag_id: x.auftragId, p_schluessel: x.key, p_ressource: x.wer, p_tag: x.tag, p_von: x.von, p_bis: x.bis, p_offen: x.offen, p_informieren: x.informieren, p_mitbringen: x.mit, p_ergebnis: x.ergebnis });
export const nachtermine = nr => rpc('montage_nachtermine', { p_monteur: nr });
export const nachterminEntscheiden = (id, was) => rpc('montage_nachtermin_entscheiden', { p_id: id, p_was: was });
