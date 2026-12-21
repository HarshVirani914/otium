// Notes every file under a user data directory that this process reads or writes, from the
// moment `watch` is called.
// It sees node:fs only; otium.db is opened by SQLite itself and never shows here.
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { relative, resolve, sep } from "node:path";

/** Starts watching `dataDir`; returns the set that fills with "read path" and "write path" lines. */
export function watch(dataDir) {
  const data = resolve(dataDir);
  const touched = new Set();
  const note = (kind, path) => {
    if (typeof path !== "string" && !(path instanceof URL)) return;
    const inside = relative(data, resolve(path instanceof URL ? path.pathname : path));
    if (inside && !inside.startsWith("..")) touched.add(`${kind} ${inside.split(sep).join("/")}`);
  };
  const wrap = (target, name, kind, paths = 1) => {
    const real = target[name];
    if (typeof real !== "function") return;
    target[name] = function (...args) {
      // open() says by its flags whether it writes.
      const writes = name.startsWith("open") && typeof args[1] === "string" && /[wa+]/.test(args[1]);
      for (const path of args.slice(0, paths)) note(writes ? "write" : kind, path);
      return real.apply(this, args);
    };
  };
  for (const target of [fs, fs.promises]) {
    for (const suffix of ["", "Sync"]) {
      for (const name of ["readFile", "readdir", "open"]) wrap(target, name + suffix, "read");
      for (const name of ["writeFile", "appendFile", "mkdir", "rm", "unlink"]) wrap(target, name + suffix, "write");
      for (const name of ["rename", "copyFile", "cp"]) wrap(target, name + suffix, "write", 2);
    }
  }
  wrap(fs, "createReadStream", "read");
  wrap(fs, "createWriteStream", "write");
  syncBuiltinESMExports();
  return touched;
}
