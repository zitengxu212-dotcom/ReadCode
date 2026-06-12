const electron = require('electron');
const { app, BrowserWindow, ipcMain } = electron;
const path = require('path');
const { startServer, stopServer } = require('../server/server');
const { analyzeSelection } = require('./ast');
const { explainCode } = require('./ai');

let knowledgeWindow = null;
let popupWindow = null;
let lastPopupX = null;
let lastPopupY = null;

const HTTP_PORT = 9527;

function createKnowledgeWindow() {
  knowledgeWindow = new BrowserWindow({
    width: 640,
    height: 480,
    minWidth: 480,
    minHeight: 360,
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
}

function createPopupWindow(x, y, codeData) {
  // Close existing popup if open
  if (popupWindow && !popupWindow.isDestroyed()) {
    popupWindow.close();
  }

  popupWindow = new BrowserWindow({
    width: 380,
    height: 480,
    minWidth: 300,
    minHeight: 200,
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

  popupWindow.on('blur', () => {
    if (popupWindow && !popupWindow.isDestroyed()) {
      popupWindow.close();
    }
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
      apis: [],
      words: []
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

// App lifecycle
app.whenReady().then(() => {
  ipcMain.handle('get-port', () => HTTP_PORT);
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
