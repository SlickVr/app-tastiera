// Server statico minimale per lo sviluppo. Nessuna dipendenza.
// La Web MIDI API funziona solo in un "contesto sicuro": localhost va bene,
// un indirizzo di rete locale (http://192.168...) no. Vedi README.md.
const http = require('http');
const fs = require('fs');
const path = require('path');

const BASE_PORT = Number(process.env.PORT) || 8080;
const ROOT = __dirname;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.mid': 'audio/midi',
  '.midi': 'audio/midi',
};

const server = http.createServer((req, res) => {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.normalize(path.join(ROOT, rel));
  if (!file.startsWith(ROOT) || /[\\/](node_modules|\.claude)[\\/]/.test(file)) {
    res.writeHead(403); return res.end();
  }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Non trovato'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  });
});

// Se la porta è occupata da un altro programma, prova le successive invece di uscire.
function listen(port, triesLeft) {
  const onListening = () => console.log(`App tastiera su http://localhost:${port}`);
  server.once('error', (err) => {
    server.off('listening', onListening); // altrimenti stamperebbe anche l'indirizzo sbagliato
    if (err.code === 'EADDRINUSE' && triesLeft > 0) {
      console.log(`Porta ${port} occupata: provo la ${port + 1}...`);
      listen(port + 1, triesLeft - 1);
    } else {
      console.error(`Impossibile avviare il server: ${err.message}`);
      process.exit(1);
    }
  });
  server.once('listening', onListening);
  server.listen(port, '127.0.0.1');
}
listen(BASE_PORT, 10);
