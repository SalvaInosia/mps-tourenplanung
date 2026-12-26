# MPS Montage-App

Ersetzt die AbSys-App bei der Montage: Auftrag laden, Geräte tauschen, fotografieren, abschließen. Das Ergebnis ist dieselbe Rücklauf-XML, die bisher die AbSys-App erzeugt hat. Die Ablesung ist nicht enthalten.

## Ablauf

1. AbSys legt den Auftrag wie bisher in `Export\Auftrag\<Monteur-Nr>\` ab. Das vorhandene Skript `absys-sync.ps1` lädt ihn in die Tourenplanung.
2. Der Monteur öffnet die App und sieht seine Aufträge. Danach geht alles auch ohne Netz.
3. Beim Abschluss gehen XML und Fotos an den Server; ohne Netz automatisch später.
4. Unauffällige Rückläufer gehen automatisch weiter. Auffällige warten auf der Seite `buero.html`, bis das Büro sie freigibt, dem Monteur zurückgibt oder als „in AbSys von Hand erledigt“ abschließt.
5. `montage-ausgang.ps1` legt auf dem AbSys-Server zuerst die Fotos im Ordner „Bilder“ und dann die XML in `Import\Auftrag` ab. Danach werden die Fotos in der Cloud gelöscht.
6. Verschiebt AbSys die Datei nach `Import\Auftrag\Data`, gilt sie als eingelesen. Fehlt das nach 24 Stunden, steht sie auf der Büroseite unter „Nicht eingelesen“.

## Was im Büro wartet

- Bestand je Geräteart vorher und nachher weicht ab (bei Neuaufnahme und Ersteinbau Rauchmelder nur, wenn es weniger werden)
- Ausbaustand fehlt oder ist kleiner als die letzte Ablesung
- anderes Gerät als geplant
- neue Geräte ohne Vorgänger, obwohl alte als „nicht möglich“ gemeldet sind
- altes Gerät nicht mehr vorhanden oder mit anderer Nummer vorgefunden
- Gerätenummer gibt es schon in einer anderen Nutzeinheit
- zweiter Rückläufer zum selben Auftrag
- Nicht angetroffen: Der Hinweis steht zusätzlich an jedem offenen Gerät (STATUS 5, im Testimport bestätigt). HINW, SPEZ, TEXTA, ABL_MEMO, BEM und MEMO eines Auftrags-Rückläufers übernimmt AbSys nicht, die Spalte „Bemerkung“ ist darüber nicht erreichbar.
- Hinweise in der AbSys-Spalte „Memo Ableser“ gehen nur über einen Ablesungs-Rücklauf (`ABL_MEMO`, nur zusammen mit `ABL_DATE` und `ABL_NR`). Dabei setzt AbSys auch das Ablesedatum der Nutzeinheit, deshalb schreibt die App keine solche Datei.
- AbSys meldet nicht jedes Problem: Findet es die Gerätenummer nicht, bleibt das Gerät ohne Fehlermeldung „offen“. Fehler 1202: neue Nummer ist schon vorhanden.
- Kennzeichen A: Steht das alte Gerät im Auftrag schon als `A12345678`, meldet die App bei „Altgerät wieder montiert“ einen Austausch auf `12345678`. Ohne A im Auftrag legt AbSys das wieder montierte Gerät nicht an (Testimport Stufe 3).
- Import-Ergebnis je Gerät steht in AbSys in der Tauschliste des Auftrags („Status Tausch“, „Fehler Import“, z. B. 1204: Ersatzzähler schon eingetragen). AbSys lehnt einzelne Geräte also ab, auch wenn die Datei gelesen wurde.
- Altgerät wieder montiert. **Die Übergabe dieser XML ist gesperrt**, bis ein Testimport in AbSys bestätigt ist. Danach in `konfig` den Schlüssel `montage_wieder_frei` auf `ja` setzen.

Werden neue Geräte ohne Vorgänger eingebaut, lässt sich die Nutzeinheit erst abschließen, wenn zu jedem alten Gerät derselben Art eine Angabe vorliegt. „Nicht mehr vorhanden“ wird als Ausbau ohne Stand (STATUS 2) gemeldet, AbSys beendet das Gerät damit (Testimport 25.12.2026). STATUS 3 („nur neues Gerät“) bietet die App nicht an: AbSys lässt das alte Gerät dabei aktiv. Platzhalter aus AbSys (`00000001#`) werden deshalb als Austausch ohne Stand (STATUS 1) gemeldet.

Regeln für den Monteur stehen in `pruefeGeraet`, `pruefeAufmass` und `pruefeNe` in `src/kern.js`. Die letzten beiden Punkte erkennt der Server auch selbst, die übrigen meldet die App.

Ohne Server geht es auch: Auftrag als XML-Datei laden und den Rücklauf als ZIP mit XML und Fotos speichern.

## Einrichtung

Reihenfolge einhalten, jeder Schritt lässt sich einzeln prüfen.

1. **Datenbank:** `server/01-montage.sql` in Supabase ausführen. Es kommen nur neue Tabellen, Funktionen und ein nicht öffentlicher Foto-Speicher hinzu.
2. **Edge Function:** `server/montage-ausgang/index.ts` als `montage-ausgang` anlegen, `verify_jwt` aus (Schutz über denselben Schlüssel wie `absys-eingang`).
3. **App:** Inhalt von `dist/` zusammen mit `tp-config.json` (`{ "url": …, "key": … }`, nur der öffentliche Schlüssel) als eigenes Vercel-Projekt `mps-montage` hochladen, als ganzen Ordner (vercel.com/drop). Die Büroseite ist dann `/buero` (nur Rollen `buero` und `verwalter`). Nicht in das Projekt der Tourenplanung legen: Deren nächste Veröffentlichung würde die App entfernen, und die Umleitung von `/montage/` auf `/montage` stört den Offline-Start.
4. **Stammdaten:** Als Büro anmelden, in den Einstellungen `AbSys.XML` laden. Damit haben alle Monteure Räume, Codes und Gerätekatalog. Passwörter und Lizenzdaten der Datei werden nicht übernommen.
5. **Monteure:** In der Tourenplanung muss beim Benutzer die Ressource und bei der Ressource die AbSys-Nummer stehen.
6. **Server-Skript:** `montage-ausgang.ps1` neben `absys-sync.ps1` legen, zuerst mit `-Test` starten. Der Test zeigt auch, in welchem Ordner die Fotos der bisherigen App liegen. Ohne Angabe nimmt das Skript den Ordner `Bilder` neben `Import` (`X:\AbSysApp\Bilder`), sonst in `absys-sync.json` als `"foto_ordner"` eintragen. Ist der Ordner nicht erreichbar, übergibt es nichts. Danach als geplante Aufgabe einrichten, z. B. alle 5 Minuten. Ohne aufgehendes Fenster startet es über `still.vbs`: Programm `wscript.exe`, Argumente `"C:\AbSys\still.vbs" "C:\AbSys\montage-ausgang.ps1"`. Solange AbSys nicht selbst einliest, räumt das Skript den Importordner auf: XML nach `Data`, sobald das Büro „In AbSys eingelesen“ bestätigt hat, Fotos der bisherigen App nach `Bilder`, Save-Dateien nach `Save Data`.
7. **Probelauf:** Einen Auftrag komplett mit der App bearbeiten und in AbSys einlesen, bevor die alte App abgeschaltet wird. Denselben Auftrag nicht in beiden Apps bearbeiten.

## Offen, später umsetzen

- [ ] **Räume mit Volltextsuche** (wartet auf Freigabe nach den laufenden Tests). Statt der langen Auswahlliste ein Tippfeld mit Vorschlägen wie bei der Lage: findet Kürzel und Namen, z. B. „bad“ oder „BD“. Gilt überall, wo ein Raum gewählt wird: altes Gerät, neues Gerät, Rauchmelder, Wiedermontage, Dokumentation.
- [ ] **Geräteart bei neuen und alten Geräten** (wartet auf Freigabe): Vorauswahl Heizkostenverteiler statt Kaltwasserzähler, dazu ein Tippfeld mit Vorschlägen, z. B. „warm“ oder „HKV“, das Geräteart und Gerätetyp in einem Schritt findet.
- [ ] **Vorhandenen Rauchmelder aufnehmen** (wartet auf Freigabe): eigener Knopf neben „Rauchmelder einbauen“, Angabe „unser Gerät“ oder „Fremdgerät“, Gerätetyp aus dem Katalog (auch Fremdgeräte), tatsächliches Einbaudatum oder „unbekannt“, Austauschjahr, Foto. In der Bemerkung steht „Vorhanden, nur aufgenommen“, damit das Büro es von einer Montage unterscheidet.
- [ ] **Gateway einbauen oder aufnehmen** (wartet auf Freigabe): auf Auftragsebene, nicht in einer Nutzeinheit. Nummer per Scan, Gerätetyp aus dem Katalog, Raum, Lage, Standort, Einbaudatum, Bemerkung, zwei Fotos. Steht ein Gateway in der Materialliste, erinnert die App beim Abschluss daran. Es gibt keinen echten Rücklauf mit Gateway, daher vor dem Einsatz ein Testimport.
- [ ] **Raum „Unbekannt“** (vorgeschlagen, noch nicht bestätigt): nur mit Begründung, geht zur Freigabe.
- [ ] **Heizkörper-Aufmaß schneller und sicherer** (Punkte 1 bis 3 vom Auftraggeber gewünscht, Bau wartet auf Freigabe):
  1. Übernahme aus bereits aufgenommenen Heizkörpern des Auftrags: „Gleicher Heizkörper“ (alle Maße) oder „Gleiche Bauart, andere Länge“ (Baulänge leer). Heutiger Knopf übernimmt nur den letzten.
  2. Formmerkmale als Bildauswahl je Heizkörpergruppe, nach der Erfassungsanleitung von Visual Therm. Das PDF selbst und seine Bilder nicht ins Repo (öffentlich), Formen als eigene Skizzen.
  3. Prüfung auf unplausible Maße. Dabei die Felder G, H und I je Gruppe richtig benennen: bei Badheizkörpern Quersteg-Maß, -Anzahl und -Gruppen, bei Heizwänden Flachrohr-, Rohrverteiler- und Lamellenmaß usw. Dort sind auch Angaben wie „30 x 40“ und „5/7/5“ gültig, die App lässt derzeit nur Zahlen zu.
  4. Vorschlag der Formmerkmale aus dem Foto, nur als Vorschlag mit Bestätigung; vorher an vorhandenen Fotos messen.
- [ ] **Heizkörper-Bibliothek** (vorgeschlagen, wartet auf Freigabe): alle Bauarten aus bisherigen Rückläufern, neue kommen von selbst dazu. Ohne Kundenbezug und nur in der Datenbank.
  - Bewertung kommt aus `HKB_T` im AbSys-Export zurück (TB07 Hersteller, TB08 Modell, TB09 CMID, TB10 Bewertungsfaktor, TB12 Leistung in Watt), Zuordnung über die Gerätenummer.
  - Der Faktor hängt auch vom HKV-Typ und der Bauhöhe ab. Hochrechnen nur über die Länge und nur bei gleicher CMID, Bauart, Höhe, Tiefe und gleichem HKV-Typ. Nur Kontrollwert für das Büro, maßgeblich bleibt die Bewertung in AbSys.
  - CMID im Rücklauf (`HKM_CMID`) erst nach einem Testimport.
- [ ] **Testimport Stufe 5, Wiedermontage mit A** (braucht den AbSys-Rechner). Zu klären: Klappt der Tausch `A12345678` → `12345678`, wenn das A schon im Auftrag steht, und auch, wenn das Büro es erst nach der Montage setzt? Bis dahin bleiben Wiedermontagen ohne A gesperrt (`montage_wieder_frei`); solche mit A im Auftrag hält das Büro an und trägt sie von Hand ein.

## Grenzen

- Prüfung Rauchmelder (RMP) ist gesperrt, es gibt dafür keine echte Beispieldatei. Tausch Rauchmelder (RTA, RTN) ist nach dem Aufbau der alten App umgesetzt, aber nicht mit echten Rückläufern verglichen.
- Heizkörper-Formmerkmale F01 bis F10 werden als Zahl eingegeben, ohne Bilder.
- Bis zum Senden liegen Eingaben und Fotos nur auf dem Handy. Browserdaten nicht löschen.
- Den Export verschiebt niemand mehr nach `Export\Auftrag\Data`, das hat bisher die alte App ausgelöst.
- Unterschriften bleiben im Foto-Speicher von Supabase und stehen nicht in der XML.
- Der Gerätetyp von Heizkostenverteilern wird aus dem Nummernkreis bisheriger Montagen vorgeschlagen. Neue Nummernkreise in `KREISE` in `src/kern.js` ergänzen.

## Entwicklung

`npm install`, `npm run build`, `npm test`. Mit `PWSH=<Pfad zu pwsh>` wird auch das Server-Skript geprüft. `test/echte-paare.mjs` vergleicht mit echten Export- und Rücklaufdateien; diese enthalten Kundendaten und gehören nicht ins Repo.
