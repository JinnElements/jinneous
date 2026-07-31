import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";

export type XmlFormat = "tei" | "jats" | "docbook";

export type EditorConfig = {
  format: XmlFormat;
  /** Schema JSON file (bundled under media/ or a user-configured path). */
  schemaUri: vscode.Uri;
  /** Directory that must be added to webview `localResourceRoots` when custom. */
  schemaRoot: vscode.Uri;
  /** True when the schema comes from a user setting rather than the bundle. */
  customSchema: boolean;
};

const TEI_NS = "http://www.tei-c.org/ns/1.0";
const DOCBOOK_NS = "http://docbook.org/ns/docbook";

const BUNDLED_SCHEMA: Record<
  XmlFormat,
  { file: string; settingKey: string }
> = {
  tei: { file: "schema.json", settingKey: "schemas.tei" },
  jats: { file: "jats-schema.json", settingKey: "schemas.jats" },
  docbook: { file: "docbook-schema.json", settingKey: "schemas.docbook" },
};

/**
 * Resolve format + schema for a document. Format and schema are separate steps
 * so per-format custom schema settings plug in without changing detection.
 */
export function resolveEditorConfig(
  document: vscode.TextDocument,
  extensionUri: vscode.Uri
): EditorConfig {
  const format = resolveFormat(document);
  return resolveSchema(format, extensionUri);
}

export function resolveFormat(document: vscode.TextDocument): XmlFormat {
  const configured = vscode.workspace
    .getConfiguration("jinnastic")
    .get<"auto" | XmlFormat>("format", "auto");

  if (
    configured === "tei" ||
    configured === "jats" ||
    configured === "docbook"
  ) {
    return configured;
  }

  const fileName = document.uri.path.toLowerCase();
  if (fileName.endsWith(".tei")) {
    return "tei";
  }
  if (fileName.endsWith(".dbk") || fileName.endsWith(".docbook")) {
    return "docbook";
  }

  return detectXmlFormat(document.getText()) ?? "tei";
}

/**
 * Sniff TEI / JATS / DocBook from the XML prolog + root start-tag.
 * Returns `undefined` when the document is empty or inconclusive.
 */
export function detectXmlFormat(text: string): XmlFormat | undefined {
  const head = text.slice(0, 8192);

  // xml-model / DOCTYPE / schemaLocation hints (secondary).
  if (/\btei[_-]?c\.org\b|\btei_all\b|\.odd\b/i.test(head)) {
    return "tei";
  }
  if (/\bdocbook\.org\b/i.test(head)) {
    return "docbook";
  }
  if (
    /\bjats\b|\bnlm\b.*\.dtd|\bjournalpublishing\b|\barchiving\b/i.test(head) &&
    !head.includes(TEI_NS) &&
    !/<TEI\b/.test(head)
  ) {
    return "jats";
  }

  const root = matchRootStartTag(head);
  if (!root) {
    return undefined;
  }

  const { localName, prefix, attrs } = root;
  const xmlns = elementNamespace(attrs, prefix);

  if (xmlns === TEI_NS || localName === "TEI") {
    return "tei";
  }

  if (xmlns === DOCBOOK_NS) {
    return "docbook";
  }

  if (
    (localName === "article" || localName === "book") &&
    xmlns !== TEI_NS
  ) {
    return "jats";
  }

  return undefined;
}

function matchRootStartTag(
  head: string
): { localName: string; prefix: string | undefined; attrs: string } | undefined {
  // Skip XML declaration, DOCTYPE, comments, and processing instructions.
  const stripped = head.replace(
    /<\?[\s\S]*?\?>|<!DOCTYPE[\s\S]*?>|<!--[\s\S]*?-->/gi,
    " "
  );
  const m =
    /<\s*(?:([A-Za-z_][\w.-]*):)?([A-Za-z_][\w.-]*)((?:\s+[^>]*)?)\s*\/?>/.exec(
      stripped
    );
  if (!m) {
    return undefined;
  }
  return { prefix: m[1], localName: m[2], attrs: m[3] ?? "" };
}

/** Default xmlns, or xmlns:<prefix> when the root is prefixed. */
function elementNamespace(
  attrs: string,
  prefix: string | undefined
): string | undefined {
  if (prefix) {
    const prefixed = new RegExp(
      `\\bxmlns:${prefix}\\s*=\\s*(["'])([^"']*)\\1`
    ).exec(attrs);
    if (prefixed) {
      return prefixed[2];
    }
  }
  const m = /\bxmlns\s*=\s*(["'])([^"']*)\1/.exec(attrs);
  return m?.[2];
}

/**
 * Resolve the schema file for a format: setting path if set and readable,
 * otherwise the bundled default under `media/`.
 */
export function resolveSchema(
  format: XmlFormat,
  extensionUri: vscode.Uri
): EditorConfig {
  const { file: bundledName, settingKey } = BUNDLED_SCHEMA[format];
  const bundledUri = vscode.Uri.joinPath(extensionUri, "media", bundledName);
  const bundled: EditorConfig = {
    format,
    schemaUri: bundledUri,
    schemaRoot: vscode.Uri.joinPath(extensionUri, "media"),
    customSchema: false,
  };

  const configured = vscode.workspace
    .getConfiguration("jinnastic")
    .get<string>(settingKey, "")
    .trim();

  if (!configured) {
    return bundled;
  }

  const resolved = resolveConfiguredPath(configured);
  if (!resolved || !fs.existsSync(resolved)) {
    void vscode.window.showWarningMessage(
      `jinnastic: schema for ${format} not found at "${configured}"; using bundled default.`
    );
    return bundled;
  }

  const schemaUri = vscode.Uri.file(resolved);
  return {
    format,
    schemaUri,
    schemaRoot: vscode.Uri.file(path.dirname(resolved)),
    customSchema: true,
  };
}

function resolveConfiguredPath(configured: string): string | undefined {
  if (path.isAbsolute(configured)) {
    return configured;
  }

  const folders = vscode.workspace.workspaceFolders;
  if (!folders || folders.length === 0) {
    return undefined;
  }

  // Prefer the first workspace folder for relative paths (standard VS Code pattern).
  return path.join(folders[0].uri.fsPath, configured);
}
