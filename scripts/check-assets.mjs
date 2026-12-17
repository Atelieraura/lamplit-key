// Fails the build early if anything the app needs at runtime is missing from the repo.
// A forgotten folder upload should stop the deploy, not ship a game with no sound.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const pub = join(process.cwd(), "public");
const problems = [];

const manifestPath = join(pub, "audio", "audio-manifest.json");
if (!existsSync(manifestPath)) {
  problems.push("public/audio/audio-manifest.json is missing. Upload the whole public/audio folder (28 files: 27 sounds and the manifest).");
} else {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const [name, files] of Object.entries(manifest.files ?? {})) {
    for (const f of files) if (!existsSync(join(pub, "audio", f))) problems.push(`public/audio/${f} is missing (needed for "${name}").`);
  }
}

const musicPath = join(pub, "music", "music-manifest.json");
if (!existsSync(musicPath)) {
  problems.push("public/music/music-manifest.json is missing. Upload the whole public/music folder (12 files: 11 tracks and the manifest).");
} else {
  const music = JSON.parse(readFileSync(musicPath, "utf8"));
  for (const [id, t] of Object.entries(music.tracks ?? {})) {
    if (!existsSync(join(pub, "music", t.file))) problems.push(`public/music/${t.file} is missing (track "${id}").`);
  }
}

for (const f of [
  "manifest.webmanifest", "sw.js",
  "icons/apple-touch-icon.png", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-maskable-512.png", "icons/favicon-32.png", "icons/favicon.svg",
]) {
  if (!existsSync(join(pub, f))) problems.push(`public/${f} is missing.`);
}

if (problems.length) {
  console.error("\nAsset check failed:\n - " + problems.join("\n - ") + "\n");
  process.exit(1);
}
console.log("Asset check passed.");
