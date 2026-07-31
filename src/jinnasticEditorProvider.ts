import * as vscode from "vscode";
import xmlFormat from "xml-formatter";
import { resolveEditorConfig, type EditorConfig } from "./editorConfig";
import { listImagesUnder } from "./workspaceImages";

type WebviewToHost =
  | { type: "ready" }
  | { type: "update"; xml: string }
  | { type: "list-assets"; id: number }
  | {
      type: "toast";
      message: string;
      toastType: "info" | "warn" | "error";
      confirm?: {
        id: number;
        confirmLabel: string;
        cancelLabel: string;
      };
    };

/**
 * A `CustomTextEditorProvider` that presents a TEI or JATS document in the
 * JinnTap WYSIWYM editor while keeping the text document as the single source
 * of truth.
 *
 * Registered with `priority: "option"`, so it never displaces the default text
 * editor: it is opened on demand ("Open With" / command), typically beside the
 * XML source. The full document is pushed into the webview on load; edits made
 * in the visual editor are written back as a whole-document replacement.
 *
 * NOTE (minimal scaffold): write-back replaces the entire document with
 * JinnTap's re-serialized XML. Constructs JinnTap does not model in its schema
 * (comments, processing instructions, insignificant whitespace, attribute
 * order) may be normalised or dropped on round-trip. This is the fidelity
 * question to validate before relying on the visual editor for source-tracked
 * files; it is not yet addressed here.
 */
export class JinnasticEditorProvider implements vscode.CustomTextEditorProvider {
  public static readonly viewType = "jinnastic.tapEditor";

  constructor(private readonly context: vscode.ExtensionContext) {}

  public resolveCustomTextEditor(
    document: vscode.TextDocument,
    panel: vscode.WebviewPanel
  ): void {
    const editorConfig = resolveEditorConfig(
      document,
      this.context.extensionUri
    );

    const extensionRoots = [
      vscode.Uri.joinPath(this.context.extensionUri, "dist"),
      vscode.Uri.joinPath(this.context.extensionUri, "media"),
    ];

    const documentDir = (): vscode.Uri =>
      vscode.Uri.joinPath(document.uri, "..");

    const applyWebviewOptions = () => {
      const roots = [...extensionRoots, documentDir()];
      // Custom schema files live outside media/; allow the webview to fetch them.
      if (editorConfig.customSchema) {
        roots.push(editorConfig.schemaRoot);
      }
      panel.webview.options = {
        enableScripts: true,
        // Document folder so relative <graphic url="…"> paths can load.
        localResourceRoots: roots,
      };
    };

    applyWebviewOptions();
    panel.webview.html = this.html(panel.webview, editorConfig);

    /**
     * The text we last handed to (or received from) the webview. Used to break
     * the write-back → change-event → reload feedback loop: a document change
     * whose text we already know originated here is not pushed back.
     */
    let lastSyncedText: string | null = null;
    /**
     * Ignore document-change reloads briefly after our own `applyEdit`, since
     * `onDidChangeTextDocument` may fire after the edit resolves.
     */
    let suppressReloadUntil = 0;
    /**
     * After a load we expect one or more re-serialisation echoes from JinnTap.
     * Drop them so opening a file does not mark it dirty; the first update that
     * still matches is consumed as the baseline, later divergent ones write.
     */
    let loadEchoBaseline: string | null = null;
    let awaitingLoadEcho = false;

    const post = () => {
      applyWebviewOptions();
      const text = document.getText();
      lastSyncedText = text;
      awaitingLoadEcho = true;
      loadEchoBaseline = null;
      const assetBase = panel.webview.asWebviewUri(documentDir()).toString();
      panel.webview.postMessage({ type: "load", text, assetBase });
    };

    const changeSub = vscode.workspace.onDidChangeTextDocument((e) => {
      if (e.document.uri.toString() !== document.uri.toString()) {
        return;
      }
      if (Date.now() < suppressReloadUntil) {
        return;
      }
      if (document.getText() === lastSyncedText) {
        // An edit we originated (webview write-back) echoed back to us.
        return;
      }
      post();
    });

    const writeBack = async (raw: string) => {
      // JinnTap serialises without indentation; pretty-print so the saved file
      // stays readable and produces stable diffs. See `formatXml`.
      const xml = formatXml(raw);
      if (xml === document.getText()) {
        awaitingLoadEcho = false;
        loadEchoBaseline = xml;
        return;
      }
      // Opening always produces at least one re-serialisation; adopt it as the
      // baseline without dirtying the text document.
      if (awaitingLoadEcho) {
        loadEchoBaseline = xml;
        awaitingLoadEcho = false;
        return;
      }
      if (loadEchoBaseline !== null && xml === loadEchoBaseline) {
        return;
      }
      // Record before applying so the resulting change event is recognised as
      // ours and does not bounce back into the webview.
      lastSyncedText = xml;
      loadEchoBaseline = xml;
      suppressReloadUntil = Date.now() + 500;
      const edit = new vscode.WorkspaceEdit();
      const fullRange = new vscode.Range(
        document.positionAt(0),
        document.positionAt(document.getText().length)
      );
      edit.replace(document.uri, fullRange, xml);
      await vscode.workspace.applyEdit(edit);
    };

    const msgSub = panel.webview.onDidReceiveMessage(
      async (msg: WebviewToHost) => {
        switch (msg.type) {
          case "ready":
            post();
            return;
          case "update":
            await writeBack(msg.xml);
            return;
          case "list-assets": {
            const assets = await listImagesUnder(documentDir());
            panel.webview.postMessage({
              type: "assets",
              id: msg.id,
              assets,
            });
            return;
          }
          case "toast": {
            await showToast(panel, msg);
            return;
          }
        }
      }
    );

    panel.onDidDispose(() => {
      changeSub.dispose();
      msgSub.dispose();
    });
  }

  private html(webview: vscode.Webview, editorConfig: EditorConfig): string {
    const nonce = makeNonce();
    const script = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.js")
    );
    const style = webview.asWebviewUri(
      vscode.Uri.joinPath(this.context.extensionUri, "dist", "webview.css")
    );
    // Authority connectors (GND, GeoNames, …) — loaded lazily from the webview
    // after JinnTap is ready (see main.ts). Wrapped in <pb-page> so
    // themableMixin can adopt our component theme into shadow roots.
    const pbComponents = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.context.extensionUri,
        "dist",
        "pb-components",
        "pb-components-bundle.js"
      )
    );
    const pbTheme = webview.asWebviewUri(
      vscode.Uri.joinPath(
        this.context.extensionUri,
        "media",
        "pb-components-theme.css"
      )
    );
    // Bundled TEI/JATS/DocBook schema, or a path from jinnastic.schemas.<format>.
    // Graphic `url` / xlink:href uses the Asset connector; the webview store
    // lists images under the document folder (read-only — no upload/delete).
    const schema = webview.asWebviewUri(editorConfig.schemaUri);
    const csp = [
      `default-src 'none'`,
      // Figure placeholders / remote graphics (e.g. https://placehold.co/…).
      `img-src ${webview.cspSource} https: http: data: blob:`,
      `font-src ${webview.cspSource} data:`,
      // TipTap/ProseMirror and JinnTap inject <style> elements and inline
      // styles at runtime.
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      // Entry script carries a nonce; split chunks + lazy pb-components come
      // from cspSource.
      `script-src ${webview.cspSource} 'nonce-${nonce}'`,
      // Schema fetch, pb-page theme CSS, i18n JSON, authority APIs.
      `connect-src ${webview.cspSource} https: http:`,
    ].join("; ");

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link href="${style}" rel="stylesheet" />
  <title>jinnastic</title>
</head>
<body data-pb-components="${pbComponents}" data-format="${editorConfig.format}">
  <pb-page endpoint="." api-version="1.0.0" theme="${pbTheme}">
    <jinn-tap id="editor" format="${editorConfig.format}" schema="${schema}" fill></jinn-tap>
  </pb-page>
  <script type="module" nonce="${nonce}" src="${script}"></script>
</body>
</html>`;
  }
}

/**
 * Map a JinnTap `jinn-toast` request onto VS Code notifications. Confirm toasts
 * use a modal message box; the chosen action is posted back to the webview so
 * JinnTap's onConfirm/onCancel callbacks can run.
 */
async function showToast(
  panel: vscode.WebviewPanel,
  msg: Extract<WebviewToHost, { type: "toast" }>
): Promise<void> {
  const show =
    msg.toastType === "error"
      ? vscode.window.showErrorMessage
      : msg.toastType === "warn"
        ? vscode.window.showWarningMessage
        : vscode.window.showInformationMessage;

  if (!msg.confirm) {
    void show(msg.message);
    return;
  }

  const choice = await show(
    msg.message,
    { modal: true },
    msg.confirm.confirmLabel,
    msg.confirm.cancelLabel
  );
  panel.webview.postMessage({
    type: "toast-result",
    id: msg.confirm.id,
    confirmed: choice === msg.confirm.confirmLabel,
  });
}

/**
 * Pretty-print JinnTap's serialized XML so the saved document stays readably
 * indented (JinnTap emits it as effectively one line). `collapseContent: true`
 * keeps text-bearing elements inline, so significant whitespace inside mixed
 * content is not disturbed by the reformat. Falls back to the raw string if the
 * output is not well-formed (formatting should never block a write).
 */
function formatXml(xml: string): string {
  try {
    return xmlFormat(xml, {
      collapseContent: true,
      indentation: "  ",
      lineSeparator: "\n",
    });
  } catch {
    return xml;
  }
}

function makeNonce(): string {
  const chars =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let text = "";
  for (let i = 0; i < 32; i++) {
    text += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return text;
}
