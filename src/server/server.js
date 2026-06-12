const http = require('http');
const { execSync } = require('child_process');

let server = null;

function startServer(port, onExplain, retryCount = 0) {
  server = http.createServer((req, res) => {
    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method === 'POST' && req.url === '/explain') {
      let body = '';
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        try {
          const data = JSON.parse(body);
          onExplain(data);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'ok' }));
        } catch (err) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ status: 'error', message: err.message }));
        }
      });
      return;
    }

    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ status: 'ok', port }));
      return;
    }

    res.writeHead(404);
    res.end();
  });

  // Handle errors — especially EADDRINUSE (RULE-01)
  server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
      console.log(`[Server] Port ${port} is in use.`);

      // First retry: wait 2s for TIME_WAIT to clear
      if (retryCount === 0) {
        console.log('[Server] Waiting 2s for port to release...');
        setTimeout(() => {
          startServer(port, onExplain, 1);
        }, 2000);
        return;
      }

      // Second retry: attempt to kill the occupying process (Windows)
      if (retryCount === 1 && process.platform === 'win32') {
        console.log('[Server] Attempting to free port...');
        try {
          const cmd = `Get-NetTCPConnection -LocalPort ${port} -ErrorAction SilentlyContinue | Select-Object -First 1 | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }`;
          execSync(`powershell -Command "${cmd}"`, { timeout: 5000 });
          console.log('[Server] Port freed, retrying...');
          setTimeout(() => {
            startServer(port, onExplain, 2);
          }, 1000);
          return;
        } catch (e) {
          console.log('[Server] Could not free port automatically:', e.message);
        }
      }

      // Final: give up with a clear message
      console.error(`[Server] FATAL: Port ${port} is still occupied.`);
      console.error('[Server] Run: Get-NetTCPConnection -LocalPort 9527 | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }');
      console.error('[Server] Or restart your computer to release the port.');
    } else {
      console.error('[Server] Unexpected error:', err.message);
    }
  });

  server.listen(port, '127.0.0.1', () => {
    console.log(`[Server] HTTP server running on http://127.0.0.1:${port}`);
  });
}

function stopServer() {
  if (server) {
    console.log('[Server] Shutting down...');
    server.close();
    server = null;
  }
}

module.exports = { startServer, stopServer };
