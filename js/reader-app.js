/* Echo Vorleser – Oberfläche, Bibliothek (IndexedDB), Einstellungen, Schlaf-Timer, Lesezeichen */
(function () {
  'use strict';
  var C = window.EchoReaderCore, I = window.EchoReaderImport;
  var $ = function (id) { return document.getElementById(id); };
  var SK = 'echo.reader.settings', PK = 'echo.reader.pos', LK = 'echo.reader.last';
  function lsGet(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
  var S = C.clampSettings(lsGet(SK, {}));
  function saveS() { lsSet(SK, S); }
  function stampVoiceName(audio) {
    var v = C.pickVoice(voices, audio.voiceKey);
    if (v) audio.voiceName = v.voice.name;
    return audio;
  }
  function saveBookAudio() {
    if (!book) return;
    book.meta.audio = stampVoiceName(C.audioOf(S));
    putMeta(book.meta).catch(function () {});
  }
  function saveAudio() { saveS(); saveBookAudio(); }
  function currentVoice() { return C.pickVoice(voices, S.voiceKey); }
  function showRate() { $('rateLbl').textContent = C.formatRate(S.rate); }
  function showVoiceBtn() {
    var v = currentVoice();
    $('cVoiceName').textContent = v ? v.voice.name : (voices.length ? 'Stimme wählen' : 'Stimme wird geladen …');
  }
  function applyBookAudio(meta, announceMissing) {
    var migrated = C.ensureAudio(meta, S);
    S = C.applyAudio(S, meta.audio);
    var missing = false;
    if (voices.length) {
      var r = C.resolveVoice(voices, S.voiceKey);
      if (r.fallback) {
        S.voiceKey = r.item ? r.item.key : '';
        missing = true;
        if (announceMissing) {
          var name = r.item ? r.item.voice.name : 'eine deutsche Stimme';
          toast('Die gespeicherte Stimme ist auf diesem Gerät nicht da. Echo nimmt «' + name + '».', 4500);
        }
      }
    }
    meta.audio = stampVoiceName(C.audioOf(S));
    if (migrated || missing) putMeta(meta).catch(function () {});
    saveS();
    showRate(); showVoiceBtn();
    $('cLoopBtn').classList.toggle('on', S.loop);
    syncSliders();
    return missing;
  }
  var synth = window.speechSynthesis || null;
  var book = null, cum = [], chIdx = -1, spans = [], curEl = null, voices = [], sleep = { mode: 'off' }, sleepTimer = null, wakeLock = null, lastSaveT = 0;
  var toastT = null, loading = false;
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function fmt(n, d) { return n.toFixed(d).replace('.', ','); }

  /* ---------- IndexedDB ---------- */
  var dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error('Der Speicher im Browser ist nicht verfügbar (privater Modus?).'));
      var r = indexedDB.open('echo-reader', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('books', { keyPath: 'id' }); r.result.createObjectStore('texts', { keyPath: 'id' }); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error || new Error('Speicher-Fehler')); };
    });
    dbp.catch(function () { dbp = null; });
    return dbp;
  }
  function run(stores, mode, fn) {
    return db().then(function (d) {
      return new Promise(function (res, rej) {
        var t = d.transaction(stores, mode), out = fn(t);
        t.oncomplete = function () { res(out && 'result' in out ? out.result : out); };
        t.onerror = t.onabort = function () { rej(t.error || new Error('Speicher-Fehler')); };
      });
    });
  }
  var allBooks = function () { return run('books', 'readonly', function (t) { return t.objectStore('books').getAll(); }); };
  var getBook = function (id) { return run(['books', 'texts'], 'readonly', function (t) { var o = {}; t.objectStore('books').get(id).onsuccess = function (e) { o.meta = e.target.result; }; t.objectStore('texts').get(id).onsuccess = function (e) { o.text = e.target.result; }; return { get result() { return o; } }; }); };
  var putMeta = function (m) { return run('books', 'readwrite', function (t) { t.objectStore('books').put(m); }); };
  function putBook(m, tx) { return run(['books', 'texts'], 'readwrite', function (t) { t.objectStore('books').put(m); t.objectStore('texts').put(tx); }); }
  function delBook(id) { return run(['books', 'texts'], 'readwrite', function (t) { t.objectStore('books').delete(id); t.objectStore('texts').delete(id); }); }

  /* ---------- Position ---------- */
  function getPos(id) { var p = lsGet(PK, {}); return (p[id] && p[id].i) || 0; }
  function savePos(id, i) { var p = lsGet(PK, {}); p[id] = { i: i, t: Date.now() }; lsSet(PK, p); lsSet(LK, id); }
  function dropPos(id) { var p = lsGet(PK, {}); delete p[id]; lsSet(PK, p); if (lsGet(LK, '') === id) lsSet(LK, ''); }

  /* ---------- Hilfen ---------- */
  function toast(msg, ms) {
    var t = $('toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT);
    toastT = setTimeout(function () { t.classList.add('hidden'); }, ms || 2600);
  }
  function openSheet(id) { var s = $(id); s.classList.remove('hidden'); var b = s.querySelector('.box'); if (b) b.scrollTop = 0; }
  function closeSheets() { document.querySelectorAll('.sheet').forEach(function (s) { if (s.id !== 'busy') s.classList.add('hidden'); }); }
  document.addEventListener('click', function (e) {
    var el = e.target;
    if (el.closest && el.closest('[data-close]')) { closeSheets(); return; }
    if (el.classList && el.classList.contains('sheet') && el.id !== 'busy' && el.id !== 'shConfirm') closeSheets();
  });
  function confirmBox(title, text, yes) {
    return new Promise(function (res) {
      $('cfTitle').textContent = title; $('cfText').textContent = text; $('cfYes').textContent = yes || 'Ja';
      openSheet('shConfirm');
      function done(v) { $('cfYes').onclick = $('cfNo').onclick = null; $('shConfirm').classList.add('hidden'); res(v); }
      $('cfYes').onclick = function () { done(true); }; $('cfNo').onclick = function () { done(false); };
    });
  }
  function busy(on, txt, p) {
    $('busy').classList.toggle('hidden', !on);
    if (txt != null) $('busyTxt').textContent = txt;
    $('busyBar').style.width = (p == null ? 8 : Math.round(p * 100)) + '%';
  }
  function banner(msg, isErr) { var b = $('libBanner'); if (!msg) { b.classList.add('hidden'); return; } b.textContent = msg; b.classList.toggle('err', !!isErr); b.classList.remove('hidden'); }
  function setPct(el, input) { var p = (input.value - input.min) / (input.max - input.min) * 100; input.style.setProperty('--pct', p + '%'); }

  /* ---------- Ansicht ---------- */
  function applyTheme() {
    document.body.dataset.theme = S.theme;
    document.documentElement.style.setProperty('--fs', S.font + 'px');
    var m = document.querySelector('meta[name=theme-color]'); if (m) m.content = S.theme === 'light' ? '#f6f1e7' : '#101214';
  }
  function showLib() {
    closeSheets(); document.body.classList.add('lib');
    $('vLib').classList.remove('hidden'); $('vRead').classList.add('hidden');
    $('toLib').classList.add('hidden'); $('toEcho').classList.remove('hidden');
    sleepOff(); releaseWake(); try { speaker.pause(); } catch (e) {}
    book = null; renderLib();
    if (history.state && history.state.reading) history.replaceState(null, '');
  }
  function showRead() {
    document.body.classList.remove('lib');
    $('vLib').classList.add('hidden'); $('vRead').classList.remove('hidden');
    $('toLib').classList.remove('hidden'); $('toEcho').classList.add('hidden');
    window.scrollTo(0, 0);
  }

  /* ---------- Bibliothek ---------- */
  async function renderLib() {
    var box = $('books'), list = [];
    try { list = await allBooks(); } catch (e) { box.innerHTML = '<p class="muted">' + esc(e.message) + '</p>'; return; }
    list.sort(function (a, b) { return (b.opened || b.added || 0) - (a.opened || a.added || 0); });
    if (!list.length) { box.innerHTML = '<p class="muted">Noch kein Buch. Tippe oben auf «Buch hinzufügen» oder «Text einfügen».</p>'; return; }
    var pos = lsGet(PK, {}), last = lsGet(LK, '');
    box.innerHTML = '';
    list.forEach(function (m) {
      var cw = m.cum || [0], i = (pos[m.id] && pos[m.id].i) || 0, tot = cw[cw.length - 1], p = Math.min(100, tot ? Math.round((cw[Math.min(cw.length - 1, Math.floor(i / (m.cumStep || 1)))] / tot) * 100) : 0);
      var el = document.createElement('div'); el.className = 'book'; el.dataset.id = m.id;
      var migrated = C.ensureAudio(m, S), nv = C.pickVoice(voices, m.audio.voiceKey);
      if (nv && m.audio.voiceName !== nv.voice.name) { m.audio.voiceName = nv.voice.name; migrated = true; }
      if (migrated) putMeta(m).catch(function () {});
      el.innerHTML = '<div class="t">' + esc(m.title) + '</div><div class="m">' + m.count + ' Sätze · ' + m.chapters + ' Kapitel · ' + esc(C.formatRemaining(tot / 150 * 60)) + ' · ' + p + ' % gelesen' + (m.id === last ? ' · zuletzt gelesen' : '') + '</div><div class="m audio">' + esc(C.formatAudioLine(m.audio)) + '</div><div class="bar0"><span style="width:' + p + '%"></span></div>' +
        '<div class="brow"><button type="button" class="primary" data-act="open">' + (i > 0 ? '▶ Weiterlesen' : '▶ Lesen') + '</button><button type="button" data-act="del" aria-label="Löschen">🗑 Löschen</button></div>';
      box.appendChild(el);
    });
  }
  $('books').addEventListener('click', async function (e) {
    var b = e.target.closest('button[data-act]'); if (!b) return;
    var id = b.closest('.book').dataset.id;
    if (b.dataset.act === 'open') openBook(id);
    else {
      var name = b.closest('.book').querySelector('.t').textContent;
      if (await confirmBox('Buch löschen?', '«' + name + '» wird von diesem Gerät gelöscht, samt Lesezeichen und Position. Das lässt sich nicht rückgängig machen.', 'Ja, löschen')) {
        try { await delBook(id); dropPos(id); toast('Gelöscht.'); } catch (er) { toast('Löschen ist fehlgeschlagen.'); }
        renderLib();
      }
    }
  });

  /* ---------- Import ---------- */
  async function saveRaw(raw) {
    var b = C.buildBook(raw);
    if (!b.sent.length) throw Object.assign(new Error('Es wurde kein lesbarer Text gefunden.'), { code: 'EMPTY' });
    var id = 'b' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), cw = C.cumWords(b.sent);
    var meta = { id: id, title: (b.title || 'Ohne Titel').slice(0, 120), added: Date.now(), opened: 0, count: b.sent.length, chapters: b.chapters.length, cum: [0, cw[cw.length - 1]], bookmarks: [], audio: stampVoiceName(C.audioOf(S)) };
    meta.cumStep = 20; meta.cum = cw.filter(function (_, k) { return k % 20 === 0 || k === cw.length - 1; });
    await putBook(meta, { id: id, sent: b.sent, paras: b.paras, chapters: b.chapters });
    return meta;
  }
  async function importFile(file) {
    banner('');
    busy(true, '«' + file.name + '» wird eingelesen …');
    try {
      var raw = await I.readFile(file, function (p, n) { busy(true, 'PDF wird gelesen: Seite ' + p + ' von ' + n, p / n); });
      busy(true, 'Wird gespeichert …', 0.95);
      var meta = await saveRaw(raw);
      busy(false); banner('«' + meta.title + '» ist gespeichert (' + meta.count + ' Sätze). Tippe auf «Lesen».');
    } catch (e) {
      busy(false);
      banner(e && e.message ? e.message : 'Das Buch konnte nicht gelesen werden.', true);
    }
    renderLib();
  }
  $('btnAdd').onclick = function () { $('file').click(); };
  $('file').onchange = function () { var f = this.files && this.files[0]; this.value = ''; if (f) importFile(f); };
  $('btnPaste').onclick = function () { openSheet('shPaste'); setTimeout(function () { $('pText').focus(); }, 50); };
  $('pOk').onclick = async function () {
    var txt = $('pText').value.trim();
    if (txt.length < 2) { toast('Bitte zuerst einen Text einfügen.'); return; }
    closeSheets(); banner('');
    try { var meta = await saveRaw(I.parseText(txt, $('pTitle').value.trim() || 'Eigener Text')); $('pText').value = ''; banner('«' + meta.title + '» ist gespeichert (' + meta.count + ' Sätze). Tippe auf «Lesen».'); }
    catch (e) { banner(e.message || 'Der Text konnte nicht gespeichert werden.', true); }
    renderLib();
  };

  /* ---------- Sprecher ---------- */
  var speaker = C.createSpeaker({
    synth: synth || { speak: function () {}, cancel: function () {} },
    newUtterance: function (t) { return new SpeechSynthesisUtterance(t); },
    settings: function () {
      var v = C.pickVoice(voices, S.voiceKey);
      return { rate: S.rate, pitch: S.pitch, volume: S.volume, voice: v ? v.voice : null, repeat: S.repeat, gapMs: S.gapMs, loop: S.loop, pronEntries: C.parsePron(S.pron) };
    }
  });
  function refreshVoices() {
    voices = C.sortVoices(synth ? synth.getVoices() : []);
    var sel = $('selVoice'), cur = C.pickVoice(voices, S.voiceKey);
    sel.innerHTML = '';
    var groups = {};
    voices.forEach(function (v) {
      if (!groups[v.group]) { groups[v.group] = document.createElement('optgroup'); groups[v.group].label = v.group; sel.appendChild(groups[v.group]); }
      var o = document.createElement('option'); o.value = v.key; o.textContent = v.label; groups[v.group].appendChild(o);
    });
    if (cur) sel.value = cur.key;
    showVoiceBtn();
    if (!$('shVoice').classList.contains('hidden')) renderVoiceList();
    var n = voices.filter(function (v) { return v.de; }).length;
    $('voiceNote').textContent = !synth ? 'Dieses Gerät kann nicht vorlesen (keine Sprachausgabe im Browser).' : !voices.length ? 'Noch keine Stimmen gefunden. Auf manchen Geräten dauert das einen Moment.' :
      n ? n + ' deutsche Stimme' + (n > 1 ? 'n' : '') + ' gefunden. Bessere Stimmen: Android «Einstellungen → Allgemeine Verwaltung → Text-in-Sprache», iPad «Einstellungen → Bedienungshilfen → Gesprochene Inhalte → Stimmen».' :
      'Keine deutsche Stimme gefunden. Bitte in den Geräte-Einstellungen eine deutsche Stimme installieren (siehe Anleitung in der Übergabe).';
  }
  function onVoices() { refreshVoices(); if (book) applyBookAudio(book.meta, !book._voiceChecked); if (book) book._voiceChecked = true; }
  if (synth) { refreshVoices(); if (synth.addEventListener) synth.addEventListener('voiceschanged', onVoices); else synth.onvoiceschanged = onVoices; setTimeout(onVoices, 600); }

  function sentenceEl(i) { var c = book && book.chapters[chIdx]; return c ? spans[i - c.start] : null; }
  function renderChapter(c) {
    chIdx = c;
    var rng = C.chapterRange(book.chapters, c, book.sent.length), box = $('text'), frag = document.createDocumentFragment(), p = null;
    box.innerHTML = ''; spans = []; curEl = null;
    for (var i = rng[0]; i < rng[1]; i++) {
      if (!p || paraSet.has(i)) { p = document.createElement('p'); frag.appendChild(p); }
      var s = document.createElement('span'); s.className = 's'; s.dataset.i = i; s.textContent = book.sent[i] + ' ';
      p.appendChild(s); spans.push(s);
    }
    box.appendChild(frag);
    $('ctitle').textContent = (book.sent[rng[0]] || '').trim() === book.chapters[c].title.trim() ? '' : book.chapters[c].title;
  }
  var paraSet = null;
  $('text').addEventListener('click', function (e) {
    var s = e.target.closest('.s'); if (!s) return;
    speaker.play(+s.dataset.i);
  });

  function updateProgress(i) {
    if (!book) return;
    var n = book.sent.length, pct = pctOf(i), c = C.chapterOf(book.chapters, i);
    var rem = C.remainingSec(cum, i, S.rate) * (S.repeat > 1 ? S.repeat : 1);
    $('ptxt').textContent = pct + ' %  ·  noch ' + C.formatRemaining(rem) + '  ·  Kapitel ' + (c + 1) + ' von ' + book.chapters.length;
    $('pfill').style.width = pct + '%';
  }
  function pctOf(i) { return C.percent(cum, i); }
  function setCurrent(i, silent) {
    if (!book) return;
    var c = C.chapterOf(book.chapters, i);
    if (c !== chIdx) renderChapter(c);
    var el = sentenceEl(i);
    if (curEl) curEl.classList.remove('cur');
    curEl = el; if (el) {
      el.classList.add('cur');
      if (S.autoscroll || silent) scrollTo(el);
    }
    updateProgress(i); updateMarkChip(i);
    var now = Date.now(); if (now - lastSaveT > 400 || silent) { savePos(book.meta.id, i); lastSaveT = now; }
    if (!silent && sleep.mode !== 'off' && C.sleepDue(sleep, Date.now(), c)) { speaker.pause(); sleepOff(); toast('Schlaf-Timer: Vorlesen angehalten. Gute Nacht!', 6000); }
    mediaMeta();
  }
  function scrollTo(el) {
    var r = el.getBoundingClientRect(), bar = $('bar').getBoundingClientRect().top, topLim = 120;
    if (r.top < topLim || r.bottom > bar - 24) window.scrollTo({ top: window.scrollY + r.top - Math.min(220, (bar - topLim) * 0.3), behavior: 'auto' });
  }
  speaker.on('sentence', setCurrent);
  speaker.on('state', function () {
    var pl = speaker.state.playing;
    $('play').textContent = pl ? '⏸ Pause' : '▶ Vorlesen'; $('play').classList.toggle('primary', true);
    if (pl) acquireWake(); else releaseWake();
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = pl ? 'playing' : 'paused';
    if (!pl && book && !loading) savePos(book.meta.id, speaker.state.index);
  });
  speaker.on('end', function () { toast('Ende des Buches erreicht.', 5000); });
  speaker.on('error', function (er) { toast('Das Vorlesen ist fehlgeschlagen (' + er + '). Bitte eine andere Stimme wählen.', 6000); });

  async function openBook(id) {
    var r;
    try { r = await getBook(id); } catch (e) { banner('Das Buch konnte nicht geöffnet werden.', true); return; }
    if (!r.meta || !r.text) { banner('Das Buch wurde nicht gefunden.', true); renderLib(); return; }
    book = { meta: r.meta, sent: r.text.sent, paras: r.text.paras, chapters: r.text.chapters };
    paraSet = new Set(book.paras); cum = C.cumWords(book.sent); chIdx = -1;
    r.meta.opened = Date.now();
    applyBookAudio(r.meta, true);
    if (voices.length) book._voiceChecked = true;
    putMeta(r.meta).catch(function () {});
    $('rtitle').textContent = '📖 ' + r.meta.title;
    history.pushState({ reading: 1 }, '');
    showRead(); sleepOff();
    var i = Math.min(getPos(id), book.sent.length - 1);
    loading = true; speaker.load(book.sent, i); loading = false;
    setTimeout(function () { var el = sentenceEl(i); if (el) scrollTo(el); }, 30);
  }
  window.addEventListener('popstate', function () { if (book) showLib(); });
  $('toLib').onclick = function () { if (history.state && history.state.reading) history.back(); else showLib(); };

  /* ---------- Steuerung ---------- */
  $('play').onclick = function () {
    if (!synth) { toast('Dieses Gerät kann nicht vorlesen.'); return; }
    speaker.toggle();
  };
  $('sPrev').onclick = function () { speaker.prev(); };
  $('sNext').onclick = function () { speaker.next(); };
  $('pPrev').onclick = function () { speaker.jump(C.paraPrev(book.paras, speaker.state.index)); };
  $('pNext').onclick = function () { speaker.jump(C.paraNext(book.paras, speaker.state.index, book.sent.length)); };
  function chapterJump(d) {
    var c = C.chapterOf(book.chapters, speaker.state.index), cur = book.chapters[c];
    var t = d < 0 ? (speaker.state.index > cur.start + 1 ? c : c - 1) : c + 1;
    t = Math.max(0, Math.min(book.chapters.length - 1, t));
    speaker.jump(book.chapters[t].start);
  }
  $('kPrev').onclick = function () { chapterJump(-1); };
  $('kNext').onclick = function () { chapterJump(1); };
  function setRate(v) {
    S.rate = Math.round(Math.max(0.5, Math.min(2, v)) * 20) / 20; saveAudio(); showRate();
    $('rRate').value = S.rate; syncSliders(); if (book) updateProgress(speaker.state.index); speaker.restartIfPlaying();
  }
  $('rateDown').onclick = function () { setRate(S.rate - 0.1); };
  $('rateUp').onclick = function () { setRate(S.rate + 0.1); };
  $('cLoopBtn').onclick = function () { S.loop = !S.loop; saveS(); $('cLoopBtn').classList.toggle('on', S.loop); toast(S.loop ? 'Satz-Schleife an: der aktuelle Satz wiederholt sich.' : 'Satz-Schleife aus.'); };

  /* Kapitel */
  $('cChap').onclick = function () {
    var cur = C.chapterOf(book.chapters, speaker.state.index), box = $('chapList'); box.innerHTML = '';
    book.chapters.forEach(function (c, k) {
      var b = document.createElement('button'); b.type = 'button'; b.className = 'item' + (k === cur ? ' on' : ''); b.textContent = (k + 1) + '. ' + c.title; b.dataset.k = k; box.appendChild(b);
    });
    openSheet('shChap');
    var on = box.querySelector('.on'); if (on) on.scrollIntoView({ block: 'center' });
  };
  $('chapList').onclick = function (e) { var b = e.target.closest('button.item'); if (!b) return; closeSheets(); speaker.jump(book.chapters[+b.dataset.k].start); };

  /* Lesezeichen */
  function updateMarkChip(i) { var has = (book.meta.bookmarks || []).some(function (b) { return b.i === i; }); $('cMark').textContent = has ? '✅ Gemerkt' : '🔖 Merken'; }
  $('cMark').onclick = function () {
    var m = book.meta, i = speaker.state.index; m.bookmarks = m.bookmarks || [];
    var k = m.bookmarks.findIndex(function (b) { return b.i === i; });
    if (k >= 0) { m.bookmarks.splice(k, 1); toast('Lesezeichen entfernt.'); }
    else { m.bookmarks.push({ i: i, label: book.sent[i].slice(0, 80), pct: pctOf(i), t: Date.now() }); m.bookmarks.sort(function (a, b) { return a.i - b.i; }); toast('Lesezeichen gesetzt.'); }
    putMeta(m).catch(function () { toast('Speichern fehlgeschlagen.'); }); updateMarkChip(i);
  };
  $('cMarks').onclick = function () { renderMarks(); openSheet('shMarks'); };
  function renderMarks() {
    var box = $('markList'), list = book.meta.bookmarks || []; box.innerHTML = '';
    if (!list.length) { box.innerHTML = '<p class="muted">Noch keine Lesezeichen. Tippe beim Lesen auf «Merken».</p>'; return; }
    list.forEach(function (b, k) {
      var row = document.createElement('div'); row.className = 'two'; row.style.marginTop = '8px';
      row.innerHTML = '<button type="button" class="item" data-go="' + b.i + '" style="flex:4;text-align:left;border-radius:14px;font-weight:500">' + b.pct + ' % · ' + esc(b.label) + '</button><button type="button" data-del="' + k + '" aria-label="Lesezeichen löschen" style="border-radius:14px">🗑</button>';
      box.appendChild(row);
    });
  }
  $('markList').onclick = function (e) {
    var g = e.target.closest('[data-go]'), d = e.target.closest('[data-del]');
    if (g) { closeSheets(); speaker.jump(+g.dataset.go); }
    else if (d) { book.meta.bookmarks.splice(+d.dataset.del, 1); putMeta(book.meta).catch(function () {}); renderMarks(); updateMarkChip(speaker.state.index); }
  };

  /* Schlaf-Timer */
  var SLEEPS = [['15 Minuten', 'time', 15], ['30 Minuten', 'time', 30], ['45 Minuten', 'time', 45], ['60 Minuten', 'time', 60], ['90 Minuten', 'time', 90], ['Bis zum Ende des Kapitels', 'chapter', 0], ['Timer aus', 'off', 0]];
  $('cSleep').onclick = function () {
    var box = $('sleepList'); box.innerHTML = '';
    SLEEPS.forEach(function (s, k) { var b = document.createElement('button'); b.type = 'button'; b.className = 'item'; b.textContent = s[0]; b.dataset.k = k; box.appendChild(b); });
    sleepInfo(); openSheet('shSleep');
  };
  function sleepInfo() {
    $('sleepInfo').textContent = sleep.mode === 'time' ? 'Aktiv: Das Vorlesen hält in ' + Math.max(1, Math.ceil((sleep.until - Date.now()) / 60000)) + ' Min. an.' : sleep.mode === 'chapter' ? 'Aktiv: Das Vorlesen hält am Ende dieses Kapitels an.' : 'Das Vorlesen hält nach der gewählten Zeit an.';
  }
  function sleepOff() { sleep = { mode: 'off' }; clearInterval(sleepTimer); sleepTimer = null; var b = $('cSleep'); if (b) b.textContent = '🌙 Timer'; }
  $('sleepList').onclick = function (e) {
    var b = e.target.closest('button.item'); if (!b) return; var s = SLEEPS[+b.dataset.k];
    sleepOff();
    if (s[1] === 'time') sleep = { mode: 'time', until: Date.now() + s[2] * 60000 };
    else if (s[1] === 'chapter') sleep = { mode: 'chapter', chapter: C.chapterOf(book.chapters, speaker.state.index) };
    if (sleep.mode !== 'off') {
      $('cSleep').textContent = '🌙 ' + (s[1] === 'time' ? s[2] + ' Min.' : 'Kapitelende');
      sleepTimer = setInterval(sleepTick, 1000); toast('Schlaf-Timer: ' + s[0] + '.');
    } else toast('Schlaf-Timer aus.');
    closeSheets();
  };
  function sleepTick() {
    if (sleep.mode === 'off') return;
    if (sleep.mode === 'time') {
      var left = Math.ceil((sleep.until - Date.now()) / 60000); $('cSleep').textContent = '🌙 ' + Math.max(0, left) + ' Min.';
      if (C.sleepDue(sleep, Date.now(), 0)) { speaker.pause(); sleepOff(); toast('Schlaf-Timer: Vorlesen angehalten. Gute Nacht!', 6000); }
    }
  }
  window.__echoSleepTick = sleepTick;

  /* ---------- Einstellungen ---------- */
  function syncSliders() {
    var pairs = [['rRate', 'vRate', S.rate, function (v) { return fmt(v, 2) + '×'; }], ['rPitch', 'vPitch', S.pitch, function (v) { return fmt(v, 2); }], ['rVol', 'vVol', S.volume, function (v) { return Math.round(v * 100) + ' %'; }],
      ['rGap', 'vGap', S.gapMs, function (v) { return fmt(v / 1000, 1) + ' s'; }], ['rRep', 'vRep', S.repeat, function (v) { return v + '×'; }], ['rFont', 'vFont', S.font, function (v) { return v + ' px'; }]];
    pairs.forEach(function (p) { $(p[0]).value = p[2]; $(p[1]).textContent = p[3](+p[2]); setPct(null, $(p[0])); });
    $('kScroll').checked = S.autoscroll; $('kWake').checked = S.wake; $('tPron').value = S.pron;
    $('thDark').classList.toggle('primary', S.theme === 'dark'); $('thLight').classList.toggle('primary', S.theme === 'light');
  }
  function bind(id, key, conv, after, perBook) {
    $(id).addEventListener('input', function () { S[key] = conv(this.value); S = C.clampSettings(S); if (perBook) saveAudio(); else saveS(); syncSliders(); applyTheme(); if (after) after(); });
  }
  bind('rRate', 'rate', Number, function () { showRate(); if (book) updateProgress(speaker.state.index); }, true);
  bind('rPitch', 'pitch', Number, null, true); bind('rVol', 'volume', Number, null, true); bind('rGap', 'gapMs', Number, null, true); bind('rFont', 'font', Number);
  bind('rRep', 'repeat', Number, function () { if (book) updateProgress(speaker.state.index); });
  ['rRate', 'rPitch', 'rVol'].forEach(function (id) { $(id).addEventListener('change', function () { speaker.restartIfPlaying(); }); });
  $('kScroll').onchange = function () { S.autoscroll = this.checked; saveS(); };
  $('kWake').onchange = function () { S.wake = this.checked; saveS(); if (S.wake) acquireWake(); else releaseWake(); };
  $('tPron').onchange = function () { S.pron = this.value; saveS(); speaker.restartIfPlaying(); };
  $('thDark').onclick = function () { S.theme = 'dark'; saveS(); applyTheme(); syncSliders(); };
  $('thLight').onclick = function () { S.theme = 'light'; saveS(); applyTheme(); syncSliders(); };
  function previewVoice(item) {
    if (!synth) { toast('Dieses Gerät kann nicht vorlesen.'); return; }
    if (speaker.state.playing) speaker.pause();
    try { synth.cancel(); } catch (e) {}
    setTimeout(function () {
      var v = item && item.voice, u = new SpeechSynthesisUtterance(C.sampleText(v ? v.lang : 'de-DE'));
      if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'de-DE';
      u.rate = S.rate; u.pitch = S.pitch; u.volume = S.volume;
      window.__echoTestUtt = u;
      synth.speak(u);
    }, 60);
  }
  function chooseVoice(key) {
    S.voiceKey = key || '';
    saveAudio();
    showVoiceBtn();
    refreshVoices();
    speaker.restartIfPlaying();
  }
  function renderVoiceList() {
    var box = $('voiceList'), cur = currentVoice();
    box.innerHTML = '';
    if (!voices.length) {
      box.innerHTML = '<p class="muted">Noch keine Stimmen gefunden. Auf manchen Geräten dauert das einen Moment.</p>';
      return;
    }
    var last = '';
    voices.forEach(function (v) {
      if (v.group !== last) { last = v.group; var g = document.createElement('div'); g.className = 'vgrp'; g.textContent = v.group; box.appendChild(g); }
      var row = document.createElement('div'); row.className = 'vrow';
      var pick = document.createElement('button'); pick.type = 'button'; pick.className = 'pick' + (cur && cur.key === v.key ? ' on' : '');
      pick.dataset.pick = v.key;
      pick.innerHTML = esc(v.voice.name) + '<small>' + esc(String(v.voice.lang || '').replace('_', '-') + (v.voice.localService === false ? ' · online' : '')) + '</small>';
      var prev = document.createElement('button'); prev.type = 'button'; prev.className = 'preview'; prev.dataset.preview = v.key;
      prev.setAttribute('aria-label', 'Probehören: ' + v.voice.name); prev.textContent = '▶';
      row.appendChild(pick); row.appendChild(prev); box.appendChild(row);
    });
    var on = box.querySelector('.pick.on'); if (on) setTimeout(function () { on.scrollIntoView({ block: 'nearest' }); }, 30);
  }
  $('selVoice').onchange = function () { chooseVoice(this.value); };
  $('cSet').onclick = function () {
    $('setFor').textContent = book ? 'Einstellungen für: ' + book.meta.title : 'Einstellungen für neue Bücher';
    refreshVoices(); syncSliders(); openSheet('shSet');
  };
  $('btnTest').onclick = function () { previewVoice(currentVoice()); };
  $('cVoice').onclick = function () {
    refreshVoices();
    $('voiceFor').textContent = book ? 'Einstellungen für: ' + book.meta.title + '. Die Auswahl gilt sofort ab dem aktuellen Satz.' : 'Die Auswahl gilt für neue Bücher.';
    $('voiceListNote').textContent = $('voiceNote').textContent;
    renderVoiceList(); openSheet('shVoice');
  };
  $('voiceList').onclick = function (e) {
    var prev = e.target.closest('[data-preview]'), pick = e.target.closest('[data-pick]');
    if (prev) {
      var item = voices.filter(function (v) { return v.key === prev.dataset.preview; })[0];
      previewVoice(item); return;
    }
    if (pick) { chooseVoice(pick.dataset.pick); closeSheets(); }
  };

  /* ---------- Wake Lock, Media Session, Sichtbarkeit ---------- */
  function acquireWake() {
    if (!S.wake || !navigator.wakeLock || wakeLock || !speaker.state.playing) return;
    navigator.wakeLock.request('screen').then(function (l) { wakeLock = l; l.addEventListener('release', function () { wakeLock = null; }); if (!speaker.state.playing) releaseWake(); }).catch(function () {});
  }
  function releaseWake() { if (wakeLock) { try { wakeLock.release(); } catch (e) {} wakeLock = null; } }
  function mediaMeta() {
    if (!('mediaSession' in navigator) || !window.MediaMetadata || !book) return;
    try { navigator.mediaSession.metadata = new MediaMetadata({ title: book.chapters[chIdx] ? book.chapters[chIdx].title : book.meta.title, artist: book.meta.title, album: 'Echo' }); } catch (e) {}
  }
  if ('mediaSession' in navigator) {
    var ms = function (a, f) { try { navigator.mediaSession.setActionHandler(a, f); } catch (e) {} };
    ms('play', function () { speaker.play(); }); ms('pause', function () { speaker.pause(); });
    ms('nexttrack', function () { speaker.next(); }); ms('previoustrack', function () { speaker.prev(); });
  }
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') {
      acquireWake();
      if (book && speaker.state.playing && synth && !synth.speaking && !synth.pending) speaker.play(speaker.state.index);
    } else if (book) savePos(book.meta.id, speaker.state.index);
  });
  window.addEventListener('pagehide', function () { if (book) savePos(book.meta.id, speaker.state.index); });
  function net() { $('net').textContent = navigator.onLine ? 'Online' : 'Offline'; }
  window.addEventListener('online', net); window.addEventListener('offline', net); net();

  /* ---------- Start ---------- */
  applyTheme(); syncSliders(); showVoiceBtn();
  if (!synth) banner('Dieses Gerät oder dieser Browser kann nicht vorlesen. Du kannst Bücher speichern, aber nicht abspielen.', true);
  renderLib();
  window.EchoReader = { speaker: speaker, settings: function () { return S; }, openBook: openBook, state: function () { return { book: book, chIdx: chIdx }; }, saveAudio: saveAudio, applyBookAudio: applyBookAudio };
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(function () {});
})();
