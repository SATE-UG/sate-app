// Präsentation (seit v54, Mark 2026-12-13: „Präsentation starten … PowerPoint-Slide mäßig die Zahlen … sehr anschaulich“,
// „sehr dynamisch … mit vielen Graphiken und Vergleichen der Zahlen, z. B. beim Gewinn auch mit den Vorjahren“): die
// Zahlen eines Jahres Folie für Folie im Vollbild, z. B. für den Jahresrückblick. Nur auf breiten Bildschirmen (Knopf in
// der Seitenleiste, style.css). Die Zahlen kommen aus dem Stand, den die App gerade zeigt (S.jahresZahlen in
// ansichten.js), nichts davon steht fest im Code. Große Zahlen zählen hoch, Balken und Linien bauen sich auf, sobald
// ihre Folie erscheint. Seit v56 zum Mitraten (Mark): Auf den Folien mit einer großen Zahl (Flaschen, Umsatz, Gewinn,
// Lager) ist die Zahl dieses Jahres zuerst von Rauch verhüllt, der Rest der Folie (z. B. die Vorjahre) steht schon da.
// Der nächste Klick löst auf: Der Rauch verzieht sich, die Zahl taucht auf und zählt hoch, ihre Balken bauen sich auf.
// Weiter mit Pfeil rechts, Leertaste oder Klick, zurück mit Pfeil links, Ende mit Esc.
// Seit v59 mit Tipprunde (Mark: „wie bei Menti … Bestenliste … wie nah man dran war“): Auf der ersten Folie startet
// „Mitraten starten“ eine Runde (runde.js, api/src/RundeLogik.js). Dann tippen alle anderen am Handy, solange die Zahl
// verhüllt ist; die Folie zeigt, wer schon getippt hat. Nach der Auflösung folgt je Frage eine Folie mit den Tipps
// (der beste zuerst, Punkte nach Abstand), vor dem Schluss die Bestenliste. Die Runde endet mit der Präsentation.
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
  let drehUhr = 0;    // Uhr für das Auslaufen der Monatsnamen bei der Auflösung (v60)
  let gezeigt = null; // das Jahr, dessen Folien gerade stehen
  let abdruck = '';   // die Zahlen dieser Folien als Text: Nur wenn sie sich ändern, wird neu gebaut
  // Tipprunde (seit v59)
  let mitRunde = false; // die Folien stehen mit Tipp-Folien und Bestenliste
  let eigene = false;   // die laufende Runde hat diese Präsentation gestartet
  let startet = false;  // „Mitraten starten“ ist unterwegs
  let rundeFehler = ''; // Meldung auf der ersten Folie (Start nicht geklappt)
  let fragen = [];      // die Fragen der gebauten Folien: [{ id, titel, einheit, vorzeichen, loesung }]
  let startNr = 0;      // welcher Start gerade gilt (ein Start, der nach dem Schließen ankommt, wird wieder beendet)
  let befehle = 0;      // Befehle an die Runde, die unterwegs sind
  let aufzuloesen = []; // Fragen, deren Zahl schon auf der Folie stand: Sie werden aufgelöst, auch wenn schon weitergeblättert ist
  let gebaut = null;    // die Zahlen, aus denen die Folien zuletzt gebaut wurden (die Runde wertet nach genau diesen)
  let endeUhr = 0;      // Uhr für „Noch einmal beendet …“
  let endeBereit = false;
  const leitet = () => !!S.runde && S.runde.leitet();
  const rundeStand = () => (leitet() ? S.runde.stand() : null);
  /** Zustand einer Frage in der laufenden Runde ('wartet', 'offen', 'aufgeloest') oder ''. */
  const frageStand = (id) => { const r = rundeStand(); const x = r ? r.fragen.filter((q) => q.id === id)[0] : null; return x || null; };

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

  // Tipprunde: was auf den Folien aus dem Stand der Runde entsteht ---------------------------------------------

  /** Inhalt nur ersetzen, wenn er sich geändert hat (der Stand kommt alle paar Sekunden, Balken sollen nicht neu starten). */
  function fuellenWennNeu(e, bild, bau) {
    if (e.dataset.bild === bild) return;
    e.dataset.bild = bild;
    S.fuellen(e, bau());
  }

  /**
   * Namen als Plaketten in `e`. Kommt nur jemand dazu, wird nur die neue Plakette angehängt (sie ploppt auf, die anderen
   * bleiben ruhig stehen); sonst neu gebaut. Ohne Namen steht `leer` da.
   */
  function personen(e, namen, leer) {
    const da = Array.from(e.querySelectorAll('.praes-person')).map((x) => x.textContent);
    const plakette = (n) => h('span', { class: 'praes-person', text: n });
    if (!namen.length) {
      if (da.length || !e.firstChild) S.fuellen(e, h('span', { class: 'praes-leise praes-puls', text: leer }));
      return;
    }
    if (da.length && da.length <= namen.length && da.every((n, i) => namen[i] === n)) e.append(...namen.slice(da.length).map(plakette));
    else S.fuellen(e, namen.map(plakette));
  }

  /** Erste Folie: Knopf zum Starten bzw. wer dabei ist. */
  function mitratenZeichnen(e) {
    const r = mitRunde ? rundeStand() : null;
    fuellenWennNeu(e, JSON.stringify([!!r, startet, rundeFehler]), () => {
      if (r) {
        return [h('p', { class: 'praes-unter', text: 'Mitraten läuft. Öffnet jetzt die SATE-App am Handy.' }),
          h('p', { class: 'praes-dabei' }),
          h('button', { type: 'button', class: 'chip', text: 'Mitraten beenden', onclick: rundeBeenden })];
      }
      return [h('button', { type: 'button', class: 'chip', disabled: startet, text: startet ? 'Startet …' : 'Mitraten starten', onclick: rundeStarten }),
        rundeFehler ? h('p', { class: 'praes-unter praes-minus', role: 'alert', text: rundeFehler }) : null];
    });
    const dabei = e.querySelector('.praes-dabei');
    if (dabei && r) personen(dabei, r.dabei, 'Noch niemand dabei');
  }

  /** Alles, was vom Stand der Runde abhängt, auf den Folien nachziehen. */
  function rundeZeichnen() {
    if (!wurzel) return;
    const r = mitRunde ? rundeStand() : null;
    const m = wurzel.querySelector('.praes-mitraten');
    if (m) mitratenZeichnen(m);
    wurzel.querySelectorAll('.praes-getippt').forEach((e) => {
      const q = r ? r.fragen.filter((x) => x.id === e.dataset.frage)[0] : null;
      if (!r) { e.replaceChildren(); return; }
      // Wer getippt hat, erscheint als Plakette (der Name ploppt auf, sobald der Tipp da ist)
      personen(e, q ? q.getippt : [], 'Jetzt am Handy tippen');
      e.setAttribute('aria-label', q && q.getippt.length ? 'Getippt haben: ' + q.getippt.join(', ') : 'Noch kein Tipp');
    });
    wurzel.querySelectorAll('.praes-tippliste').forEach((e) => {
      const q = r ? r.fragen.filter((x) => x.id === e.dataset.frage)[0] : null;
      const frage = fragen.filter((x) => x.id === e.dataset.frage)[0];
      const einheit = frage && frage.einheit ? ' ' + frage.einheit : '';
      fuellenWennNeu(e, JSON.stringify(q ? [q.zustand, q.ergebnis] : null), () => {
        if (!q || q.zustand !== 'aufgeloest') return h('p', { class: 'praes-unter', text: 'Noch nicht aufgelöst.' });
        if (!q.ergebnis.length) return h('p', { class: 'praes-unter', text: 'Kein Tipp abgegeben.' });
        // Der beste Tipp steht oben und erscheint zuletzt
        const zeilen = q.ergebnis.slice(0, 8);
        return reihen(zeilen.map((x, i) => ({ name: x.name, nr: i + 1, wert: x.punkte, klasse: i === 0 ? 'hell' : '', sieger: i === 0 && x.punkte > 0, spaet: zeilen.length - 1 - i,
          text: frage && frage.optionen ? frage.optionen[x.tipp] || '' : zahl(x.tipp) + einheit, zusatz: h('span', { class: 'praes-trend praes-plus', text: '+' + zahl(x.punkte) }) })), 'Tipps, der beste zuerst', 100);
      });
    });
    // Frage mit Auswahl: nach der Auflösung steht über jeder Option, wer sie getippt hat
    wurzel.querySelectorAll('.praes-folie[data-frage] .praes-stimmen').forEach((e) => {
      const q = r ? r.fragen.filter((x) => x.id === e.closest('.praes-folie').dataset.frage)[0] : null;
      const namen = q && q.zustand === 'aufgeloest' ? q.ergebnis.filter((x) => String(x.tipp) === e.dataset.option).map((x) => x.name) : [];
      fuellenWennNeu(e, namen.join('|'), () => namen.map((n) => h('span', { class: 'praes-stimme', text: n })));
    });
    const b = wurzel.querySelector('.praes-bestliste');
    if (b) {
      fuellenWennNeu(b, JSON.stringify(r ? r.rangliste : null), () => {
        const liste = r ? r.rangliste.filter((x) => x.tipps > 0) : [];
        if (!liste.length) return h('p', { class: 'praes-unter', text: 'Noch keine Punkte.' });
        // Von hinten nach vorn: Platz 1 erscheint zuletzt
        const zeilen = liste.slice(0, 8);
        return reihen(zeilen.map((x, i) => ({ name: x.name, nr: x.platz, wert: x.punkte, klasse: x.platz === 1 ? 'hell' : '', sieger: x.platz === 1 && x.punkte > 0, spaet: zeilen.length - 1 - i,
          text: zahl(x.punkte) + (x.punkte === 1 ? ' Punkt' : ' Punkte') })), 'Bestenliste');
      });
    }
    // Sieger-Folie (seit v61): wer vorn liegt, mit Punkten; bei Gleichstand alle
    const siegerName = wurzel.querySelector('.praes-siegername');
    if (siegerName) {
      const vorn = r ? r.rangliste.filter((x) => x.platz === 1 && x.tipps > 0 && x.punkte > 0) : [];
      const namen = vorn.map((x) => x.name);
      siegerName.textContent = !namen.length ? 'Niemand' : namen.length > 1 ? namen.slice(0, -1).join(', ') + ' und ' + namen[namen.length - 1] : namen[0];
      wurzel.querySelector('.praes-siegerpunkte').textContent = vorn.length ? 'mit ' + zahl(vorn[0].punkte) + (vorn[0].punkte === 1 ? ' Punkt' : ' Punkten') : 'Diesmal hat niemand gepunktet.';
      wurzel.querySelector('.praes-siegertitel').textContent = namen.length > 1 ? 'Gewonnen haben' : 'Gewonnen hat';
      // Ohne Sieger kein Pokal und kein Konfetti
      siegerName.closest('.praes-folie').classList.toggle('praes-ohne', !namen.length);
    }
  }

  /**
   * Konfetti für die Sieger-Folie (Mark: „Pokal oder Tröten-Smiley“): Zeichen, die von oben herunterfallen. Bei jedem
   * Betreten der Folie neu, damit es wieder regnet. Lage, Tempo und Größe per CSSOM (die CSP erlaubt keine style-Attribute).
   */
  function konfetti(f) {
    const e = f ? f.querySelector('.praes-konfetti') : null;
    if (!e) return;
    if (ruhig()) { e.replaceChildren(); return; }
    const ZEICHEN = ['🎉', '🥂', '✨', '🏆', '🎉', '🍾', '✨', '🎉'];
    S.fuellen(e, Array.from({ length: 34 }, (x, i) => {
      const z = h('span', { text: ZEICHEN[i % ZEICHEN.length] });
      z.style.setProperty('--x', ((i * 29 + 7) % 100) + '%');
      z.style.setProperty('--zeit', (3.2 + ((i * 7) % 12) / 4) + 's');
      z.style.setProperty('--ab', (((i * 11) % 30) / 9) + 's');
      z.style.setProperty('--gross', (0.8 + ((i * 5) % 7) / 6) + '');
      return z;
    }));
  }

  async function rundeStarten(ev) {
    if (ev) ev.stopPropagation();
    if (!S.runde || startet || !fragen.length) return;
    const nr = ++startNr;
    startet = true;
    rundeFehler = '';
    rundeZeichnen();
    eigene = true; // die Antwort bringt den Stand, bevor dieses Versprechen erfüllt ist
    const e = await S.runde.starten('Jahresrückblick ' + gezeigt, fragen);
    // Inzwischen geschlossen (oder neu geöffnet): Die Runde gehört zu keiner laufenden Präsentation mehr, also gleich wieder beenden
    if (nr !== startNr || !wurzel) { if (e.ok && e.runde) S.runde.beenden(e.runde.id); return; }
    startet = false;
    if (!e.ok) { eigene = false; rundeFehler = e.meldung || 'Das Mitraten ließ sich nicht starten.'; }
    rundeGeaendert();
  }

  /**
   * Die Runde auf den Stand der gezeigten Folie bringen: Ist deren Zahl verhüllt, ist ihre Frage offen für Tipps; steht die
   * Zahl da, ist sie aufgelöst. Läuft nach jedem Folienwechsel und nach jedem Abruf, so holt sich ein Befehl, der nicht
   * ankam, von selbst nach. Solange ein Befehl unterwegs ist, wartet der nächste.
   */
  function rundeAbgleichen() {
    if (!wurzel || !mitRunde || !leitet() || befehle > 0) return;
    const f = folien[stelle];
    const id = f ? f.dataset.frage : '';
    let p = null;
    // Zuerst, was schon auf einer Folie zu sehen war und noch nicht aufgelöst ist (auch wenn inzwischen weitergeblättert wurde)
    aufzuloesen = aufzuloesen.filter((x) => { const q = frageStand(x); return !!q && q.zustand !== 'aufgeloest'; });
    if (aufzuloesen.length) p = S.runde.aufloesen(aufzuloesen[0]);
    else if (id) {
      const q = frageStand(id);
      const dran = rundeStand().aktiv === id;
      if (f.classList.contains('verdeckt')) { if (!q || q.zustand !== 'offen' || !dran) p = S.runde.frage(id); }
      else if (!dran) p = S.runde.frage(id); // zurück auf einer aufgelösten Frage: Die Handys zeigen wieder diese
    } else if (f && (f.classList.contains('praes-bestenliste') || f.classList.contains('praes-sieger')) && !rundeStand().finale) {
      p = S.runde.finale(); // Bestenliste auf der Folie: Jetzt sehen sie auch die Handys, samt Sieger
    }
    if (!p) return;
    befehle++;
    // Nach einem Erfolg gleich weiter abgleichen; nach einem Fehler erst mit dem nächsten Abruf (sonst liefe ohne Netz eine Schleife)
    p.then((e) => { befehle = Math.max(0, befehle - 1); if (e && e.ok) rundeAbgleichen(); }, () => { befehle = Math.max(0, befehle - 1); });
  }

  function rundeBeenden(ev) {
    if (ev) ev.stopPropagation();
    eigene = false;
    if (leitet()) S.runde.beenden(); // die Antwort kommt über rundeGeaendert und baut die Folien ohne Runde
  }

  /** Neuer Stand der Runde (runde.js ruft das nach jedem Abruf): Folien mit oder ohne Tipp-Folien, Inhalte nachziehen. */
  function rundeGeaendert() {
    if (!wurzel) return;
    // Eine Runde, die nicht von hier stammt (z. B. Seite neu geladen): beenden, diese Präsentation beginnt ohne
    if (leitet() && !eigene && !startet) { S.runde.beenden(); return; }
    const an = leitet() && eigene;
    if (an !== mitRunde) {
      aufzuloesen = []; // gehört zur Runde von eben, nicht zu einer neuen
      // Mit Runde aus genau den Zahlen, deren Lösungen beim Start mitgingen; ohne Runde wieder aus dem neuesten Stand
      const d = an && gebaut ? gebaut : S.jahresZahlen(gezeigt);
      if (d) umbauen(d);
    }
    rundeZeichnen();
    rundeAbgleichen();
  }

  /** Balken, der sich aufbaut: Breite bzw. Höhe in Prozent und die Verzögerung per CSSOM (die CSP erlaubt keine style-Attribute). */
  function balken(klasse, anteil, hoch, nr) {
    const e = h('i', { class: 'praes-wachs ' + (hoch ? 'hoch ' : '') + (klasse || '') });
    e.style[hoch ? 'height' : 'width'] = Math.max(0, Math.min(100, anteil)).toFixed(1) + '%';
    e.style.setProperty('--i', String(nr || 0));
    return e;
  }

  /** Zeilen mit Balken: [{ name, wert, text, klasse, zusatz }], der größte Wert füllt die Breite. */
  function reihen(liste, titel, fest) {
    const hoch = typeof fest === 'number' ? fest : liste.reduce((x, r) => Math.max(x, Math.abs(r.wert)), 0);
    return h('div', { class: 'praes-rang', role: 'img', 'aria-label': titel + ': ' + liste.map((r) => r.name + ' ' + r.text).join(', ') },
      liste.map((r, i) => {
        const z = h('div', { class: 'praes-reihe' + (r.klasse ? ' ' + r.klasse : '') + (r.geheim ? ' geheim-zeile' : '') + (r.sieger ? ' sieger' : '') },
          h('span', { class: 'praes-name' }, r.nr ? h('span', { class: 'praes-nr', text: String(r.nr) }) : null, r.name),
          h('span', { class: 'praes-strich' }, balken(r.klasse, hoch > 0 ? (Math.abs(r.wert) / hoch) * 100 : 0, false, i)),
          h('span', { class: 'praes-menge' }, r.text, r.zusatz || null));
        // Tipps und Bestenliste (v59): Die Zeilen erscheinen nacheinander, `spaet` = wie viele vor dieser dran sind
        if (typeof r.spaet === 'number') z.style.setProperty('--r', String(r.spaet));
        return z;
      }));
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

  /**
   * Der beste Monat des Jahres (seit v60 für zwei Fragen): die meisten Flaschen, bei Gleichstand der frühere. Ohne zwei
   * vergangene Monate oder ohne Flaschen null. `namen` = die Monate bis heute (die Optionen zum Antippen).
   */
  function besterMonat(d) {
    const werte = d.monate.filter((m) => !m.zukunft).map((m) => (m.dieses && istZahl(m.dieses.flaschen) ? m.dieses.flaschen : 0));
    const top = Math.max.apply(null, werte.concat([0]));
    if (werte.length < 2 || !(top > 0)) return null;
    const index = werte.indexOf(top);
    const m = d.monate[index];
    const namen = d.monate.slice(0, werte.length).map((x) => H.monatName(x.monat));
    // Gleichstand: weitere Monate mit genauso vielen Flaschen sind genauso richtig
    const auch = werte.map((w, i) => (w === top && i !== index ? i : -1)).filter((i) => i >= 0);
    // Punkte je Monat (seit v61, Mark: ganz oder gar nicht war „zu extrem“): so viel Prozent der Flaschen des besten Monats
    // der getippte hatte. Wer den zweitbesten Monat tippt, liegt damit so knapp daneben wie bei einer Zahl.
    const punkte = werte.map((w) => (w === top ? 100 : Math.max(0, Math.min(99, Math.round((w / top) * 100)))));
    return { index: index, auch: auch, punkte: punkte, flaschen: top, werte: werte, name: H.monatName(m.monat), namen: namen,
      wort: [namen[index]].concat(auch.map((i) => namen[i])).join(' und '),
      vorjahr: m.vorjahr && istZahl(m.vorjahr.flaschen) ? m.vorjahr.flaschen : null };
  }

  /**
   * „Welcher Monat war der beste?“ (seit v60, Mark: „cool und anschaulich, auch die Auflösung“): Unter dem Rauch wechseln
   * die Monatsnamen, darunter stehen alle Monate als gleich hohe, graue Säulen. Die Auflösung: Der Name bleibt stehen, die
   * Säulen wachsen auf ihre echte Höhe, der beste Monat leuchtet; mit Tipprunde erscheint über jedem Monat, wer ihn getippt
   * hat. Zahlen stehen hier noch keine (die Flaschen des Monats sind die nächste Frage).
   */
  function rateMonatFolie(d, bm, zeile) {
    return folie('praes-bestermonat praes-mitte',
      label('Welcher Monat war der beste?'),
      h('p', { class: 'praes-zahl praes-wort' }, h('span', { class: 'praes-dreh', 'data-ziel': bm.wort, 'data-wahl': bm.namen.join('|'), text: bm.wort }),
        h('span', { class: 'praes-rauch', 'aria-hidden': 'true' }, h('i', {}), h('i', {}), h('i', {}), h('i', {}))),
      zeile,
      h('div', { class: 'praes-saeulen praes-ratebild', role: 'img', 'aria-label': 'Flaschen je Monat ' + d.jahr + ', am meisten im ' + bm.wort },
        bm.werte.map((w, i) => h('div', { class: 'praes-saeule' + (i === bm.index || bm.auch.indexOf(i) >= 0 ? ' beste' : '') },
          h('div', { class: 'praes-stimmen', 'data-option': String(i) }),
          h('div', { class: 'praes-paar' }, balken('', (w / bm.flaschen) * 100, true, i)),
          h('span', { class: 'praes-monat', text: MONATE[Number(d.monate[i].monat.slice(5, 7)) - 1] })))));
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
    fragen = [];
    /**
     * Folie zum Mitraten, die auch eine Frage der Tipprunde ist. Mit laufender Runde folgt ihr eine Folie mit den Tipps.
     * `f` null (die Zahl gibt es nicht) → nichts.
     */
    const quiz = (f, id, titel, einheit, loesung, vorzeichen, optionen, optionPunkte) => {
      if (!f) return [];
      raetsel(f);
      f.dataset.frage = id;
      const frage = { id: id, titel: titel, einheit: einheit || '', vorzeichen: !!vorzeichen, loesung: Math.round(loesung) };
      // Frage mit Auswahl (seit v60): die Lösung ist die Nummer der richtigen Option
      if (optionen) frage.optionen = optionen;
      if (optionen && optionPunkte) frage.punkte = optionPunkte;
      fragen.push(frage);
      return mitRunde ? [f, folie('praes-tipps-' + id + ' praes-tipps', label('Eure Tipps'),
        unter(h('strong', { text: titel }), optionen ? ' ' + optionen.filter((o, i) => i === frage.loesung || (optionPunkte && optionPunkte[i] === 100)).join(' und ')
          : ': ' + zahl(loesung) + (einheit ? ' ' + einheit : '')),
        h('div', { class: 'praes-tippliste', 'data-frage': id }),
        optionen && optionPunkte ? h('p', { class: 'praes-klein', text: 'Punkte: so viel Prozent der Flaschen des besten Monats hatte der getippte Monat' }) : null)] : [f];
    };
    /** Zeile unter der verhüllten Zahl: wer schon getippt hat (nur mit Runde, füllt rundeZeichnen). */
    const getippt = (id) => (mitRunde ? h('p', { class: 'praes-unter praes-getippt', 'data-frage': id }) : null);
    const su = d.summe;
    const v = d.vergleich;
    const g = d.gewinn;
    const jahrWahl = d.jahre.length > 1 && !mitRunde ? h('div', { class: 'praes-jahre', role: 'group', 'aria-label': 'Jahr' }, d.jahre.map((j) => h('button', {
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
    // Seit v59: neue Kunden (im Vergleichsfenster des Vorjahrs keine Flaschen) und die Einsätze mit der Ape
    const neue = v ? d.kunden.filter((x) => x.neu && x.flaschen > 0) : [];
    const ape = d.ape && d.ape.einsaetze.length ? d.ape : null;
    const gewinnTitel = g ? 'Gewinn ' + d.jahr + (g.unvollstaendig ? ', unvollständig' : g.fertig ? '' : ', vorläufig') : '';
    // Seit v60 (Mark): vier weitere Fragen: bester Monat (zum Antippen), seine Flaschen, Preis pro Flasche in Cent, neue Kunden
    const bm = besterMonat(d);
    const monatTitel = bm ? 'Flaschen im ' + bm.name + ' ' + d.jahr : '';
    const preis = su && istZahl(su.proFlasche) && su.proFlasche > 0 ? Math.round(su.proFlasche * 100) : null;
    return [].concat(
      folie('praes-titel',
        h('img', { class: 'praes-logo', src: 'bilder/logo.png', alt: 'SATE' }),
        h('h1', { class: 'praes-haupt' }, h('strong', { text: 'Jahresrückblick' }), ' ' + d.jahr),
        unter(d.laeuft ? 'Stand ' + H.datumText(d.heute) : 'Das ganze Jahr'),
        jahrWahl,
        S.runde ? h('div', { class: 'praes-mitraten' }) : null),
      quiz(su ? folie('praes-flaschen praes-mitte', label('Verkaufte Flaschen ' + d.jahr), gross(su.flaschen), getippt('flaschen'),
        geheim(v ? trend(v.flaschen, v.jahr, d.laeuft ? v.bis : null) : null),
        jahresSaeulen(d.reihe, d.jahr, 'flaschen', (x) => zahl(x), 'Flaschen')) : null, 'flaschen', 'Verkaufte Flaschen ' + d.jahr, '', su ? su.flaschen : 0),
      quiz(su ? folie('praes-umsatz praes-mitte', label('Umsatz ' + d.jahr), gross(su.umsatz, '€'), getippt('umsatz'),
        geheim(v ? trend(v.umsatz, v.jahr, d.laeuft ? v.bis : null) : null),
        jahresSaeulen(d.reihe, d.jahr, 'umsatz', (x) => H.euroFormat(x), 'Umsatz')) : null, 'umsatz', 'Umsatz ' + d.jahr, '€', su ? su.umsatz : 0),
      quiz(bm ? rateMonatFolie(d, bm, getippt('monat')) : null, 'monat', 'Welcher Monat war der beste?', '', bm ? bm.index : 0, false, bm ? bm.namen : null, bm ? bm.punkte : null),
      quiz(bm ? folie('praes-monatflaschen praes-mitte', label(monatTitel), gross(bm.flaschen), getippt('monatflaschen'),
        geheim(istZahl(bm.vorjahr) && bm.vorjahr > 0 ? 'Im ' + bm.name + ' ' + (d.jahr - 1) + ' waren es ' + zahl(bm.vorjahr) : null)) : null,
      'monatflaschen', monatTitel, '', bm ? bm.flaschen : 0),
      monatsFolie(d),
      verlaufFolie(d),
      kanaele.length ? folie('praes-kanaele', label('Wo wir verkaufen'), reihen(kanaele, 'Kanäle nach Flaschen'), vortext ? unter('Anteil an den Flaschen, daneben die ' + vortext) : null) : null,
      // Unterwegs mit der Ape: je Einsatz (im Sheet der Kunde im Kanal „Ape“) die Flaschen, der größte zuerst
      ape ? folie('praes-ape', label('Mit der Ape unterwegs ' + d.jahr),
        reihen(ape.einsaetze.slice(0, 5).map((x, i) => ({ name: x.name, nr: i + 1, wert: x.flaschen, klasse: i === 0 ? 'hell' : '', text: zahl(x.flaschen) })), 'Einsätze der Ape nach Flaschen'),
        unter(h('strong', { text: zahl(ape.flaschen) + ' Flaschen' }), ape.einsaetze.length === 1 ? ' bei einem Einsatz' : ' bei ' + zahl(ape.einsaetze.length) + ' Einsätzen')) : null,
      // Preis pro Flasche: Umsatz geteilt durch Flaschen über alle Kanäle, also samt der höheren Preise bei Einsätzen der Ape
      quiz(preis !== null ? folie('praes-preis praes-mitte', label('Cent pro Flasche im Schnitt ' + d.jahr), gross(preis, 'Cent'), getippt('preis'),
        jahresSaeulen(d.reihe, d.jahr, 'preis', (x) => zahl(x) + ' Cent', 'Umsatz pro Flasche'),
        h('p', { class: 'praes-klein', text: 'Umsatz geteilt durch Flaschen: netto, mit Pfand, alle Kanäle samt Ape' })) : null, 'preis', 'Cent pro Flasche im Schnitt ' + d.jahr, 'Cent', preis || 0),
      quiz(su && istZahl(su.kunden) && su.kunden > 0 ? folie('praes-kundenzahl praes-mitte', label('Kunden ' + d.jahr), gross(su.kunden), getippt('kunden'),
        jahresSaeulen(d.reihe, d.jahr, 'kunden', (x) => zahl(x), 'Kunden')) : null, 'kunden', 'Kunden ' + d.jahr, '', su ? su.kunden : 0),
      // Neue Kunden: erst die Zahl zum Raten, dann wer es ist; die größten Kunden (mit „neu“ daneben) erst danach
      quiz(v ? folie('praes-neuzahl praes-mitte', label('Neue Kunden ' + d.jahr), gross(neue.length), getippt('neue'),
        h('p', { class: 'praes-klein', text: 'Neu heißt: ' + v.jahr + ' noch nichts gekauft' })) : null, 'neue', 'Neue Kunden ' + d.jahr, '', neue.length),
      neue.length ? folie('praes-neu', label('Neu dabei ' + d.jahr),
        reihen(neue.slice(0, 5).map((x, i) => ({ name: x.name, nr: i + 1, wert: x.flaschen, klasse: i === 0 ? 'hell' : '', text: zahl(x.flaschen) })), 'Neue Kunden nach Flaschen'),
        unter(neue.length > 5 ? 'Flaschen, die fünf größten von ' + zahl(neue.length) + ' neuen Kunden' : 'Flaschen')) : null,
      kunden.length ? folie('praes-kunden', label('Unsere größten Kunden ' + d.jahr), reihen(kunden, 'Kunden nach Flaschen'), vortext ? unter('Flaschen, daneben die ' + vortext) : null) : null,
      quiz(g ? folie('praes-gewinn praes-mitte', label(gewinnTitel),
        gross(g.gewinn, '€', g.gewinn < 0 ? 'praes-minus' : ''), getippt('gewinn'),
        // Die Jahre als Säulen, auch unter der Nulllinie; die Säule des Jahres erscheint erst mit der Auflösung
        bildJahre, bildJahre && sternchen ? h('p', { class: 'praes-fussnote', text: '* vorläufig' }) : null) : null, 'gewinn', gewinnTitel, '€', g ? g.gewinn : 0, true),
      g && istZahl(g.einnahmen) && istZahl(g.kosten) && g.einnahmen > 0 ? folie('praes-geld', label('Einnahmen und Kosten ' + d.jahr), reihen([
        { name: 'Einnahmen', wert: g.einnahmen, text: H.euroFormat(g.einnahmen), klasse: 'hell' },
        { name: 'Kosten', wert: Math.max(0, g.kosten), text: H.euroFormat(g.kosten), klasse: '' },
        { name: 'Gewinn', wert: Math.abs(g.gewinn), text: H.euroFormat(g.gewinn), klasse: g.gewinn < 0 ? 'rot' : '' }], 'Einnahmen, Kosten und Gewinn')) : null,
      d.kategorien.length ? folie('praes-kosten', label('Wohin das Geld geht ' + d.jahr),
        reihen(d.kategorien.map((x, i) => ({ name: x.name || 'Ohne Namen', wert: x.netto, text: H.euroFormat(x.netto), klasse: i === 0 ? 'hell' : '' })), 'Sonstige Kosten nach Kategorie'),
        unter('Sonstige Kosten, die größten Posten')) : null,
      // Der Bestand steht gleich da (Mark: hier braucht es kein Raten)
      istZahl(d.bestand) ? folie('praes-lager praes-mitte', label('Im Lager'), gross(d.bestand, 'Flaschen'), unter('Stand ' + H.datumText(d.heute))) : null,
      mitRunde ? folie('praes-bestenliste', label('Bestenliste'), h('div', { class: 'praes-bestliste' }),
        unter('Bis zu 100 Punkte je Frage: je näher an der Lösung, desto mehr')) : null,
      // Wer gewonnen hat, groß mit Pokal und Konfetti (seit v61); füllt rundeZeichnen, das Konfetti startet gehe()
      mitRunde ? folie('praes-sieger', h('p', { class: 'praes-pokal', 'aria-hidden': 'true', text: '🏆' }),
        h('p', { class: 'praes-label praes-siegertitel', text: 'Gewonnen hat' }),
        h('h1', { class: 'praes-haupt praes-siegername' }), h('p', { class: 'praes-unter praes-siegerpunkte' }),
        h('div', { class: 'praes-konfetti', 'aria-hidden': 'true' })) : null,
      folie('praes-ende', h('img', { class: 'praes-logo', src: 'bilder/logo.png', alt: 'SATE' }), h('h1', { class: 'praes-haupt' }, h('strong', { text: 'Trink' }), ' SATE!'), unter('Danke.')),
    ).filter(Boolean);
  }

  /** Die großen Zahlen der gezeigten Folie von 0 hochzählen (bei „Bewegung reduzieren“ stehen sie gleich da). */
  function zaehlen(f) {
    cancelAnimationFrame(lauf);
    drehen(f);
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

  /**
   * Auflösung eines Worts (seit v60, „Welcher Monat war der beste?“): Die Optionen laufen noch ein paarmal durch, immer
   * langsamer, dann bleibt die richtige stehen. Bei „Bewegung reduzieren“ steht sie gleich da.
   */
  function drehen(f) {
    clearTimeout(drehUhr);
    const e = f ? f.querySelector('.praes-dreh') : null;
    if (!e) return;
    const wahl = (e.dataset.wahl || '').split('|').filter(Boolean);
    if (ruhig() || wahl.length < 2) { e.textContent = e.dataset.ziel; return; }
    let n = 0;
    const schritt = () => {
      if (!wurzel || !wurzel.contains(e)) return;
      if (n >= 9) { e.textContent = e.dataset.ziel; return; }
      e.textContent = wahl[(wahl.indexOf(e.textContent) + 1 + Math.floor(Math.random() * (wahl.length - 1))) % wahl.length];
      n++;
      drehUhr = setTimeout(schritt, 60 + n * 22);
    };
    schritt();
  }

  /** Unter dem Rauch wechseln Ziffern, solange die Zahl verhüllt ist (nichts davon ist die echte Zahl). */
  function flimmern(f) {
    clearInterval(flimmer);
    flimmer = 0;
    clearTimeout(drehUhr);
    const ziele = f ? Array.from(f.querySelectorAll('.praes-zaehl')) : [];
    // Ein verhülltes Wort: Die Optionen wechseln zufällig durch (welche gerade dasteht, sagt nichts)
    const wort = f ? f.querySelector('.praes-dreh') : null;
    if (wort) {
      const wahl = (wort.dataset.wahl || '').split('|').filter(Boolean);
      const wechseln = () => { wort.textContent = wahl[Math.floor(Math.random() * wahl.length)] || ''; };
      wechseln();
      if (!ruhig()) flimmer = setInterval(wechseln, 140);
      return;
    }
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
      // Eine Frage, die in der Runde schon aufgelöst ist, wird nicht noch einmal verhüllt (am Handy steht die Lösung)
      const schonAuf = mitRunde && !!f.dataset.frage && ((frageStand(f.dataset.frage) || {}).zustand === 'aufgeloest' || aufzuloesen.indexOf(f.dataset.frage) >= 0);
      const zu = da && !!verhuellt && f.dataset.raetsel === 'ja' && !schonAuf;
      f.classList.toggle('aktiv', da);
      // Eine Folie, die gerade verlassen wird, bleibt verhüllt, bis sie ausgeblendet ist (Codex v56)
      if (da) f.classList.toggle('verdeckt', zu);
      f.classList.toggle('offen', da && !zu);
      f.setAttribute('aria-hidden', da ? 'false' : 'true');
      f.inert = !da; // Knöpfe einer ausgeblendeten Folie (Jahreswahl) sind nicht erreichbar (Codex v54)
      // Solange verhüllt, lesen Vorleser weder die wechselnden Ziffern noch das, was die Zahl verriete
      f.querySelectorAll('.praes-zahl, .geheim, .praes-rang, .praes-jahre-bild, .praes-ratebild, svg').forEach((e) => { if (zu) e.setAttribute('aria-hidden', 'true'); else if (!e.classList.contains('praes-rauch') && !e.classList.contains('vorab')) e.removeAttribute('aria-hidden'); });
    });
    if (!wurzel.contains(document.activeElement) || (document.activeElement.closest && document.activeElement.closest('.praes-folie:not(.aktiv)'))) wurzel.focus({ preventScroll: true });
    wurzel.querySelectorAll('.praes-punkt').forEach((p, i) => p.classList.toggle('aktiv', i === stelle));
    const f = folien[stelle];
    const zu = f.classList.contains('verdeckt');
    wurzel.querySelector('.praes-stelle').textContent = 'Folie ' + (stelle + 1) + ' von ' + folien.length + (zu ? '. Die Zahl ist noch verhüllt, weiter löst auf.' : '');
    cancelAnimationFrame(lauf);
    if (zu) flimmern(f); else { flimmern(null); zaehlen(f); }
    konfetti(f);
    // Tipprunde: verhüllt ist die Frage offen für Tipps, sobald die Zahl dasteht, ist sie aufgelöst
    if (mitRunde && f.dataset.frage && !zu && aufzuloesen.indexOf(f.dataset.frage) < 0) aufzuloesen.push(f.dataset.frage);
    rundeAbgleichen();
  }

  /**
   * Die Folien neu bauen (neue Zahlen, Runde gestartet oder beendet) und an derselben Stelle bleiben: Dieselbe Folie
   * behält ihren Zustand; gibt es sie nicht mehr, beginnt die Ersatzfolie verhüllt.
   */
  function umbauen(d) {
    const name = folien[stelle] ? folien[stelle].className.split(' ')[1] : '';
    const zu = !!folien[stelle] && folien[stelle].classList.contains('verdeckt');
    const f = document.activeElement;
    const jahrFokus = f && f.closest && f.closest('.praes-jahre') ? f.textContent : '';
    mitRunde = leitet() && eigene;
    gebaut = d;
    folien = bauen(d);
    wurzel.querySelector('.praes-buehne').replaceChildren(...folien);
    wurzel.querySelector('.praes-punkte').replaceChildren(...folien.map(() => h('span', { class: 'praes-punkt' })));
    rundeZeichnen();
    const neu = folien.findIndex((x) => x.classList.contains(name));
    gehe(neu >= 0 ? neu : Math.min(stelle, folien.length - 1), neu >= 0 ? zu : true);
    const knopf = jahrFokus ? Array.from(wurzel.querySelectorAll('.praes-folie.aktiv .praes-jahre button')).find((b) => b.textContent === jahrFokus) : null;
    if (knopf) knopf.focus({ preventScroll: true });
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
    if (startet || mitRunde) return false; // mit Tipprunde bleibt das Jahr, die Lösungen stehen fest
    gezeigt = jahr;
    abdruck = JSON.stringify(d);
    mitRunde = leitet() && eigene;
    gebaut = d;
    folien = bauen(d);
    stelle = 0;
    wurzel.querySelector('.praes-buehne').replaceChildren(...folien);
    wurzel.querySelector('.praes-punkte').replaceChildren(...folien.map(() => h('span', { class: 'praes-punkt' })));
    rundeZeichnen();
    gehe(0);
    // Der Knopf des gewählten Jahrs ist neu gebaut: Fokus zurück auf die Präsentation, nicht hinter sie (Codex v54)
    if (!wurzel.contains(document.activeElement)) wurzel.focus({ preventScroll: true });
    return true;
  }

  function taste(ev) {
    if (!wurzel) return;
    if (ev.key === 'Escape') { ev.preventDefault(); beendenFragen(); return; }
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
    if (!wurzel || document.fullscreenElement || wurzel.dataset.vollbild !== 'ja') return;
    // Mit laufender Tipprunde beendet Esc im Vollbild nur das Vollbild: Ein versehentlicher Druck soll die Runde nicht kosten
    if (mitRunde) { delete wurzel.dataset.vollbild; return; }
    beenden();
  }

  /** Beenden über Esc oder den Knopf: Mit laufender Tipprunde erst beim zweiten Mal (die Punkte wären sonst weg). */
  function beendenFragen() {
    if (!wurzel) return;
    if (!mitRunde || endeBereit) return beenden();
    endeBereit = true;
    const hinweis = wurzel.querySelector('.praes-hinweis');
    hinweis.textContent = 'Noch einmal beendet die Präsentation und das Mitraten.';
    hinweis.hidden = false;
    clearTimeout(endeUhr);
    endeUhr = setTimeout(() => { endeBereit = false; if (wurzel) wurzel.querySelector('.praes-hinweis').hidden = true; }, 4000);
  }

  function beenden() {
    if (!wurzel) return;
    const e = wurzel;
    wurzel = null;
    folien = [];
    cancelAnimationFrame(lauf);
    clearInterval(flimmer);
    flimmer = 0;
    clearTimeout(drehUhr);
    clearTimeout(endeUhr);
    endeBereit = false;
    // Tipprunde: endet mit der Präsentation, die anderen sehen wieder ihre Zahlen
    if (S.runde) { S.runde.hoeren(null); if (eigene && leitet()) S.runde.beenden(); }
    eigene = false;
    mitRunde = false;
    startet = false;
    startNr++;
    befehle = 0;
    aufzuloesen = [];
    gebaut = null;
    rundeFehler = '';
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
    buehneStand();
    if (!wurzel || gezeigt === null) return;
    // Mit Tipprunde bleiben die Folien, wie sie beim Start standen: Gewertet wird nach den Lösungen von da (Codex v59)
    if (mitRunde || startet) return;
    const d = S.jahresZahlen(gezeigt);
    // Gleiche Zahlen (z. B. ein Abruf ohne Neues): nichts anfassen, sonst zählte die offene Zahl noch einmal von vorn (Codex v57)
    if (!d || JSON.stringify(d) === abdruck) return;
    abdruck = JSON.stringify(d);
    umbauen(d);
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
      h('button', { type: 'button', class: 'rund praes-zu', 'aria-label': 'Präsentation beenden', onclick: beendenFragen }, S.icon('zu')),
      h('p', { class: 'praes-hinweis', role: 'status', hidden: true }),
      h('div', { class: 'praes-fuss' },
        h('button', { type: 'button', class: 'rund praes-pfeil', 'aria-label': 'Vorherige Folie', onclick: zurueck }, h('span', { class: 'chevron praes-links', 'aria-hidden': 'true' })),
        h('span', { class: 'praes-punkte', 'aria-hidden': 'true' }),
        h('button', { type: 'button', class: 'rund praes-pfeil', 'aria-label': 'Weiter', onclick: weiter }, h('span', { class: 'chevron', 'aria-hidden': 'true' })),
        h('span', { class: 'nur-vorlesen praes-stelle', role: 'status' })));
    document.body.append(wurzel);
    document.body.classList.add('praes-laeuft');
    zeigen(start);
    // Tipprunde: Stand mithören und gleich nachfragen (läuft noch eine alte eigene Runde, wird sie beendet)
    if (S.runde) { S.runde.hoeren(rundeGeaendert); S.runde.jetzt(); }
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

  // Bühne (seit v61, buehne.js): Mit #praesentation in der Adresse steht statt der App nur dieser Bildschirm da, ohne eine
  // einzige Zahl. Gedacht fürs Teilen des Bildschirms: erst teilen, dann starten; nach dem Ende steht wieder er da.
  function buehneStand() {
    const b = S.el('buehne-start');
    if (b) b.disabled = !(S.zustand && S.zustand.daten);
  }
  if (document.documentElement.classList.contains('buehne')) {
    const start = h('button', { type: 'button', id: 'buehne-start', class: 'knopf haupt', disabled: true, text: 'Präsentation starten' });
    start.addEventListener('click', () => { if (!S.praesentationStarten()) S.melden('Noch keine Zahlen geladen.', true); });
    document.body.append(h('section', { id: 'buehne', class: 'buehne-seite', 'aria-label': 'Präsentation' },
      h('img', { class: 'praes-logo', src: 'bilder/logo.png', alt: 'SATE' }),
      h('h1', { class: 'praes-haupt' }, h('strong', { text: 'Jahresrückblick' })),
      h('p', { class: 'praes-unter', text: 'Hier steht keine Zahl. Erst den Bildschirm teilen, dann starten.' }),
      start,
      h('button', { type: 'button', class: 'buehne-app', text: 'Zur App', onclick: () => {
        document.documentElement.classList.remove('buehne');
        S.el('buehne').remove();
        if (window.history && typeof window.history.replaceState === 'function') window.history.replaceState(null, '', window.location.pathname + window.location.search);
      } })));
    buehneStand();
  }

  // Knopf (nur auf breiten Bildschirmen sichtbar, style.css); das Jahr ist das in den Zahlen gewählte
  const knopf = S.el('praes-start');
  if (knopf) {
    knopf.addEventListener('click', () => {
      const z = S.zustand || {};
      if (!S.praesentationStarten(typeof z.verkaufJahr === 'number' ? z.verkaufJahr : undefined)) S.melden('Noch keine Zahlen geladen.', true);
    });
  }
})();
