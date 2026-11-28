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

## 6. Tests
```
node tests/listen-repeats.js index.html
node tests/speaking-time.js index.html
node tests/start-position.js index.html
node tests/round-cancellation.js index.html
node tests/ab-loop.js
node tests/writeout.js
```

## 7. Release
1. In `sw.js` `CACHE = 'echo-shell-vN'` erhöhen und neue Dateien in `CORE` eintragen.
2. `README_DE.txt` und diese `UEBERGABE.md` nachführen.
3. Tests aus Abschnitt 6 laufen lassen.
4. Auf `main` committen und pushen. GitHub Pages stellt die App bereit.
5. Live einmal hart neu laden, Cache-Name in den DevTools prüfen (`echo-shell-v14`).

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
