// Builds Otium.app from this folder for `otium app install`: Electron's own bundle with this code,
// Otium's icon and which copy of Otium it belongs to. Signed ad hoc on the user's own Mac, which
// macOS accepts for an app that was built there; no Apple developer account is involved.
//
//   node app/build.ts OUT CONFIG.json VERSION     prints the built app's path

import { packager } from "@electron/packager";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

const [out, config, version] = process.argv.slice(2);
if (!out || !config || !version) throw new Error("usage: node app/build.ts OUT CONFIG.json VERSION");
mkdirSync(out, { recursive: true });
const extra = join(out, "otium.json");
copyFileSync(config, extra);

const [folder] = await packager({
  dir: import.meta.dirname,
  out,
  name: "Otium",
  appBundleId: "dev.otium.app",
  appVersion: version,
  appCategoryType: "public.app-category.productivity",
  platform: "darwin",
  arch: process.arch === "x64" ? "x64" : "arm64",
  icon: join(import.meta.dirname, "icon.icns"),
  extraResource: [extra],
  ignore: [/^\/node_modules($|\/)/, /^\/(build\.ts|tsconfig\.json|package-lock\.json|icon\.icns)$/],
  asar: true,
  overwrite: true,
  quiet: true,
});
if (!folder) throw new Error("Electron's packager built nothing");
const bundle = join(folder, "Otium.app");
execFileSync("codesign", ["--force", "--deep", "--sign", "-", bundle], { stdio: ["ignore", "ignore", "pipe"] });
process.stdout.write(`${bundle}\n`);
