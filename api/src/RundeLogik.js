/**
 * Tipprunde zur Präsentation (seit v59, Mark 2026-12-14: „wie bei Menti … Bestenliste … wie nah man dran war“, dazu
 * ein Präsentationsmodus, in dem man am Handy „nichts mehr ablesen kann, sondern nur die Zahl eintippen“).
 * Reine Logik ohne Google-Dienste (unter Node testbar, siehe test/runde.test.js).
 *
 * Ablauf: Wer präsentiert (Leitung), startet die Runde mit den Fragen und ihren Lösungen (`rundeStarten`). Solange die
 * Runde läuft, bekommen alle anderen von der Schnittstelle keine Zahlen mehr (bearbeiten() in Logik.js): Ihre App zeigt
 * nur noch die Frage und ein Feld für den Tipp. Die Leitung öffnet eine Frage (`rundeFrage`), die anderen tippen
 * (`rundeTipp`), die Leitung löst auf (`rundeAufloesen`): Punkte nach Abstand zur Lösung, am Ende die Bestenliste.
 * `rundeBeenden` hebt die Sperre auf. Alle fragen den Stand mit `rundeStand` ab.
 *
 * Die Runde steht als ein JSON-Text in der Skripteigenschaft `runde` (nie im Sheet):
 *   { id, leiter, titel, start, puls, dabei: [[Name, ms]], aktiv: Frage-ID oder null,
 *     fragen: [{ id, titel, einheit, vorzeichen, loesung, zustand: 'wartet' | 'offen' | 'aufgeloest', tipps: [[Name, Zahl]],
 *       optionen? }] }
 * Zwei Arten von Fragen: eine Zahl schätzen (Punkte nach Abstand) oder, mit `optionen` (Liste von Texten, z. B. die
 * Monate), eine davon wählen (seit v60; `loesung` und Tipp sind dann die Nummer der Option ab 0, richtig gibt 100 Punkte;
 * `auch` = weitere richtige Optionen bei einem Gleichstand).
 * Listen statt Objekten mit Namen als Schlüssel: Ein Name wie „constructor“ stört so nichts.
 * Sicherung gegen eine hängende Sperre: `puls` ist das letzte Lebenszeichen der Leitung. Ist es älter als
 * RUNDE_PULS_MS (Laptop zugeklappt, Tab geschlossen), gilt die Runde als beendet und alle sehen wieder ihre Zahlen.
 */

const rundeText_ = (w, max) => (typeof w === 'string' && w.trim() && w.trim().length <= max ? w.trim() : null);
const rundeZahl_ = (w) => typeof w === 'number' && isFinite(w) && Math.abs(w) <= RUNDE_MAX_ZAHL;

/** Länge eines Textes in UTF-8-Bytes (die Grenze der Skripteigenschaften zählt Bytes, Umlaute und Emoji zählen mehrfach). */
function rundeBytes_(text) {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c < 0x80) n += 1;
    else if (c < 0x800) n += 2;
    else if (c >= 0xd800 && c <= 0xdbff) { n += 4; i++; } // Ersatzpaar: ein Zeichen mit 4 Bytes
    else n += 3;
  }
  return n;
}

/** Sieht `r` wie eine gespeicherte Runde aus? (Schutz gegen einen von Hand veränderten oder alten Eintrag) */
function rundeForm_(r) {
  if (!r || typeof r !== 'object' || typeof r.id !== 'string' || typeof r.leiter !== 'string' || !r.leiter) return false;
  if (typeof r.titel !== 'string' || !rundeZahl2_(r.start) || !rundeZahl2_(r.puls) || !Array.isArray(r.dabei) || !Array.isArray(r.fragen)) return false;
  if (!(r.aktiv === null || typeof r.aktiv === 'string')) return false;
  if (!r.dabei.every((d) => Array.isArray(d) && typeof d[0] === 'string' && rundeZahl2_(d[1]))) return false;
  return r.fragen.length > 0 && r.fragen.every((f) => f && typeof f === 'object' && typeof f.id === 'string' && typeof f.titel === 'string' &&
    typeof f.einheit === 'string' && typeof f.vorzeichen === 'boolean' && rundeZahl_(f.loesung) && RUNDE_ZUSTAENDE.indexOf(f.zustand) >= 0 &&
    (f.optionen === undefined || (Array.isArray(f.optionen) && f.optionen.length >= 2 && f.optionen.every((o) => typeof o === 'string') &&
      Number.isInteger(f.loesung) && f.loesung >= 0 && f.loesung < f.optionen.length &&
      (f.auch === undefined || (Array.isArray(f.auch) && f.auch.every((n) => Number.isInteger(n) && n >= 0 && n < f.optionen.length))))) &&
    Array.isArray(f.tipps) && f.tipps.every((t) => Array.isArray(t) && typeof t[0] === 'string' && rundeZahl_(t[1])));
}
function rundeZahl2_(w) { return typeof w === 'number' && isFinite(w); }

/**
 * Die laufende Runde aus den Skripteigenschaften oder null: keine, unlesbar oder abgelaufen (letztes Lebenszeichen der
 * Leitung älter als RUNDE_PULS_MS).
 */
function rundeLesen(eigenschaften, jetztMs) {
  const roh = eigenschaften ? eigenschaften[RUNDE_EIGENSCHAFT] : null;
  if (typeof roh !== 'string' || !roh) return null;
  let r;
  try { r = JSON.parse(roh); } catch (err) { return null; }
  if (!rundeForm_(r)) return null;
  return jetztMs - r.puls <= RUNDE_PULS_MS ? r : null;
}

/**
 * Punkte für einen Tipp: 100 bei einem Volltreffer, je Prozent Abstand zur Lösung ein Punkt weniger, nie unter 0.
 * Der Abstand zählt im Verhältnis zum Betrag der Lösung, mindestens aber zu RUNDE_KLEINSTE_BASIS (seit v60): Bei kleinen
 * Lösungen wie „3 neue Kunden“ kostet so jede Einheit daneben 10 Punkte, statt dass schon der Nachbarwert 0 Punkte bringt.
 */
function rundePunkte(tipp, loesung) {
  return Math.max(0, Math.round(100 * (1 - Math.abs(tipp - loesung) / Math.max(Math.abs(loesung), RUNDE_KLEINSTE_BASIS))));
}

/** Punkte für einen Tipp bei dieser Frage: bei einer Auswahl 100 für die richtige Option und sonst 0, bei einer Zahl nach Abstand. */
function rundePunkteFrage(frage, tipp) {
  // `auch`: weitere richtige Optionen (Gleichstand, z. B. zwei Monate mit gleich vielen Flaschen)
  if (frage.optionen) return tipp === frage.loesung || (frage.auch || []).indexOf(tipp) >= 0 ? 100 : 0;
  return rundePunkte(tipp, frage.loesung);
}

/**
 * Ergebnis einer aufgelösten Frage: [{ name, tipp, punkte, abstand }], der beste Tipp zuerst (bei Gleichstand nach Name).
 * `abstand` bei einer Auswahl: 0 = richtig, 1 = daneben.
 */
function rundeErgebnis(frage) {
  return frage.tipps.map((t) => ({ name: t[0], tipp: t[1], punkte: rundePunkteFrage(frage, t[1]),
    abstand: frage.optionen ? (rundePunkteFrage(frage, t[1]) === 100 ? 0 : 1) : Math.abs(t[1] - frage.loesung) }))
    .sort((a, b) => a.abstand - b.abstand || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/**
 * Bestenliste über alle aufgelösten Fragen: [{ name, punkte, platz, tipps }] für alle, die dabei sind oder getippt
 * haben, die meisten Punkte zuerst (bei Gleichstand nach Name). Gleiche Punkte teilen sich den Platz (1, 1, 3).
 */
function rundeRangliste(r) {
  const namen = [];
  const merken = (n) => { if (namen.indexOf(n) < 0) namen.push(n); };
  r.dabei.forEach((d) => merken(d[0]));
  r.fragen.forEach((f) => f.tipps.forEach((t) => merken(t[0])));
  const liste = namen.map((n) => {
    let punkte = 0;
    let tipps = 0;
    r.fragen.forEach((f) => {
      if (f.zustand !== 'aufgeloest') return;
      const t = f.tipps.filter((x) => x[0] === n)[0];
      if (t) { punkte += rundePunkteFrage(f, t[1]); tipps++; }
    });
    return { name: n, punkte: punkte, tipps: tipps };
  }).sort((a, b) => b.punkte - a.punkte || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  liste.forEach((x, i) => { x.platz = i > 0 && liste[i - 1].punkte === x.punkte ? liste[i - 1].platz : i + 1; });
  return liste;
}

/**
 * Was `name` von der Runde sieht. Die Leitung: wer dabei ist, je Frage wer getippt hat (die Tipps selbst erst nach der
 * Auflösung, ihr Bildschirm hängt am Beamer) und die Bestenliste. Alle anderen: nur die Frage, die gerade dran ist,
 * ohne Lösung, bis aufgelöst ist; danach Lösung, eigener Tipp und Punkte, dazu der eigene Platz.
 */
function rundeSicht(r, name) {
  const rang = rundeRangliste(r);
  const aufgeloest = r.fragen.filter((f) => f.zustand === 'aufgeloest').length;
  const basis = { id: r.id, titel: r.titel, leiter: r.leiter, aktiv: r.aktiv, aufgeloest: aufgeloest, fragenZahl: r.fragen.length };
  if (name === r.leiter) {
    return Object.assign(basis, {
      rolle: 'leitung',
      dabei: r.dabei.map((d) => d[0]),
      fragen: r.fragen.map((f) => ({ id: f.id, zustand: f.zustand, getippt: f.tipps.map((t) => t[0]),
        ergebnis: f.zustand === 'aufgeloest' ? rundeErgebnis(f) : null })),
      rangliste: rang,
    });
  }
  const f = r.fragen.filter((x) => x.id === r.aktiv)[0] || null;
  const ich = rang.filter((x) => x.name === name)[0] || null;
  let frage = null;
  if (f) {
    const mein = f.tipps.filter((t) => t[0] === name)[0];
    frage = { id: f.id, titel: f.titel, einheit: f.einheit, vorzeichen: f.vorzeichen, zustand: f.zustand,
      tipp: mein ? mein[1] : null, getippt: f.tipps.length };
    if (f.optionen) frage.optionen = f.optionen.slice();
    if (f.zustand === 'aufgeloest') {
      frage.loesung = f.loesung;
      if (f.auch) frage.auch = f.auch.slice(); // Gleichstand: alle richtigen Optionen
      frage.punkte = mein ? rundePunkteFrage(f, mein[1]) : 0;
      const erg = rundeErgebnis(f);
      frage.rang = mein ? erg.map((x) => x.name).indexOf(name) + 1 : null;
    }
  }
  return Object.assign(basis, {
    rolle: 'gast', frage: frage, dabei: r.dabei.length,
    punkte: ich ? ich.punkte : 0, platz: ich && aufgeloest ? ich.platz : null, von: rang.length,
    // Die Bestenliste (Namen und Punkte) dürfen alle sehen, sobald etwas aufgelöst ist
    rangliste: aufgeloest ? rang.map((x) => ({ name: x.name, punkte: x.punkte, platz: x.platz })) : [],
  });
}

/** Fragen aus `rundeStarten` prüfen → Liste für die gespeicherte Runde oder null (ungültig). */
function rundeFragenPruefen(liste) {
  if (!Array.isArray(liste) || !liste.length || liste.length > RUNDE_MAX_FRAGEN) return null;
  const ids = [];
  const aus = [];
  for (let i = 0; i < liste.length; i++) {
    const f = liste[i];
    if (!f || typeof f !== 'object' || typeof f.id !== 'string' || !RUNDE_ID_MUSTER.test(f.id) || ids.indexOf(f.id) >= 0) return null;
    const titel = rundeText_(f.titel, RUNDE_MAX_TITEL);
    const einheit = f.einheit === undefined || f.einheit === '' ? '' : rundeText_(f.einheit, RUNDE_MAX_EINHEIT);
    if (!titel || einheit === null || !rundeZahl_(f.loesung)) return null;
    const frage = { id: f.id, titel: titel, einheit: einheit, vorzeichen: f.vorzeichen === true, loesung: Math.round(f.loesung), zustand: 'wartet', tipps: [] };
    if (f.optionen !== undefined) {
      // Auswahl: 2 bis RUNDE_MAX_OPTIONEN kurze Texte, die Lösung ist die Nummer der richtigen Option
      if (!Array.isArray(f.optionen) || f.optionen.length < 2 || f.optionen.length > RUNDE_MAX_OPTIONEN) return null;
      const optionen = f.optionen.map((o) => rundeText_(o, RUNDE_MAX_OPTION));
      if (optionen.some((o) => !o) || !Number.isInteger(f.loesung) || f.loesung < 0 || f.loesung >= optionen.length) return null;
      frage.optionen = optionen;
      if (f.auch !== undefined) {
        if (!Array.isArray(f.auch) || f.auch.length >= optionen.length || !f.auch.every((n) => Number.isInteger(n) && n >= 0 && n < optionen.length && n !== f.loesung)) return null;
        if (f.auch.length) frage.auch = f.auch.slice();
      }
      frage.einheit = '';
      frage.vorzeichen = false;
    }
    ids.push(f.id);
    aus.push(frage);
  }
  return aus;
}

/**
 * Aktionen der Tipprunde (nur nach gültigem Code, `name` aus dem Code). `u` (umgebung) liefert zusätzlich zu
 * bearbeiten(): eigenschaften() und eigenschaftenFrisch() → alle Skripteigenschaften, mitSperre(fn) → { wert } oder
 * { gesperrt: true }, rundeSchreiben(text oder null) schreibt bzw. löscht nur die Skripteigenschaft `runde`, zufall().
 *   rundeStand { puls? }               → { ok, runde }: die Sicht von `name` (rundeSicht) oder null. Für die Leitung ist der
 *                                        Abruf mit `puls: true` (das Gerät mit der Präsentation) zugleich das Lebenszeichen;
 *                                        alle anderen werden beim ersten Abruf als „dabei“ vermerkt.
 *   rundeStarten { titel, fragen }     → neue Runde mit `name` als Leitung. Läuft schon eine von jemand anderem: Fehler.
 *   rundeFrage { runde, frage }        → (Leitung) diese Frage ist dran und offen für Tipps; eine andere offene wartet wieder.
 *   rundeAufloesen { runde, frage }    → (Leitung) Frage schließen, ab jetzt zählen ihre Punkte.
 *   rundeBeenden { runde? }            → (Leitung) Runde löschen, die Sperre ist aufgehoben; mit `runde` nur genau diese.
 *   rundeTipp { runde, frage, tipp }   → (alle anderen) Tipp für die offene Frage abgeben oder ändern.
 * `runde` = die ID der Runde aus der Sicht: Was zu einer anderen (älteren) Runde gehört, ändert nichts.
 * Antwort immer { ok: true, runde } bzw. { ok: false, fehler }.
 */
function rundeAktion(aktion, daten, name, u) {
  if (aktion === 'rundeStand') {
    // Der häufigste Aufruf: ohne Sperre lesen, geschrieben wird nur das Lebenszeichen bzw. „dabei“
    const jetzt = u.jetzt().getTime();
    const r = rundeLesen(u.eigenschaften(), jetzt);
    if (!r) return { ok: true, runde: null };
    const leitung = r.leiter === name;
    // Lebenszeichen nur vom Gerät, auf dem die Präsentation läuft (`puls: true`): Das Handy der Leitung hält eine
    // Runde nicht am Leben, deren Präsentation längst zu ist
    const puls = leitung && daten.puls === true;
    const noetig = leitung ? puls && jetzt - r.puls >= RUNDE_PULS_SCHREIBEN_MS : !r.dabei.some((d) => d[0] === name);
    if (!noetig) return { ok: true, runde: rundeSicht(r, name) };
    return rundeAendern_(u, name, (rr, ms) => {
      if (!rr) return { runde: null };
      if (rr.leiter === name) { if (puls) rr.puls = ms; }
      else if (!rr.dabei.some((d) => d[0] === name) && rr.dabei.length < RUNDE_MAX_LEUTE) rr.dabei.push([name, ms]);
      return { runde: rr };
    }, true);
  }
  if (aktion === 'rundeStarten') {
    const titel = rundeText_(daten.titel, RUNDE_MAX_TITEL);
    const fragen = rundeFragenPruefen(daten.fragen);
    if (!titel || !fragen) return { ok: false, fehler: FEHLER_ANFRAGE };
    return rundeAendern_(u, name, (rr, ms) => {
      if (rr && rr.leiter !== name) return { fehler: 'Es läuft schon eine Runde von ' + rr.leiter + '.' };
      return { runde: { id: u.zufall(), leiter: name, titel: titel, start: ms, puls: ms, dabei: [], aktiv: null, fragen: fragen } };
    });
  }
  if (aktion === 'rundeBeenden') {
    // Mit `runde` (ID) endet nur genau diese Runde: Ein verspäteter Befehl löscht keine neue Runde derselben Leitung
    if (daten.runde !== undefined && typeof daten.runde !== 'string') return { ok: false, fehler: FEHLER_ANFRAGE };
    return rundeAendern_(u, name, (rr) => {
      if (rr && rr.leiter !== name) return { fehler: FEHLER_RUNDE_LEITUNG };
      if (rr && daten.runde !== undefined && daten.runde !== rr.id) return { runde: rr, unveraendert: true };
      return { runde: null };
    });
  }
  // Ab hier gilt jeder Befehl nur für die Runde, deren ID er nennt (verspätete Befehle und Tipps einer alten Runde verpuffen)
  if (typeof daten.runde !== 'string' || !daten.runde) return { ok: false, fehler: FEHLER_ANFRAGE };
  if (aktion === 'rundeFrage' || aktion === 'rundeAufloesen') {
    if (typeof daten.frage !== 'string') return { ok: false, fehler: FEHLER_ANFRAGE };
    return rundeAendern_(u, name, (rr, ms) => {
      if (!rr || rr.id !== daten.runde) return { fehler: FEHLER_RUNDE_KEINE };
      if (rr.leiter !== name) return { fehler: FEHLER_RUNDE_LEITUNG };
      const f = rr.fragen.filter((x) => x.id === daten.frage)[0];
      if (!f) return { fehler: FEHLER_ANFRAGE };
      rr.puls = ms;
      if (aktion === 'rundeAufloesen') { f.zustand = 'aufgeloest'; rr.aktiv = f.id; return { runde: rr }; }
      // Nur eine Frage ist offen: Eine andere, die noch nicht aufgelöst ist, wartet wieder (ihre Tipps bleiben)
      rr.fragen.forEach((x) => { if (x !== f && x.zustand === 'offen') x.zustand = 'wartet'; });
      if (f.zustand === 'wartet') f.zustand = 'offen';
      rr.aktiv = f.id;
      return { runde: rr };
    });
  }
  if (aktion === 'rundeTipp') {
    if (typeof daten.frage !== 'string' || !rundeZahl_(daten.tipp)) return { ok: false, fehler: FEHLER_ANFRAGE };
    const tipp = Math.round(daten.tipp);
    return rundeAendern_(u, name, (rr, ms) => {
      if (!rr || rr.id !== daten.runde) return { fehler: FEHLER_RUNDE_KEINE };
      if (rr.leiter === name) return { fehler: 'Wer präsentiert, rät nicht mit.' };
      const f = rr.fragen.filter((x) => x.id === daten.frage)[0];
      if (!f || rr.aktiv !== f.id || f.zustand !== 'offen') return { fehler: 'Für diese Frage kann gerade nicht getippt werden.' };
      if (tipp < 0 && !f.vorzeichen) return { fehler: FEHLER_ANFRAGE };
      if (f.optionen && (!Number.isInteger(daten.tipp) || tipp >= f.optionen.length)) return { fehler: FEHLER_ANFRAGE };
      const mein = f.tipps.filter((t) => t[0] === name)[0];
      if (mein) mein[1] = tipp;
      else {
        if (f.tipps.length >= RUNDE_MAX_LEUTE) return { fehler: 'Zu viele Tipps für diese Frage.' };
        f.tipps.push([name, tipp]);
      }
      if (!rr.dabei.some((d) => d[0] === name) && rr.dabei.length < RUNDE_MAX_LEUTE) rr.dabei.push([name, ms]);
      return { runde: rr };
    });
  }
  return { ok: false, fehler: FEHLER_AKTION };
}

/**
 * Die Runde unter der Sperre frisch lesen, mit `aendern(runde oder null, jetztMs)` ändern und zurückschreiben.
 * `aendern` gibt { runde } (neuer Stand, null = löschen) oder { fehler } zurück. `still`: Gibt es keine Runde, ist das
 * kein Schreiben wert. Antwort { ok: true, runde: Sicht von `name` } bzw. { ok: false, fehler }.
 */
function rundeAendern_(u, name, aendern, still) {
  const s = u.mitSperre(() => {
    const ms = u.jetzt().getTime();
    const alt = rundeLesen(u.eigenschaftenFrisch(), ms);
    const e = aendern(alt, ms);
    if (e.fehler) return { ok: false, fehler: e.fehler };
    if (e.runde && e.unveraendert) {
      // nichts zu schreiben
    } else if (e.runde) {
      const text = JSON.stringify(e.runde);
      if (rundeBytes_(text) > RUNDE_MAX_BYTES) return { ok: false, fehler: FEHLER_ANFRAGE };
      u.rundeSchreiben(text);
    } else if (!still || alt) {
      u.rundeSchreiben(null);
    }
    return { ok: true, runde: e.runde ? rundeSicht(e.runde, name) : null };
  });
  if (s.gesperrt) return { ok: false, fehler: FEHLER_BESCHAEFTIGT };
  return s.wert;
}

/**
 * Sperre für alle außer der Leitung, solange eine Runde läuft: Antwort auf jede Aktion, die Zahlen liefern oder etwas
 * buchen würde, oder null (keine Runde, `name` leitet sie, oder die Aktion ist frei). `uebersicht` und `ping` bekommen
 * { ok: true, gesperrt: true, runde } (die App schaltet damit in den Präsentationsmodus), alles andere einen Fehler.
 */
function rundeSperre(aktion, name, u) {
  if (RUNDE_FREIE_AKTIONEN.indexOf(aktion) >= 0) return null;
  const r = rundeLesen(u.eigenschaften(), u.jetzt().getTime());
  if (!r || r.leiter === name) return null;
  if (aktion === 'uebersicht' || aktion === 'ping') return { ok: true, name: name, gesperrt: true, runde: rundeSicht(r, name) };
  return { ok: false, fehler: FEHLER_RUNDE_LAEUFT };
}
