/** SHA-256 of a file, worked out on this device. The file is never sent anywhere. */
export async function fingerprintOfFile(file: File): Promise<string> {
  if (file.size === 0) throw new Error('This file is empty. Choose another one.');
  if (file.size > 50 * 1024 * 1024) throw new Error('This file is too big. Choose one under 50 MB.');
  if (!globalThis.crypto?.subtle) throw new Error('This browser can only do this on a secure page (https). You can skip the file.');
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
