import { readdir, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const musicRoot = path.join(root, "public", "music");
const outputDir = path.join(root, "public", "data");
const mimeTypes = {
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".mp4": "audio/mp4",
  ".aac": "audio/aac",
  ".wav": "audio/wav",
  ".wave": "audio/wav",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
  ".oga": "audio/ogg",
  ".opus": "audio/ogg; codecs=opus",
  ".aif": "audio/aiff",
  ".aiff": "audio/aiff",
  ".caf": "audio/x-caf",
  ".3gp": "audio/3gpp",
  ".amr": "audio/amr",
  ".weba": "audio/webm",
  ".webm": "audio/webm"
};
const extensions = new Set(Object.keys(mimeTypes));

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await walk(absolute));
    else if (entry.isFile() && extensions.has(path.extname(entry.name).toLowerCase())) {
      const relative = path.relative(musicRoot, absolute).split(path.sep).join("/");
      files.push({
        name: path.basename(entry.name, path.extname(entry.name)),
        file: relative,
        category: path.dirname(relative) === "." ? "未分类" : path.dirname(relative),
        mime: mimeTypes[path.extname(entry.name).toLowerCase()]
      });
    }
  }
  return files;
}

const tracks = (await walk(musicRoot)).sort((a, b) => a.file.localeCompare(b.file, "zh-Hans"));
await mkdir(outputDir, { recursive: true });
await writeFile(path.join(outputDir, "music.json"), JSON.stringify(tracks, null, 2) + "\n", "utf8");
console.log("Music manifest generated: " + tracks.length + " tracks.");
