// Tipprunde zur Präsentation (seit v59, Mark 2026-12-14: „wie bei Menti … Bestenliste … wie nah man dran war“ und ein
// Präsentationsmodus, in dem man am Handy „nichts mehr ablesen kann, sondern nur die Zahl eintippen“).
// Wer präsentiert (Leitung), startet die Runde aus der Präsentation (praesentation.js). Bei allen anderen (Gäste) legt
// sich dieser Modus über die App: Sie zeigt nur noch die Frage, ein Feld für den Tipp und nach der Auflösung Lösung,
// Punkte und Platz. Die Schnittstelle gibt Gästen solange keine Zahlen heraus (api/src/RundeLogik.js); der gespeicherte
// Stand auf dem Gerät wird beim Eintritt gelöscht und nach der Runde frisch geladen.
// Dieses Modul fragt den Stand der Runde ab (selten, solange keine läuft; alle paar Sekunden während einer Runde) und
// reicht ihn an die Präsentation weiter (S.runde.hoeren).
(function () {
  'use strict';

  const S = window.SATE;
  const H = S.H;
  const h = S.h;
  const Z = S.zustand;
  const K = S.SCHLUESSEL;
  const API_URL = (window.SATE_CONFIG || {}).apiUrl;
  const RUHE_MS = 30000;   // Abstand der Abrufe, solange keine Runde läuft
  const RUNDE_MS = 2500;   // Abstand während einer Runde (Leitung)
  const GAST_MS = 3000;    // Abstand während einer Runde (Gäste)
  const ZEITLIMIT_MS = 12000;
  const MAX_STELLEN = 9;   // so viele Ziffern nimmt das Tipp-Feld

  let stand = null;      // letzte Sicht der Schnittstelle (rundeSicht) oder null
  let wurzel = null;     // der Modus der Gäste, solange er die App verdeckt
  let uhr = 0;           // Uhr für den nächsten Abruf
  let unterwegs = false; // ein Abruf läuft
  let folge = 0;         // laufende Nummer der Anfragen: Eine ältere Antwort überschreibt keine neuere
  let gilt = 0;          // Nummer der Antwort, die gerade gilt
  let kette = Promise.resolve(); // Befehle der Leitung der Reihe nach
  let hoerer = null;     // die Präsentation
  let bild = '';         // was der Modus gerade zeigt (nur bei Änderung neu bauen, sonst verschwände die Eingabe)
  let aendern = false;   // „Ändern“ getippt: das Feld steht wieder da
  let fehlerText = '';   // Meldung im Modus (Tipp nicht angekommen)
  let sendet = false;
  // Schlüssel dieses Geräts für die Runde, die es leitet (seit v61): zufällig beim Start erzeugt, nur im Speicher der Seite.
  // Die Schnittstelle erkennt daran das Gerät mit der Präsentation; das Handy derselben Person ist ohne ihn ein Gast.
  let schluessel = '';
  let entwurf = null;    // der Tipp, der gerade gesendet wird bzw. nicht ankam: { frage, text, minus } (bleibt im Feld stehen)

  const zahl = (z) => H.zahlFormat(z, 0);
  const istGast = () => !!stand && stand.rolle === 'gast';
  const leitet = () => !!stand && stand.rolle === 'leitung';
  const praesLaeuft = () => typeof S.praesentationLaeuft === 'function' && S.praesentationLaeuft();

  /** Neuen Stand übernehmen (Antwort Nummer `nr`), Modus und Präsentation nachziehen. */
  function setzen(neu, nr) {
    if (nr < gilt) return;
    gilt = nr;
    const warGast = istGast();
    stand = neu && typeof neu === 'object' && (neu.rolle === 'gast' || neu.rolle === 'leitung') ? neu : null;
    if (istGast()) zeigen();
    else if (warGast || wurzel) verlassen();
    if (hoerer) hoerer(stand);
  }

  /**
   * Eine Anfrage der Runde. Rückgabe { ok, meldung, runde }. Die Antwort setzt den Stand. `code` und `sitzung`: Zugangscode
   * und Anmeldung, zu denen ein Befehl gehört (ein Rundenende beim Abmelden geht so noch mit dem alten Code hinaus). Gehört
   * die Antwort zu einer früheren Anmeldung, wird nichts übernommen, auch kein „Code ungültig“ (das beträfe das neue Konto).
   */
  async function senden(aktion, daten, code, sitzung) {
    const nr = ++folge;
    const meine = typeof sitzung === 'number' ? sitzung : Z.sitzung;
    const e = await S.anfrage(aktion, daten || {}, code, ZEITLIMIT_MS);
    if (meine !== Z.sitzung) return { ok: e.art === 'ok', meldung: '', runde: e.art === 'ok' ? e.daten.runde || null : null };
    if (e.art === 'ok') { setzen(e.daten.runde || null, nr); return { ok: true, meldung: '', runde: e.daten.runde || null }; }
    if (e.art === 'code') { S.codeUngueltig(e.meldung); return { ok: false, meldung: e.meldung }; }
    return { ok: false, meldung: e.meldung || 'Das hat nicht geklappt.' };
  }

  // Abruf -------------------------------------------------------------------------------------------------------

  function planen(ms) {
    clearTimeout(uhr);
    uhr = setTimeout(abrufen, ms);
  }

  const abstand = () => (istGast() ? GAST_MS : leitet() && praesLaeuft() ? RUNDE_MS : RUHE_MS);

  async function abrufen() {
    clearTimeout(uhr);
    if (unterwegs) return;
    if (!Z.code || document.hidden || navigator.onLine === false) return planen(abstand());
    unterwegs = true;
    // `puls`: Nur das Gerät, auf dem die Präsentation läuft, hält die eigene Runde am Leben
    try { await senden('rundeStand', leitet() && praesLaeuft() ? { puls: true } : {}); } finally { unterwegs = false; }
    planen(abstand());
  }

  // Modus der Gäste ---------------------------------------------------------------------------------------------

  /** Die App dahinter leeren: Was auf dem Gerät gespeichert oder schon geladen ist, soll niemand nachsehen können. */
  function leeren() {
    if (typeof S.praesentationBeenden === 'function') S.praesentationBeenden();
    // Auch später noch einmal: Eine Antwort von vor der Runde kann erst jetzt ankommen und gespeichert worden sein
    if (S.speicher.lesen(K.daten)) S.speicher.loeschen(K.daten);
    if (Z.daten || Z.verlauf) {
      Z.daten = null;
      Z.verlauf = null;
      Z.frisch = false;
      S.blattSchliessen(true);
      S.frageSchliessen();
      S.renderAlle();
    }
  }

  function zeigen() {
    leeren();
    if (!wurzel) {
      wurzel = h('section', { class: 'runde', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Präsentation läuft', tabindex: '-1' },
        h('header', { class: 'runde-kopf' }, h('img', { class: 'runde-logo', src: 'bilder/logo.png', alt: 'SATE' }), h('p', { class: 'runde-titel' })),
        h('div', { class: 'runde-mitte' }),
        h('footer', { class: 'runde-fuss' }, h('p', { class: 'runde-platz', role: 'status' }), h('p', { class: 'runde-hinweis', text: 'Solange die Präsentation läuft, zeigt die App keine Zahlen.' }),
          // Ausweg für die Person, die leitet (z. B. Laptop neu geladen: Er ist dann selbst nur Gast): die eigene Runde von hier beenden
          h('button', { type: 'button', class: 'runde-ende', hidden: true, text: 'Meine Runde beenden' })));
      wurzel.querySelector('.runde-ende').addEventListener('click', endeTippen);
      document.body.append(wurzel);
      document.body.classList.add('runde-laeuft');
      S.el('app').inert = true;
      S.el('leiste').inert = true;
      if (S.el('buehne')) S.el('buehne').inert = true; // der Startbildschirm der Präsentation liegt darunter (buehne.js)
      bild = '';
      aendern = false;
      fehlerText = '';
      entwurf = null;
      wurzel.focus({ preventScroll: true });
    }
    zeichnen();
  }

  /** „Meine Runde beenden“: erst beim zweiten Tippen (ein Versehen am eigenen Handy soll das Spiel nicht kosten). */
  let endeBereit = false;
  let endeUhr = 0;
  function endeTippen(ev) {
    const knopf = ev.currentTarget;
    if (!endeBereit) {
      endeBereit = true;
      knopf.textContent = 'Wirklich beenden? Noch einmal tippen';
      clearTimeout(endeUhr);
      endeUhr = setTimeout(() => { endeBereit = false; if (wurzel) knopf.textContent = 'Meine Runde beenden'; }, 4000);
      return;
    }
    endeBereit = false;
    clearTimeout(endeUhr);
    knopf.disabled = true;
    S.runde.beenden().then(() => { if (wurzel) { knopf.disabled = false; knopf.textContent = 'Meine Runde beenden'; } });
  }

  function verlassen() {
    if (!wurzel) return;
    wurzel.remove();
    wurzel = null;
    bild = '';
    document.body.classList.remove('runde-laeuft');
    S.el('app').inert = false;
    S.el('leiste').inert = false;
    if (S.el('buehne')) S.el('buehne').inert = false;
    // Die Zahlen sind wieder frei: frisch laden (der gespeicherte Stand ist gelöscht), auch den Verlauf fürs Lager
    if (Z.code && typeof S.laden === 'function') S.laden();
    if (Z.code && typeof S.verlaufLaden === 'function') S.verlaufLaden();
  }

  /** Text im Tipp-Feld → Zahl oder null (nur Ziffern zählen, Punkte sind Tausenderzeichen). */
  function tippLesen(text, minus) {
    const ziffern = String(text || '').replace(/\D/g, '').slice(0, MAX_STELLEN);
    if (!ziffern) return null;
    return (minus ? -1 : 1) * Number(ziffern);
  }

  /** Tipp senden: `feld` = das Zahlenfeld, oder bei einer Frage mit Auswahl `wahl` = die Nummer der Option. */
  async function tippSenden(frage, feld, minus, wahl) {
    const tipp = typeof wahl === 'number' ? wahl : tippLesen(feld.value, minus);
    if (tipp === null || sendet) return;
    sendet = true;
    fehlerText = '';
    entwurf = typeof wahl === 'number' ? { frage: frage.id, wahl: wahl } : { frage: frage.id, text: feld.value, minus: minus };
    bild = '';
    zeichnen();
    const e = await senden('rundeTipp', { runde: stand ? stand.id : '', frage: frage.id, tipp: tipp });
    sendet = false;
    if (e.ok) { aendern = false; entwurf = null; } else fehlerText = e.meldung;
    bild = '';
    if (wurzel) zeichnen();
  }

  /** Feld für den Tipp: große Ziffern mit Tausenderpunkten, bei Fragen mit Vorzeichen die Wahl Plus oder Minus. */
  function tippFeld(f) {
    // Ein Tipp, der nicht ankam, steht wieder im Feld (samt Vorzeichen)
    const alt = entwurf && entwurf.frage === f.id ? entwurf : null;
    let minus = alt ? alt.minus && f.vorzeichen : typeof f.tipp === 'number' && f.tipp < 0;
    const feld = h('input', { class: 'runde-feld', type: 'text', inputmode: 'numeric', autocomplete: 'off', enterkeyhint: 'send',
      'aria-label': 'Dein Tipp' + (f.einheit ? ' in ' + f.einheit : ''), placeholder: '0',
      value: alt ? alt.text : typeof f.tipp === 'number' ? zahl(Math.abs(f.tipp)) : '' });
    const knopf = h('button', { type: 'submit', class: 'knopf haupt', text: typeof f.tipp === 'number' ? 'Tipp ändern' : 'Tipp abgeben' });
    // Cent statt Euro (Mark: „eindeutig machen, dass man das in Cent eintragen muss“): Unter dem Feld steht beim Tippen
    // mit, wie viel Euro das sind („152 Cent sind 1,52 €“), so fällt ein Tipp in Euro sofort auf
    const cent = f.einheit === 'Cent' ? h('p', { class: 'runde-cent', role: 'status' }) : null;
    const pruefen = () => {
      const z = tippLesen(feld.value, minus);
      knopf.disabled = z === null;
      if (cent) cent.textContent = z === null ? 'Bitte in Cent eingeben: 150 steht für 1,50 €' : zahl(z) + ' Cent sind ' + H.zahlFormat(z / 100, 2) + ' €';
    };
    feld.addEventListener('input', () => {
      const z = tippLesen(feld.value, false);
      feld.value = z === null ? '' : zahl(z);
      pruefen();
    });
    const wahl = (text, wert) => {
      const b = h('button', { type: 'button', class: 'chip', 'aria-pressed': minus === wert ? 'true' : 'false', text: text });
      b.addEventListener('click', () => {
        minus = wert;
        Array.from(b.parentNode.children).forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
      });
      return b;
    };
    pruefen();
    const form = h('form', { class: 'runde-form', novalidate: true },
      h('div', { class: 'runde-eingabe' }, feld, f.einheit ? h('span', { class: 'runde-einheit', text: f.einheit }) : null),
      f.vorzeichen ? h('div', { class: 'runde-vorzeichen', role: 'group', 'aria-label': 'Vorzeichen' }, wahl('Plus', false), wahl('Minus', true)) : null,
      cent,
      knopf);
    form.addEventListener('submit', (ev) => { ev.preventDefault(); tippSenden(f, feld, minus); });
    return form;
  }

  /**
   * Frage mit Auswahl (seit v60, z. B. „Welcher Monat war der beste?“): die Optionen als Raster zum Antippen, die gewählte
   * ist hervorgehoben, gesendet wird mit dem Knopf darunter.
   */
  function wahlFeld(f) {
    const alt = entwurf && entwurf.frage === f.id && typeof entwurf.wahl === 'number' ? entwurf.wahl : null;
    let wahl = alt !== null ? alt : typeof f.tipp === 'number' ? f.tipp : null;
    const knopf = h('button', { type: 'submit', class: 'knopf haupt', disabled: wahl === null, text: typeof f.tipp === 'number' ? 'Tipp ändern' : 'Tipp abgeben' });
    const raster = h('div', { class: 'runde-wahl', role: 'group', 'aria-label': f.titel }, f.optionen.map((o, i) => {
      const b = h('button', { type: 'button', class: 'chip', 'aria-pressed': wahl === i ? 'true' : 'false', text: o });
      b.style.setProperty('--i', String(i));
      b.addEventListener('click', () => {
        wahl = i;
        Array.from(raster.children).forEach((x) => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
        knopf.disabled = false;
      });
      return b;
    }));
    const form = h('form', { class: 'runde-form', novalidate: true }, raster, knopf);
    form.addEventListener('submit', (ev) => { ev.preventDefault(); if (wahl !== null) tippSenden(f, null, false, wahl); });
    return form;
  }

  /** Großes Wort (die gewählte bzw. die richtige Option). */
  const wort = (text) => h('p', { class: 'runde-zahl runde-wort', text: text });

  /** Große Zahl; mit `zaehlt` zählt sie nach dem Einbau von 0 hoch (die Lösung taucht auf wie auf der Folie). */
  const gross = (wert, einheit, zaehlt) => h('p', { class: 'runde-zahl' },
    h('span', zaehlt ? { class: 'runde-ziffern', 'data-ziel': String(wert), text: zahl(wert) } : { class: 'runde-ziffern', text: zahl(wert) }),
    einheit ? h('span', { class: 'runde-einheit', text: ' ' + einheit }) : null);

  let lauf = 0;
  /** Die Lösung von 0 hochzählen (bei „Bewegung reduzieren“ steht sie gleich da). */
  function hochzaehlen() {
    cancelAnimationFrame(lauf);
    const e = wurzel ? wurzel.querySelector('.runde-ziffern[data-ziel]') : null;
    const ziel = e ? Number(e.dataset.ziel) : NaN;
    if (!e || !isFinite(ziel)) return;
    if (typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now();
    const schritt = (jetzt) => {
      const t = Math.min(1, (jetzt - start) / 1000);
      e.textContent = zahl(Math.round(ziel * (1 - Math.pow(1 - t, 3))));
      if (t < 1 && wurzel && wurzel.contains(e)) lauf = requestAnimationFrame(schritt);
    };
    e.textContent = zahl(0);
    lauf = requestAnimationFrame(schritt);
  }

  /** Was in der Mitte steht, je nach Stand der Frage. */
  function mitte(r) {
    const f = r.frage;
    if (r.finale) return finale(r);
    if (!f || f.zustand === 'wartet') {
      return [h('p', { class: 'runde-label', text: 'Du bist dabei' }),
        h('p', { class: 'runde-text', text: 'Gleich kommt die nächste Frage. Schau nach vorn.' })];
    }
    if (f.zustand === 'offen') {
      const getippt = typeof f.tipp === 'number';
      if (sendet) return [h('p', { class: 'runde-label', text: f.titel }), h('p', { class: 'runde-text' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), ' Tipp wird gesendet …')];
      if (getippt && !aendern) {
        return [h('p', { class: 'runde-label', text: f.titel }), h('p', { class: 'runde-klein', text: 'Dein Tipp' }),
          f.optionen ? wort(f.optionen[f.tipp] || '') : gross(f.tipp, f.einheit),
          f.einheit === 'Cent' ? h('p', { class: 'runde-cent', text: 'Das sind ' + H.zahlFormat(f.tipp / 100, 2) + ' €' }) : null,
          h('button', { type: 'button', class: 'knopf', text: 'Ändern', onclick: () => { aendern = true; bild = ''; zeichnen(); } })];
      }
      return [h('p', { class: 'runde-label', text: f.titel }), f.optionen ? wahlFeld(f) : tippFeld(f),
        fehlerText ? h('p', { class: 'fehler', role: 'alert', text: fehlerText }) : null];
    }
    // aufgelöst
    if (f.optionen) {
      // Bei einem Gleichstand stehen alle richtigen Optionen da
      const richtig = (Array.isArray(f.richtig) && f.richtig.length ? f.richtig : [f.loesung]).map((i) => f.optionen[i]).filter(Boolean);
      return [h('p', { class: 'runde-label', text: f.titel }), wort(richtig.join(' und ')),
        typeof f.tipp === 'number'
          ? h('p', { class: 'runde-text' }, 'Dein Tipp: ', h('strong', { text: f.optionen[f.tipp] || '' }), f.punkte === 100 ? ', Volltreffer' : f.punkte > 0 ? ', knapp daneben' : ', daneben')
          : h('p', { class: 'runde-text', text: 'Kein Tipp abgegeben.' }),
        h('p', { class: 'runde-punkte', text: '+' + zahl(f.punkte) + (f.punkte === 1 ? ' Punkt' : ' Punkte') })];
    }
    // Wie weit daneben: in Prozent, bei kleinen Lösungen (unter 10) als Zahl („2 daneben“), so wie auch gewertet wird
    const klein = Math.abs(f.loesung) < 10;
    const weg = typeof f.tipp === 'number' ? Math.abs(f.tipp - f.loesung) : null;
    const daneben = weg === null ? null : klein ? weg : weg / Math.abs(f.loesung) * 100;
    return [h('p', { class: 'runde-label', text: f.titel }), gross(f.loesung, f.einheit, true),
      typeof f.tipp === 'number'
        ? h('p', { class: 'runde-text' }, 'Dein Tipp: ', h('strong', { text: zahl(f.tipp) + (f.einheit ? ' ' + f.einheit : '') }),
          klein ? (weg === 0 ? ', Volltreffer' : ', ' + zahl(weg) + ' daneben') : daneben < 0.5 ? ', Volltreffer' : ', ' + H.zahlFormat(daneben, daneben < 10 ? 1 : 0) + ' % daneben')
        : h('p', { class: 'runde-text', text: 'Kein Tipp abgegeben.' }),
      h('p', { class: 'runde-punkte', text: '+' + zahl(f.punkte) + (f.punkte === 1 ? ' Punkt' : ' Punkte') })];
  }

  /**
   * Finale (seit v61, Mark: „den Gewinner mehr hervorheben … Pokal oder Tröten-Smiley“): sobald die Leitung die Bestenliste
   * zeigt. Wer gewonnen hat, sieht den Pokal und Konfetti, alle anderen den Namen und ihren Platz; darunter die Liste.
   */
  function finale(r) {
    const sieger = r.rangliste.filter((x) => x.platz === 1 && x.punkte > 0).map((x) => x.name);
    const ich = sieger.indexOf(Z.name) >= 0;
    if (!sieger.length) return [h('p', { class: 'runde-label', text: 'Bestenliste' }), h('p', { class: 'runde-text', text: 'Diesmal hat niemand gepunktet.' }), bestenliste(r)];
    const namen = sieger.length > 1 ? sieger.slice(0, -1).join(', ') + ' und ' + sieger[sieger.length - 1] : sieger[0];
    return [h('p', { class: 'runde-pokal', 'aria-hidden': 'true', text: ich ? '🏆' : '🎉' }),
      h('p', { class: 'runde-label', text: ich ? (sieger.length > 1 ? 'Geteilter Sieg!' : 'Du hast gewonnen!') : (sieger.length > 1 ? 'Gewonnen haben' : 'Gewonnen hat') }),
      ich ? null : h('p', { class: 'runde-zahl runde-wort', text: namen }),
      r.platz ? h('p', { class: 'runde-text' }, ich ? 'Mit ' : 'Du: Platz ' + r.platz + ' mit ', h('strong', { text: zahl(r.punkte) + (r.punkte === 1 ? ' Punkt' : ' Punkten') })) : null,
      bestenliste(r),
      ich ? konfetti() : null];
  }

  /** Konfetti über dem ganzen Modus: ein paar Zeichen, die von oben herunterfallen (Lage und Tempo per CSSOM). */
  function konfetti() {
    const ZEICHEN = ['🎉', '🥂', '✨', '🏆', '🎉', '✨'];
    return h('div', { class: 'runde-konfetti', 'aria-hidden': 'true' }, Array.from({ length: 22 }, (x, i) => {
      const e = h('span', { text: ZEICHEN[i % ZEICHEN.length] });
      e.style.setProperty('--x', ((i * 37 + 11) % 100) + '%');
      e.style.setProperty('--zeit', (2.6 + ((i * 7) % 10) / 5) + 's');
      e.style.setProperty('--ab', (((i * 13) % 20) / 8) + 's');
      return e;
    }));
  }

  function bestenliste(r) {
    return h('ol', { class: 'runde-liste' }, r.rangliste.slice(0, 8).map((x, i) => {
      const li = h('li', { class: x.name === Z.name ? 'ich' : '' },
        h('span', { class: 'runde-rang', text: String(x.platz) }), h('span', { class: 'runde-name', text: x.name }), h('span', { class: 'runde-wert', text: zahl(x.punkte) }));
      li.style.setProperty('--i', String(i));
      return li;
    }));
  }

  /** Den Modus aus dem Stand zeichnen. Die Mitte nur, wenn sich etwas geändert hat (sonst verschwände die Eingabe). */
  function zeichnen() {
    if (!wurzel || !istGast()) return;
    const r = stand;
    const f = r.frage;
    wurzel.querySelector('.runde-titel').textContent = r.titel;
    const neu = JSON.stringify([f ? [f.id, f.zustand, f.tipp, f.punkte] : null, r.aufgeloest, sendet, aendern, fehlerText,
      r.finale ? r.rangliste : null]);
    if (neu !== bild) {
      bild = neu;
      const fokusImFeld = !!document.activeElement && wurzel.contains(document.activeElement) && document.activeElement.classList.contains('runde-feld');
      S.fuellen(wurzel.querySelector('.runde-mitte'), mitte(r));
      const feld = wurzel.querySelector('.runde-feld');
      if (feld && (fokusImFeld || aendern)) feld.focus({ preventScroll: true });
      hochzaehlen();
    }
    // Nur wer die Runde gestartet hat, sieht den Ausweg
    wurzel.querySelector('.runde-ende').hidden = r.leiter !== Z.name;
    const platz = wurzel.querySelector('.runde-platz');
    const offen = f && f.zustand === 'offen';
    // Im Finale steht der Platz schon groß in der Mitte
    platz.textContent = r.finale ? '' : offen ? (f.getippt === 0 ? 'Noch kein Tipp da' : f.getippt === 1 ? '1 Tipp ist da' : zahl(f.getippt) + ' Tipps sind da')
      : r.platz ? 'Platz ' + r.platz + ' von ' + r.von + ' mit ' + zahl(r.punkte) + (r.punkte === 1 ? ' Punkt' : ' Punkten') : '';
  }

  // Für die App und die Präsentation -------------------------------------------------------------------------

  S.runde = {
    stand: () => stand,
    istGast: istGast,
    leitet: leitet,
    /** Die Präsentation hört mit: `fn(stand)` nach jedem neuen Stand (null = abmelden). */
    hoeren: (fn) => { hoerer = typeof fn === 'function' ? fn : null; },
    /** Antwort der Schnittstelle mit `gesperrt` (Übersicht oder Anmeldung während einer Runde): in den Modus wechseln. */
    gesperrt: (daten) => {
      setzen(daten && daten.runde, ++folge);
      // Gleich nachfragen: Eine verspätete Antwort von vor dem Ende der Runde soll den Modus nicht lange zurückbringen
      planen(0);
    },
    /** Befehle der Leitung, der Reihe nach. Rückgabe: Promise { ok, meldung }. */
    starten: (titel, fragen) => { schluessel = S.neueAnfrageId(); return befehl('rundeStarten', { titel: titel, fragen: fragen }); },
    // Jeder Befehl nennt die Runde, die beim Aufruf läuft: Kommt er verspätet an, ändert er keine neue Runde
    frage: (id) => befehl('rundeFrage', { runde: stand ? stand.id : '', frage: id }),
    aufloesen: (id) => befehl('rundeAufloesen', { runde: stand ? stand.id : '', frage: id }),
    /** Mit `id` endet genau diese Runde (z. B. die aus der Antwort eines Starts), sonst die, die gerade läuft. */
    /** Die Bestenliste ist dran: Ab jetzt sehen auch die Gäste sie und wer gewonnen hat. */
    finale: () => befehl('rundeFinale', { runde: stand ? stand.id : '' }),
    beenden: (id) => befehl('rundeBeenden', typeof id === 'string' && id ? { runde: id } : stand ? { runde: stand.id } : {}),
    /** Beim Schließen der Seite: die eigene Runde beenden, ohne auf die Antwort zu warten (sonst hinge die Sperre drei Minuten). */
    beendenBeimSchliessen: function () {
      if (!leitet() || !Z.code || !H.apiUrlGueltig(API_URL)) return;
      try {
        window.fetch(API_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, keepalive: true, credentials: 'omit',
          referrerPolicy: 'no-referrer', body: JSON.stringify({ code: Z.code, aktion: 'rundeBeenden', runde: stand.id, rundeSchluessel: schluessel }) }).catch(() => {});
      } catch (e) { /* dann endet die Runde von selbst */ }
    },
    /** Sofort nachfragen (z. B. gleich nach dem Start der Präsentation). */
    jetzt: () => { abrufen(); },
    /** Beim Abmelden: alles vergessen. */
    vergessen: function () {
      schluessel = '';
      clearTimeout(uhr);
      gilt = ++folge;
      stand = null;
      if (wurzel) { wurzel.remove(); wurzel = null; document.body.classList.remove('runde-laeuft'); S.el('app').inert = false; S.el('leiste').inert = false; if (S.el('buehne')) S.el('buehne').inert = false; }
      if (hoerer) hoerer(null);
      planen(RUHE_MS);
    },
  };

  /** Für kern.js: der Schlüssel, der bei jeder Anfrage dieses Geräts mitgeht ('' = dieses Gerät leitet nichts). */
  S.rundeSchluessel = () => schluessel;

  function befehl(aktion, daten) {
    // Code und Anmeldung von jetzt: Beim Abmelden ist der Code weg, bevor der Befehl an der Reihe ist
    const code = Z.code;
    const sitzung = Z.sitzung;
    if (!code) return Promise.resolve({ ok: false, meldung: '', runde: null });
    const p = kette.then(async () => {
      // Nach dem Abmelden geht von den wartenden Befehlen nur noch ein Rundenende hinaus
      if (sitzung !== Z.sitzung && aktion !== 'rundeBeenden') return { ok: false, meldung: '', runde: null };
      const e = await senden(aktion, daten, code, sitzung);
      // Ein Start, dessen Antwort erst nach dem Abmelden kam: Seine Runde hätte niemanden mehr, der sie beendet
      if (aktion === 'rundeStarten' && e.ok && e.runde && sitzung !== Z.sitzung) await senden('rundeBeenden', { runde: e.runde.id }, code, sitzung);
      return e;
    });
    kette = p.then(() => {}, () => {});
    p.then(() => planen(abstand()), () => {});
    return p;
  }

  document.addEventListener('visibilitychange', () => { if (!document.hidden && Z.code) abrufen(); });
  window.addEventListener('online', () => { if (Z.code) abrufen(); });
  window.addEventListener('pagehide', () => { if (praesLaeuft()) S.runde.beendenBeimSchliessen(); });
  planen(Z.code ? 1500 : RUHE_MS);
})();
