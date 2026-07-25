import * as esbuild from "esbuild";
import { cpSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const watch = process.argv.includes("--watch");
const minify = process.argv.includes("--minify");
const sourcemap = process.argv.includes("--sourcemap") || watch;

const common = { bundle: true, minify, sourcemap, logLevel: "info" };

const root = path.dirname(fileURLToPath(import.meta.url));
const jinntapEntry = path.resolve(
  root,
  "node_modules/@jinntec/jinntap/dist/jinn-tap.es.js"
);
const pbComponentsSrc = path.resolve(
  root,
  "node_modules/@teipublisher/pb-components/dist"
);
const pbComponentsDest = path.resolve(root, "dist/pb-components");
const pbI18nSrc = path.resolve(
  root,
  "node_modules/@teipublisher/pb-components/i18n"
);
const pbI18nDest = path.resolve(root, "dist/i18n");

/**
 * Authority lookups need `@teipublisher/pb-components` loaded as sibling ES
 * modules (the bundle imports hashed chunks). Copy the package dist into our
 * webview output so the CSP / localResourceRoots only need `dist/`.
 * Also copy i18n so pb-page's resolveURL(`../i18n/…`) from the bundle works.
 */
function copyPbComponents() {
  rmSync(pbComponentsDest, { recursive: true, force: true });
  cpSync(pbComponentsSrc, pbComponentsDest, { recursive: true });
  rmSync(pbI18nDest, { recursive: true, force: true });
  cpSync(pbI18nSrc, pbI18nDest, { recursive: true });
}

/**
 * JinnTap's published bundle lazily self-imports through extensionless relative
 * specifiers (`./jinn-tap`, `../../jinn-tap`). Point those back at the bundle
 * entry so esbuild can resolve them; leave our own `@jinntec/jinntap/jinn-tap`
 * import to normal package resolution.
 */
const jinntapSelfAlias = {
  name: "jinntap-self-alias",
  setup(build) {
    build.onResolve({ filter: /(^|\/)jinn-tap$/ }, (args) => {
      if (args.importer.includes(path.join("@jinntec", "jinntap"))) {
        return { path: jinntapEntry };
      }
      return null;
    });
  },
};

/** Extension host: Node/CommonJS, vscode external. */
const extension = {
  ...common,
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.js",
  external: ["vscode"],
  format: "cjs",
  platform: "node",
};

/**
 * Webview: browser ES modules. JinnTap uses dynamic `import()`, so the bundle
 * must be ESM with code splitting (chunks land in dist/ alongside webview.js).
 * Imported CSS is emitted as dist/webview.css.
 */
const webview = {
  ...common,
  entryPoints: { webview: "src/webview/main.ts" },
  outdir: "dist",
  format: "esm",
  platform: "browser",
  splitting: true,
  target: ["es2020"],
  define: { "process.env.NODE_ENV": '"production"' },
  plugins: [jinntapSelfAlias],
  loader: {
    ".png": "dataurl",
    ".svg": "dataurl",
    ".ttf": "dataurl",
    ".woff": "dataurl",
    ".woff2": "dataurl",
  },
};

copyPbComponents();

if (watch) {
  const contexts = await Promise.all([
    esbuild.context(extension),
    esbuild.context(webview),
  ]);
  await Promise.all(contexts.map((c) => c.watch()));
} else {
  await Promise.all([esbuild.build(extension), esbuild.build(webview)]);
}
