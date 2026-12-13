// Breite Bildschirme (seit v54, Mark 2026-12-13: „coole Web-Ansicht“ am PC): Ab 1000 px steht die Leiste links als
// Seitenleiste (style.css), und der Inhalt von Start, Zahlen und Kunden steht in zwei Spalten statt als gestreckte
// Handy-Spalte. Dafür werden die Abschnitte einer Ansicht nach jedem Zeichnen in zwei Spalten-Kästen gelegt, in
// derselben Reihenfolge (erst links, dann rechts), etwa gleich hoch. Am Handy passiert hier nichts.
(function () {
  'use strict';

  const S = window.SATE;
  const h = S.h;
  const BREIT = '(min-width: 1000px)';
  // Großer Bildschirm (seit v58, Mark: der große Monitor soll ausgereizt werden): breitere Fläche und drei Spalten (style.css)
  const GROSS = '(min-width: 1840px)';
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia(BREIT) : null;
  const mqGross = typeof window.matchMedia === 'function' ? window.matchMedia(GROSS) : null;
  const ZIELE = { uebersicht: 'uebersicht-inhalt', verkaeufe: 'verkaeufe-inhalt', kunden: 'kunden-inhalt' };

  /** Ist das Fenster gerade breit (Seitenleiste, zwei Spalten)? */
  S.istBreit = () => !!mq && mq.matches;

  const istKopf = (e) => e.tagName === 'H2' || e.classList.contains('h2-zeile');
  const istBlock = (e) => e.matches('.karte, section, .liste-karte, [id$="-liste"], [id$="-inhalt"]');
  const istWahl = (e) => e.matches('.segment, .filter-chips, .such-zeile');

  /**
   * Kinder einer Ansicht in Teile fassen: Ein Teil beginnt mit einer Überschrift; hat der laufende Teil schon eine Karte,
   * beginnt auch mit der nächsten Karte oder Wahl (Umschalter, Chips, Suche) ein neuer. Was vor der ersten Überschrift
   * oder Karte steht (die Wahl oben in den Zahlen), bleibt über beiden Spalten. Liefert { oben, teile }.
   */
  function teilen(kinder) {
    let i = 0;
    const oben = [];
    while (i < kinder.length && !istKopf(kinder[i]) && !istBlock(kinder[i])) oben.push(kinder[i++]);
    const teile = [];
    let akt = null;
    let hatBlock = false;
    for (; i < kinder.length; i++) {
      const e = kinder[i];
      if (!akt || istKopf(e) || (hatBlock && (istBlock(e) || istWahl(e)))) {
        akt = [];
        teile.push(akt);
        hatBlock = false;
      }
      akt.push(e);
      if (istBlock(e)) hatBlock = true;
    }
    return { oben: oben, teile: teile };
  }

  /**
   * Teile der Reihe nach auf `spalten` Spalten (2 oder 3) verteilen, so dass die höchste Spalte möglichst niedrig bleibt
   * (jede Spalte bekommt mindestens einen Teil). Liefert die Grenzen: z. B. [2, 5] heißt Teile 0–1, 2–4 und ab 5.
   * Weniger Teile als Spalten: so viele Spalten wie Teile.
   */
  function schnitte(hoehen, spalten) {
    const n = hoehen.length;
    const k = Math.max(1, Math.min(spalten === 3 ? 3 : 2, n));
    if (k === 1) return [];
    const summe = (von, bis) => hoehen.slice(von, bis).reduce((x, y) => x + y, 0);
    let best = null;
    let hoch = Infinity;
    for (let i = 1; i < n; i++) {
      if (k === 2) {
        const h2 = Math.max(summe(0, i), summe(i, n));
        if (h2 < hoch) { hoch = h2; best = [i]; }
      } else {
        for (let j = i + 1; j < n; j++) {
          const h3 = Math.max(summe(0, i), summe(i, j), summe(j, n));
          if (h3 < hoch) { hoch = h3; best = [i, j]; }
        }
      }
    }
    return best || [];
  }
  S.H.spaltenSchnitte = schnitte;

  function ordnen(ziel, dreiErlaubt) {
    if (!ziel || ziel.querySelector(':scope > .breit-raster')) return;
    const t = teilen(Array.from(ziel.children));
    if (t.teile.length < 2) return;
    const hoehen = t.teile.map((teil) => teil.reduce((x, e) => x + e.getBoundingClientRect().height, 0));
    // Drei Spalten nur auf Start und in den Zahlen (die Kunden haben zu wenig Abschnitte dafür, Codex v58)
    const grenzen = schnitte(hoehen, dreiErlaubt && mqGross && mqGross.matches ? 3 : 2);
    const spalte = (liste) => h('div', { class: 'breit-spalte' }, liste.map((teil) => h('div', { class: 'breit-block' }, teil)));
    const raender = [0].concat(grenzen, [t.teile.length]);
    ziel.append(h('div', { class: 'breit-raster' + (grenzen.length === 2 ? ' drei' : '') }, raender.slice(0, -1).map((von, i) => spalte(t.teile.slice(von, raender[i + 1])))));
  }

  // Nach jedem Zeichnen einer Ansicht neu ordnen (die Ansichten bauen ihren Inhalt jedes Mal flach neu auf)
  Object.keys(ZIELE).forEach((name) => {
    const zeichnen = S.ansichten[name];
    if (typeof zeichnen !== 'function') return;
    S.ansichten[name] = function () {
      const r = zeichnen.apply(this, arguments);
      if (S.istBreit()) ordnen(S.el(ZIELE[name]), name !== 'kunden');
      return r;
    };
  });

  // Fenster wird breit oder schmal: neu zeichnen (schmal steht dann wieder alles flach untereinander wie am Handy)
  if (mq) {
    const richtung = () => { const l = S.el('leiste'); if (l) l.setAttribute('aria-orientation', mq.matches ? 'vertical' : 'horizontal'); };
    richtung();
    const wechsel = () => {
      richtung();
      if (!S.zustand || !S.zustand.daten) return;
      Object.keys(ZIELE).forEach((name) => { if (typeof S.ansichten[name] === 'function') S.ansichten[name](); });
    };
    [mq, mqGross].forEach((m) => {
      if (!m) return;
      if (typeof m.addEventListener === 'function') m.addEventListener('change', wechsel);
      else if (typeof m.addListener === 'function') m.addListener(wechsel);
    });
  }
})();
