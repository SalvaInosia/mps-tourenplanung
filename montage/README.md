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
- Ausbaustand fehlt oder ist kleiner als die letzte Ablesung (nicht bei Heizkostenverteilern, sie beginnen nach dem Stichtag wieder bei null)
- anderes Gerät als geplant
- neue Geräte ohne Vorgänger, obwohl alte als „nicht möglich“ gemeldet sind
- altes Gerät nicht mehr vorhanden oder mit anderer Nummer vorgefunden
- Gerätenummer gibt es schon in einer anderen Nutzeinheit
- zweiter Rückläufer zum selben Auftrag
- Heizraum nicht zugänglich oder Zuordnung eines Wärmezählers nicht eindeutig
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

1. **Datenbank:** `server/01-montage.sql` in Supabase ausführen. Es kommen nur neue Tabellen, Funktionen und ein nicht öffentlicher Foto-Speicher hinzu. Danach `server/02-heizkoerper.sql` (Heizkörper-Bibliothek), `server/03-sicherung.sql` (laufende Sicherung, gemeinsame Artikel) `server/04-funk.sql` (Funkschlüssel) und `server/05-heizraum.sql` (Nutzergruppen). Dann `server/06-ohne-zaehler.sql` (Schätzzähler abhaken) und zuletzt `server/07-nachtermin.sql` (Nachtermine).
2. **Edge Function:** `server/montage-ausgang/index.ts` als `montage-ausgang` anlegen, `verify_jwt` aus (Schutz über denselben Schlüssel wie `absys-eingang`).
3. **App:** Inhalt von `dist/` zusammen mit `tp-config.json` (`{ "url": …, "key": … }`, nur der öffentliche Schlüssel) als eigenes Vercel-Projekt `mps-montage` hochladen, als ganzen Ordner (vercel.com/drop). Die Büroseite ist dann `/buero` (nur Rollen `buero` und `verwalter`). Nicht in das Projekt der Tourenplanung legen: Deren nächste Veröffentlichung würde die App entfernen, und die Umleitung von `/montage/` auf `/montage` stört den Offline-Start.
4. **Stammdaten:** Als Büro anmelden, in den Einstellungen `AbSys.XML` laden. Damit haben alle Monteure Räume, Codes und Gerätekatalog. Passwörter und Lizenzdaten der Datei werden nicht übernommen.
5. **Monteure:** In der Tourenplanung muss beim Benutzer die Ressource und bei der Ressource die AbSys-Nummer stehen.
6. **Server-Skript:** `montage-ausgang.ps1` neben `absys-sync.ps1` legen, zuerst mit `-Test` starten. Der Test zeigt auch, in welchem Ordner die Fotos der bisherigen App liegen. Ohne Angabe nimmt das Skript den Ordner `Bilder` neben `Import` (`X:\AbSysApp\Bilder`), sonst in `absys-sync.json` als `"foto_ordner"` eintragen. Ist der Ordner nicht erreichbar, übergibt es nichts. Danach als geplante Aufgabe einrichten, z. B. alle 5 Minuten. Ohne aufgehendes Fenster startet es über `still.vbs`: Programm `wscript.exe`, Argumente `"C:\AbSys\still.vbs" "C:\AbSys\montage-ausgang.ps1"`. Solange AbSys nicht selbst einliest, räumt das Skript den Importordner auf: XML nach `Data`, sobald das Büro „In AbSys eingelesen“ bestätigt hat, Fotos der bisherigen App nach `Bilder`, Save-Dateien nach `Save Data`.
7. **Probelauf:** Einen Auftrag komplett mit der App bearbeiten und in AbSys einlesen, bevor die alte App abgeschaltet wird. Denselben Auftrag nicht in beiden Apps bearbeiten.

## Zug um Zug und laufende Sicherung

- Der untere Knopf führt immer zum nächsten fehlenden Punkt (`naechsterSchritt` in `src/kern.js`), danach zum nächsten Gerät. Reihenfolge: Raum für Raum, Rauchmelder am Ende. Nach dem Foto des alten Geräts öffnet sich der Scanner von selbst; die Kamera für Fotos braucht im Browser immer einen Tipp.
- Neue Geräte: Nach „Fertig, nächstes Gerät“ öffnet sich eine leere Maske, die Geräteart wechselt oben per Tipp.
- Ausbaugrund kommt vom vorigen Gerät, Defekte ausgenommen. Auffälliger Stand wird sofort nachgefragt.
- **Sicherung:** Eingaben und Fotos gehen während der Arbeit in `montage_sicherung` und den Fotospeicher (`sicherung/<Monteur-Nr>/`), lesbar für den Monteur und das Büro. Ein neues Handy lädt den Stand nach der Anmeldung. Haben zwei Handys gearbeitet, entscheidet der Monteur, welcher Stand gilt. Nach der Übergabe des ganzen Auftrags an AbSys wird die Sicherung gelöscht, die Fotos beim nächsten Lauf von `montage-ausgang` (frühestens einen Tag nach dem Hochladen), Vergessenes nach 90 Tagen.

## Räume, Geräte ohne Vorgänger, Gateway

- Räume werden getippt (Name oder Kürzel) und aus Vorschlägen gewählt, Räume der Nutzeinheit stehen oben. „Unbekannt“ (`?`) braucht eine Begründung und geht zur Freigabe.
- Neue und alte Geräte starten mit Heizkostenverteiler. Die Liste zeigt nur Artikel der eingestellten Geräteart, andere Arten erst über „Auch in anderen Gerätearten suchen“.
- **Artikel der Liegenschaft** (Karte im Auftrag): je Geräteart ein vorausgewählter Artikel für Einbau und für den Ausbau fremder Geräte. Quellen: Auftrag (`ZE_KEY` geplanter Ersatz, `ZA_DESC` und Bestand als Altartikel), feste Wahl, bisher verwendete Artikel. Bei Heizkostenverteilern wird ohne Vorgabe der erste verwendete übernommen, bei Zählern stehen die Artikel zum Antippen unter dem Gerätetyp. Gemeinsam für alle Monteure (`montage_artikel`), ändern dürfen Monteure und Büro (Büroseite, Reiter „Artikel“). Ohne Netz gilt der Stand auf dem Handy, Änderungen werden nachgereicht. Bei Abweichung vom Auftrag wird auch der Grund wieder eingetragen.
- Vorhandener Rauchmelder: eigener Knopf. Im Rücklauf ein `AA_RWM_NEW` mit der Bemerkung „Vorhanden, nur aufgenommen“, bei unbekanntem Einbaudatum bleibt `EINBAU` leer.
- Gateway: am Auftrag, nicht an einer Nutzeinheit (`AA_GTW_LIST`/`AA_GTW_NEW`, Aufbau wie in der bisherigen App 9.02, Portal ist Pflicht). Ein Teil-Rücklauf enthält keine Gateways, sie gehen mit dem letzten Teil mit. Bis ein Testimport bestätigt ist, hält das Büro jeden Rücklauf mit Gateway an.

## Heizkörper-Aufmaß

- **Übernehmen:** alle im Auftrag schon aufgemessenen Heizkörper zur Auswahl, als „Gleicher Heizkörper“ oder „Andere Länge“. Das Foto ist immer neu.
- **Bibliothek:** Gruppe, Art, Höhe und Tiefe eintragen, passende Bauart antippen. `montage_heizkoerper()` lernt beim Laden der Aufträge aus neuen Rückläufern (Maße) und aus AbSys-Exporten (Bewertung, Feld `HKB_T`). Kein Kundenbezug. Unplausible Aufmaße werden nicht vorgeschlagen.
- **Formmerkmale:** Bilder je Gruppe, häufige Kombinationen zuerst.
- **Maßprüfung:** Hinweise bei Zentimetern, vertauschten Maßen, unpassender Tiefe oder unbekannter Art. Bestätigen ist möglich, das Büro sieht den Hinweis.
- Die Felder G, H und I heißen je Gruppe richtig. „30 x 40“, „Ø 32“ und „5/7/5“ sind dort erlaubt, wo sie vorkommen.

## Funk mithören und Funkschlüssel

Testseite in der App unter Einstellungen. Sie verbindet sich über Web Serial mit einem Empfänger (Bluetooth oder USB) und zeigt Nummer, Stand, Stichtagswert und ob ein Schlüssel passt. An Aufträgen ändert sie nichts, Gehörtes wird nicht gespeichert.

- **Schlüssel:** Masterkey je Hersteller oder Einzelschlüssel je Gerätenummer, einzeln eingetragen (App, Büro) oder im Büro aus Excel/CSV geladen. Reihenfolge beim Entschlüsseln: Einzelschlüssel, Masterkeys des Herstellers, übrige Masterkeys. Monteure dürfen ergänzen, nur das Büro ersetzt und löscht.
- **Schutz:** Die Tabelle ist für niemanden direkt lesbar, Listen zeigen vier Stellen. Vollständige Schlüssel gibt nur `montage_funk_bund` an angemeldete Mitarbeitende heraus; die App behält sie als nicht auslesbare CryptoKeys und löscht sie beim Abmelden. Wer das Supabase-Projekt verwaltet oder mit einem Zugang die Schnittstelle direkt abfragt, könnte sie lesen.
- **Nötig:** Chrome auf Android ab Version 138 oder Chrome/Edge am PC. Nicht auf dem iPhone.
- **Dateien:** `src/funk.js` (Telegramme lesen), `src/funkseite.js` (Testseite), `src/schluessel.js` (Eingabe), `src/tabelle.js` (Excel/CSV).
- **Geprüft:** 203 unverschlüsselte Qundis-Geräte (Heizkostenverteiler und Wasserzähler) aus einer echten Ablesung lesen sich genauso wie in der Engelmann-Software, Stand, Stichtag und Stichtagswert. Verschlüsselte Geräte sind daran noch nicht geprüft.
- **Empfänger MBWBLUE / 637** (`src/mbw.js`): Er sendet nur auf Abfrage. Die App fragt zuerst die Version ab und liest danach laufend Telegramme aus seinem Speicher. Er empfängt T1, T2 und C1 auf 868 MHz; S1 und 434 MHz kann er laut Handbuch nach einem Umschaltbefehl, das ist noch nicht eingebaut. Kopplung mit PIN 0000, per USB (ab Version 4) mit 921600 Baud. Andere Empfänger, die von selbst senden, gehen weiterhin. Mit echtem Gerät noch nicht erprobt, das Format von Müller ist ungeprüft.

## Funkablesung: Engelmann-CSV vorbereiten

Büro, Reiter „Funkablesung“ (`src/ablesung.js`). Die Datei bleibt im Browser. Wasserzähler, die mit anderem Medium Code funken als in der Liegenschaft geführt, stehen in der CSV leer in der eigenen Liste und mit Wert unter den unbekannten Geräten. Das Werkzeug setzt die Messwerte in die eigene Zeile, behält deren Medium Code (Kaltwasser `0x07`) und entfernt die doppelte Zeile. Alle anderen Zeilen bleiben Byte für Byte gleich, auch Rohdaten und `Device Type`. Mehrdeutiges wird nur gemeldet: doppelte Nummern, andere Geräteklasse, fehlender Schlüssel, abweichender Stichtag, leere Spalte `Billing Value`. Zu nicht empfangenen Geräten nennt es ähnliche unbekannte Nummern.

## Funkablesung in der Monteur-App

- **Im Auftrag, Knopf „Funkablesung“** (`src/ablseite.js`): speichert je eine Geräteliste der alten und der neuen Geräte für die Engelmann-Software, im gleichen Aufbau wie die Listen aus AbSys. Zähler ohne Funk-Kennzeichen (`FUNK` = 0) fehlen darin, eine eigene Modulnummer (`MODUL_NR`) hat Vorrang.
- **Schlüssel stehen nie in der Liste.** Kann die Software ein Gerät deshalb nicht lesen, entschlüsselt die App das Rohtelegramm aus der Ergebnis-CSV selbst.
- **Ergebnis prüfen:** Abgleich über die Nummer mit Grün, Gelb, Rot, fehlende zuerst. Antippen öffnet das Gerät, „Zurück“ führt in die Nutzeinheit. Am Auftrag ändert die Prüfung nichts.
- **Ohne Auftrag** (Startseite, „Funkablesung prüfen“): dieselbe Prüfung wie im Büro für reine Ablesungen, mit Speichern der korrigierten CSV.

## Heizraum und Nutzergruppen

- **Büro, Reiter „Nutzergruppen“:** einmal je Liegenschaft festlegen (Warmwasser, Heizkörper, Fußbodenheizung, Heizung gesamt, Anderes), bei mehreren gleichen mit Bezeichnung. Dazu Grundkostenanteile und Beginn der ersten Abrechnung.
- **Monteur:** Die Karte „Heizraum und Nutzergruppen“ steht im Auftrag ganz oben. Er ordnet jeden Wärmezähler der Allgemeineinheit (NE 2000 bis 2999 oder „Allgemein“ in Lage oder Name) einer Gruppe zu. Ein neuer Zähler übernimmt die Gruppe des alten, ein Tipp auf „Passt noch“ genügt.
- **Farben, auch an der Allgemeineinheit:** Rot = noch zu tun. Gelb = fertig, aber das Büro muss schauen (nicht klar, doppelt ohne Bezeichnung, weicht von der Vorgabe ab, kein Zugang, kein Heizraum). Grün = alles erfasst und eindeutig.
- **Pflicht** bei der Neuaufnahme (Energieträger, Foto, Zähler oder „keine Wärmezähler“) und wenn im Auftrag Wärmezähler der Allgemeineinheit stehen (nur die Zuordnung). Sonst freiwillig.
- **Kein Zugang:** ein Tipp und ein Foto der Tür. Offene Allgemeineinheiten bekommen den Nachtermin, der Auftrag lässt sich abschließen.
- **Energie:** mehrere Energieträger je Haus, jeder mit Einheit, Stand und freiwillig Zählernummer: Erdgas, Fern-/Nahwärme, Heizöl, Flüssiggas, Pellets, Hackschnitzel, Scheitholz, Wärmepumpe, Strom direkt, andere. Dazu Photovoltaik, Solarthermie, Blockheizkraftwerk. Gelb wird es, wenn mit Strom geheizt wird und ein eigener Stromzähler fehlt, wenn Photovoltaik-Strom zum Heizen nicht messbar oder unklar ist, und bei einem Blockheizkraftwerk. AbSys hat nur ein Textfeld und einen Stand: Bei mehreren stehen die Stände in der Bemerkung.
- **Freigabe:** Das Büro klärt eine gelbe Zuordnung mit einem Tipp neben dem Foto. Nach der Freigabe stehen die Zählernummern bei der Gruppe und gelten für den nächsten Auftrag.
- **Teilabschluss:** Der Heizraum geht mit der Allgemeineinheit, sonst mit dem letzten Teil.
- **Nach AbSys geht davon noch nichts.** Die Fotos bleiben wie Unterschriften nur in unserem System. Der Block `HZT_KEY` (nur ZTA und ZTN) wird erst geschrieben, wenn in `konfig` der Schlüssel `montage_hzt_frei` steht: für den Testimport die Nummer der Testliegenschaft, danach `ja`. Klärt das Büro eine Zuordnung erst in der Freigabe, steht sie nicht in der schon erzeugten XML.
- Regeln in `src/gruppen.js`, Seite in `src/heizraum.js`, Datenbank in `server/05-heizraum.sql`.

### Darstellung

- Name der App: Messpilot. Kältezähler sind in der App eine eigene Art (500). Artikel mit „KMZ“ im Namen gehen als Wärmezähler (200 / WMZ) in die Datei, weil sie im Haus dort als Typ KMZ geführt werden. KTZ-Artikel erscheinen nur, wenn der Katalog keine KMZ-Artikel hat oder ein vorhandenes KTZ-Gerät getauscht wird.
- Umschalter Montage und Büro für die Rollen `buero` und `verwalter`, mit der Zahl der wartenden Aufträge.
- Geräteliste je Nutzeinheit nach Geräteart: Heizkostenverteiler, Wärmezähler, Kältezähler, Warmwasser, Kaltwasser, Rauchmelder. „Fertig, nächstes Gerät“ folgt derselben Reihenfolge (`laufweg` in `src/kern.js`).
- Hell, Dunkel oder Automatisch über das Kreis-Symbol oben rechts, je Gerät gemerkt. Farben stehen nur als Variablen am Anfang von `src/stil.css`, Symbole und Umschalter in `src/zeichen.js`.

- **Virtuelle Zähler:** Zähler ohne Ablesung mit höchstens dreistelliger Nummer (`000000000`, `000000001`) und Schätzzähler (`S0003Z01`) bieten zusätzlich „Neues Gerät eingebaut, vorher keins da“. Kein Ausbaustand, kein Foto vom alten Gerät, keine Freigabe. Die üblichen Möglichkeiten bleiben, weil es echte Zähler mit kurzer Nummer gibt (`istVirtuell` in `src/kern.js`).
- Ausbaugründe richten sich nach der Geräteart (`ausbauGruende`).

### Messstelle ohne Zähler

- Für einzelne Stellen, an denen erfasst werden muss, aber kein Gerät eingebaut werden kann. Wohnungen ohne Zugang gehören in die Abrechnung, nicht hierher.
- Der Monteur gibt Art, Raum, Grund, „nachrüstbar“ und ein Foto an, bei Heizkörpern freiwillig die Maße. Die App vergibt die Nummer `S` + Nutzeinheit vierstellig + `Z` + laufende Stelle, z. B. `S0003Z01`. Schätzzähler, die schon im Auftrag stehen, zählen mit.
- Gibt es im Katalog für die Art einen Artikel „Schätzzähler …“, geht die Stelle als neues Gerät (`AA_NEW_METER`, Stand 0) mit Foto und Grund direkt in die Datei, ohne Freigabe. AbSys setzt den Typ HKVS, WWZS oder KWZS (Testimport 28.12.2026, WMZS noch nicht gesehen). Der Reiter „Schätzzähler“ erinnert an die kurze Kontrolle.
- Ohne passenden Artikel und bei Kältezählern wartet der Auftrag auf die Freigabe, und das Büro legt den Schätzzähler von Hand an.
- **Warmwasser im Heizraum:** Bei der Neuaufnahme fragt die App nach dem Wärmezähler für Warmwasser, solange die zugeordneten Zähler das nicht beantworten. „Nein“ geht als Hinweis ins Büro.
- Regeln und Seite in `src/ohne.js`, Datenbank in `server/06-ohne-zaehler.sql` (zwei Funktionen, keine Tabelle). Ohne sie geht alles außer dem Reiter „Schätzzähler“.

## Nachtermin

- Bleibt etwas offen, führt „Auftrag abschließen“ zum Nachtermin. Der Auftrag bleibt offen, nur fertige Nutzeinheiten gehen als Teil-Rücklauf weg. „Ganz abschließen“ muss man bewusst wählen.
- Ein „nicht möglich“ gemeldetes Gerät mit Nachtermin steht nicht als erledigt im Rücklauf, sondern bleibt als einziges Gerät seiner Nutzeinheit im Auftrag. Beim zweiten Rücklauf derselben Nutzeinheit wartet er zuerst auf die Freigabe im Büro.
- „Nicht angetroffen“ bleibt als Besuch vermerkt und geht mit dem späteren Rücklauf mit.
- Freie Zeiten rechnet `src/termin.js` aus Touren, Arbeitszeiten, Sperrtagen, Feiertagen, Fahr- und Richtzeiten. Eigene Zeit: sofort fest. Zeit bei anderen: Anfrage, das Büro bestätigt. Tage mit einem unbestätigten Tourvorschlag sind nicht buchbar.
- `server/07-nachtermin.sql` prüft beim Buchen unter Sperre noch einmal, ob die Zeit frei ist. Es ergänzt eine Tabelle und Funktionen; in der Tourenplanung werden nur Termine und Montagestand geschrieben, der Aufbau bleibt gleich.
- „Meine Tour“ bekommt das Ergebnis automatisch: alles fertig = erledigt, sonst verschoben mit Nutzeinheit, Gerät und Grund. Ohne eindeutigen Termin wird dort nichts geändert.
- Büro: Reiter „Nachtermine“. An Bewohner oder Hausverwaltung wird nichts verschickt.
- Vor dem Echtbetrieb: Testimport eines Teil-Rücklaufs mit einem ausgelassenen Gerät und des zweiten Rücklaufs derselben Nutzeinheit in AbSys.

## Offen, später umsetzen

### Korrekturen aus dem Praxistest

Gesammelt während des Tests, gebaut wird erst nach dem Test und nach Freigabe.

- [ ] **Gerätesuche verbessern.**
  - Heute: Die Suche in der Auftragsliste (`seiteListe`) und im Auftrag (`seiteAuftrag`) kennt nur die Gerätenummern aus der ursprünglichen AbSys-Datei. Es fehlen neu eingebaute und vor Ort aufgenommene Geräte, Gateways und nachträglich geänderte Namen. Nummern mit Leerzeichen oder führenden Nullen werden nicht vereinheitlicht. Ein Treffer öffnet nur den Auftrag oder die Nutzeinheit. Beide Suchfelder erscheinen erst ab 4 Aufträgen beziehungsweise 7 Nutzeinheiten.
  - Soll: Alle Geräte finden, alte wie neue. Jeder Treffer nennt Gerät, Raum, Nutzeinheit, Adresse und Auftrag und öffnet direkt das Gerät. Von dort führt „Zurück“ in die Nutzeinheit, damit dort weitere Arbeiten erledigt werden können, und danach in den Auftrag.
- [ ] **Funkschlüssel: Hersteller Wassergeräte ergänzen** (Kürzel `WGN`, in `HERSTELLER` in `src/funk.js`).
  - Zwei Schlüsselarten: Masterkeys für alle Geräte und Schlüssel, deren erste 8 Stellen die Gerätenummer sind.
  - Eingabe: Fängt der Schlüssel mit der Gerätenummer an, trägt die App die Nummer selbst ein. Weicht eine eingetragene Nummer ab, warnt sie.
  - Die übrigen 24 Stellen sind nach erster Prüfung des Betriebs immer gleich. Ein Eintrag als Muster (Gerätenummer + fester Teil) genügt, die App setzt den Schlüssel je Gerät zusammen. Reihenfolge: Einzelschlüssel, Muster, Masterkeys. So fällt eine Ausnahme als „Schlüssel passt nicht“ auf. Das Muster ist genauso geheim wie ein Masterkey.
  - Bis dahin geht es über die Excel-/CSV-Liste mit `WGN` in der Spalte Hersteller.
- [ ] **Hersteller von Hand ergänzen.**
  - In der Herstellerauswahl (App und Büro) der Punkt „Anderer Hersteller“ mit Feldern für Kürzel (genau 3 Buchstaben) und Name.
  - Der neue Hersteller gilt danach für alle, erscheint in der Auswahl, wird beim Excel-Import am Kürzel und am Namen erkannt und beim Mithören mit Namen angezeigt. Dafür braucht es eine kleine Tabelle in der Datenbank (Kürzel, Name, wer, wann).
  - Doppelte Kürzel verhindern. Umbenennen und löschen nur im Büro, löschen nur ohne gespeicherte Schlüssel.
  - Hilfe beim Kürzel: „Funk mithören“ zeigt bei unbekannten Herstellern das empfangene Kürzel, von dort direkt übernehmen.
- [ ] **Ablesemodus für Liegenschaft und Nutzeinheit** (größerer Punkt, eigene Freigabe nötig).
  - „Liegenschaft nur ablesen“: alle Nutzeinheiten der Reihe nach, je Gerät Stand, Stichtagswert, Foto oder Grund, ohne Montagefelder. Übersicht offen / abgelesen / nicht angetroffen.
  - „Einheit ablesen“: im Montageauftrag, wenn ein Tausch nicht stattfindet. Der Grund für den ausgefallenen Tausch bleibt Pflicht.
  - AbSys führt Ablesungen als eigene Datei (`ABSYS_ABRE`, Ordner `Export\Ablesung` und `Import\Ablesung`), nicht im Montage-Rücklauf. `K.lese` weist sie heute ab.
  - Reine Ablesung: Ablese-Datei aus AbSys laden, ausfüllen, zurückgeben. Vorher Aufbau an echten Hin- und Rückdateien prüfen und in der Testliegenschaft importieren.
  - Ablesung im Montageauftrag: Werte zunächst speichern und dem Büro zeigen. Nach AbSys nur, wenn es zur Liegenschaft eine Ablese-Datei gibt, denn der Rücklauf setzt auch das Ablesedatum der Nutzeinheit.
  - Später Werte per Funk vorschlagen (siehe „Funk mithören“).
  - Entschieden: nur Hauptablesung. Foto Pflicht nur bei Auffälligkeiten (Wert unplausibel, nicht ablesbar, Gerät fehlt), sonst freiwillig.
  - Vorhanden: echte Hin- und Rückdateien der Hauptablesung (`HA-…XML`) in `xml_eingang`, Bereich `ablesung`. Je Gerät u. a. `STD_NEU`, `STD_AKT`, `VBR`, `ABL_DATE`, `ABL_CODE`, `ABL_MEMO`, `ABL_IMG_FILE`; Stichtag der Liegenschaft in `AL_STICHTAG`. Zuerst klären, welcher Stand zum Stichtag und welcher der aktuelle ist.
  - Für Funk nutzen die Ablesenden heute Whitelisten der Hersteller-Software. Beispiel einer Whitelist und der zugehörigen Ergebnisdatei nötig.
- [ ] **Funkabgleich bei der Montage.** Die Nummer aus Scan oder Eingabe wird mit den empfangenen Geräten verglichen.
  - Grün: Nummer empfangen, Schlüssel passt, Wert plausibel zum Anfangsstand. Gelb: Nummer empfangen, aber Schlüssel fehlt, Geräteart weicht ab oder der Wert passt nicht. Rot: Nummer nach ausreichender Wartezeit nicht empfangen.
  - Bei Rot ähnliche empfangene Nummern vorschlagen, die zu keinem anderen Gerät gehören (Zahlendreher, fehlende oder doppelte Ziffer, führende Null). Nie automatisch ändern, immer neu scannen oder am Gerät bestätigen.
  - Beim Einscannen sofort prüfen, spätestens beim Abschluss der Nutzeinheit eine Liste „nicht empfangen“. Wartezeit je Hersteller beachten: Manche Geräte senden selten oder nur tagsüber, neue Geräte teils erst nach der Aktivierung.
  - Sperrt den Abschluss nicht. Rot geht als Hinweis mit in die Freigabe im Büro.
- [ ] **Ablesedatei aus dem Montageauftrag: Rest.** Listen und Prüfung sind gebaut (siehe „Funkablesung in der Monteur-App“). Offen:
  - Test, ob die Engelmann-Software unsere Liste annimmt (Android und Windows), auch ohne Schlüssel.
  - Ausbaustand und Stichtagswert aus dem Ergebnis vorschlagen, der Monteur bestätigt.
  - Selbst entschlüsselte Werte in die CSV für AbSys schreiben. Heute zeigt die App sie nur an.
  - Rote Geräte als Hinweis mit in die Freigabe im Büro geben.
- [ ] **Funkwerte sicher nach AbSys übergeben.** Noch nicht gebaut und nicht nachgewiesen. Bedingungen vor dem ersten echten Einsatz:
  - Zuordnung nur über Gerätenummer und Hersteller zu genau einem Gerät der geladenen Liegenschaft. Fremde, doppelte und unbekannte Nummern nie übernehmen, sondern auflisten.
  - Übernommen wird nur ein Stichtagswert, dessen Datum zum Stichtag der Liegenschaft passt. Einheit und Nachkommastellen müssen zum Gerät in AbSys passen.
  - Nichts überschreiben: Weicht ein Funkwert von einem schon erfassten Wert ab, entscheidet das Büro. Fehlende Geräte bleiben offen und werden gemeldet.
  - Zuordnung nie an der Geräteart scheitern lassen: Kaltwasserzähler können als Warmwasser funken. Übernehmen, als Hinweis ans Büro.
  - Maßgeblich ist das Stichtagsdatum aus dem Gerät (`Billing Date Device`), nicht `Billing Date` der Engelmann-Software. Beide können abweichen.
  - Liegt der Funkwert eines Wasserzählers unter dem letzten Stand **desselben Geräts** (gleiche Nummer, `ABL_STD` aus AbSys), nicht übernehmen, sondern ans Büro. Die Spalte `Comment Meter BO` der Engelmann-Datei ist dafür ungeeignet, sie enthält vermutlich den Stand des ausgebauten Vorgängers.
  - Übergabeweg: AbSys liest heute die CSV der Engelmann-Software direkt ein. Bevorzugt dieselbe Datei erzeugen (gleiche Spalten, Zahlen- und Datumsformate, Windows-1252). Vorher klären, welche Spalten AbSys auswertet.
  - **Medium Code:** AbSys braucht `0x07` für Kaltwasser. Funkt ein Kaltwasserzähler als Warmwasser (`0x06`), ändert das Büro den Code heute von Hand in der CSV. Die App setzt ihn selbst, aber nur, wenn die Nummer in der Liegenschaft als Kaltwasserzähler geführt wird, nie pauschal für alle `0x06`. Rohdaten bleiben unverändert, die Zahl der Korrekturen wird angezeigt.
  - Heute wird die CSV deshalb zweimal eingelesen, einmal mit `0x06` und einmal mit `0x07`. Ziel ist **ein** Einlesen. Achtung: Ein Kaltwasserzähler, der als Warmwasser funkt, steht doppelt in der Datei, als leere eigene Zeile (`0x07`) und mit Wert unter den unbekannten Geräten (`0x06`). Die Werte gehören in die eigene Zeile, die zweite entfällt. Mit einem Testimport prüfen.
  - Beim Ablesen vor Ort zählt nur die Nummer: Wert anzeigen, dazu der Hinweis „Funkt als Warmwasser, geführt als Kaltwasser“. Der Monteur bestätigt am Gerät, ob wirklich Kaltwasser anliegt, denn per Funk ist eine falsche Kennung nicht von einem vertauschten Zähler zu unterscheiden.
  - Übergangslösung ist gebaut: Büro, Reiter „Funkablesung“. Offen: Testimport einer korrigierten Datei in AbSys und Vergleich mit einer von Hand umgestellten.
  - Eigene Geräte ohne Empfang mit ähnlichen fremden Nummern vergleichen (Zahlendreher, fehlende Ziffer) und als Vorschlag zeigen.
  - Testimport in der Testliegenschaft und Vergleich Gerät für Gerät, danach eine echte Liegenschaft parallel zum bisherigen Weg.

- [x] **Schätzzähler nach AbSys** (gebaut, siehe „Messstelle ohne Zähler“). Offen: Schätzung für Kältezähler, dieselbe Nummer in zwei Liegenschaften. Danach Angebotsvorschlag bei „nachrüstbar“, Ampel je Liegenschaft und Schreiben an die Hausverwaltung.
- **Büro-Seite in der Tourenplanung** (in Abstimmung): eingebunden wie QuickOffer, bleibt auch allein lauffähig.
- [ ] **Heizraum nach AbSys** (gebaut, noch nicht freigegeben, siehe „Heizraum und Nutzergruppen“). Testimport in der Testliegenschaft nötig, es gibt keinen ausgefüllten Rückläufer als Vorlage. Zu prüfen: Kommen Trennung, Zähler, Brennstoff, Grundkosten, Bemerkung und Fotos an? Bei zwei Wärmezählern: Steht Heizung in `HZT_ME1` und Warmwasser in `HZT_ME2`?
- [ ] **Inbetriebnahmeprotokoll Wärmezähler (PTB TR K 9)** (eigene Freigabe nötig). AbSys hat `WMZ_PROT` und das Datenblatt `WMZ_SPLIT_PROT`. Bekanntes vorbelegen, Unterschrift des Monteurs, PDF für die Akte. Feldumfang gegen die aktuelle Richtlinie prüfen, Testimport nötig.

### Weitere Punkte

- [ ] **Testimport Gateway und vorhandener Rauchmelder ohne Einbaudatum** in der Testliegenschaft, vor dem echten Einsatz.
- [ ] **Heizkörper, zweite Stufe:** CMID in die Datei schreiben (`HKM_CMID`, erst nach Testimport), Bewertungsfaktor als Kontrollwert im Büro, Vorschlag der Formmerkmale aus dem Foto (nur mit Bestätigung, vorher an vorhandenen Fotos messen).
  - Bewertung kommt aus `HKB_T` im AbSys-Export zurück (TB07 Hersteller, TB08 Modell, TB09 CMID, TB10 Bewertungsfaktor, TB12 Leistung in Watt), Zuordnung über die Gerätenummer.
  - Der Faktor hängt auch vom HKV-Typ und der Bauhöhe ab. Hochrechnen nur über die Länge und nur bei gleicher CMID, Bauart, Höhe, Tiefe und gleichem HKV-Typ. Nur Kontrollwert für das Büro, maßgeblich bleibt die Bewertung in AbSys.
  - CMID im Rücklauf (`HKM_CMID`) erst nach einem Testimport.
- [ ] **Testimport Stufe 5, Wiedermontage mit A** (braucht den AbSys-Rechner). Zu klären: Klappt der Tausch `A12345678` → `12345678`, wenn das A schon im Auftrag steht, und auch, wenn das Büro es erst nach der Montage setzt? Bis dahin bleiben Wiedermontagen ohne A gesperrt (`montage_wieder_frei`); solche mit A im Auftrag hält das Büro an und trägt sie von Hand ein.

## Grenzen

- Prüfung Rauchmelder (RMP) ist gesperrt, es gibt dafür keine echte Beispieldatei. Tausch Rauchmelder (RTA, RTN) ist nach dem Aufbau der alten App umgesetzt, aber nicht mit echten Rückläufern verglichen.
- Die Skizzen der Formmerkmale (`src/formen.js`) sind eigene Vereinfachungen. Wo ein Bild fehlt, steht nur der Text; die Zahl entspricht der Erfassungsanleitung.
- Ohne Netz oder Anmeldung liegen neue Eingaben nur auf dem Handy, bis die Sicherung nachgeholt ist. Von Hand geladene Aufträge werden nicht gesichert.
- Gibt das Büro einen Teil-Rücklauf zurück, ist er bis zur ersten Änderung nur auf dem Handy, das ihn gesendet hat.
- Die Fotoprüfung ist an nachgestellten Bildern geeicht, nicht an echten Montagefotos. Sie fragt nur nach und sperrt nichts.
- Den Export verschiebt niemand mehr nach `Export\Auftrag\Data`, das hat bisher die alte App ausgelöst.
- Unterschriften bleiben im Foto-Speicher von Supabase und stehen nicht in der XML.
- Der Gerätetyp von Heizkostenverteilern wird aus dem Nummernkreis bisheriger Montagen vorgeschlagen. Neue Nummernkreise in `KREISE` in `src/kern.js` ergänzen.

## Entwicklung

`npm install`, `npm run build`, `npm test`. Mit `PWSH=<Pfad zu pwsh>` wird auch das Server-Skript geprüft. `test/echte-paare.mjs` vergleicht mit echten Export- und Rücklaufdateien; diese enthalten Kundendaten und gehören nicht ins Repo.
