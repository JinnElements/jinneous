import * as vscode from "vscode";
import { JinnasticEditorProvider } from "./jinnasticEditorProvider";
import { createNewDocument } from "./newDocument";

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(
      JinnasticEditorProvider.viewType,
      new JinnasticEditorProvider(context),
      {
        webviewOptions: { retainContextWhenHidden: true },
        supportsMultipleEditorsPerDocument: false,
      }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "jinnastic.openEditor",
      async (uri?: vscode.Uri) => {
        const target = uri ?? vscode.window.activeTextEditor?.document.uri;
        if (!target) {
          return;
        }
        await vscode.commands.executeCommand(
          "vscode.openWith",
          target,
          JinnasticEditorProvider.viewType
        );
      }
    )
  );

  context.subscriptions.push(
    vscode.commands.registerCommand(
      "jinnastic.newTeiDocument",
      (uri?: vscode.Uri) => createNewDocument("tei", uri)
    ),
    vscode.commands.registerCommand(
      "jinnastic.newJatsDocument",
      (uri?: vscode.Uri) => createNewDocument("jats", uri)
    ),
    vscode.commands.registerCommand(
      "jinnastic.newDocbookDocument",
      (uri?: vscode.Uri) => createNewDocument("docbook", uri)
    )
  );
}

export function deactivate(): void {}
