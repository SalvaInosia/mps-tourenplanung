// Supabase Edge Function „montage-ausgang“: gibt fertige Rückläufer der Montage-App an das Skript auf dem AbSys-Server.
// Anmeldung wie bei „absys-eingang“: Kopfzeile X-Absys-Token (verify_jwt muss ausgeschaltet sein).
// GET → { konfig, rueck: [{ id, datei, inhalt, fotos: [{ name, url }] }] }    POST { id, ok, fehler } → Quittung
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

    if (req.method === 'GET') {
      let cfg: any = {}; try { cfg = JSON.parse(String(kv.get('absys') || '{}')); } catch { cfg = {}; }
      const r = await sb.from('montage_rueck').select('id,datei,inhalt,fotos').eq('status', 'offen').order('id').limit(10);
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
        rueck.push({ id: x.id, datei: x.datei, inhalt: x.inhalt, fotos });
      }
      return antwort({ ok: true, konfig: { import_auftrag: cfg.import_auftrag || '', foto_ordner: cfg.foto_ordner || '' }, rueck });
    }
    if (req.method !== 'POST') return antwort({ fehler: 'Nur GET/POST.' }, 405);
    const b = await req.json().catch(() => null);
    if (!b || !Number.isInteger(b.id)) return antwort({ fehler: 'Angabe fehlt.' }, 400);
    const neu = b.ok === true ? { status: 'geschrieben', geschrieben_am: new Date().toISOString(), fehler: null } : { fehler: String(b.fehler || 'Unbekannter Fehler').slice(0, 500) };
    const r = await sb.from('montage_rueck').update(neu).eq('id', b.id).eq('status', 'offen');
    return r.error ? antwort({ fehler: r.error.message }, 500) : antwort({ ok: true });
  } catch (e) {
    return antwort({ fehler: String((e as Error)?.message || e) }, 500);
  }
});
