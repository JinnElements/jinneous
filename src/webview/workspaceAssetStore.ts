/**
 * JinnTap AssetStore for the VS Code webview: resolve relative graphic hrefs
 * against the document directory, and list images discovered by the host under
 * that directory. Upload / delete are intentionally unsupported (workspace
 * files are managed in the explorer, not via the picker).
 */

export type AssetMeta = {
  path: string;
  mimeType: string;
  updatedAt?: number;
  size?: number;
};

export type WorkspaceAssetStore = {
  setBase(url: string): void;
  resolve(href: string): Promise<string>;
  list(): Promise<AssetMeta[]>;
  put(asset: {
    path: string;
    blob: Blob;
    mimeType?: string;
  }): Promise<AssetMeta>;
  delete(path: string): Promise<void>;
};

const ABSOLUTE = /^(https?:|data:|blob:)/i;

const READ_ONLY =
  "Place image files next to the XML document (or in a subfolder). Upload and delete are not available in jinnastic.";

export function createWorkspaceAssetStore(options: {
  requestList: () => Promise<AssetMeta[]>;
}): WorkspaceAssetStore {
  let base = "";

  return {
    setBase(url: string): void {
      const trimmed = (url ?? "").trim();
      base = trimmed && !trimmed.endsWith("/") ? `${trimmed}/` : trimmed;
    },

    async resolve(href: string): Promise<string> {
      const path = (href ?? "").trim();
      if (!path) {
        return "";
      }
      if (ABSOLUTE.test(path)) {
        return path;
      }
      if (!base) {
        return path;
      }
      try {
        return new URL(path, base).href;
      } catch {
        return path;
      }
    },

    async list(): Promise<AssetMeta[]> {
      return options.requestList();
    },

    async put(): Promise<AssetMeta> {
      throw new Error(READ_ONLY);
    },

    async delete(): Promise<void> {
      throw new Error(READ_ONLY);
    },
  };
}
