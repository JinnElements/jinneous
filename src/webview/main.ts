// JinnTap chrome, Bootstrap Icons (schema toolbar labels + JinnTap glyphs),
// then our VS Code theming overrides. Format-specific element styles load
// from the schema JSON `css` property (injected by <jinn-tap>).
import "../../node_modules/@jinntec/jinntap/dist/jinn-tap.css";
import "bootstrap-icons/font/bootstrap-icons.css";
import "./style.css";
// Registers the <jinn-tap> custom element.
import "@jinntec/jinntap/jinn-tap";

import { vscode } from "./vscodeApi";
import {
  createWorkspaceAssetStore,
  type AssetMeta,
} from "./workspaceAssetStore";

/**
 * Load `@teipublisher/pb-components` so the `<pb-page>` already in the HTML
 * upgrades. With `api-version` set it skips `/api/version`; `theme` points at
 * our local components theme (fetched via CSP `connect-src`).
 *
 * `themableMixin` on `pb-authority-lookup` then adopts that theme into its
 * shadow root on `pb-page-ready` — no manual stylesheet injection.
 *
 * A non-executing marker `<script src="…pb-components…">` lets `resolveURL`
 * locate bundled i18n next to the package (`dist/i18n`).
 */
async function enableAuthorityLookup(): Promise<void> {
  const url = document.body.dataset.pbComponents;
  if (!url) {
    return;
  }
  if (!document.querySelector("pb-page")) {
    console.warn("jinnastic: <pb-page> missing; authority lookup disabled");
    return;
  }
  try {
    // Marker only — non-JS type so the browser will not re-fetch/execute.
    // pb-page resolveURL() looks for script[src*=pb-components] to find i18n;
    // install before import so firstUpdated can resolve `../i18n/…`.
    if (!document.querySelector("script[src*='pb-components']")) {
      const marker = document.createElement("script");
      marker.type = "application/vnd.jinnastic.pb-components";
      marker.src = url;
      document.head.appendChild(marker);
    }

    // Listen before import so a fast (cached) theme fetch cannot race past us.
    const pageReady = new Promise<void>((resolve) => {
      document.addEventListener("pb-page-ready", () => resolve(), {
        once: true,
      });
    });

    await import(/* webpackIgnore: true */ /* @vite-ignore */ url);
    await customElements.whenDefined("pb-page");
    await customElements.whenDefined("pb-authority-lookup");
    await pageReady;
  } catch (err) {
    console.warn(
      "jinnastic: pb-components not available; authority lookup disabled",
      err
    );
  }
}

/** Minimal view of the JinnTap element: full TEI in via `xml`, out via event. */
interface JinnTapElement extends HTMLElement {
  xml: string;
  assets: unknown;
}

type HostToWebview =
  | { type: "load"; text: string; assetBase?: string }
  | { type: "assets"; id: number; assets: AssetMeta[] }
  | { type: "toast-result"; id: number; confirmed: boolean };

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

const editor = document.getElementById("editor") as JinnTapElement;

let listReqId = 0;
const pendingLists = new Map<
  number,
  { resolve: (assets: AssetMeta[]) => void; reject: (err: Error) => void }
>();

let toastConfirmId = 0;
const pendingToastConfirms = new Map<
  number,
  { onConfirm?: () => void; onCancel?: () => void }
>();

type JinnToastDetail = {
  message?: unknown;
  type?: string;
  nohtml?: boolean;
  sticky?: boolean;
  confirm?: {
    confirmLabel?: string;
    cancelLabel?: string;
    onConfirm?: () => void;
    onCancel?: () => void;
  };
};

/** Flatten JinnTap toast payloads (string / HTML / Node) to plain text for VS Code. */
function toastMessageText(message: unknown, nohtml: boolean): string {
  if (typeof message === "string") {
    if (nohtml || !/[<>]/.test(message)) {
      return message;
    }
    const el = document.createElement("div");
    el.innerHTML = message;
    return (el.textContent ?? message).trim();
  }
  if (message instanceof Node) {
    return (message.textContent ?? "").trim();
  }
  if (message == null) {
    return "";
  }
  return String(message);
}

function normalizeToastType(type: string | undefined): "info" | "warn" | "error" {
  if (type === "error" || type === "warn") {
    return type;
  }
  return "info";
}

document.addEventListener("jinn-toast", ((event: CustomEvent<JinnToastDetail>) => {
  const detail = event.detail ?? {};
  const message = toastMessageText(detail.message, detail.nohtml === true);
  if (!message) {
    return;
  }
  const toastType = normalizeToastType(detail.type);
  const confirm = detail.confirm;
  if (confirm) {
    const id = ++toastConfirmId;
    pendingToastConfirms.set(id, {
      onConfirm: confirm.onConfirm,
      onCancel: confirm.onCancel,
    });
    vscode.postMessage({
      type: "toast",
      message,
      toastType,
      confirm: {
        id,
        confirmLabel: confirm.confirmLabel || "OK",
        cancelLabel: confirm.cancelLabel || "Cancel",
      },
    } satisfies WebviewToHost);
    return;
  }
  vscode.postMessage({
    type: "toast",
    message,
    toastType,
  } satisfies WebviewToHost);
}) as EventListener);

function requestList(): Promise<AssetMeta[]> {
  const id = ++listReqId;
  return new Promise((resolve, reject) => {
    pendingLists.set(id, { resolve, reject });
    vscode.postMessage({ type: "list-assets", id } satisfies WebviewToHost);
    window.setTimeout(() => {
      const pending = pendingLists.get(id);
      if (!pending) {
        return;
      }
      pendingLists.delete(id);
      pending.reject(new Error("Timed out listing workspace images"));
    }, 15_000);
  });
}

const assetStore = createWorkspaceAssetStore({ requestList });
editor.assets = assetStore;

let ready = false;
/** Content that arrived before the editor was ready, applied once it is. */
let pending: Extract<HostToWebview, { type: "load" }> | null = null;
/**
 * True while we push host content into the editor. Setting `xml` triggers
 * `content-change` (synchronously and again via updateNotes/onTransaction);
 * we suppress those so a load is not echoed back to the host as a user edit.
 */
let applyingRemote = false;
/** False until the host has delivered the document — ignore empty-template echoes. */
let seededFromHost = false;
let debounce: number | undefined;
let remoteSettle: number | undefined;

function armRemoteSettle(): void {
  window.clearTimeout(remoteSettle);
  remoteSettle = window.setTimeout(() => {
    applyingRemote = false;
    remoteSettle = undefined;
  }, 500);
}

function load(text: string, assetBase?: string): void {
  if (assetBase) {
    assetStore.setBase(assetBase);
  }
  seededFromHost = true;
  applyingRemote = true;
  window.clearTimeout(debounce);
  debounce = undefined;
  try {
    editor.xml = text;
  } catch (err) {
    console.error("jinnastic: failed to load XML into editor", err);
  }
  // Keep suppressing while load-triggered transactions keep arriving.
  armRemoteSettle();
}

/**
 * JinnTap's asset picker always ships upload/delete chrome and copy aimed at
 * IndexedDB. Soften the labels for our read-only workspace listing.
 */
function adaptAssetPickerCopy(root: ParentNode = document): void {
  for (const note of root.querySelectorAll(".asset-picker__note")) {
    if (note.textContent?.includes("stored image")) {
      note.textContent =
        "Pick an image from this document’s folder (or a subfolder), or type a relative path / absolute URL above.";
    }
  }
  for (const status of root.querySelectorAll(".asset-picker__status")) {
    const text = status.textContent ?? "";
    if (text.includes("upload one")) {
      status.textContent = "No images found next to this document.";
    }
  }
}

const pickerObserver = new MutationObserver((mutations) => {
  for (const m of mutations) {
    if (m.type === "childList") {
      for (const node of m.addedNodes) {
        if (node instanceof Element) {
          if (
            node.matches?.(".asset-picker, .asset-picker *") ||
            node.querySelector?.(".asset-picker")
          ) {
            adaptAssetPickerCopy(node);
          }
        }
      }
    } else if (
      m.type === "characterData" &&
      m.target.parentElement?.closest(".asset-picker")
    ) {
      adaptAssetPickerCopy(m.target.parentElement.closest(".asset-picker")!);
    }
  }
});
pickerObserver.observe(document.documentElement, {
  childList: true,
  subtree: true,
  characterData: true,
});

editor.addEventListener("ready", () => {
  ready = true;
  vscode.postMessage({ type: "ready" });
  if (pending !== null) {
    const msg = pending;
    pending = null;
    load(msg.text, msg.assetBase);
  }
  void enableAuthorityLookup();
});

editor.addEventListener("content-change", (event: Event) => {
  // Before the host document is applied, JinnTap still holds its empty
  // new-document template — never write that back (it would dirty the file).
  if (!seededFromHost) {
    return;
  }
  if (applyingRemote) {
    armRemoteSettle();
    return;
  }
  const xml = (event as CustomEvent<{ xml?: string }>).detail?.xml;
  if (typeof xml !== "string") {
    return;
  }
  window.clearTimeout(debounce);
  debounce = window.setTimeout(() => {
    vscode.postMessage({ type: "update", xml });
  }, 400);
});

window.addEventListener("message", (event: MessageEvent<HostToWebview>) => {
  const msg = event.data;
  if (msg?.type === "load") {
    if (ready) {
      load(msg.text, msg.assetBase);
    } else {
      pending = msg;
    }
    return;
  }
  if (msg?.type === "assets") {
    const pendingList = pendingLists.get(msg.id);
    if (!pendingList) {
      return;
    }
    pendingLists.delete(msg.id);
    pendingList.resolve(Array.isArray(msg.assets) ? msg.assets : []);
    return;
  }
  if (msg?.type === "toast-result") {
    const pending = pendingToastConfirms.get(msg.id);
    if (!pending) {
      return;
    }
    pendingToastConfirms.delete(msg.id);
    if (msg.confirmed) {
      pending.onConfirm?.();
    } else {
      pending.onCancel?.();
    }
  }
});
