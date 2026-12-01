/** A file size in decimal units, as phones and the upload limits count them ("4.2 MB", "380 kB"). */
export function formatFileSize(bytes: number) {
  if (bytes >= 1_000_000) {
    const megabytes = bytes / 1_000_000;
    return `${megabytes >= 100 ? Math.round(megabytes) : megabytes.toFixed(1).replace(/\.0$/, '')} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1000))} kB`;
}

/** The accepted extensions as a short, readable list ("STL, 3MF, PDF"). */
export function formatExtensions(extensions: string[]) {
  return extensions.map((extension) => extension.toUpperCase()).join(', ');
}
