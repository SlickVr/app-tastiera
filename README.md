# App tastiera

Web app installabile (PWA) per imparare a suonare la tastiera, collegata via MIDI.
Pensata per la **Yamaha PSR-E383** (61 tasti, Do1–Do6, presa USB TO HOST) su **tablet Android
con Chrome**, funziona anche su PC. Nessuna dipendenza esterna.

## Avvio in sviluppo

```
npm start      # http://localhost:8080
npm test       # test del motore e del parser MIDI
```

Senza tastiera si può provare con i tasti a schermo o con la tastiera del PC:
`A W S E D F T G Y H U J K` = Do4…Do5, `Z`/`X` spostano di un'ottava, `Spazio` avvia/pausa.

## Funzioni (v0.1)

- Note che scendono sulla tastiera di 61 tasti, colorate per mano (destra blu, sinistra arancio)
- **Attesa**: il brano si ferma finché non suoni le note giuste (accordi compresi)
- **Scorrimento**: il brano va a tempo; note giuste, mancate e tasti sbagliati
- **Ascolto**: l'app suona tutto il brano, con i colori delle mani; niente punteggio
- Mano destra / sinistra / entrambe: la mano non esercitata la suona l'app
- Velocità 25–150%, barra per spostarsi nel brano
- Accompagnamento inviato alla tastiera via MIDI (canale 2) o suonato dal dispositivo
- Caricamento di file `.mid`, salvati sul dispositivo (IndexedDB, memoria persistente richiesta
  a Chrome); assegnazione delle parti alle mani
- Brani a traccia unica con entrambe le mani: ruolo "Dividi a Do centrale" (sotto Do4 sinistra,
  da Do4 in su destra), proposto in automatico se la traccia ha accordi e note da entrambi i lati
- Finestra "Aggiungi brano" con i link agli archivi di MIDI (Mutopia, Kunst der Fuge, IMSLP,
  MuseScore). piano-midi.de escluso: a dicembre 2026 non era raggiungibile (certificato HTTPS
  non valido, HTTP in errore)
- Backup: esporta/importa tutti i brani caricati (con le mani assegnate) in un file `.json`,
  per conservarli o spostarli su un altro dispositivo; i doppioni non vengono reimportati
- Schermo intero al primo ▶ su tablet, pulsante ⛶, orientamento orizzontale bloccato
- Note fuori dall'estensione della PSR-E383 spostate di ottava
- Funziona offline dopo la prima apertura; schermo sempre acceso durante l'esercizio

## MIDI e sicurezza

La Web MIDI API funziona solo in un contesto sicuro: `https://…` oppure `localhost`.
Per questo, **sul tablet l'app va aperta da un indirizzo HTTPS** (per esempio GitHub Pages o
Netlify). `http://192.168.x.x:8080` dalla rete di casa non basta: il MIDI risulterebbe bloccato.

Collegamento: cavo USB-C → USB-B (oppure USB-A → USB-B più adattatore OTG) dalla presa
USB TO HOST della tastiera al tablet. Browser: Chrome (Firefox per Android non supporta il MIDI).

## Pubblicazione su GitHub Pages

L'app è statica: GitHub Pages la serve così com'è dal ramo `main`, cartella radice
(Settings → Pages → Source: *Deploy from a branch*, `main` / `/ (root)`). Il file `.nojekyll`
evita l'elaborazione Jekyll. Tutti i percorsi sono relativi, quindi funziona anche sotto
`https://<utente>.github.io/app-tastiera/`.

Indirizzo da aprire sul tablet con Chrome: `https://<utente>.github.io/app-tastiera/`,
poi menu ⋮ → *Aggiungi a schermata Home* (o *Installa app*).

Dopo ogni modifica: commit e push; la nuova versione è online in un paio di minuti. Il service
worker prende sempre prima dalla rete, quindi il tablet la riceve alla prima apertura con
connessione. A ogni rilascio aggiornare comunque `VERSION` in `sw.js`, così la copia offline
viene rifatta da zero.

## Struttura

| File | Ruolo |
|---|---|
| `index.html`, `css/style.css` | Interfaccia (touch, orizzontale) |
| `js/app.js` | Collega i pezzi: comandi, impostazioni, ciclo di disegno |
| `js/player.js` | Motore: tempo, modalità attesa/scorrimento, valutazione, accompagnamento |
| `js/renderer.js` | Canvas: note che scendono e tastiera |
| `js/midifile.js` | Parser di file MIDI standard (formato 0/1, cambi di tempo) |
| `js/song.js` | Modello di brano, estensione tastiera, brani inclusi (pubblico dominio) |
| `js/midi-io.js` | Web MIDI: input dalla tastiera, output dell'accompagnamento |
| `js/synth.js` | Suono di riserva generato dal dispositivo |
| `js/storage.js` | Brani dell'utente in IndexedDB, richiesta di memoria persistente |
| `js/backup.js` | Formato del file di backup (esporta/importa) |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA (offline, installazione) |
| `server.cjs` | Server statico per lo sviluppo |

A ogni rilascio: aggiornare `version` in `package.json` e `VERSION` in `sw.js`.

## Idee per i prossimi passi

- Spartito sincronizzato (MusicXML, es. OpenSheetMusicDisplay)
- Loop di una sezione (da battuta a battuta)
- Punto di divisione delle mani regolabile (oggi fisso a Do4)
- Statistiche e storico dei progressi per brano
- Pedale sustain (CC64) e valutazione della dinamica
