#!/usr/bin/env python3
"""Erzeugt kleine Testbücher für den Vorleser: epub, pdf (mit Text), scan.pdf (nur Bild), txt (Windows-1252)."""
import zipfile, subprocess, tempfile, os
from pathlib import Path
from PIL import Image
HERE = Path(__file__).parent / 'fixtures'; HERE.mkdir(exist_ok=True)

CH = [("Der Anfang", ["Es war einmal ein kleiner Hund. Er hiess Bello und wohnte in Zürich.", "Jeden Morgen ging er zum Fluss. Dort traf er eine Katze. Sie sprachen über das Wetter."]),
      ("Die Reise", ["Dr. Meier packte seinen Koffer. Am 3. Mai fuhr er nach Wien.", "Der Zug war pünktlich. Das war selten genug!"]),
      ("Das Ende", ["Am Schluss kehrten alle heim. Alles war gut."])]

def epub():
    p = HERE / 'testbuch.epub'
    with zipfile.ZipFile(p, 'w') as z:
        z.writestr('mimetype', 'application/epub+zip', compress_type=zipfile.ZIP_STORED)
        z.writestr('META-INF/container.xml', '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>')
        items = ''.join(f'<item id="c{i}" href="text/k{i}.xhtml" media-type="application/xhtml+xml"/>' for i in range(len(CH)))
        spine = ''.join(f'<itemref idref="c{i}"/>' for i in range(len(CH)))
        z.writestr('OEBPS/content.opf', f'<?xml version="1.0" encoding="utf-8"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Bello und die Katze</dc:title><dc:language>de</dc:language></metadata><manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>{items}</manifest><spine>{spine}</spine></package>')
        navl = ''.join(f'<li><a href="text/k{i}.xhtml">{t}</a></li>' for i, (t, _) in enumerate(CH))
        z.writestr('OEBPS/nav.xhtml', f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol>{navl}</ol></nav></body></html>')
        for i, (t, ps) in enumerate(CH):
            body = f'<h1>{t}</h1>' + ''.join(f'<p>{x}</p>' for x in ps)
            z.writestr(f'OEBPS/text/k{i}.xhtml', f'<?xml version="1.0" encoding="utf-8"?><html xmlns="http://www.w3.org/1999/xhtml"><head><title>{t}</title><style>p{{color:red}}</style></head><body>{body}</body></html>')

def pdf():
    html = '<html><head><meta charset="utf-8"></head><body style="font-size:14pt;font-family:serif"><h1>Das Testbuch als PDF</h1>' + ''.join(f'<h2>{t}</h2>' + ''.join(f'<p>{x}</p>' for x in ps) for t, ps in CH) + '</body></html>'
    with tempfile.NamedTemporaryFile('w', suffix='.html', delete=False) as f: f.write(html)
    wp = os.path.expanduser('~/.local/bin/weasyprint')
    subprocess.run([wp if os.path.exists(wp) else 'weasyprint', f.name, str(HERE / 'testbuch.pdf')], check=True, capture_output=True)

def scan():
    im = Image.new('RGB', (600, 800), 'white')
    from PIL import ImageDraw; d = ImageDraw.Draw(im)
    for y in range(100, 700, 40): d.line((60, y, 540, y), fill='black', width=6)
    im.save(HERE / 'scan.pdf', 'PDF')

def txt():
    (HERE / 'testbuch-latin1.txt').write_bytes('Kapitel 1\n\nGrüsse aus Zürich. Das ist ein Satz.\n\nKapitel 2\n\nNoch ein Absatz mit Umlauten: äöü.'.encode('cp1252'))

epub(); pdf(); scan(); txt(); print('ok', sorted(p.name for p in HERE.iterdir()))
