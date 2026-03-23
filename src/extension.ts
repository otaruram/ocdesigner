import * as vscode from 'vscode';
import { DesignerPanelProvider } from './designerPanel';

export function activate(context: vscode.ExtensionContext) {
    const provider = new DesignerPanelProvider(context);

    context.subscriptions.push(
        vscode.window.registerWebviewViewProvider(
            'ocdesigner.designerPanel',
            provider,
            { webviewOptions: { retainContextWhenHidden: true } }
        )
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('ocdesigner.clearSession', () => {
            provider.clearSession();
        })
    );
}

export function deactivate() {}
