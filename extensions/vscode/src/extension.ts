import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  console.log('Forge IDE extension is now active!');

  const disposable = vscode.commands.registerCommand('forge.openChat', () => {
    vscode.window.showInformationMessage('Forge Chat coming soon!');
  });

  context.subscriptions.push(disposable);
}

export function deactivate(): void {
  // Cleanup code here
}
