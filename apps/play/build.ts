/**
 * Build the local client as one executable for this machine: Bun's compiler, with OpenTUI's
 * native library for this platform embedded. The world's servers and dungeon master are baked in
 * from ELSEWHERE_BUILT_SERVERS and ELSEWHERE_BUILT_DM_DID (and a version from
 * ELSEWHERE_BUILT_VERSION), so set them for a release:
 *
 *   bun run apps/play/build.ts [--outfile <path>]
 *
 * OpenTUI names a native package per platform and imports the one it runs on; the bundler would
 * follow every one of those imports, and only this platform's package is installed, so the others
 * resolve to nothing here.
 *
 * Beside the executable goes its THIRD-PARTY-NOTICES.txt: the license of every package the
 * build carries, which has to travel with it. OpenTUI's native library brings a dozen of its own
 * (FFmpeg's among them), so every license and notice file in a package is kept, not just one.
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { BUILT } from "./src/built.js";

const { platform, arch } = process;
const musl = platform === "linux" && process.env.OPENTUI_LIBC === "musl" ? "-musl" : "";
const mine = `@opentui/core-${platform}-${arch}${musl}`;
const { values } = parseArgs({ options: { outfile: { type: "string" } } });
const outfile = resolve(
  values.outfile ?? `dist/elsewhere-${platform}-${arch}${platform === "win32" ? ".exe" : ""}`,
);

/** "v1.2.3" as Windows wants a version, four numbers; anything else (a commit, "dev") is 0.0.0.0. */
const fileVersion = (v: string) => {
  const m = /^v?(\d+)\.(\d+)\.(\d+)/.exec(v);
  return m ? `${m[1]}.${m[2]}.${m[3]}.0` : "0.0.0.0";
};

/**
 * The Windows build's file details and icon. An executable with none of them is the kind that
 * antivirus heuristics flag; signing is the real cure, these only help. The console stays: it is
 * a terminal game.
 */
const WINDOWS = {
  title: "Elsewhere",
  publisher: "beacons.gg",
  description: "Elsewhere: a co-op text adventure on the real map",
  version: fileVersion(BUILT.version),
  icon: resolve(import.meta.dir, "assets/icon.ico"),
};

const result = await Bun.build({
  entrypoints: [resolve(import.meta.dir, "src/main.ts")],
  // A shipped executable honors the real environment alone, not a .env in the directory it runs in.
  compile: {
    outfile,
    autoloadDotenv: false,
    ...(platform === "win32" ? { windows: WINDOWS } : {}),
  },
  // The build's own ELSEWHERE_BUILT_* are written into the bundle where `built.ts` reads them.
  env: "ELSEWHERE_BUILT_*",
  metafile: true,
  plugins: [
    {
      name: "opentui-other-platforms",
      setup(build) {
        build.onResolve({ filter: /^@opentui\/core-(darwin|linux|win32)-/ }, (args) =>
          args.path === mine ? undefined : { path: args.path, namespace: "elsewhere-absent" },
        );
        build.onLoad({ filter: /.*/, namespace: "elsewhere-absent" }, () => ({
          contents: "export default undefined;",
          loader: "js",
        }));
      },
    },
  ],
});
for (const log of result.logs) console.error(String(log));
if (!result.success) process.exit(1);

/** The package a bundled file came from: the folder after its last node_modules (two for a scope). */
function packageOf(file: string): string | undefined {
  const path = resolve(file).split(sep);
  const at = path.lastIndexOf("node_modules");
  if (at < 0) return undefined; // the workspace's own code
  return path.slice(0, at + (path[at + 1]?.startsWith("@") ? 3 : 2)).join(sep);
}

/** A package's license and notice files, and the native library's source offer (FFmpeg's). */
const NOTICE_FILE = /^(licen[cs]e|copying|notice|authors|patents)|-SOURCE\.md$/i;

/** A manifest's license, in any of the forms npm has known: "MIT", {type}, or a list of them. */
function licenseOf(manifest: { license?: unknown; licenses?: unknown }): string {
  const named = (l: unknown) =>
    typeof l === "string" ? l : String((l as { type?: unknown } | null)?.type ?? "unknown");
  if (manifest.license !== undefined) return named(manifest.license);
  if (Array.isArray(manifest.licenses)) return manifest.licenses.map(named).join(" OR ");
  return "unknown";
}

const packages = [...new Set(Object.keys(result.metafile!.inputs).map(packageOf))].filter(
  (d) => d !== undefined,
);
const bun = {
  name: `The Bun runtime ${Bun.version} (https://bun.com), MIT`,
  text: [
    "Bun is under the MIT license and statically links JavaScriptCore and WebKit under the LGPL-2,",
    "and other libraries under their own licenses. Bun's licensing, with the source of each, is at",
    "https://bun.com/docs/project/license.",
  ].join("\n"),
};
const notices = packages
  .map((dir) => {
    const manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const files = readdirSync(dir)
      .filter((f) => NOTICE_FILE.test(f) && statSync(join(dir, f)).isFile())
      .sort();
    const text = files.length
      ? files.map((f) => readFileSync(join(dir, f), "utf8").trim()).join("\n\n")
      : `License: ${licenseOf(manifest)}`;
    const { name, version } = manifest;
    return { name: `${name}@${version}`, text };
  })
  .sort((a, b) => a.name.localeCompare(b.name));
const noticesFile = outfile.replace(/(\.exe)?$/, "-THIRD-PARTY-NOTICES.txt");
writeFileSync(
  noticesFile,
  [
    readFileSync(resolve(import.meta.dir, "../../NOTICE"), "utf8").trim(),
    "",
    "This executable includes the following software.",
    ...[bun, ...notices].flatMap((n) => ["", "=".repeat(78), n.name, "=".repeat(78), "", n.text]),
    "",
  ].join("\n"),
);
console.log(
  `${outfile}  (${BUILT.version}; servers ${BUILT.servers}; dm ${BUILT.dmDid || "none"})`,
);
console.log(`${noticesFile}  (${notices.length} packages)`);
