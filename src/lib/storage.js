import { getAccessToken, getSession, isAuthenticated } from "./auth.js";
import { supabaseRequest } from "./supabase.js";

const databaseName = "pian-ke-library";
const databaseVersion = 3;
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
      if (!database.objectStoreNames.contains("collections")) {
        database.createObjectStore("collections", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("follows")) {
        database.createObjectStore("follows", { keyPath: "personId" });
      }
      if (!database.objectStoreNames.contains("notifications")) {
        database.createObjectStore("notifications", { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains("reservations")) {
        database.createObjectStore("reservations", { keyPath: "key" });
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

export async function getLocalCollections() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction("collections", "readonly")
      .objectStore("collections").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function getCollections() {
  if (isAuthenticated()) {
    const token = await getAccessToken();
    const query = new URLSearchParams({
      select: "id,title,items,updated_at",
      order: "updated_at.desc",
    });
    const userId = getSession()?.user?.id;
    if (!userId) throw new Error("登录状态已失效，请重新登录后再读取片单。");
    query.set("user_id", `eq.${userId}`);
    const rows = await supabaseRequest(`/rest/v1/watch_collections?${query}`, { token });
    return rows.map((row) => ({
      id: row.id,
      title: row.title,
      items: row.items || [],
      updatedAt: row.updated_at ? new Date(row.updated_at).getTime() : Date.now(),
    }));
  }
  return getLocalCollections();
}

export async function saveCollection(collection) {
  if (isAuthenticated()) {
    const userId = getSession()?.user?.id;
    if (!userId) throw new Error("登录状态已失效，请重新登录后再保存片单。");
    const token = await getAccessToken();
    const query = new URLSearchParams({ on_conflict: "user_id,id" });
    await supabaseRequest(`/rest/v1/watch_collections?${query}`, {
      method: "POST",
      token,
      body: {
        user_id: userId,
        id: collection.id,
        title: collection.title,
        items: collection.items,
        updated_at: new Date().toISOString(),
      },
      prefer: "resolution=merge-duplicates,return=minimal",
    });
    return;
  }
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("collections", "readwrite");
    transaction.objectStore("collections").put(collection);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("保存片单失败。"));
  });
}

export async function deleteCollection(id) {
  if (isAuthenticated()) {
    const userId = getSession()?.user?.id;
    if (!userId) throw new Error("登录状态已失效，请重新登录后再删除片单。");
    const token = await getAccessToken();
    const query = new URLSearchParams({ id: `eq.${id}`, user_id: `eq.${userId}` });
    await supabaseRequest(`/rest/v1/watch_collections?${query}`, {
      method: "DELETE",
      token,
      prefer: "return=minimal",
    });
    return;
  }
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("collections", "readwrite");
    transaction.objectStore("collections").delete(id);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

function localStoreRequest(storeName, action) {
  return openDatabase().then((database) => new Promise((resolve, reject) => {
    const transaction = database.transaction(storeName, action.mode || "readonly");
    const store = transaction.objectStore(storeName);
    const request = action.request(store);
    let result;
    request.onsuccess = () => {
      result = request.result;
    };
    request.onerror = () => reject(request.error);
    transaction.onerror = () => reject(transaction.error);
    transaction.oncomplete = () => resolve(result);
    transaction.onabort = () => reject(transaction.error || new Error("本地数据操作失败。"));
  }));
}

function currentUserId() {
  const userId = getSession()?.user?.id;
  if (!userId) throw new Error("登录状态已失效，请重新登录。");
  return userId;
}

async function getRemoteRows(table, select, order) {
  const userId = currentUserId();
  const token = await getAccessToken();
  const query = new URLSearchParams({ select, user_id: `eq.${userId}` });
  if (order) query.set("order", order);
  return supabaseRequest(`/rest/v1/${table}?${query}`, { token });
}

async function saveRemoteRows(table, rows, conflict) {
  if (!rows.length) return;
  const userId = currentUserId();
  const token = await getAccessToken();
  const query = new URLSearchParams({ on_conflict: conflict });
  await supabaseRequest(`/rest/v1/${table}?${query}`, {
    method: "POST",
    token,
    body: rows.map((row) => ({ ...row, user_id: userId })),
    prefer: "resolution=merge-duplicates,return=minimal",
  });
}

export async function getFollowedPeople() {
  if (isAuthenticated()) {
    const rows = await getRemoteRows(
      "watch_follows",
      "person_id,person,roles,known_credits,baseline_initialized,followed_at,updated_at",
      "followed_at.desc",
    );
    return rows.map((row) => ({
      personId: String(row.person_id),
      person: row.person,
      roles: row.roles || [],
      knownCredits: row.known_credits || [],
      initialized: row.baseline_initialized,
      followedAt: row.followed_at,
      updatedAt: row.updated_at,
    }));
  }
  return localStoreRequest("follows", { request: (store) => store.getAll() });
}

export async function getLocalTrackingCounts() {
  const [follows, notifications, reservations] = await Promise.all([
    localStoreRequest("follows", { request: (store) => store.count() }),
    localStoreRequest("notifications", { request: (store) => store.count() }),
    localStoreRequest("reservations", { request: (store) => store.count() }),
  ]);
  return { follows, notifications, reservations };
}

export async function saveFollowedPerson(follow) {
  const record = { ...follow, updatedAt: Date.now() };
  if (isAuthenticated()) {
    await saveRemoteRows("watch_follows", [{
      person_id: record.personId,
      person: record.person,
      roles: record.roles,
      known_credits: record.knownCredits,
      baseline_initialized: Boolean(record.initialized),
      followed_at: record.followedAt,
      updated_at: new Date().toISOString(),
    }], "user_id,person_id");
    return;
  }
  await localStoreRequest("follows", {
    mode: "readwrite",
    request: (store) => store.put(record),
  });
}

export async function deleteFollowedPerson(personId) {
  if (isAuthenticated()) {
    const userId = currentUserId();
    const token = await getAccessToken();
    const query = new URLSearchParams({
      person_id: `eq.${personId}`,
      user_id: `eq.${userId}`,
    });
    await supabaseRequest(`/rest/v1/watch_follows?${query}`, {
      method: "DELETE",
      token,
      prefer: "return=minimal",
    });
    return;
  }
  await localStoreRequest("follows", {
    mode: "readwrite",
    request: (store) => store.delete(String(personId)),
  });
}

export async function getNotifications() {
  if (isAuthenticated()) {
    const rows = await getRemoteRows(
      "watch_notifications",
      "id,kind,person,media,created_at,read_at",
      "created_at.desc",
    );
    return rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      person: row.person,
      media: row.media,
      createdAt: row.created_at,
      readAt: row.read_at,
    }));
  }
  return localStoreRequest("notifications", {
    request: (store) => store.getAll(),
  }).then((rows) => rows.sort((a, b) =>
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
}

export async function saveNotifications(notifications) {
  if (!notifications.length) return;
  if (isAuthenticated()) {
    await saveRemoteRows("watch_notifications", notifications.map((notification) => ({
      id: notification.id,
      kind: notification.kind,
      person: notification.person,
      media: notification.media,
      created_at: notification.createdAt,
      read_at: notification.readAt || null,
    })), "user_id,id");
    return;
  }
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("notifications", "readwrite");
    const store = transaction.objectStore("notifications");
    notifications.forEach((notification) => store.put(notification));
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("保存通知失败。"));
  });
}

export async function markNotificationsRead(ids) {
  if (!ids.length) return;
  const readAt = new Date().toISOString();
  if (isAuthenticated()) {
    const userId = currentUserId();
    const token = await getAccessToken();
    const query = new URLSearchParams({
      id: `in.(${ids.join(",")})`,
      user_id: `eq.${userId}`,
    });
    await supabaseRequest(`/rest/v1/watch_notifications?${query}`, {
      method: "PATCH",
      token,
      body: { read_at: readAt },
      prefer: "return=minimal",
    });
    return;
  }
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("notifications", "readwrite");
    const store = transaction.objectStore("notifications");
    ids.forEach((id) => {
      const request = store.get(id);
      request.onsuccess = () => {
        if (request.result) store.put({ ...request.result, readAt });
      };
    });
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}

export async function getReservations() {
  if (isAuthenticated()) {
    const rows = await getRemoteRows(
      "watch_reservations",
      "key,media,premiere_date,reminded,updated_at",
      "premiere_date.asc",
    );
    return rows.map((row) => ({
      key: row.key,
      type: "tv",
      media: row.media,
      premiereDate: row.premiere_date,
      reminded: row.reminded,
      updatedAt: row.updated_at,
    }));
  }
  return localStoreRequest("reservations", { request: (store) => store.getAll() });
}

export async function saveReservation(reservation) {
  if (isAuthenticated()) {
    await saveRemoteRows("watch_reservations", [{
      key: reservation.key,
      media: reservation.media,
      premiere_date: reservation.premiereDate || null,
      reminded: reservation.reminded,
      updated_at: new Date().toISOString(),
    }], "user_id,key");
    return;
  }
  await localStoreRequest("reservations", {
    mode: "readwrite",
    request: (store) => store.put(reservation),
  });
}

export async function deleteReservation(key) {
  if (isAuthenticated()) {
    const userId = currentUserId();
    const token = await getAccessToken();
    const query = new URLSearchParams({ key: `eq.${key}`, user_id: `eq.${userId}` });
    await supabaseRequest(`/rest/v1/watch_reservations?${query}`, {
      method: "DELETE",
      token,
      prefer: "return=minimal",
    });
    return;
  }
  await localStoreRequest("reservations", {
    mode: "readwrite",
    request: (store) => store.delete(key),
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

async function clearLocalCollections() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("collections", "readwrite");
    transaction.objectStore("collections").clear();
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

export async function migrateLocalCollections() {
  if (!isAuthenticated()) throw new Error("请先登录，再迁移本地片单。");
  const collections = await getLocalCollections();
  if (!collections.length) return 0;
  const userId = getSession()?.user?.id;
  if (!userId) throw new Error("登录状态已失效，请重新登录后再保存片单。");
  const token = await getAccessToken();
  const query = new URLSearchParams({ on_conflict: "user_id,id" });
  await supabaseRequest(`/rest/v1/watch_collections?${query}`, {
    method: "POST",
    token,
    body: collections.map((collection) => ({
      user_id: userId,
      id: collection.id,
      title: collection.title,
      items: collection.items,
      updated_at: new Date(collection.updatedAt || Date.now()).toISOString(),
    })),
    prefer: "resolution=merge-duplicates,return=minimal",
  });
  await clearLocalCollections();
  return collections.length;
}

export async function migrateLocalTracking() {
  if (!isAuthenticated()) throw new Error("请先登录，再迁移关注和提醒数据。");
  const [follows, notifications, reservations] = await Promise.all([
    localStoreRequest("follows", { request: (store) => store.getAll() }),
    localStoreRequest("notifications", { request: (store) => store.getAll() }),
    localStoreRequest("reservations", { request: (store) => store.getAll() }),
  ]);
  if (!follows.length && !notifications.length && !reservations.length) {
    return { follows: 0, notifications: 0, reservations: 0 };
  }
  await saveRemoteRows("watch_follows", follows.map((follow) => ({
    person_id: follow.personId,
    person: follow.person,
    roles: follow.roles || [],
    known_credits: follow.knownCredits || [],
    baseline_initialized: Boolean(follow.initialized),
    followed_at: new Date(follow.followedAt || Date.now()).toISOString(),
    updated_at: new Date(follow.updatedAt || Date.now()).toISOString(),
  })), "user_id,person_id");
  await saveRemoteRows("watch_notifications", notifications.map((notification) => ({
    id: notification.id,
    kind: notification.kind,
    person: notification.person || null,
    media: notification.media,
    created_at: new Date(notification.createdAt || Date.now()).toISOString(),
    read_at: notification.readAt ? new Date(notification.readAt).toISOString() : null,
  })), "user_id,id");
  await saveRemoteRows("watch_reservations", reservations.map((reservation) => ({
    key: reservation.key,
    media: reservation.media,
    premiere_date: reservation.premiereDate || null,
    reminded: Boolean(reservation.reminded),
    updated_at: new Date(reservation.updatedAt || Date.now()).toISOString(),
  })), "user_id,key");

  const database = await openDatabase();
  await new Promise((resolve, reject) => {
    const transaction = database.transaction(["follows", "notifications", "reservations"], "readwrite");
    ["follows", "notifications", "reservations"].forEach((storeName) =>
      transaction.objectStore(storeName).clear());
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("清理已迁移的本地提醒数据失败。"));
  });
  return {
    follows: follows.length,
    notifications: notifications.length,
    reservations: reservations.length,
  };
}
