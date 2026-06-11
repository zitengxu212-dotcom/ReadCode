const electron = require('electron');
const { app, BrowserWindow, Tray, Menu, nativeImage, ipcMain } = electron;
const path = require('path');
const { startServer, stopServer } = require('../server/server');

let knowledgeWindow = null;
let popupWindow = null;
let tray = null;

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

  // Minimize to tray instead of closing
  knowledgeWindow.on('close', (event) => {
    if (!app.isQuitting) {
      event.preventDefault();
      knowledgeWindow.hide();
    }
  });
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
}

function createTray() {
  // Use a simple 16x16 icon
  const icon = nativeImage.createEmpty();
  tray = new Tray(icon);

  const contextMenu = Menu.buildFromTemplate([
    { label: 'Show ReadCode', click: () => { knowledgeWindow.show(); } },
    { type: 'separator' },
    { label: 'Exit', click: () => { app.isQuitting = true; app.quit(); } }
  ]);

  tray.setToolTip('ReadCode');
  tray.setContextMenu(contextMenu);
  tray.on('double-click', () => { knowledgeWindow.show(); });
}

// Handle explain requests from HTTP server
function handleExplainRequest(codeData) {
  // Calculate smart position for popup
  const { screenX, screenY, screenWidth, screenHeight } = codeData;
  const popupWidth = 380;
  const popupHeight = 480;
  const gap = 12;

  // Smart float: right → bottom → left → top
  let x = screenX + screenWidth + gap;
  let y = screenY;

  const { screen } = require('electron');
  const primaryDisplay = screen.getPrimaryDisplay();
  const { width: displayW, height: displayH } = primaryDisplay.workAreaSize;

  if (x + popupWidth > displayW) {
    // Try bottom
    x = screenX;
    y = screenY + screenHeight + gap;
  }
  if (y + popupHeight > displayH) {
    // Try left
    x = screenX - popupWidth - gap;
    y = screenY;
  }
  if (x < 0) {
    // Try top
    x = screenX;
    y = screenY - popupHeight - gap;
  }

  createPopupWindow(x, y, codeData);
}

// App lifecycle
app.whenReady().then(() => {
  // IPC handlers
  ipcMain.handle('get-port', () => HTTP_PORT);

  createTray();
  createKnowledgeWindow();
  startServer(HTTP_PORT, handleExplainRequest);
});

app.on('window-all-closed', () => {
  // Don't quit - keep running in tray
});

app.on('before-quit', () => {
  app.isQuitting = true;
  stopServer();
});

app.on('activate', () => {
  if (knowledgeWindow) {
    knowledgeWindow.show();
  }
});
