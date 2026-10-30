import { getAccessToken, getSession, isAuthenticated } from "./auth.js";
import { supabaseRequest } from "./supabase.js";

const databaseName = "pian-ke-library";
const databaseVersion = 1;
let databasePromise;

function openDatabase() {
  if (databasePromise) return databasePromise;
  databasePromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(databaseName, databaseVersion);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains("entries")) {
        database.createObjectStore("entries", { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return databasePromise;
}

export async function getLocalEntries() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction("entries", "readonly").objectStore("entries").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function clearLocalEntries() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("entries", "readwrite");
    transaction.objectStore("entries").clear();
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

function toRemoteEntry(entry, userId) {
  const savedAt = entry.savedAt || entry.createdAt || entry.updatedAt || Date.now();
  const savedAtIso = typeof savedAt === "number" ? new Date(savedAt).toISOString() : savedAt;
  return {
    user_id: userId,
    key: entry.key,
    type: entry.type,
    media: entry.media,
    status: entry.status,
    season: entry.season || 0,
    episode: entry.episode || 0,
    minutes: entry.minutes || 0,
    watched_date: entry.watchedDate || null,
    completed_date: entry.completedDate || null,
    platform: entry.platform || "",
    rating: entry.rating || 0,
    saved_at: savedAtIso,
    updated_at: new Date(entry.updatedAt || Date.now()).toISOString(),
  };
}

function fromRemoteEntry(entry) {
  return {
    key: entry.key,
    type: entry.type,
    media: entry.media,
    status: entry.status,
    season: entry.season || 0,
    episode: entry.episode || 0,
    minutes: entry.minutes || 0,
    watchedDate: entry.watched_date || "",
    completedDate: entry.completed_date || "",
    platform: entry.platform || "",
    rating: entry.rating || 0,
    savedAt: entry.saved_at,
    updatedAt: entry.updated_at ? new Date(entry.updated_at).getTime() : Date.now(),
  };
}

async function upsertRemoteEntries(entries) {
  const userId = getSession()?.user?.id;
  if (!userId) throw new Error("登录状态已失效，请重新登录后再保存。");
  if (entries.length === 0) return;
  const token = await getAccessToken();
  const query = new URLSearchParams({ on_conflict: "user_id,key" });
  await supabaseRequest(`/rest/v1/watch_entries?${query}`, {
    method: "POST",
    token,
    body: entries.map((entry) => toRemoteEntry(entry, userId)),
    prefer: "resolution=merge-duplicates,return=minimal",
  });
}

export async function getEntries() {
  if (!isAuthenticated()) return getLocalEntries();
  const token = await getAccessToken();
  const query = new URLSearchParams({
    select: "key,type,media,status,season,episode,minutes,watched_date,completed_date,platform,rating,saved_at,updated_at",
    order: "updated_at.desc",
  });
  const rows = await supabaseRequest(`/rest/v1/watch_entries?${query}`, { token });
  return rows.map(fromRemoteEntry);
}

export async function saveEntry(entry) {
  if (isAuthenticated()) {
    await upsertRemoteEntries([entry]);
    return;
  }
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("entries", "readwrite");
    transaction.objectStore("entries").put(entry);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("保存失败。"));
  });
}

export async function deleteEntry(key) {
  if (isAuthenticated()) {
    const userId = getSession()?.user?.id;
    const token = await getAccessToken();
    const query = new URLSearchParams({ key: `eq.${key}`, user_id: `eq.${userId}` });
    await supabaseRequest(`/rest/v1/watch_entries?${query}`, {
      method: "DELETE",
      token,
      prefer: "return=minimal",
    });
    return;
  }
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("entries", "readwrite");
    transaction.objectStore("entries").delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function migrateLocalEntries() {
  if (!isAuthenticated()) throw new Error("请先登录，再迁移本地收藏。");
  const entries = await getLocalEntries();
  if (!entries.length) return 0;
  await upsertRemoteEntries(entries);
  await clearLocalEntries();
  return entries.length;
}
