// Supabase Edge Function „montage-ausgang“: gibt fertige Rückläufer der Montage-App an das Skript auf dem AbSys-Server.
// Anmeldung wie bei „absys-eingang“: Kopfzeile X-Absys-Token (verify_jwt muss ausgeschaltet sein).
// GET  → { konfig, rueck: [{ id, datei, inhalt, fotos: [{ name, url }] }], warten: [{ id, datei }] }   (inhalt null = nur Fotos)
// POST { id, ok, fehler } → Quittung    POST { id, eingelesen: true } → AbSys hat die Datei verarbeitet
// GET liefert außerdem verschieben: [{ art, id, datei }] (Einlesen bestätigt, Datei darf nach Data)
// POST { ablage: art, id, fehler } → Datei liegt in Data oder Fehler    POST { ordner: [{ datei, zeit }] } → was im Importordner liegt
// Fotos werden aus der Cloud gelöscht, sobald sie auf dem Server liegen oder der Rücklauf zurück an den Monteur ging.
import { createClient } from 'npm:@supabase/supabase-js@2';

const J = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' };
const antwort = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: J });
const sha256 = async (s: string) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const gleich = (a: string, b: string) => { if (a.length !== b.length) return false; let x = 0; for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i); return x === 0; };

Deno.serve(async (req: Request) => {
  try {
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
    const tok = (req.headers.get('x-absys-token') || '').trim();
    if (!/^[A-Za-z0-9_-]{32,128}$/.test(tok)) return antwort({ fehler: 'Schlüssel fehlt oder ungültig.' }, 401);
    const k = await sb.from('konfig').select('schluessel,wert').in('schluessel', ['absys_token_sha256', 'absys']);
    if (k.error) return antwort({ fehler: 'Datenbank: ' + k.error.message }, 500);
    const kv = new Map((k.data || []).map((x: any) => [x.schluessel, x.wert]));
    const soll = String(kv.get('absys_token_sha256') || '');
    if (!soll || !gleich(await sha256(tok), soll)) return antwort({ fehler: 'Schlüssel ungültig.' }, 401);

    const raeumeAuf = async () => {
      const r = await sb.from('montage_rueck').select('id,datei,fotos').in('status', ['geschrieben', 'zurueck']).eq('fotos_weg', false).order('id').limit(20);
      for (const x of r.data || []) {
        const e = x.fotos?.length ? await sb.storage.from('montage-fotos').remove(x.fotos.map((f: string) => x.datei.replace(/\.XML$/, '') + '/' + f)) : { error: null };
        if (!e.error) await sb.from('montage_rueck').update({ fotos_weg: true }).eq('id', x.id);
      }
      // Fotos der laufenden Sicherung, die niemand mehr braucht
      const m = await sb.rpc('montage_sicherung_muell');
      if (!m.error && m.data?.length) await sb.storage.from('montage-fotos').remove(m.data);
    };
    if (req.method === 'GET') {
      await raeumeAuf();
      let cfg: any = {}; try { cfg = JSON.parse(String(kv.get('absys') || '{}')); } catch { cfg = {}; }
      const r = await sb.from('montage_rueck').select('id,datei,inhalt,fotos,ohne_xml').eq('status', 'offen').order('id').limit(10);
      if (r.error) return antwort({ fehler: r.error.message }, 500);
      const rueck = [];
      for (const x of r.data || []) {
        const ordner = x.datei.replace(/\.XML$/, ''); let fotos: any[] = [];
        if (x.fotos?.length) {
          const u = await sb.storage.from('montage-fotos').createSignedUrls(x.fotos.map((f: string) => ordner + '/' + f), 1800);
          // Ohne alle Fotos wird der Rücklauf zurückgehalten, damit in AbSys nichts Unvollständiges landet
          if (u.error || !u.data || u.data.some((y: any) => y.error || !y.signedUrl)) { await sb.from('montage_rueck').update({ fehler: 'Foto nicht abrufbar' }).eq('id', x.id); continue; }
          fotos = u.data.map((y: any, i: number) => ({ name: x.fotos[i], url: y.signedUrl }));
        }
        rueck.push({ id: x.id, datei: x.datei, inhalt: x.ohne_xml ? null : x.inhalt, fotos });
      }
      const w = await sb.from('montage_rueck').select('id,datei').eq('status', 'geschrieben').eq('ohne_xml', false).is('eingelesen_am', null).order('id').limit(500);
      if (w.error) return antwort({ fehler: w.error.message }, 500);
      const v = await sb.rpc('montage_ablage');
      return antwort({ ok: true, verschieben: v.error ? [] : v.data || [], konfig: { import_auftrag: cfg.import_auftrag || '', foto_ordner: cfg.foto_ordner || '' }, rueck, warten: w.data || [] });
    }
    if (req.method !== 'POST') return antwort({ fehler: 'Nur GET/POST.' }, 405);
    const b = await req.json().catch(() => null);
    if (Array.isArray(b?.ordner)) {
      const l = b.ordner.slice(0, 2000).filter((x: any) => /^[A-Z]{3}-[A-Za-z0-9-]{3,40}_\d{4}(-\d\d){5}\.XML$/i.test(x?.datei) && !isNaN(Date.parse(x.zeit))).map((x: any) => ({ datei: x.datei, zeit: x.zeit }));
      const e = await sb.rpc('montage_ordner', { p_dateien: l }); return e.error ? antwort({ fehler: e.error.message }, 500) : antwort({ ok: true });
    }
    if (!b || !Number.isInteger(b.id)) return antwort({ fehler: 'Angabe fehlt.' }, 400);
    if (b.eingelesen === true) { const e = await sb.from('montage_rueck').update({ eingelesen_am: new Date().toISOString() }).eq('id', b.id).eq('status', 'geschrieben'); return e.error ? antwort({ fehler: e.error.message }, 500) : antwort({ ok: true }); }
    if (b.ablage === 'neu' || b.ablage === 'alt') {
      const e = await sb.from(b.ablage === 'neu' ? 'montage_rueck' : 'montage_import').update(b.fehler ? { fehler: String(b.fehler).slice(0, 500) } : { verschoben_am: new Date().toISOString(), fehler: null }).eq('id', b.id);
      return e.error ? antwort({ fehler: e.error.message }, 500) : antwort({ ok: true });
    }
    const neu = b.ok === true ? { status: 'geschrieben', geschrieben_am: new Date().toISOString(), fehler: null } : { fehler: String(b.fehler || 'Unbekannter Fehler').slice(0, 500) };
    const r = await sb.from('montage_rueck').update(neu).eq('id', b.id).eq('status', 'offen');
    if (r.error) return antwort({ fehler: r.error.message }, 500);
    if (b.ok === true) await raeumeAuf();
    return antwort({ ok: true });
  } catch (e) {
    return antwort({ fehler: String((e as Error)?.message || e) }, 500);
  }
});
