// Frei erfundener Beispielauftrag und kleiner Beispielkatalog, keine echten Kundendaten
const leere = (...t) => t.map(x => `<${x}/>`).join('\n');
const tm = [1, 2, 3].map(i => `<TM${i}>\n${leere(`TM${i}_DATE`, `TM${i}_CODE`, `TM${i}_MEMO`)}\n</TM${i}>`).join('\n');
const STYP = { 100: 'HKV', 200: 'WMZ', 300: 'WWZ', 400: 'KWZ' }, EINH = { 100: 'EH', 200: 'kWh', 300: 'm³', 400: 'm³' };
const geraet = (ne, typ, nr, raum, name, stand, i) => `<AA_METER ID="${ne}-${typ}-${nr}">
<NR>${nr}</NR><NE>${ne}</NE><TYP>${typ}</TYP><STYP>${STYP[typ]}</STYP><SORTNR>${i * 10}</SORTNR><RAUM>${raum}</RAUM><ZI/><EINBAU>15.03.2020</EINBAU><AUSBAU/><FAKTOR>1.0000</FAKTOR><UNIT>${EINH[typ]}</UNIT><FLD>1</FLD><EINBAU_STD/><AUSBAU_STD/><AUSBAU_GRD/><DESCM>${name}</DESCM><HNAME>Musterwerk</HNAME><MODUL_NR/><FUNK>0</FUNK><EJAHR>2020</EJAHR><HERSTH>Musterwerk</HERSTH><HERSTZ>${name}</HERSTZ><RECIDZ>DEMO-ALT-${typ}</RECIDZ><STATUS>0</STATUS><ABL_V_STD/><ABL_V_DATE/><ABL_STD>${stand}</ABL_STD><ABL_DATE>31.12.2025</ABL_DATE><ABL_FAKTOR/><MITA_NR/><MITA_CODE/><MITA_MEMO/><MITA_DATE/>
</AA_METER>`;
const ne = (nr, lage, name, tel, g) => `<AA_NE ID="${nr}">
<NE_NE>${nr}</NE_NE>
<STREET>Beispielweg 5</STREET>
<LAGE>${lage}</LAGE>
${leere('NE_EXT', 'MITA_NR', 'MITA_DATE', 'MITA_CODE', 'MITA_MEMO')}
<MITA_STAT>0</MITA_STAT>
${leere('NE_TERMIN', 'NE_MEMO')}
<NU_NR>${nr}-001</NU_NR>
<NU_NAME>${name}</NU_NAME>
<NU_TELE>${tel}</NU_TELE>
${leere('SIG_DATA', 'SIG_DATE', 'SIG_NAME', 'SIG_OPT', 'APPDATA')}
<FLAG1>0</FLAG1>
<FLAG2>0</FLAG2>
${leere('SIG_DATA_MITA', 'APP_DATA_MITA', 'SIG_DATE_MITA')}
${tm}
${g.map((x, i) => geraet(nr, ...x, i + 1)).join('\n')}
</AA_NE>`;
const material = (typ, anz, n, key) => `<AA_ZTL ID="${typ}">\n<POS>1</POS><TYP>${typ}</TYP><STYP>${STYP[typ]}</STYP><ZA_ANZ>${anz}</ZA_ANZ><ZA_DESC>${n}</ZA_DESC><ZE_KEY>${key}</ZE_KEY><ZE_HERSTH>Musterwerk</ZE_HERSTH><ZE_HERSTZ>${n}</ZE_HERSTZ><ZE_ARTIKEL/>\n</AA_ZTL>`;
export const DEMO_AUFTRAG = `<?xml version="1.0" encoding="UTF-8"?><ABSYS_AUFTRAG version="1.0">
<SYSTEM>
${leere('LI_KEY', 'LI_ABSYS', 'SER_NR', 'VER_NR', 'D01', 'D02', 'D03', 'D04', 'D05')}
</SYSTEM>
<AA_AUFTRAG>
<NR>A-2026-9001</NR><TYP>2</TYP><SUBTYP>0</SUBTYP><DATE>01.12.2026</DATE><ANLAGE_NR>999-99-999</ANLAGE_NR><DESC>Zählertausch Beispielhaus</DESC><SB_NAME>Büro</SB_NAME><SB_TELE/><ARBEIT>Wasserzähler tauschen, Heizkostenverteiler prüfen.</ARBEIT>
${leere('ATG', 'MELD', 'ERTA', 'TELE')}
<T1_DATE>15.01.2027</T1_DATE><T1_TIME>08:00-12:00</T1_TIME>
${leere('T2_DATE', 'T2_TIME', 'T3_DATE', 'T3_TIME', 'MITA_NR', 'MITA_DATE', 'MITA_CODE', 'MITA_MEMO')}
<MITA_STATUS>0</MITA_STATUS><STICHTAG/><EBFLAG>0</EBFLAG><TECH_NAME/>
</AA_AUFTRAG>
<ANLAGE>
<AL_ANLAGE_NR>999-99-999</AL_ANLAGE_NR><AL_ORT>Musterstadt</AL_ORT><AL_PLZ>12345</AL_PLZ><AL_STREET>Beispielweg 5</AL_STREET><AL_STICHTAG>31.12</AL_STICHTAG><AL_HM_NAME/><AL_HM_TELE/>
</ANLAGE>
<HV>
<HV_NR>1</HV_NR><HV_NAME>Beispiel Hausverwaltung</HV_NAME><HV_TELEFON/>
</HV>
${material(400, 2, 'Wohnungszähler kalt 80 mm', 'DEMO-KWZ-80')}
${material(300, 2, 'Wohnungszähler warm 80 mm', 'DEMO-WWZ-80')}
${ne('0001', 'EG links', 'Familie Beispiel', '', [['400', '000004711', 'BA', 'Kaltwasserzähler alt', '182.400'], ['300', '000004712', 'BA', 'Warmwasserzähler alt', '91.250'], ['100', '000008801', 'WO', 'Heizkostenverteiler alt', '640.000']])}
${ne('0002', 'EG rechts', 'Herr Muster', '', [['400', '000004721', 'BA', 'Kaltwasserzähler alt', '77.100'], ['300', '000004722', 'BA', 'Warmwasserzähler alt', '40.900']])}
${ne('0003', '1. OG', 'Frau Probe', '', [['200', '000005531', 'FL', 'Wärmezähler alt', '12450.000']])}
</ABSYS_AUFTRAG>
`;
// Beispielauftrag der App: dazu die Allgemeineinheit mit zwei Wärmezählern im Heizraum
export const DEMO_HEIZRAUM = DEMO_AUFTRAG.replace('</ABSYS_AUFTRAG>', ne('2000', 'Keller', 'Allgemein', '', [['200', '000006001', 'HR', 'Wärmezähler alt', '41250.000'], ['200', '000006002', 'HR', 'Wärmezähler alt', '18730.000']]) + '\n</ABSYS_AUFTRAG>');
export const DEMO_GRUPPEN = { gruppen: [{ id: 1, art: 'ww', bez: '', nr: '6001' }, { id: 2, art: 'hk', bez: 'Vorderhaus', nr: '' }] };
const g = (key, typ, n, art = '') => ({ key, h: 'Musterwerk', n, typ, st: '', art, funk: 1 });
export const DEMO_STAMM = {
  stand: 'Beispiel', beispiel: true,
  raum: [['AR', 'Abstellraum'], ['BA', 'Bad'], ['FL', 'Flur'], ['HR', 'Heizraum'], ['KU', 'Küche'], ['KI', 'Kinderzimmer'], ['SZ', 'Schlafzimmer'], ['WO', 'Wohnzimmer'], ['?', 'Unbekannt']],
  lage: [['EG', 'Erdgeschoss'], ['1. OG', '1. Obergeschoss']],
  codeNe: [['N001', 'Nicht angetroffen'], ['N003', 'Arbeiten ausgeführt']], codeMe: [['M001', 'Zähler nicht zugänglich'], ['M003', 'Absperrventil defekt']], codeRm: [['R1', 'In Ordnung']],
  geraete: [g('DEMO-KWZ-80', '400', 'Wohnungszähler kalt 80 mm'), g('DEMO-KWZ-110', '400', 'Wohnungszähler kalt 110 mm'), g('DEMO-WWZ-80', '300', 'Wohnungszähler warm 80 mm'), g('DEMO-HKV', '100', 'Heizkostenverteiler Funk'), g('DEMO-WMZ', '200', 'Kompakt-Wärmezähler 1,5'), g('DEMO-WMZ-SPLIT', '200', 'Split-Wärmezähler 2,5'), g('DEMO-KMZ', '500', 'Kompakt-Kältezähler 1,5'), g('DEMO-RWM', '1500', 'Rauchmelder Funk', '1-1'), g('DEMO-FREMD', '1500', 'Fremd Rauchmelder', '1-2'), g('DEMO-GTW', '3000', 'Qundis Beispiel-Gateway', '9-1')],
};
export const DEMO_HK = { mass: [['1', 'PKKPC', '600', '100', '33', '', '', 'F1=1;F3=1;F4=3;F7=1;F8=1;F9=1;F10=1;', '', '', 9], ['1', 'PKKPC', '900', '100', '33', '', '', '', '', '', 4], ['1', 'PKC', '600', '70', '33', '', '', '', '', '', 3], ['5', 'RS', '600', '110', '50', '500', '', 'F2=1;F3=1;F4=1;F10=1;', '', '', 6]], wert: [['1', 'PKKPC', '600', '100', '33', '1', 'Musterwerk', 'Flach 2000']] };
