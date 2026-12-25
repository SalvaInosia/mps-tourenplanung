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
export const abmelden = () => sb?.auth.signOut();
async function rpc(name, args) {
  const { data, error } = await mitZeit(sb.rpc(name, args), 60000);
  if (error) throw new Error(/Could not find the function|does not exist/i.test(error.message) ? 'Der Server ist für die Montage-App noch nicht eingerichtet.' : /fetch|network|load failed/i.test(error.message) ? 'Keine Verbindung zum Server.' : error.message);
  return data;
}
export const ich = () => rpc('montage_ich');
export const auftraege = nr => rpc('montage_auftraege', { p_monteur: nr });
export const stammdaten = () => rpc('montage_stammdaten');
export const setzeStammdaten = d => rpc('montage_stammdaten_setzen', { p_daten: d });
export async function sende(rueck, holeFoto) {
  const ordner = rueck.datei.replace(/\.XML$/i, '');
  for (const f of rueck.fotos) {
    if (rueck.hoch?.includes(f)) continue;
    const x = await holeFoto(f);
    if (!x) throw new Error('Foto ' + f + ' fehlt auf diesem Gerät.');
    const { error } = await mitZeit(sb.storage.from('montage-fotos').upload(ordner + '/' + f, x.blob, { contentType: 'image/jpeg', upsert: false }), 120000);
    if (error && !/exist|duplicate/i.test(error.message)) throw new Error('Foto-Übertragung: ' + error.message);
    (rueck.hoch ||= []).push(f);
  }
  return rpc('montage_abgeben', { p_auftrag_id: rueck.serverId ?? null, p_datei: rueck.datei, p_inhalt: rueck.xml, p_fotos: rueck.fotos, p_monteur: rueck.mitaNr, p_teil: !!rueck.teil, p_rest: rueck.rest || null });
}
