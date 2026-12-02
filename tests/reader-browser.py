#!/usr/bin/env python3
"""Browser-Test Echo Vorleser (Chromium, gefälschte Sprachausgabe).
Aufruf: python3 tests/reader-browser.py   (Server: python3 -m http.server 8765 --bind 127.0.0.1 im Repo; ECHO_URL für Live-Test)"""
import os, sys, time, json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).parent; FX = ROOT / 'fixtures'
URL = os.environ.get('ECHO_URL', 'http://127.0.0.1:8765/')
CHROME = os.environ.get('CHROME') or next((c for c in ['/home/box/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome', '/usr/bin/google-chrome'] if os.path.exists(c)), None)
SHOTS = Path(os.environ.get('SHOTS', '')) if os.environ.get('SHOTS') else None
FAKE = r"""
(() => {
  const voices = [
    { name: 'Test English', lang: 'en-US', voiceURI: 'en1', localService: true },
    { name: 'Anna', lang: 'de-DE', voiceURI: 'de1', localService: true },
    { name: 'Heidi', lang: 'de-CH', voiceURI: 'ch1', localService: true },
  ];
  window.__spoken = []; let cur = null;
  window.SpeechSynthesisUtterance = function (t) { this.text = t; this.rate = 1; this.pitch = 1; this.volume = 1; this.voice = null; this.lang = ''; };
  window.__auto = true; window.__speakMs = 30;
  const synth = {
    speaking: false, pending: false, paused: false,
    getVoices: () => voices, addEventListener() {},
    speak(u) { cur = u; this.speaking = true; window.__spoken.push({ text: u.text, voice: u.voice && u.voice.name, rate: u.rate, pitch: u.pitch, volume: u.volume });
      if (window.__auto) setTimeout(() => { if (cur === u) { cur = null; synth.speaking = false; u.onend && u.onend({}); } }, window.__speakMs); },
    cancel() { const u = cur; cur = null; this.speaking = false; if (u && u.onerror) u.onerror({ error: 'interrupted' }); },
    pause() {}, resume() {}
  };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
})();
"""
fails = []; passed = 0
def check(name, cond, extra=''):
    global passed
    if cond: passed += 1; print('ok   -', name)
    else: fails.append(name); print('FAIL -', name, extra)

def wait_for(page, js, timeout=5000):
    try: page.wait_for_function(js, timeout=timeout); return True
    except Exception: return False

def spoken(page): return page.evaluate('window.__spoken.map(x=>x.text)')
def cur_idx(page): return page.evaluate('window.EchoReader.speaker.state.index')
def banner(page): return page.inner_text('#libBanner') if page.is_visible('#libBanner') else ''

def run(p, vp, tag):
    br = p.chromium.launch(executable_path=CHROME, args=['--no-sandbox'])
    ctx = br.new_context(viewport=vp, locale='de-CH', service_workers='allow')
    ctx.add_init_script(FAKE)
    page = ctx.new_page(); errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    return br, ctx, page, errs

with sync_playwright() as p:
    br, ctx, page, errs = run(p, {'width': 412, 'height': 915}, 'phone')
    # 1) Echo-Hauptseite: Knopf ganz unten
    page.goto(URL); page.wait_for_selector('#readerLink')
    check('Hauptseite hat «Buch vorlesen»-Knopf', 'Buch vorlesen' in page.inner_text('#readerLink'))
    last = page.evaluate("(() => { const m = document.querySelector('main'); const els=[...m.children].filter(e=>e.offsetHeight>0); return els[els.length-1].id; })()")
    check('Knopf ist das unterste Element der Hauptseite', last == 'readerLink', last)
    h = page.evaluate("document.getElementById('readerLink').getBoundingClientRect().height"); check('Knopf gross genug (≥ 56 px)', h >= 56, h)
    page.click('#readerLink'); page.wait_for_url('**/reader.html'); page.wait_for_selector('#btnAdd')
    check('Knopf öffnet reader.html', page.title().startswith('Echo – Buch vorlesen'))
    check('Zurück-Link führt zu Echo', page.get_attribute('#toEcho', 'href') == './')
    check('Bibliothek zuerst leer', 'Noch kein Buch' in page.inner_text('#books'))

    # 2) Import
    page.set_input_files('#file', str(FX / 'testbuch.epub')); page.wait_for_selector('.book')
    check('EPUB importiert, Titel aus Metadaten', 'Bello und die Katze' in page.inner_text('#books'), page.inner_text('#books'))
    page.set_input_files('#file', str(FX / 'testbuch.pdf')); wait_for(page, "document.querySelectorAll('.book').length===2", 20000)
    check('PDF mit Textebene importiert', page.locator('.book').count() == 2, banner(page))
    page.set_input_files('#file', str(FX / 'scan.pdf')); wait_for(page, "document.getElementById('libBanner').classList.contains('err')", 20000)
    check('Gescanntes PDF wird ehrlich abgelehnt', 'keinen Text' in banner(page) and page.locator('.book').count() == 2, banner(page))
    page.set_input_files('#file', str(FX / 'testbuch-latin1.txt')); wait_for(page, "document.querySelectorAll('.book').length===3")
    check('TXT (Windows-1252) importiert', page.locator('.book').count() == 3, banner(page))
    page.set_input_files('#file', {'name': 'x.docx', 'mimeType': 'application/zip', 'buffer': b'PK'}); wait_for(page, "document.getElementById('libBanner').classList.contains('err')")
    check('Unbekanntes Format: deutsche Meldung', 'TXT, EPUB oder PDF' in banner(page), banner(page))
    page.set_input_files('#file', {'name': 'kaputt.epub', 'mimeType': 'application/epub+zip', 'buffer': b'kein zip'}); wait_for(page, "/öffnen/.test(document.getElementById('libBanner').textContent)")
    check('Kaputte EPUB: deutsche Meldung', 'EPUB' in banner(page), banner(page))
    page.click('#btnPaste'); page.fill('#pTitle', 'Mein Text'); page.fill('#pText', 'Erster Satz. Zweiter Satz!\n\nNeuer Absatz hier.'); page.click('#pOk')
    wait_for(page, "document.querySelectorAll('.book').length===4"); check('Eingefügter Text gespeichert', 'Mein Text' in page.inner_text('#books'))
    if SHOTS: SHOTS.mkdir(parents=True, exist_ok=True); page.screenshot(path=str(SHOTS / 'phone-01-bibliothek.png'))

    # 3) Lesen
    def open_book(title):
        page.locator('.book').filter(has=page.locator('.t', has_text=title)).first.locator('[data-act=open]').click(); page.wait_for_selector('#text .s')
    open_book('Bello und die Katze')
    check('Kapitelliste aus EPUB-Inhaltsverzeichnis', page.evaluate("EchoReader.state().book.chapters.map(c=>c.title).join('|')") == 'Der Anfang|Die Reise|Das Ende')
    check('Kapitelüberschrift ist Teil des Textes (wird angesagt) und steht nicht doppelt auf dem Bildschirm', page.evaluate('EchoReader.state().book.sent[0]') == 'Der Anfang' and page.inner_text('#ctitle') == '')
    page.click('#play'); wait_for(page, 'window.__spoken.length>=3')
    sp = spoken(page); check('Vorlesen beginnt beim ersten Satz, satzweise', sp[0] == 'Der Anfang' and sp[1].startswith('Es war einmal'), sp[:3])
    check('Aktueller Satz ist hervorgehoben', page.locator('.s.cur').count() == 1)
    check('Standardstimme ist Deutsch (CH zuerst)', page.evaluate('window.__spoken[0].voice') == 'Heidi', page.evaluate('window.__spoken[0].voice'))
    page.click('#play'); time.sleep(0.2); i0 = cur_idx(page); n0 = len(spoken(page)); time.sleep(0.4)
    check('Pause hält an', len(spoken(page)) == n0 and not page.evaluate('EchoReader.speaker.state.playing'))
    page.evaluate('window.__auto=false')
    page.click('#sNext'); check('Satz vor', cur_idx(page) == i0 + 1); page.click('#sPrev'); page.click('#sPrev'); check('Satz zurück', cur_idx(page) == max(0, i0 - 1))
    page.evaluate('EchoReader.speaker.jump(0)'); page.click('#pNext'); check('Absatz vor', cur_idx(page) == 1, cur_idx(page)); page.click('#pNext'); check('Absatz vor (2)', cur_idx(page) == 3, cur_idx(page)); page.click('#pPrev'); check('Absatz zurück', cur_idx(page) == 1, cur_idx(page)); page.click('#kNext'); check('Kapitel vor', page.evaluate("EchoReader.state().chIdx") == 1)
    page.click('#kPrev'); check('Kapitel zurück (zum Anfang des vorigen)', page.evaluate("EchoReader.state().chIdx") == 0)
    page.click('.s[data-i="5"]'); check('Tippen auf Satz startet dort', cur_idx(page) == 5 and page.evaluate('EchoReader.speaker.state.playing'))
    wait_for(page, 'window.__spoken.length>0 && window.__spoken[window.__spoken.length-1].text.startsWith("Sie sprachen")'); check('Tippen spricht genau diesen Satz', 'Sie sprachen' in spoken(page)[-1], spoken(page)[-1])
    page.click('#play'); page.evaluate('window.__auto=true')
    # Kapitelliste
    page.click('#cChap'); page.wait_for_selector('#chapList button'); check('Kapitelliste zeigt 3 Kapitel', page.locator('#chapList button').count() == 3)
    page.locator('#chapList button').nth(2).click(); check('Kapitel antippen springt', page.evaluate("EchoReader.state().chIdx") == 2 and page.inner_text('#text').startswith('Das Ende'))
    # Einstellungen
    page.click('#cSet'); page.wait_for_selector('#selVoice')
    if SHOTS: page.screenshot(path=str(SHOTS / 'phone-03-einstellungen-oben.png'))
    opts = page.evaluate("[...document.querySelectorAll('#selVoice option')].map(o=>o.textContent)")
    check('Stimmenliste: deutsche zuerst', 'Heidi' in opts[0] and 'Anna' in opts[1] and 'English' in opts[2], opts)
    page.select_option('#selVoice', 'de1')
    def setr(sel, v): page.evaluate("([s,v])=>{const r=document.querySelector(s);r.value=v;r.dispatchEvent(new Event('input',{bubbles:true}));r.dispatchEvent(new Event('change',{bubbles:true}))}", [sel, str(v)])
    setr('#rRate', 1.5); setr('#rPitch', 0.8); setr('#rVol', 0.5)
    page.evaluate('window.__spoken.length=0'); page.click('#btnTest'); wait_for(page, 'window.__spoken.length>=1')
    t = page.evaluate('window.__spoken[0]'); check('Probehören nutzt Stimme/Tempo/Tonhöhe/Lautstärke', t['voice'] == 'Anna' and t['rate'] == 1.5 and t['pitch'] == 0.8 and t['volume'] == 0.5 and t['text'].startswith('Hallo'), t)
    setr('#rFont', 30); check('Schriftgrösse wirkt', page.evaluate("getComputedStyle(document.getElementById('text')).fontSize") == '30px')
    page.click('#thLight'); check('Helles Design', page.evaluate("document.body.dataset.theme") == 'light')
    page.click('#thDark')
    page.fill('#tPron', 'Bello=Bäloh'); page.dispatch_event('#tPron', 'change')
    if SHOTS: page.screenshot(path=str(SHOTS / 'phone-03-einstellungen.png'))
    page.click('#shSet [data-close]')
    page.evaluate('EchoReader.speaker.play(0)'); wait_for(page, 'window.__spoken.length>=2')
    sp = page.evaluate('window.__spoken'); check('Gewählte Stimme/Tempo werden beim Vorlesen benutzt', sp[0]['voice'] == 'Anna' and sp[0]['rate'] == 1.5, sp[0])
    page.click('#cLoopBtn'); page.evaluate('window.__spoken.length=0'); time.sleep(0.5); page.click('#cLoopBtn')
    sp = spoken(page); check('Satz-Schleife wiederholt denselben Satz', len(sp) >= 3 and len(set(sp[:3])) == 1, sp[:4])
    page.click('#play'); page.evaluate("EchoReader.speaker.jump(0)")
    setr('#rRep', 1)
    page.click('#cSet'); setr('#rRep', 2); page.click('#shSet [data-close]'); page.evaluate('window.__spoken.length=0'); page.click('#play'); wait_for(page, 'window.__spoken.length>=3'); sp = spoken(page)
    check('«Jeden Satz wiederholen» 2×', sp[0] == sp[1] and sp[2] != sp[1], sp[:3]); page.click('#play'); page.click('#cSet'); setr('#rRep', 1); page.click('#shSet [data-close]')
    # Tempo-Knöpfe
    r0 = page.evaluate('EchoReader.settings().rate'); page.click('#rateUp'); check('Tempo-Knopf', abs(page.evaluate('EchoReader.settings().rate') - (r0 + 0.1)) < 0.01)
    # Lesezeichen
    page.evaluate('EchoReader.speaker.jump(5)'); page.click('#cMark'); check('Lesezeichen setzen', 'Gemerkt' in page.inner_text('#cMark'))
    page.evaluate('EchoReader.speaker.jump(1)'); page.click('#cMarks'); page.wait_for_selector('#markList [data-go]')
    check('Lesezeichen in Liste', page.locator('#markList [data-go]').count() == 1); page.click('#markList [data-go]'); check('Lesezeichen springt', cur_idx(page) == 5)
    page.click('#cMarks'); page.click('#markList [data-del]'); check('Lesezeichen löschen', page.locator('#markList [data-go]').count() == 0); page.click('#shMarks [data-close]')
    # Schlaf-Timer
    page.evaluate("EchoReader.speaker.jump(0)"); page.click('#play'); wait_for(page, 'window.__spoken.length>0')
    page.click('#cSleep'); page.locator('#sleepList button').nth(0).click()
    page.evaluate("(()=>{const o=Date.now;Date.now=()=>o()+16*60000;})()"); page.evaluate('window.__echoSleepTick()'); time.sleep(0.2)
    check('Schlaf-Timer (Zeit) hält an', not page.evaluate('EchoReader.speaker.state.playing')); page.evaluate("EchoReader.speaker.jump(0)")
    page.click('#cSleep'); page.locator('#sleepList button').nth(5).click(); page.evaluate('window.__spoken.length=0'); page.click('#play')
    check('Schlaf-Timer (Kapitelende) hält am nächsten Kapitel an', wait_for(page, 'window.EchoReader.state().chIdx===1 && !window.EchoReader.speaker.state.playing', 8000), page.evaluate('EchoReader.state().chIdx'))
    # Fortschritt
    check('Fortschritt zeigt Prozent/Restzeit/Kapitel', all(w in page.inner_text('#ptxt') for w in ['%', 'noch', 'Kapitel 2 von 3']), page.inner_text('#ptxt'))
    page.evaluate("EchoReader.speaker.jump(7)")
    if SHOTS:
        page.evaluate("document.getElementById('toast').classList.add('hidden')"); page.evaluate('window.__auto=false'); page.click('#play'); page.screenshot(path=str(SHOTS / 'phone-02-lesen.png')); page.click('#play'); page.evaluate('window.__auto=true')
        page.click('#cChap'); page.screenshot(path=str(SHOTS / 'phone-04-kapitel.png')); page.click('#shChap [data-close]')
    pos = page.evaluate('EchoReader.speaker.state.index')
    # Wiederaufnahme nach Neuladen
    page.reload(); page.wait_for_selector('.book')
    check('Nach Neuladen: «Weiterlesen» und Prozent', 'Weiterlesen' in page.locator('.book', has_text='Bello').inner_text(), page.locator('.book', has_text='Bello').inner_text())
    open_book('Bello und die Katze'); check('Automatisch an letzter Position', cur_idx(page) == pos, (cur_idx(page), pos))
    check('Aktueller Satz steht im Sichtbereich', page.evaluate("(()=>{const r=document.querySelector('.s.cur').getBoundingClientRect();return r.top>=0&&r.bottom<=innerHeight})()"))
    # Zurück zur Bibliothek per Zurück-Taste
    page.go_back(); check('Zurück-Taste führt in die Bibliothek (nicht zu Echo)', page.is_visible('#vLib') and page.url.endswith('reader.html'))
    # PDF-Buch lesen
    open_book('testbuch'); chs = page.evaluate("EchoReader.state().book.chapters.length"); sent = page.evaluate("EchoReader.state().book.sent")
    check('PDF-Buch: Text vorhanden, Umlaute korrekt', any('Zürich' in s for s in sent) and chs >= 1, sent[:3]); page.go_back()
    # Löschen
    page.locator('.book', has_text='Mein Text').locator('[data-act=del]').click(); page.click('#cfNo'); check('Löschen abbrechen behält Buch', page.locator('.book', has_text='Mein Text').count() == 1)
    page.locator('.book', has_text='Mein Text').locator('[data-act=del]').click(); page.click('#cfYes'); wait_for(page, "document.querySelectorAll('.book').length===3"); check('Löschen mit Bestätigung entfernt Buch', page.locator('.book', has_text='Mein Text').count() == 0)

    # 3b) Ton-Einstellungen pro Buch
    def paste_book(title, text):
        page.click('#btnPaste'); page.fill('#pTitle', title); page.fill('#pText', text); page.click('#pOk'); page.wait_for_selector('.book .t', timeout=5000)
        wait_for(page, f"Array.from(document.querySelectorAll('.book .t')).some(t=>t.textContent==={title!r})")
    def lib_line(title):
        return page.locator('.book').filter(has=page.locator('.t', has_text=title)).locator('.m.audio').inner_text()
    def audio_of():
        return page.evaluate("(()=>{const s=EchoReader.settings(), b=EchoReader.state().book; return {rate:s.rate,pitch:s.pitch,volume:s.volume,voiceKey:s.voiceKey,gapMs:s.gapMs,title:b&&b.meta.title,stored:b&&b.meta.audio};})()")
    paste_book('Buch Alpha', 'Alpha eins. Alpha zwei. Alpha drei.')
    open_book('Buch Alpha')
    # Stimmen-Schnellwahl in der Lese-Ansicht
    vn = page.inner_text('#cVoiceName'); vh = page.evaluate("(()=>{const b=document.getElementById('cVoice').getBoundingClientRect(); return {h:b.height, visible:b.top>=0 && b.bottom<=innerHeight+1, label:document.getElementById('cVoice').innerText};})()")
    check('Knopf «Stimme» ist gross, sichtbar und zeigt den aktuellen Namen', vh['h']>=60 and vh['visible'] and 'Heidi' in vn and 'Stimme' in vh['label'], (vn, vh))
    page.click('#cVoice'); page.wait_for_selector('#voiceList .pick')
    names = page.evaluate("[...document.querySelectorAll('#voiceList .pick')].map(b=>b.innerText)")
    groups = page.evaluate("[...document.querySelectorAll('#voiceList .vgrp')].map(g=>g.textContent)")
    check('Stimmenliste: Deutsch zuerst, jede Stimme mit Probehören',
        names[0].startswith('Heidi') and names[1].startswith('Anna') and 'English' in names[2] and groups[0]=='Deutsch'
        and page.locator('#voiceList [data-preview]').count()==3, (names, groups))
    check('Aktuelle Stimme ist in der Liste markiert', 'Heidi' in page.locator('#voiceList .pick.on').inner_text())
    if SHOTS:
        page.evaluate("document.getElementById('toast').classList.add('hidden')")
        page.screenshot(path=str(SHOTS / 'phone-08-stimme.png'))
    key0, name0 = audio_of()['voiceKey'], page.inner_text('#cVoiceName')
    page.evaluate('window.__spoken.length=0')
    page.locator('#voiceList [data-preview="de1"]').click()
    wait_for(page, 'window.__spoken.length>=1')
    prev = page.evaluate('window.__spoken[0]')
    check('Probehören in der Liste nutzt genau diese Stimme, ohne die Auswahl zu ändern',
        prev['voice']=='Anna' and prev['text'].startswith('Hallo') and audio_of()['voiceKey']==key0 and page.inner_text('#cVoiceName')==name0, (prev, audio_of()['voiceKey'], name0))
    page.click('#shVoice [data-close]')
    page.evaluate('window.__auto=false; window.__spoken.length=0'); page.click('#play'); wait_for(page, 'window.__spoken.length>=1')
    page.click('#cVoice'); page.wait_for_selector('#voiceList .pick')
    page.locator('#voiceList [data-pick="de1"]').click()
    wait_for(page, "document.getElementById('shVoice').classList.contains('hidden')")
    wait_for(page, 'window.__spoken.length>=2')
    spv = page.evaluate('window.__spoken')
    check('Auswahl gilt sofort ab dem aktuellen Satz und schliesst die Liste',
        page.inner_text('#cVoiceName')=='Anna' and audio_of()['voiceKey']=='de1' and audio_of()['stored']['voiceKey']=='de1'
        and spv[-1]['voice']=='Anna' and spv[-1]['text']==spv[0]['text'], (page.inner_text('#cVoiceName'), spv))
    page.click('#play')  # Pause
    page.click('#cSet'); page.wait_for_selector('#selVoice')
    check('Einstellungen nennen das geöffnete Buch', 'Einstellungen für: Buch Alpha' in page.inner_text('#setFor'), page.inner_text('#setFor'))
    page.select_option('#selVoice', 'de1')
    setr('#rRate', 1.5); setr('#rPitch', 0.8); setr('#rVol', 0.5); setr('#rGap', 500)
    page.click('#shSet [data-close]')
    check('Tempo-Anzeige zeigt 1,5×', page.inner_text('#rateLbl') == '1,5×', page.inner_text('#rateLbl'))
    rh = page.evaluate("(()=>{const b=document.getElementById('rateUp').getBoundingClientRect(), l=document.getElementById('rateLbl').getBoundingClientRect(); return {bh:b.height, visible:b.bottom<=innerHeight+1 && b.top>=0 && l.bottom<=innerHeight+1};})()")
    check('Tempo −/+ ist gross (≥ 60 px) und immer sichtbar', rh['bh'] >= 60 and rh['visible'], rh)
    # Änderung wirkt sofort ab dem aktuellen Satz
    page.evaluate('window.__auto=false; window.__spoken.length=0'); page.click('#play')
    wait_for(page, 'window.__spoken.length>=1')
    page.click('#rateUp'); wait_for(page, 'window.__spoken.length>=2')
    sp = page.evaluate('window.__spoken')
    check('Tempo-Änderung gilt sofort ab dem aktuellen Satz', abs(sp[-1]['rate'] - 1.6) < 0.01 and sp[-1]['text'] == sp[0]['text'], sp)
    page.click('#play')  # Pause
    a = audio_of(); check('Buch Alpha speichert Stimme, Tempo, Tonhöhe, Lautstärke, Pause',
        a['voiceKey']=='de1' and a['rate']==1.6 and a['pitch']==0.8 and a['volume']==0.5 and a['gapMs']==500 and a['stored']['voiceKey']=='de1', a)
    page.click('#toLib'); page.wait_for_selector('.book')
    check('Bibliothek zeigt Stimme und Tempo von Alpha', 'Anna' in lib_line('Buch Alpha') and '1,6×' in lib_line('Buch Alpha'), lib_line('Buch Alpha'))
    paste_book('Buch Beta', 'Beta eins. Beta zwei. Beta drei.')
    check('Neues Buch übernimmt zuletzt benutzte Werte', 'Anna' in lib_line('Buch Beta') and '1,6×' in lib_line('Buch Beta'), lib_line('Buch Beta'))
    open_book('Buch Beta')
    b0 = audio_of(); check('Beta startet mit Alpha-Werten', b0['voiceKey']=='de1' and b0['rate']==1.6 and b0['pitch']==0.8, b0)
    page.click('#cSet'); page.select_option('#selVoice', 'ch1'); setr('#rRate', 0.8); setr('#rPitch', 1.2); setr('#rVol', 1); setr('#rGap', 0); page.click('#shSet [data-close]')
    check('Beta hat eigene Werte', audio_of()['voiceKey']=='ch1' and audio_of()['rate']==0.8)
    page.click('#toLib'); page.wait_for_selector('.book')
    open_book('Buch Alpha'); a2 = audio_of()
    check('Alpha behält seine Werte nach Wechsel zu Beta', a2['voiceKey']=='de1' and a2['rate']==1.6 and a2['pitch']==0.8 and a2['volume']==0.5 and a2['gapMs']==500, a2)
    if SHOTS:
        page.evaluate("document.getElementById('toast').classList.add('hidden')")
        page.screenshot(path=str(SHOTS / 'phone-06-tempo.png'))
        page.click('#cSet'); page.screenshot(path=str(SHOTS / 'phone-07-einstellungen-buch.png')); page.click('#shSet [data-close]')
    page.click('#toLib'); page.wait_for_selector('.book')
    if SHOTS: page.screenshot(path=str(SHOTS / 'phone-05-bibliothek-ton.png'))
    # Nach Neuladen dieselben Werte
    page.reload(); page.wait_for_selector('.book')
    check('Nach Neuladen: Bibliothek zeigt weiter Stimme und Tempo', 'Anna' in lib_line('Buch Alpha') and '1,6×' in lib_line('Buch Alpha') and 'Heidi' in lib_line('Buch Beta') and '0,8×' in lib_line('Buch Beta'), lib_line('Buch Alpha')+' | '+lib_line('Buch Beta'))
    open_book('Buch Alpha'); ra = audio_of(); page.click('#toLib'); page.wait_for_selector('.book')
    open_book('Buch Beta'); rb = audio_of()
    check('Nach Neuladen: Alpha und Beta haben jeweils ihre Stimme und ihr Tempo',
        ra['voiceKey']=='de1' and ra['rate']==1.6 and ra['pitch']==0.8 and ra['gapMs']==500 and rb['voiceKey']=='ch1' and rb['rate']==0.8 and rb['pitch']==1.2, (ra, rb))
    page.click('#toLib'); page.wait_for_selector('.book')
    # Migration: Buch ohne audio-Feld übernimmt die letzten globalen Werte (Beta: Heidi 0,8)
    page.evaluate("""async () => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('echo-reader', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      await new Promise((res, rej) => {
        const t = db.transaction('books', 'readwrite'), st = t.objectStore('books');
        st.getAll().onsuccess = ev => {
          const m = ev.target.result.find(x => x.title === 'Buch Alpha');
          delete m.audio; st.put(m);
        };
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
    }""")
    page.reload(); page.wait_for_selector('.book')
    check('Migriertes Buch übernimmt zuletzt benutzte Werte in der Bibliothek', 'Heidi' in lib_line('Buch Alpha') and '0,8×' in lib_line('Buch Alpha'), lib_line('Buch Alpha'))
    # Fehlende Stimme
    page.evaluate("""async () => {
      const db = await new Promise((res, rej) => { const r = indexedDB.open('echo-reader', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
      await new Promise((res, rej) => {
        const t = db.transaction('books', 'readwrite'), st = t.objectStore('books');
        st.getAll().onsuccess = ev => {
          const m = ev.target.result.find(x => x.title === 'Buch Beta');
          m.audio = Object.assign({}, m.audio, { voiceKey: 'gibt-es-nicht', voiceName: 'Alte Stimme' });
          st.put(m);
        };
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
    }""")
    page.reload(); page.wait_for_selector('.book')
    open_book('Buch Beta')
    toast_txt = page.evaluate("document.getElementById('toast').textContent")
    miss = audio_of()
    check('Fehlende Stimme: deutsche Ersatzstimme und dezente Meldung',
        miss['voiceKey']=='ch1' and 'nicht da' in toast_txt and 'Heidi' in toast_txt, (miss['voiceKey'], toast_txt))
    page.click('#toLib'); page.wait_for_selector('.book')

    # 4) Service Worker / Offline
    ctrl = wait_for(page, "navigator.serviceWorker.controller!==null", 10000)
    if not ctrl: page.reload(); ctrl = wait_for(page, "navigator.serviceWorker.controller!==null", 10000)
    check('Service Worker aktiv', ctrl)
    cached = page.evaluate("caches.keys().then(async ks=>{const c=await caches.open(ks.find(k=>k.startsWith('echo-shell')));return (await c.keys()).map(r=>new URL(r.url).pathname.split('/').pop())})")
    for f in ['reader.html', 'reader-core.js', 'reader-import.js', 'reader-app.js', 'fflate.min.js', 'index.html', 'ab-loop.js']: check('Vorgespeichert: ' + f, f in cached or (f == 'index.html' and '' in cached), cached)
    check('PDF-Bibliothek vorgespeichert', 'pdf.min.mjs' in cached and 'pdf.worker.min.mjs' in cached, cached)
    nbooks = page.locator('.book').count()
    ctx.set_offline(True)
    page.goto(URL + 'reader.html'); page.wait_for_selector('#btnAdd')
    check('Offline: reader.html bleibt reader.html (nicht index.html)', page.title().startswith('Echo – Buch vorlesen') and page.locator('.book').count() == nbooks, (page.title(), page.locator('.book').count(), nbooks))
    js = page.evaluate("fetch('js/reader-core.js').then(r=>r.text())"); check('Offline: Skripte sind Skripte (kein index.html-Ersatz)', js.startswith('/*') and 'EchoReaderCore' in js)
    missfile = page.evaluate("fetch('js/gibt-es-nicht.js').then(r=>r.status+':'+(r.headers.get('content-type')||'')).catch(e=>'fehler')"); check('Offline: fehlende Datei liefert Fehler statt index.html', missfile == 'fehler' or not missfile.startswith('200'), missfile)
    page.set_input_files('#file', str(FX / 'testbuch.pdf')); wait_for(page, f"document.querySelectorAll('.book').length==={nbooks+1}", 20000); check('Offline: PDF-Import funktioniert dank Vorspeicher', page.locator('.book').count() == nbooks + 1, banner(page))
    page.goto(URL); page.wait_for_selector('#readerLink'); check('Offline: Echo-Hauptseite lädt', page.is_visible('#readerLink'))
    page.click('#readerLink'); page.wait_for_selector('#btnAdd'); check('Offline: Knopf öffnet Vorleser', True)
    open_book('Bello'); page.click('#play'); wait_for(page, 'window.__spoken.length>=1'); check('Offline: Vorlesen läuft', len(spoken(page)) >= 1)
    ctx.set_offline(False)
    check('Keine JS-Fehler (Telefon)', not errs, errs)
    br.close()

    # 5) iPad
    br, ctx, page, errs = run(p, {'width': 820, 'height': 1180}, 'ipad')
    page.goto(URL + 'reader.html'); page.wait_for_selector('#btnAdd')
    page.set_input_files('#file', str(FX / 'testbuch.epub')); page.wait_for_selector('.book')
    if SHOTS: page.screenshot(path=str(SHOTS / 'ipad-01-bibliothek.png'))
    page.locator('.book').locator('[data-act=open]').click(); page.wait_for_selector('#text .s'); page.evaluate('window.__auto=false'); page.click('#play')
    check('iPad: kein Überlauf nach rechts', page.evaluate('document.documentElement.scrollWidth<=innerWidth'))
    if SHOTS: page.screenshot(path=str(SHOTS / 'ipad-02-lesen.png'))
    page.click('#cSet')
    if SHOTS: page.screenshot(path=str(SHOTS / 'ipad-03-einstellungen.png'))
    check('Keine JS-Fehler (iPad)', not errs, errs)
    br.close()

print('\n%d bestanden, %d fehlgeschlagen' % (passed, len(fails)))
if fails: print('FEHLER:', fails); sys.exit(1)
