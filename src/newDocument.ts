import * as vscode from "vscode";
import { JinneousEditorProvider } from "./jinneousEditorProvider";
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

const SKELETONS: Record<XmlFormat, string> = {
  tei: TEI_SKELETON,
  jats: JATS_SKELETON,
};

/**
 * Prompt for a path, write a minimal TEI/JATS skeleton, and open it in jinneous.
 * `folderUri` (explorer context) seeds the save dialog's starting folder.
 */
export async function createNewDocument(
  format: XmlFormat,
  folderUri?: vscode.Uri
): Promise<void> {
  const isTei = format === "tei";
  const defaultName = isTei ? "untitled.tei" : "untitled.xml";
  const defaultUri = defaultSaveUri(defaultName, folderUri);

  const uri = await vscode.window.showSaveDialog({
    defaultUri,
    filters: isTei
      ? { "TEI": ["tei", "xml"], "All files": ["*"] }
      : { "JATS XML": ["xml"], "All files": ["*"] },
    title: isTei ? "Create TEI Document" : "Create JATS Document",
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
    JinneousEditorProvider.viewType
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
