// Präsentation (seit v54, Mark 2026-12-13: „Präsentation starten … PowerPoint-Slide mäßig die Zahlen … sehr anschaulich“,
// „sehr dynamisch … mit vielen Graphiken und Vergleichen der Zahlen, z. B. beim Gewinn auch mit den Vorjahren“): die
// Zahlen eines Jahres Folie für Folie im Vollbild, z. B. für den Jahresrückblick. Nur auf breiten Bildschirmen (Knopf in
// der Seitenleiste, style.css). Die Zahlen kommen aus dem Stand, den die App gerade zeigt (S.jahresZahlen in
// ansichten.js), nichts davon steht fest im Code. Große Zahlen zählen hoch, Balken und Linien bauen sich auf, sobald
// ihre Folie erscheint. Seit v56 zum Mitraten (Mark): Auf den Folien mit einer großen Zahl (Flaschen, Umsatz, Gewinn,
// Lager) ist die Zahl dieses Jahres zuerst von Rauch verhüllt, der Rest der Folie (z. B. die Vorjahre) steht schon da.
// Der nächste Klick löst auf: Der Rauch verzieht sich, die Zahl taucht auf und zählt hoch, ihre Balken bauen sich auf.
// Weiter mit Pfeil rechts, Leertaste oder Klick, zurück mit Pfeil links, Ende mit Esc.
(function () {
  'use strict';

  const S = window.SATE;
  const H = S.H;
  const h = S.h;
  const s = S.s;
  const MONATE = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
  const zahl = (z) => H.zahlFormat(z, 0);
  const istZahl = (z) => typeof z === 'number' && isFinite(z);
  const ruhig = () => typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let wurzel = null;  // das Vollbild-Element, solange die Präsentation läuft
  let folien = [];
  let stelle = 0;
  let vorher = null;  // Fokus vor dem Start
  let lauf = 0;       // laufende Zähl-Animation (requestAnimationFrame)
  let flimmer = 0;    // Uhr für die wechselnden Ziffern unter dem Rauch, solange eine Zahl verhüllt ist
  let gezeigt = null; // das Jahr, dessen Folien gerade stehen
  let abdruck = '';   // die Zahlen dieser Folien als Text: Nur wenn sie sich ändern, wird neu gebaut

  const folie = (klasse, ...kinder) => h('section', { class: 'praes-folie ' + klasse }, kinder);
  const label = (text) => h('p', { class: 'praes-label', text: text });
  const unter = (...kinder) => h('p', { class: 'praes-unter' }, kinder);
  /** Große Zahl, die hochzählt, sobald ihre Folie erscheint (`data-ziel`); `klasse` z. B. für einen Verlust in Rot. */
  const gross = (wert, einheit, klasse) => h('p', { class: 'praes-zahl' + (klasse ? ' ' + klasse : '') },
    h('span', { class: 'praes-zaehl', 'data-ziel': String(Math.round(wert)), text: zahl(wert) }),
    einheit ? h('span', { class: 'praes-einheit', text: ' ' + einheit }) : null,
    // Rauch über der Zahl, solange die Folie verhüllt ist (style.css); verzieht sich beim Auflösen
    h('span', { class: 'praes-rauch', 'aria-hidden': 'true' }, h('i', {}), h('i', {}), h('i', {}), h('i', {})));
  /** Folie zum Mitraten: Ihre große Zahl und alles mit der Klasse `geheim` bleibt verhüllt, bis weitergeklickt wird. */
  const raetsel = (f) => { if (f) f.dataset.raetsel = 'ja'; return f; };
  /** Zeile unter der Zahl, die erst mit der Auflösung erscheint (sie verriete die Zahl). */
  const geheim = (...kinder) => { const e = unter(kinder); e.classList.add('geheim'); return e; };

  /**
   * Die Jahre als Säulen unter der großen Zahl (seit v58, Mark: der Vergleichswert aus dem Vorjahr soll präsenter sein,
   * gern mit einem Graphen): höchstens vier Jahre bis `jahr`, jede Säule mit ihrem Wert darüber. Solange die Zahl verhüllt
   * ist, stehen nur die Jahre davor da, in einem eigenen Maßstab (`--vor`), damit ihre Höhe die verhüllte Zahl nicht
   * verrät; bei der Auflösung wächst die Säule des Jahres, die anderen stellen sich auf den gemeinsamen Maßstab ein.
   * Mit einem Wert unter 0 (Verlust) oder nur einem Jahr null.
   */
  function jahresSaeulen(liste, jahr, feld, text, titel) {
    const l = liste.filter((x) => x.jahr <= jahr && istZahl(x[feld])).slice(-4);
    if (l.length < 2 || l[l.length - 1].jahr !== jahr || l.some((x) => x[feld] < 0)) return null;
    const hoch = Math.max.apply(null, l.map((x) => x[feld]));
    const vorHoch = Math.max.apply(null, l.slice(0, -1).map((x) => x[feld]));
    if (!(hoch > 0)) return null;
    return h('div', { class: 'praes-jahre-bild', role: 'img', 'aria-label': titel + ' je Jahr: ' + l.map((x) => x.jahr + ' ' + text(x[feld])).join(', ') },
      l.map((x) => {
        const b = h('i', {});
        b.style.height = ((x[feld] / hoch) * 100).toFixed(1) + '%';
        b.style.setProperty('--vor', (vorHoch > 0 ? (x[feld] / vorHoch) * 62 : 0).toFixed(1) + '%');
        return h('div', { class: 'praes-jahr-saeule' + (x.jahr === jahr ? ' aktuell' : '') },
          h('span', { class: 'praes-jahr-wert', text: text(x[feld]) }), h('div', { class: 'praes-jahr-bahn' }, b), h('span', { class: 'praes-jahr-name', text: String(x.jahr) }));
      }));
  }

  /** „+12 % zu 2025“ in Grün bzw. Rot; ohne Vergleich null. */
  function trend(p, jahrDavor, bis) {
    if (!istZahl(p)) return null;
    return h('span', { class: p < 0 ? 'praes-minus' : 'praes-plus', text: H.prozentText(p) + ' zu ' + jahrDavor + (bis ? ' (bis ' + H.monatName(bis) + ')' : '') });
  }

  /** Balken, der sich aufbaut: Breite bzw. Höhe in Prozent und die Verzögerung per CSSOM (die CSP erlaubt keine style-Attribute). */
  function balken(klasse, anteil, hoch, nr) {
    const e = h('i', { class: 'praes-wachs ' + (hoch ? 'hoch ' : '') + (klasse || '') });
    e.style[hoch ? 'height' : 'width'] = Math.max(0, Math.min(100, anteil)).toFixed(1) + '%';
    e.style.setProperty('--i', String(nr || 0));
    return e;
  }

  /** Zeilen mit Balken: [{ name, wert, text, klasse, zusatz }], der größte Wert füllt die Breite. */
  function reihen(liste, titel) {
    const hoch = liste.reduce((x, r) => Math.max(x, Math.abs(r.wert)), 0);
    return h('div', { class: 'praes-rang', role: 'img', 'aria-label': titel + ': ' + liste.map((r) => r.name + ' ' + r.text).join(', ') },
      liste.map((r, i) => h('div', { class: 'praes-reihe' + (r.klasse ? ' ' + r.klasse : '') + (r.geheim ? ' geheim-zeile' : '') },
        h('span', { class: 'praes-name' }, r.nr ? h('span', { class: 'praes-nr', text: String(r.nr) }) : null, r.name),
        h('span', { class: 'praes-strich' }, balken(r.klasse, hoch > 0 ? (Math.abs(r.wert) / hoch) * 100 : 0, false, i)),
        h('span', { class: 'praes-menge' }, r.text, r.zusatz || null))));
  }

  /** Monate: je Monat zwei Säulen (Vorjahr blass, dieses Jahr), der beste Monat hervorgehoben. */
  function monatsFolie(d) {
    const dieses = d.monate.map((m) => (m.dieses && istZahl(m.dieses.flaschen) && !m.zukunft ? m.dieses.flaschen : 0));
    const davor = d.monate.map((m) => (m.vorjahr && istZahl(m.vorjahr.flaschen) ? m.vorjahr.flaschen : 0));
    const hoch = Math.max.apply(null, dieses.concat(davor, [0]));
    const top = Math.max.apply(null, dieses.concat([0]));
    if (!(top > 0)) return null;
    const beste = dieses.indexOf(top);
    const mitVorjahr = davor.some((w) => w > 0);
    return folie('praes-monate',
      label('Flaschen pro Monat'),
      h('div', { class: 'praes-saeulen', role: 'img', 'aria-label': 'Flaschen je Monat ' + d.jahr + ', am meisten im ' + H.monatName(d.monate[beste].monat) + ' mit ' + zahl(top) },
        dieses.map((w, i) => h('div', { class: 'praes-saeule' + (i === beste ? ' beste' : '') },
          h('span', { class: 'praes-wert', text: i === beste ? zahl(w) : '' }),
          h('div', { class: 'praes-paar' }, mitVorjahr ? balken('davor', (davor[i] / hoch) * 100, true, i) : null, balken('', (w / hoch) * 100, true, i)),
          h('span', { class: 'praes-monat', text: MONATE[Number(d.monate[i].monat.slice(5, 7)) - 1] })))),
      h('p', { class: 'praes-unter praes-legende' },
        h('span', {}, 'Bester Monat: ', h('strong', { text: H.monatName(d.monate[beste].monat) + ' mit ' + zahl(top) + ' Flaschen' })),
        mitVorjahr ? h('span', { class: 'praes-zeichen' }, h('i', { class: 'davor' }), String(d.jahr - 1), h('i', {}), String(d.jahr)) : null));
  }

  /** Verlauf: Flaschen aufgelaufen übers Jahr als Linie, das Vorjahr gestrichelt dahinter. */
  function verlaufFolie(d) {
    const laufend = (werte) => werte.reduce((aus, w) => aus.concat([(aus.length ? aus[aus.length - 1] : 0) + w]), []);
    const bis = d.monate.filter((m) => !m.zukunft).length;
    const dieses = laufend(d.monate.slice(0, bis).map((m) => (m.dieses && istZahl(m.dieses.flaschen) ? m.dieses.flaschen : 0)));
    const davor = laufend(d.monate.map((m) => (m.vorjahr && istZahl(m.vorjahr.flaschen) ? m.vorjahr.flaschen : 0)));
    const hoch = Math.max.apply(null, dieses.concat(davor, [0]));
    if (dieses.length < 2 || !(hoch > 0)) return null;
    const B = 1000;
    const HOEHE = 420;
    const x = (i) => 20 + (i / 11) * (B - 40);
    const y = (w) => HOEHE - 30 - (Math.max(0, w) / hoch) * (HOEHE - 70); // ein Stand unter 0 (Gutschriften) bleibt auf der Grundlinie
    const punkte = (werte) => werte.map((w, i) => x(i).toFixed(1) + ',' + y(w).toFixed(1)).join(' ');
    const ende = dieses.length - 1;
    const mitVorjahr = davor[davor.length - 1] > 0;
    return folie('praes-verlauf',
      label('So ist das Jahr gewachsen'),
      s('svg', { class: 'praes-kurve', viewBox: '0 0 ' + B + ' ' + HOEHE, role: 'img',
        'aria-label': 'Flaschen aufgelaufen ' + d.jahr + ': ' + zahl(dieses[ende]) + (mitVorjahr ? ', im Vorjahr zum Jahresende ' + zahl(davor[11]) : '') },
      [0.25, 0.5, 0.75, 1].map((t) => s('line', { class: 'praes-gitter', x1: 20, x2: B - 20, y1: y(hoch * t).toFixed(1), y2: y(hoch * t).toFixed(1) })),
      mitVorjahr ? s('polyline', { class: 'praes-linie davor', points: punkte(davor), pathLength: 1 }) : null,
      s('polyline', { class: 'praes-linie', points: punkte(dieses), pathLength: 1 }),
      s('circle', { class: 'praes-punkt-ende', cx: x(ende).toFixed(1), cy: y(dieses[ende]).toFixed(1), r: 9 }),
      MONATE.map((m, i) => s('text', { class: 'praes-achse', x: x(i).toFixed(1), y: HOEHE - 4, 'text-anchor': 'middle', text: m }))),
      h('p', { class: 'praes-unter praes-legende' },
        h('span', {}, h('strong', { text: zahl(dieses[ende]) + ' Flaschen' }), d.laeuft ? ' bis heute' : ' im ganzen Jahr'),
        mitVorjahr ? h('span', { class: 'praes-zeichen' }, h('i', { class: 'davor strich' }), String(d.jahr - 1) + ': ' + zahl(davor[11]), h('i', { class: 'strich' }), String(d.jahr)) : null));
  }

  /** Gewinn je Jahr als Säulen über und unter der Nulllinie (Verlust nach unten, rot). */
  function gewinnJahre(d, vorab) {
    const liste = d.gewinne;
    if (liste.length < 2) return null;
    // `vorab` (seit v58, Codex): das Bild für die verhüllte Folie, ohne die Säule des Jahres und im Maßstab der Jahre davor,
    // damit weder Nulllinie noch Säulenhöhen den verhüllten Gewinn verraten
    const mass = vorab ? liste.filter((x) => x.jahr !== d.jahr) : liste;
    let plus = Math.max.apply(null, mass.map((x) => Math.max(0, x.gewinn)).concat([0]));
    const minus = Math.max.apply(null, mass.map((x) => Math.max(0, -x.gewinn)).concat([0]));
    if (!(plus + minus > 0)) { if (!vorab) return null; plus = 1; }
    const B = 600;
    const HOEHE = 380;
    const oben = 50;
    const unten = 92; // Platz für den Betrag unter einer Verlust-Säule und die Jahreszahl darunter
    const raum = HOEHE - oben - unten;
    const null0 = oben + raum * (plus / (plus + minus));
    const breit = Math.max(8, Math.min(120, ((B - 40) / liste.length) * 0.62));
    const schritt = (B - 40) / liste.length;
    return s('svg', vorab ? { class: 'praes-gewinnbild vorab', viewBox: '0 0 ' + B + ' ' + HOEHE, 'aria-hidden': 'true' } : { class: 'praes-gewinnbild', viewBox: '0 0 ' + B + ' ' + HOEHE, role: 'img',
      'aria-label': 'Gewinn je Jahr: ' + liste.map((x) => x.jahr + ' ' + H.euroFormat(x.gewinn)).join(', ') },
    s('line', { class: 'praes-gitter null', x1: 10, x2: B - 10, y1: null0.toFixed(1), y2: null0.toFixed(1) }),
    liste.map((x, i) => {
      const hoehe = (Math.abs(x.gewinn) / (plus + minus)) * raum;
      const links = 20 + i * schritt + (schritt - breit) / 2;
      const rect = s('rect', { class: 'praes-rect' + (x.gewinn < 0 ? ' minus' : '') + (x.jahr === d.jahr ? ' hell geheim' : ''), x: links.toFixed(1), width: breit.toFixed(1),
        y: (x.gewinn < 0 ? null0 : null0 - hoehe).toFixed(1), height: Math.max(2, hoehe).toFixed(1), rx: 8 });
      rect.style.setProperty('--i', String(i));
      const jahrText = s('text', { class: 'praes-achse jahr', x: (links + breit / 2).toFixed(1), y: HOEHE - 8, 'text-anchor': 'middle', text: String(x.jahr) + (x.fertig ? '' : '*') });
      if (vorab && x.jahr === d.jahr) return [jahrText];
      return [rect,
        s('text', { class: 'praes-achse wert' + (x.gewinn < 0 ? ' minus' : '') + (x.jahr === d.jahr ? ' geheim' : ''), x: (links + breit / 2).toFixed(1), y: (x.gewinn < 0 ? null0 + hoehe + 26 : null0 - hoehe - 12).toFixed(1),
          'text-anchor': 'middle', text: H.euroFormat(x.gewinn) }), jahrText];
    }));
  }

  /** Alle Folien eines Jahres aus den Zahlen der App. Was es für das Jahr nicht gibt, fällt weg. */
  function bauen(d) {
    const su = d.summe;
    const v = d.vergleich;
    const g = d.gewinn;
    const jahrWahl = d.jahre.length > 1 ? h('div', { class: 'praes-jahre', role: 'group', 'aria-label': 'Jahr' }, d.jahre.map((j) => h('button', {
      type: 'button', class: 'chip', 'aria-pressed': j === d.jahr ? 'true' : 'false', text: String(j), onclick: (ev) => { ev.stopPropagation(); zeigen(j); } }))) : null;
    const rang = (gruppen, anzahl, mitAnteil) => gruppen.filter((x) => x.flaschen > 0).slice(0, anzahl).map((x, i) => ({
      name: x.name, nr: mitAnteil ? 0 : i + 1, wert: x.flaschen, klasse: i === 0 ? 'hell' : '',
      text: mitAnteil && istZahl(x.anteil) ? H.zahlFormat(x.anteil, 0) + ' %' : zahl(x.flaschen),
      zusatz: x.neu ? h('span', { class: 'praes-trend praes-plus', text: 'neu' }) : istZahl(x.p) ? h('span', { class: 'praes-trend ' + (x.p < 0 ? 'praes-minus' : 'praes-plus'), text: H.prozentText(x.p) }) : null }));
    const kanaele = rang(d.kanaele, 5, true);
    const kunden = rang(d.kunden, 5, false);
    const vortext = v ? 'Veränderung zu ' + v.jahr + (d.laeuft && v.bis ? ', gleiche Monate' : '') : '';
    const sternchen = d.gewinne.some((x) => !x.fertig);
    const ganzJahre = g && d.gewinne.length > 1 ? gewinnJahre(d) : null;
    // Zwei Bilder übereinander: verhüllt das der Jahre davor, aufgelöst das ganze
    const bildJahre = ganzJahre ? h('div', { class: 'praes-gewinn-huelle' }, gewinnJahre(d, true), ganzJahre) : null;
    return [
      folie('praes-titel',
        h('img', { class: 'praes-logo', src: 'bilder/logo.png', alt: 'SATE' }),
        h('h1', { class: 'praes-haupt' }, h('strong', { text: 'Jahresrückblick' }), ' ' + d.jahr),
        unter(d.laeuft ? 'Stand ' + H.datumText(d.heute) : 'Das ganze Jahr'),
        jahrWahl),
      su ? raetsel(folie('praes-flaschen praes-mitte', label('Verkaufte Flaschen ' + d.jahr), gross(su.flaschen),
        geheim(v ? trend(v.flaschen, v.jahr, d.laeuft ? v.bis : null) : null),
        jahresSaeulen(d.reihe, d.jahr, 'flaschen', (x) => zahl(x), 'Flaschen'))) : null,
      su ? raetsel(folie('praes-umsatz praes-mitte', label('Umsatz ' + d.jahr), gross(su.umsatz, '€'),
        geheim(v ? trend(v.umsatz, v.jahr, d.laeuft ? v.bis : null) : null),
        jahresSaeulen(d.reihe, d.jahr, 'umsatz', (x) => H.euroFormat(x), 'Umsatz'))) : null,
      monatsFolie(d),
      verlaufFolie(d),
      g ? raetsel(folie('praes-gewinn praes-mitte', label('Gewinn ' + d.jahr + (g.unvollstaendig ? ', unvollständig' : g.fertig ? '' : ', vorläufig')),
        gross(g.gewinn, '€', g.gewinn < 0 ? 'praes-minus' : ''),
        // Die Jahre als Säulen, auch unter der Nulllinie; die Säule des Jahres erscheint erst mit der Auflösung
        bildJahre, bildJahre && sternchen ? h('p', { class: 'praes-fussnote', text: '* vorläufig' }) : null)) : null,
      g && istZahl(g.einnahmen) && istZahl(g.kosten) && g.einnahmen > 0 ? folie('praes-geld', label('Einnahmen und Kosten ' + d.jahr), reihen([
        { name: 'Einnahmen', wert: g.einnahmen, text: H.euroFormat(g.einnahmen), klasse: 'hell' },
        { name: 'Kosten', wert: Math.max(0, g.kosten), text: H.euroFormat(g.kosten), klasse: '' },
        { name: 'Gewinn', wert: Math.abs(g.gewinn), text: H.euroFormat(g.gewinn), klasse: g.gewinn < 0 ? 'rot' : '' }], 'Einnahmen, Kosten und Gewinn')) : null,
      d.kategorien.length ? folie('praes-kosten', label('Wohin das Geld geht ' + d.jahr),
        reihen(d.kategorien.map((x, i) => ({ name: x.name || 'Ohne Namen', wert: x.netto, text: H.euroFormat(x.netto), klasse: i === 0 ? 'hell' : '' })), 'Sonstige Kosten nach Kategorie'),
        unter('Sonstige Kosten, die größten Posten')) : null,
      kanaele.length ? folie('praes-kanaele', label('Wo wir verkaufen'), reihen(kanaele, 'Kanäle nach Flaschen'), vortext ? unter('Anteil an den Flaschen, daneben die ' + vortext) : null) : null,
      kunden.length ? folie('praes-kunden', label('Unsere größten Kunden ' + d.jahr), reihen(kunden, 'Kunden nach Flaschen'), vortext ? unter('Flaschen, daneben die ' + vortext) : null) : null,
      // Der Bestand steht gleich da (Mark: hier braucht es kein Raten)
      istZahl(d.bestand) ? folie('praes-lager praes-mitte', label('Im Lager'), gross(d.bestand, 'Flaschen'), unter('Stand ' + H.datumText(d.heute))) : null,
      folie('praes-ende', h('img', { class: 'praes-logo', src: 'bilder/logo.png', alt: 'SATE' }), h('h1', { class: 'praes-haupt' }, h('strong', { text: 'Trink' }), ' SATE!'), unter('Danke.')),
    ].filter(Boolean);
  }

  /** Die großen Zahlen der gezeigten Folie von 0 hochzählen (bei „Bewegung reduzieren“ stehen sie gleich da). */
  function zaehlen(f) {
    cancelAnimationFrame(lauf);
    const ziele = Array.from(f.querySelectorAll('.praes-zaehl')).map((e) => ({ e: e, ziel: Number(e.dataset.ziel) })).filter((x) => istZahl(x.ziel));
    if (!ziele.length) return;
    if (ruhig()) { ziele.forEach((x) => { x.e.textContent = zahl(x.ziel); }); return; }
    const start = performance.now();
    const DAUER = 1100;
    const schritt = (jetzt) => {
      const t = Math.min(1, (jetzt - start) / DAUER);
      const weich = 1 - Math.pow(1 - t, 3);
      ziele.forEach((x) => { x.e.textContent = zahl(Math.round(x.ziel * weich)); });
      if (t < 1 && wurzel) lauf = requestAnimationFrame(schritt);
    };
    ziele.forEach((x) => { x.e.textContent = zahl(0); });
    lauf = requestAnimationFrame(schritt);
  }

  /** Unter dem Rauch wechseln Ziffern, solange die Zahl verhüllt ist (nichts davon ist die echte Zahl). */
  function flimmern(f) {
    clearInterval(flimmer);
    flimmer = 0;
    const ziele = f ? Array.from(f.querySelectorAll('.praes-zaehl')) : [];
    if (!ziele.length) return;
    const wuerfeln = () => ziele.forEach((e) => { e.textContent = zahl(1000 + Math.floor(Math.random() * 9000)); });
    wuerfeln();
    if (!ruhig()) flimmer = setInterval(wuerfeln, 110);
  }

  /**
   * Folie `n` zeigen. `verhuellt` (beim Weitergehen): Auf einer Folie zum Mitraten bleibt die Zahl dieses Jahres unter
   * Rauch (Klasse `verdeckt`), der Rest steht schon da. Die Klasse `offen` trägt die Folie, sobald alles zu sehen ist.
   */
  function gehe(n, verhuellt) {
    if (!wurzel || !folien.length) return;
    stelle = Math.max(0, Math.min(folien.length - 1, n));
    folien.forEach((f, i) => {
      const da = i === stelle;
      const zu = da && !!verhuellt && f.dataset.raetsel === 'ja';
      f.classList.toggle('aktiv', da);
      // Eine Folie, die gerade verlassen wird, bleibt verhüllt, bis sie ausgeblendet ist (Codex v56)
      if (da) f.classList.toggle('verdeckt', zu);
      f.classList.toggle('offen', da && !zu);
      f.setAttribute('aria-hidden', da ? 'false' : 'true');
      f.inert = !da; // Knöpfe einer ausgeblendeten Folie (Jahreswahl) sind nicht erreichbar (Codex v54)
      // Solange verhüllt, lesen Vorleser weder die wechselnden Ziffern noch das, was die Zahl verriete
      f.querySelectorAll('.praes-zahl, .geheim, .praes-rang, .praes-jahre-bild, svg').forEach((e) => { if (zu) e.setAttribute('aria-hidden', 'true'); else if (!e.classList.contains('praes-rauch') && !e.classList.contains('vorab')) e.removeAttribute('aria-hidden'); });
    });
    if (!wurzel.contains(document.activeElement) || (document.activeElement.closest && document.activeElement.closest('.praes-folie:not(.aktiv)'))) wurzel.focus({ preventScroll: true });
    wurzel.querySelectorAll('.praes-punkt').forEach((p, i) => p.classList.toggle('aktiv', i === stelle));
    const f = folien[stelle];
    const zu = f.classList.contains('verdeckt');
    wurzel.querySelector('.praes-stelle').textContent = 'Folie ' + (stelle + 1) + ' von ' + folien.length + (zu ? '. Die Zahl ist noch verhüllt, weiter löst auf.' : '');
    cancelAnimationFrame(lauf);
    if (zu) flimmern(f); else { flimmern(null); zaehlen(f); }
  }

  /** Weiter: erst die verhüllte Zahl der Folie auflösen, dann zur nächsten Folie (deren Zahl wieder verhüllt ist). */
  function weiter() {
    if (!wurzel || !folien.length) return;
    if (folien[stelle].classList.contains('verdeckt')) gehe(stelle, false);
    else if (stelle < folien.length - 1) gehe(stelle + 1, true);
  }

  /** Zurück: die Folie davor, aufgelöst (geraten wird nur auf dem Weg nach vorn). */
  function zurueck() {
    if (stelle > 0) gehe(stelle - 1, false);
  }

  /** Folien für ein Jahr zeigen (beim Start und beim Wechsel des Jahres auf der ersten Folie). */
  function zeigen(jahr) {
    const d = S.jahresZahlen(jahr);
    if (!d || !wurzel) return false;
    gezeigt = jahr;
    abdruck = JSON.stringify(d);
    folien = bauen(d);
    stelle = 0;
    wurzel.querySelector('.praes-buehne').replaceChildren(...folien);
    wurzel.querySelector('.praes-punkte').replaceChildren(...folien.map(() => h('span', { class: 'praes-punkt' })));
    gehe(0);
    // Der Knopf des gewählten Jahrs ist neu gebaut: Fokus zurück auf die Präsentation, nicht hinter sie (Codex v54)
    if (!wurzel.contains(document.activeElement)) wurzel.focus({ preventScroll: true });
    return true;
  }

  function taste(ev) {
    if (!wurzel) return;
    if (ev.key === 'Escape') { ev.preventDefault(); beenden(); return; }
    if (ev.target && ev.target.closest && ev.target.closest('button') && (ev.key === ' ' || ev.key === 'Enter')) return; // Knopf selbst bedienen
    if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown' || ev.key === 'PageDown' || ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); weiter(); }
    else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' || ev.key === 'PageUp' || ev.key === 'Backspace') { ev.preventDefault(); zurueck(); }
    else if (ev.key === 'Home') { ev.preventDefault(); gehe(0); }
    else if (ev.key === 'End') { ev.preventDefault(); gehe(folien.length - 1); }
    else if (ev.key === 'Tab') {
      // Fokus bleibt in der Präsentation (die App dahinter ist solange nicht bedienbar)
      const ziele = Array.from(wurzel.querySelectorAll('button')).filter((b) => b.offsetParent !== null && !b.closest('[inert]'));
      if (!ziele.length) { ev.preventDefault(); return; }
      const i = ziele.indexOf(document.activeElement);
      if (ev.shiftKey && i <= 0) { ev.preventDefault(); ziele[ziele.length - 1].focus(); }
      else if (!ev.shiftKey && (i < 0 || i === ziele.length - 1)) { ev.preventDefault(); ziele[0].focus(); }
    }
  }

  function vollbildWechsel() {
    if (wurzel && !document.fullscreenElement && wurzel.dataset.vollbild === 'ja') beenden();
  }

  function beenden() {
    if (!wurzel) return;
    const e = wurzel;
    wurzel = null;
    folien = [];
    cancelAnimationFrame(lauf);
    clearInterval(flimmer);
    flimmer = 0;
    document.removeEventListener('keydown', taste, true);
    document.removeEventListener('fullscreenchange', vollbildWechsel);
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') document.exitFullscreen().catch(() => {});
    e.remove();
    gezeigt = null;
    abdruck = '';
    document.body.classList.remove('praes-laeuft');
    if (vorher && typeof vorher.focus === 'function' && document.contains(vorher)) vorher.focus({ preventScroll: true });
    vorher = null;
  }

  /**
   * Kommt ein neuer Stand, während die Präsentation läuft (seit v57): Folien aus den neuen Zahlen neu bauen, an derselben
   * Stelle bleiben, eine verhüllte Zahl bleibt verhüllt. Sonst stünden die Zahlen des alten, gespeicherten Stands da
   * (Mark sah so den Lagerbestand vom 12. November, weil die Präsentation gleich nach dem Öffnen der Seite startete).
   */
  S.praesentationAuffrischen = function () {
    if (!wurzel || gezeigt === null) return;
    const d = S.jahresZahlen(gezeigt);
    // Gleiche Zahlen (z. B. ein Abruf ohne Neues): nichts anfassen, sonst zählte die offene Zahl noch einmal von vorn (Codex v57)
    if (!d || JSON.stringify(d) === abdruck) return;
    abdruck = JSON.stringify(d);
    const name = folien[stelle] ? folien[stelle].className.split(' ')[1] : '';
    const zu = !!folien[stelle] && folien[stelle].classList.contains('verdeckt');
    const f = document.activeElement;
    const jahrFokus = f && f.closest && f.closest('.praes-jahre') ? f.textContent : '';
    folien = bauen(d);
    wurzel.querySelector('.praes-buehne').replaceChildren(...folien);
    wurzel.querySelector('.praes-punkte').replaceChildren(...folien.map(() => h('span', { class: 'praes-punkt' })));
    const neu = folien.findIndex((x) => x.classList.contains(name));
    // Dieselbe Folie behält ihren Zustand; gibt es sie nicht mehr, beginnt die Ersatzfolie verhüllt
    gehe(neu >= 0 ? neu : Math.min(stelle, folien.length - 1), neu >= 0 ? zu : true);
    const knopf = jahrFokus ? Array.from(wurzel.querySelectorAll('.praes-folie.aktiv .praes-jahre button')).find((b) => b.textContent === jahrFokus) : null;
    if (knopf) knopf.focus({ preventScroll: true });
  };

  /** Präsentation sofort beenden (auch beim Abmelden, damit keine Zahlen stehen bleiben; app.js). */
  S.praesentationBeenden = beenden;
  /** Läuft die Präsentation gerade? (update.js lädt solange nicht von selbst neu) */
  S.praesentationLaeuft = () => !!wurzel;

  /** Präsentation starten: `jahr` oder das laufende Jahr. Ohne Zahlen (noch nichts geladen) passiert nichts. */
  S.praesentationStarten = function (jahr) {
    if (wurzel) return true;
    const a = typeof S.auswertung === 'function' ? S.auswertung() : null;
    const heute = a ? a.heute : H.heuteBerlin();
    let start = typeof jahr === 'number' ? jahr : Number(heute.slice(0, 4));
    let d = S.jahresZahlen(start);
    // Für das gewünschte Jahr gibt es nichts (z. B. Anfang Januar): das neueste Jahr mit Zahlen
    if (d && !d.summe && !d.gewinn) {
      const andere = d.jahre.filter((j) => j !== start).map((j) => S.jahresZahlen(j)).find((x) => x && (x.summe || x.gewinn));
      if (andere) { start = andere.jahr; d = andere; }
    }
    if (!d || (!d.summe && !d.gewinn)) return false;
    // Steht noch der gespeicherte Stand eines früheren Tages da: gleich frisch laden, die Folien ziehen nach (praesentationAuffrischen)
    const u = S.zustand ? S.zustand.daten : null;
    if (u && u.heute !== H.heuteBerlin() && typeof S.laden === 'function' && typeof navigator !== 'undefined' && navigator.onLine !== false) {
      const p = S.laden();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    }
    vorher = document.activeElement;
    wurzel = h('div', { class: 'praes', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Präsentation', tabindex: '-1' },
      h('div', { class: 'praes-buehne', onclick: (ev) => { if (!ev.target.closest('button')) weiter(); } }),
      h('button', { type: 'button', class: 'rund praes-zu', 'aria-label': 'Präsentation beenden', onclick: beenden }, S.icon('zu')),
      h('div', { class: 'praes-fuss' },
        h('button', { type: 'button', class: 'rund praes-pfeil', 'aria-label': 'Vorherige Folie', onclick: zurueck }, h('span', { class: 'chevron praes-links', 'aria-hidden': 'true' })),
        h('span', { class: 'praes-punkte', 'aria-hidden': 'true' }),
        h('button', { type: 'button', class: 'rund praes-pfeil', 'aria-label': 'Weiter', onclick: weiter }, h('span', { class: 'chevron', 'aria-hidden': 'true' })),
        h('span', { class: 'nur-vorlesen praes-stelle', role: 'status' })));
    document.body.append(wurzel);
    document.body.classList.add('praes-laeuft');
    zeigen(start);
    document.addEventListener('keydown', taste, true);
    document.addEventListener('fullscreenchange', vollbildWechsel);
    // Vollbild, wo es geht; sonst füllt die Präsentation das Fenster
    if (typeof wurzel.requestFullscreen === 'function') {
      const e = wurzel;
      const p = e.requestFullscreen();
      if (p && typeof p.then === 'function') {
        p.then(() => {
          if (wurzel === e) e.dataset.vollbild = 'ja';
          else if (document.fullscreenElement && typeof document.exitFullscreen === 'function') document.exitFullscreen().catch(() => {}); // inzwischen beendet
        }).catch(() => {});
      }
    }
    wurzel.focus({ preventScroll: true });
    return true;
  };

  // Knopf (nur auf breiten Bildschirmen sichtbar, style.css); das Jahr ist das in den Zahlen gewählte
  const knopf = S.el('praes-start');
  if (knopf) {
    knopf.addEventListener('click', () => {
      const z = S.zustand || {};
      if (!S.praesentationStarten(typeof z.verkaufJahr === 'number' ? z.verkaufJahr : undefined)) S.melden('Noch keine Zahlen geladen.', true);
    });
  }
})();
