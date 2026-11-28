/* Echo Schrifterkennung: Whisper + Opus-MT (transformers.js), lokal nach dem ersten Download.
   Keine Schlüssel, kein Konto. Bei Fehler bleiben die Felder von Hand editierbar. */
(function (root) {
  var STORE = 'echo.writeout';
  var TF_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2';
  var WHISPER = 'Xenova/whisper-tiny';
  var OPUS_DE = {
    en: 'Xenova/opus-mt-en-de',
    fr: 'Xenova/opus-mt-fr-de',
    es: 'Xenova/opus-mt-es-de',
    it: 'Xenova/opus-mt-it-de',
    nl: 'Xenova/opus-mt-nl-de',
    pt: 'Xenova/opus-mt-pt-de',
    ru: 'Xenova/opus-mt-ru-de',
    pl: 'Xenova/opus-mt-pl-de',
    sv: 'Xenova/opus-mt-sv-de',
    da: 'Xenova/opus-mt-da-de',
    cs: 'Xenova/opus-mt-cs-de',
    hu: 'Xenova/opus-mt-hu-de',
    fi: 'Xenova/opus-mt-fi-de',
    tr: 'Xenova/opus-mt-tr-de',
    uk: 'Xenova/opus-mt-uk-de',
    ro: 'Xenova/opus-mt-ro-de',
    bg: 'Xenova/opus-mt-bg-de',
    el: 'Xenova/opus-mt-el-de',
    ar: 'Xenova/opus-mt-ar-de'
  };
  var LANG_NAME = {
    en: 'Englisch', de: 'Deutsch', fr: 'Französisch', es: 'Spanisch', it: 'Italienisch',
    nl: 'Niederländisch', pt: 'Portugiesisch', ru: 'Russisch', pl: 'Polnisch',
    sv: 'Schwedisch', da: 'Dänisch', cs: 'Tschechisch', hu: 'Ungarisch', fi: 'Finnisch',
    tr: 'Türkisch', uk: 'Ukrainisch', ro: 'Rumänisch', bg: 'Bulgarisch', el: 'Griechisch',
    ar: 'Arabisch', zh: 'Chinesisch', ja: 'Japanisch', ko: 'Koreanisch',
    pt: 'Portugiesisch'
  };

  function loadAll() {
    try { return JSON.parse(localStorage.getItem(STORE) || '{}') || {}; } catch (e) { return {}; }
  }
  function saveAll(d) {
    try { localStorage.setItem(STORE, JSON.stringify(d)); } catch (e) {}
  }
  function audioKey(id, name, duration) {
    if (id != null && id !== '') return 'id:' + id;
    return 'file:' + String(name || 'audio') + ':' + (Math.round((+duration || 0) * 10) / 10);
  }
  function loopKey(a, b) {
    if (root.EchoAB && EchoAB.loopKey) return EchoAB.loopKey(a, b);
    return (Math.round((+a || 0) * 20) / 20).toFixed(2) + '-' + (Math.round((+b || 0) * 20) / 20).toFixed(2);
  }
  function getNote(key, a, b) {
    var all = loadAll(), pack = all[key] || {}, k = loopKey(a, b);
    if (pack[k]) return pack[k];
    var keys = Object.keys(pack), best = null, bestD = 1e9;
    for (var i = 0; i < keys.length; i++) {
      var p = keys[i].split('-'), a0 = +p[0], b0 = +p[1];
      if (!isFinite(a0) || !isFinite(b0)) continue;
      var d = Math.abs(a0 - a) + Math.abs(b0 - b);
      if (d < 0.15 && d < bestD) { bestD = d; best = pack[keys[i]]; }
    }
    return best || null;
  }
  function setNote(key, a, b, note) {
    var all = loadAll();
    if (!all[key]) all[key] = {};
    var rec = {
      src: note && note.src != null ? String(note.src) : '',
      de: note && note.de != null ? String(note.de) : '',
      lang: note && note.lang ? String(note.lang) : '',
      auto: !!note.auto,
      updated: Date.now()
    };
    all[key][loopKey(a, b)] = rec;
    saveAll(all);
    return rec;
  }
  function shortFile(f) {
    if (!f) return '';
    var s = String(f).split('/').pop();
    return s.length > 28 ? s.slice(0, 26) + '…' : s;
  }
  function progressDe(p) {
    if (!p || !p.status) return 'Bitte warten …';
    var st = p.status;
    if (st === 'initiate' || st === 'download') return 'Modell wird vorbereitet … Einmaliger Download, danach offline.';
    if (st === 'progress') {
      var pct = Math.max(0, Math.min(100, Math.round(+(p.progress) || (p.loaded && p.total ? p.loaded / p.total * 100 : 0))));
      var file = shortFile(p.file || p.name);
      return 'Modell wird geladen: ' + pct + ' %' + (file ? ' · ' + file : '') + '. Einmalig, danach bleibt es auf dem Gerät.';
    }
    if (st === 'done') return 'Datei gespeichert. Gleich geht’s weiter …';
    if (st === 'ready') return 'Modell ist bereit.';
    return 'Bitte warten …';
  }
  function langLabel(code) { return LANG_NAME[code] || code || ''; }
  function resample16k(samples, sr) {
    if (root.EchoAB && EchoAB.downsampleTo) return EchoAB.downsampleTo(samples, sr, 16000);
    return samples;
  }

  var tfMod = null, asr = null, translators = {};
  function loadTransformers() {
    if (tfMod) return Promise.resolve(tfMod);
    if (typeof EchoWrite._loadTf === 'function') return EchoWrite._loadTf().then(function (m) { tfMod = m; return m; });
    return import(TF_URL).then(function (m) { tfMod = m; return m; });
  }

  function recognize(samples, sampleRate, onProgress, opts) {
    opts = opts || {};
    onProgress = onProgress || function () {};
    return Promise.resolve().then(function () {
      if (!samples || !samples.length) throw new Error('Kein Audio für die Erkennung.');
      return loadTransformers();
    }).then(function (tf) {
      var env = tf.env;
      if (env) {
        try { env.allowLocalModels = false; } catch (e) {}
        try { env.useBrowserCache = true; } catch (e) {}
      }
      var audio = resample16k(samples, sampleRate || 16000);
      onProgress({ status: 'progress', progress: 1, phase: 'asr', message: 'Schrifterkennung wird geladen …' });
      var pipe = asr ? Promise.resolve(asr) : tf.pipeline('automatic-speech-recognition', opts.whisper || WHISPER, {
        device: opts.device || 'wasm',
        dtype: opts.dtype || 'q8',
        progress_callback: function (p) { p = p || {}; p.phase = 'asr'; onProgress(p); }
      }).then(function (p) { asr = p; return p; });
      return pipe.then(function (transcriber) {
        onProgress({ status: 'ready', phase: 'asr', message: 'Wort wird erkannt …' });
        return transcriber(audio, { sampling_rate: 16000, task: 'transcribe', return_timestamps: false, language: opts.language || null });
      });
    }).then(function (out) {
      var text = '';
      var lang = '';
      if (typeof out === 'string') text = out;
      else if (out) {
        text = (out.text || (out[0] && out[0].text) || '').trim();
        lang = (out.language || out.lang || (out[0] && (out[0].language || out[0].lang)) || '').toLowerCase();
      }
      text = text.replace(/^\s+|\s+$/g, '');
      var result = { text: text, lang: lang, de: '', src: text };
      if (!text) return result;
      if (lang === 'de' || lang === 'german') { result.de = text; return result; }
      var model = OPUS_DE[lang];
      if (!model) return result;
      onProgress({ status: 'progress', progress: 1, phase: 'mt', message: 'Übersetzung ins Deutsche wird geladen …' });
      return loadTransformers().then(function (tf) {
        var got = translators[model] ? Promise.resolve(translators[model]) : tf.pipeline('translation', model, {
          device: 'wasm',
          dtype: 'q8',
          progress_callback: function (p) { p = p || {}; p.phase = 'mt'; onProgress(p); }
        }).then(function (p) { translators[model] = p; return p; });
        return got.then(function (tr) {
          onProgress({ status: 'ready', phase: 'mt', message: 'Wird übersetzt …' });
          return tr(text);
        });
      }).then(function (trOut) {
        var de = '';
        if (typeof trOut === 'string') de = trOut;
        else if (Array.isArray(trOut)) de = (trOut[0] && (trOut[0].translation_text || trOut[0].text)) || '';
        else if (trOut) de = trOut.translation_text || trOut.text || '';
        result.de = String(de || '').trim();
        return result;
      }).catch(function () { return result; });
    });
  }

  function resetModels(){ tfMod = null; asr = null; translators = {}; }

  root.EchoWrite = {
    resetModels: resetModels,
    STORE: STORE, TF_URL: TF_URL, WHISPER: WHISPER, OPUS_DE: OPUS_DE,
    loadAll: loadAll, saveAll: saveAll, audioKey: audioKey, loopKey: loopKey,
    getNote: getNote, setNote: setNote, progressDe: progressDe, langLabel: langLabel,
    recognize: recognize, resample16k: resample16k
  };
})(typeof window !== 'undefined' ? window : globalThis);
