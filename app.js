'use strict';
/*
 * Routine-Tracker – 12 Wochen, Montag bis Sonntag, zum Antippen. Grundgerüst aus ~/Documents/Projekte/_vorlage-app.
 * Alle Daten bleiben im Speicher dieses Geräts (localStorage). Nichts wird ins Internet geschickt.
 */
const VERSION = '1.1'; // zusammen mit ?v= in index.html und CACHE in sw.js hochzählen
const APP = { id: 'routine-tracker', name: 'Routine-Tracker', kurz: 'Routine' };

/* ================= Start-Protokoll ================= */
// Im Heimnetz-Betrieb meldet die App dem Mac, wie weit der Start ist (nur Schritte und Fehler, keine Daten).
const MELDEN = location.protocol === 'http:' && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname);
function melden(text) {
  if (!MELDEN) return;
  try { fetch('protokoll', { method: 'POST', body: String(text).slice(0, 600), keepalive: true }).catch(() => {}); } catch (_) { /* egal */ }
}
let startSchritt = 'Start';
function schritt(name) { startSchritt = name; melden(`Schritt: ${name}`); }
function mitZeitlimit(versprechen, ms, text) {
  return Promise.race([versprechen, new Promise((_, fehl) => setTimeout(() => fehl(new Error(text || 'Zeitüberschreitung')), ms))]);
}

/* ================= Helfer ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad2 = (n) => String(n).padStart(2, '0');
// Kennungen aus Dateien nur annehmen, wenn sie aussehen wie selbst erzeugte (Schutz vor präparierten Dateien)
const idOk = (v) => typeof v === 'string' && /^[a-z0-9]{1,40}$/i.test(v);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const heute = () => { const d = new Date(); return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; };
function datumDE(iso) {
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [j, m, t] = iso.split('-');
  return `${t}.${m}.${j}`;
}
const dateiname = (teile, endung) => `${teile.filter(Boolean).join('_').replace(/[^\p{L}\p{N}._-]+/gu, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 90)}.${endung}`;

/* ================= Datum (rechnet in UTC, damit die Zeitumstellung nichts verschiebt) ================= */
const isoOk = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const plusTage = (iso, n) => new Date(Date.parse(iso) + n * 86400000).toISOString().slice(0, 10);
const wochentag = (iso) => (new Date(iso).getUTCDay() + 6) % 7; // 0 = Montag
const TAGE = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
const WOCHEN = 12;
const FARBEN = ['#C04A32', '#B8581D', '#97690A', '#77721C', '#557D2C', '#337A4B', '#267A72', '#28708F', '#4668A8', '#6656A3', '#8C4F96', '#B04A75'];

/* ================= Speicher (localStorage) ================= */
const K = { liste: `${APP.id}.liste`, auswahl: `${APP.id}.auswahl` };
function lade(key, fallback) {
  try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : fallback; } catch (_) { return fallback; }
}
function sichere(key, wert) {
  try { localStorage.setItem(key, JSON.stringify(wert)); return true; } catch (e) { fehler(new Error(`Speichern nicht möglich: ${e.message}`)); return false; }
}
// Eine Routine: { id, name, start: 'JJJJ-MM-TT', haken: ['JJJJ-MM-TT', …] }
const S = { liste: [], auswahl: '', tab: 'heute', tag: heute() };
// Feste Kennungen, damit eine eingespielte Sicherung die beiden ersetzt statt verdoppelt
const startListe = () => [
  { id: 'supermikroben', name: 'SuperMikroben', start: heute(), haken: [] },
  { id: 'superbiom', name: 'SuperBiom', start: heute(), haken: [] },
];
function pruefeRoutine(r) {
  if (!r || typeof r !== 'object' || !idOk(r.id) || !isoOk(r.start)) return null;
  return { id: r.id, name: String(r.name || 'Ohne Namen').slice(0, 40), start: r.start, haken: [...new Set(Array.isArray(r.haken) ? r.haken.filter(isoOk) : [])].sort() };
}
const listeSichern = () => sichere(K.liste, S.liste);

/* ================= Rechnen ================= */
const ersterMontag = (r) => plusTage(r.start, -wochentag(r.start));
const letzterTag = (r) => plusTage(ersterMontag(r), WOCHEN * 7 - 1);
const imBlatt = (r, tag) => tag >= r.start && tag <= letzterTag(r);
const hatHaken = (r, tag) => r.haken.includes(tag);
const wocheVon = (r, tag) => Math.floor((Date.parse(tag) - Date.parse(ersterMontag(r))) / 604800000) + 1;
const geschafft = (r) => r.haken.filter((d) => imBlatt(r, d)).length;
const gesamt = (r) => WOCHEN * 7 - wochentag(r.start);
function umschalten(r, tag) {
  const alt = r.haken;
  r.haken = hatHaken(r, tag) ? alt.filter((d) => d !== tag) : [...alt, tag].sort();
  if (!listeSichern()) r.haken = alt;
}

/* ================= Meldungen ================= */
let toastTimer = null;
function toast(text, ms = 2600) {
  const t = $('#toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function fehler(e) {
  console.error(e);
  versteckeLaden();
  toast(`Fehler: ${e && e.message ? e.message : e}`, 5000);
}
function zeigeLaden(text) { $('#laden-text').textContent = text || 'Bitte warten …'; $('#laden').hidden = false; }
function versteckeLaden() { $('#laden').hidden = true; }
function oeffneOverlay(html) {
  const ov = $('#overlay');
  ov.innerHTML = html;
  ov.hidden = false;
  ov.onclick = null;
  document.documentElement.classList.add('gesperrt');
  return ov;
}
function schliesseOverlay() {
  const ov = $('#overlay');
  ov.hidden = true;
  ov.innerHTML = '';
  ov.onclick = null;
  document.documentElement.classList.remove('gesperrt');
}
function setzeKopf(titel, unter) { $('#titel').textContent = titel; $('#untertitel').textContent = unter || ''; }

/* ================= Bausteine ================= */
const IST_IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const IST_APP = navigator.standalone === true || (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
function hinweisWeg() { try { return localStorage.getItem('installHinweisWeg') === '1'; } catch (_) { return false; } }
function htmlInstallHinweis() {
  if (!IST_IOS || IST_APP || hinweisWeg()) return '';
  return `<section class="karte install-hinweis" id="install-hinweis">
    <h2>Als App auf den Home-Bildschirm</h2>
    <ol>
      <li>In Safari auf <b>Teilen</b> tippen (Viereck mit Pfeil nach oben).<br>
        <small>Siehst du es nicht? Erst unten auf <b>•••</b> (drei Punkte) tippen, dann auf <b>Teilen</b>.</small></li>
      <li><b>„Zum Home-Bildschirm“</b> wählen (eventuell etwas nach unten wischen) → <b>Hinzufügen</b>.</li>
      <li>Ab jetzt die App über das neue Symbol starten – nur dort liegen deine Daten.</li>
    </ol>
    <button class="leise" data-aktion="installHinweisWeg">Hinweis ausblenden</button>
  </section>`;
}

/* ================= Ansicht: Heute ================= */
function renderHeute() {
  const h = heute();
  setzeKopf('Heute', `${TAGE[wochentag(h)]}, ${datumDE(h)}`);
  $('#ansicht').innerHTML = htmlInstallHinweis() + (S.liste.length ? S.liste.map((r) => {
    const da = hatHaken(r, h);
    const n = geschafft(r);
    let knopf;
    if (h < r.start) knopf = `<p class="hinweis">Startet am ${esc(datumDE(r.start))}.</p>`;
    else if (h > letzterTag(r)) knopf = '<p class="hinweis">Die 12 Wochen sind um. Für eine neue Runde im Blatt auf „Ändern“ tippen und ein neues Startdatum wählen.</p>';
    else knopf = `<button class="riesig${da ? ' erledigt' : ''}" data-aktion="haken" data-id="${esc(r.id)}" data-tag="${h}" aria-pressed="${da}">${da ? '✓ Erledigt' : 'Abhaken'}<small>${da ? 'Noch einmal tippen nimmt den Haken weg' : 'Heute noch offen'}</small></button>`;
    return `<section class="karte">
      <h2>${esc(r.name)} <small>${imBlatt(r, h) ? `Woche ${wocheVon(r, h)} von ${WOCHEN}` : ''}</small></h2>
      ${knopf}
      <div class="balken"><span style="width:${Math.round((n / gesamt(r)) * 100)}%"></span></div>
      <p class="hinweis">${n} von ${gesamt(r)} Tagen geschafft</p>
      <button class="breit" data-aktion="blatt" data-id="${esc(r.id)}">12-Wochen-Blatt ansehen</button>
    </section>`;
  }).join('') : '<p class="leer">Noch keine Routine angelegt.</p><button class="riesig" data-aktion="neu">+ Neue Routine</button>');
}

/* ================= Ansicht: Blatt ================= */
function renderBlatt() {
  const r = S.liste.find((x) => x.id === S.auswahl) || S.liste[0];
  setzeKopf('12-Wochen-Blatt', r ? `${geschafft(r)} von ${gesamt(r)}` : '');
  if (!r) { $('#ansicht').innerHTML = '<p class="leer">Noch keine Routine angelegt.</p><button class="riesig" data-aktion="neu">+ Neue Routine</button>'; return; }
  const h = heute();
  const mo = ersterMontag(r);
  const zeilen = FARBEN.map((f, w) => `<div class="woche" style="--f:${f}"><span class="w-knopf">Woche ${w + 1}</span>${TAGE.map((name, d) => {
    const tag = plusTage(mo, w * 7 + d);
    const da = hatHaken(r, tag);
    if (tag < r.start) return '<span class="zelle aus"></span>';
    return `<button class="zelle${da ? ' an' : ''}${tag === h ? ' heute' : ''}${tag > h ? ' spaeter' : ''}" data-aktion="haken" data-id="${esc(r.id)}" data-tag="${tag}" aria-pressed="${da}" aria-label="${name}, ${datumDE(tag)}">${da ? '✓' : Number(tag.slice(8))}</button>`;
  }).join('')}</div>`).join('');
  $('#ansicht').innerHTML = `<div class="chips">${S.liste.map((x) => `<button class="${x.id === r.id ? 'aktiv' : ''}" data-aktion="blatt" data-id="${esc(x.id)}">${esc(x.name)}</button>`).join('')}</div>
    <section class="karte blatt">
      <div class="woche kopf"><span></span>${TAGE.map((n) => `<span>${n.slice(0, 2)}</span>`).join('')}</div>${zeilen}
    </section>
    <p class="hinweis">Start am ${esc(datumDE(r.start))}, letzter Tag ${esc(datumDE(letzterTag(r)))}. Vergessene Tage kannst du nachtragen.</p>
    <div class="knopfreihe">
      <button data-aktion="aendern" data-id="${esc(r.id)}">Ändern</button>
      <button data-aktion="neu">+ Neue Routine</button>
    </div>`;
}
function routineFenster(r) {
  const ov = oeffneOverlay(`<div class="ov-box">
    <h2>${r ? 'Routine ändern' : 'Neue Routine'}</h2>
    <label>Name<input id="r-name" type="text" maxlength="40" autocomplete="off" value="${esc(r ? r.name : '')}" placeholder="z. B. Spazieren gehen"></label>
    <label>Start am<input id="r-start" type="date" value="${esc(r ? r.start : heute())}"></label>
    <p class="hinweis">Mit einem neuen Startdatum beginnt das Blatt neu. Haken außerhalb der 12 Wochen bleiben gespeichert, werden aber nicht angezeigt.</p>
    <div class="knopfreihe senkrecht">
      <button class="primaer" data-x="speichern">Speichern</button>
      ${r ? '<button class="gefahr" data-x="loeschen">Routine löschen</button>' : ''}
      <button data-x="zu">Abbrechen</button>
    </div></div>`);
  ov.onclick = (e) => {
    const x = e.target.closest('[data-x]');
    if (!x) return;
    if (x.dataset.x === 'speichern') {
      const name = $('#r-name').value.trim();
      const start = $('#r-start').value;
      if (!name) { toast('Bitte einen Namen eintragen.'); return; }
      if (!isoOk(start)) { toast('Bitte ein Startdatum wählen.'); return; }
      if (r) { r.name = name; r.start = start; } else { r = { id: uid(), name, start, haken: [] }; S.liste.push(r); }
      listeSichern();
      waehle(r.id);
    } else if (x.dataset.x === 'loeschen') {
      if (!confirm(`„${r.name}“ mit allen Haken wirklich löschen?\n\nDas kann man nicht rückgängig machen.`)) return;
      S.liste = S.liste.filter((y) => y.id !== r.id);
      listeSichern();
      toast('Gelöscht');
    }
    schliesseOverlay();
    zeige(x.dataset.x === 'zu' ? S.tab : 'blatt');
  };
}
function waehle(id) { S.auswahl = id; sichere(K.auswahl, id); }

/* ================= Ansicht: Einstellungen ================= */
function renderEinstellungen() {
  setzeKopf('Einstellungen', '');
  $('#ansicht').innerHTML = `
  <section class="karte">
    <h2>Datensicherung</h2>
    <p class="hinweis">Deine Haken liegen nur auf diesem Gerät, nirgendwo sonst. Löschst du die App vom Home-Bildschirm, sind sie weg. Erstelle deshalb ab und zu eine Sicherung und leg sie z. B. in „Dateien“ ab.</p>
    <div class="knopfreihe">
      <button data-aktion="sicherungErstellen">Sicherung erstellen</button>
      <button data-aktion="dateiLaden">Sicherung einspielen</button>
    </div>
    <p class="hinweis">${S.liste.length} Routine${S.liste.length === 1 ? '' : 'n'} gespeichert.</p>
  </section>
  <p class="fuss">${esc(APP.name)} · Version ${VERSION}</p>`;
}

/* ================= Navigation ================= */
function zeichne() {
  S.tag = heute();
  if (S.tab === 'heute') renderHeute();
  else if (S.tab === 'blatt') renderBlatt();
  else renderEinstellungen();
}
function zeige(tab) {
  S.tab = tab;
  $$('.tabbar button').forEach((b) => b.setAttribute('aria-current', b.dataset.tab === tab ? 'page' : 'false'));
  zeichne();
  window.scrollTo(0, 0);
}

/* ================= Teilen, Herunterladen, Drucken ================= */
function kannTeilen(datei) {
  try { return !!(navigator.canShare && navigator.canShare({ files: [datei] })); } catch (_) { return false; }
}
async function teileDatei(datei, titel) {
  if (kannTeilen(datei)) {
    try { await navigator.share({ files: [datei], title: datei.name }); return; } catch (e) {
      if (e.name === 'AbortError') return;
      // z. B. wenn Safari den Tipp „vergessen“ hat (zu lange gewartet) – dann mit eigenem Knopf nochmal
    }
  }
  dateiFenster(datei, titel);
}
// Fallback ohne Teilen-Menü (z. B. im Heimnetz über http): Herunterladen oder Ansehen
function dateiFenster(datei, titel) {
  const url = URL.createObjectURL(datei);
  const kb = Math.max(1, Math.round(datei.size / 1024));
  const teilbar = kannTeilen(datei);
  const ov = oeffneOverlay(`<div class="ov-box">
    <h2>${esc(titel)}</h2>
    <p>${esc(datei.name)}<br><small class="hinweis">${kb} KB</small></p>
    <div class="knopfreihe senkrecht">
      ${teilbar ? '<button class="primaer" data-x="teilen">Teilen / Senden / Drucken</button>' : ''}
      ${teilbar ? '' : `<a class="knopf primaer" href="${url}" download="${esc(datei.name)}">Herunterladen</a>
      <a class="knopf" href="${url}" target="_blank" rel="noopener">Ansehen</a>`}
      <button data-x="zu">Schließen</button>
    </div></div>`);
  ov.onclick = async (e) => {
    const x = e.target.closest('[data-x]');
    if (!x) return;
    if (x.dataset.x === 'teilen') {
      try { await navigator.share({ files: [datei], title: datei.name }); } catch (err) { if (err.name !== 'AbortError') fehler(err); }
      return;
    }
    schliesseOverlay();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };
}
/* ================= Aktionen (Knöpfe mit data-aktion) ================= */
const aktionen = {
  tab: (b) => zeige(b.dataset.tab),
  installHinweisWeg() {
    try { localStorage.setItem('installHinweisWeg', '1'); } catch (_) { /* egal */ }
    const k = $('#install-hinweis');
    if (k) k.remove();
  },
  haken(b) {
    const r = S.liste.find((x) => x.id === b.dataset.id);
    const tag = b.dataset.tag;
    if (!r || !isoOk(tag)) return;
    if (tag > heute()) { toast('Dieser Tag kommt erst noch.'); return; }
    umschalten(r, tag);
    zeichne();
  },
  blatt(b) { waehle(b.dataset.id); zeige('blatt'); },
  aendern(b) { const r = S.liste.find((x) => x.id === b.dataset.id); if (r) routineFenster(r); },
  neu: () => routineFenster(null),
  dateiLaden() { const i = $('#datei-eingabe'); i.value = ''; i.click(); },
  sicherungErstellen: () => sicherungErstellen(),
};

/* ================= Datensicherung ================= */
async function sicherungErstellen() {
  const json = JSON.stringify({ app: APP.id, art: 'sicherung', version: 1, erstellt: new Date().toISOString(), eintraege: S.liste });
  const name = dateiname([APP.kurz, 'Sicherung', heute()], 'json');
  let datei = new File([json], name, { type: 'application/json' });
  if (!kannTeilen(datei)) { const alt = new File([json], name, { type: 'text/plain' }); if (kannTeilen(alt)) datei = alt; }
  window.__letzteDatei = datei; // für Tests
  await teileDatei(datei, 'Sicherung ist fertig');
}
async function dateiEinlesen(datei) {
  let d;
  try { d = JSON.parse(await datei.text()); } catch (_) { toast('Das ist keine gültige Datei dieser App.'); return; }
  if (!d || d.app !== APP.id || !Array.isArray(d.eintraege)) { toast('Das ist keine Sicherung dieser App.'); return; }
  const neu = d.eintraege.map(pruefeRoutine).filter(Boolean);
  if (!confirm(`Sicherung vom ${new Date(d.erstellt).toLocaleString('de-DE')} einspielen?\n\n${neu.length} Routine(n). Gleiche Routinen werden samt Haken ersetzt, alles andere bleibt.`)) return;
  const map = new Map(S.liste.map((r) => [r.id, r]));
  neu.forEach((r) => map.set(r.id, r));
  S.liste = [...map.values()];
  listeSichern();
  toast('Sicherung eingespielt');
  zeige(S.tab);
}

/* ================= Start ================= */
function binden() {
  $$('.tabbar button').forEach((b) => b.addEventListener('click', () => zeige(b.dataset.tab)));
  const a = $('#ansicht');
  a.addEventListener('click', (e) => {
    const el = e.target.closest('[data-aktion]');
    if (!el || el.disabled) return;
    const f = aktionen[el.dataset.aktion];
    if (!f) return;
    e.preventDefault();
    Promise.resolve().then(() => f(el, e)).catch(fehler);
  });
  $('#datei-eingabe').addEventListener('change', (e) => {
    const f = Array.from(e.target.files || []);
    e.target.value = '';
    if (f.length) dateiEinlesen(f[0]).catch(fehler);
  });
  // Nach Mitternacht oder beim Zurückkehren in die App den neuen Tag anzeigen
  const neuerTag = () => { if (S.tag !== heute() && $('#overlay').hidden) zeichne(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') neuerTag(); });
  setInterval(neuerTag, 60000);
  window.addEventListener('error', (e) => { melden(`Fehler: ${e.message}`); fehler(e.error || e.message); });
  window.addEventListener('unhandledrejection', (e) => { melden(`Fehler: ${e.reason && e.reason.message ? e.reason.message : e.reason}`); fehler(e.reason); });
}

function startFehler(e) {
  const text = e && e.message ? e.message : String(e);
  melden(`FEHLER beim Start: ${text}`);
  const a = $('#ansicht');
  if (a) {
    a.innerHTML = `<section class="karte"><h2>Die App startet nicht</h2>
      <p class="hinweis">${esc(text)}</p>
      <p class="hinweis">Bitte einmal neu laden. Hilft das nicht, gib Claude Bescheid – der Mac hat die Meldung mitgeschrieben.</p>
      <button class="riesig">Neu laden</button></section>`;
    a.querySelector('button.riesig').addEventListener('click', () => location.reload());
  }
}

async function start() {
  melden(`App ${VERSION} startet · ${IST_APP ? 'Home-Bildschirm' : 'Safari'} · ${navigator.userAgent}`);
  // Hat sich das Handy noch eine alte Startseite gemerkt? Dann einmal neu laden.
  if (!document.querySelector('script[src^="app.js?v="]')) {
    let schonVersucht = false;
    try { schonVersucht = sessionStorage.getItem('neuGeladen') === '1'; sessionStorage.setItem('neuGeladen', '1'); } catch (_) { /* egal */ }
    if (!schonVersucht) { melden('Alte Startseite gemerkt – lade neu'); location.reload(); return; }
  }
  const waechter = setTimeout(() => startFehler(new Error(`Der Start hängt beim Schritt „${startSchritt}“.`)), 9000);
  try {
    binden();
    schritt('Daten laden');
    const roh = lade(K.liste, null);
    S.liste = Array.isArray(roh) ? roh.map(pruefeRoutine).filter(Boolean) : startListe();
    if (!Array.isArray(roh)) listeSichern();
    S.auswahl = String(lade(K.auswahl, '') || '');
    schritt('Anzeigen');
    zeige('heute');
    clearTimeout(waechter);
    window.appGestartet = true;
    melden('Start fertig');
  } catch (e) {
    clearTimeout(waechter);
    startFehler(e);
    return;
  }
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  // Offline-Speicher: im Internet immer, auf localhost nur mit ?sw (sonst stört er beim Entwickeln)
  const lokal = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  if ('serviceWorker' in navigator && window.isSecureContext && (!lokal || /[?&]sw\b/.test(location.search))) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline-Speicher nicht aktiv', e));
  }
}

start();
