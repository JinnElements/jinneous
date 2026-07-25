import * as vscode from "vscode";

/** Minimal asset metadata shaped like JinnTap's AssetMeta. */
export type WorkspaceImageMeta = {
  path: string;
  mimeType: string;
  updatedAt?: number;
  size?: number;
};

const IMAGE_MIME: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".avif": "image/avif",
  ".bmp": "image/bmp",
  ".tif": "image/tiff",
  ".tiff": "image/tiff",
};

/** Directories we never descend into while scanning for graphics. */
const SKIP_DIRS = new Set([
  ".git",
  ".svn",
  ".hg",
  "node_modules",
  ".vscode",
  ".cursor",
  "dist",
  "out",
  "build",
]);

const MAX_IMAGES = 200;
const MAX_DEPTH = 8;

function mimeForName(name: string): string | undefined {
  const dot = name.lastIndexOf(".");
  if (dot < 0) {
    return undefined;
  }
  return IMAGE_MIME[name.slice(dot).toLowerCase()];
}

/**
 * Recursively list image files under `root`, returning paths relative to that
 * directory (POSIX-style, suitable for TEI `@url` / `@xlink:href`).
 */
export async function listImagesUnder(
  root: vscode.Uri
): Promise<WorkspaceImageMeta[]> {
  const found: WorkspaceImageMeta[] = [];

  const walk = async (dir: vscode.Uri, relPrefix: string, depth: number) => {
    if (found.length >= MAX_IMAGES || depth > MAX_DEPTH) {
      return;
    }
    let entries: [string, vscode.FileType][];
    try {
      entries = await vscode.workspace.fs.readDirectory(dir);
    } catch {
      return;
    }
    entries.sort(([a], [b]) => a.localeCompare(b));
    for (const [name, type] of entries) {
      if (found.length >= MAX_IMAGES) {
        return;
      }
      if (name.startsWith(".")) {
        continue;
      }
      const rel = relPrefix ? `${relPrefix}/${name}` : name;
      if (type & vscode.FileType.Directory) {
        if (SKIP_DIRS.has(name)) {
          continue;
        }
        await walk(vscode.Uri.joinPath(dir, name), rel, depth + 1);
        continue;
      }
      if (!(type & vscode.FileType.File)) {
        continue;
      }
      const mimeType = mimeForName(name);
      if (!mimeType) {
        continue;
      }
      found.push({ path: rel, mimeType });
    }
  };

  await walk(root, "", 0);
  return found;
}
