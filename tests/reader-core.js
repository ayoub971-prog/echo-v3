// Unit-Tests Echo Vorleser (Kern): node tests/reader-core.js
const C = require('../js/reader-core.js'), I = require('../js/reader-import.js');
const assert = require('assert'); let n = 0;
const t = (name, f) => { f(); n++; console.log('ok -', name); };

t('Sätze: Abkürzungen, Zahlen, Anführungszeichen', () => {
  const s = C.splitSentences('Das ist z. B. ein Test. Dr. Müller kam am 3. Mai an. „Hallo!“ sagte er. Wirklich? Ja… Er ging.');
  assert.deepStrictEqual(s, ['Das ist z. B. ein Test.', 'Dr. Müller kam am 3. Mai an.', '„Hallo!“ sagte er.', 'Wirklich?', 'Ja…', 'Er ging.']);
});
t('Lange Sätze werden in Stücke ≤ 200 Zeichen geteilt, nichts geht verloren', () => {
  const long = Array.from({ length: 60 }, (_, i) => 'wort' + i).join(', ') + '.';
  const ch = C.chunkSentence(long, 200);
  assert(ch.length > 1 && ch.every(c => c.length <= 200));
  assert.strictEqual(ch.join(' ').replace(/\s+/g, ' ').replace(/ ,/g, ','), long.replace(/\s+/g, ' '));
  const nospace = 'x'.repeat(650); assert(C.chunkSentence(nospace, 200).every(c => c.length <= 200));
});
t('Aussprache-Liste', () => {
  const e = C.parsePron('Zürich=Zürrich\n# x\nEcho = Ecko');
  assert.strictEqual(C.applyPron('In Zürich und Echo.', e), 'In Zürrich und Ecko.');
});
const raw = { title: 'T', chapters: [{ title: 'Eins', paragraphs: ['A eins. A zwei.', 'A drei.'] }, { title: 'Zwei', paragraphs: ['B eins. B zwei. B drei.'] }, { title: 'Leer', paragraphs: [] }] };
t('Buchmodell: Kapitel/Absätze/Sätze konsistent', () => {
  const b = C.buildBook(raw);
  assert.strictEqual(b.sent.length, 6); assert.strictEqual(b.chapters.length, 2);
  assert.deepStrictEqual(b.chapters.map(c => [c.title, c.start]), [['Eins', 0], ['Zwei', 3]]);
  assert.deepStrictEqual(b.paras, [0, 2, 3]);
  assert.strictEqual(C.chapterOf(b.chapters, 4), 1); assert.strictEqual(C.chapterOf(b.chapters, 2), 0);
  assert.strictEqual(C.paraNext(b.paras, 0, 6), 2); assert.strictEqual(C.paraPrev(b.paras, 3), 2); assert.strictEqual(C.paraPrev(b.paras, 1), 0);
});
t('Riesenkapitel wird in Teile ≤ ~250 Sätze geteilt (DOM bleibt klein)', () => {
  const ps = Array.from({ length: 1200 }, (_, i) => 'Satz ' + i + ' endet.');
  const b = C.buildBook({ title: 'G', chapters: [{ title: 'Gross', paragraphs: ps.map(p => p) }] });
  assert.strictEqual(b.sent.length, 1200); assert(b.chapters.length >= 4);
  const ends = b.chapters.map((c, k) => (b.chapters[k + 1] ? b.chapters[k + 1].start : 1200) - c.start); assert(ends.every(x => x <= 500));
  assert(/Abschnitt 1/.test(b.chapters[0].title));
  const one = C.buildBook({ title: 'G', chapters: [{ title: 'Ein Absatz', paragraphs: [Array.from({ length: 700 }, (_, i) => 'Satz ' + i + ' endet.').join(' ')] }] });
  assert.strictEqual(one.sent.length, 700); assert(one.chapters.length >= 2);
});
t('Fortschritt und Restzeit', () => {
  const cum = C.cumWords(['a b c d', 'e f g h', 'i j']);
  assert.strictEqual(C.percent(cum, 0), 0); assert.strictEqual(C.percent(cum, 3), 100); assert.strictEqual(C.percent(cum, 1), 40);
  assert(C.remainingSec(cum, 0, 2) < C.remainingSec(cum, 0, 1));
  assert.strictEqual(C.formatRemaining(30), 'weniger als 1 Min.'); assert.strictEqual(C.formatRemaining(3600 + 25 * 60), 'ca. 1 Std. 25 Min.');
});
t('Stimmen: Deutsch zuerst (CH, DE, AT), Auswahl und Fallback', () => {
  const v = [{ name: 'Alice', lang: 'en-US', voiceURI: 'a', localService: true }, { name: 'Anna', lang: 'de_DE', voiceURI: 'b', localService: true }, { name: 'Jan', lang: 'de-AT', voiceURI: 'c', localService: true }, { name: 'Online', lang: 'de-CH', voiceURI: 'd', localService: false }];
  const l = C.sortVoices(v); assert.deepStrictEqual(l.map(x => x.key), ['d', 'b', 'c', 'a']);
  assert.strictEqual(C.pickVoice(l, 'c').key, 'c'); assert.strictEqual(C.pickVoice(l, 'zzz').key, 'b'); assert.strictEqual(C.pickVoice([], 'x'), null);
  assert(C.sampleText('de-CH').startsWith('Hallo'));
});
t('Einstellungen werden begrenzt, Standardwerte bleiben', () => {
  const s = C.clampSettings({ rate: 9, pitch: -1, volume: 'x', repeat: 99, gapMs: 99999, font: 3, theme: 'pink' });
  assert.deepStrictEqual([s.rate, s.pitch, s.volume, s.repeat, s.gapMs, s.font, s.theme], [2, 0.5, 1, 5, 3000, 16, 'dark']);
});
t('Schlaf-Timer', () => {
  assert(!C.sleepDue({ mode: 'off' }, 1, 0)); assert(!C.sleepDue({ mode: 'time', until: 100 }, 99, 0)); assert(C.sleepDue({ mode: 'time', until: 100 }, 100, 0));
  assert(!C.sleepDue({ mode: 'chapter', chapter: 2 }, 0, 2)); assert(C.sleepDue({ mode: 'chapter', chapter: 2 }, 0, 3));
});
t('Text-Import: Absätze, Kapitelüberschriften, Silbentrennung', () => {
  const r = I.parseText('Kapitel 1\n\nDas ist ein Test-\nsatz mit Umbruch.\n\nKapitel 2\n\nNoch ein Absatz.', 'X');
  assert.deepStrictEqual(r.chapters.map(c => c.title), ['Kapitel 1', 'Kapitel 2']);
  assert.strictEqual(r.chapters[0].paragraphs[1], 'Das ist ein Testsatz mit Umbruch.');
  assert.throws(() => I.parseText('   \n\n  '), e => e.code === 'EMPTY');
  assert.strictEqual(I.decodeText(new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72])), 'Müller');   // Windows-1252
});
t('PDF-Seiten: Absätze, Kopfzeilen entfernen, Silbentrennung', () => {
  const mk = (str, y) => ({ str, transform: [12, 0, 0, 12, 50, y], width: str.length * 6, height: 12 });
  const ls = I.pageParagraphs([mk('Kopf', 780), mk('Erste Zeile des', 700), mk('Absatzes hier.', 686), mk('Neuer Absatz.', 640)]);
  assert.deepStrictEqual(ls.map(l => l.para), [false, true, false, true]);
  const pages = Array.from({ length: 6 }, (_, k) => I.pageParagraphs([mk('Kopf', 780), mk('Text ein-', 700), mk('zeln ' + 'abcdef'[k] + '.', 686)]));
  I.stripRepeating(pages); assert(pages.every(p => p[0].drop));
  const ch = I.pagesToChapters(pages, 3); assert.strictEqual(ch.length, 2); assert.strictEqual(ch[0].paragraphs.length, 3); assert.strictEqual(ch[0].paragraphs[0], 'Text einzeln a.');
});

// ---- Sprecher mit Fake-Sprachausgabe und Fake-Zeit ----
function rig(cfg) {
  const log = [], q = []; let now = 0, timers = [], id = 0, cur = null;
  const synth = { speak(u) { cur = u; log.push(u.text); q.push(u); }, cancel() { if (cur && cur.onerror) cur.onerror({ error: 'interrupted' }); cur = null; } };
  const env = { synth, newUtterance: t => ({ text: t }), settings: () => Object.assign({ rate: 1, pitch: 1, volume: 1, voice: null, repeat: 1, gapMs: 0, loop: false, pronEntries: [] }, cfg),
    setTimeout: (f, ms) => { timers.push({ f, at: now + ms, id: ++id }); return id; }, clearTimeout: i => { timers = timers.filter(x => x.id !== i); } };
  const advance = ms => { const end = now + ms; for (;;) { timers.sort((a, b) => a.at - b.at); const x = timers[0]; if (!x || x.at > end) break; timers.shift(); now = x.at; x.f(); } now = end; };
  const finish = () => { const u = cur; cur = null; if (u && u.onend) u.onend({}); };
  return { env, log, advance, finish, synth };
}
t('Sprecher: liest satzweise, meldet Sätze, endet am Buchende', () => {
  const r = rig(), sp = C.createSpeaker(r.env), ev = [];
  sp.on('sentence', (i, s) => ev.push(i)); let ended = 0; sp.on('end', () => ended++);
  sp.load(['Eins.', 'Zwei.', 'Drei.'], 0); sp.play(); r.advance(50);
  assert.deepStrictEqual(r.log, ['Eins.']); r.finish(); r.advance(10); r.finish(); r.advance(10);
  assert.deepStrictEqual(r.log, ['Eins.', 'Zwei.', 'Drei.']); r.finish(); r.advance(10);
  assert.strictEqual(ended, 1); assert(!sp.state.playing);
});
t('Sprecher: Pause hält an, Weiterlesen startet am selben Satz neu', () => {
  const r = rig(), sp = C.createSpeaker(r.env); sp.load(['Eins.', 'Zwei.', 'Drei.'], 1); sp.play(); r.advance(50); sp.pause();
  assert.strictEqual(sp.state.index, 1); r.advance(5000); assert.deepStrictEqual(r.log, ['Zwei.']);
  sp.play(); r.advance(50); assert.deepStrictEqual(r.log, ['Zwei.', 'Zwei.']);
});
t('Sprecher: Wiederholung, Schleife und Pause zwischen Sätzen', () => {
  let r = rig({ repeat: 2 }), sp = C.createSpeaker(r.env); sp.load(['Eins.', 'Zwei.'], 0); sp.play(); r.advance(50); r.finish(); r.advance(10); r.finish(); r.advance(10);
  assert.deepStrictEqual(r.log, ['Eins.', 'Eins.', 'Zwei.']);
  r = rig({ loop: true }); sp = C.createSpeaker(r.env); sp.load(['Eins.', 'Zwei.'], 0); sp.play(); r.advance(50); for (let k = 0; k < 3; k++) { r.finish(); r.advance(10); }
  assert.deepStrictEqual(r.log, ['Eins.', 'Eins.', 'Eins.', 'Eins.']); assert.strictEqual(sp.state.index, 0);
  r = rig({ gapMs: 1000 }); sp = C.createSpeaker(r.env); sp.load(['Eins.', 'Zwei.'], 0); sp.play(); r.advance(50); r.finish(); r.advance(500);
  assert.strictEqual(r.log.length, 1); r.advance(600); assert.strictEqual(r.log.length, 2);
});
t('Sprecher: hängende Sprachausgabe wird vom Wachhund übersprungen', () => {
  const r = rig(), sp = C.createSpeaker(r.env); sp.load(['Eins.', 'Zwei.'], 0); sp.play(); r.advance(50); r.advance(120000);
  assert(r.log.length >= 2, 'Wachhund hat nicht weitergeschaltet: ' + r.log.length);
});
t('Sprecher: Springen, Wechsel mitten im Lesen, lange Sätze in Stücken', () => {
  const r = rig(), sp = C.createSpeaker(r.env); const long = Array.from({ length: 60 }, (_, i) => 'wort' + i).join(', ') + '.';
  sp.load(['Eins.', long, 'Drei.'], 0); sp.play(); r.advance(50); sp.next(); r.advance(50);
  assert.strictEqual(sp.state.index, 1); assert(r.log.length >= 2 && r.log[1].length <= 200);
  sp.jump(2); r.advance(50); assert.strictEqual(r.log[r.log.length - 1], 'Drei.');
  sp.pause(); sp.jump(0); assert.strictEqual(sp.state.index, 0); assert(!sp.state.playing);
});
t('Sprecher: Schlaf-Timer im Satz-Ereignis hält vor dem Sprechen an', () => {
  const r = rig(), sp = C.createSpeaker(r.env); sp.load(['Eins.', 'Zwei.'], 0);
  sp.on('sentence', (i, silent) => { if (!silent && i === 1) sp.pause(); });
  sp.play(); r.advance(50); r.finish(); r.advance(100);
  assert.deepStrictEqual(r.log, ['Eins.']); assert(!sp.state.playing);
});

t('Ton pro Buch: nur Stimme/Tempo/Tonhöhe/Lautstärke/Pause, Anzeige bleibt global', () => {
  const a = C.audioOf({ rate: 1.5, pitch: 0.8, volume: 0.4, voiceKey: 'de1', gapMs: 200, voiceName: 'Anna', theme: 'light', font: 40, loop: true });
  assert.deepStrictEqual({ rate: a.rate, pitch: a.pitch, volume: a.volume, voiceKey: a.voiceKey, gapMs: a.gapMs, voiceName: a.voiceName },
    { rate: 1.5, pitch: 0.8, volume: 0.4, voiceKey: 'de1', gapMs: 200, voiceName: 'Anna' });
  assert.strictEqual(a.theme, undefined);
  const s = C.applyAudio({ theme: 'light', font: 30, rate: 1, wake: false }, { rate: 1.5, voiceKey: 'x' });
  assert.strictEqual(s.theme, 'light'); assert.strictEqual(s.font, 30); assert.strictEqual(s.rate, 1.5); assert.strictEqual(s.wake, false);
  assert.strictEqual(C.formatRate(1.2), '1,2×'); assert.strictEqual(C.formatAudioLine(a), 'Anna · 1,5×');
  assert.strictEqual(C.formatAudioLine({ rate: 0.8 }), '0,8×');
});
t('Bestehende Bücher übernehmen globale Werte, gesetzte Werte bleiben', () => {
  const m = { title: 'Alt' }; assert.strictEqual(C.ensureAudio(m, { rate: 1.2, voiceKey: 'k', voiceName: 'Heidi' }), true);
  assert.strictEqual(m.audio.rate, 1.2); assert.strictEqual(m.audio.voiceName, 'Heidi');
  const m2 = { audio: { rate: 0.8, voiceKey: 'a', voiceName: 'Anna' } }; assert.strictEqual(C.ensureAudio(m2, { rate: 2 }), false);
  assert.strictEqual(m2.audio.rate, 0.8); assert.strictEqual(m2.audio.voiceName, 'Anna');
});
t('Fehlende Stimme: deutsche Ersatzstimme, nur wenn wirklich nicht da', () => {
  const list = C.sortVoices([{ name: 'Anna', lang: 'de-DE', voiceURI: 'de1', localService: true }, { name: 'Heidi', lang: 'de-CH', voiceURI: 'ch1', localService: true }]);
  assert.strictEqual(C.resolveVoice(list, 'de1').fallback, false);
  assert.strictEqual(C.resolveVoice(list, '').fallback, false);
  const miss = C.resolveVoice(list, 'weg');
  assert.strictEqual(miss.fallback, true); assert.strictEqual(miss.item.key, 'ch1'); // CH zuerst
});
console.log('\n' + n + ' Tests bestanden');
