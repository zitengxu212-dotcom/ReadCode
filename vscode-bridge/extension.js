const vscode = require('vscode');
const http = require('http');

const READCODE_PORT = 9527;

/**
 * Called when the extension is activated.
 * Registers the F6 "Explain" command.
 */
function activate(context) {
  console.log('ReadCode Bridge activated');

  const disposable = vscode.commands.registerCommand('readcode.explain', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor) return;

    const selection = editor.selection;
    if (selection.isEmpty) return;

    const document = editor.document;

    // Selection text
    const selectedText = document.getText(selection);

    // File path
    const filePath = document.uri.fsPath;

    // Line / column info
    const lineStart = selection.start.line + 1; // 1-based for display
    const lineEnd = selection.end.line + 1;
    const colStart = selection.start.character;
    const colEnd = selection.end.character;

    // Get screen coordinates of selection
    const startPos = new vscode.Position(selection.start.line, selection.start.character);
    const endPos = new vscode.Position(selection.end.line, selection.end.character);

    // Get workspace root (project folder)
    const workspaceFolder = vscode.workspace.workspaceFolders?.[0]?.uri?.fsPath || '';

    const payload = {
      code: selectedText,
      selectedText: selectedText,
      filePath: filePath,
      workspaceFolder: workspaceFolder,
      lineStart: lineStart,
      lineEnd: lineEnd,
      columnStart: colStart,
      columnEnd: colEnd,
      language: document.languageId,
      // Approximate screen position — we'll use cursor position as anchor
      screenX: 0,
      screenY: 0,
      screenWidth: 0,
      screenHeight: 0
    };

    // Try to get more precise screen coordinates
    try {
      // Get the visible ranges to estimate position
      const visibleRanges = editor.visibleRanges;
      if (visibleRanges.length > 0) {
        // Use the window's active position as rough anchor
        const cursorScreenPos = await vscode.commands.executeCommand(
          'editor.action.clipboardCopyWithSelections'
        );
        // Reset approach: use cursor offset as percentage of document
        const docLength = document.getText().length;
        const offset = document.offsetAt(selection.start);
        // Rough estimate — actual screen coords will be calculated by ReadCode
        // based on the text content rather than pixel positions
      }
    } catch (e) {
      // Non-critical — coordinates are approximate anyway
    }

    // Send to ReadCode
    postToReadCode(payload);

    // Status bar feedback
    vscode.window.setStatusBarMessage('$(sparkle) ReadCode: 正在解释...', 3000);
  });

  context.subscriptions.push(disposable);
}

function postToReadCode(data) {
  const body = JSON.stringify(data);

  const options = {
    hostname: '127.0.0.1',
    port: READCODE_PORT,
    path: '/explain',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body)
    },
    timeout: 3000
  };

  const req = http.request(options, (res) => {
    let response = '';
    res.on('data', (chunk) => { response += chunk; });
    res.on('end', () => {
      console.log('ReadCode response:', response);
    });
  });

  req.on('error', (err) => {
    vscode.window.showWarningMessage(
      `ReadCode 未启动。请先启动 ReadCode 应用。\n(${err.message})`
    );
  });

  req.write(body);
  req.end();
}

function deactivate() {}

module.exports = { activate, deactivate };
