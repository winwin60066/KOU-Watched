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

export async function getEntries() {
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = database.transaction("entries", "readonly").objectStore("entries").getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveEntry(entry) {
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
  const database = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction("entries", "readwrite");
    transaction.objectStore("entries").delete(key);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
}
