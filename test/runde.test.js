'use strict';

// Tipprunde zur Präsentation (api/src/RundeLogik.js): Punkte, Bestenliste, was wer sieht, die Aktionen und die Sperre
// für alle außer der Leitung. Rein mit einer kleinen Umgebung im Speicher (Zeit einstellbar) und über doPost mit den
// Google-Attrappen. Alle Namen und Zahlen frei erfunden.

const test = require('node:test');
const assert = require('node:assert');
const { lade, ladeAlles, roh } = require('./lade');
const { neueWelt } = require('./google');
const D = require('./daten');

const crypto = require('node:crypto');

const k = lade();
const K = k.__k;
const sha256Hex = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');
/** Schlüssel des Geräts, das für `name` leitet (in der App zufällig; hier je Name fest, damit die Tests lesbar bleiben). */
const schluessel = (name) => sha256Hex('test-geraet ' + name).slice(0, 32);

/** Umgebung im Speicher: Skripteigenschaften als Objekt, Zeit in `zeit.ms` einstellbar, Schreibzugriffe gezählt. */
function welt() {
  const props = {};
  const zeit = { ms: Date.UTC(2026, 11, 15, 18, 0, 0) };
  const zaehler = { schreiben: 0, sperren: 0, belegt: false, id: 0 };
  const u = {
    jetzt: () => new Date(zeit.ms),
    eigenschaften: () => Object.assign({}, props),
    eigenschaftenFrisch: () => Object.assign({}, props),
    mitSperre: (fn) => { zaehler.sperren++; return zaehler.belegt ? { gesperrt: true } : { wert: fn() }; },
    sha256Hex: sha256Hex,
    siegerSchreiben: (text) => { zaehler.sieger = (zaehler.sieger || 0) + 1; props[K.RUNDE_SIEGER_EIGENSCHAFT] = text; },
    rundeSchreiben: (text) => { zaehler.schreiben++; if (text === null) delete props[K.RUNDE_EIGENSCHAFT]; else props[K.RUNDE_EIGENSCHAFT] = text; },
    zufall: () => 'runde-' + (++zaehler.id),
  };
  /**
   * Aktion ausführen wie die App: Ohne eigene Angabe geht die ID der laufenden Runde mit. Wer startet oder die Runde
   * leitet, schickt den Schlüssel seines Geräts mit; mit `handy: true` kommt die Anfrage vom Handy derselben Person
   * (ohne Schlüssel).
   */
  const tun = (name, aktion, daten) => {
    const r = k.rundeLesen(props, zeit.ms);
    const d = Object.assign({}, daten || {});
    const handy = d.handy === true;
    delete d.handy;
    if (!handy && !('rundeSchluessel' in d) && (aktion === 'rundeStarten' || (r && r.leiter === name))) d.rundeSchluessel = schluessel(name);
    const mit = aktion === 'rundeStand' || aktion === 'rundeStarten' || !r || 'runde' in d ? d : Object.assign({ runde: r.id }, d);
    return roh(k.rundeAktion(aktion, mit, name, u));
  };
  return { u, props, zeit, zaehler, tun };
}

const FRAGEN = [
  { id: 'flaschen', titel: 'Verkaufte Flaschen 2026', einheit: '', loesung: 10000 },
  { id: 'gewinn', titel: 'Gewinn 2026', einheit: '€', vorzeichen: true, loesung: -500 },
];
const starten = (w, name) => w.tun(name || 'Mark', 'rundeStarten', { titel: 'Jahresrückblick 2026', fragen: FRAGEN });

test('Punkte: 100 beim Volltreffer, je Prozent Abstand einer weniger, nie unter 0', () => {
  assert.strictEqual(k.rundePunkte(10000, 10000), 100);
  assert.strictEqual(k.rundePunkte(9000, 10000), 90);
  assert.strictEqual(k.rundePunkte(11000, 10000), 90);
  assert.strictEqual(k.rundePunkte(9950, 10000), 100, 'ein halbes Prozent rundet auf');
  assert.strictEqual(k.rundePunkte(0, 10000), 0);
  assert.strictEqual(k.rundePunkte(30000, 10000), 0);
  // Verlust: der Abstand zählt im Verhältnis zum Betrag
  assert.strictEqual(k.rundePunkte(-450, -500), 90);
  assert.strictEqual(k.rundePunkte(500, -500), 0);
  // Kleine Lösungen (seit v60): jede Einheit daneben kostet 10 Punkte, eine Lösung 0 teilt nicht durch 0
  assert.strictEqual(k.rundePunkte(0, 0), 100);
  assert.strictEqual(k.rundePunkte(1, 0), 90);
  assert.strictEqual(k.rundePunkte(3, 1), 80);
  assert.strictEqual(k.rundePunkte(-2, 3), 50);
  assert.strictEqual(k.rundePunkte(14, 3), 0);
  assert.strictEqual(k.rundePunkte(9, 10), 90);
  assert.strictEqual(k.rundePunkte(10, 11), 91);
});

test('Fragen prüfen: Grenzen, doppelte und kaputte Angaben', () => {
  const gut = roh(k.rundeFragenPruefen(FRAGEN));
  assert.deepStrictEqual(gut[0], { id: 'flaschen', titel: 'Verkaufte Flaschen 2026', einheit: '', vorzeichen: false, loesung: 10000, zustand: 'wartet', tipps: [] });
  assert.strictEqual(gut[1].vorzeichen, true);
  assert.strictEqual(roh(k.rundeFragenPruefen([{ id: 'a', titel: 'T', loesung: 12.6 }]))[0].loesung, 13, 'Lösung wird gerundet');
  const schlecht = [null, [], 'x', [{ id: 'A', titel: 'T', loesung: 1 }], [{ id: 'a1', titel: 'T', loesung: 1 }], [{ id: 'a', titel: '', loesung: 1 }],
    [{ id: 'a', titel: 'T', loesung: '1' }], [{ id: 'a', titel: 'T', loesung: Infinity }], [{ id: 'a', titel: 'T', loesung: 2e9 }],
    [{ id: 'a', titel: 'x'.repeat(61), loesung: 1 }], [{ id: 'a', titel: 'T', einheit: 'x'.repeat(13), loesung: 1 }],
    [{ id: 'a', titel: 'T', loesung: 1 }, { id: 'a', titel: 'U', loesung: 2 }],
    Array.from({ length: K.RUNDE_MAX_FRAGEN + 1 }, (x, i) => ({ id: 'f' + 'abcdefghij'[i], titel: 'T', loesung: 1 }))];
  for (const s of schlecht) assert.strictEqual(k.rundeFragenPruefen(s), null, JSON.stringify(s));
});

test('Frage mit Auswahl (v60): prüfen, tippen, 100 Punkte für die richtige Option und sonst 0', () => {
  const MONATE = ['Januar', 'Februar', 'März', 'April'];
  const wahl = { id: 'monat', titel: 'Welcher Monat war der beste?', optionen: MONATE, loesung: 2, einheit: 'egal', vorzeichen: true };
  const gut = roh(k.rundeFragenPruefen([wahl]))[0];
  assert.deepStrictEqual(gut, { id: 'monat', titel: 'Welcher Monat war der beste?', einheit: '', vorzeichen: false, loesung: 2, zustand: 'wartet', tipps: [], optionen: MONATE });
  for (const s of [{ optionen: ['nur eine'] }, { optionen: 'Text' }, { optionen: ['a', ''] }, { optionen: ['a', 7] }, { loesung: 4 }, { loesung: -1 }, { loesung: 1.5 },
    { optionen: Array.from({ length: 13 }, (x, i) => 'O' + i) }, { optionen: ['a', 'x'.repeat(21)] }]) {
    assert.strictEqual(k.rundeFragenPruefen([Object.assign({}, wahl, s)]), null, JSON.stringify(s));
  }
  const w = welt();
  w.tun('Mark', 'rundeStarten', { titel: 'T', fragen: [wahl, FRAGEN[0]] });
  w.tun('Mark', 'rundeFrage', { frage: 'monat' });
  const offen = w.tun('Jonas', 'rundeStand').runde.frage;
  assert.deepStrictEqual(offen.optionen, MONATE);
  assert.ok(!('loesung' in offen));
  for (const t of [4, -1, 1.5, '2']) assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'monat', tipp: t }).ok, false, String(t));
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'monat', tipp: 2 }).runde.frage.tipp, 2);
  assert.strictEqual(w.tun('Dave', 'rundeTipp', { frage: 'monat', tipp: 3 }).ok, true);
  const auf = w.tun('Mark', 'rundeAufloesen', { frage: 'monat' }).runde;
  assert.deepStrictEqual(auf.fragen[0].ergebnis, [{ name: 'Jonas', tipp: 2, punkte: 100, abstand: 0 }, { name: 'Dave', tipp: 3, punkte: 0, abstand: 100 }]);
  assert.deepStrictEqual(auf.rangliste.map((x) => [x.name, x.punkte]), [['Jonas', 100], ['Dave', 0]]);
  const dave = w.tun('Dave', 'rundeStand').runde;
  assert.strictEqual(dave.frage.loesung, 2);
  assert.strictEqual(dave.frage.punkte, 0);
  assert.strictEqual(dave.frage.rang, 2);
  // Punkte je Option (v61): auch daneben gibt es etwas, zwei gleich gute Optionen haben beide 100
  const gestuft = roh(k.rundeFragenPruefen([Object.assign({}, wahl, { punkte: [100, 40, 100, 85] })]))[0];
  assert.deepStrictEqual(gestuft.punkte, [100, 40, 100, 85]);
  assert.deepStrictEqual([0, 1, 2, 3].map((t) => k.rundePunkteFrage(gestuft, t)), [100, 40, 100, 85]);
  assert.deepStrictEqual(roh(k.rundeErgebnis(Object.assign({}, gestuft, { tipps: [['Jonas', 1], ['Dave', 3], ['Paul', 0]] }))).map((x) => [x.name, x.punkte, x.abstand]),
    [['Paul', 100, 0], ['Dave', 85, 15], ['Jonas', 40, 60]]);
  for (const punkte of [[100, 40, 90, 85], [100, 40, 100], [100, 40, 100, 101], [100, -1, 100, 85], [100, 40.5, 100, 85], 'x']) {
    assert.strictEqual(k.rundeFragenPruefen([Object.assign({}, wahl, { punkte: punkte })]), null, JSON.stringify(punkte));
  }
  // Gäste erfahren die richtigen Optionen erst mit der Auflösung
  const g = welt();
  g.tun('Mark', 'rundeStarten', { titel: 'T', fragen: [Object.assign({}, wahl, { punkte: [100, 40, 100, 85] })] });
  g.tun('Mark', 'rundeFrage', { frage: 'monat' });
  g.tun('Jonas', 'rundeTipp', { frage: 'monat', tipp: 3 });
  const vor = g.tun('Jonas', 'rundeStand').runde.frage;
  assert.ok(!('richtig' in vor) && !('punkte' in vor) && !('loesung' in vor));
  g.tun('Mark', 'rundeAufloesen', { frage: 'monat' });
  const nach = g.tun('Jonas', 'rundeStand').runde.frage;
  assert.deepStrictEqual([nach.loesung, nach.richtig, nach.punkte], [2, [0, 2], 85]);
  // die Zahlenfrage danach rechnet weiter nach Abstand
  w.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  w.tun('Dave', 'rundeTipp', { frage: 'flaschen', tipp: 9000 });
  assert.deepStrictEqual(w.tun('Mark', 'rundeAufloesen', { frage: 'flaschen' }).runde.rangliste.map((x) => [x.name, x.punkte]), [['Jonas', 100], ['Dave', 90]]);
});

test('Runde lesen: nichts, Unlesbares und Abgelaufenes gelten als keine Runde', () => {
  const w = welt();
  assert.strictEqual(k.rundeLesen({}, w.zeit.ms), null);
  assert.strictEqual(k.rundeLesen({ runde: 'kein json' }, w.zeit.ms), null);
  assert.strictEqual(k.rundeLesen({ runde: '{"id":"x"}' }, w.zeit.ms), null);
  starten(w);
  assert.strictEqual(k.rundeLesen(w.props, w.zeit.ms).leiter, 'Mark');
  assert.ok(k.rundeLesen(w.props, w.zeit.ms + K.RUNDE_PULS_MS), 'genau an der Grenze läuft sie noch');
  assert.strictEqual(k.rundeLesen(w.props, w.zeit.ms + K.RUNDE_PULS_MS + 1), null, 'ohne Lebenszeichen abgelaufen');
});

test('Ablauf: starten, dabei sein, tippen, auflösen, Bestenliste, beenden', () => {
  const w = welt();
  assert.deepStrictEqual(w.tun('Jonas', 'rundeStand'), { ok: true, runde: null });
  assert.strictEqual(w.zaehler.schreiben, 0, 'ohne Runde wird nichts geschrieben');
  const start = starten(w);
  assert.strictEqual(start.ok, true);
  assert.strictEqual(start.runde.rolle, 'leitung');
  assert.deepStrictEqual(start.runde.dabei, []);
  assert.deepStrictEqual(start.runde.fragen.map((f) => f.zustand), ['wartet', 'wartet']);

  // Gäste werden beim ersten Abruf vermerkt, danach schreibt der Abruf nichts mehr
  const jonas = w.tun('Jonas', 'rundeStand').runde;
  assert.strictEqual(jonas.rolle, 'gast');
  assert.strictEqual(jonas.frage, null);
  assert.strictEqual(jonas.dabei, 1);
  const vorher = w.zaehler.schreiben;
  w.tun('Jonas', 'rundeStand');
  assert.strictEqual(w.zaehler.schreiben, vorher);
  w.tun('Dave', 'rundeStand');
  assert.deepStrictEqual(w.tun('Mark', 'rundeStand').runde.dabei, ['Jonas', 'Dave']);

  // Vor der Frage kann niemand tippen
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 9000 }).ok, false);
  assert.strictEqual(w.tun('Mark', 'rundeFrage', { frage: 'flaschen' }).runde.aktiv, 'flaschen');
  const offen = w.tun('Jonas', 'rundeStand').runde.frage;
  assert.deepStrictEqual(offen, { id: 'flaschen', titel: 'Verkaufte Flaschen 2026', einheit: '', vorzeichen: false, zustand: 'offen', tipp: null, getippt: 0 });
  assert.ok(!('loesung' in offen), 'die Lösung geht vor der Auflösung nicht an die Gäste');

  // Tippen, ändern, Grenzen
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 8000 }).runde.frage.tipp, 8000);
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 9000.4 }).runde.frage.tipp, 9000, 'ändern, gerundet');
  assert.strictEqual(w.tun('Dave', 'rundeTipp', { frage: 'flaschen', tipp: 12000 }).runde.frage.getippt, 2);
  assert.strictEqual(w.tun('Paul', 'rundeTipp', { frage: 'flaschen', tipp: 10000 }).ok, true, 'wer tippt, ist dabei');
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: -5 }).ok, false, 'ohne Vorzeichen kein Minus');
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: '9000' }).ok, false);
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'gewinn', tipp: 1 }).ok, false, 'nur die offene Frage');
  assert.strictEqual(w.tun('Mark', 'rundeTipp', { frage: 'flaschen', tipp: 10000 }).fehler, 'Auf dem Gerät mit der Präsentation wird nicht getippt.');

  // Die Leitung sieht, wer getippt hat, aber keine Tipps und keine Punkte vor der Auflösung
  const leitung = w.tun('Mark', 'rundeStand').runde;
  assert.deepStrictEqual(leitung.fragen[0].getippt, ['Jonas', 'Dave', 'Paul']);
  assert.strictEqual(leitung.fragen[0].ergebnis, null);
  assert.ok(leitung.rangliste.every((x) => x.punkte === 0));
  assert.ok(!JSON.stringify(leitung).includes('9000'), 'kein Tipp vor der Auflösung');

  // Nur die Leitung öffnet, löst auf und beendet
  for (const aktion of ['rundeFrage', 'rundeAufloesen']) assert.strictEqual(w.tun('Jonas', aktion, { frage: 'flaschen' }).fehler, K.FEHLER_RUNDE_LEITUNG);
  assert.strictEqual(w.tun('Jonas', 'rundeBeenden').fehler, K.FEHLER_RUNDE_LEITUNG);
  assert.strictEqual(w.tun('Mark', 'rundeFrage', { frage: 'gibtsnicht' }).ok, false);

  const auf = w.tun('Mark', 'rundeAufloesen', { frage: 'flaschen' }).runde;
  assert.deepStrictEqual(auf.fragen[0].ergebnis, [
    { name: 'Paul', tipp: 10000, punkte: 100, abstand: 0 },
    { name: 'Jonas', tipp: 9000, punkte: 90, abstand: 1000 },
    { name: 'Dave', tipp: 12000, punkte: 80, abstand: 2000 }]);
  assert.deepStrictEqual(auf.rangliste.map((x) => [x.name, x.punkte, x.platz]), [['Paul', 100, 1], ['Jonas', 90, 2], ['Dave', 80, 3]]);
  const danach = w.tun('Jonas', 'rundeStand').runde;
  assert.strictEqual(danach.frage.loesung, 10000);
  assert.strictEqual(danach.frage.punkte, 90);
  assert.strictEqual(danach.frage.rang, 2);
  assert.strictEqual(danach.platz, 2);
  assert.strictEqual(danach.von, 3);
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 10000 }).ok, false, 'nach der Auflösung ist Schluss');

  // Zweite Frage mit Vorzeichen; wer nicht tippt, bekommt 0 Punkte
  w.tun('Mark', 'rundeFrage', { frage: 'gewinn' });
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'gewinn', tipp: -450 }).ok, true);
  assert.strictEqual(w.tun('Dave', 'rundeTipp', { frage: 'gewinn', tipp: -500 }).ok, true);
  const ende = w.tun('Mark', 'rundeAufloesen', { frage: 'gewinn' }).runde;
  assert.deepStrictEqual(ende.rangliste.map((x) => [x.name, x.punkte, x.platz]), [['Dave', 180, 1], ['Jonas', 180, 1], ['Paul', 100, 3]]);
  const paul = w.tun('Paul', 'rundeStand').runde;
  assert.strictEqual(paul.frage.tipp, null);
  assert.strictEqual(paul.frage.punkte, 0);
  assert.strictEqual(paul.frage.rang, null);
  assert.strictEqual(paul.platz, 3);

  assert.deepStrictEqual(w.tun('Mark', 'rundeBeenden'), { ok: true, runde: null });
  assert.ok(!(K.RUNDE_EIGENSCHAFT in w.props));
  assert.deepStrictEqual(w.tun('Jonas', 'rundeStand'), { ok: true, runde: null });
});

test('Krone (v64): Wer gewinnt, trägt sie 30 Tage; ein Probelauf allein vergibt keine', () => {
  const TAG = 86400000;
  // allein getestet: keine Krone, eine vorhandene bleibt
  const a = welt();
  a.props[K.RUNDE_SIEGER_EIGENSCHAFT] = JSON.stringify({ namen: ['Paul'], seit: a.zeit.ms, bis: a.zeit.ms + 5 * TAG, titel: 'alt' });
  starten(a);
  a.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  a.tun('Mark', 'rundeTipp', { frage: 'flaschen', tipp: 10000, handy: true });
  a.tun('Mark', 'rundeAufloesen', { frage: 'flaschen' });
  a.tun('Mark', 'rundeFinale');
  assert.ok(!a.zaehler.sieger, 'nichts geschrieben');
  assert.strictEqual(k.rundeKrone(a.props, 'Paul', a.zeit.ms), true);
  assert.strictEqual(k.rundeKrone(a.props, 'Mark', a.zeit.ms), false);
  // zu zweit: der Sieger bekommt die Krone, die alte ist weg
  a.tun('Jonas', 'rundeStand');
  a.tun('Mark', 'rundeFrage', { frage: 'gewinn' });
  a.tun('Jonas', 'rundeTipp', { frage: 'gewinn', tipp: -500 });
  a.tun('Mark', 'rundeAufloesen', { frage: 'gewinn' });
  a.tun('Mark', 'rundeFinale');
  const s = JSON.parse(a.props[K.RUNDE_SIEGER_EIGENSCHAFT]);
  assert.deepStrictEqual([s.namen, s.bis - s.seit, s.titel], [['Jonas', 'Mark'], 30 * TAG, 'Jahresrückblick 2026'], 'Gleichstand: beide');
  assert.strictEqual(k.rundeKrone(a.props, 'Paul', a.zeit.ms), false);
  for (const n of ['Jonas', 'Mark']) assert.strictEqual(k.rundeKrone(a.props, n, a.zeit.ms + 30 * TAG), true, n + ' bis zum letzten Tag');
  assert.strictEqual(k.rundeKrone(a.props, 'Jonas', a.zeit.ms + 30 * TAG + 1), false, 'danach nicht mehr');
  assert.strictEqual(k.rundeKrone(a.props, 'Dave', a.zeit.ms), false);
  // Die Krone überlebt das Ende der Runde
  a.tun('Mark', 'rundeBeenden');
  assert.strictEqual(k.rundeKrone(a.props, 'Jonas', a.zeit.ms), true);
  // Scheitert das Speichern der Krone, steht das Finale trotzdem (die Krone ist Beiwerk)
  const b = welt();
  starten(b);
  b.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  b.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 9000 });
  b.tun('Dave', 'rundeTipp', { frage: 'flaschen', tipp: 5000 });
  b.tun('Mark', 'rundeAufloesen', { frage: 'flaschen' });
  b.u.siegerSchreiben = () => { throw new Error('Speicher voll'); };
  const fin = b.tun('Mark', 'rundeFinale');
  assert.strictEqual(fin.ok, true);
  assert.strictEqual(fin.runde.finale, true);
  assert.strictEqual(k.rundeLesen(b.props, b.zeit.ms).finale, true, 'das Finale ist gespeichert');
  assert.strictEqual(k.rundeKrone(b.props, 'Jonas', b.zeit.ms), false);
  // Unlesbares und Leeres: keine Krone, kein Fehler
  for (const roh of [undefined, '', 'kein json', '{}', '{"namen":"Jonas","bis":9e15}', '{"namen":["Jonas"]}']) {
    assert.strictEqual(k.rundeKrone(roh === undefined ? {} : { rundeSieger: roh }, 'Jonas', a.zeit.ms), false, String(roh));
  }
  // Feld in der Übersicht
  assert.deepStrictEqual(roh(k.uebersichtMitKrone({ stand: 'x' }, 'Jonas', a.u)), { stand: 'x', krone: true });
  assert.deepStrictEqual(roh(k.uebersichtMitKrone({ stand: 'x' }, 'Dave', a.u)), { stand: 'x', krone: false });
  assert.strictEqual(k.uebersichtMitKrone(null, 'Jonas', a.u), null);
});

test('Leitung am Gerät (v61): Wer präsentiert, rät am eigenen Handy mit', () => {
  const w = welt();
  assert.strictEqual(w.tun('Mark', 'rundeStarten', { titel: 'T', fragen: FRAGEN, rundeSchluessel: 'zu kurz' }).fehler, K.FEHLER_ANFRAGE);
  assert.strictEqual(w.tun('Mark', 'rundeStarten', { titel: 'T', fragen: FRAGEN, rundeSchluessel: undefined }).fehler, K.FEHLER_ANFRAGE);
  starten(w);
  assert.ok(!w.props[K.RUNDE_EIGENSCHAFT].includes(schluessel('Mark')), 'gespeichert ist nur der Hash des Schlüssels');
  // Laptop: Leitung. Handy derselben Person: Gast, wird als dabei vermerkt
  assert.strictEqual(w.tun('Mark', 'rundeStand').runde.rolle, 'leitung');
  const handy = w.tun('Mark', 'rundeStand', { handy: true }).runde;
  assert.strictEqual(handy.rolle, 'gast');
  assert.ok(!('fragen' in handy), 'das Handy bekommt keine Sicht der Leitung');
  assert.deepStrictEqual(w.tun('Mark', 'rundeStand').runde.dabei, ['Mark']);
  // Befehle der Leitung gehen nur vom Gerät mit dem Schlüssel
  for (const a of ['rundeFrage', 'rundeAufloesen']) assert.strictEqual(w.tun('Mark', a, { frage: 'flaschen', handy: true }).fehler, K.FEHLER_RUNDE_LEITUNG, a);
  assert.strictEqual(w.tun('Mark', 'rundeFinale', { handy: true }).fehler, K.FEHLER_RUNDE_LEITUNG);
  assert.strictEqual(w.tun('Mark', 'rundeFrage', { frage: 'flaschen', rundeSchluessel: schluessel('Jonas') }).fehler, K.FEHLER_RUNDE_LEITUNG);
  w.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  // Tippen: am Handy ja, am Laptop nein
  assert.strictEqual(w.tun('Mark', 'rundeTipp', { frage: 'flaschen', tipp: 9900, handy: true }).runde.frage.tipp, 9900);
  assert.strictEqual(w.tun('Mark', 'rundeTipp', { frage: 'flaschen', tipp: 10000 }).ok, false);
  w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 9000 });
  const auf = w.tun('Mark', 'rundeAufloesen', { frage: 'flaschen' }).runde;
  assert.deepStrictEqual(auf.rangliste.map((x) => [x.name, x.punkte, x.platz]), [['Mark', 99, 1], ['Jonas', 90, 2]]);
  assert.strictEqual(w.tun('Mark', 'rundeStand', { handy: true }).runde.frage.punkte, 99);
  // Das Lebenszeichen kommt nur vom Gerät mit dem Schlüssel
  w.zeit.ms += K.RUNDE_PULS_SCHREIBEN_MS;
  const vorher = w.zaehler.schreiben;
  w.tun('Mark', 'rundeStand', { puls: true, handy: true });
  assert.strictEqual(w.zaehler.schreiben, vorher);
  w.tun('Mark', 'rundeStand', { puls: true });
  assert.strictEqual(w.zaehler.schreiben, vorher + 1);
  // Beenden darf die Person von jedem ihrer Geräte (Ausweg nach einem Neuladen), jemand anderes nicht
  assert.strictEqual(w.tun('Jonas', 'rundeBeenden').fehler, K.FEHLER_RUNDE_LEITUNG);
  assert.deepStrictEqual(w.tun('Mark', 'rundeBeenden', { handy: true }), { ok: true, runde: null });
});

test('Finale (v61): Die Bestenliste sehen die Gäste erst, wenn die Leitung sie zeigt', () => {
  const w = welt();
  starten(w);
  w.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 9000 });
  w.tun('Dave', 'rundeStand');
  w.tun('Mark', 'rundeAufloesen', { frage: 'flaschen' });
  const vor = w.tun('Jonas', 'rundeStand').runde;
  assert.strictEqual(vor.finale, false);
  assert.deepStrictEqual(vor.rangliste, [], 'vor dem Finale keine Liste am Handy');
  assert.strictEqual(vor.platz, 1, 'den eigenen Platz schon');
  assert.strictEqual(w.tun('Jonas', 'rundeFinale').fehler, K.FEHLER_RUNDE_LEITUNG);
  assert.strictEqual(w.tun('Mark', 'rundeFinale', { runde: 'andere' }).fehler, K.FEHLER_RUNDE_KEINE);
  assert.strictEqual(w.tun('Mark', 'rundeFinale').runde.finale, true);
  const nach = w.tun('Jonas', 'rundeStand').runde;
  assert.strictEqual(nach.finale, true);
  assert.deepStrictEqual(nach.rangliste, [{ name: 'Jonas', punkte: 90, platz: 1 }], 'nur wer getippt hat');
  // Finale mit einer noch offenen Frage (die Leitung ist vorbeigesprungen): Die Frage ist zu, getippt wird nicht mehr
  const v = welt();
  starten(v);
  v.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  v.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 9000 });
  const fin = v.tun('Mark', 'rundeFinale').runde;
  assert.deepStrictEqual(fin.fragen.map((x) => x.zustand), ['wartet', 'wartet']);
  assert.strictEqual(v.tun('Dave', 'rundeTipp', { frage: 'flaschen', tipp: 9500 }).ok, false);
  // zurück zu dieser Frage: wieder offen, das Finale ist aufgehoben, die Tipps sind noch da
  const wieder = v.tun('Mark', 'rundeFrage', { frage: 'flaschen' }).runde;
  assert.strictEqual(wieder.finale, false);
  assert.deepStrictEqual(wieder.fragen[0].getippt, ['Jonas']);
  assert.strictEqual(v.tun('Dave', 'rundeTipp', { frage: 'flaschen', tipp: 9500 }).ok, true);
  // eine schon aufgelöste Frage noch einmal zeigen hebt das Finale nicht auf
  v.tun('Mark', 'rundeAufloesen', { frage: 'flaschen' });
  v.tun('Mark', 'rundeFinale');
  assert.strictEqual(v.tun('Mark', 'rundeFrage', { frage: 'flaschen' }).runde.finale, true);
});

test('Eine offene Frage wartet wieder, wenn die Leitung eine andere öffnet; Tipps bleiben', () => {
  const w = welt();
  starten(w);
  w.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 9000 });
  const r = w.tun('Mark', 'rundeFrage', { frage: 'gewinn' }).runde;
  assert.deepStrictEqual(r.fragen.map((f) => f.zustand), ['wartet', 'offen']);
  assert.deepStrictEqual(r.fragen[0].getippt, ['Jonas']);
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 1 }).ok, false);
  // zurück zur ersten: wieder offen, eine aufgelöste bleibt aufgelöst
  w.tun('Mark', 'rundeAufloesen', { frage: 'gewinn' });
  const z = w.tun('Mark', 'rundeFrage', { frage: 'flaschen' }).runde;
  assert.deepStrictEqual(z.fragen.map((f) => f.zustand), ['offen', 'aufgeloest']);
});

test('Nur eine Runde: Wer anders kann keine zweite starten, die Leitung selbst beginnt neu', () => {
  const w = welt();
  starten(w);
  assert.strictEqual(starten(w, 'Dave').fehler, 'Es läuft schon eine Runde von Mark.');
  w.tun('Jonas', 'rundeStand');
  const neu = starten(w).runde;
  assert.deepStrictEqual(neu.dabei, [], 'neue Runde, neuer Anfang');
  // nach dem Ablauf darf jede Person
  w.zeit.ms += K.RUNDE_PULS_MS + 1;
  assert.strictEqual(starten(w, 'Dave').ok, true);
  assert.strictEqual(starten(w, 'Dave').runde.leiter, 'Dave');
  for (const d of [{ titel: '', fragen: FRAGEN }, { titel: 'T', fragen: [] }, { fragen: FRAGEN }]) {
    assert.strictEqual(w.tun('Dave', 'rundeStarten', d).fehler, K.FEHLER_ANFRAGE);
  }
});

test('Lebenszeichen: Der Abruf der Leitung hält die Runde am Leben, geschrieben wird aber selten', () => {
  const w = welt();
  starten(w);
  const nach = w.zaehler.schreiben;
  w.zeit.ms += K.RUNDE_PULS_SCHREIBEN_MS - 1;
  w.tun('Mark', 'rundeStand', { puls: true });
  assert.strictEqual(w.zaehler.schreiben, nach, 'noch frisch genug');
  w.zeit.ms += 1;
  // Ohne `puls` (z. B. das Handy der Leitung, auf dem keine Präsentation läuft) ist der Abruf kein Lebenszeichen
  w.tun('Mark', 'rundeStand');
  w.tun('Mark', 'rundeStand', { puls: 'ja' });
  assert.strictEqual(w.zaehler.schreiben, nach);
  w.tun('Mark', 'rundeStand', { puls: true });
  assert.strictEqual(w.zaehler.schreiben, nach + 1);
  // Ein Gast hält die Runde nicht am Leben
  w.zeit.ms += K.RUNDE_PULS_MS;
  w.tun('Jonas', 'rundeStand');
  w.zeit.ms += 1;
  assert.deepStrictEqual(w.tun('Jonas', 'rundeStand'), { ok: true, runde: null });
  assert.deepStrictEqual(w.tun('Mark', 'rundeFrage', { runde: 'runde-1', frage: 'flaschen' }), { ok: false, fehler: K.FEHLER_RUNDE_KEINE });
});

test('Runden-ID: Befehle und Tipps einer alten Runde ändern die neue nicht', () => {
  const w = welt();
  const alt = starten(w).runde.id;
  w.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  const neu = starten(w).runde.id; // dieselbe Leitung beginnt neu
  assert.notStrictEqual(alt, neu);
  w.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  // verspäteter Tipp und verspätete Befehle mit der alten ID
  assert.deepStrictEqual(w.tun('Jonas', 'rundeTipp', { runde: alt, frage: 'flaschen', tipp: 1 }), { ok: false, fehler: K.FEHLER_RUNDE_KEINE });
  assert.deepStrictEqual(w.tun('Mark', 'rundeAufloesen', { runde: alt, frage: 'flaschen' }), { ok: false, fehler: K.FEHLER_RUNDE_KEINE });
  const schreiben = w.zaehler.schreiben;
  const ende = w.tun('Mark', 'rundeBeenden', { runde: alt });
  assert.strictEqual(ende.ok, true);
  assert.strictEqual(ende.runde.id, neu, 'die neue Runde läuft weiter');
  assert.strictEqual(w.zaehler.schreiben, schreiben, 'nichts geschrieben');
  // ohne ID geht nichts außer Beenden
  for (const a of ['rundeFrage', 'rundeAufloesen']) assert.strictEqual(w.tun('Mark', a, { runde: undefined, frage: 'flaschen' }).fehler, K.FEHLER_ANFRAGE);
  assert.strictEqual(w.tun('Jonas', 'rundeTipp', { runde: 7, frage: 'flaschen', tipp: 1 }).fehler, K.FEHLER_ANFRAGE);
  assert.strictEqual(w.tun('Mark', 'rundeBeenden', { runde: 7 }).fehler, K.FEHLER_ANFRAGE);
  assert.deepStrictEqual(w.tun('Mark', 'rundeBeenden', { runde: neu }), { ok: true, runde: null });
});

test('Größe: gezählt wird in UTF-8-Bytes, zu große Runden werden nicht geschrieben', () => {
  assert.strictEqual(k.rundeBytes_('abc'), 3);
  assert.strictEqual(k.rundeBytes_('äö€'), 2 + 2 + 3);
  assert.strictEqual(k.rundeBytes_('😀'), 4);
  const w = welt();
  starten(w);
  w.tun('Mark', 'rundeFrage', { frage: 'flaschen' });
  let fehler = null;
  for (let i = 0; i < 30 && !fehler; i++) {
    const e = w.tun('😀'.repeat(40) + i, 'rundeTipp', { frage: 'flaschen', tipp: 1 }); // je Person rund 340 Bytes (dabei und Tipp)
    if (!e.ok) fehler = e.fehler;
  }
  assert.strictEqual(fehler, K.FEHLER_ANFRAGE, 'irgendwann ist Schluss');
  assert.ok(Buffer.byteLength(w.props[K.RUNDE_EIGENSCHAFT], 'utf8') <= K.RUNDE_MAX_BYTES);
});

test('Sperre belegt: beschäftigt statt halb geschrieben', () => {
  const w = welt();
  w.zaehler.belegt = true;
  assert.deepStrictEqual(starten(w), { ok: false, fehler: K.FEHLER_BESCHAEFTIGT });
  assert.strictEqual(w.zaehler.schreiben, 0);
});

test('rundeSperre: Gäste bekommen keine Zahlen, die Leitung alles, freie Aktionen bleiben frei', () => {
  const w = welt();
  for (const a of ['uebersicht', 'ping', 'verlauf', 'buchen']) assert.strictEqual(k.rundeSperre(a, 'Jonas', w.u), null, 'ohne Runde frei');
  starten(w);
  const s = roh(k.rundeSperre('uebersicht', 'Jonas', w.u));
  assert.strictEqual(s.ok, true);
  assert.strictEqual(s.gesperrt, true);
  assert.strictEqual(s.name, 'Jonas');
  assert.strictEqual(s.runde.rolle, 'gast');
  assert.strictEqual(roh(k.rundeSperre('ping', 'Jonas', w.u)).gesperrt, true);
  for (const a of ['verlauf', 'buchen', 'stornieren', 'verkaufStandort', 'aufgabeAnlegen', 'aufgabeAendern', 'gibtsnicht']) {
    assert.deepStrictEqual(roh(k.rundeSperre(a, 'Jonas', w.u)), { ok: false, fehler: K.FEHLER_RUNDE_LAEUFT }, a);
  }
  for (const a of ['rundeStand', 'rundeTipp', 'pushAnmelden', 'pushAbmelden']) assert.strictEqual(k.rundeSperre(a, 'Jonas', w.u), null, a);
  for (const a of ['uebersicht', 'ping', 'verlauf', 'buchen']) assert.strictEqual(k.rundeSperre(a, 'Mark', w.u, { rundeSchluessel: schluessel('Mark') }), null, 'Leitung frei: ' + a);
  // Das Handy derselben Person (ohne oder mit falschem Schlüssel) ist gesperrt wie alle anderen
  for (const d of [undefined, {}, { rundeSchluessel: schluessel('Jonas') }, { rundeSchluessel: 'kein hex' }, { rundeSchluessel: 7 }]) {
    assert.strictEqual(roh(k.rundeSperre('uebersicht', 'Mark', w.u, d)).gesperrt, true, JSON.stringify(d));
    assert.strictEqual(roh(k.rundeSperre('uebersicht', 'Mark', w.u, d)).runde.rolle, 'gast');
  }
  w.zeit.ms += K.RUNDE_PULS_MS + 1;
  assert.strictEqual(k.rundeSperre('uebersicht', 'Jonas', w.u), null, 'abgelaufen: wieder frei');
});

// Über doPost mit den Google-Attrappen ---------------------------------------------------------------------------

function ganz() {
  const { welt: g, globals } = neueWelt();
  const api = ladeAlles(globals);
  g.tabs['Verkäufe'] = [D.verkaufKopf(), D.rechnungszeile(2026, 11, 4, 'Karlsruhe', 'Bar Eins', 120, 140)];
  g.zellen.B9 = 120;
  g.tabs['Lager-Log'] = [D.lagerKopf(), [D.zelle(2026, 10, 31), 'Lager Süd', 'Inventur', 2000, '', 'Mark', '', new Date('2026-10-31T17:00:00Z'), 'i1', '']];
  g.tabs['App-Einstellungen'] = D.einstellungen();
  g.tabs['Abfüllungen'] = [['Abfüllung', 'Monat', 'Flaschen'], ['1. Abfüllung', D.serie(2026, 7, 1), 3000]];
  g.tabs['Lager'] = [['Standort', 'Bestand (Flaschen)', 'Kisten', 'Letzte Inventur', 'Schwund bei letzter Inventur', 'Stand'],
    ['Lager Süd', '', '', 'noch keine'], ['Lager Nord', '', '', 'noch keine'], ['Lager Ost', '', '', 'noch keine'], ['Summe']];
  const codes = {};
  for (const name of ['Mark', 'Jonas']) {
    api.codeAnlegen(name);
    codes[name] = /Zugangscode für .+?: ([A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4})/.exec(g.logs[g.logs.length - 1])[1];
  }
  /** Wie die App: Befehle und Tipps nennen die ID der laufenden Runde. */
  const post = (name, aktion, daten) => {
    let id;
    try { id = JSON.parse(g.props.runde).id; } catch (e) { id = undefined; }
    const mit = id && aktion !== 'rundeStand' && aktion !== 'rundeStarten' && aktion.indexOf('runde') === 0 ? { runde: id } : {};
    if (name === 'Mark') mit.rundeSchluessel = schluessel('Mark'); // Marks Laptop leitet: Der Schlüssel geht bei jeder Anfrage mit
    return JSON.parse(api.doPost({ postData: { contents: JSON.stringify(Object.assign(mit, daten || {}, { code: codes[name], aktion: aktion })), type: 'text/plain' } }).text);
  };
  return { g, api, post };
}

test('doPost: Während der Runde bekommt nur die Leitung Zahlen, danach wieder alle', () => {
  const { g, post } = ganz();
  assert.ok(post('Jonas', 'uebersicht').kennzahlen, 'vorher normal');
  assert.deepStrictEqual(post('Jonas', 'rundeStand'), { ok: true, name: 'Jonas', runde: null });

  const start = post('Mark', 'rundeStarten', { titel: 'Jahresrückblick 2026', fragen: FRAGEN });
  assert.strictEqual(start.ok, true);
  assert.strictEqual(start.name, 'Mark');
  assert.strictEqual(start.runde.rolle, 'leitung');

  const gelesen = g.sheetLesen.length;
  const zu = post('Jonas', 'uebersicht');
  assert.strictEqual(zu.gesperrt, true);
  assert.strictEqual(zu.runde.titel, 'Jahresrückblick 2026');
  for (const feld of ['kennzahlen', 'verkaeufe', 'lager', 'verkaufListe', 'kosten', 'stand']) assert.ok(!(feld in zu), feld + ' fehlt in der gesperrten Antwort');
  const ping = post('Jonas', 'ping');
  assert.strictEqual(ping.gesperrt, true);
  assert.ok(!('bestand' in ping));
  assert.deepStrictEqual(post('Jonas', 'verlauf'), { ok: false, fehler: K.FEHLER_RUNDE_LAEUFT });
  assert.deepStrictEqual(post('Jonas', 'buchen', { art: 'Bruch', standort: 'Lager Süd', flaschen: 1, datum: '2026-12-01' }), { ok: false, fehler: K.FEHLER_RUNDE_LAEUFT });
  assert.strictEqual(g.sheetLesen.length, gelesen, 'für Gäste wird das Sheet gar nicht gelesen');
  assert.deepStrictEqual(g.sheetSchreiben, [], 'nichts ins Sheet geschrieben');
  assert.ok(post('Mark', 'uebersicht').kennzahlen, 'die Leitung sieht alles');

  post('Mark', 'rundeFrage', { frage: 'flaschen' });
  assert.strictEqual(post('Jonas', 'rundeTipp', { frage: 'flaschen', tipp: 9000 }).runde.frage.tipp, 9000);
  const auf = post('Mark', 'rundeAufloesen', { frage: 'flaschen' });
  assert.deepStrictEqual(auf.runde.rangliste, [{ name: 'Jonas', punkte: 90, tipps: 1, platz: 1 }]);

  assert.deepStrictEqual(post('Mark', 'rundeBeenden'), { ok: true, name: 'Mark', runde: null });
  assert.ok(post('Jonas', 'uebersicht').kennzahlen, 'danach wieder normal');
  // In den Skripteigenschaften wurde nur die Runde angefasst (außer den Codes beim Anlegen)
  assert.deepStrictEqual(Array.from(new Set(g.propsSchreiben.filter((x) => !/CODE/.test(x)))).sort(), ['delete runde', 'set runde']);
  assert.strictEqual(post('Jonas', 'uebersicht').krone, false, 'Feld `krone` steht in jeder Übersicht');
  // Die Lösungen stehen nie im Log
  assert.ok(!g.alleAusgaben().some((x) => String(x).includes('10000')));
});

test('doPost: ohne gültigen Code keine Auskunft über die Runde', () => {
  const { post, api } = ganz();
  post('Mark', 'rundeStarten', { titel: 'T', fragen: FRAGEN });
  const aus = JSON.parse(api.doPost({ postData: { contents: JSON.stringify({ code: 'AAAA-BBBB-CCCC', aktion: 'rundeStand' }), type: 'text/plain' } }).text);
  assert.deepStrictEqual(aus, { ok: false, fehler: 'Code ungültig' });
});

test('Notfall-Knopf im Editor beendet die Runde', () => {
  const { g, api, post } = ganz();
  post('Mark', 'rundeStarten', { titel: 'T', fragen: FRAGEN });
  assert.strictEqual(post('Jonas', 'uebersicht').gesperrt, true);
  api.rundeBeendenJetzt();
  assert.ok(post('Jonas', 'uebersicht').kennzahlen);
  assert.ok(!('runde' in g.props));
});
