const electron = require('electron');
const { app, BrowserWindow, ipcMain } = electron;
const path = require('path');
const fs = require('fs');
const { startServer, stopServer } = require('../server/server');
const { analyzeSelection, analyzeCodeString } = require('./ast');
const { explainCode } = require('./ai');

let knowledgeWindow = null;
let popupWindow = null;
let lastPopupX = null;
let lastPopupY = null;

const HTTP_PORT = 9527;

// ── Shared State (main process is the single source of truth) ──────
const STATE_PATH = path.join(app.getPath('userData'), 'readcode-state.json');
let appState = { version: 2, favorites: [], history: [], commands: [], stats: { today: 0, total: 0, wordFrequency: {}, languageDistribution: {}, dailyHistory: {} } };

function loadAppState() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      appState = JSON.parse(fs.readFileSync(STATE_PATH, 'utf-8'));
    }
  } catch (e) { /* keep default */ }
  return appState;
}

function saveAppState(newState) {
  if (newState) appState = newState;
  try {
    fs.writeFileSync(STATE_PATH, JSON.stringify(appState, null, 2), 'utf-8');
  } catch (e) { console.log('[State] Write error:', e.message); }
  // Broadcast to all windows
  const payload = JSON.parse(JSON.stringify(appState));
  [knowledgeWindow, popupWindow].forEach(win => {
    if (win && !win.isDestroyed()) {
      win.webContents.send('state-changed', payload);
    }
  });
}

// Load persisted state on startup
loadAppState();

function createKnowledgeWindow() {
  knowledgeWindow = new BrowserWindow({
    width: 720,
    height: 560,
    minWidth: 580,
    minHeight: 420,
    title: 'ReadCode',
    backgroundColor: '#F5F5F5',
    autoHideMenuBar: true,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  knowledgeWindow.loadFile(path.join(__dirname, '../renderer/knowledge-base/index.html'));

  // Close popup when main window closes (so app can quit)
  knowledgeWindow.on('close', () => {
    if (popupWindow && !popupWindow.isDestroyed()) {
      popupWindow.close();
    }
  });
}

function createPopupWindow(x, y, codeData) {
  // Close existing popup if open
  if (popupWindow && !popupWindow.isDestroyed()) {
    popupWindow.close();
  }

  popupWindow = new BrowserWindow({
    width: 420,
    height: 520,
    minWidth: 340,
    minHeight: 280,
    maxWidth: 600,
    maxHeight: 800,
    x: x,
    y: y,
    frame: false,
    resizable: true,
    alwaysOnTop: true,
    skipTaskbar: true,
    backgroundColor: '#FFFFFF',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      preload: path.join(__dirname, 'preload.js')
    }
  });

  popupWindow.loadFile(path.join(__dirname, '../renderer/popup/index.html'));

  popupWindow.webContents.once('did-finish-load', () => {
    popupWindow.webContents.send('explain-code', codeData);
  });

  // Save position when dragged
  popupWindow.on('moved', () => {
    if (popupWindow && !popupWindow.isDestroyed()) {
      const [px, py] = popupWindow.getPosition();
      lastPopupX = px;
      lastPopupY = py;
    }
  });
}

// Handle explain requests from HTTP server
async function handleExplainRequest(codeData) {
  try { fs.appendFileSync(startupLogPath, `[${new Date().toISOString()}] F6: lang="${codeData.language}" file="${codeData.filePath}"\n`, 'utf-8'); } catch (e) {}
  const { screen } = require('electron');
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: displayW, height: displayH } = primaryDisplay.workAreaSize;

  const popupWidth = 380;
  const popupHeight = 480;
  const gap = 12;

  // Use last saved position, or default to right side
  let x, y;
  if (lastPopupX !== null) {
    x = lastPopupX;
    y = lastPopupY;
  } else {
    x = displayW - popupWidth - 32;
    y = Math.floor(displayH / 2 - popupHeight / 2);
  }

  // Clamp to screen
  if (x + popupWidth > displayW) x = displayW - popupWidth - gap;
  if (y + popupHeight > displayH) y = displayH - popupHeight - gap;
  if (x < 0) x = gap;
  if (y < 0) y = gap;

  // Run AST analysis
  try {
    const astData = await analyzeSelection(
      codeData.filePath,
      codeData.language || 'javascript',
      codeData.lineStart || 1,
      codeData.columnStart || 0
    );
    codeData.ast = astData;
  } catch (err) {
    console.log('[AST] Analysis error:', err.message);
    codeData.ast = {
      breadcrumb: codeData.filePath || '',
      tree: [{ title: '解析失败', desc: err.message, indent: 0, selected: true }],
      apis: []
    };
  }

  createPopupWindow(Math.floor(x), Math.floor(y), codeData);

  // Kick off AI explanation in background (async, non-blocking)
  explainCode(codeData).then(aiResult => {
    if (popupWindow && !popupWindow.isDestroyed()) {
      popupWindow.webContents.send('ai-result', aiResult || { disabled: true });
    }
  }).catch(err => {
    console.log('[AI] Explanation error:', err.message);
    if (popupWindow && !popupWindow.isDestroyed()) {
      popupWindow.webContents.send('ai-result', { error: err.message });
    }
  });
}

// IPC: Translate code (paste mode in main window)
ipcMain.handle('translate-code', async (event, { code, language }) => {
  try {
    const astData = await analyzeCodeString(code, language || 'javascript');
    const aiResult = await explainCode({ code, selectedText: code, language, filePath: null, ast: astData });
    return { ast: astData, ai: aiResult || { disabled: true } };
  } catch (err) {
    console.log('[Translate] Error:', err.message);
    return { error: err.message };
  }
});

// IPC: Shared state
ipcMain.handle('get-state', () => appState);
ipcMain.handle('save-state', (event, newState) => {
  saveAppState(newState);
  return appState;
});

// Startup log
const startupLogPath = path.join(__dirname, '../../ast-debug.log');
const startupTs = new Date().toISOString();
try { fs.appendFileSync(startupLogPath, `[${startupTs}] APP STARTED\n`, 'utf-8'); } catch (e) {}

// App lifecycle
app.whenReady().then(() => {
  ipcMain.handle('get-port', () => HTTP_PORT);
  loadAppState();
  createKnowledgeWindow();
  startServer(HTTP_PORT, handleExplainRequest);
});

app.on('window-all-closed', () => {
  stopServer();
  app.quit();
});

app.on('before-quit', () => {
  stopServer();
});
