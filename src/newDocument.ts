import * as vscode from "vscode";
import { JinnasticEditorProvider } from "./jinnasticEditorProvider";
import type { XmlFormat } from "./editorConfig";

/** Matches JinnTap's built-in `newDocumentTemplate` for TEI. */
const TEI_SKELETON = `<TEI xmlns="http://www.tei-c.org/ns/1.0">
  <teiHeader>
    <fileDesc>
      <titleStmt>
        <title>Untitled Document</title>
      </titleStmt>
      <publicationStmt>
        <p>Information about publication or distribution</p>
      </publicationStmt>
      <sourceDesc>
        <p>Information about the source</p>
      </sourceDesc>
    </fileDesc>
  </teiHeader>
  <text>
    <body>
      <div>
        <p/>
      </div>
    </body>
  </text>
</TEI>
`;

/** Matches JinnTap's built-in `newDocumentTemplate` for JATS. */
const JATS_SKELETON = `<article article-type="research-article">
  <front>
    <article-meta>
      <title-group>
        <article-title>Untitled Article</article-title>
      </title-group>
    </article-meta>
  </front>
  <body>
    <sec>
      <p/>
    </sec>
  </body>
</article>
`;

/** Matches JinnTap's built-in `newDocumentTemplate` for DocBook. */
const DOCBOOK_SKELETON = `<article xmlns="http://docbook.org/ns/docbook"
        xmlns:xlink="http://www.w3.org/1999/xlink" version="5.0">
  <info>
    <title>Untitled</title>
  </info>
  <section>
    <title>Section</title>
    <para/>
  </section>
</article>
`;

const SKELETONS: Record<XmlFormat, string> = {
  tei: TEI_SKELETON,
  jats: JATS_SKELETON,
  docbook: DOCBOOK_SKELETON,
};

const SAVE_OPTIONS: Record<
  XmlFormat,
  {
    defaultName: string;
    filters: { [name: string]: string[] };
    title: string;
  }
> = {
  tei: {
    defaultName: "untitled.tei",
    filters: { TEI: ["tei", "xml"], "All files": ["*"] },
    title: "Create TEI Document",
  },
  jats: {
    defaultName: "untitled.xml",
    filters: { "JATS XML": ["xml"], "All files": ["*"] },
    title: "Create JATS Document",
  },
  docbook: {
    defaultName: "untitled.xml",
    filters: { "DocBook XML": ["xml", "dbk"], "All files": ["*"] },
    title: "Create DocBook Document",
  },
};

/**
 * Prompt for a path, write a minimal TEI/JATS/DocBook skeleton, and open it in jinnastic.
 * `folderUri` (explorer context) seeds the save dialog's starting folder.
 */
export async function createNewDocument(
  format: XmlFormat,
  folderUri?: vscode.Uri
): Promise<void> {
  const options = SAVE_OPTIONS[format];
  const defaultUri = defaultSaveUri(options.defaultName, folderUri);

  const uri = await vscode.window.showSaveDialog({
    defaultUri,
    filters: options.filters,
    title: options.title,
    saveLabel: "Create",
  });

  if (!uri) {
    return;
  }

  const content = SKELETONS[format];
  await vscode.workspace.fs.writeFile(uri, Buffer.from(content, "utf8"));

  await vscode.commands.executeCommand(
    "vscode.openWith",
    uri,
    JinnasticEditorProvider.viewType
  );
}

function defaultSaveUri(
  defaultName: string,
  folderUri?: vscode.Uri
): vscode.Uri | undefined {
  if (folderUri) {
    return vscode.Uri.joinPath(folderUri, defaultName);
  }

  const workspace = vscode.workspace.workspaceFolders?.[0]?.uri;
  if (workspace) {
    return vscode.Uri.joinPath(workspace, defaultName);
  }

  return undefined;
}
