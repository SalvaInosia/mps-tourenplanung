# MPS Montage-App

Ersetzt die AbSys-App bei der Montage: Auftrag laden, Geräte tauschen, fotografieren, abschließen. Das Ergebnis ist dieselbe Rücklauf-XML, die bisher die AbSys-App erzeugt hat. Die Ablesung ist nicht enthalten.

## Ablauf

1. AbSys legt den Auftrag wie bisher in `Export\Auftrag\<Monteur-Nr>\` ab. Das vorhandene Skript `absys-sync.ps1` lädt ihn in die Tourenplanung.
2. Der Monteur öffnet die App und sieht seine Aufträge. Danach geht alles auch ohne Netz.
3. Beim Abschluss gehen XML und Fotos an den Server; ohne Netz automatisch später.
4. `montage-ausgang.ps1` legt sie auf dem AbSys-Server in `Import\Auftrag` ab. AbSys liest sie wie gewohnt ein.

Ohne Server geht es auch: Auftrag als XML-Datei laden und den Rücklauf als ZIP mit XML und Fotos speichern.

## Einrichtung

Reihenfolge einhalten, jeder Schritt lässt sich einzeln prüfen.

1. **Datenbank:** `server/01-montage.sql` in Supabase ausführen. Es kommen nur neue Tabellen, Funktionen und ein nicht öffentlicher Foto-Speicher hinzu.
2. **Edge Function:** `server/montage-ausgang/index.ts` als `montage-ausgang` anlegen, `verify_jwt` aus (Schutz über denselben Schlüssel wie `absys-eingang`).
3. **App:** Inhalt von `dist/` im Vercel-Projekt der Tourenplanung unter `/montage/` ablegen. Anmeldung und Verbindungsdaten werden mitbenutzt.
4. **Stammdaten:** Als Büro anmelden, in den Einstellungen `AbSys.XML` laden. Damit haben alle Monteure Räume, Codes und Gerätekatalog. Passwörter und Lizenzdaten der Datei werden nicht übernommen.
5. **Monteure:** In der Tourenplanung muss beim Benutzer die Ressource und bei der Ressource die AbSys-Nummer stehen.
6. **Server-Skript:** `montage-ausgang.ps1` neben `absys-sync.ps1` legen, zuerst mit `-Test` starten. Der Test zeigt auch, in welchem Ordner die Fotos der bisherigen App liegen. Weicht er vom Importordner ab, in `absys-sync.json` als `"foto_ordner"` eintragen. Danach als geplante Aufgabe einrichten, z. B. alle 5 Minuten.
7. **Probelauf:** Einen Auftrag komplett mit der App bearbeiten und in AbSys einlesen, bevor die alte App abgeschaltet wird. Denselben Auftrag nicht in beiden Apps bearbeiten.

## Grenzen

- Prüfung Rauchmelder (RMP) ist gesperrt, es gibt dafür keine echte Beispieldatei. Tausch Rauchmelder (RTA, RTN) ist nach dem Aufbau der alten App umgesetzt, aber nicht mit echten Rückläufern verglichen.
- Heizkörper-Formmerkmale F01 bis F10 werden als Zahl eingegeben, ohne Bilder.
- Bis zum Senden liegen Eingaben und Fotos nur auf dem Handy. Browserdaten nicht löschen.
- Den Export verschiebt niemand mehr nach `Export\Auftrag\Data`, das hat bisher die alte App ausgelöst.
- Fotos bleiben nach der Übergabe im Foto-Speicher von Supabase, bis das Büro sie löscht.

## Entwicklung

`npm install`, `npm run build`, `npm test`. Mit `PWSH=<Pfad zu pwsh>` wird auch das Server-Skript geprüft. `test/echte-paare.mjs` vergleicht mit echten Export- und Rücklaufdateien; diese enthalten Kundendaten und gehören nicht ins Repo.
