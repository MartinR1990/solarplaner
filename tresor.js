// Entschlüsselt die Hausdaten im Browser (PBKDF2 + AES-GCM). Ohne Passwort sind sie nicht lesbar.
const DB = 'solarplaner', st = (mode, f) => new Promise((ok, no) => { const q = indexedDB.open(DB, 1); q.onupgradeneeded = () => q.result.createObjectStore('k'); q.onerror = () => no(q.error); q.onsuccess = () => { const r = f(q.result.transaction('k', mode).objectStore('k')); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }; });
export const saved = () => st('readonly', s => s.get('key')).catch(() => null);
export const save = k => st('readwrite', s => s.put(k, 'key')).catch(() => null);
export const forget = () => st('readwrite', s => s.delete('key')).catch(() => null);
const b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const bytes = s => b64(s).buffer;
export async function derive(pw, info) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw.trim().toLowerCase()), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: b64(info.salt), iterations: info.iter }, base, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
}
export const open = (key, buf) => crypto.subtle.decrypt({ name: 'AES-GCM', iv: new Uint8Array(buf, 0, 12) }, key, new Uint8Array(buf, 12));
export const check = async (key, info) => { try { await open(key, b64(info.probe).buffer); return true; } catch { return false; } };
