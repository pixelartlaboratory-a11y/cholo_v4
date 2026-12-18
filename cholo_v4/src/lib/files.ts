// Putting a board's .md file on the device the app is running on, and reading one back.
//
// Where the browser has the File System Access API (Chrome, Edge — on a computer) the person chooses where the file goes, and the same
// file can then be written to again, quietly, as the board changes. Everywhere else (Safari, Firefox, phones) the file is downloaded,
// which puts it in the device's downloads folder / the Files app, and a file is opened with an ordinary file chooser.

import { fileNameFor } from "./markdown";

/** the part of a FileSystemFileHandle that is used here */
export interface FileHandleLike {
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: string | Blob): Promise<void>; close(): Promise<void> }>;
}

type Picker = {
  showSaveFilePicker?: (o: unknown) => Promise<FileHandleLike>;
  showOpenFilePicker?: (o: unknown) => Promise<FileHandleLike[]>;
};

const types = [{ description: "Markdown", accept: { "text/markdown": [".md", ".markdown"], "text/plain": [".md", ".txt"] } }];

/** the picker needs a secure page that is not inside a frame */
const canPick = (k: "showSaveFilePicker" | "showOpenFilePicker") => {
  if (typeof window === "undefined") return false;
  try {
    return k in window && window.isSecureContext && window.self === window.top;
  } catch {
    return false;
  }
};

export async function writeFile(h: FileHandleLike, text: string) {
  const w = await h.createWritable();
  await w.write(text);
  await w.close();
}

export interface Saved {
  how: "file" | "download";
  name: string;
  handle?: FileHandleLike;
}

/**
 * Saves a board's text. With a handle (a file that was chosen before) it is written there again; otherwise the device's save dialog
 * asks where to put it; where there is none the file is downloaded. null = the person closed the dialog.
 */
export async function saveMarkdown(title: string, text: string, handle?: FileHandleLike | null): Promise<Saved | null> {
  const name = fileNameFor(title);
  if (handle) {
    try {
      await writeFile(handle, text);
      return { how: "file", name: handle.name, handle };
    } catch {
      /* the permission is gone: ask again below */
    }
  }
  if (canPick("showSaveFilePicker")) {
    try {
      const h = await (window as unknown as Picker).showSaveFilePicker!({ suggestedName: name, types });
      await writeFile(h, text);
      return { how: "file", name: h.name, handle: h };
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") return null;
      /* the dialog is not allowed here: download instead */
    }
  }
  const url = URL.createObjectURL(new Blob([text], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  return { how: "download", name };
}

export interface Opened {
  name: string;
  text: string;
  handle?: FileHandleLike;
}

/** Lets the person choose a Markdown file. null = nothing was chosen. */
export async function openMarkdown(): Promise<Opened | null> {
  if (canPick("showOpenFilePicker")) {
    try {
      const [h] = await (window as unknown as Picker).showOpenFilePicker!({ types, multiple: false });
      if (!h) return null;
      const f = await h.getFile();
      return { name: f.name, text: await f.text(), handle: h };
    } catch (e) {
      if ((e as { name?: string })?.name === "AbortError") return null;
      /* not allowed here: the ordinary chooser below */
    }
  }
  return new Promise<Opened | null>((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".md,.markdown,.txt,text/markdown,text/plain";
    input.style.display = "none";
    const done = (v: Opened | null) => {
      input.remove();
      resolve(v);
    };
    input.addEventListener("change", async () => {
      const f = input.files?.[0];
      if (!f) return done(null);
      try {
        done({ name: f.name, text: await f.text() });
      } catch {
        done(null);
      }
    });
    input.addEventListener("cancel", () => done(null));
    document.body.appendChild(input);
    input.click();
  });
}
