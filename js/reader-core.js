/* Echo Vorleser: reiner Kern ohne DOM (testbar mit Node). Satzteilung, Buchmodell, Stimmen, Sprecher-Engine. */
(function (root) {
  'use strict';
  var ABBR = {};
  ('bzw usw ca dr prof hr fr nr abs art vgl ggf evtl inkl std min sek mio mrd geb gest str tel etc vs mr mrs ms st jh jhd bsp zb ev kath ing dipl med phil sog ugs engl franz lat vol kap bd hrsg ff ders dies o. s. u.').split(' ').forEach(function (a) { ABBR[a.replace(/\./g, '')] = 1; });

  function isBoundary(before, punct, next) {
    if (!next) return true;
    if (/[a-zäöüß]/.test(next)) return false;           // klein weiter: kein Satzende
    if (punct === '.') {
      var w = (before.match(/([A-Za-zÄÖÜäöüß0-9]+)$/) || [])[1] || '';
      if (/^\d{1,2}$/.test(w)) return false;            // Ordnungszahl: „am 3. Mai“
      if (w.length === 1) return false;                 // Initial / „z. B.“
      if (ABBR[w.toLowerCase()]) return false;
    }
    return true;
  }
  function splitSentences(text) {
    text = String(text || '').replace(/\s+/g, ' ').trim();
    if (!text) return [];
    var out = [], start = 0, re = /([.!?…]+)(["'“”„«»‹›’)\]]*)\s+/g, m;
    while ((m = re.exec(text))) {
      var end = m.index + m[1].length + m[2].length;
      var next = text.charAt(m.index + m[0].length);
      var punct = m[1].length === 1 ? m[1] : m[1].charAt(0) === '.' && /^\.+$/.test(m[1]) ? '...' : m[1];
      if (!isBoundary(text.slice(start, m.index), punct, next)) continue;
      out.push(text.slice(start, end).trim());
      start = m.index + m[0].length;
    }
    var rest = text.slice(start).trim();
    if (rest) out.push(rest);
    return out;
  }
  /* Chrome (Android) bricht lange Utterances ab: lange Sätze in kurze Stücke teilen. */
  function chunkSentence(s, max) {
    max = max || 200; s = String(s || '');
    if (s.length <= max) return s ? [s] : [];
    var out = [], rest = s;
    while (rest.length > max) {
      var head = rest.slice(0, max), cut = -1, m, re = /[,;:)]\s/g;
      while ((m = re.exec(head))) cut = m.index + 1;
      if (cut < max * 0.4) cut = head.lastIndexOf(' ');
      if (cut < max * 0.3) cut = max;
      out.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) out.push(rest);
    return out.filter(Boolean);
  }
  function parsePron(text) {
    var out = [];
    String(text || '').split(/\r?\n/).forEach(function (l) {
      var i = l.indexOf('='); if (i < 1) return;
      var a = l.slice(0, i).trim(), b = l.slice(i + 1).trim();
      if (a && b) out.push({ from: a, to: b });
    });
    return out;
  }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function applyPron(text, entries) {
    if (!entries || !entries.length) return text;
    entries.forEach(function (e) {
      try { text = text.replace(new RegExp('(^|[^\\p{L}\\p{N}])' + esc(e.from) + '(?=$|[^\\p{L}\\p{N}])', 'giu'), function (_, p) { return p + e.to; }); } catch (x) {}
    });
    return text;
  }

  /* ---- Buchmodell ---- */
  var CAP = 250;
  function buildBook(raw, cap) {
    cap = cap || CAP;
    var sent = [], paras = [], chapters = [], single = (raw.chapters || []).length === 1;
    (raw.chapters || []).forEach(function (ch) {
      var part = 0, partStart = -1, base = ch.title || 'Kapitel';
      function open() { part++; partStart = sent.length; chapters.push({ title: '', start: partStart, _base: base, _part: part }); paras.push(partStart); }
      (ch.paragraphs || []).forEach(function (p) {
        var ss = splitSentences(p); if (!ss.length) return;
        if (partStart < 0) open(); else paras.push(sent.length);
        ss.forEach(function (s, k) {
          if (sent.length - partStart >= cap * 2 && k > 0) { open(); }
          sent.push(s);
        });
        if (sent.length - partStart >= cap) partStart = -1;     // am Absatzende neuen Teil beginnen
      });
      partStart = -1;
    });
    var counts = {};
    chapters.forEach(function (c) { counts[c._base] = Math.max(counts[c._base] || 0, c._part); });
    // doppelte Absatzstarts entfernen
    var seen = {}, ps = [];
    paras.forEach(function (i) { if (!seen[i] && i < sent.length) { seen[i] = 1; ps.push(i); } });
    chapters.forEach(function (c) {
      c.title = counts[c._base] > 1 ? (single ? 'Abschnitt ' + c._part : c._base + ' (Teil ' + c._part + ')') : c._base;
      delete c._base; delete c._part;
    });
    return { title: raw.title || 'Ohne Titel', sent: sent, paras: ps, chapters: chapters };
  }
  function wordsOf(s) { var m = String(s).match(/\S+/g); return m ? m.length : 0; }
  function cumWords(sent) { var c = new Array(sent.length + 1); c[0] = 0; for (var i = 0; i < sent.length; i++) c[i + 1] = c[i] + wordsOf(sent[i]); return c; }
  var WPM = 150;
  function remainingSec(cum, i, rate) { var n = cum.length - 1; i = Math.max(0, Math.min(n, i)); return (cum[n] - cum[i]) / (WPM * Math.max(0.1, rate || 1)) * 60; }
  function formatRemaining(sec) {
    if (!isFinite(sec) || sec < 60) return 'weniger als 1 Min.';
    var m = Math.round(sec / 60);
    if (m < 60) return 'ca. ' + m + ' Min.';
    var h = Math.floor(m / 60); m = m % 60;
    return 'ca. ' + h + ' Std.' + (m ? ' ' + m + ' Min.' : '');
  }
  function percent(cum, i) { var n = cum.length - 1; if (!n || !cum[n]) return 0; return Math.max(0, Math.min(100, Math.round(cum[Math.min(i, n)] / cum[n] * 100))); }
  function chapterOf(chapters, i) {
    var lo = 0, hi = chapters.length - 1, r = 0;
    while (lo <= hi) { var mid = (lo + hi) >> 1; if (chapters[mid].start <= i) { r = mid; lo = mid + 1; } else hi = mid - 1; }
    return r;
  }
  function chapterRange(chapters, c, n) { return [chapters[c].start, c + 1 < chapters.length ? chapters[c + 1].start : n]; }
  function paraStartOf(paras, i) { var r = 0; for (var k = 0; k < paras.length; k++) { if (paras[k] <= i) r = paras[k]; else break; } return r; }
  function paraPrev(paras, i) { var s = paraStartOf(paras, i); if (i > s) return s; var k = paras.indexOf(s); return k > 0 ? paras[k - 1] : 0; }
  function paraNext(paras, i, n) { for (var k = 0; k < paras.length; k++) if (paras[k] > i) return paras[k]; return Math.max(0, n - 1); }

  /* ---- Stimmen ---- */
  function norm(l) { return String(l || '').replace('_', '-').toLowerCase(); }
  function voiceKey(v) { return v ? (v.voiceURI || v.name || '') : ''; }
  var DE_PRIO = { 'de-ch': 0, 'de-de': 1, 'de-at': 2 };
  function sortVoices(voices) {
    var list = Array.prototype.slice.call(voices || []).map(function (v) {
      var l = norm(v.lang), de = l.indexOf('de') === 0;
      return { voice: v, key: voiceKey(v), de: de, lang: l,
        label: v.name + ' · ' + String(v.lang || '').replace('_', '-') + (v.localService === false ? ' · online' : ''), group: de ? 'Deutsch' : 'Andere Sprachen' };
    });
    list.sort(function (a, b) {
      if (a.de !== b.de) return a.de ? -1 : 1;
      if (a.de) { var pa = DE_PRIO[a.lang] == null ? 9 : DE_PRIO[a.lang], pb = DE_PRIO[b.lang] == null ? 9 : DE_PRIO[b.lang]; if (pa !== pb) return pa - pb; }
      if (a.lang !== b.lang) return a.lang < b.lang ? -1 : 1;
      return a.voice.name < b.voice.name ? -1 : a.voice.name > b.voice.name ? 1 : 0;
    });
    return list;
  }
  function pickVoice(list, savedKey) {
    if (!list.length) return null;
    for (var i = 0; i < list.length; i++) if (savedKey && list[i].key === savedKey) return list[i];
    for (i = 0; i < list.length; i++) if (list[i].de && list[i].voice.localService !== false) return list[i];
    return list[0];
  }
  var SAMPLES = { de: 'Hallo, so klingt diese Stimme beim Vorlesen.', en: 'Hello, this is how this voice sounds.', fr: 'Bonjour, voici comment sonne cette voix.', es: 'Hola, así suena esta voz.', it: 'Ciao, ecco come suona questa voce.' };
  function sampleText(lang) { return SAMPLES[norm(lang).slice(0, 2)] || SAMPLES.en; }

  /* ---- Einstellungen ---- */
  var DEF = { rate: 1, pitch: 1, volume: 1, voiceKey: '', repeat: 1, gapMs: 0, loop: false, font: 22, theme: 'dark', autoscroll: true, wake: true, pron: '' };
  function cl(v, a, b, d) { v = +v; return isFinite(v) ? Math.max(a, Math.min(b, v)) : d; }
  function clampSettings(s) {
    s = Object.assign({}, DEF, s || {});
    return { rate: cl(s.rate, 0.5, 2, 1), pitch: cl(s.pitch, 0.5, 2, 1), volume: cl(s.volume, 0, 1, 1), voiceKey: String(s.voiceKey || ''),
      repeat: Math.round(cl(s.repeat, 1, 5, 1)), gapMs: Math.round(cl(s.gapMs, 0, 3000, 0)), loop: !!s.loop, font: Math.round(cl(s.font, 16, 44, 22)),
      theme: s.theme === 'light' ? 'light' : 'dark', autoscroll: s.autoscroll !== false, wake: s.wake !== false, pron: String(s.pron || '') };
  }
  function sleepDue(sl, now, chapterNow) {
    if (!sl || sl.mode === 'off') return false;
    if (sl.mode === 'time') return now >= sl.until;
    if (sl.mode === 'chapter') return chapterNow !== sl.chapter;
    return false;
  }

  /* ---- Sprecher: satzweise, keine Zeitschleife über das Buch, Wachhund gegen hängende Utterances ---- */
  function createSpeaker(env) {
    var S = { sentences: [], index: 0, playing: false, token: 0, cur: null, wd: null, errors: 0, on: {} };
    var st = function (f, ms) { return (env.setTimeout || setTimeout)(f, ms); };
    var ct = function (t) { return (env.clearTimeout || clearTimeout)(t); };
    function emit(n, a, b) { (S.on[n] || []).forEach(function (f) { try { f(a, b); } catch (e) {} }); }
    function cancel() { try { env.synth.cancel(); } catch (e) {} if (S.wd) { ct(S.wd); S.wd = null; } }
    function setIndex(i, silent) { S.index = i; emit('sentence', i, !!silent); }
    function finishSentence(t, rep) {
      var cfg = env.settings(), gap = cfg.gapMs || 0;
      var again = rep + 1 < cfg.repeat, loop = cfg.loop;
      var go = function () {
        if (t !== S.token) return;
        if (again) speakSentence(t, rep + 1);
        else if (loop) speakSentence(t, 0);
        else { setIndex(S.index + 1); speakSentence(t, 0, true); }
      };
      if (gap > 0) st(go, gap); else go();
    }
    function speakSentence(t, rep, announced) {
      if (t !== S.token) return;
      if (S.index >= S.sentences.length) { S.playing = false; S.index = Math.max(0, S.sentences.length - 1); emit('state'); emit('end'); return; }
      if (rep === 0 && !announced) emit('sentence', S.index, false);
      if (t !== S.token) return;                            // z. B. Schlaf-Timer hat im Ereignis pausiert
      var cfg = env.settings();
      var chunks = chunkSentence(applyPron(S.sentences[S.index], cfg.pronEntries), 200);
      if (!chunks.length) { finishSentence(t, rep); return; }
      speakChunk(t, chunks, 0, rep);
    }
    function speakChunk(t, chunks, k, rep) {
      if (t !== S.token) return;
      var cfg = env.settings(), u = env.newUtterance(chunks[k]), done = false;
      u.rate = cfg.rate; u.pitch = cfg.pitch; u.volume = cfg.volume;
      if (cfg.voice) { u.voice = cfg.voice; u.lang = cfg.voice.lang; } else u.lang = 'de-DE';
      var next = function () {
        if (done) return; done = true;
        if (S.wd) { ct(S.wd); S.wd = null; }
        if (t !== S.token) return;
        if (k + 1 < chunks.length) speakChunk(t, chunks, k + 1, rep); else finishSentence(t, rep);
      };
      u.onend = function () { S.errors = 0; next(); };
      u.onerror = function (e) {
        var er = e && e.error;
        if (er === 'interrupted' || er === 'canceled') return;
        if (t !== S.token) return;
        S.errors++;
        if (S.errors >= 3) { S.playing = false; S.token++; cancel(); emit('state'); emit('error', er || 'unbekannt'); return; }
        next();
      };
      S.cur = u;                                            // Referenz halten (Chrome entsorgt sonst Utterances → kein onend)
      var ms = chunks[k].length / (14 * Math.max(0.3, cfg.rate)) * 1000 * 2 + 4000;
      S.wd = st(function () { S.wd = null; if (t !== S.token) return; try { env.synth.cancel(); } catch (e) {} next(); }, ms);
      try { env.synth.speak(u); } catch (e) { S.errors++; next(); }
    }
    var api = {
      state: S,
      on: function (n, f) { (S.on[n] = S.on[n] || []).push(f); },
      load: function (sentences, i) { api.pause(); S.sentences = sentences || []; S.index = Math.max(0, Math.min(Math.max(0, S.sentences.length - 1), i || 0)); S.errors = 0; emit('sentence', S.index, true); emit('state'); },
      play: function (i) {
        if (!S.sentences.length) return;
        if (i != null) S.index = Math.max(0, Math.min(S.sentences.length - 1, i));
        S.token++; var t = S.token; S.playing = true; S.errors = 0; cancel(); emit('state'); emit('sentence', S.index, false);
        st(function () { if (t === S.token) speakSentence(t, 0, true); }, 40);
      },
      pause: function () { S.token++; S.playing = false; cancel(); emit('state'); },
      toggle: function () { if (S.playing) api.pause(); else api.play(); },
      jump: function (i) {
        i = Math.max(0, Math.min(Math.max(0, S.sentences.length - 1), i));
        if (S.playing) api.play(i); else setIndex(i, true);
      },
      next: function () { api.jump(S.index + 1); },
      prev: function () { api.jump(S.index - 1); },
      restartIfPlaying: function () { if (S.playing) api.play(S.index); }
    };
    return api;
  }

  /* ---- Ton pro Buch: Stimme, Tempo, Tonhöhe, Lautstärke, Satzpause ---- */
  function formatRate(r) {
    r = +r; if (!isFinite(r)) r = 1;
    return r.toFixed(2).replace(/0$/, '').replace('.', ',') + '×';
  }
  function audioOf(s) {
    var c = clampSettings(s || {}), out = { rate: c.rate, pitch: c.pitch, volume: c.volume, voiceKey: c.voiceKey, gapMs: c.gapMs };
    var n = s && s.voiceName != null ? String(s.voiceName).replace(/\s+/g, ' ').trim() : '';
    if (n) out.voiceName = n.slice(0, 80);
    return out;
  }
  function applyAudio(settings, audio) { return clampSettings(Object.assign({}, settings || {}, audioOf(audio || {}))); }
  function ensureAudio(meta, last) {
    meta = meta || {};
    var migrated = !meta.audio;
    meta.audio = audioOf(migrated ? last : meta.audio);
    return migrated;
  }
  function resolveVoice(list, savedKey) {
    var item = pickVoice(list, savedKey), exact = !!(savedKey && list && Array.prototype.some.call(list, function (v) { return v.key === savedKey; }));
    return { item: item, fallback: !!(savedKey && !exact) };
  }
  function formatAudioLine(audio) {
    audio = audioOf(audio || {});
    return (audio.voiceName ? audio.voiceName + ' · ' : '') + formatRate(audio.rate);
  }

  var api = { splitSentences: splitSentences, chunkSentence: chunkSentence, parsePron: parsePron, applyPron: applyPron, buildBook: buildBook, wordsOf: wordsOf,
    cumWords: cumWords, remainingSec: remainingSec, formatRemaining: formatRemaining, percent: percent, chapterOf: chapterOf, chapterRange: chapterRange,
    paraStartOf: paraStartOf, paraPrev: paraPrev, paraNext: paraNext, sortVoices: sortVoices, pickVoice: pickVoice, voiceKey: voiceKey, sampleText: sampleText,
    formatRate: formatRate, audioOf: audioOf, applyAudio: applyAudio, ensureAudio: ensureAudio, resolveVoice: resolveVoice, formatAudioLine: formatAudioLine,
    DEF: DEF, clampSettings: clampSettings, sleepDue: sleepDue, createSpeaker: createSpeaker, CAP: CAP };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EchoReaderCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
