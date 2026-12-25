// Barcode-Scanner: nutzt den eingebauten Leser des Browsers, sonst ZXing (iPhone, ältere Geräte)
import { MultiFormatReader, DecodeHintType, BarcodeFormat, BinaryBitmap, HybridBinarizer, HTMLCanvasElementLuminanceSource } from '@zxing/library';
const ARTEN = ['data_matrix', 'qr_code', 'code_128', 'code_39', 'ean_13', 'itf'];
async function nativerLeser() {
  try {
    if (!('BarcodeDetector' in window)) return null;
    const da = await window.BarcodeDetector.getSupportedFormats(), formats = ARTEN.filter(x => da.includes(x));
    if (!formats.includes('data_matrix')) return null;
    const d = new window.BarcodeDetector({ formats }); return async v => (await d.detect(v))[0]?.rawValue;
  } catch { return null; }
}
function zxingLeser() {
  const F = BarcodeFormat, r = new MultiFormatReader(), c = document.createElement('canvas'), x = c.getContext('2d', { willReadFrequently: true }); let n = 0;
  r.setHints(new Map([[DecodeHintType.POSSIBLE_FORMATS, [F.DATA_MATRIX, F.QR_CODE, F.CODE_128, F.CODE_39, F.EAN_13, F.ITF]], [DecodeHintType.TRY_HARDER, true]]));
  return v => {
    // Abwechselnd enger und weiter Bildausschnitt: kleine Codes brauchen Auflösung, breite Strichcodes Platz
    const kurz = Math.min(v.videoWidth, v.videoHeight), b = Math.round(kurz * [0.5, 0.75, 1][n++ % 3]), z = Math.min(800, b);
    c.width = c.height = z; x.drawImage(v, (v.videoWidth - b) / 2, (v.videoHeight - b) / 2, b, b, 0, 0, z, z);
    return r.decodeWithState(new BinaryBitmap(new HybridBinarizer(new HTMLCanvasElementLuminanceSource(c)))).getText();
  };
}
export async function scanne(video) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Kamera nicht verfügbar. Bitte die Nummer eintippen.');
  const strom = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
  let aus = false, ende;
  const stopp = () => { if (aus) return; aus = true; strom.getTracks().forEach(t => t.stop()); video.srcObject = null; ende(null); };
  const ergebnis = new Promise(ok => { ende = ok; });
  (async () => {
    video.srcObject = strom; await video.play().catch(() => {});
    const lies = await nativerLeser() || zxingLeser();
    while (!aus) {
      let t = null;
      try { if (video.videoWidth) t = await lies(video); } catch { /* nichts erkannt, nächstes Bild */ }
      if (t && !aus) { ende(t); stopp(); }
      await new Promise(r => setTimeout(r, 120));
    }
  })();
  const licht = async an => { const t = strom.getVideoTracks()[0]; try { await t.applyConstraints({ advanced: [{ torch: an }] }); return true; } catch { return false; } };
  return { ergebnis, stopp, licht };
}
