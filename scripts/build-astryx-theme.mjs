#!/usr/bin/env node
/**
 * Builds the Matchbase Astryx theme and splits its stylesheet in two.
 *
 * `astryx theme build` writes one CSS file holding element styles (headings,
 * paragraphs, code) in a `reset` layer and the theme's tokens in an
 * `astryx-theme` layer. Astryx puts the theme attribute on <html>, so those
 * element styles would restyle every <p> and heading in the app (they turned
 * the sidebar labels dark). globals.css imports only the tokens file; Astryx
 * components carry their own typography, and the element styles are kept in
 * matchbase.elements.css for reference only.
 *
 * Usage: npm run theme:build
 */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const dir = "src/themes/matchbase";
execFileSync("npx", ["-y", "@astryxdesign/cli@0.7.29", "theme", "build", `${dir}/matchbaseTheme.ts`], { stdio: "inherit" });

const css = readFileSync(`${dir}/matchbase.css`, "utf8");
const header = css.slice(0, css.indexOf("*/") + 2);

/** Top-level `@layer <name> { … }` blocks, in order. */
function blocks(source) {
  const out = [];
  const re = /@layer ([\w-]+) \{/g;
  let m;
  while ((m = re.exec(source))) {
    let depth = 1;
    let i = re.lastIndex;
    while (depth && i < source.length) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}") depth--;
      i++;
    }
    out.push({ name: m[1], text: source.slice(m.index, i) });
    re.lastIndex = i;
  }
  return out;
}

const all = blocks(css);
const reset = all.filter((b) => b.name === "reset");
const rest = all.filter((b) => b.name !== "reset");
if (!reset.length || !rest.length || reset.length + rest.length !== all.length) throw new Error("Unexpected theme stylesheet shape; check the Astryx version.");

const order = "@layer reset, astryx-base, astryx-theme;\n\n";
writeFileSync(`${dir}/matchbase.elements.css`, `${header}\n/* Element styles only. Not imported: they would apply to the whole app. */\n\n${order}${reset.map((b) => b.text).join("\n\n")}\n`);
writeFileSync(
  `${dir}/matchbase.tokens.css`,
  `${header}\n/* Tokens and component overrides. Loaded with Astryx's component styles by globals.css. */\n\n${order}${rest.map((b) => b.text).join("\n\n")}\n`,
);
console.log(`[ok] split ${dir}/matchbase.css into matchbase.elements.css and matchbase.tokens.css`);
