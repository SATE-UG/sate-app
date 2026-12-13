// Breite Bildschirme (seit v54, Mark 2026-12-13: „coole Web-Ansicht“ am PC): Ab 1000 px steht die Leiste links als
// Seitenleiste (style.css), und der Inhalt von Start, Zahlen und Kunden steht in zwei Spalten statt als gestreckte
// Handy-Spalte. Dafür werden die Abschnitte einer Ansicht nach jedem Zeichnen in zwei Spalten-Kästen gelegt, in
// derselben Reihenfolge (erst links, dann rechts), etwa gleich hoch. Am Handy passiert hier nichts.
(function () {
  'use strict';

  const S = window.SATE;
  const h = S.h;
  const BREIT = '(min-width: 1000px)';
  const mq = typeof window.matchMedia === 'function' ? window.matchMedia(BREIT) : null;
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

  /** Nach wie vielen Teilen die linke Spalte endet, damit beide Spalten möglichst gleich hoch sind (mindestens einer je Seite). */
  function schnitt(hoehen) {
    const gesamt = hoehen.reduce((x, y) => x + y, 0);
    let links = 0;
    let best = 1;
    let abstand = Infinity;
    for (let k = 1; k < hoehen.length; k++) {
      links += hoehen[k - 1];
      const d = Math.abs(links - (gesamt - links));
      if (d < abstand) { abstand = d; best = k; }
    }
    return best;
  }
  S.H.spaltenSchnitt = schnitt;

  function ordnen(ziel) {
    if (!ziel || ziel.querySelector(':scope > .breit-raster')) return;
    const t = teilen(Array.from(ziel.children));
    if (t.teile.length < 2) return;
    const hoehen = t.teile.map((teil) => teil.reduce((x, e) => x + e.getBoundingClientRect().height, 0));
    const k = schnitt(hoehen);
    const spalte = (liste) => h('div', { class: 'breit-spalte' }, liste.map((teil) => h('div', { class: 'breit-block' }, teil)));
    ziel.append(h('div', { class: 'breit-raster' }, spalte(t.teile.slice(0, k)), spalte(t.teile.slice(k))));
  }

  // Nach jedem Zeichnen einer Ansicht neu ordnen (die Ansichten bauen ihren Inhalt jedes Mal flach neu auf)
  Object.keys(ZIELE).forEach((name) => {
    const zeichnen = S.ansichten[name];
    if (typeof zeichnen !== 'function') return;
    S.ansichten[name] = function () {
      const r = zeichnen.apply(this, arguments);
      if (S.istBreit()) ordnen(S.el(ZIELE[name]));
      return r;
    };
  });

  // Am PC gibt es kein Runterziehen: Neu laden über den Knopf im Kopf (nur im breiten Fenster sichtbar, style.css)
  const neu = S.el('aktualisieren-breit');
  if (neu) neu.addEventListener('click', () => { if (typeof S.aktualisieren === 'function') S.aktualisieren(); });

  // Fenster wird breit oder schmal: neu zeichnen (schmal steht dann wieder alles flach untereinander wie am Handy)
  if (mq) {
    const richtung = () => { const l = S.el('leiste'); if (l) l.setAttribute('aria-orientation', mq.matches ? 'vertical' : 'horizontal'); };
    richtung();
    const wechsel = () => {
      richtung();
      if (!S.zustand || !S.zustand.daten) return;
      Object.keys(ZIELE).forEach((name) => { if (typeof S.ansichten[name] === 'function') S.ansichten[name](); });
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', wechsel);
    else if (typeof mq.addListener === 'function') mq.addListener(wechsel);
  }
})();
