'use strict';

// Manifest, Geheimnis-Schutz (Sheet-ID nie im Git) und PWA-Dateien.

const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const WURZEL = path.join(__dirname, '..');
const lies = (p) => fs.readFileSync(path.join(WURZEL, p), 'utf8');

test('Apps-Script-Manifest: Berlin, V8, Web-App, Sheet, Trigger und (seit v44) Abrufe nach außen für die Mitteilungen', () => {
  const m = JSON.parse(lies('api/src/appsscript.json'));
  assert.strictEqual(m.timeZone, 'Europe/Berlin');
  assert.strictEqual(m.runtimeVersion, 'V8');
  assert.deepStrictEqual(m.webapp, { executeAs: 'USER_DEPLOYING', access: 'ANYONE_ANONYMOUS' });
  assert.deepStrictEqual(m.oauthScopes,
    ['https://www.googleapis.com/auth/spreadsheets', 'https://www.googleapis.com/auth/script.scriptapp', 'https://www.googleapis.com/auth/script.external_request']);
});

test('clasp: rootDir api/src, Lokal.js wird gepusht, aber nie committet', () => {
  const c = JSON.parse(lies('.clasp.json'));
  assert.strictEqual(c.rootDir, 'api/src');
  assert.match(lies('.gitignore'), /^api\/src\/Lokal\.js$/m);
  if (fs.existsSync(path.join(WURZEL, '.claspignore'))) assert.doesNotMatch(lies('.claspignore'), /Lokal/);
  assert.match(lies('api/Lokal.example.js'), /const LOKAL_SHEET_ID = 'HIER_SHEET_ID_EINTRAGEN';/);
});

test('Sheet-ID aus Lokal.js steht in keiner Datei, die ins Git kommt', (t) => {
  const lokal = path.join(WURZEL, 'api', 'src', 'Lokal.js');
  if (!fs.existsSync(lokal)) return t.skip('keine Lokal.js');
  const m = /LOKAL_SHEET_ID\s*=\s*'([^']+)'/.exec(fs.readFileSync(lokal, 'utf8'));
  assert.ok(m, 'LOKAL_SHEET_ID in Lokal.js');
  let dateien;
  try {
    dateien = execFileSync('git', ['-C', WURZEL, 'ls-files', '--cached', '--others', '--exclude-standard'], { encoding: 'utf8' })
      .split('\n').filter(Boolean);
  } catch (e) {
    return t.skip('git nicht verfügbar');
  }
  assert.ok(!dateien.includes('api/src/Lokal.js'), 'Lokal.js wäre im Git');
  for (const d of dateien) {
    const p = path.join(WURZEL, d);
    if (fs.existsSync(p)) assert.ok(!fs.readFileSync(p).includes(m[1]), 'Sheet-ID steht in ' + d);
  }
});

/** Breite und Höhe aus dem PNG-Kopf (IHDR). */
function pngGroesse(datei) {
  const b = fs.readFileSync(path.join(WURZEL, datei));
  assert.strictEqual(b.toString('latin1', 1, 4), 'PNG', datei + ' ist kein PNG');
  return [b.readUInt32BE(16), b.readUInt32BE(20)];
}

/** 8-Bit-RGBA-PNG (wie von werkzeuge/bilder.js) in Pixel entpacken: IDAT zusammensetzen, entpacken, Zeilenfilter rückgängig. */
function pngLesen(datei) {
  const b = fs.readFileSync(path.join(WURZEL, datei));
  const [breite, hoehe] = [b.readUInt32BE(16), b.readUInt32BE(20)];
  assert.deepStrictEqual([b[24], b[25], b[28]], [8, 6, 0], datei + ': erwartet 8 Bit RGBA ohne Interlace');
  const teile = [];
  for (let o = 8; o < b.length;) {
    const laenge = b.readUInt32BE(o);
    if (b.toString('latin1', o + 4, o + 8) === 'IDAT') teile.push(b.subarray(o + 8, o + 8 + laenge));
    o += 12 + laenge;
  }
  const roh = require('node:zlib').inflateSync(Buffer.concat(teile));
  const z = breite * 4;
  const pixel = Buffer.alloc(z * hoehe);
  for (let y = 0; y < hoehe; y++) {
    const filter = roh[y * (z + 1)];
    for (let x = 0; x < z; x++) {
      const w = roh[y * (z + 1) + 1 + x];
      const a = x >= 4 ? pixel[y * z + x - 4] : 0;
      const o = y > 0 ? pixel[(y - 1) * z + x] : 0;
      const c = x >= 4 && y > 0 ? pixel[(y - 1) * z + x - 4] : 0;
      const p = a + o - c;
      const paeth = Math.abs(p - a) <= Math.abs(p - o) && Math.abs(p - a) <= Math.abs(p - c) ? a : (Math.abs(p - o) <= Math.abs(p - c) ? o : c);
      const vor = [0, a, o, (a + o) >> 1, paeth][filter];
      assert.ok(vor !== undefined, datei + ': unbekannter Filter ' + filter);
      pixel[y * z + x] = (w + vor) & 255;
    }
  }
  return { breite, hoehe, pixel };
}

test('PWA: Manifest und Icons', () => {
  const m = JSON.parse(lies('docs/manifest.webmanifest'));
  assert.strictEqual(m.name, 'SATE');
  assert.strictEqual(m.short_name, 'SATE');
  assert.strictEqual(m.display, 'standalone');
  assert.strictEqual(m.start_url, './');
  assert.strictEqual(m.scope, './');
  assert.match(m.theme_color, /^#[0-9a-f]{6}$/i);
  assert.match(m.background_color, /^#[0-9a-f]{6}$/i);
  for (const i of m.icons) {
    const [b, h] = pngGroesse('docs/' + i.src);
    assert.strictEqual(i.sizes, b + 'x' + h);
  }
  assert.deepStrictEqual(m.icons.map((i) => i.sizes).sort(), ['192x192', '512x512']);
  assert.deepStrictEqual(pngGroesse('docs/icons/apple-touch-icon.png'), [180, 180]);
});

test('PWA: iOS-Kopfzeilen in index.html', () => {
  const h = lies('docs/index.html');
  assert.match(h, /<meta name="viewport" content="[^"]*viewport-fit=cover/);
  assert.match(h, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(h, /<meta name="apple-mobile-web-app-title" content="SATE">/);
  assert.match(h, /<link rel="apple-touch-icon" sizes="180x180" href="icons\/apple-touch-icon.png">/);
  assert.match(h, /<link rel="manifest" href="manifest.webmanifest">/);
  assert.match(lies('docs/style.css'), /env\(safe-area-inset-bottom\)/);
  assert.match(lies('docs/style.css'), /env\(safe-area-inset-top\)/, 'Abstand oben (Notch im Querformat, ältere Installationen)');
});

test('PWA: SATE-Look (schwarz, Systemschrift, Courier New als Akzent, eine Akzentfarbe, Glas seit v45, sichtbar seit v46, Icons deckend)', () => {
  const h = lies('docs/index.html');
  const css = lies('docs/style.css');
  const m = JSON.parse(lies('docs/manifest.webmanifest'));
  assert.strictEqual(m.theme_color, '#000000');
  assert.strictEqual(m.background_color, '#000000');
  assert.match(h, /<meta name="theme-color" content="#000000">/);
  // deckend schwarz: black-translucent lässt unter iOS 26 unten einen Streifen frei (Mark 2026-11-08)
  assert.match(h, /<meta name="apple-mobile-web-app-status-bar-style" content="black">/);
  // Überschriften in Courier New wie auf den Slides. v45 und v46 standen sie in Archivo (wie Daves Event-App); Mark
  // 2026-12-12: die Schrift wie vorher war besser. Seit v47 wieder Courier, keine eigene Schriftdatei mehr
  assert.match(css, /font-family: "Courier New", Courier, monospace;/, 'Courier New bleibt für die Überschriften');
  assert.match(css, /--marke: "Courier New", Courier, monospace;/);
  assert.doesNotMatch(css + h, /@font-face|archivo-variable|rel="preload"/i, 'keine eigene Schriftdatei');
  assert.ok(!fs.existsSync(path.join(WURZEL, 'docs/schrift')), 'Ordner der Schrift ist weg');
  assert.doesNotMatch(lies('docs/sw.js'), /schrift\//);
  const body = /\nbody \{([^}]*)\}/.exec(css)[1];
  assert.match(body, /font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;/, 'Fließtext in Systemschrift');
  // Seit v28: helles Blau als Akzent (nur Antippbares, Auswahl, Diagramm), Orange nur als Warnfarbe, kein Gelb mehr
  assert.match(css, /--akzent: #5EB5FF;/);
  assert.match(css, /--warn: #FFB340;/);
  assert.doesNotMatch(css + lies('docs/ansichten.js'), /E8C547|232, 197, 71/i, 'kein Gelb mehr fest im Code');
  assert.match(css, /font-variant-numeric: tabular-nums/);
  // Glas (seit v45 wie in Daves Event-App: Leiste, Kopf-Knöpfe, Blatt, Rückmeldung, Rückfrage): Unschärfe ausgeschrieben,
  // Safari nimmt -webkit-backdrop-filter nicht aus einer Variable
  const glasRegel = (sel) => { const m = new RegExp('\\n' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}').exec(css); assert.ok(m, sel); return m[1]; };
  for (const sel of ['.leiste', '.kopf .rund', '.blatt', '.toast', '.dialog']) {
    const r = glasRegel(sel);
    const mit = /-webkit-backdrop-filter: (blur\(\d+px\) saturate\(\d+%\)[^;]*);\s*backdrop-filter: ([^;]+);/.exec(r);
    assert.ok(mit, sel + ' als Glas');
    assert.strictEqual(mit[1], mit[2], sel + ': beide Schreibweisen gleich');
    assert.match(r, /background: var\(--glas(-blatt|-hinweis)?\);/, sel + ': durchscheinende Fläche');
  }
  assert.match(css, /--glas: rgba\(\d+, \d+, \d+, 0\.\d+\);/);
  assert.doesNotMatch(css, /backdrop-filter: var\(/, 'keine Variable im backdrop-filter');
  // Abschaltbar: „Transparenz reduzieren“ macht alle Glasflächen deckend; ohne backdrop-filter sind sie fast deckend
  const ruhig = css.slice(css.indexOf('@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {'));
  assert.ok(ruhig.length > 200, 'Rückfall auch bei „Kontrast erhöhen“ (Safari auf dem iPhone kennt die andere Abfrage nicht)');
  assert.match(ruhig, /\.leiste, \.kopf \.rund, \.toast, \.dialog, \.blatt, \.ziehen-platz::before \{ -webkit-backdrop-filter: none; backdrop-filter: none; \}/, 'Glas abschaltbar');
  assert.match(ruhig, /\.karte \{ background: var\(--fest\); \}/, 'Karten dann deckend');
  assert.match(ruhig, /\.licht, \.blitze \{ display: none; \}/, 'kein Licht dahinter');
  assert.match(ruhig, /\.blatt \{ background: var\(--fest\); \}/);
  assert.match(css, /@supports not \(\(-webkit-backdrop-filter: blur\(1px\)\) or \(backdrop-filter: blur\(1px\)\)\) \{/, 'Rückfall ohne Unschärfe');
  // Licht hinter dem Glas (seit v46 eigene Ebene mit drei driftenden Flächen): nur Verläufe, kein Filter; der Grund
  // liegt am html, der body ist durchsichtig
  assert.match(css, /\n\.licht, \.blitze \{\s*position: fixed;\s*inset: 0;\s*z-index: -1;\s*pointer-events: none;/);
  assert.match(css, /\n\.licht-1 \{[^}]*radial-gradient\(closest-side,[^}]*animation: drift-1 14s ease-in-out infinite alternate; \}/);
  assert.doesNotMatch(css.slice(css.indexOf('\n.licht, .blitze {'), css.indexOf('/* Angemeldet: feste Hülle')), /filter:/, 'Licht ohne Filter');
  assert.match(h, /<div id="licht" class="licht" aria-hidden="true"><i class="licht-1"><\/i><i class="licht-2"><\/i><i class="licht-3"><\/i><\/div>\s*<div id="blitze" class="blitze" aria-hidden="true"><\/div>/);
  assert.match(body, /background: transparent;/);
  assert.match(glasRegel('html'), /background: var\(--grund\);/);
  // Kopf dunkelt ab, sobald gescrollt ist (app.js setzt die Klasse am body)
  assert.match(lies('docs/app.js'), /document\.body\.classList\.toggle\('gescrollt', offen && sek\.scrollTop > GESCROLLT_AB_PX\);/);
  // Seit v46 läuft der Inhalt unter dem Kopf durch und wird dort unscharf (Glas mit weicher Kante, nur wenn gescrollt)
  assert.match(css, /\n\.ziehen-platz::before \{[^}]*top: calc\(-1 \* var\(--kopf-h\)\);[^}]*-webkit-backdrop-filter: (blur\(18px\)[^;]*);\s*backdrop-filter: \1;[^}]*mask-image: linear-gradient\(#000 calc\(100% - 26px\), transparent\); \}/);
  assert.match(css, /body\.gescrollt \.ziehen-platz::before \{ opacity: 1; \}/);
  assert.match(h, /<span class="leiste-pille" aria-hidden="true"><\/span>/, 'Pille hinter dem gewählten Reiter');
  // Kleiner Titel im Kopf (nur Zierde, Vorleser haben die Überschrift), Rückfrage mit Titel und Erklärung
  assert.match(h, /<p id="kopf-titel" class="kopf-titel" aria-hidden="true"><\/p>/);
  assert.match(h, /<dialog id="dialog" class="dialog" aria-labelledby="dialog-titel" aria-describedby="dialog-text">\s*<h2 id="dialog-titel" class="dialog-titel" tabindex="-1"><\/h2>\s*<p id="dialog-text" tabindex="-1"><\/p>/);
  // Blatt: Bewegung per Web Animations (kein CSS-Keyframe mehr), Schließen auch per Escape mit Bewegung
  const kern = lies('docs/kern.js');
  assert.doesNotMatch(css, /blatt-hoch/);
  assert.match(kern, /S\.el\('blatt'\)\.addEventListener\('cancel', \(ev\) => \{ ev\.preventDefault\(\); S\.blattSchliessen\(\); \}\);/);
  assert.match(kern, /if \(ruhig\(\) \|\| typeof b\.animate !== 'function'\) \{ if \(fertig\) fertig\(\); return; \}/, 'ohne Bewegung bei „Bewegung reduzieren“');
  // Pfeile sind gezeichnet, kein Schriftzeichen
  assert.doesNotMatch(lies('docs/ansichten.js'), /text: '[›‹]'/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/, 'Bewegung abschaltbar');
  assert.doesNotMatch(css, /border: 2px solid var\(--weiss\)/, 'keine weiß umrandeten Kästen mehr');
  // Reiter mit Symbol und Text
  for (const r of ['uebersicht', 'verkaeufe', 'eintragen', 'kunden', 'lager']) {
    assert.match(h, new RegExp('<button id="reiter-' + r + '"[^>]*>\\s*<svg class="icon"[^>]*aria-hidden="true"'), 'Symbol im Reiter ' + r);
  }
  assert.match(css, /color-scheme: dark;/);
  assert.doesNotMatch(css, /prefers-color-scheme/, 'kein Hell-Modus mehr');
  // Eingaben ≥ 16 px, sonst zoomt iOS
  const input = /\ninput, select, textarea \{([^}]*)\}/.exec(css)[1];
  assert.ok(Number(/font-size: (\d+)px/.exec(input)[1]) >= 16);
  // Icons ohne Transparenz (iOS füllt durchsichtige Flächen sonst unschön auf), Ecken schwarz
  for (const d of ['docs/icons/apple-touch-icon.png', 'docs/icons/icon-192.png', 'docs/icons/icon-512.png']) {
    const { breite, pixel } = pngLesen(d);
    for (let i = 3; i < pixel.length; i += 4) assert.strictEqual(pixel[i], 255, d + ': durchsichtiges Pixel');
    assert.deepStrictEqual([...pixel.subarray(0, 3)], [0, 0, 0], d + ': Ecke nicht schwarz');
    assert.ok(pixel.some((w, i) => i % 4 !== 3 && w > 200), d + ': kein weißes Motiv');
    assert.ok(breite > 0);
  }
  for (const d of ['logo', 'flasche', 'herz', 'pfeil']) {
    const datei = 'docs/bilder/' + d + '.png';
    const [b, hoehe] = pngGroesse(datei);
    assert.ok(b <= 600 && hoehe <= 200, datei + ' zu groß: ' + b + 'x' + hoehe);
    assert.ok(fs.statSync(path.join(WURZEL, datei)).size < 50000, datei + ' Datei zu groß');
  }
});

test('PWA: Service Worker cacht alle Hüllen-Dateien, Version im Cache-Namen', () => {
  const sw = lies('docs/sw.js');
  assert.match(sw, /const VERSION = 'v\d+';/);
  assert.match(sw, /const CACHE = 'sate-huelle-' \+ VERSION;/);
  const liste = JSON.parse(/const HUELLE = (\[[\s\S]*?\]);/.exec(sw)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  for (const d of liste) if (d !== './') assert.ok(fs.existsSync(path.join(WURZEL, 'docs', d)), 'fehlt: ' + d);
  const verweise = (lies('docs/index.html').match(/(?:src|href)="([^"]+)"/g) || []).map((s) => s.replace(/^(src|href)="|"$/g, ''));
  for (const v of verweise) assert.ok(liste.includes(v), 'nicht im Cache: ' + v);
  // Bilder aus dem Stil (mit oder ohne Anführungszeichen) müssen auch im Cache liegen, sonst fehlen sie offline
  const cssBilder = [...lies('docs/style.css').matchAll(/url\(\s*['"]?([^'")\s]+)['"]?\s*\)/g)].map((m) => m[1]).filter((v) => v.charAt(0) !== '#');
  assert.ok(cssBilder.includes('bilder/auswahl.svg'), 'Auswahl-Pfeil wird im Stil benutzt');
  for (const v of cssBilder) assert.ok(liste.includes(v), 'CSS-Bild nicht im Cache: ' + v);
  assert.match(sw, /req\.method !== 'GET'/);
});

test('PWA: keine fremden Skripte, Code nie in URLs', () => {
  const skripte = ['docs/app.js', 'docs/kern.js', 'docs/ansichten.js', 'docs/eintragen.js', 'docs/aufgaben.js', 'docs/hilfen.js', 'docs/sw.js', 'docs/config.js',
    'docs/gesten.js', 'docs/update.js', 'docs/breit.js', 'docs/praesentation.js', 'docs/runde.js', 'docs/buehne.js'];
  for (const d of ['docs/index.html'].concat(skripte)) {
    const t = lies(d);
    const urls = t.match(/https?:\/\/[^\s"'`)\\]+/g) || [];
    // Einzige Ausnahme: der SVG-Namensraum (nur ein Name, wird nie geladen)
    for (const u of urls) if (u !== 'http://www.w3.org/2000/svg') assert.match(u, /^https:\/\/script\.google(usercontent)?\.com/, d + ': ' + u);
  }
  // Alle Skripte aus index.html stehen in der Liste oben
  const eingebunden = (lies('docs/index.html').match(/<script src="([^"]+)"/g) || []).map((s) => 'docs/' + /"([^"]+)"/.exec(s)[1]);
  for (const d of eingebunden) assert.ok(skripte.includes(d), 'Skript nicht geprüft: ' + d);
  for (const d of skripte) {
    assert.doesNotMatch(lies(d), /[?&]code=/, d);
    assert.doesNotMatch(lies(d), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|eval\(/, d);
  }
  const kern = lies('docs/kern.js');
  assert.match(kern, /method: 'POST'/);
  assert.match(kern, /'Content-Type': 'text\/plain;charset=utf-8'/);
  assert.match(kern, /credentials: 'omit'/);
  // Platzhalter oder echte Web-App-URL (die ist nicht geheim, geschützt wird über den Zugangscode)
  assert.match(lies('docs/config.js'),
    /apiUrl: '(HIER_WEB_APP_URL_EINTRAGEN|https:\/\/script\.google\.com\/(macros|a\/macros\/[\w.-]+)\/s\/[\w-]+\/exec)'/);
});

test('PWA: Reiter per nativem Scroll Snap, Ziehen blockiert nie das Scrollen, kein Zoomen', () => {
  const gesten = lies('docs/gesten.js');
  // Je Touch-Listener: wer hört auf was, und ist er passiv? (die erste passive-Angabe nach dem addEventListener)
  const alle = [...gesten.matchAll(/(\w+)\.addEventListener\('(touch\w+)'/g)].map((m) => {
    const p = /\{ passive: (true|false) \}/.exec(gesten.slice(m.index));
    return { wer: m[1], was: m[2], passiv: !!p && p[1] === 'true' };
  });
  const touch = alle.filter((x) => x.passiv);
  // Ansichten: touchstart, touchmove, touchend, touchcancel, alle passiv. Blatt (seit v28): dieselben vier, nur sein
  // touchmove ist nicht passiv, weil der Finger das Blatt festhält (nach unten ziehen schließt).
  assert.strictEqual(alle.length, 8, 'je vier für die Ansichten und für das Blatt');
  assert.strictEqual(touch.length, 7, 'alle Touch-Listener passiv außer dem Ziehen am Blatt');
  assert.deepStrictEqual(alle.filter((x) => !x.passiv), [{ wer: 'blatt', was: 'touchmove', passiv: false }]);
  assert.strictEqual(alle.filter((x) => x.wer === 'leiste').length, 4);
  // preventDefault nur beim Ziehen am Blatt und für die Safari-Zoom-Gesten, nie beim Scrollen der Ansichten
  assert.strictEqual((gesten.match(/preventDefault/g) || []).length, 2);
  const ansichtenTeil = gesten.slice(0, gesten.indexOf('// Blatt: nach unten ziehen'));
  assert.doesNotMatch(ansichtenTeil, /preventDefault/, 'Ziehen zum Aktualisieren blockiert nie das Scrollen');
  assert.match(gesten, /\['gesturestart', 'gesturechange', 'gestureend'\][\s\S]*?ev\.preventDefault\(\), \{ passive: false \}/);
  assert.doesNotMatch(gesten, /wischRichtung|wischenZeigen|ansichtZeigen|translate3d\(' \+ weg/, 'keine eigene Wischlogik mehr');

  const html = lies('docs/index.html');
  assert.match(html, /name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover"/);
  assert.match(html, /<div id="ansichten" class="ansichten">/);
  assert.doesNotMatch(html, /class="ansicht"[^>]*hidden/, 'alle Ansichten liegen sichtbar nebeneinander');

  const css = lies('docs/style.css');
  const regel = (sel) => { const m = new RegExp('\\n' + sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' \\{([^}]*)\\}').exec(css); assert.ok(m, sel); return m[1]; };
  const leiste = regel('.ansichten');
  for (const d of ['overflow-x: auto;', 'scroll-snap-type: x mandatory;', 'overscroll-behavior-x: contain;', 'scrollbar-width: none;', 'touch-action: pan-x pan-y;']) {
    assert.ok(leiste.includes(d), '.ansichten: ' + d);
  }
  assert.match(css, /\.ansichten::-webkit-scrollbar \{ display: none;/);
  const ansicht = regel('.ansicht');
  for (const d of ['flex: 0 0 100%;', 'overflow-y: auto;', '-webkit-overflow-scrolling: touch;', 'scroll-snap-align: start;', 'scroll-snap-stop: always;',
    'var(--leiste)', 'touch-action: pan-x pan-y;']) {
    assert.ok(ansicht.includes(d), '.ansicht: ' + d);
  }
  // Platz unter dem Inhalt = Höhe der schwebenden Leiste plus ihr Abstand über der Home-Leiste (Safe Area)
  assert.match(css, /--unten: max\(calc\(env\(safe-area-inset-bottom\) - 14px\), 10px\);\s*--leiste: calc\(var\(--leiste-h\) \+ var\(--unten\)\);/);
  assert.doesNotMatch(css, /pan-y pinch-zoom|rein-von-rechts/, 'alte Wischlogik ist raus');
  assert.match(regel('html'), /overscroll-behavior: none;[\s\S]*touch-action: pan-x pan-y;/);
  assert.match(css, /\.diagramm \{[^}]*touch-action: manipulation;/, 'Diagramm: Tippen bleibt Tippen, waagerecht scrollt die Leiste');
  assert.match(css, /user-select: none;/);
  // Drücken (seit v28): gesten.js setzt .gedrueckt (auch bei kurzem Tipp sichtbar, beim Scrollen sofort weg), kein :active mehr
  for (const sel of ['.knopf.gedrueckt', '.rund.gedrueckt', '.leiste button.gedrueckt .icon', '.art.gedrueckt .art-kachel', '.segment button.gedrueckt', '.zeilen-knopf.gedrueckt']) {
    assert.ok(css.includes(sel + ' {'), sel);
  }
  assert.doesNotMatch(css, /:active/, 'kein :active mehr, alles über .gedrueckt');
  assert.match(gesten, /const DRUCK_ZIELE = 'button, label\.art';/);
  for (const art of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) {
    assert.match(gesten, new RegExp("document\\.addEventListener\\('" + art + "',[\\s\\S]*?\\{ passive: true \\}\\)"), art);
  }
  // Eingabefelder ≥ 16 px, sonst zoomt iOS beim Fokus trotzdem
  for (const m of css.matchAll(/\n(input, select, textarea|\.zuordnen select|#code) \{([^}]*)\}/g)) {
    const px = /font-size: (\d+)px/.exec(m[2]);
    if (px) assert.ok(Number(px[1]) >= 16, m[1]);
  }

  const app = lies('docs/app.js');
  assert.match(app, /scrollTo\(\{ left: links, behavior: 'smooth' \}\)/);
  assert.match(app, /prefers-reduced-motion: reduce/);
  assert.match(app, /'scrollend'/);
  assert.match(app, /\.inert = n !== a/);
  assert.doesNotMatch(app + lies('docs/eintragen.js'), /window\.scrollTo/, 'die Seite selbst scrollt nicht mehr');
});

test('PWA: automatisches Update – Service Worker nennt seine Version, App sucht beim Start und Zurückkehren', () => {
  const sw = lies('docs/sw.js');
  assert.match(sw, /addEventListener\('message'[\s\S]*?ev\.data === 'version'[\s\S]*?postMessage\(VERSION\)/);
  assert.match(sw, /self\.skipWaiting\(\)/);
  assert.match(sw, /self\.clients\.claim\(\)/);
  const up = lies('docs/update.js');
  assert.match(up, /'controllerchange'/);
  assert.match(up, /'visibilitychange'/);
  assert.match(up, /\.update\(\)/);
  assert.match(lies('docs/index.html'), /<button id="update" type="button" class="banner update-banner" hidden>/);
  assert.doesNotMatch(lies('docs/app.js'), /serviceWorker/, 'Registrierung nur noch in update.js');
});

test('PWA: Mehr Zahlen (früher Dashboard, v30 bis v35) – dichte Tabellen und Listen, gerechnet in hilfen.js, Darstellung in ansichten.js', () => {
  const html = lies('docs/index.html');
  const css = lies('docs/style.css');
  const ansichten = lies('docs/ansichten.js');
  // Seit v36 gibt es kein eigenes Dashboard mehr: keine Karte oben auf dem Start (v31 bis v35), keine Kapsel neben dem Datum (v30)
  assert.match(html, /<p id="datum-zeile" class="datum-zeile"><\/p>\s*<div id="uebersicht-inhalt"><\/div>/);
  assert.doesNotMatch(html + css + lies('docs/app.js'), /kapsel-knopf|gruss-zeile/);
  assert.doesNotMatch(ansichten + css + html + lies('docs/app.js'), /dashboard-knopf|dashboardEinstieg|dash-einstieg|dashboardZeigen|dashboardAuffrischen|S\.blattZeigen\('Dashboard'/);
  assert.match(ansichten, /S\.fuellen\(ziel,\s*typeof S\.aufgabenStart === 'function' \? S\.aufgabenStart\(\) : null,\s*bestellKarte\(u, a\),\s*inventurHinweis\(u, a\.heute\),\s*offenHinweis\(\),\s*jahrStart\(a\),\s*h\('div', \{ id: 'aktivitaet-inhalt' \}\),/);
  // Gerechnet wird in hilfen.js, einmal pro Antwort (zahlenDaten)
  assert.match(ansichten, /const d = H\.dashboardDaten\(a\.zeilen, a\.werte, a\.jv, a\.heute\);/);
  // Neuer Stand bei offenem Zahlen-Blatt: Inhalt wird an Ort und Stelle neu gebaut (Codex v30)
  assert.match(ansichten, /S\.zahlenAuffrischen = function/);
  assert.match(lies('docs/app.js'), /S\.renderAlle = function \(\) \{[\s\S]{0,200}S\.zahlenAuffrischen\(\);/);
  const dash = css.slice(css.indexOf('/* Dashboard (Blatt, seit v30)'), css.indexOf('/* Trends (Verkäufe, Kunden, Start)'));
  assert.ok(dash.length > 500);
  assert.doesNotMatch(dash, /!important/);
  assert.match(dash, /\.dash-s5 \.dash-zeile \{ grid-template-columns: minmax\(0, 1fr\) 52px 50px 68px 50px; \}/);
  assert.match(dash, /@media \(max-width: 350px\) \{[\s\S]*\.dash-s5 \.dash-zeile > :last-child, \.dash-kan \.dash-zeile > :last-child \{ display: none; \}/);
  // Seit v31: viele weitere Abschnitte zum Runterscrollen, jede Tabellenart hat ihre Spalten, Gruppen als Überschriften
  assert.match(ansichten, /H\.dashboardMehr\(a\.zeilen, a\.werte, a\.heute, u\.kennzahlen\.flaschenProKiste, u\.abfuellungen, lagerStand\)/);
  const arten = Array.from(new Set(Array.from(ansichten.matchAll(/dashTabelle\('([a-z0-9]+)/g), (m) => m[1])));
  assert.deepStrictEqual(arten.sort(), ['abf', 'bleibt', 'gr', 'jahre', 'kan', 'lager', 'lief', 'preis', 'roh', 'rohabf', 'rohkan', 's5', 'top', 'treppe', 'vj', 'weg']);
  arten.forEach((art) => assert.match(dash, new RegExp('\\.dash-' + art + ' \\.dash-zeile \\{ grid-template-columns: '), art));
  // Jede Gruppe ist ein Thema für sich (Überblick, fünf Gruppen, Rohertrag und Marge, Ohne Verkauf weg), jedes hat seinen Titel
  const themen = Array.from(ansichten.matchAll(/seite\('([a-z]+)', '/g), (m) => m[1]);
  assert.deepStrictEqual(themen, ['ueberblick', 'vergleich', 'rohertrag', 'abgaenge', 'gewinn', 'kosten', 'bestellungen', 'kunden', 'bestand', 'rekorde']);
  const titel = /const ZAHLEN_TITEL = \{([^}]*)\};/.exec(ansichten)[1];
  assert.deepStrictEqual(Array.from(titel.matchAll(/([a-z]+): '/g), (m) => m[1]).sort(), themen.slice().sort());
  // Seit v33: Was ohne Verkauf wegging, ist nicht „neutral“, sondern steht mit seinen Herstellkosten in einer eigenen Statistik
  assert.doesNotMatch(ansichten + lies('docs/hilfen.js'), /neutral zum Herstellpreis/);
  assert.match(ansichten, /dashTitel\('Was vom Rohertrag bleibt'/);
  assert.match(ansichten, /dashTitel\('Flaschen-Abgleich'/);
  // Die Marge bezieht sich nur auf verkaufte Flaschen (Mark, 2026-11-10): nach den Abgängen gibt es keinen Prozentwert
  assert.doesNotMatch(ansichten, /nj\.marge|nach\.[a-z]+\.marge|Rohertrag nach Abgängen/);
  assert.doesNotMatch(lies('docs/hilfen.js'), /marge: bleibt/);
  // Seit v34: dasselbe je Abfüllung (Marge nur aus ihren verkauften Flaschen, „bleibt“ nur in Euro), und die alte Lücke
  // steht für sich: Sie zählt zu keinem Jahr und keiner Abfüllung
  assert.match(ansichten, /dashTitel\('Rohertrag je Abfüllung', 'nur verkaufte Flaschen'\)/);
  assert.match(ansichten, /dashTitel\('Was je Abfüllung bleibt'/);
  assert.match(ansichten, /dashTitel\('Wohin die Flaschen gingen'/);
  assert.match(ansichten, /const lueckeName = \(flaschen\) => \(flaschen < 0 \? 'Altes Plus' : 'Alte Lücke'\);/);
  assert.match(lies('docs/hilfen.js'), /art: x\[2\] === '' \? 'Lücke' : 'Schwund'/);
  // Herstellkosten (v32): je Abfüllung aus dem Sheet (Spalte E im Tab Abfüllungen), verteilt nach First in, First out.
  // Im öffentlichen Repo steht keine Kostenzahl: nur der Spaltenkopf, das Eingabefeld und die Rechnung.
  const konfig = lies('api/src/Konfig.js');
  assert.match(konfig, /const AB = \{ NAME: 0, MONAT: 1, FLASCHEN: 2, QUELLE: 3, KOSTEN: 4 \};/);
  assert.match(konfig, /const AB_KOSTEN_KOPF = 'Kosten\/Fl \(€\)';/);
  assert.match(lies('docs/hilfen.js'), /function fifoSchichten\(abfuellungen\)[\s\S]*function fifoKosten\(zeilen, schichten, abgaenge, heute\)/);
  // Eingabe: Feld nur bei einer Abfüllung sichtbar, gesendet nur mit Wert
  assert.match(html, /<div class="feld" id="b-kosten-feld" hidden>\s*<label for="b-kosten" class="feld-label">Herstellkosten pro Flasche in Euro/);
  assert.match(html, /<input id="b-kosten" type="text" inputmode="decimal" autocomplete="off"/);
  const eintragen = lies('docs/eintragen.js');
  assert.match(eintragen, /S\.el\('b-kosten-feld'\)\.hidden = art\(\) !== 'Abfüllung' \|\| !kostenMoeglich\(\);/);
  assert.match(eintragen, /const kostenMoeglich = \(\) => !!\(Z\.daten && Z\.daten\.kennzahlen\.abfuellungKosten === true\);/, 'ohne Kosten-Spalte kein Feld');
  assert.match(eintragen, /if \(b\.art === 'Abfüllung' && b\.kosten !== null\) daten\.kostenProFlasche = b\.kosten;/);
  assert.match(dash, /\.dash-zeile \{[^}]*min-height: 27px;/);
  assert.doesNotMatch(dash, /var\(--akzent\)/, 'in den Zahlen-Blättern ist nichts antippbar, also keine Akzentfarbe');
});

test('PWA: Start als Zusammenfassung (v37, seit v43 als Zeilen ohne Kacheln, seit v49 entschlackt) – Aufgaben, Bestelltermin, Hinweise, „Dieses Jahr“ in Euro mit Verlauf', () => {
  const css = lies('docs/style.css');
  const ansichten = lies('docs/ansichten.js');
  // Reihenfolge: die eigenen Aufgaben (aufgaben.js, nur mit dem Tab im Sheet), Bestell-Karte (Mark: gut so), im
  // Dezember/Januar die Jahresinventur, überfällige Rechnungen als Hinweis (seit v49 statt der Liste „Im Blick“; Bestand
  // und Kunden haben ihre eigenen Reiter), „Dieses Jahr“ als Zeilen, „Zuletzt passiert“
  assert.match(ansichten, /S\.fuellen\(ziel,\s*typeof S\.aufgabenStart === 'function' \? S\.aufgabenStart\(\) : null,\s*bestellKarte\(u, a\),\s*inventurHinweis\(u, a\.heute\),\s*offenHinweis\(\),\s*jahrStart\(a\),\s*h\('div', \{ id: 'aktivitaet-inhalt' \}\),/);
  // Zeile „Dieses Jahr“: links klein der Name, groß die Zahl (zählt beim ersten Erscheinen hoch), darunter eine Zeile,
  // rechts der Verlauf; die ganze Zeile ist ein Knopf in die Zahlen mit ihrer Kennzahl
  assert.match(ansichten, /return h\('li', \{ class: 'kunde-zeile jz' \}, h\('button', \{ type: 'button', class: 'zeilen-knopf', 'data-start': o\.schluessel, onclick: o\.beiTipp, 'aria-label': o\.vorlesen \},/);
  assert.match(ansichten, /zahlDa\(o\.zahl\) \? zaehl\(o\.zahl, o\.stellen \|\| 0\) : '–'/);
  assert.match(ansichten, /const zuV = \(kennzahlWahl\) => \(\) => zuVerkaeufen\(null, kennzahlWahl, jv\.jahr\);/);
  assert.match(ansichten, /jahrZeile\(\{ schluessel: 'umsatz', titel: 'Umsatz', zahl: umsatz, einheit: '€', unter: trend\(pUmsatz, vjHinweis \|\| wann\),\s*bild: funkenBalken\(reihe\('umsatz'\), li\), beiTipp: zuV\('umsatz'\),/);
  assert.match(ansichten, /jahrZeile\(\{ schluessel: 'flaschen', titel: 'Flaschen', zahl: jv\.bisher\.flaschen, unter: trend\(pFlaschen, wann\),\s*bild: funkenBalken\(reihe\('flaschen'\), li\), beiTipp: zuV\('flaschen'\),/);
  assert.match(ansichten, /h\('div', \{ class: 'karte liste-karte' \}, h\('ul', \{ class: 'liste jahr-liste', role: 'list' \}, zeilen\)\),/);
  // Anfang Januar ohne Verkäufe im neuen Jahr: die Zeilen zeigen das Jahr davor (dasselbe Jahr wie die Zahlen), keine Nullen
  assert.match(ansichten, /const jv = !hat\(a\.jv\) && hat\(a\.jvVorjahr\) \? a\.jvVorjahr : a\.jv;/);
  assert.match(ansichten, /const passt = !!x && x\.jahr === jv\.jahr;\s*const j = passt \? x\.summe : laeuft && mg \? mg\.jahr : null;/);
  assert.match(ansichten, /const pUmsatz = vg \? H\.veraenderung\(vg\.dieses\.umsatz, vg\.vorjahr\.umsatz\) : null;/);
  // Verlauf als kleine Balken: laufender Monat in der Akzentfarbe, Leeres als Strich, ein Monat im Minus rot (Codex v37)
  assert.match(ansichten, /class: minus \? 'jb-minus' : !\(plus\[i\] > 0\) \? 'jb-leer' : i === laufend \? 'jb-laufend' : 'jb-monat' \}\)\);/);
  assert.match(css, /\.funken \.jb-minus \{ fill: var\(--rot\); \}/);
  assert.match(css, /\.funken \.jb-laufend \{ fill: var\(--akzent\); \}/);
  // Rohertrag mit der Marge in der Zeile darunter; der Vergleich läuft über dieselben vollen Monate wie in den Zahlen
  // (H.auswerten). Fehlen die Herstellkosten nur zum Teil, bleibt die Zeile mit Strich und Hinweis (Codex v37)
  assert.match(ansichten, /H\.auswerten\(a\.zeilen, mg\.kostenJeZeile, a\.heute, \{ kennzahl: 'rohertrag', jahr: jv\.jahr, nach: 'kanal' \}\)/);
  // Seit v49 steht der Rohertrag nicht mehr auf dem Start (er hat seine Wahl in den Zahlen): drei Zeilen statt vier
  assert.doesNotMatch(ansichten, /jahrZeile\(\{ schluessel: 'rohertrag'/);
  assert.doesNotMatch(ansichten, /h2-neben/, 'kein „Monat bisher“ mehr neben der Überschrift');
  // Ohne Herstellkosten: Flaschen und Umsatz pro Flasche
  assert.match(ansichten, /!\(mg && j\) \? jahrZeile\(\{ schluessel: 'proflasche', titel: 'Pro Flasche',/);
  // Der Vorjahreshinweis im Januar steht sichtbar da und im Namen des Knopfs (Codex v37)
  assert.match(ansichten, /\+ mitTrend\(pUmsatz\) \+ \(pUmsatz === null && vjHinweis \? ', ' \+ vjHinweis : ''\)/);
  assert.match(ansichten, /vorlesen: 'Umsatz ' \+ wann \+ ' ' \+ H\.euroFormat\(umsatz\) \+ mitTrend\(pUmsatz\)/);
  // Seit v49 gibt es „Im Blick“ nicht mehr (Mark: die App wirkt überladen): Bestand und Kunden stehen in ihren Reitern
  assert.doesNotMatch(ansichten + css, /imBlick|blickZeile|blick-wert|li\.blick/);
  // Bestell-Karte: Die Verlaufslinie steht seit v49 zugeklappt hinter „So rechnet die App“
  assert.match(ansichten, /bestellRechenweg\(p, u, a\.heute, prognoseDiagramm\(p, a\.heute\)\) : null\);/);
  assert.match(ansichten, /const liste = h\('div', \{ id: 'rechenweg-liste', class: 'klapp-inhalt' \}, diagramm, h\('dl', \{ class: 'rechenweg bestell-rechenweg' \}, zeilen\)\);/);
  // „Zuletzt passiert“ zeigt drei Einträge (bis v48 fünf)
  assert.match(ansichten, /const START_AKTIVITAET = 3;/);
  assert.match(ansichten, /H\.aktivitaet\(u\.verkaufListe, Z\.verlauf \? Z\.verlauf\.eintraege : \[\], START_AKTIVITAET, auswertung\(\)\.heute\);/);
  // Der alte Aufbau ist weg: keine Jahr-Karte mit Kopf und Kacheln, keine Kennzahl-Karten, keine Kacheln für Bestand und Kunden
  assert.doesNotMatch(ansichten + css, /jahr-start|jahr-balken|kachel-tipp|kpi-raster|kpiKarte|\.kpi\b/);
  assert.doesNotMatch(ansichten, /function kennzahlen\(|function kennzahl\(|function verteilungMini\(|offenStart\(|rohertragHinweis|kundenHinweis|mitUmsatz|umsatzDazu/);
  assert.match(css, /\.jz-wert \{[^}]*font-variant-numeric: tabular-nums;/);
});

test('PWA: App im Ganzen geordnet (v36) – Wahl oben in den Verkäufen, je Thema eine Zeile im passenden Reiter, kein eigenes Dashboard', () => {
  const css = lies('docs/style.css');
  const ansichten = lies('docs/ansichten.js');
  const kern = lies('docs/kern.js');
  const app = lies('docs/app.js');
  const dash = css.slice(css.indexOf('/* Dashboard (Blatt, seit v30)'), css.indexOf('/* Trends (Verkäufe, Kunden, Start)'));
  // Zahlen (bis v42 „Verkäufe“): oben die Wahl (Kennzahl, seit v43 mit Gewinn als vierter; Zeitraum; Kanal) …
  assert.match(ansichten, /umschalter\('Kennzahl', \[\['flaschen', 'Flaschen'\], \['umsatz', 'Umsatz'\]\]\.concat\(x\.mitKosten \? \[\['rohertrag', 'Rohertrag'\], \['gewinn', 'Gewinn'\]\] : \[\]\), v\.g, \(w\) => waehlen\(\{ diagramm: w \}\)\)/);
  assert.match(ansichten, /const jahrReihe = wahlChips\('Zeitraum', 'jahr', \(gewinn && v\.gewinnJahre \? v\.gewinnJahre : x\.jahre\)\.map\(\(j\) => \[j, String\(j\)\]\)\.concat\(gewinn \? \[\] : \[\[null, 'Alle Jahre'\]\]\), x\.jahr, \(w\) => waehlen\(\{ verkaufJahr: w \}\)\);/);
  // Seit v49 keine eigene Chip-Reihe für die Kanäle: Kanal wählt man an seiner Zeile, der gewählte steht als Chip zum Abwählen bei den Jahren
  assert.doesNotMatch(ansichten, /wahlChips\('Kanal'/);
  assert.match(ansichten, /if \(!gewinn && x\.kanal\) \{\s*jahrReihe\.append\(h\('button', \{ type: 'button', class: 'chip chip-weg', 'aria-pressed': 'true', 'data-fokus': 'kanal:weg', 'aria-label': 'Kanal ' \+ x\.kanal \+ ' abwählen',/);
  // Tastatur: nach dem Wählen steht der Fokus auf dem Chip zum Abwählen, nach dem Abwählen auf dem gewählten Jahr (Codex v49)
  assert.match(ansichten, /const chip = tastatur \? document\.querySelector\('#verkaeufe-inhalt \.chip-weg'\) : null;\s*if \(chip\) chip\.focus\(\{ preventScroll: true \}\);/);
  assert.match(ansichten, /waehlen\(\{ verkaufKanal: '' \}\);\s*const jahr = tastatur \? ziel\.querySelector\('\.filter-chips \[aria-pressed="true"\]'\) : null;/);
  assert.match(ansichten, /const c = reihe\.querySelector\('\.chip-weg'\) \|\| reihe\.querySelector\('\[aria-pressed="true"\]'\);/);
  // … und sie gilt für alles darunter: Karte mit Zahl und Jahreslinie, Monate, Aufteilung; am Ende die Themen als Zeilen
  assert.match(ansichten, /summeKarte\(v, waehlen\),\s*v\.g === 'rohertrag' \? gleichung\(x\.summe\) : null,\s*v\.jv \? \[h\('h2', \{ id: 'monate-anker' \}, h\('strong', \{ text: 'Pro' \}\), ' Monat'\), monateKarte\(v\)\] : null,\s*aufteilung\(v, waehlen\),\s*\/\/ [^\n]*\n\s*zahlenZeile\('ueberblick', 'Alle Zahlen'\),/, 'seit v50 ein Einstieg statt der Liste „Mehr Zahlen“');
  assert.match(ansichten, /H\.auswerten\(a\.zeilen, kosten, a\.heute, \{ kennzahl: gewinn \? 'rohertrag' : Z\.diagramm, jahr: jahr, kanal: kanal\(\),/);
  assert.match(ansichten, /const kosten = zd && zd\.mehr && zd\.mehr\.marge \? zd\.mehr\.marge\.kostenJeZeile : null;/);
  assert.match(ansichten, /const jv = x\.jahr === null \? null : H\.jahresVergleich\(x\.werte, a\.heute, x\.jahr\);/, 'die Diagramme rechnen mit den Monatswerten der Wahl');
  assert.match(ansichten, /if \(jv && !davor\) jv\.monate\.forEach\(\(m\) => \{ m\.vorjahr = null; \}\);/, 'erstes Jahr: keine Linie und keine Balken für ein Jahr davor');
  assert.match(lies('docs/hilfen.js'), /verluste: verluste, mehr: fifo\.mehr, flaschen: flaschen, kostenJeZeile: fifo\.kosten,/);
  // Umsatz und Rohertrag sind Euro; fehlen Herstellkosten, steht ein Strich statt einer Zahl
  assert.match(ansichten, /const IST_EURO = \{ umsatz: true, rohertrag: true, gewinn: true \};/);
  assert.match(ansichten, /function mitEinheit\(z, g\) \{\s*if \(!zahlDa\(z\)\) return '–';/);
  // Ein Tipp auf einen Kanal wählt ihn (und springt nach oben), ein Tipp auf einen Kunden öffnet sein Blatt, ein Jahr in der Liste wählt das Jahr
  assert.match(ansichten, /waehlen\(\{ verkaufKanal: gr\.schluessel \}\);\s*S\.nachOben\('verkaeufe'\);[\s\S]{0,260}\}, 'Nur diesen Kanal zeigen'\)/);
  assert.match(ansichten, /teilZeile\(gr, g, gr\.name, mitAnteil, \(\) => S\.kundeZeigen\(gr\.schluessel\), 'Details'\)/);
  assert.match(ansichten, /\(\) => waehlen\(\{ verkaufJahr: Number\(j\.schluessel\) \}\), 'Nur dieses Jahr zeigen'\)/);
  // Seit v50 ohne Pfeile zum Blättern (Mark): Der Monat wird im Diagramm angetippt, das Jahr über die Chips gewählt
  assert.doesNotMatch(ansichten + css, /monat-schritte|pfeil-links|pfeil-rechts/);
  // Kein erzwungener Fokus nach einem Tipp (blauer Rahmen auf dem iPhone): nur wer mit der Tastatur unterwegs ist, behält ihn
  assert.match(ansichten, /f\.dataset\.fokus !== undefined && f\.matches\(':focus-visible'\) \? f\.dataset\.fokus : null;/);
  assert.match(ansichten, /const tastatur = ev\.currentTarget\.matches\(':focus-visible'\);/);
  // Codex v36: unbekannter Rohertrag (Herstellkosten fehlen) bekommt im Monatsdiagramm keinen Balken und einen Strich
  // statt „0“; gibt es den gewählten Kanal nicht mehr, wird erst die Wahl berichtigt; entfällt ein Thema, geht sein Blatt zu;
  assert.match(ansichten, /text: da \? H\.achsenText\(Math\.round\(m\.dieses\[g\]\)\) : m\.dieses \? '–' : '',/);
  assert.match(ansichten, /if \(!gewinn && x\.kanal !== Z\.verkaufKanal\) \{ Z\.verkaufKanal = x\.kanal; x = rechnen\(jahr0\); \}/);
  assert.match(ansichten, /if \(!neu\) return S\.blattSchliessen\(true\);/);
  // Ohne die einzelnen Verkaufszeilen (alter gespeicherter Stand) sagt der Reiter das, statt halb zu rechnen
  assert.match(ansichten, /leerKarte\('Verkäufe noch nicht geladen',/);
  assert.doesNotMatch(ansichten, /function kanaeleTeil|function kanalListe|function summenZeile|function jahrKarte|Z\.zeitraum\b/);
  // Seit v50 ein Blatt „Alle Zahlen“ mit den Themen als Chips; Einstieg je eine Zeile in den Zahlen und im Lager
  // Kunden (seit v49): zuerst die Liste; keine zweite Überschrift, Anzahl nur für Vorleser; seit v50 ohne „Kunden in Zahlen“
  assert.match(ansichten, /nachfassenKarte\(a\),\s*umschalten,/);
  assert.doesNotMatch(ansichten, /zahlenListe\(\[|function zahlenListe|function zahlenAbschnitt|function zahlenKern/);
  assert.match(ansichten, /h\('div', \{ id: 'kunden-liste' \}\),\s*\/\/ [^\n]*\n\s*darunter\);/);
  assert.doesNotMatch(ansichten, /h\('strong', \{ text: 'Alle' \}\), ' Kunden'\)/);
  assert.match(ansichten, /h\('p', \{ class: 'nur-vorlesen', role: 'status', text: liste\.length \+/);
  assert.match(ansichten, /lagerListe\(Z\.daten\), zahlenZeile\('bestand', 'Bestand im Detail'\)\);/);
  assert.match(ansichten, /h\('button', \{ type: 'button', class: 'zeilen-knopf', 'data-zahlen': id, onclick: \(\) => S\.zahlenZeigen\(id, jahr\) \},/);
  assert.match(ansichten, /S\.zahlenZeigen = function \(id, jahr, zurueck\) \{\s*Z\.zahlenJahr = typeof jahr === 'number' \? jahr : undefined;\s*dashOffen = Object\.create\(null\);[^\n]*\n\s*const inhalt = zahlenInhalt\(id\);\s*if \(!inhalt\) return;\s*S\.blattZeigen\('Alle Zahlen', inhalt, typeof zurueck === 'function' \? zurueck : \(\) => document\.querySelector\('#app \[data-zahlen="' \+ id \+ '"\]'\), true\);/);
  assert.doesNotMatch(ansichten + css, /dash-nav|dash-oben|dash-weiter|dashboardSeite\(|auswertenInhalt|dash-chips/, 'keine Seiten-Reihe mehr');
  // Vom Start aus beginnt die Wahl neu (ohne Kanal, laufendes Jahr bzw. Jahr des Monats), mit der angetippten Kennzahl
  assert.match(ansichten, /Object\.assign\(Z, \{ diagramm: kennzahl \|\| 'flaschen', verkaufKanal: '', verkaufJahr: monat \? Number\(monat\.slice\(0, 4\)\) : jahr, verkaufAlle: false \}\);/);
  assert.match(kern, /ertrag: \[\['path', /);
  // Wahl im Zustand, beim Abmelden zurückgesetzt; die Felder des früheren Dashboards sind weg
  ['verkaufJahr', 'verkaufKanal', 'verkaufNach', 'verkaufAlle'].forEach((feld) => {
    assert.match(kern, new RegExp('\\n      ' + feld + ': '), feld + ' im Zustand');
    assert.match(app, new RegExp('function vergessen\\(\\)[\\s\\S]{0,1500}' + feld + ': '), feld + ' wird beim Abmelden zurückgesetzt');
  });
  assert.doesNotMatch(kern + app + ansichten, /dashSeite|dashKennzahl|dashJahr|dashKanal|dashNach|dashAlle/);
  // Blätter mit vielen Zahlen sind auf breiten Bildschirmen breit (zwei Spalten als Raster, verteilt in hilfen.js);
  // keine CSS-Spalten (zerrissen in Safari die Tabellen), kein :has (ältere iPhones); seit v53 wieder mit fester Höhe
  // (Mark: seit die Abschnitte zuklappen, sprang die Höhe beim Themenwechsel)
  assert.match(kern, /S\.blattZeigen = function \(titel, inhalt, zurueck, gross\) \{[\s\S]{0,500}b\.classList\.toggle\('gross', gross === true\);/);
  assert.strictEqual((ansichten.match(/S\.blattZeigen\(/g) || []).length, 4, 'Zahlen, Kunde, Lager, offene Rechnungen (v41)');
  assert.strictEqual((ansichten.match(/S\.blattZeigen\([^;]*, true\);/g) || []).length, 1, 'nur die Zahlen-Blätter sind groß');
  assert.match(ansichten, /H\.spaltenTeilen\(bloecke\.map\(/);
  assert.match(dash, /@media \(min-width: 900px\) \{\s*\.blatt\.gross \{ max-width: 1040px; \}\s*\.dash-spalten \{ display: grid; grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/);
  assert.doesNotMatch(css, /column-count|column-span/);
  assert.doesNotMatch(dash, /:has\(|touch-action/);
});

test('PWA: Neuaufbau v43 – Plus bleibt in der Mitte, Gewinn und Kosten als vierte Wahl in „Zahlen“, flach ohne Kacheln, Bewegung beim Scrollen', () => {
  const html = lies('docs/index.html');
  const css = lies('docs/style.css');
  const ansichten = lies('docs/ansichten.js');
  const app = lies('docs/app.js');
  const kern = lies('docs/kern.js');
  // Mark, 2026-11-21: unten höchstens fünf, links zwei, Plus in der Mitte, rechts zwei. Der Reiter „Verkäufe“ heißt
  // sichtbar „Zahlen“ (intern weiter `verkaeufe`), einen eigenen Reiter für die Finanzen gibt es nicht
  assert.match(app, /const ANSICHTEN = \['uebersicht', 'verkaeufe', 'eintragen', 'kunden', 'lager'\];/);
  const leiste = html.slice(html.indexOf('<nav id="leiste"'), html.indexOf('</nav>'));
  assert.deepStrictEqual(Array.from(leiste.matchAll(/data-ansicht="([a-z]+)"/g), (m) => m[1]), ['uebersicht', 'verkaeufe', 'eintragen', 'kunden', 'lager']);
  assert.deepStrictEqual(Array.from(leiste.matchAll(/<span>([^<]+)<\/span>/g), (m) => m[1]), ['Start', 'Zahlen', 'Eintragen', 'Kunden', 'Lager']);
  assert.match(html, /<section id="ansicht-verkaeufe"[^>]*>\s*<h1 class="titel"><strong>Zahlen<\/strong><\/h1>/);
  assert.doesNotMatch(html + app + ansichten + kern + css, /finanzen|finanzJahr|leiste-kapsel/i);
  // Gewinn als Wahl: gerechnet wird mit den Zahlen des Rohertrags ohne Kanal, immer mit einem Jahr; die gemerkte
  // Kanal-Wahl bleibt für die anderen Kennzahlen stehen; ohne Herstellkosten fällt die Wahl auf Flaschen zurück
  assert.match(ansichten, /const gewinn = Z\.diagramm === 'gewinn';\s*const kanal = \(\) => \(gewinn \? '' : Z\.verkaufKanal\);/);
  assert.match(ansichten, /const ohneJahr = Z\.verkaufJahr === undefined \|\| \(gewinn && Z\.verkaufJahr === null\);/);
  assert.match(ansichten, /const g = gewinn && x\.mitKosten && x\.jahr !== null \? 'gewinn' : x\.kennzahl;\s*\/\/ [^\n]*\n\s*Object\.assign\(Z, \{ diagramm: g \}, g === 'gewinn' \? \(Z\.verkaufJahr === null \? null : \{ verkaufJahr: x\.jahr \}\) : \{ verkaufJahr: x\.jahr, verkaufKanal: x\.kanal \}\);/,
    '„Alle Jahre“ bleibt gemerkt, wenn man kurz den Gewinn ansieht (Codex v43)');
  assert.match(ansichten, /gewinn \? gewinnTeile\(x\) : \[/);
  // Aufbau der Wahl Gewinn: die Zahl mit „Einnahmen gegen Kosten“, Monate, sonstige Kosten, Break-even, offene
  // Rechnungen, das Blatt mit allen Tabellen (fürs gewählte Jahr)
  const gt = ansichten.slice(ansichten.indexOf('function gewinnTeile(x) {'), ansichten.indexOf('// Verkäufe ---'));
  assert.ok(gt.length > 3000);
  assert.match(gt, /return \[\s*gewinnKarte,\s*gb && gwDa \? \[h\('h2', \{\}, h\('strong', \{ text: 'Pro' \}\), ' Monat'\), bildKarte\([^\n]*, gb\.monate\(\)\)\] : null,\s*gb && gw\.kategorien\.some\(\(y\) => y\.netto > 0\) \? \[h\('h2', \{\}, h\('strong', \{ text: 'Wohin' \}\), ' das Geld geht'\),\s*bildKarte\([^\n]*, gb\.ring\(\), zuKosten\(\)\)\] : null,\s*breakEvenKarte\(\),\s*offenKarte\(\),\s*zahlenZeile\('gewinn', 'Alle Zahlen', jahr\),\s*\];/);
  // Dieselbe Rechnung und dieselben Bilder wie im Blatt „Gewinn und Kosten“ (gewinnBilder), nichts wird doppelt gerechnet
  assert.match(gt, /const gw = gewinnFuer\(jahr\);/);
  assert.match(gt, /const kostenDa = !!gw && !gw\.hinweis && gw\.jahr === jahr;\s*const gwDa = kostenDa && !\(gw\.ohneEinnahmen && !gw\.guv\);\s*\/\/ [^\n]*\n\s*const gb = kostenDa && !gw\.nurGuv \? gewinnBilder\(gw\) : null;/,
    'fehlen nur die Einnahmen, bleiben Kostenring und Break-even (Codex v43)');
  assert.match(gt, /kostenDa \? 'Einnahmen netto aus Lexware fehlen noch \(Tab „Lexware-Rechnungen“, Spalte „netto \(€\)“\)\. Deshalb gibt es noch keinen Gewinn\.'/);
  // Kosten zusammen = Einnahmen − Gewinn (dieselbe Rechnung wie die große Zahl, auch bei einer Lagerzunahme); ein
  // fehlendes GuV-Feld ist unbekannt, nicht 0 (Codex v43)
  assert.match(gt, /const kosten = zahlDa\(einnahmen\) && zahlDa\(sg\.gewinn\) \? einnahmen - sg\.gewinn : null;/);
  assert.match(gt, /geldBalken\(einnahmen, kosten, teile\)\);/);
  assert.match(ansichten, /\(t\[1\] \/ plus\) \* \(lang \/ hoch\) \* 100\)\) : null\),/);
  assert.match(ansichten, /function gewinnBilder\(gw\) \{[\s\S]{0,200}const kd = H\.kostenRechnen\(gw, a\.zeilen, u\.kosten, a\.heute\);/);
  assert.match(ansichten, /const gb = gw\.nurGuv \? null : gewinnBilder\(gw\);\s*const kd = gb \? gb\.kd : null;/, 'das Blatt nutzt denselben Baustein');
  assert.doesNotMatch(gt, /H\.gewinnRechnen|H\.kostenRechnen|dashboardSeiten|Z\.zahlenJahr/);
  // Der Prozentwert steht nur bei einem Gewinn da (bei einem Verlust wäre „−140 % der Einnahmen“ Unsinn)
  assert.match(gt, /: zahlDa\(sg\.anteil\) && sg\.gewinn > 0 \? h\('span', \{ class: 'aw-marge', text: marge\(sg\.anteil\) \+ ' der Einnahmen' \}\) : null,/);
  // Ohne Kosten aus Lexware für das Jahr: Hinweis statt Gewinn
  assert.match(gt, /Für ' \+ jahr \+ ' gibt es keine Kosten aus Lexware, deshalb keinen Gewinn\./);
  // Break-even als ein Satz mit Bild; die Herleitung steht im Blatt
  assert.match(gt, /h\('p', \{ class: 'be-zahl', 'aria-hidden': 'true' \}, h\('strong', \{\}, zaehl\(be\.verkauftProMonat, 0\)\), ' von ' \+ fl\(be\.flaschen\) \+ ' Flaschen im Monat'\),\s*breakEvenBalken\(be\),/);
  // Wahl Rohertrag: was an einer Flasche bleibt, als Gleichung
  assert.match(ansichten, /glied\(cent\(sum\.proFlasche\), 'Umsatz'\), zeichen\('−'\), glied\(cent\(kostenProFlasche\), 'Herstellung'\), zeichen\(genau \? '=' : '≈'\),\s*glied\(cent\(sum\.rohProFlasche\), 'Rohertrag', 'gl-ergebnis'\)/);
  assert.match(ansichten, /c\(sum\.proFlasche\) - c\(kostenProFlasche\) === c\(sum\.rohProFlasche\);/, 'geht die gerundete Rechnung nicht auf, steht „≈“ (Codex v43)');
  // Die Zeile „Alle Zahlen“ gibt das Jahr an ihr Blatt weiter (seit v50 ohne Kernzahl)
  assert.match(ansichten, /function zahlenZeile\(id, titel, jahr\) \{/);
  // Blatt zu: Gibt es die auslösende Zeile nicht mehr oder liegt sie in einer stillgelegten Ansicht, geht der Fokus auf den Reiter (Codex v43)
  assert.match(kern, /v\.closest\('\[inert\]'\)\)\) v = S\.el\('reiter-' \+ S\.zustand\.ansicht\);/);
  // Keine kleinen Kacheln nebeneinander (Mark: weg von den Kacheln): die Kennzahlen sind ein Band mit feinen Linien.
  // Von v43 bis v45 war `.karte` ein Abschnitt ohne Kasten; seit v46 liegt jeder Abschnitt auf einer Milchglas-Karte
  // über die volle Breite (Mark 2026-12-12: wie Daves Event-App), in den Blättern bleibt er flach
  assert.match(css, /\n\.karte \{ margin: 0 0 14px; padding: 16px; border-radius: var\(--radius\); background: var\(--karte\); box-shadow: var\(--kante-fein\)[^}]*\}/);
  assert.match(css, /\n\.liste-karte \{ padding: 0 16px; overflow: hidden; \}/);
  assert.match(css, /\n\.blatt \.karte \{ padding: 0; border-radius: 0; background: none; box-shadow: none; overflow: visible; \}/);
  assert.doesNotMatch(css, /\n\.karte \{[^}]*backdrop-filter/, 'Karten ohne eigene Unschärfe (Tempo beim Scrollen)');
  assert.match(css, /\.dash-kachel \{ padding: 2px 12px; border-left: 0\.5px solid var\(--linie\); min-width: 0; \}/);
  assert.match(css, /\.jahr-karte \.info-wert, \.gesamt-karte \.info-wert \{[^}]*font-size: min\(56px, 14\.5vw\);/);
  // Bewegung beim Scrollen: Abschnitte blenden einmal ein, Zahlen zählen hoch, Diagramme wachsen; abschaltbar
  assert.match(kern, /S\.bewegung = function \(wurzel\) \{/);
  assert.match(kern, /const bewegt = typeof window\.IntersectionObserver === 'function';/);
  assert.match(kern, /if \(!isFinite\(bis\) \|\| ruhig\(\)\) return;/, 'bei „Bewegung reduzieren“ zählt nichts hoch');
  assert.match(kern, /pruefUhr = setTimeout\(nachsehen, 700\);/, 'Sicherheitsnetz, falls der Beobachter sich nicht meldet');
  assert.match(kern, /document\.addEventListener\('scroll', \(\) => \{[\s\S]{0,200}if \(document\.querySelector\('\.auf:not\(\.da\)'\)\) nachsehen\(\);[\s\S]{0,40}\{ capture: true, passive: true \}\);/,
    'auch beim Scrollen: kein Abschnitt bleibt unsichtbar, selbst wenn der Beobachter sich nie meldet');
  assert.match(css, /@media screen and \(prefers-reduced-motion: no-preference\) \{\s*\.bewegt \.auf \{ opacity: 0; transform: translate3d\(0, 22px, 0\); \}/, 'nur am Bildschirm, im Druck ist alles da (Codex v43)');
  ['uebersicht', 'verkaeufe', 'kunden', 'lager'].forEach((n) => {
    const f = ansichten.slice(ansichten.indexOf('S.ansichten.' + n + ' = function'));
    assert.match(f.slice(0, f.indexOf('\n  };')), /S\.bewegung\(ziel\);/, n);
  });
  assert.match(app, /S\.bewegungNeu\(\);/, 'beim Abmelden zurückgesetzt');
  assert.match(ansichten, /function zaehl\(wert, stellen, schluessel\) \{\s*return h\('span', \{ 'data-zaehl': String\(wert\),/);
  assert.match(ansichten, /class: 'linie-dieses zieh', pathLength: 1 \}/);
  assert.match(css, /\.rein-anim \.zieh \{ stroke-dasharray: 1; animation: ziehen 1\.1s var\(--sanft\) both; animation-delay: var\(--seit, 0s\); \}/);
  // Wird ein Abschnitt neu gezeichnet, während er noch einblendet (frischer Stand kurz nach dem Start), läuft die Bewegung weiter
  assert.match(kern, /const laeuft = !neu && bewegt && !ruhig\(\) && jetzt - start < Math\.max\(EIN_MS, ZAEHL_MS\);/);
  assert.match(kern, /el\.style\.setProperty\('--seit', Math\.round\(start - jetzt\) \+ 'ms'\);/);
  // Keine Trennpunkte zwischen Wörtern (Mark)
  const startNeu = ansichten.slice(ansichten.indexOf('// Start als Zusammenfassung (seit v43)'), ansichten.indexOf('/**\n   * Dezember und Januar, solange nicht alle Lager'));
  assert.ok(startNeu.length > 3000);
  assert.doesNotMatch(gt + startNeu + leiste, /[·•]/);
});

test('PWA: Aufgaben fürs Team (v43) – eigene Aufgaben auf dem Start, Team als Reihe, Blatt je Person, Anlegen über das Plus', () => {
  const html = lies('docs/index.html');
  const css = lies('docs/style.css');
  const auf = lies('docs/aufgaben.js');
  const kern = lies('docs/kern.js');
  const app = lies('docs/app.js');
  // Eingebunden nach eintragen.js, im Cache der App-Hülle
  assert.match(html, /<script src="eintragen\.js"><\/script>\s*<script src="aufgaben\.js"><\/script>\s*<script src="app\.js"><\/script>/);
  assert.match(lies('docs/sw.js'), /'eintragen\.js',\s*'aufgaben\.js',/);
  // Ohne den Tab „Aufgaben“ (Feld fehlt oder null) zeigt die App nichts davon
  assert.match(auf, /S\.aufgabenStart = function \(\) \{\s*const d = daten\(\);\s*if \(!d\) return null;/);
  assert.match(auf, /if \(!daten\(\)\) return ziel\.replaceChildren\(\);/);
  // Start: die nächsten drei eigenen, rechts „Neu“, darunter das Team; ein Tipp auf eine Person öffnet das Blatt bei ihr
  assert.match(auf, /const START_ANZAHL = 3;/);
  assert.match(auf, /h\('h2', \{\}, h\('strong', \{ text: 'Deine' \}\), ' Aufgaben'\)/);
  assert.match(auf, /'data-person': p\.name, onclick: \(\) => S\.aufgabenZeigen\(p\.name\),/);
  // Gerechnet und geprüft wird in hilfen.js
  assert.match(auf, /H\.aufgabenSicht\(d, Z\.name, heute\(\)\)/);
  assert.match(auf, /H\.aufgabePruefen\(\{ titel: titel\.value, fuer: wahl\.fuer, faellig: wahl\.faellig, uhrzeit: zeit\.value, notiz: notiz\.value \}, team, heute\(\)\)/);
  // Abhaken wirkt sofort und springt nicht zurück; gesendet wird nacheinander und nie während eine Buchung läuft
  assert.match(auf, /senden\('aufgabeAendern', \{ id: x\.id, status: fertig \? 'erledigt' : 'offen' \}, x\.id,/);
  // Codex v43 (hoch): Die Sitzung gilt ab dem Tipp; nach einem Abmelden in der kurzen Pause wird der Haken verworfen
  assert.match(auf, /const sitzung = Z\.sitzung;\s*const los = \(\) => \{\s*if \(sitzung !== Z\.sitzung\) return;\s*senden\('aufgabeAendern',/);
  // Codex v43: eine Anfrage-ID je Entwurf (kein Doppel nach einer Zeitüberschreitung); beim Ändern nur geänderte Felder
  assert.match(auf, /const entwurfId = S\.neueAnfrageId\(\);/);
  assert.match(auf, /neu \? Object\.assign\(\{ anfrageId: entwurfId \}, p\.daten\) : Object\.assign\(\{ id: x\.id \}, aenderung\)\);/);
  assert.match(auf, /const aenderung = neu \? null : H\.aufgabeAenderung\(x, p\.daten\);\s*if \(!neu && !Object\.keys\(aenderung\)\.length\) return zurueck\(\);/);
  // Codex v43: Fokus bleibt bei Tastaturbedienung auf derselben Aufgabe bzw. demselben Chip
  assert.match(auf, /'data-fokus': 'haken:' \+ x\.id,/);
  assert.match(auf, /const druecken = \(reihe, wert\) => Array\.from\(reihe\.children\)\.forEach\(\(c\) => c\.setAttribute\('aria-pressed', c\.dataset\.wert === wert \? 'true' : 'false'\)\);/);
  // Codex v43: bleibt die App über Mitternacht offen, zählt der Tag der Uhr
  assert.match(auf, /const uhr = H\.heuteBerlin\(\);\s*return uhr > stand \? uhr : stand;/);
  assert.match(auf, /for \(let i = 0; i < 100 && Z\.schreibt && sitzung === Z\.sitzung; i\+\+\) await new Promise/);
  assert.match(auf, /if \(e\.art === 'fehler'\) S\.melden\(e\.meldung \|\| 'Das hat nicht geklappt\.', true\);/);
  // Nichts wird gelöscht: „Löschen“ setzt den Status, nach einer Rückfrage
  assert.match(auf, /await S\.frage\('„' \+ x\.titel \+ '“ löschen\? Die Aufgabe verschwindet für alle\.', 'Löschen', 'Abbrechen', true\)/);
  assert.match(auf, /senden\('aufgabeAendern', \{ id: x\.id, status: 'entfernt' \}, x\.id, \{ status: 'entfernt' \}\);/);
  // Die Antwort einer Aufgaben-Aktion bringt nur die Aufgaben mit: Start und offenes Blatt werden gezeichnet
  assert.match(kern, /if \(e\.art === 'ok' && e\.daten\.uebersicht === undefined && e\.daten\.aufgaben !== undefined\) \{[\s\S]{0,400}\n\s*S\.aufgabenSetzen\(e\.daten\.aufgaben\);/);
  assert.doesNotMatch(kern, /frisch = S\.aufgabenSetzen/, 'keine frische Übersicht: ein verworfenes Neuladen wird nachgeholt (Codex v43)');
  assert.match(app, /S\.aufgabenSetzen = function \(aufgaben\) \{\s*if \(!Z\.daten\) return false;\s*Z\.daten\.aufgaben = aufgaben;/);
  assert.match(app, /if \(typeof S\.aufgabenAuffrischen === 'function'\) S\.aufgabenAuffrischen\(\);/);
  assert.match(app, /if \(typeof S\.aufgabenVergessen === 'function'\) S\.aufgabenVergessen\(\);/);
  // Plus: oben die Zeile „Aufgabe fürs Team“
  assert.match(html, /<div id="eintragen-aufgabe"><\/div>\s*<form id="buchen-form" novalidate>/);
  // Nur DOM-Knoten, kein HTML-Text; keine Trennpunkte zwischen Wörtern (Mark); Fokusrahmen für die Tastatur
  assert.doesNotMatch(auf, /innerHTML|insertAdjacentHTML/);
  assert.doesNotMatch(auf, /[·•]/);
  assert.match(css, /\.af-haken:focus-visible::before \{ outline: 2px solid var\(--akzent\); outline-offset: 2px; \}/);
  assert.match(css, /\.aufgabe\.fertig \.af-haken::before, \.aufgabe\.abgehakt \.af-haken::before \{ background: var\(--akzent\); box-shadow: none; \}/);
});

test('PWA: sichtbares Glas und Bewegung (v46, zurückhaltender seit v47) – Inhalt unter Kopf und Leiste, Leiste schrumpft, Licht lebt', () => {
  const html = lies('docs/index.html');
  const css = lies('docs/style.css');
  const app = lies('docs/app.js');
  const gesten = lies('docs/gesten.js');
  const hilfen = lies('docs/hilfen.js');
  // Der Inhalt reicht bis an den oberen Rand und läuft unter dem Kopf durch; die Höhe misst app.js
  assert.match(css, /\n\.ansichten \{[^}]*margin-top: calc\(-1 \* var\(--kopf-h\)\);/);
  assert.match(css, /\n\.ansicht \{[^}]*padding: calc\(10px \+ var\(--kopf-h\)\) var\(--rand-r\) calc\(28px \+ var\(--leiste\)\) var\(--rand-l\);[^}]*scroll-padding-top: calc\(30px \+ var\(--kopf-h\)\);\s*scroll-padding-bottom: calc\(12px \+ var\(--leiste\)\);/);
  assert.match(css, /body\.mit-leiste \.kopf, body\.mit-leiste \.update-banner, \.app-kopf \{ position: relative; z-index: 6; \}/);
  assert.match(app, /document\.documentElement\.style\.setProperty\('--kopf-h', h \+ 'px'\);/);
  assert.match(app, /const h = el\('app'\)\.hidden \? 0 : Math\.max\(0, Math\.round\(appKopf\.getBoundingClientRect\(\)\.bottom - seite\.getBoundingClientRect\(\)\.top\)\);/);
  assert.match(app, /\[document\.querySelector\('\.kopf'\), appKopf, el\('update'\)\]\.forEach\(\(e\) => waechter\.observe\(e\)\);/);
  // Leiste: durchsichtiges Glas ohne Abdunkelung darunter; klein erst am Seitenende (seit v48, gerechnet in hilfen.js)
  assert.doesNotMatch(css, /body\.mit-leiste::after/, 'nichts dunkelt den Inhalt unter der Leiste ab');
  assert.match(css, /--glas: rgba\(28, 24, 20, 0\.45\);/, 'Leiste durchsichtig, dunkel und ohne Blaustich (v47, Daves Ton)');
  assert.match(css, /\n\.leiste\.klein \{ width: min\(calc\(100% - 16px - env\(safe-area-inset-left\) - env\(safe-area-inset-right\)\), 292px\); \}/);
  assert.match(css, /\.leiste\.klein button span \{ max-height: 0; opacity: 0; \}/);
  assert.match(css, /\.leiste:has\(button\.gedrueckt\) \.leiste-pille::before \{ transform: scale\(1\.03, 1\.06\);/, 'das Glas schwillt an seinem Platz (eigenes Kind, Codex v46)');
  // Seit v47 zurückhaltend (Mark: Rückmeldung beim Berühren war zu stark): schwacher, kleiner, kurzer Lichtblitz, halbe Energie je Tipp
  const blitzRegel = /\n\.blitz \{([^}]*)\}/.exec(css)[1];
  assert.ok(Number(/rgba\(236, 235, 230, (0\.\d+)\) 0,/.exec(blitzRegel)[1]) <= 0.2, 'Lichtblitz schwach und neutral');
  assert.ok(Number(/width: (\d+)px/.exec(blitzRegel)[1]) <= 240 && Number(/animation: blitz ([\d.]+)s/.exec(blitzRegel)[1]) <= 0.9, 'klein und kurz');
  assert.ok(require('../docs/hilfen.js').BEWEGUNG.TRITT_TIPP <= 0.15, 'ein Tipp lässt das Licht nur leicht aufleuchten');
  assert.doesNotMatch(css, /\.leiste-pille \{[^}]*\bscale:/);
  // Hinter der Leiste wird der Inhalt gedämpft, damit die weiße Beschriftung auch über Weiß lesbar bleibt
  assert.match(css, /\n\.leiste \{[^}]*backdrop-filter: blur\(12px\) saturate\(120%\) brightness\(0\.75\);/);
  // Seit v47 nichts Bläuliches mehr im Glas und im Licht (Mark: wie bei SATE Events, schwärzer): In jeder Glas- und
  // Lichtfarbe ist Blau nie der stärkste Kanal
  let farben = 0;
  for (const m of css.matchAll(/(--glas(?:-blatt|-hinweis)?: |radial-gradient\((?:closest-side|circle), )rgba\((\d+), (\d+), (\d+),/g)) {
    farben++;
    assert.ok(Number(m[4]) <= Number(m[2]) && Number(m[4]) <= Number(m[3]), 'kein Blaustich: ' + m[0]);
  }
  assert.ok(farben >= 7, 'Glas (3), Licht (3) und Lichtblitz gefunden: ' + farben);
  // Auch die deckenden Rückfallfarben (ohne backdrop-filter, „Transparenz reduzieren“) haben keinen Blaustich (Codex v47)
  const rueckfall = css.slice(css.indexOf('@supports not ((-webkit-backdrop-filter'), css.indexOf('@media (prefers-reduced-motion: reduce) {'));
  assert.ok(rueckfall.length > 400);
  for (const m of rueckfall.matchAll(/#([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})([0-9A-Fa-f]{2})\b|rgba\((\d+), (\d+), (\d+),/g)) {
    const [r, g, b] = m[1] ? [m[1], m[2], m[3]].map((x) => parseInt(x, 16)) : [m[4], m[5], m[6]].map(Number);
    assert.ok(b <= r && b <= g, 'Rückfallfarbe ohne Blaustich: ' + m[0]);
  }
  assert.match(css, /--fest: #1A1918;/);
  assert.match(app, /leiste5 = H\.leisteStand\(leiste5, sek\.scrollTop, Math\.max\(0, sek\.scrollHeight - sek\.clientHeight\)\);/, 'klein erst am Seitenende (v48)');
  assert.match(lies('docs/hilfen.js'), /if \(lage >= ende - LEISTE_ENDE_PX\) return \{ klein: true \};\s*if \(lage <= ende - LEISTE_ZURUECK_PX\) return \{ klein: false \};/);
  // Ändert sich die Höhe des Inhalts ohne Scrollen (Laden, Aufklappen, Drehen), wird die Leiste neu bestimmt (Codex v48)
  assert.match(app, /const hoehenWaechter = new window\.ResizeObserver\(\(\) => leisteGroesse\(el\('ansicht-' \+ Z\.ansicht\)\)\);/);
  assert.match(app, /hoehenWaechter\.observe\(sek\);\s*Array\.from\(sek\.children\)\.forEach\(\(kind\) => hoehenWaechter\.observe\(kind\)\);/);
  assert.match(app, /leiste5 = \{ klein: false \};\s*leisteGroesse\(el\('ansicht-' \+ a\)\);\s*if \(typeof S\.lichtFolgen === 'function'\) S\.lichtFolgen\(el\('ansicht-' \+ a\)\.scrollTop\);/, 'neue Ansicht: Leiste nach ihrer Lage, Licht passend');
  assert.match(app, /if \(!ja && typeof S\.lichtFolgen === 'function'\) S\.lichtFolgen\(0\);/, 'abgemeldet: Licht zurück');
  // Die Beschriftung bleibt für Vorleser am Knopf (nur optisch weg), die Reiter bleiben fünf
  assert.strictEqual((html.slice(html.indexOf('<nav id="leiste"'), html.indexOf('</nav>')).match(/<span>[^<]+<\/span>/g) || []).length, 5);
  // Seit v47 wieder ein einfaches Bild: Die wippenden Männchen aus v46 sind weg (Mark: das Verspielte braucht es hier nicht)
  assert.match(html, /<img class="logo" src="bilder\/logo\.png" alt="SATE" width="105" height="24">/);
  assert.doesNotMatch(html + css + gesten + hilfen, /figur|TANZ|TRITT_LOGO|phaseSchritt/, 'nichts mehr vom Tanz der Männchen');
  assert.match(gesten, /tritt\(B\.TRITT_TIPP\);/);
  // Seit v47 kein Neu-laden-Knopf mehr oben rechts (Mark: Runterziehen reicht); Teilen bleibt, Ziehen lädt weiter neu
  assert.doesNotMatch(html + app, /neu-laden/);
  assert.match(html, /<div class="kopf-knoepfe">\s*<!--[^>]*-->\s*<button id="praes-start" type="button" class="praes-start">[\s\S]*?<span>Präsentation starten<\/span>\s*<\/button>\s*<!--[^>]*-->\s*<button id="teilen" type="button" class="rund" aria-label="Stand teilen" hidden>[\s\S]*?<\/button>\s*<\/div>/);
  assert.match(gesten, /if \(H\.gummiband\(x\.dy\) >= ZIEH_SCHWELLE_PX && x\.sek\.scrollTop <= 0 && !ziehLaedt\) laden\(\);/);
  assert.strictEqual((lies('docs/eintragen.js').match(/Bitte die Seite nach unten ziehen, um neu zu laden\./g) || []).length, 2, 'beide Hinweise ohne den Knopf');
  assert.doesNotMatch(lies('docs/eintragen.js') + lies('docs/ansichten.js') + lies('docs/kern.js') + lies('docs/aufgaben.js'), /oben rechts/, 'kein Hinweis mehr auf einen Knopf oben rechts');
  // Bewegung: Energie aus Tippen und Scrollen (hilfen.js), Schleife läuft nur, solange Energie da ist; Listener passiv
  assert.match(gesten, /const B = H\.BEWEGUNG;/);
  assert.match(gesten, /if \(energie <= B\.ENERGIE_RUHE\) return ruhen\(\);/);
  assert.match(gesten, /if \(!\(menge > 0\) \|\| ruhig\(\) \|\| document\.hidden \|\| typeof window\.requestAnimationFrame !== 'function'\) return;/);
  assert.match(gesten, /document\.addEventListener\('scroll', \(ev\) => \{[\s\S]{0,900}\}, \{ capture: true, passive: true \}\);/);
  assert.match(gesten, /while \(blitze\.childElementCount >= 6\) blitze\.firstElementChild\.remove\(\);/, 'Blitze stapeln sich nicht');
  assert.match(gesten, /b\.addEventListener\('animationend', \(\) => b\.remove\(\), \{ once: true \}\);\s*setTimeout\(\(\) => b\.remove\(\), BLITZ_WEG_MS\);/, 'räumt sich auch ohne Animationsende weg');
  // Licht erreicht das volle Aufleuchten (0,62 × 1,6 bleibt unter 1)
  assert.match(css, /opacity: calc\(var\(--o\) \* \(1 \+ var\(--boost\) \* 0\.6\)\);/);
  for (const m of css.matchAll(/\n\.licht-\d \{ --o: ([\d.]+);/g)) assert.ok(Number(m[1]) * 1.6 <= 1, 'Deckkraft läuft nicht in die Grenze');
  assert.match(gesten, /document\.addEventListener\('visibilitychange', \(\) => \{ if \(document\.hidden\) ruhen\(\); \}\);/);
  ['BEWEGUNG', 'scrollTritt', 'energieNach', 'parallaxe', 'leisteStand'].forEach((n) => assert.match(hilfen, new RegExp('\\b' + n + '\\b[,\\s]')));
  // Abschaltbar: bei „Bewegung reduzieren“ steht das Licht, kein Blitz; unter einem offenen Blatt pausiert das Driften
  const ruhe = css.slice(css.indexOf('@media (prefers-reduced-motion: reduce) {'));
  assert.match(ruhe, /\.licht i \{ animation: none; \}\s*\.blitze \{ display: none; \}/);
  assert.match(css, /body:has\(dialog\[open\]\) \.licht i \{ animation-play-state: paused; \}/);
});

test('PWA: entschlackt (v49) – weniger auf einmal: Einzelheiten einen Tipp tiefer, keine Erklärtexte, nichts doppelt', () => {
  const html = lies('docs/index.html');
  const ansichten = lies('docs/ansichten.js');
  // Zahlen: Karte der Auswahl ohne Erklärzeile und ohne „Vorjahr gesamt“, Kennzahlen ohne zweite Zeile; der Vergleich bleibt für Vorleser im Text
  const summe = ansichten.slice(ansichten.indexOf('function summeKarte(v, waehlen) {'), ansichten.indexOf('// Monate: Balkenpaare Vorjahr'));
  assert.ok(summe.length > 1500);
  assert.doesNotMatch(summe, /trend-hinweis', text: vgText|legende-tipp|dash-klein/);
  assert.match(summe, /h\('p', \{ class: 'nur-vorlesen', text: titel \+ ': ' \+ mitEinheit\(sum\[g\], g\) \+ \(vgText \? '\. ' \+ vgText : ''\) \+ '\.' \}\),/);
  assert.match(summe, /dashKachel\('Bestellungen', H\.zahlFormat\(sum\.bestellungen, 0\), '', \[\]\),/);
  // Pro Monat: Vergleich nur als Prozent, ohne Basiswert und ohne „Monat antippen“
  assert.match(ansichten, /function vergleichZelle\(label, p\) \{/);
  assert.doesNotMatch(ansichten, /vg-basis|Monat antippen/);
  // Aufteilung ohne Kopfzeile und Fußnote
  const auft = ansichten.slice(ansichten.indexOf('function aufteilung(v, waehlen) {'), ansichten.indexOf('S.ansichten.verkaeufe = function'));
  assert.doesNotMatch(auft, /zeitraum-text|liste-fuss/);
  // Lager: Titel „Lager“, Liste „Standorte“; Bestand-Karte mit einer Zeile statt Erklärtext; Jahresinventur vor dem Stichtag nur als Hinweis
  assert.match(html, /<h1 class="titel"><strong>Lager<\/strong><\/h1>/);
  assert.match(ansichten, /h\('h2', \{\}, h\('strong', \{ text: 'Standorte' \}\)\), lagerListe\(Z\.daten\), zahlenZeile\('bestand', 'Bestand im Detail'\)\);/);
  assert.doesNotMatch(ansichten, /inventur-schritte|Promo, Eigenverbrauch und Bruch fehlen darin/);
  assert.match(ansichten, /n && gezaehlt < n \? h\('p', \{ class: 'kachel-zusatz', text: gezaehlt \+ ' von ' \+ n \+ \(n === 1 \? ' Lager' : ' Lagern'\) \+ ' gezählt' \}\) : null,/);
  assert.match(ansichten, /if \(!datum && !erledigt\) \{\s*return h\('button', \{ type: 'button', class: 'karte hinweis-karte', onclick: \(\) => inventurStarten\('', null\) \},/);
  // Verlauf: drei Einträge zuerst, der Hinweis auf ältere Zeilen nur, wenn alle gezeigt werden
  assert.match(ansichten, /const VERLAUF_ANFANG = 3;/);
  assert.match(ansichten, /if \(voll && \(alle \|\| liste\.length <= VERLAUF_ANFANG\)\) ziel\.append\(h\('p', \{ class: 'hinweis liste-fuss', text: 'Ältere Einträge stehen im Sheet \(Tab Lager-Log\)\.' \}\)\);/);
  assert.doesNotMatch(ansichten, /Die letzten ' \+ zeigen\.length/);
  // Abfüllungen nur noch im Blatt „Bestand in Zahlen“; in der Ansicht nur, wenn es das Blatt nicht gibt
  assert.match(ansichten, /const zd = zahlenDaten\(\);\s*if \(zd && zahlenVorhanden\(zd\)\.bestand\) return;/);
  assert.match(ansichten, /dashTitel\('Abfüllungen', 'übrig nach First in, First out'\)/);
  // Keine Trennpunkte in den neuen Texten (Mark)
  const neu = ansichten.slice(ansichten.indexOf('function offenHinweis() {'), ansichten.indexOf('// Offene Rechnungen aus Lexware (seit v41) ---'));
  assert.ok(neu.length > 300);
  assert.doesNotMatch(neu, /[·•]/);
});

test('PWA: Marks Rückmeldungen zu v49 (v50) – Jahresinventur führt zu Eintragen, drei Zeilen je Liste, ein Blatt „Alle Zahlen“, schlichtes Plus', () => {
  const ansichten = lies('docs/ansichten.js');
  const css = lies('docs/style.css');
  const app = lies('docs/app.js');
  // Jahresinventur: Start und Lager öffnen „Eintragen“ mit der Art Inventur (ab dem Stichtag mit Datum 31.12.)
  assert.match(ansichten, /class: 'karte hinweis-karte', onclick: \(\) => inventurStarten\('', heute >= stichtag \? stichtag : null\) \},/);
  assert.match(ansichten, /function inventurStarten\(standort, datum\) \{\s*\/\/ [^\n]*\n\s*if \(Z\.schreibt\) return S\.melden\('Es wird gerade gespeichert\. Bitte gleich noch einmal\.'\);\s*if \(!S\.eintragenVorbelegen \|\| !S\.eintragenVorbelegen\('Inventur', standort, datum\)\) return;\s*S\.ansichtZeigen\('eintragen'\);/);
  // Listen: drei Zeilen, der Rest unter „Alle … zeigen“
  assert.match(ansichten, /const TEIL_ANFANG = 3;/);
  assert.match(ansichten, /const KUNDEN_ANFANG = 3;/);
  // Blatt „Alle Zahlen“: Themen als Chips (nur vorhandene), Wechsel an Ort und Stelle, Sätze zur Rechnung zugeklappt
  assert.match(ansichten, /const ZAHLEN_REIHE = \['ueberblick', 'vergleich', 'rohertrag', 'gewinn', 'kosten', 'bestellungen', 'kunden', 'bestand', 'abgaenge', 'rekorde'\];/);
  assert.match(ansichten, /const themen = ZAHLEN_REIHE\.filter\(\(t\) => da\[t\] && seiten\.some\(\(x\) => x\.id === t\)\);/);
  assert.match(ansichten, /'aria-pressed': t === id \? 'true' : 'false', 'data-thema': t, 'aria-label': ZAHLEN_TITEL\[t\], text: ZAHLEN_KURZ\[t\],/);
  assert.match(ansichten, /function themaWechseln\(id, tastatur\) \{[\s\S]{0,300}alt\.replaceWith\(neu\);\s*S\.el\('blatt-inhalt'\)\.scrollTop = 0;/);
  assert.match(ansichten, /function fussEinklappen\(wurzel\) \{\s*const texte = Array\.from\(wurzel\.querySelectorAll\('\.dash-fuss:not\(\.dash-fehlt\)'\)\);\s*if \(!texte\.length\) return;/);
  assert.match(ansichten, /kasten\.hidden = true;[\s\S]{0,700}h\('span', \{ text: 'So wird gerechnet' \}\)/);
  assert.match(ansichten, /fussEinklappen\(dash\);\s*return dash;/);
  // Codex v50: gewählter Chip beim Öffnen im Bild; Fokus nach „Alle … zeigen“ auf der ersten neuen Zeile der jeweiligen Liste;
  // der kleine Titel weicht dem Zeichen zum Aktualisieren; keine Reste der Monats-Pfeile
  assert.match(ansichten, /S\.blattZeigen\('Alle Zahlen', inhalt, [^\n]*\n\s*themaInsBild\(inhalt, 0\);/);
  assert.match(ansichten, /document\.querySelectorAll\('#teil-liste \.zeilen-knopf'\)\[TEIL_ANFANG\]/);
  assert.match(ansichten, /document\.querySelectorAll\('#kunden-liste \.zeilen-knopf'\)\[KUNDEN_ANFANG\]/);
  assert.match(css, /\.kopf:has\(\.ziehen:not\(\[hidden\]\)\) \.kopf-titel \{ opacity: 0; \}/);
  assert.doesNotMatch(ansichten, /svg\.waehle|svg\.nachher|function monateKarte\(v, waehlen\)/);
  assert.doesNotMatch(ansichten, /' Zahlen'\), liste\]|text: 'Mehr' \}\), ' Zahlen'/);
  // Leiste: schmales Plus ohne Kreis und ohne sichtbare Beschriftung, vier breitere Reiter; der Daumen folgt den ungleichen Breiten
  assert.match(css, /--plus: 52px;\s*grid-template-columns: 1fr 1fr var\(--plus\) 1fr 1fr;/);
  assert.match(css, /\.leiste \.reiter-plus \.icon \{ width: 28px; height: 28px; stroke-width: 2\.2; \}/);
  const plusRegeln = css.split('\n').filter((z) => z.startsWith('.leiste .reiter-plus')).join('\n');
  assert.doesNotMatch(plusRegeln, /border-radius|background/, 'kein Kreis mehr um das Plus');
  assert.match(css, /\.leiste \.reiter-plus span \{ position: absolute; width: 1px; height: 1px;/, 'Name nur noch für Vorleser');
  assert.match(css, /left: calc\(4px \+ var\(--reiter\) \* var\(--lw, 0\) \+ var\(--plus\) \* var\(--lp, 0\)\);\s*width: calc\(var\(--reiter\) \* var\(--bw, 1\) \+ var\(--plus\) \* var\(--bp, 0\)\);/);
  assert.match(app, /const lage = H\.pilleLage\(pos\);\s*\['lw', 'lp', 'bw', 'bp'\]\.forEach\(\(n\) => pille\.style\.setProperty\('--' \+ n, lage\[n\]\.toFixed\(3\)\)\);/);
  // Eintragen: jede Art wieder als eigene Kachel im Milchglas der Karten (Mark: sonst nicht klar, dass man sie antippen kann)
  const kachel = /\n\.art-kachel \{([^}]*)\}/.exec(css)[1];
  assert.match(kachel, /background: var\(--karte\);\s*box-shadow: var\(--kante-fein\), inset 0 1px 0 rgba\(255, 255, 255, 0\.07\);/);
  assert.match(css, /\n\.arten \{ display: grid; grid-template-columns: repeat\(2, 1fr\); gap: 8px; \}/);
  // Zeichen beim Runterziehen: ohne Glas-Kreis dahinter, beim Laden ein dünner Bogen statt Ring im Kreis (Mark)
  const zieh = /\n\.ziehen \{([^}]*)\}/.exec(css)[1];
  assert.doesNotMatch(zieh, /background|backdrop-filter|box-shadow|border-radius/);
  // … und es steht in der Mitte des Kopfs statt über der Überschrift; weiter als bis dorthin wandert es nicht
  assert.match(lies('docs/index.html'), /<p id="kopf-titel" class="kopf-titel" aria-hidden="true"><\/p>\s*<!--[^>]*-->\s*<div id="ziehen" class="ziehen" aria-hidden="true" hidden>/);
  assert.match(lies('docs/index.html'), /<div class="ziehen-platz"><\/div>/);
  assert.match(lies('docs/gesten.js'), /Math\.max\(Math\.min\(weg, ZIEH_HALTEN_PX\) \/ 2 - 18, -18\) \+ 'px, 0\)';/);
  assert.match(css, /\.ziehen\.laedt-ring::after \{[^}]*border: 2px solid transparent;\s*border-top-color: var\(--text\);\s*border-right-color: var\(--text\);/);
});

test('PWA: Gewinn für abgeschlossene Jahre aus dem Jahresabschluss (v51) – Karte ohne Monate, Blatt nur Treppe, Lager und Jahre, Jahres-Chips', () => {
  const ansichten = lies('docs/ansichten.js');
  // Zahlen, Wahl „Gewinn“: Karte mit „laut Jahresabschluss“ und ohne „vorläufig“; Monate, Ring und Break-even entfallen (kein gewinnBilder)
  assert.match(ansichten, /const gb = kostenDa && !gw\.nurGuv \? gewinnBilder\(gw\) : null;/);
  assert.match(ansichten, /\(gewinnFertig\(gw\) \? 'laut Jahresabschluss' : gw\.guv \? 'laut Lexware-GuV vom ' \+ H\.datumFormat\(gw\.guv\.stand\) : 'aus den Belegen in Lexware'\)/);
  assert.match(ansichten, /h\('span', \{ text: titel \}\), gewinnFertig\(gw\) \? null : h\('span', \{ class: 'badge', text: 'vorläufig' \}\)\),/);
  // Jahres-Chips unter „Gewinn“: auch Jahre, zu denen die App keine Verkäufe kennt (z. B. 2024)
  assert.match(ansichten, /const gewinnJahre = Array\.from\(new Set\(x\.jahre\.concat\(gwJahre\)\)\)\.sort\(\(p, q\) => q - p\);/);
  assert.match(ansichten, /if \(gewinn && x\.mitKosten && x\.jahr === null && typeof jahr0 === 'number' && gwJahre\.indexOf\(jahr0\) >= 0\) x = Object\.assign\(\{\}, x, \{ jahr: jahr0 \}\);/);
  // Blatt: ohne Bilder und Kosten im Detail; Lager nur mit den drei Zeilen; Hinweis statt „Stand: Lexware-GuV“
  assert.match(ansichten, /const gb = gw\.nurGuv \? null : gewinnBilder\(gw\);\s*const kd = gb \? gb\.kd : null;/);
  assert.match(ansichten, /\]\.concat\(gw\.nurGuv \? \[\] : \[\s*dashTitel\('Wareneinsatz ' \+ gj, 'zur Erklärung'\),/);
  assert.match(ansichten, /lagerBlock\(\),\s*gw\.nurGuv \? null : \[\s*\/\/ [^\n]*\n\s*dashTitel\('Monate ' \+ gj,/);
  assert.match(ansichten, /'Zahlen aus dem Jahresabschluss ' \+ gj \+ '\. Monate und Kategorien gibt es für dieses Jahr nicht\.'/);
});

test('PWA: Kosten als eigenes Thema, Abschnitte zum Aufklappen, Gewinn mit Vorjahr (v52)', () => {
  const ansichten = lies('docs/ansichten.js');
  const css = lies('docs/style.css');
  // Karte „Wohin das Geld geht“ führt ins Blatt, Thema Kosten (dort stehen alle Kategorien, nicht nur „Weitere 9“)
  assert.match(ansichten, /const zuKosten = \(\) => h\('button', \{ type: 'button', class: 'rw-knopf', 'data-zahlen': 'kosten', onclick: \(\) => S\.zahlenZeigen\('kosten', jahr\) \},\s*h\('span', \{ text: 'Alle Kosten' \}\)/);
  assert.match(ansichten, /rohertrag: !!mg, gewinn: !!mg, kosten: !!mg,/);
  // Blatt: jeder Abschnitt klappt auf, offen ist zuerst nur der erste; der Zustand gilt, solange das Blatt offen ist
  assert.match(ansichten, /const offen = schluessel in dashOffen \? dashOffen\[schluessel\] : i === 0;/);
  assert.match(ansichten, /const knopf = h\('button', \{ type: 'button', class: 'dash-auf', 'aria-expanded': offen \? 'true' : 'false', 'aria-controls': kasten\.id, text: titel\.textContent,/);
  assert.match(ansichten, /if \(!kopf \|\| !kopf\.classList\.contains\('dash-kopf'\) \|\| b\.childElementCount < 2\) return;/);
  assert.match(css, /\.dash-klapp \{ border-top: 0\.5px solid var\(--linie\); \}/);
  assert.match(css, /\.dash-auf::after \{ content: ''; position: absolute; inset: 0;/, 'die ganze Zeile ist die Tippfläche');
  assert.match(css, /\.dash-klapp:not\(\.offen\) \.dash-erklaerung \{ display: none; \}/);
  // Gewinn mit dem Betrag des Jahres davor (Start und Zahlen), bewusst ohne Prozent
  assert.match(ansichten, /function gewinnVorjahr\(jahr\) \{\s*const v = typeof jahr === 'number' \? gewinnFuer\(jahr - 1\) : null;/);
  assert.match(ansichten, /: gBis \|\| \(gVorText \? \(gewinnFertig\(gw\) \? '' : 'vorläufig, '\) \+ gVorText : gw\.lager \? 'steuerlich, vorläufig' : 'laut Lexware, ohne Lager'\);/);
  // Codex v52: Vorjahr nur, wenn die GuV das ganze Jahr zeigt; „laut Jahresabschluss“ auch für voll gerechnete Jahre mit spätem GuV-Stand
  assert.match(ansichten, /if \(v\.guv && !gewinnFertig\(v\) && !\(H\.datumGueltig\(v\.guv\.stand\) && v\.guv\.stand >= v\.jahr \+ '-12-31'\)\) return null;/);
  assert.match(ansichten, /return !!gw && \(!!gw\.nurGuv \|\| \(!!gw\.guv && H\.datumGueltig\(gw\.guv\.stand\) && gw\.guv\.stand >= \(gw\.jahr \+ 1\) \+ '-04-01'\)\);/);
  assert.match(ansichten, /\[\], \['Alles netto\.'\]\);/);
  assert.match(lies('docs/hilfen.js'), /const KOSTEN_START_JAHR = 2024;/);
  assert.match(ansichten, /vor !== null && zahlDa\(sg\.gewinn\) \? h\('span', \{ class: 'aw-marge', text: \(jahr - 1\) \+ ': ' \+ H\.euroFormat\(vor\) \}\)/);
  // Seit v53: Das Blatt „Alle Zahlen“ hat immer die volle Höhe, damit es beim Themenwechsel nicht springt (Mark)
  assert.match(css, /\n\.blatt\.gross \{ height: calc\(100% - 44px - env\(safe-area-inset-top\)\); \}/);
  assert.match(lies('docs/kern.js'), /b\.classList\.toggle\('gross', gross === true\);/);
});

test('PWA: breite Bildschirme und Präsentation (v54) – Seitenleiste, zwei Spalten, Folien aus den Zahlen der App', () => {
  const css = lies('docs/style.css');
  const html = lies('docs/index.html');
  const breit = lies('docs/breit.js');
  const praes = lies('docs/praesentation.js');
  // Am Handy ändert sich nichts: Alles Neue fürs Layout steht in einer Regel ab 1000 px, der Knopf ist sonst unsichtbar
  const regel = css.slice(css.indexOf('@media (min-width: 1000px) {'), css.indexOf('/* Präsentation (seit v54'));
  assert.ok(regel.length > 1500);
  assert.match(css, /\n\.praes-start \{ display: none; \}\n@media \(min-width: 1000px\) \{/);
  assert.match(regel, /--rand-l: calc\(var\(--seitenleiste\) \+ var\(--rand-r\)\);\s*--leiste: 0px;/);
  assert.match(regel, /\.leiste-pille \{ top: calc\(92px \+ var\(--lw, 0\) \* 48px\);[^}]*opacity: var\(--bw, 1\); \}/, 'der Daumen markiert die vier Bereiche');
  // Seit v55 steht „Eintragen“ als eigener Knopf unten links, oben nur Start, Zahlen, Kunden, Lager (Mark)
  assert.match(regel, /\.leiste \.reiter-plus, \.leiste\.klein \.reiter-plus \{ grid-row: 7; height: 48px;/);
  // Seitenleiste wie in einer Web-Anwendung: bündig links über die ganze Höhe, Logo oben, „Präsentation starten“ unten
  assert.match(regel, /\.leiste, \.leiste\.klein \{\s*left: 0; right: auto; top: 0; bottom: 0;/);
  assert.match(regel, /\.leiste::before \{ content: ''; background: url\(bilder\/logo\.png\)/);
  // Seit v55 (Mark): „Präsentation starten“ oben rechts im Kopf, kein Knopf zum Neuladen (im Browser lädt man die Seite neu)
  assert.match(regel, /\.praes-start \{ display: inline-flex; align-items: center; gap: 10px; min-height: 40px;/);
  assert.doesNotMatch(html + breit, /aktualisieren-breit/);
  // Pfeil hoch und runter wechseln den Reiter; kein Auto-Update mitten in der Präsentation
  assert.match(lies('docs/app.js'), /const senkrecht = typeof S\.istBreit === 'function' && S\.istBreit\(\);\s*const vor = ev\.key === 'ArrowRight' \|\| \(senkrecht && ev\.key === 'ArrowDown'\);/, 'am Handy bleiben Pfeil hoch und runter frei');
  assert.match(praes, /f\.inert = !da;/);
  assert.match(lies('docs/app.js'), /if \(typeof S\.praesentationBeenden === 'function'\) S\.praesentationBeenden\(\);/);
  assert.match(lies('docs/update.js'), /S\.praesentationLaeuft\(\)\) return true;/);
  // Präsentation: Zahlen zählen hoch, Vergleiche mit den Vorjahren (Flaschen, Umsatz, Gewinn je Jahr), Verlauf als Linie
  assert.match(praes, /function zaehlen\(f\) \{/);
  assert.match(praes, /function gewinnJahre\(d, vorab\) \{/);
  assert.match(praes, /function verlaufFolie\(d\) \{/);
  assert.match(lies('docs/ansichten.js'), /const jv = H\.jahresVergleich\(kan\.werte, a\.heute, jahr\);/, 'Monate aus denselben Werten wie die Jahressumme (Codex v54)');
  assert.match(regel, /\.breit-raster \{ display: grid; grid-template-columns: minmax\(0, 1fr\) minmax\(0, 1fr\);/);
  // Lager (seit v55): zwei Kästen in einer Zeile, die Fußzeile sicher darunter
  assert.match(regel, /#lager-inhalt \{ grid-column: 1; \}\s*\.lager-rechts \{ grid-column: 2; min-width: 0; \}/);
  assert.doesNotMatch(regel, /grid-template-rows: auto auto auto auto 1fr auto/);
  assert.match(html, /<div class="lager-rechts">\s*<h2 id="verlauf-anker">/);
  // Bereiche wechseln am PC direkt wie Tabs (seit v55, Mark), am Handy gleitet es weiter
  assert.match(lies('docs/app.js'), /const sofort = !!\(wie && wie\.sofort\) \|\| ruhig\(\) \|\| \(typeof S\.istBreit === 'function' && S\.istBreit\(\)\);/);
  assert.match(regel, /\.ansichten \{ overflow-x: hidden; scroll-snap-type: none; scroll-behavior: auto; \}/);
  // Unterfenster am PC (seit v55): mittig im Inhaltsbereich als Dialog, ohne Griff; am Handy weiter das Blatt von unten
  assert.match(regel, /\.blatt \{ inset: 0 0 0 var\(--seitenleiste\); margin: auto; width: min\(680px,/);
  assert.match(regel, /\.blatt-kopf::before \{ display: none; \}/);
  // breit.js: ordnet nur im breiten Fenster, Reihenfolge bleibt (erst links, dann rechts), zeichnet beim Wechsel neu
  assert.match(html, /<script src="ansichten\.js"><\/script>\s*<script src="breit\.js"><\/script>\s*<script src="eintragen\.js"><\/script>/);
  assert.match(breit, /const BREIT = '\(min-width: 1000px\)';/);
  assert.match(breit, /if \(S\.istBreit\(\)\) ordnen\(S\.el\(ZIELE\[name\]\), name !== 'kunden'\);/);
  assert.match(breit, /ziel\.append\(h\('div', \{ class: 'breit-raster' \+ \(grenzen\.length === 2 \? ' drei' : ''\) \}, raender\.slice\(0, -1\)\.map\(\(von, i\) => spalte\(t\.teile\.slice\(von, raender\[i \+ 1\]\)\)\)\)\);/);
  // Seit v58: am großen Bildschirm (ab 1840 px) breitere Fläche und drei Spalten, am Laptop unverändert zwei
  assert.match(breit, /const GROSS = '\(min-width: 1840px\)';/);
  assert.match(breit, /const grenzen = schnitte\(hoehen, dreiErlaubt && mqGross && mqGross\.matches \? 3 : 2\);/);
  assert.match(css, /@media \(min-width: 1840px\) \{\s*:root \{ --spalte: min\(1800px, calc\(100vw - var\(--seitenleiste\) - 96px\)\); \}\s*\.breit-raster\.drei \{ grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);/);
  // Präsentation: Zahlen nur aus dem Stand der App, Bedienung mit Tasten, Vollbild, Balken per CSSOM (CSP)
  assert.match(html, /<script src="update\.js"><\/script>\s*<script src="runde\.js"><\/script>\s*<script src="praesentation\.js"><\/script>/);
  assert.match(praes, /const d = S\.jahresZahlen\(jahr\);/);
  assert.match(praes, /if \(ev\.key === 'Escape'\) \{ ev\.preventDefault\(\); beendenFragen\(\); return; \}/);
  assert.match(praes, /e\.style\[hoch \? 'height' : 'width'\] = /);
  assert.doesNotMatch(praes, /\d{3,}\s*€|[·•]/, 'keine festen Beträge, keine Trennpunkte');
  assert.match(lies('docs/ansichten.js'), /S\.jahresZahlen = function \(jahr\) \{/);
  const sw = lies('docs/sw.js');
  assert.match(sw, /'ansichten\.js',\s*'breit\.js',\s*'praesentation\.js',\s*'runde\.js',/);
  // Seit v56 zum Mitraten (Mark): Die Folie steht da, nur die Zahl dieses Jahres ist von Rauch verhüllt; der nächste Klick
  // löst auf, zurück geht es aufgelöst. Keine eigene Frage-Seite.
  assert.match(praes, /const raetsel = \(f\) => \{ if \(f\) f\.dataset\.raetsel = 'ja'; return f; \};/);
  assert.match(praes, /h\('span', \{ class: 'praes-rauch', 'aria-hidden': 'true' \}, h\('i', \{\}\), h\('i', \{\}\), h\('i', \{\}\), h\('i', \{\}\)\)\);/);
  assert.match(praes, /if \(folien\[stelle\]\.classList\.contains\('verdeckt'\)\) gehe\(stelle, false\);\s*else if \(stelle < folien\.length - 1\) gehe\(stelle \+ 1, true\);/);
  assert.match(praes, /function zurueck\(\) \{\s*if \(stelle > 0\) gehe\(stelle - 1, false\);/);
  assert.match(praes, /const wuerfeln = \(\) => ziele\.forEach\(\(e\) => \{ e\.textContent = zahl\(1000 \+ Math\.floor\(Math\.random\(\) \* 9000\)\); \}\);/, 'unter dem Rauch steht nie die echte Zahl');
  assert.strictEqual((praes.match(/^      quiz\(/gm) || []).length, 8, 'Flaschen, Umsatz, bester Monat, Flaschen im Monat, Preis, Kunden, neue Kunden, Gewinn (das Lager steht seit v58 gleich da)');
  // Seit v58 (Mark): Zahl mittig und größer, darunter die Jahre als Säulen (ohne Kacheln, ohne „Was schätzt ihr?“);
  // verhüllt stehen nur die Jahre davor in eigenem Maßstab, die Säule des Jahres wächst bei der Auflösung
  assert.match(praes, /function jahresSaeulen\(liste, jahr, feld, text, titel\) \{/);
  assert.match(praes, /b\.style\.setProperty\('--vor', \(vorHoch > 0 \? \(x\[feld\] \/ vorHoch\) \* 62 : 0\)\.toFixed\(1\) \+ '%'\);/);
  assert.match(css, /\.praes-mitte \.praes-zahl \{ font-size: clamp\(88px, 16vw, 320px\);/);
  assert.match(css, /\.praes-folie\.verdeckt \.praes-jahr-saeule:not\(\.aktuell\) \.praes-jahr-bahn i \{ height: var\(--vor\) !important; transition: none; \}/);
  assert.match(css, /\.praes-folie\.verdeckt \.praes-jahr-saeule\.aktuell \.praes-jahr-bahn i \{ height: 0 !important;/);
  assert.doesNotMatch(praes + css, /praes-kachel|praes-tipp\b|Was schätzt ihr/);
  assert.doesNotMatch(praes + css, /praes-frage/);
  assert.match(css, /\.praes-folie\.verdeckt \.praes-rauch \{ opacity: 1; visibility: visible; transform: none;/);
  assert.match(css, /\.praes-folie\.aktiv\.verdeckt \.geheim \{ opacity: 0; transition: none; \}/);
  // Codex v56: Balkenlängen und Vorlese-Texte verraten die Zahl nicht; eine verlassene Folie bleibt verhüllt
  assert.match(css, /\.praes-folie\.verdeckt \.praes-rang \.praes-wachs \{ transform: scaleX\(0\); transition: none; \}/);
  assert.match(praes, /if \(da\) f\.classList\.toggle\('verdeckt', zu\);/);
  assert.match(praes, /f\.querySelectorAll\('\.praes-zahl, \.geheim, \.praes-rang, \.praes-jahre-bild, \.praes-ratebild, svg'\)/);
  // Seit v57: Kommt ein neuer Stand, während die Präsentation läuft, ziehen die Folien nach (sonst stünde der gespeicherte alte Stand da)
  assert.match(praes, /S\.praesentationAuffrischen = function \(\) \{\s*buehneStand\(\);\s*if \(!wurzel \|\| gezeigt === null\) return;/);
  assert.match(lies('docs/app.js'), /if \(typeof S\.praesentationAuffrischen === 'function'\) S\.praesentationAuffrischen\(\);/);
  assert.match(praes, /if \(u && u\.heute !== H\.heuteBerlin\(\) && typeof S\.laden === 'function'/);
  assert.match(sw, /const VERSION = 'v61';/);
});

test('PWA: Tipprunde zur Präsentation (v59) – Gäste sehen keine Zahlen, nur das Tipp-Feld; die Runde endet mit der Präsentation', () => {
  const runde = lies('docs/runde.js');
  const praes = lies('docs/praesentation.js');
  const app = lies('docs/app.js');
  const css = lies('docs/style.css');
  // App: Antwort mit `gesperrt` (Übersicht und Anmeldung) schaltet in den Modus, Abmelden vergisst die Runde
  assert.match(app, /if \(e\.art === 'ok' && e\.daten\.gesperrt === true && S\.runde\) \{[\s\S]*?S\.runde\.gesperrt\(e\.daten\);\s*return;/);
  assert.match(app, /if \(e\.daten\.gesperrt === true && S\.runde\) \{[\s\S]*?S\.runde\.gesperrt\(e\.daten\);/);
  assert.match(app, /if \(S\.runde\) S\.runde\.vergessen\(\);/);
  // Modus der Gäste: gespeicherten und geladenen Stand löschen, App dahinter nicht bedienbar, danach frisch laden
  assert.match(runde, /if \(S\.speicher\.lesen\(K\.daten\)\) S\.speicher\.loeschen\(K\.daten\);/);
  assert.match(runde, /Z\.daten = null;\s*Z\.verlauf = null;/);
  assert.match(runde, /S\.el\('app'\)\.inert = true;\s*S\.el\('leiste'\)\.inert = true;/);
  assert.match(runde, /if \(Z\.code && typeof S\.laden === 'function'\) S\.laden\(\);/);
  // Abruf: selten ohne Runde, alle paar Sekunden während einer; nie im Hintergrund, nie ohne Code
  assert.match(runde, /const RUHE_MS = 30000;/);
  assert.match(runde, /const RUNDE_MS = 2500;/);
  assert.match(runde, /await senden\('rundeStand', leitet\(\) && praesLaeuft\(\) \? \{ puls: true \} : \{\}\);/, 'Lebenszeichen nur vom Gerät mit der Präsentation');
  assert.match(runde, /if \(!Z\.code \|\| document\.hidden \|\| navigator\.onLine === false\) return planen\(abstand\(\)\);/);
  // Eine ältere Antwort überschreibt keine neuere; Befehle der Leitung laufen der Reihe nach
  assert.match(runde, /if \(nr < gilt\) return;/);
  // Die Mitte wird nur bei Änderung neu gebaut (sonst verschwände die Eingabe beim nächsten Abruf)
  assert.match(runde, /if \(neu !== bild\) \{/);
  assert.match(runde, /inputmode: 'numeric'/);
  // Seite schließen beendet die eigene Runde ohne Warten; der Code steht nur im Body
  assert.match(runde, /keepalive: true/);
  assert.match(runde, /window\.addEventListener\('pagehide', \(\) => \{ if \(praesLaeuft\(\)\) S\.runde\.beendenBeimSchliessen\(\); \}\);/);
  assert.doesNotMatch(runde, /[·•]/, 'keine Trennpunkte');
  // Präsentation: Start nur per Knopf, die Lösungen kommen aus den gebauten Folien, Ende mit der Präsentation
  assert.match(praes, /const e = await S\.runde\.starten\('Jahresrückblick ' \+ gezeigt, fragen\);/);
  assert.match(praes, /const frage = \{ id: id, titel: titel, einheit: einheit \|\| '', vorzeichen: !!vorzeichen, loesung: Math\.round\(loesung\) \};/);
  // Seit v60 (Mark): bester Monat zum Antippen (vor seinen Flaschen), Preis pro Flasche in Cent, neue Kunden
  assert.match(praes, /quiz\(bm \? rateMonatFolie\(d, bm, getippt\('monat'\)\) : null, 'monat', 'Welcher Monat war der beste\?', '', bm \? bm\.index : 0, false, bm \? bm\.namen : null, bm \? bm\.punkte : null\),\s*quiz\(bm \? folie\('praes-monatflaschen praes-mitte'/);
  // Seit v61 (Mark: ganz oder gar nicht war „zu extrem“): Punkte je Monat nach seinen Flaschen, nur der beste hat 100
  assert.match(praes, /const punkte = werte\.map\(\(w\) => \(w === top \? 100 : Math\.max\(0, Math\.min\(99, Math\.round\(\(w \/ top\) \* 100\)\)\)\)\);/);
  // Seit v61 (Mark: „den Gewinner mehr hervorheben … Pokal oder Tröten-Smiley“): Sieger-Folie mit Pokal und Konfetti;
  // die Handys sehen Bestenliste und Sieger erst, wenn die Folie sie zeigt (Finale)
  assert.match(praes, /mitRunde \? folie\('praes-sieger', h\('p', \{ class: 'praes-pokal', 'aria-hidden': 'true', text: '🏆' \}\),/);
  assert.match(praes, /\(f\.classList\.contains\('praes-bestenliste'\) \|\| f\.classList\.contains\('praes-sieger'\)\) && !rundeStand\(\)\.finale\) \{\s*p = S\.runde\.finale\(\);/);
  assert.match(praes, /if \(ruhig\(\)\) \{ e\.replaceChildren\(\); return; \}/, 'kein Konfetti bei „Bewegung reduzieren“');
  assert.match(runde, /if \(r\.finale\) return finale\(r\);/);
  // Bühne (v61, Mark teilt den Laptop-Bildschirm): mit #praesentation steht statt der App nur ein Startbildschirm ohne Zahlen;
  // die Klasse sitzt, bevor etwas gezeichnet wird (Skript im Kopf), die App darunter ist unsichtbar
  assert.match(lies('docs/index.html'), /<link rel="stylesheet" href="style\.css">\s*<!--[^>]*-->\s*<script src="buehne\.js"><\/script>\s*<\/head>/);
  assert.match(lies('docs/buehne.js'), /if \(window\.location\.hash === '#praesentation'\) document\.documentElement\.classList\.add\('buehne'\);/);
  assert.match(lies('docs/buehne.js'), /window\.addEventListener\('hashchange', function \(\) \{\s*if \(window\.location\.hash === '#praesentation' && !document\.documentElement\.classList\.contains\('buehne'\)\) window\.location\.reload\(\);/);
  assert.match(css, /html\.buehne body\.mit-leiste \.seite, html\.buehne body\.mit-leiste \.leiste \{ visibility: hidden; \}/);
  assert.match(praes, /if \(document\.documentElement\.classList\.contains\('buehne'\)\) \{/);
  // Ausweg (Codex v61): Wer die Runde gestartet hat, kann sie auch als Gast beenden (Laptop neu geladen), erst beim zweiten Tippen
  assert.match(runde, /wurzel\.querySelector\('\.runde-ende'\)\.hidden = r\.leiter !== Z\.name;/);
  assert.match(runde, /knopf\.textContent = 'Wirklich beenden\? Noch einmal tippen';/);
  // Seit v61 leitet das Gerät, nicht der Name: Der Schlüssel entsteht beim Start und geht bei jeder Anfrage mit; so rät
  // am eigenen Handy mit, wer präsentiert
  assert.match(runde, /starten: \(titel, fragen\) => \{ schluessel = S\.neueAnfrageId\(\); return befehl\('rundeStarten', \{ titel: titel, fragen: fragen \}\); \},/);
  assert.match(lies('docs/kern.js'), /typeof S\.rundeSchluessel === 'function' && S\.rundeSchluessel\(\) \? \{ rundeSchluessel: S\.rundeSchluessel\(\) \} : \{\},/);
  assert.doesNotMatch(runde, /localStorage|S\.speicher\.schreiben/, 'der Schlüssel bleibt im Speicher der Seite');
  assert.match(runde, /finale: \(\) => befehl\('rundeFinale', \{ runde: stand \? stand\.id : '' \}\),/);
  assert.match(css, /\.praes-bestenliste \.praes-reihe\.sieger \.praes-name::after \{ content: ' 🏆'; \}/);
  // Gleichstand zweier Monate: beide zählen als richtig (Codex v60)
  assert.match(praes, /const auch = werte\.map\(\(w, i\) => \(w === top && i !== index \? i : -1\)\)\.filter\(\(i\) => i >= 0\);/);
  assert.match(praes, /const preis = su && istZahl\(su\.proFlasche\) && su\.proFlasche > 0 \? Math\.round\(su\.proFlasche \* 100\) : null;/);
  assert.match(praes, /quiz\(v \? folie\('praes-neuzahl praes-mitte', label\('Neue Kunden ' \+ d\.jahr\), gross\(neue\.length\)/);
  // Verhüllt verrät die Monats-Folie nichts: alle Säulen gleich hoch und grau, das Wort wechselt zufällig
  assert.match(css, /\.praes-folie\.verdeckt \.praes-ratebild \.praes-wachs\.hoch \{ height: 55% !important;/);
  assert.match(css, /\.praes-folie\.verdeckt \.praes-ratebild \.praes-saeule\.beste \.praes-paar i \{ background: rgba\(255, 255, 255, 0\.34\); transition: none; \}/);
  assert.match(praes, /const wechseln = \(\) => \{ wort\.textContent = wahl\[Math\.floor\(Math\.random\(\) \* wahl\.length\)\] \|\| ''; \};/);
  // Handy: Auswahl zum Antippen, gesendet wird die Nummer der Option
  assert.match(runde, /function wahlFeld\(f\) \{/);
  // Frage in Cent: eindeutig (Mark), der Titel sagt Cent, unter dem Feld steht beim Tippen der Betrag in Euro
  assert.match(runde, /if \(cent\) cent\.textContent = z === null \? 'Bitte in Cent eingeben: 150 steht für 1,50 €' : zahl\(z\) \+ ' Cent sind ' \+ H\.zahlFormat\(z \/ 100, 2\) \+ ' €';/);
  assert.match(praes, /label\('Cent pro Flasche im Schnitt ' \+ d\.jahr\), gross\(preis, 'Cent'\)/);
  assert.match(runde, /if \(wahl !== null\) tippSenden\(f, null, false, wahl\);/);
  assert.match(praes, /if \(S\.runde\) \{ S\.runde\.hoeren\(null\); if \(eigene && leitet\(\)\) S\.runde\.beenden\(\); \}/);
  assert.match(praes, /if \(leitet\(\) && !eigene && !startet\) \{ S\.runde\.beenden\(\); return; \}/, 'eine alte eigene Runde wird beendet');
  // verhüllt = offen für Tipps, aufgedeckt = aufgelöst; eine aufgelöste Frage wird nicht wieder verhüllt
  assert.match(praes, /if \(f\.classList\.contains\('verdeckt'\)\) \{ if \(!q \|\| q\.zustand !== 'offen' \|\| !dran\) p = S\.runde\.frage\(id\); \}/);
  assert.match(praes, /if \(mitRunde && f\.dataset\.frage && !zu && aufzuloesen\.indexOf\(f\.dataset\.frage\) < 0\) aufzuloesen\.push\(f\.dataset\.frage\);/);
  assert.match(praes, /if \(aufzuloesen\.length\) p = S\.runde\.aufloesen\(aufzuloesen\[0\]\);/, 'aufgelöst wird auch, wenn schon weitergeblättert ist');
  // Nach einem Fehler kein sofortiger neuer Versuch (ohne Netz liefe sonst eine Schleife), erst mit dem nächsten Abruf
  assert.match(praes, /p\.then\(\(e\) => \{ befehle = Math\.max\(0, befehle - 1\); if \(e && e\.ok\) rundeAbgleichen\(\); \}, \(\) => \{ befehle = Math\.max\(0, befehle - 1\); \}\);/);
  // Die Runde wertet nach den Zahlen, aus denen die Folien beim Start gebaut waren
  assert.match(praes, /const d = an && gebaut \? gebaut : S\.jahresZahlen\(gezeigt\);/);
  // Befehle gehen mit dem Code von jetzt hinaus (Abmelden beendet die eigene Runde noch)
  assert.match(runde, /const code = Z\.code;\s*const sitzung = Z\.sitzung;\s*if \(!code\) return Promise\.resolve\(\{ ok: false, meldung: '', runde: null \}\);/);
  assert.match(runde, /if \(sitzung !== Z\.sitzung && aktion !== 'rundeBeenden'\) return \{ ok: false, meldung: '', runde: null \};\s*const e = await senden\(aktion, daten, code, sitzung\);/);
  assert.match(runde, /if \(aktion === 'rundeStarten' && e\.ok && e\.runde && sitzung !== Z\.sitzung\) await senden\('rundeBeenden', \{ runde: e\.runde\.id \}, code, sitzung\);/);
  // Antwort zu einer früheren Anmeldung: nichts übernehmen, auch kein „Code ungültig“
  assert.match(runde, /if \(meine !== Z\.sitzung\) return \{ ok: e\.art === 'ok', meldung: '', runde: e\.art === 'ok' \? e\.daten\.runde \|\| null : null \};\s*if \(e\.art === 'ok'\)/);
  // Codex v59: Der Abgleich läuft nach jedem Folienwechsel und jedem Abruf, immer nur ein Befehl unterwegs
  assert.match(praes, /if \(!wurzel \|\| !mitRunde \|\| !leitet\(\) \|\| befehle > 0\) return;/);
  assert.match(praes, /rundeZeichnen\(\);\s*rundeAbgleichen\(\);\s*\}/);
  // Start, der nach dem Schließen ankommt, wird wieder beendet; mit Runde bleiben Jahr und Zahlen der Folien stehen
  assert.match(praes, /if \(nr !== startNr \|\| !wurzel\) \{ if \(e\.ok && e\.runde\) S\.runde\.beenden\(e\.runde\.id\); return; \}/);
  assert.match(praes, /if \(startet \|\| mitRunde\) return false;/);
  assert.match(praes, /if \(mitRunde \|\| startet\) return;\s*const d = S\.jahresZahlen\(gezeigt\);/);
  // Befehle und Tipps nennen die Runde; im Modus der Gäste wird nichts übernommen oder gespeichert
  assert.match(runde, /frage: \(id\) => befehl\('rundeFrage', \{ runde: stand \? stand\.id : '', frage: id \}\),/);
  assert.match(runde, /await senden\('rundeTipp', \{ runde: stand \? stand\.id : '', frage: frage\.id, tipp: tipp \}\);/);
  assert.match(app, /if \(S\.runde && S\.runde\.istGast\(\)\) return true;/);
  assert.match(app, /if \(S\.runde && S\.runde\.istGast\(\)\) \{ Z\.verlaufLaedt = false; return; \}/);
  // Ein Tipp, der nicht ankam, bleibt im Feld stehen
  assert.match(runde, /entwurf = typeof wahl === 'number' \? \{ frage: frage\.id, wahl: wahl \} : \{ frage: frage\.id, text: feld\.value, minus: minus \};/);
  assert.match(praes, /const zu = da && !!verhuellt && f\.dataset\.raetsel === 'ja' && !schonAuf;/);
  assert.match(praes, /\|\| aufzuloesen\.indexOf\(f\.dataset\.frage\) >= 0\);/, 'was schon zu sehen war, wird nicht wieder verhüllt');
  // Ein versehentliches Esc kostet die Runde nicht
  assert.match(praes, /if \(mitRunde\) \{ delete wurzel\.dataset\.vollbild; return; \}/);
  assert.match(praes, /if \(!mitRunde \|\| endeBereit\) return beenden\(\);/);
  // Mit laufender Runde keine Jahreswahl (die Lösungen stehen fest)
  assert.match(praes, /const jahrWahl = d\.jahre\.length > 1 && !mitRunde \? h\(/);
  // Gestaltung: Modus über der App, unter der Präsentation; wer getippt hat, steht nur verhüllt da
  assert.match(css, /\.runde \{ position: fixed; inset: 0; z-index: 280;/);
  assert.match(css, /\.praes-folie:not\(\.verdeckt\) \.praes-getippt \{ display: none; \}/);
  // Neue Folien (v59): Ape-Einsätze, Kundenzahl, neue Kunden, alles aus dem Stand der App
  assert.match(lies('docs/ansichten.js'), /const KANAL_APE = 'Ape';/);
  assert.match(praes, /ape \? folie\('praes-ape', label\('Mit der Ape unterwegs ' \+ d\.jahr\),/);
  assert.match(praes, /neue\.length \? folie\('praes-neu', label\('Neu dabei ' \+ d\.jahr\),/);
});

test('PWA: Mitteilungen bei neuen Aufgaben (v44) – einschalten nur per Tipp, Empfang im Service Worker, Gerät folgt dem Zugangscode', () => {
  const sw = lies('docs/sw.js');
  const auf = lies('docs/aufgaben.js');
  const app = lies('docs/app.js');
  // Empfang: Die Mitteilung kommt ohne Inhalt, der Text steht fest; auf jede Mitteilung folgt eine Anzeige (iOS verlangt das)
  assert.match(sw, /self\.addEventListener\('push', \(ev\) => \{\s*ev\.waitUntil\(self\.registration\.showNotification\('SATE', \{\s*body: 'Neue Aufgabe für dich',/);
  // Tipp auf die Mitteilung: offene App nach vorn und Bescheid geben, sonst mit dem Start öffnen
  assert.match(sw, /self\.addEventListener\('notificationclick', \(ev\) => \{\s*ev\.notification\.close\(\);/);
  assert.match(sw, /const oeffnen = \(\) => self\.clients\.openWindow\('\.\/#aufgaben'\);/);
  assert.match(sw, /const offen = fenster\.find\(\(f\) => typeof f\.url === 'string' && f\.url\.indexOf\(bereich\) === 0 && typeof f\.focus === 'function'\);\s*if \(!offen\) return oeffnen\(\);\s*offen\.postMessage\('aufgaben'\);\s*return offen\.focus\(\)\.catch\(oeffnen\);/,
    'nur Fenster dieser App; scheitert der Fokus, wird die App geöffnet (Codex v44)');
  assert.match(auf, /if \(ev\.data !== 'aufgaben' \|\| !Z\.code\) return;/);
  assert.match(auf, /if \(window\.location\.hash === '#aufgaben'\) \{\s*S\.speicher\.schreiben\(S\.SCHLUESSEL\.ansicht, 'uebersicht'\);/);
  // Einschalten: die Erlaubnis ist das Erste nach dem Tipp (iOS fragt sonst nicht), dann beim Browser anmelden und der
  // Schnittstelle melden; lehnt sie ab, wird beim Browser wieder abgemeldet
  const ein = auf.slice(auf.indexOf('S.pushEinschalten = async function'), auf.indexOf('S.pushAusschalten = async function'));
  assert.ok(ein.indexOf('await ') === ein.indexOf('await window.Notification.requestPermission()'), 'kein anderes await vor der Erlaubnis');
  assert.match(ein, /reg\.pushManager\.subscribe\(\{ userVisibleOnly: true, applicationServerKey: Uint8Array\.from\(bytes\) \}\);/);
  assert.match(ein, /const e = await S\.anfrage\('pushAnmelden', aboDaten\(abo\), code\);/, 'mit dem Code vom Beginn des Vorgangs');
  assert.match(ein, /if \(e\.art !== 'ok'\) \{[\s\S]{0,200}await abo\.unsubscribe\(\)\.catch\(\(\) => \{\}\);/);
  // Der Stand kommt aus hilfen.js; ohne Schlüssel der Schnittstelle zeigt die App nichts davon
  assert.match(auf, /const pushStand = \(\) => H\.pushStand\(\{ server: !!pushServer\(\), kann: pushKann\(\), erlaubnis: pushErlaubnis\(\), stoerung: P\.stoerung, abo: pushBestaetigt\(\) \}\);/);
  assert.match(auf, /if \(P\.abo === undefined \|\| pushStand\(\) !== 'moeglich' \|\| S\.speicher\.lesen\(S\.SCHLUESSEL\.pushSpaeter\)\) return null;/);
  // Das Gerät folgt dem Zugangscode: Die App meldet es der Schnittstelle, solange die es für diese Person nicht kennt;
  // jeder Vorgang gilt nur für die Anmeldung, in der er begann; beim Abmelden endet die Anmeldung beim Browser sofort
  // (die Abläufe selbst prüft test/push-app.test.js)
  assert.match(auf, /const pushGilt = \(lauf, code\) => lauf === P\.lauf && !!code && code === Z\.code;/);
  assert.match(auf, /const e = await S\.anfrage\('pushAnmelden', aboDaten\(P\.abo\), code\);\s*if \(!pushGilt\(lauf, code\)\) return;\s*pushUebernehmen\(e\);/);
  assert.match(app, /if \(typeof S\.pushAustragen === 'function'\) S\.pushAustragen\(\);\s*const geloescht = vergessen\(\);/);
  assert.match(auf, /S\.pushAustragen = function \(\) \{ pushBeenden\(Z\.code\); \};/);
  assert.match(auf, /return abo\.unsubscribe\(\)\.catch\(\(\) => \{\}\)\.then\(\(\) => \(code \? S\.anfrage\('pushAbmelden', \{ endpoint: endpoint \}, code\) : null\)\);/,
    'erst beim Browser beenden (geht ohne Netz), dann austragen');
  // Ein offenes Formular für eine Aufgabe bleibt stehen, wenn jemand auf eine Mitteilung tippt (Codex v44)
  assert.match(auf, /const entwurf = !!\(blatt && blatt\.open && S\.el\('blatt-inhalt'\)\.querySelector\('\[data-blatt="aufgabe"\]'\)\);\s*if \(!entwurf\) \{/);
  // Nach dem Anlegen steht da, dass die Person eine Mitteilung bekommt (nur wenn die Schnittstelle wirklich gesendet hat)
  assert.match(auf, /e\.daten && e\.daten\.benachrichtigt > 0 && p\.daten\.fuer !== Z\.name \? \[p\.daten\.fuer \+ ' bekommt eine Mitteilung aufs Handy\.'\] : null;/);
  // Die Adresse des Geräts steht nie im Gerätespeicher (der öffentliche Schlüssel kommt mit der Übersicht, das ist so gewollt); keine Trennpunkte (Mark)
  assert.doesNotMatch(auf, /speicher\.schreiben\([^)]*endpoint/);
  assert.doesNotMatch(sw.slice(sw.indexOf("addEventListener('push'")), /[·•]/);
});

test('PWA: Gewinn vorläufig (v38) – Zeile auf dem Start, Thema „Gewinn und Kosten“ (seit v43 unter der Wahl Gewinn in den Zahlen), Lexware-Kosten nur gelesen', () => {
  const css = lies('docs/style.css');
  const ansichten = lies('docs/ansichten.js');
  const hilfen = lies('docs/hilfen.js');
  // Gerechnet in hilfen.js aus dem, was die App schon hat (Rohertrag-Kosten je Zeile, Abgänge je Monat) und uebersicht.kosten
  assert.match(ansichten, /return H\.gewinnRechnen\(a\.zeilen, zd\.mehr\.marge, u\.kosten, u\.abfuellungen, a\.heute, jahr, extra\);/);
  assert.match(hilfen, /wegJeMonat: !bekannt \? null : /);
  // Start: Zeile „Gewinn“ nur mit Kosten für das gezeigte Jahr, sie öffnet seit v43 die Zahlen mit der Wahl Gewinn und diesem Jahr
  assert.match(ansichten, /const gs = gw && !gw\.hinweis && gw\.jahr === jv\.jahr && !\(gw\.ohneEinnahmen && !gw\.guv\) \? gw\.summe : null;/);
  assert.match(ansichten, /gs \? jahrZeile\(\{ schluessel: 'gewinn', titel: 'Gewinn', zahl: zahlDa\(gs\.gewinn\) \? gs\.gewinn : null, einheit: '€', minus: gs\.gewinn < 0,/);
  assert.match(ansichten, /bild: zahlDa\(gs\.gewinn\) \? gewinnSpark\(gw\) : null, beiTipp: zuV\('gewinn'\),/);
  // seit v39: „unvollständig“ bei unlesbaren Zeilen im Tab, „bis …“, wenn Lexware das Jahr nur zum Teil abdeckt;
  // seit v42 laut Lexware mit bzw. ohne Lager, die Zeile steht vor dem Umsatz
  assert.match(ansichten, /const gKlein = !gs \? '' : !zahlDa\(gs\.gewinn\) \? 'Herstellkosten fehlen' : gw\.fehler \|\| gw\.fehlerEinnahmen \? 'unvollständig'\s*: gBis \|\| \(gVorText \? \(gewinnFertig\(gw\) \? '' : 'vorläufig, '\) \+ gVorText : gw\.lager \? 'steuerlich, vorläufig' : 'laut Lexware, ohne Lager'\);/);
  assert.match(ansichten, /const zeilen = \[\s*\/\/ [^\n]*\n\s*gs \? jahrZeile\(\{ schluessel: 'gewinn',[\s\S]{0,1400}\}\) : null,\s*jahrZeile\(\{ schluessel: 'umsatz',/);
  assert.doesNotMatch(ansichten, /gewinnKachel/);
  assert.match(css, /\.jz-wert\.minus \{ color: var\(--rot\); \}/, 'ein Verlust steht rot da');
  // Blatt: Treppe, Kategorien, Vergleich, Monate; die Hinweise zu Grenzen und Stand stehen sichtbar da
  assert.match(ansichten, /gewinn: 'Gewinn laut Lexware', kosten: 'Kosten im Detail'/);
  assert.match(ansichten, /'Wie GuV in Lexware plus Lagerveränderung\. Buchungen ohne Beleg fehlen\.'/);
  assert.match(ansichten, /'\. Wie GuV in Lexware plus Lagerveränderung\. Buchungen ohne Beleg fehlen' \+ \(gw\.guv \? ' nur in den Monaten\.' : '\.'\)/);
  assert.match(ansichten, /'Stand: Lexware-GuV vom ' \+ H\.datumFormat\(gw\.guv\.stand\)/);
  assert.match(ansichten, /'Stand: Lexware, täglich, aus Belegen, ohne Buchungen ohne Beleg'/);
  // seit v40: Wareneinkauf je Kategorie mit Summe; seit v42 zählt Ware laut Lexware im Gewinn, die Abfüllungen nur zum Vergleich
  assert.match(ansichten, /zellen: \['Wareneinkauf', eur\(gw\.wareLexware\), klein\(''\)\]/);
  assert.match(ansichten, /dashTitel\('Wareneinkauf und Abfüllungen', 'zum Vergleich'\)/);
  // seit v42 die Treppe laut Lexware: Einnahmen, Ware/Material, sonstige Kosten, Lagerabnahme, Gewinn
  ["nameMit('Einnahmen', 'Lexware')", "nameMit('Ware/Material', 'Lexware')", "nameMit('Sonstige Kosten', 'Lexware')", "nameMit(lagerName(sg.lager))"]
    .forEach((x) => assert.ok(ansichten.indexOf('zellen: [' + x) >= 0, x));
  // Ohne Kosten aus Lexware kein Gewinn, nur der Hinweis
  assert.match(hilfen, /hinweis: 'Noch keine Kosten aus Lexware\./);
  // Keine Trennpunkte zwischen Wörtern (Mark)
  const neu = ansichten.slice(ansichten.indexOf('// Gewinn und Kosten (seit v38'), ansichten.indexOf('// Preise und Bestellungen'));
  assert.ok(neu.length > 1000);
  assert.doesNotMatch(neu + hilfen.slice(hilfen.indexOf('function gewinnRechnen')), /[·•]/);
  // Schnittstelle: Tab nur lesen, fehlt er, ist es null
  const api = lies('api/src/Api.js');
  assert.match(api, /const kosten = ss\.getSheetByName\(LEXWARE_KOSTEN_TAB\);/);
  assert.match(api, /lexwareKosten: kosten \? kosten\.getDataRange\(\)\.getValues\(\) : null,/);
  assert.match(lies('api/src/Konfig.js'), /const LEXWARE_KOSTEN_TAB = 'Lexware-Kosten';/);
});

test('PWA: offene Rechnungen aus Lexware (v41) – Zeile auf dem Start, Zeile unter der Wahl Gewinn (v43), Blatt, Kunden-Blatt, Hinweis in der Kundenliste', () => {
  const css = lies('docs/style.css');
  const ansichten = lies('docs/ansichten.js');
  const hilfen = lies('docs/hilfen.js');
  // Start (seit v49 ein Hinweis, nur wenn etwas überfällig ist) und Zahlen (Wahl Gewinn: sobald etwas offen ist); antippen öffnet das
  // Blatt, danach zurück auf die Stelle, von der es kam
  assert.match(ansichten, /function offenHinweis\(\) \{\s*const fd = forderungen\(\);\s*if \(!fd \|\| !\(fd\.ueberfaellig > 0\)\) return null;/);
  assert.match(ansichten, /class: 'karte hinweis-karte', 'data-start': 'offen', onclick: \(\) => S\.offeneZeigen\(\),/);
  assert.match(css, /\.hinweis-symbol\.warn \{ color: var\(--rot\); \}/);
  assert.match(ansichten, /if \(!fd \|\| !\(fd\.offen > 0 \|\| fd\.ueberfaellig > 0\)\) return null;/);
  assert.match(ansichten, /class: 'karte offen-karte', 'data-offen': 'zahlen', onclick: \(\) => S\.offeneZeigen\(\),/);
  assert.match(ansichten, /S\.blattZeigen\('Offene Rechnungen', \[/);
  assert.match(ansichten, /\], \(\) => document\.querySelector\(Z\.ansicht === 'verkaeufe' \? '#app \[data-offen="zahlen"\]' : Z\.ansicht === 'kunden' \? '#app \[data-offen="kunden"\]' : '#app \[data-start="offen"\]'\)\);/);
  // Seit v49 führt unter der Kundenliste immer eine Zeile zum Blatt, sobald etwas offen ist (auch ohne Verzug und ohne die Wahl „Gewinn“, Codex v49)
  assert.match(ansichten, /function offenZeile\(\) \{\s*const fd = forderungen\(\);\s*if \(!fd \|\| !\(fd\.offen > 0 \|\| fd\.ueberfaellig > 0\)\) return null;/);
  assert.match(ansichten, /const darunter = offen \? h\('div', \{ class: 'karte liste-karte zahlen-liste' \}, h\('ul', \{ class: 'liste', role: 'list' \}, offen\)\) : null;/);
  // Kunden: Abschnitt im Kunden-Blatt vor den letzten Bestellungen, rotes „überfällig“ in der Liste
  assert.match(ansichten, /offenKunde\(schluessel\),\s*h\('p', \{ class: 'blatt-titel-klein', text: 'Letzte Bestellungen' \}\),/);
  assert.match(ansichten, /ueber \? h\('span', \{ class: 'badge badge-ueber', text: 'überfällig' \}\) : null/);
  assert.match(css, /\.badge\.badge-ueber \{ background: var\(--rot-weich\); color: var\(--rot\); \}/);
  // Gerechnet in hilfen.js, keine Trennpunkte zwischen Wörtern (Mark)
  const neu = ansichten.slice(ansichten.indexOf('// Offene Rechnungen aus Lexware (seit v41)'), ansichten.indexOf('/** Eine Zeile „Zuletzt passiert“'));
  assert.ok(neu.length > 1000);
  const neuH = hilfen.slice(hilfen.indexOf('// Offene Rechnungen aus Lexware (seit v41) ---'), hilfen.indexOf('function zehntel('));
  assert.ok(neuH.length > 1000);
  assert.doesNotMatch(neu + neuH, /[·•]/);
  // Schnittstelle: Tab nur lesen, fehlt er, ist es null
  const api = lies('api/src/Api.js');
  assert.match(api, /const rechnungen = ss\.getSheetByName\(LEXWARE_RECHNUNGEN_TAB\);/);
  assert.match(api, /lexwareRechnungen: rechnungen \? rechnungen\.getDataRange\(\)\.getValues\(\) : null,/);
  assert.match(lies('api/src/Konfig.js'), /const LEXWARE_RECHNUNGEN_TAB = 'Lexware-Rechnungen';/);
});

test('PWA: Gewinn und Kosten als Dashboard (v40) – Monatsbild, Fixkosten und Break-even, Ring, Lieferanten, Wareneinkauf, eingebettet', () => {
  const css = lies('docs/style.css');
  const ansichten = lies('docs/ansichten.js');
  const hilfen = lies('docs/hilfen.js');
  // Gerechnet in hilfen.js aus dem Gewinn des Blatts, gezeichnet als eigenes SVG (keine fremden Bibliotheken)
  assert.match(ansichten, /const kd = H\.kostenRechnen\(gw, a\.zeilen, u\.kosten, a\.heute\);/);
  ['function gewinnDiagramm(gw)', 'function ringDiagramm(teile, mitte, unter)', 'function breakEvenBalken(be)', 'function vergleichBalken(paare)', 'function gewinnSpark(gw)']
    .forEach((f) => assert.ok(ansichten.includes(f), f));
  assert.doesNotMatch(lies('docs/index.html'), /chart|d3|cdn/i);
  // Auf dem Start nur die feine Linie in der Kachel. Seit v52 stehen die Kosten im Blatt als eigenes Thema hinter „Gewinn“
  // (Mark: die Kosten gingen im Blatt unter): Kategorien zuerst, dann Fixkosten, Lieferanten, Wareneinkauf
  assert.match(ansichten, /zahlDa\(gs\.gewinn\) \? gewinnSpark\(gw\) : null,/);
  assert.match(ansichten, /const kt = seite\('kosten', 'Kosten', 'Kosten', gw\.nurGuv \? \[F\.stand, 'Alles netto\.'\] : kostenFuss\);/);
  assert.match(ansichten, /dashTitel\('Sonstige Kosten ' \+ gj, 'nach Kategorie'\),[\s\S]{0,900}fixBlock\(\),\s*lieferantenBlock\(\),\s*wareBlock\(\)\);/);
  // Die Regel für Fixkosten steht sichtbar in der Fußnote
  assert.match(ansichten, /Nicht mitgerechnet wird Einmaliges: eine Kategorie, die nur in einem Monat Kosten hat, wenn der Betrag größer ist als ein typischer Monat \(Median\)/);
  // Farben aus den Variablen, die Spaltenbreiten der Lieferanten-Tabelle, keine Trennpunkte zwischen Wörtern (Mark)
  assert.match(css, /\.diagramm \.gm-linie \{ fill: none; stroke: var\(--akzent\);/);
  assert.match(css, /\.kat-0 \{ background: var\(--akzent\); stroke: var\(--akzent\); \}/);
  const neu = ansichten.slice(ansichten.indexOf('// Gewinn und Kosten als Bilder (seit v40'), ansichten.indexOf('function dashboardSeiten()'));
  assert.ok(neu.length > 2000);
  assert.doesNotMatch(neu + hilfen.slice(hilfen.indexOf('const TOP_LIEFERANTEN'), hilfen.indexOf('function spaltenTeilen')), /[·•]/);
  // Schnittstelle: Lieferant nur mit passendem Kopf, sonst fehlt das Feld
  assert.match(lies('api/src/Konfig.js'), /const LK_LIEFERANT_KOPF = 'Lieferant';/);
  assert.match(lies('api/src/UebersichtLogik.js'), /if \(mitLieferant\) \{\s*aus\.lieferanten = /);
});

test('PWA: Gewinn laut Lexware (v42) – Einnahmen und Bestand aus der Schnittstelle, Lager-Block, Wareneinsatz zur Erklärung', () => {
  const css = lies('docs/style.css');
  const ansichten = lies('docs/ansichten.js');
  // Einnahmen netto, Bestand zum Jahresende, Bestand heute und jüngste Inventur gehen in die Rechnung; Start und Blatt nutzen dieselbe Funktion
  assert.match(ansichten, /const extra = \{ einnahmen: u\.einnahmen \|\| null, guv: u\.guv \|\| null, jahresende: u\.jahresende, flaschen: typeof k\.gesamtbestand === 'number' \? k\.gesamtbestand : null,\s*geschaetzt: k\.gesamtQuelle !== 'inventur', inventurAm: inventurAm \};/);
  assert.match(css, /\.dash-zeile\.dash-lagerdiff \{ background: var\(--akzent-weich\); border-radius: 6px; \}/);
  assert.match(ansichten, /const gw = mg && j \? gewinnFuer\(jv\.jahr\) : null;/, 'Start');
  assert.match(ansichten, /const gw = gewinnFuer\(jahr\);/, 'Zahlen, Wahl Gewinn');
  // Lager-Block mit Quelle des Anfangsbestands, Hinweis bei geschätztem Bestand, Aufteilung des Wareneinsatzes
  const block = ansichten.slice(ansichten.indexOf('const lagerBlock = () => {'), ansichten.indexOf("dashTitel('Gewinn ' + gj, gw.fehler"));
  assert.ok(block.length > 1000);
  assert.match(ansichten, /'laut Jahresabschluss ' \+ x\.stichtag\.slice\(0, 4\)/);
  assert.match(ansichten, /'laut Inventur ' \+ H\.datumFormat\(x\.datum\)/);
  assert.match(block, /Bestand teils geschätzt/);
  assert.match(block, /minus Verkauftes und Gebuchtes/);
  assert.match(block, /\{ klasse: 'dash-lagerdiff', zellen: \['Weggekommen', ca\(wg\), eur\(wg\.euro\)\] \}/);
  assert.match(block, /Der Gewinn ist hier nur die GuV in Lexware, ohne Lagerveränderung\./);
  assert.doesNotMatch(block, /[·•]/, 'keine Trennpunkte (Mark)');
  // Schnittstelle: Einnahmen aus Spalte M des Tabs Lexware-Rechnungen
  assert.match(lies('api/src/UebersichtLogik.js'), /const einnahmen = einnahmenLesen\(roh\.lexwareRechnungen, formatieren, hinweise, heute\);/);
  assert.match(lies('api/src/Konfig.js'), /const LR_NETTO_KOPF = 'netto \(€\)';/);
});

test('PWA: Gewinn mit Lexware-GuV (v42) – Treppe aus der GuV, Abgleich in den Monaten, Hinweis ohne Einnahmen', () => {
  const ansichten = lies('docs/ansichten.js');
  const treppe = ansichten.slice(ansichten.indexOf('const gewinnTreppe = () => {'), ansichten.indexOf('teile.push(', ansichten.indexOf('const gewinnTreppe = () => {')));
  ["'Umsatzerlöse'", "'Sonstige Erträge'", "'Materialaufwand'", "'Sonstige Aufwendungen'", "'Zinsen'", "nameMit('Ergebnis', gw.nurGuv ? 'ohne Lager' : 'laut Lexware')", 'lagerZeile()', 'gewinnName']
    .forEach((x) => assert.ok(treppe.indexOf(x) >= 0, x));
  assert.match(ansichten, /const gewinnName = nameMit\('Gewinn', gw\.fehler \|\| gw\.fehlerEinnahmen \? 'unvollständig' : 'steuerlich'\);/);
  assert.match(ansichten, /\['Abgleich zur GuV', /);
  assert.match(ansichten, /'Einnahmen netto aus Lexware fehlen noch \(Tab „Lexware-Rechnungen“, Spalte „netto \(€\)“\)\. '/);
  assert.match(lies('api/src/Api.js'), /lexwareGuv: guv \? guv\.getDataRange\(\)\.getValues\(\) : null,/);
  assert.doesNotMatch(treppe, /[·•]/);
});
