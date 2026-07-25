# jinneous

A WYSIWYM writing surface for TEI documents inside VS Code, powered by
[JinnTap](https://github.com/JinnElements/jinn-tap). jinneous is a *companion*
to source-level XML editing (e.g. the Red Hat XML extension), not a replacement:
open a TEI file as XML for precise, source-tracked work, and switch to jinneous
when you want a Word-style writing environment.

## How it works

jinneous contributes a `CustomTextEditorProvider` (`jinneous.tapEditor`) with
`priority: "option"`, so it never displaces the default text editor. The
underlying `TextDocument` remains the single source of truth:

- On open, the full document text is pushed into a `<jinn-tap>` web component
  hosted in a webview (`editor.xml = text`).
- Edits in the visual editor arrive via JinnTap's `content-change` event
  (`detail.xml`) and are written back as a whole-document replacement through a
  `WorkspaceEdit`.
- Editing the same file as raw XML reloads the visual editor, and vice versa —
  document-level sync, not caret-level.

Because the document is the source of truth, the raw-XML view and the jinneous
view can be open side by side (split editor) and stay in sync.

## Try it

1. `npm install`
2. Press **F5** ("Run Extension"). A second VS Code window opens on the
   `sample/` folder.
3. Open `sample/travel-report.xml`. It opens as XML by default.
4. Run **"Open in jinneous (WYSIWYM)"** from the editor title bar, the command
   palette, or the explorer context menu — ideally in a split beside the XML.

## Status: minimal scaffold

This is a first, deliberately minimal cut. Known limitations to address next:

- **Round-trip fidelity.** Write-back replaces the whole document with JinnTap's
  re-serialized XML. Constructs JinnTap does not model in its schema (comments,
  processing instructions, insignificant whitespace, attribute order) may be
  normalised or dropped. Validate this on real documents before trusting the
  visual editor for source-tracked files.
- **Whole-document replacement** produces coarse diffs and a coarse undo
  history; a minimal-edit / diffing strategy would improve both.
- **Schema coverage.** Uses JinnTap's default TEI schema (`format="tei"`).
  Binding a project's own ODD/schema is not wired up yet.
- Not yet verified against JinnTap's collaboration mode (intentionally unused).

## Build

- `npm run compile` — build once.
- `npm run watch` — rebuild on change.
- `npm run typecheck` — type-check without emitting.

The webview bundle is built as ES modules with code splitting because JinnTap
uses dynamic `import()`; see `esbuild.mjs`.
