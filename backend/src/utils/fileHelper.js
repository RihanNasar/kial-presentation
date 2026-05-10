const fs = require("fs");
const path = require("path");

/**
 * Deletes a document file from the uploads folder.
 * Only deletes files that live under /uploads/documents/ to avoid accidents.
 * Silently ignores missing files or external URLs.
 *
 * @param {string|null|undefined} docUrl  The docUrl stored in the DB, e.g. "/uploads/documents/abc.pdf"
 */
function deleteUploadedFile(docUrl) {
  if (!docUrl) return;

  // Only handle local uploads - skip external http/https URLs
  if (docUrl.startsWith("http://") || docUrl.startsWith("https://")) return;

  // Resolve against the backend root
  const relativePath = docUrl.startsWith("/") ? docUrl.slice(1) : docUrl;
  const absPath = path.join(__dirname, "..", "..", relativePath);

  // Safety guard: only allow deletions inside the uploads folder
  const uploadsRoot = path.join(__dirname, "..", "..", "uploads");
  if (!absPath.startsWith(uploadsRoot)) return;

  fs.unlink(absPath, (err) => {
    if (err && err.code !== "ENOENT") {
      console.warn(`[fileHelper] Could not delete file "${absPath}":`, err.message);
    }
  });
}

module.exports = { deleteUploadedFile };
