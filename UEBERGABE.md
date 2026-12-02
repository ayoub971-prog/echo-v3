# Übergabe: Echo (Version 6, Cache echo-shell-v14)

## 1. Rolle und Regeln
- Kostenlose statische PWA auf GitHub Pages, ohne Konto, ohne Schlüssel, ohne bezahlte Dienste.
- Soll nach dem Ende eines xAI-Abos weiterlaufen.
- Offener, dokumentierter Code (MIT), damit andere Assistenten weitermachen können.
- Deutsch (de-CH, ss statt ß), grosse Schrift und Knöpfe, stabil auf Samsung Galaxy S25 (Chrome) und iPad (Safari).
- Keine E-Mails oder Konten im Namen von Ayoub anlegen.

## 1b. Aktueller Stand
- Live: https://ayoub971-prog.github.io/echo-v3/
- Repo: https://github.com/ayoub971-prog/echo-v3 (Branch `main`)
- Cache: `echo-shell-v14` in `sw.js`
- Version 6 ergänzt die A-B-Wortwiederholung und die beiden Schriftfelder. Tempo bleibt immer normal.

## 2. Ziel und Nutzer
Ayoub übt Sprachen, indem er ein kurzes Stück Audio (ein Wort oder einen Satz) hört und nachspricht. Er will Anfang und Ende genau setzen, nur dieses Stück hören, und darunter sehen, wie man es schreibt – plus die deutsche Bedeutung.

## 3. Architektur
Statische Dateien, kein Build-Schritt, ES-Module nur für das optionale transformers.js (per dynamischem `import` von jsDelivr, erst bei Bedarf).

Wichtige Dateien:
- `index.html` – Oberfläche, Training, Verdrahtung
- `js/ab-loop.js` – reine A-B-Hilfsfunktionen (testbar, ohne DOM)
- `js/writeout.js` – Speichern der Schriftfelder, Fortschrittstexte, Whisper + Opus-MT
- `convert.js` / `convert-worker.js` / `lame.min.js` – Verkleinern hochgeladener Audios nach MP3
- `sw.js` – App-Hülle cachen (nicht die KI-Modelle; die cached transformers.js selbst)
- `tests/` – Unit-Tests, Aufruf z. B. `node tests/ab-loop.js`

## 4. A-B-Wiederholung
- A und B legen das Stück fest (mindestens 0,05 s). Standard: Startstelle + Stücklänge.
- Wellenform mit zwei Griffen, „A setzen“ / „B setzen“, ±0,1 s, Zoom.
- „Nur A–B anhören“ und die Original-Wiedergabe im Training nutzen `AudioBufferSourceNode.start(when, offset, duration)` mit `playbackRate = 1`.
- Dateien bis 6 Minuten werden einmal als Mono-Puffer dekodiert; längere Dateien fensterweise.
- Fällt die Dekodierung aus, gibt es den bisherigen HTML-Audio-Pfad als Rückfall.
- **Wort-Modus** (`loopCustom`): sobald der Nutzer A oder B selbst setzt, kein automatisches Weiterspringen. Die Einstellung „Danach automatisch zum nächsten Stück“ gilt weiter für unveränderte Raster-Stücke.
- `echo.settings` in localStorage bleibt kompatibel (keine Pflichtfelder geändert).

## 5. Schriftfelder
- Zwei grosse Felder: Lernsprache oben, Deutsch unten. Immer von Hand änderbar.
- Speicherung: localStorage-Schlüssel `echo.writeout`, je Audio (id oder Dateiname+Dauer) und A-B-Schlüssel (0,05-s-Raster).
- Automatik nur bei Bedarf: `Xenova/whisper-tiny` (Schreibweise, mehrsprachig), danach bei unterstützter Sprache `Xenova/opus-mt-*-de`. Fortschritt auf Deutsch.
- Schlägt die Erkennung fehl oder ist kein Netz für den Erst-Download da, bleiben die Felder leer und editierbar.
- Von Hand gespeicherter Text wird nicht automatisch überschrieben (Taste „Erneut erkennen“ schon).

## 5b. Buch vorlesen (`reader.html`)
Eigene Seite, erreichbar über den grossen Knopf «📖 Buch vorlesen» ganz unten auf der Echo-Hauptseite. «← Echo» führt zurück.
- **Technik:** Web Speech API (`speechSynthesis`), also die Stimmen des Geräts. Kostenlos, kein Konto, kein KI-Dienst, offline. Dateien: `reader.html`, `js/reader-core.js` (Sätze, Buchmodell, Sprecher), `js/reader-import.js` (TXT/EPUB/PDF), `js/reader-app.js` (Oberfläche, Bibliothek).
- **Import:** Text einfügen, `.txt` (UTF-8 oder Windows-1252), `.epub` (entpackt mit `vendor/fflate`, Kapitel aus nav/NCX), `.pdf` mit Textebene (`vendor/pdfjs`, pdf.js 4.10.38 legacy, erst beim ersten PDF geladen, im Service Worker vorgespeichert). Gescannte PDFs ohne Text und DRM-geschützte EPUBs werden mit deutscher Meldung abgelehnt (keine OCR).
- **Speicher:** IndexedDB `echo-reader` (Stores `books` = Titel/Lesezeichen, `texts` = Sätze/Kapitel). Position pro Buch und Einstellungen in localStorage (`echo.reader.pos`, `echo.reader.settings`). Bestehende Echo-Schlüssel bleiben unberührt.
- **Android-Eigenheiten, die der Sprecher abfängt:** Chrome bricht lange Utterances ab, deshalb Satz für Satz und lange Sätze in Stücke ≤ 200 Zeichen. Ein Wachhund schaltet bei hängender Ausgabe weiter. «Pause» = abbrechen und den Satz beim Weiterlesen neu beginnen (`pause()` ist auf Android unzuverlässig). Starten nur per Tipp (iOS-Pflicht). Jeder Rückruf ist durch ein Token gegen alte Utterances geschützt.
- **Ton pro Buch:** Stimme, Tempo, Tonhöhe, Lautstärke und Satzpause werden in der IndexedDB am Buch gespeichert (`meta.audio`). Beim Öffnen gelten die Werte dieses Buchs. Ein neues Buch übernimmt die zuletzt benutzten Werte als Start. Fehlt die gespeicherte Stimme auf dem Gerät, wählt Echo eine deutsche Ersatzstimme und sagt das dezent. In «⚙️ Ton» steht «Einstellungen für: <Buchtitel>». In der Bibliothek sieht man Stimme und Tempo je Buch. Bestehende Bücher ohne diese Felder übernehmen einmal die bisherigen globalen Werte. Schriftgrösse, Hell/Dunkel, Mitscrollen, Wake Lock, Aussprache-Liste und Satz-Schleife bleiben global.
- **Stimmen-Schnellwahl:** In der Lese-Ansicht steht unter «Vorlesen» der grosse Knopf «🗣 Stimme» mit dem aktuellen Stimmennamen. Ein Tipp öffnet eine grosse Liste (Deutsch zuerst); jede Stimme hat ein Probehören. Die Auswahl gilt sofort ab dem aktuellen Satz und wird für das Buch gespeichert.
- **Tempo immer sichtbar:** In der Lese-Ansicht stehen grosse Knöpfe «− Tempo» / «Tempo +» mit dem aktuellen Wert (z. B. «1,2×») fest in der Leiste unter Vorlesen. Eine Änderung gilt sofort ab dem aktuellen Satz und wird am Buch gespeichert.
- **Funktionen:** Stimmenwahl (Deutsch zuerst, CH vor DE vor AT) mit Probehören, Tempo 0,5–2,0, Tonhöhe, Lautstärke, Pause zwischen Sätzen, Satz 1–5× wiederholen, Satz-Schleife, Satz/Absatz/Kapitel springen, Mitlesen mit Hervorhebung und Mitscrollen, Antippen eines Satzes startet dort, Kapitelliste, Lesezeichen, automatisches Weiterlesen an der letzten Stelle, mehrere Bücher mit Löschen (mit Bestätigung), Schlaf-Timer (15–90 Min. oder Kapitelende), Schriftgrösse, Hell/Dunkel, Fortschritt in Prozent mit Restzeit, Aussprache-Liste (`Wort=Aussprache`), Media-Session-Tasten, Wake Lock.
- **Service Worker:** `reader.html` und alle Reader-Dateien sind in `CORE`. Der Rückfall bei fehlendem Netz gilt nur noch für Seitenaufrufe (`mode === 'navigate'`); `reader.html` fällt auf `reader.html` zurück, alles andere auf `index.html`. Skripte werden nie durch `index.html` ersetzt.

### Grenzen (ehrlich)
- **Bildschirm aus / anderer App:** Mit der Web Speech API hört Chrome auf Android oft auf zu sprechen, sobald der Bildschirm ausgeht oder die Seite im Hintergrund ist. Echo hält deshalb den Bildschirm wach (Wake Lock, abschaltbar) und startet den Satz beim Zurückkehren neu. Echtes Hörbuch mit gesperrtem Bildschirm geht nur mit einer nativen App.
- **Kein MP3-Export:** Das Web Speech API gibt kein Audio heraus.
- **Stimmen hängen vom Gerät ab.** Es gibt keine eigene Stimme in Echo.
- Der Fortschritt «Restzeit» ist eine Schätzung (150 Wörter/Min. bei Tempo 1,0).
- PDFs: Spalten, Fussnoten und Tabellen können die Lesereihenfolge stören. Kopf-/Fusszeilen werden erkannt und weggelassen, wenn sie sich auf den Seiten wiederholen.
- Sehr grosse Bücher: Es wird immer nur ein Kapitel (höchstens ca. 250–500 Sätze) im Bildschirm aufgebaut.

### Bessere deutsche Stimme auf dem Samsung (S25 Ultra)
1. **Einstellungen → Allgemeine Verwaltung → Text-in-Sprache** öffnen.
2. Bevorzugte Engine wählen: «Google-Sprachausgabe» oder «Samsung Text-in-Sprache». Mit dem Zahnrad daneben die Sprache **Deutsch (Schweiz/Deutschland)** wählen und auf **Sprachdaten installieren** tippen. Dort die beste verfügbare Stimme laden (bei Google: «Deutsch (Deutschland)», am besten die hochwertige Variante).
3. In Echo → «📖 Buch vorlesen» → Buch öffnen → «⚙️ Ton» → Stimme wählen → «▶ Probehören».
4. Chrome einmal komplett schliessen und neu öffnen, falls eine neu installierte Stimme nicht in der Liste erscheint.
Auf dem iPad: **Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen → Deutsch**, dort eine Stimme mit «Erweitert» oder «Premium» laden.

## 6. Tests
```
node tests/listen-repeats.js index.html
node tests/speaking-time.js index.html
node tests/start-position.js index.html
node tests/round-cancellation.js index.html
node tests/ab-loop.js
node tests/writeout.js
node tests/reader-core.js
# Browser (Playwright/Chromium, Server im Repo: python3 -m http.server 8765 --bind 127.0.0.1)
python3 tests/reader-browser.py
# Testbücher neu erzeugen: python3 tests/make-reader-fixtures.py
```

## 7. Release
1. In `sw.js` `CACHE = 'echo-shell-vN'` erhöhen und neue Dateien in `CORE` eintragen.
2. `README_DE.txt` und diese `UEBERGABE.md` nachführen.
3. Tests aus Abschnitt 6 laufen lassen.
4. Auf `main` committen und pushen. GitHub Pages stellt die App bereit.
5. Live einmal hart neu laden, Cache-Name in den DevTools prüfen (`echo-shell-v17`).

## 8. Grenzen
- Schrifterkennung: siehe README (Downloadgrösse, Sprachen, Qualität von Whisper-tiny).
- Echtes Gerät (Samsung S25, iPad, S Pen) muss nach dem Release noch von Ayoub geprüft werden.
- Sehr lange Audios (über 6 Minuten): Wellenform nur im sichtbaren Fenster, MP3-Schnitt annähernd.
- Safari kann WebAssembly-Modelle langsamer laden; WebGPU wird bewusst nicht vorausgesetzt (WASM).
- Kein Langsam-Modus (Ayoub: immer normales Tempo).

## 9. Offene Ideen
- Bessere Erkennung mit einem etwas grösseren Modell, nur wenn Ayoub das will (mehr Download).
- Weitere Opus-MT-Sprachpaare nach Bedarf.
- A-B-Bereiche in der Bibliothek sichtbar machen.
