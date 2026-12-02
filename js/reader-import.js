/* Echo Vorleser: Import von Text, TXT, EPUB (fflate lokal) und PDF mit Textebene (pdf.js lokal, erst bei Bedarf geladen). */
(function (root) {
  'use strict';
  function err(code, msg) { var e = new Error(msg); e.code = code; return e; }
  function decodeText(buf) {
    var u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    try { return new TextDecoder('utf-8', { fatal: true }).decode(u8); }
    catch (e) { try { return new TextDecoder('windows-1252').decode(u8); } catch (e2) { return new TextDecoder('utf-8').decode(u8); } }
  }
  var HEAD = /^(kapitel|chapter|teil|buch|abschnitt|prolog|epilog|vorwort|nachwort|einleitung)\b.{0,50}$/i;
  function paragraphsFromText(text) {
    text = String(text || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    return text.split(/\n[ \t]*\n+/).map(function (p) {
      return p.split('\n').map(function (l) { return l.trim(); }).join(' ').replace(/(\p{L})- (\p{Ll})/gu, '$1$2').replace(/\s+/g, ' ').trim();
    }).filter(Boolean);
  }
  function parseText(text, title) {
    var paras = paragraphsFromText(text), chapters = [], cur = null;
    paras.forEach(function (p) {
      if (p.length <= 60 && HEAD.test(p) && !/[.!?]$/.test(p)) { cur = { title: p, paragraphs: [p] }; chapters.push(cur); }
      else { if (!cur) { cur = { title: title || 'Text', paragraphs: [] }; chapters.push(cur); } cur.paragraphs.push(p); }
    });
    chapters = chapters.filter(function (c) { return c.paragraphs.some(function (p) { return p !== c.title; }); });
    if (!chapters.length) throw err('EMPTY', 'Der Text ist leer.');
    return { title: title || 'Text', chapters: chapters };
  }

  /* ---- HTML (EPUB-Kapitel) → Absätze ---- */
  var BLOCK = /^(p|div|h[1-6]|li|blockquote|section|article|tr|pre|dd|dt|figcaption|aside|header|footer)$/;
  var SKIP = /^(script|style|nav|svg|head|math)$/;
  function htmlToParagraphs(doc) {
    var out = [], buf = '';
    function flush() { var t = buf.replace(/\s+/g, ' ').trim(); if (t) out.push(t); buf = ''; }
    (function walk(n) {
      for (var c = n.firstChild; c; c = c.nextSibling) {
        if (c.nodeType === 3) buf += c.nodeValue;
        else if (c.nodeType === 1) {
          var tag = c.localName.toLowerCase();
          if (SKIP.test(tag)) continue;
          if (tag === 'br') { buf += ' '; continue; }
          var blk = BLOCK.test(tag);
          if (blk) flush();
          walk(c);
          if (blk) flush();
        }
      }
    })(doc.body || doc.documentElement);
    flush();
    return out;
  }
  function parseHtml(s) { return new DOMParser().parseFromString(s, 'text/html'); }
  function parseXml(s) {
    var d = new DOMParser().parseFromString(s, 'application/xml');
    if (d.getElementsByTagName('parsererror').length) d = new DOMParser().parseFromString(s, 'text/html');
    return d;
  }
  function dirOf(p) { var i = p.lastIndexOf('/'); return i < 0 ? '' : p.slice(0, i + 1); }
  function resolvePath(base, rel) {
    rel = String(rel || '').split('#')[0];
    try { rel = decodeURIComponent(rel); } catch (e) {}
    var parts = (base + rel).split('/'), out = [];
    parts.forEach(function (p) { if (p === '..') out.pop(); else if (p !== '.' && p !== '') out.push(p); });
    return out.join('/');
  }
  function q(doc, name) { return Array.prototype.slice.call(doc.getElementsByTagName('*')).filter(function (e) { return e.localName === name; }); }

  function parseEpub(buf) {
    if (!root.fflate) throw err('LIB', 'Die EPUB-Bibliothek ist nicht geladen.');
    var files;
    try { files = root.fflate.unzipSync(new Uint8Array(buf)); } catch (e) { throw err('BAD', 'Diese EPUB-Datei lässt sich nicht öffnen.'); }
    var text = function (p) { return files[p] ? decodeText(files[p]) : null; };
    var cont = text('META-INF/container.xml'); if (!cont) throw err('BAD', 'Das ist keine gültige EPUB-Datei.');
    var rf = q(parseXml(cont), 'rootfile')[0], opfPath = rf && rf.getAttribute('full-path');
    var opfTxt = opfPath && text(opfPath); if (!opfTxt) throw err('BAD', 'Das ist keine gültige EPUB-Datei.');
    var opf = parseXml(opfTxt), base = dirOf(opfPath), manifest = {};
    q(opf, 'item').forEach(function (it) { manifest[it.getAttribute('id')] = { href: it.getAttribute('href'), type: it.getAttribute('media-type') || '', props: it.getAttribute('properties') || '' }; });
    var spine = q(opf, 'itemref').map(function (r) { return manifest[r.getAttribute('idref')]; }).filter(Boolean);
    var tEl = q(opf, 'title')[0], title = (tEl && tEl.textContent.trim()) || 'EPUB-Buch';
    var labels = {};
    function addLabel(tocPath, href, label) {
      label = (label || '').replace(/\s+/g, ' ').trim(); if (!href || !label) return;
      var p = resolvePath(dirOf(tocPath), href); if (!labels[p]) labels[p] = label;
    }
    var navItem = Object.keys(manifest).map(function (k) { return manifest[k]; }).filter(function (m) { return /\bnav\b/.test(m.props); })[0];
    if (navItem && text(resolvePath(base, navItem.href))) {
      var np = resolvePath(base, navItem.href), nd = parseHtml(text(np));
      Array.prototype.slice.call(nd.querySelectorAll('nav a[href]')).forEach(function (a) { addLabel(np, a.getAttribute('href'), a.textContent); });
    }
    var ncx = Object.keys(manifest).map(function (k) { return manifest[k]; }).filter(function (m) { return /dtbncx/.test(m.type); })[0];
    if (ncx && text(resolvePath(base, ncx.href))) {
      var cp = resolvePath(base, ncx.href), cd = parseXml(text(cp));
      q(cd, 'navPoint').forEach(function (np2) {
        var lab = q(np2, 'text')[0], con = q(np2, 'content')[0];
        if (lab && con) addLabel(cp, con.getAttribute('src'), lab.textContent);
      });
    }
    var chapters = [], n = 0;
    spine.forEach(function (it) {
      var p = resolvePath(base, it.href), t = text(p); if (!t) return;
      var doc = parseHtml(t), paras = htmlToParagraphs(doc); if (!paras.length) return;
      n++;
      var h = doc.querySelector('h1,h2,h3'), name = labels[p] || (h && h.textContent.replace(/\s+/g, ' ').trim()) || 'Kapitel ' + n;
      chapters.push({ title: name.slice(0, 90), paragraphs: paras });
    });
    if (!chapters.length) {
      if (files['META-INF/encryption.xml']) throw err('DRM', 'Dieses Buch ist kopiergeschützt (DRM). Echo kann es nicht vorlesen.');
      throw err('EMPTY', 'In dieser EPUB-Datei wurde kein Text gefunden.');
    }
    return { title: title, chapters: chapters };
  }

  /* ---- PDF ---- */
  var pdfLib = null;
  function loadPdf() {
    if (pdfLib) return pdfLib;
    var base = new URL('vendor/pdfjs/', location.href).href;
    pdfLib = import(base + 'pdf.min.mjs').then(function (m) { m.GlobalWorkerOptions.workerSrc = base + 'pdf.worker.min.mjs'; return m; });
    pdfLib.catch(function () { pdfLib = null; });
    return pdfLib;
  }
  function percentile(a, q) { a = a.filter(function (x) { return x > 0.5; }); if (!a.length) return 0; a.sort(function (x, y) { return x - y; }); return a[Math.floor(q * a.length)]; }
  function pageParagraphs(items) {
    var lines = [], cur = null;
    items.forEach(function (it) {
      if (typeof it.str !== 'string') return;
      var x = it.transform[4], y = it.transform[5], h = it.height || Math.abs(it.transform[3]) || 10;
      if (!cur || Math.abs(y - cur.y) > h * 0.5) { cur = { y: y, h: h, text: '', endX: null }; lines.push(cur); }
      var gap = cur.endX == null ? 0 : x - cur.endX;
      if (cur.text && !/\s$/.test(cur.text) && !/^\s/.test(it.str) && gap > h * 0.15) cur.text += ' ';
      cur.text += it.str; cur.endX = x + (it.width || 0);
    });
    lines = lines.filter(function (l) { return l.text.trim(); });
    var gaps = []; for (var i = 1; i < lines.length; i++) gaps.push(Math.abs(lines[i - 1].y - lines[i].y));
    var lh = percentile(gaps, 0.3) || 12;
    lines.forEach(function (l, i) { l.gap = i ? Math.abs(lines[i - 1].y - l.y) : 0; l.text = l.text.replace(/\s+/g, ' ').trim(); });
    return lines.map(function (l) { return { text: l.text, para: l.gap > lh * 1.45 }; });
  }
  function stripRepeating(pages) {
    if (pages.length < 5) return;
    var count = {}, key = function (t) { return t.replace(/\d+/g, '#').toLowerCase(); };
    pages.forEach(function (ls) { var s = {}; [ls[0], ls[ls.length - 1]].forEach(function (l) { if (l) s[key(l.text)] = 1; }); Object.keys(s).forEach(function (k) { count[k] = (count[k] || 0) + 1; }); });
    pages.forEach(function (ls) {
      [0, ls.length - 1].forEach(function (i) { var l = ls[i]; if (l && count[key(l.text)] > pages.length * 0.4 && l.text.length < 80) l.drop = true; });
    });
  }
  function pagesToChapters(pages, per) {
    var chapters = [];
    for (var s = 0; s < pages.length; s += per) {
      var paras = [], buf = '';
      for (var p = s; p < Math.min(pages.length, s + per); p++) {
        pages[p].forEach(function (l) {
          if (l.drop) return;
          if (l.para && buf) { paras.push(buf); buf = ''; }
          var t = l.text;
          if (buf && /\p{L}-$/u.test(buf) && /^\p{Ll}/u.test(t)) buf = buf.slice(0, -1) + t; else buf = buf ? buf + ' ' + t : t;
        });
      }
      if (buf) paras.push(buf);
      if (paras.length) chapters.push({ title: 'Seiten ' + (s + 1) + '–' + Math.min(pages.length, s + per), paragraphs: paras });
    }
    return chapters;
  }
  async function parsePdf(buf, onProgress) {
    var lib;
    try { lib = await loadPdf(); } catch (e) { throw err('LIB', 'Die PDF-Bibliothek konnte nicht geladen werden. Für das erste PDF braucht Echo kurz Internet, danach geht es offline.'); }
    var doc;
    try { doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise; }
    catch (e) { if (e && e.name === 'PasswordException') throw err('BAD', 'Dieses PDF ist passwortgeschützt.'); throw err('BAD', 'Dieses PDF lässt sich nicht öffnen.'); }
    var pages = [], chars = 0, title = '';
    try { var meta = await doc.getMetadata(); title = (meta && meta.info && meta.info.Title) || ''; } catch (e) {}
    for (var i = 1; i <= doc.numPages; i++) {
      var pg = await doc.getPage(i), tc = await pg.getTextContent(), ls = pageParagraphs(tc.items);
      ls.forEach(function (l) { chars += l.text.length; });
      pages.push(ls); if (onProgress) onProgress(i, doc.numPages);
      pg.cleanup();
    }
    try { doc.destroy(); } catch (e) {}
    if (chars < 40) throw err('NO_TEXT', 'Dieses PDF enthält keinen Text (vermutlich ein Scan). Echo kann nur PDFs mit Textebene vorlesen. Texterkennung (OCR) gibt es hier nicht.');
    stripRepeating(pages);
    var chapters = pagesToChapters(pages, 10);
    if (!chapters.length) throw err('NO_TEXT', 'Dieses PDF enthält keinen Text (vermutlich ein Scan). Echo kann nur PDFs mit Textebene vorlesen. Texterkennung (OCR) gibt es hier nicht.');
    return { title: title || 'PDF-Buch', chapters: chapters };
  }

  function baseName(n) { return String(n || '').replace(/\.[^.]+$/, '').replace(/[_]+/g, ' ').trim(); }
  async function readFile(file, onProgress) {
    var name = file.name || '', ext = (name.match(/\.([^.]+)$/) || [])[1];
    ext = (ext || '').toLowerCase();
    var buf = await file.arrayBuffer(), raw;
    if (ext === 'epub' || file.type === 'application/epub+zip') raw = parseEpub(buf);
    else if (ext === 'pdf' || file.type === 'application/pdf') raw = await parsePdf(buf, onProgress);
    else if (ext === 'txt' || ext === 'text' || ext === 'md' || /^text\//.test(file.type)) raw = parseText(decodeText(buf), baseName(name));
    else throw err('TYPE', 'Dieses Dateiformat kennt Echo nicht. Bitte TXT, EPUB oder PDF wählen.');
    if (raw.title === 'EPUB-Buch' || raw.title === 'PDF-Buch') raw.title = baseName(name) || raw.title;
    return raw;
  }
  var api = { decodeText: decodeText, parseText: parseText, paragraphsFromText: paragraphsFromText, htmlToParagraphs: htmlToParagraphs, parseEpub: parseEpub, parsePdf: parsePdf, readFile: readFile, resolvePath: resolvePath, pageParagraphs: pageParagraphs, pagesToChapters: pagesToChapters, stripRepeating: stripRepeating, baseName: baseName };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.EchoReaderImport = api;
})(typeof window !== 'undefined' ? window : globalThis);
