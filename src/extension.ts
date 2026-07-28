import * as vscode from "vscode";
import { JinneousEditorProvider } from "./jinneousEditorProvider";
import { createNewDocument } from "./newDocument";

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

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "jinneous.newTeiDocument",
      (uri?: vscode.Uri) => createNewDocument("tei", uri)
    ),
    vscode.commands.registerCommand(
      "jinneous.newJatsDocument",
      (uri?: vscode.Uri) => createNewDocument("jats", uri)
    )
  );
}

export function deactivate(): void {}
