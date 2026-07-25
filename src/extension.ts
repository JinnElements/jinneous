import * as vscode from "vscode";
import { JinneousEditorProvider } from "./jinneousEditorProvider";

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      JinneousEditorProvider.viewType,
      new JinneousEditorProvider(context),
      {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: false,
      }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "jinneous.openEditor",
      async (uri?: vscode.Uri) => {
        const target = uri ?? vscode.window.activeTextEditor?.document.uri;
        if (!target) {
          return;
        }
        await vscode.commands.executeCommand(
          "vscode.openWith",
          target,
          JinneousEditorProvider.viewType
        );
      }
    )
  );
}

export function deactivate(): void {}
