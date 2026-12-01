/**
 * Moving a file between the browser and the user: the download of an export and the reading of an
 * imported file. These are browser APIs (Blob, an anchor element, File), so they belong in the UI layer.
 * They hold no project logic: what an export contains, and whether an imported file is acceptable, is
 * decided by the domain and the commands.
 */

/** Saves `text` as a file through the browser's download mechanism. */
export function downloadTextFile(fileName: string, text: string, mimeType = 'application/json'): void {
  const url = URL.createObjectURL(new Blob([text], { type: mimeType }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  document.body.append(link)
  link.click()
  link.remove()
  // The download has started by the time the click returns; release the memory a moment later to be safe.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

/**
 * The text of a file the user chose, or an explanation of why it was not read. A file larger than
 * `maxBytes` is refused WITHOUT reading it, so choosing a huge file cannot freeze the page.
 */
export async function readTextFile(file: File, maxBytes: number): Promise<{ ok: true; text: string } | { ok: false; error: string }> {
  if (file.size > maxBytes) {
    return { ok: false, error: `The file is too large (the limit is ${Math.round(maxBytes / 1_000_000)} MB)` }
  }
  try {
    return { ok: true, text: await file.text() }
  } catch {
    return { ok: false, error: 'The file could not be read' }
  }
}
